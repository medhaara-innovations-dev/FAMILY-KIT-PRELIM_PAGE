"""
Deploy Secure Vault Phase 3 (Protected tier) to Mumbai (ap-south-1).

Steps, each safe to re-run:
  keys      Create the documents KMS key and the PIN-pass HMAC key (with aliases).
  iam       Grant the documents, scanner, connections and auth roles the key permissions they need.
  api       Add POST /pin/step-up to the auth API; allow the PIN-pass header in document and connections CORS.
  lambdas   Publish a rollback version, then deploy auth, connections and the scanner patch with STEP_UP_KEY_ID.
  bucket    Make the documents KMS key the bucket's default encryption (S3 Bucket Key on).
  reencrypt Copy every documents-bucket object in place under the KMS key.

Usage:
  python scripts/deploy-mumbai-protected-tier.py --live-dir <dir with auth/ conn/ scan/> [--dry-run] [--only step,...]

--live-dir holds the currently deployed Lambda packages, unzipped. Auth and connections are rebuilt
from them plus the repo files; the scanner keeps its live code and only receives protected_access.py
and the four-line gate, because its live package differs from the repo.
"""
import argparse
import io
import json
import os
import sys
import time
import zipfile
from pathlib import Path

import boto3

REGION = "ap-south-1"
ACCOUNT = "675396683164"
BUCKET = f"familykit-mumbai-documents-{ACCOUNT}"
DOCS_ALIAS = "alias/familykit-mumbai-documents"
PASS_ALIAS = "alias/familykit-mumbai-pin-pass"
AUTH_API, DOCS_API, CONN_API = "ephbw57m20", "czguffedj3", "kjfkkqpnk7"
PASS_HEADER = "x-familykit-step-up"
FUNCTIONS = {
    "auth": "familykit-mumbai-auth-20261219",
    "conn": "familykit-mumbai-connections",
    "scan": "familykit-mumbai-scanner",
}
ROLES = {
    "familykit-mumbai-documents-role": ("docs",),
    "familykit-mumbai-scanner-role": ("docs", "verify"),
    "familykit-mumbai-connections-role": ("docs", "verify"),
    "familykit-mumbai-auth-20261219-role": ("generate",),
}
REPO = Path(__file__).resolve().parents[1]
SCANNER_OLD = '''    if route == "POST /scans/{documentId}/aadhaar/reveal":
        if not item.get("aadhaarNumber"):'''
SCANNER_NEW = '''    if route in ("POST /scans/{documentId}/aadhaar/reveal", "GET /scans/{documentId}/original") and \\
            not protected_access.allowed(event, user, item):
        return response(403, protected_access.PIN_REQUIRED)
''' + SCANNER_OLD

session = boto3.Session(region_name=REGION)
kms, iam, s3, lam, api = (session.client(name) for name in ("kms", "iam", "s3", "lambda", "apigatewayv2"))
DRY = False


def say(message):
    print(("[dry-run] " if DRY else "") + message, flush=True)


def alias_key(alias):
    try:
        return kms.describe_key(KeyId=alias)["KeyMetadata"]["Arn"]
    except kms.exceptions.NotFoundException:
        return None


def step_keys():
    for alias, spec, usage, description in (
        (DOCS_ALIAS, "SYMMETRIC_DEFAULT", "ENCRYPT_DECRYPT", "FamilyKit Mumbai documents bucket (Protected tier)"),
        (PASS_ALIAS, "HMAC_256", "GENERATE_VERIFY_MAC", "FamilyKit Mumbai 5-minute PIN pass for Protected originals"),
    ):
        arn = alias_key(alias)
        if arn:
            say(f"{alias} exists: {arn}")
            continue
        say(f"create {alias} ({spec})")
        if DRY:
            continue
        key = kms.create_key(KeySpec=spec, KeyUsage=usage, Description=description,
                             Tags=[{"TagKey": "project", "TagValue": "familykit"}])["KeyMetadata"]
        kms.create_alias(AliasName=alias, TargetKeyId=key["KeyId"])
        if spec == "SYMMETRIC_DEFAULT":
            kms.enable_key_rotation(KeyId=key["KeyId"])
        say(f"created {alias}: {key['Arn']}")


def step_iam():
    docs, mac = alias_key(DOCS_ALIAS), alias_key(PASS_ALIAS)
    if not (docs and mac):
        if DRY:
            docs, mac = docs or "<documents key>", mac or "<pin-pass key>"
        else:
            sys.exit("Run the keys step first.")
    for role, needs in ROLES.items():
        statements = []
        if "docs" in needs:
            statements.append({"Sid": "DocumentsKey", "Effect": "Allow", "Resource": docs,
                               "Action": ["kms:Decrypt", "kms:GenerateDataKey", "kms:DescribeKey"],
                               "Condition": {"StringEquals": {"kms:ViaService": f"s3.{REGION}.amazonaws.com"}}})
        if "verify" in needs:
            statements.append({"Sid": "PinPassVerify", "Effect": "Allow", "Action": "kms:VerifyMac", "Resource": mac})
        if "generate" in needs:
            statements.append({"Sid": "PinPassGenerate", "Effect": "Allow", "Action": "kms:GenerateMac", "Resource": mac})
        say(f"put inline policy familykit-protected-tier on {role}: {[s['Sid'] for s in statements]}")
        if not DRY:
            iam.put_role_policy(RoleName=role, PolicyName="familykit-protected-tier",
                                PolicyDocument=json.dumps({"Version": "2012-10-17", "Statement": statements}))


def step_api():
    routes = api.get_routes(ApiId=AUTH_API)["Items"]
    if any(r["RouteKey"] == "POST /pin/step-up" for r in routes):
        say("POST /pin/step-up exists")
    else:
        template = next(r for r in routes if r["RouteKey"] == "POST /pin")
        say(f"create POST /pin/step-up (JWT {template['AuthorizerId']}, {template['Target']})")
        if not DRY:
            api.create_route(ApiId=AUTH_API, RouteKey="POST /pin/step-up", AuthorizationType="JWT",
                             AuthorizerId=template["AuthorizerId"], Target=template["Target"])
    for api_id in (DOCS_API, CONN_API):
        cors = api.get_api(ApiId=api_id).get("CorsConfiguration") or {}
        headers = [h.lower() for h in cors.get("AllowHeaders", [])]
        if PASS_HEADER in headers:
            say(f"{api_id} CORS already allows {PASS_HEADER}")
            continue
        say(f"{api_id} CORS allow headers {headers} + {PASS_HEADER}")
        if not DRY:
            api.update_api(ApiId=api_id, CorsConfiguration={**cors, "AllowHeaders": headers + [PASS_HEADER]})


def package(directory, overrides):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        names = set()
        for path in sorted(Path(directory).rglob("*")):
            relative = path.relative_to(directory).as_posix()
            if path.is_file() and "__pycache__" not in relative and relative not in overrides:
                archive.write(path, relative)
                names.add(relative)
        for relative, content in overrides.items():
            archive.writestr(zipfile.ZipInfo(relative, date_time=(2026, 1, 1, 0, 0, 0)), content)
    return buffer.getvalue()


def step_lambdas(live):
    mac = alias_key(PASS_ALIAS) or (DRY and "<pin-pass key>") or sys.exit("Run the keys step first.")
    shared = (REPO / "backend/FamilyKit-DocumentScanner/src/protected_access.py").read_bytes()
    scanner_source = (live / "scan/lambda_function.py").read_text(encoding="utf-8")
    if "protected_access" not in scanner_source:
        if scanner_source.count(SCANNER_OLD) != 1 or scanner_source.count("import aadhaar_extraction\n") != 1:
            sys.exit("The live scanner changed shape; patch it by hand.")
        scanner_source = scanner_source.replace("import aadhaar_extraction\n", "import aadhaar_extraction\nimport protected_access\n", 1)
        scanner_source = scanner_source.replace(SCANNER_OLD, SCANNER_NEW, 1)
    builds = {
        "auth": package(live / "auth", {
            "lambda_function.py": (REPO / "backend/familykit-pin-service/lambda_function.py").read_bytes(),
            "protected_access.py": shared}),
        "conn": package(live / "conn", {
            "lambda_function.py": (REPO / "backend/FamilyKit-Connections/lambda_function.py").read_bytes(),
            "dependent_sharing.py": (REPO / "backend/FamilyKit-Connections/dependent_sharing.py").read_bytes(),
            "protected_access.py": shared}),
        "scan": package(live / "scan", {"lambda_function.py": scanner_source.encode(), "protected_access.py": shared}),
    }
    for short, name in FUNCTIONS.items():
        config = lam.get_function_configuration(FunctionName=name)
        env = dict(config.get("Environment", {}).get("Variables", {}))
        say(f"{name}: publish rollback version, set STEP_UP_KEY_ID, upload {len(builds[short]) // 1024} KB")
        if DRY:
            continue
        rollback = lam.publish_version(FunctionName=name, Description="Before Secure Vault phase 3")["Version"]
        say(f"{name}: rollback version {rollback}")
        env["STEP_UP_KEY_ID"] = mac
        lam.update_function_configuration(FunctionName=name, Environment={"Variables": env})
        lam.get_waiter("function_updated_v2").wait(FunctionName=name)
        lam.update_function_code(FunctionName=name, ZipFile=builds[short])
        lam.get_waiter("function_updated_v2").wait(FunctionName=name)
        say(f"{name}: deployed")


def step_bucket():
    docs = alias_key(DOCS_ALIAS) or (DRY and "<documents key>") or sys.exit("Run the keys step first.")
    say(f"{BUCKET}: default encryption aws:kms {docs}, bucket key on")
    if not DRY:
        s3.put_bucket_encryption(Bucket=BUCKET, ServerSideEncryptionConfiguration={"Rules": [{
            "ApplyServerSideEncryptionByDefault": {"SSEAlgorithm": "aws:kms", "KMSMasterKeyID": docs},
            "BucketKeyEnabled": True}]})


def step_reencrypt():
    docs = alias_key(DOCS_ALIAS) or (DRY and "<documents key>") or sys.exit("Run the keys step first.")
    done = skipped = 0
    for page in s3.get_paginator("list_objects_v2").paginate(Bucket=BUCKET):
        for item in page.get("Contents", []):
            head = s3.head_object(Bucket=BUCKET, Key=item["Key"])
            if head.get("ServerSideEncryption") == "aws:kms" and head.get("SSEKMSKeyId") == docs:
                skipped += 1
                continue
            if not DRY:
                # Same key, same metadata and content type; only the encryption changes.
                s3.copy_object(Bucket=BUCKET, Key=item["Key"], CopySource={"Bucket": BUCKET, "Key": item["Key"]},
                               MetadataDirective="COPY", ServerSideEncryption="aws:kms", SSEKMSKeyId=docs,
                               BucketKeyEnabled=True)
            done += 1
    say(f"re-encrypted {done} objects, {skipped} already under the documents key")


def main():
    global DRY
    parser = argparse.ArgumentParser()
    parser.add_argument("--live-dir", type=Path)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--only", default="keys,iam,api,lambdas,bucket,reencrypt")
    args = parser.parse_args()
    DRY = args.dry_run
    for step in args.only.split(","):
        print(f"== {step}", flush=True)
        if step == "lambdas":
            if not args.live_dir:
                sys.exit("--live-dir is required for the lambdas step.")
            step_lambdas(args.live_dir)
        else:
            {"keys": step_keys, "iam": step_iam, "api": step_api, "bucket": step_bucket,
             "reencrypt": step_reencrypt}[step]()
    if not DRY and "iam" in args.only:
        time.sleep(1)


if __name__ == "__main__":
    main()
