"""
Deploy Secure Vault Phase 4 (Emergency access) to Mumbai (ap-south-1).

Steps, each safe to re-run:
  iam      Let the vault role read the connections table and invoke the push Lambda.
  routes   Add the /vault/emergency routes to the personal API, using the same JWT authorizer
           and integration as GET /vault.
  lambdas  Publish rollback versions, then deploy the vault Lambda (with CONNECTIONS_TABLE and
           PUSH_FUNCTION) and the push Lambda (vault alert entry point).

Usage:
  python scripts/deploy-mumbai-emergency-access.py --live-dir <dir with vault/ push/> [--dry-run] [--only step,...]

--live-dir holds the currently deployed packages, unzipped; both matched the repo before this change,
so the repo files are laid over them (keeping the push Lambda's node_modules).
"""
import argparse
import io
import json
import sys
import zipfile
from pathlib import Path

import boto3

REGION, ACCOUNT = "ap-south-1", "675396683164"
API = "u3ikvf75o4"
VAULT_FN, PUSH_FN = "familykit-mumbai-vault", "familykit-mumbai-push"
VAULT_ROLE = "familykit-mumbai-vault-role"
CONNECTIONS_TABLE = "familykit-mumbai-connections"
ROUTES = [
    "GET /vault/emergency", "PUT /vault/emergency/identity", "PUT /vault/emergency/grant",
    "DELETE /vault/emergency/grant", "POST /vault/emergency/decline", "POST /vault/emergency/request",
    "POST /vault/emergency/cancel", "GET /vault/emergency/access", "GET /vault/emergency/items/{itemId}/blobs/{side}",
]
REPO = Path(__file__).resolve().parents[1]

session = boto3.Session(region_name=REGION)
iam, lam, api = (session.client(name) for name in ("iam", "lambda", "apigatewayv2"))
DRY = False


def say(message):
    print(("[dry-run] " if DRY else "") + message, flush=True)


def step_iam():
    policy = {"Version": "2012-10-17", "Statement": [
        {"Sid": "ReadConnections", "Effect": "Allow", "Action": "dynamodb:GetItem",
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{CONNECTIONS_TABLE}"},
        {"Sid": "NotifyOwner", "Effect": "Allow", "Action": "lambda:InvokeFunction",
         "Resource": f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{PUSH_FN}"},
    ]}
    say(f"put inline policy familykit-emergency-access on {VAULT_ROLE}")
    if not DRY:
        iam.put_role_policy(RoleName=VAULT_ROLE, PolicyName="familykit-emergency-access", PolicyDocument=json.dumps(policy))


def step_routes():
    existing = {r["RouteKey"]: r for r in api.get_routes(ApiId=API)["Items"]}
    template = existing["GET /vault"]
    for key in ROUTES:
        if key in existing:
            say(f"{key} exists")
            continue
        say(f"create {key} (JWT {template['AuthorizerId']}, {template['Target']})")
        if not DRY:
            api.create_route(ApiId=API, RouteKey=key, AuthorizationType="JWT",
                             AuthorizerId=template["AuthorizerId"], Target=template["Target"])


def package(directory, overrides):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(Path(directory).rglob("*")):
            relative = path.relative_to(directory).as_posix()
            if path.is_file() and "__pycache__" not in relative and relative not in overrides:
                archive.write(path, relative)
        for relative, content in overrides.items():
            archive.writestr(zipfile.ZipInfo(relative, date_time=(2026, 1, 1, 0, 0, 0)), content)
    return buffer.getvalue()


def deploy(name, build, extra_env=None):
    say(f"{name}: publish rollback version, upload {len(build) // 1024} KB" + (f", env {sorted(extra_env)}" if extra_env else ""))
    if DRY:
        return
    rollback = lam.publish_version(FunctionName=name, Description="Before Secure Vault phase 4")["Version"]
    say(f"{name}: rollback version {rollback}")
    if extra_env:
        env = dict(lam.get_function_configuration(FunctionName=name).get("Environment", {}).get("Variables", {}))
        lam.update_function_configuration(FunctionName=name, Environment={"Variables": {**env, **extra_env}})
        lam.get_waiter("function_updated_v2").wait(FunctionName=name)
    lam.update_function_code(FunctionName=name, ZipFile=build)
    lam.get_waiter("function_updated_v2").wait(FunctionName=name)
    say(f"{name}: deployed")


def step_lambdas(live):
    deploy(PUSH_FN, package(live / "push", {"index.js": (REPO / "backend/FamilyKit-Push/index.js").read_bytes()}))
    deploy(VAULT_FN, package(live / "vault", {"lambda_function.py": (REPO / "backend/FamilyKit-Vault/lambda_function.py").read_bytes()}),
           {"CONNECTIONS_TABLE": CONNECTIONS_TABLE, "PUSH_FUNCTION": PUSH_FN})


def main():
    global DRY
    parser = argparse.ArgumentParser()
    parser.add_argument("--live-dir", type=Path)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--only", default="iam,routes,lambdas")
    args = parser.parse_args()
    DRY = args.dry_run
    for step in args.only.split(","):
        print(f"== {step}", flush=True)
        if step == "lambdas":
            if not args.live_dir:
                sys.exit("--live-dir is required for the lambdas step.")
            step_lambdas(args.live_dir)
        else:
            {"iam": step_iam, "routes": step_routes}[step]()


if __name__ == "__main__":
    main()
