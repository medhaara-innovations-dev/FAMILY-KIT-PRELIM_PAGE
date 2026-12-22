"""Publish the access-permission changes to the three existing Mumbai Lambdas."""
import io
import json
from pathlib import Path
import subprocess
from urllib.request import urlopen
import zipfile

import boto3


ACCOUNT = "675396683164"
REGION = "ap-south-1"
ROOT = Path(__file__).resolve().parents[1]
CONNECTIONS = "familykit-mumbai-connections"
SCANNER = "familykit-mumbai-scanner"
UPLOADS = "familykit-mumbai-documents"
FILES = [
    (SCANNER, "backend/FamilyKit-DocumentScanner/src/lambda_function.py", "lambda_function.py"),
    (UPLOADS, "backend/document_uploader/lambda_function.py", "lambda_function.py"),
    (CONNECTIONS, "backend/FamilyKit-Connections/dependent_sharing.py", "dependent_sharing.py"),
]


def normalized(content):
    return content.replace(b"\r\n", b"\n")


def arn(name):
    return f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{name}"


def main():
    session = boto3.Session(profile_name="familykit-mumbai", region_name=REGION)
    assert session.client("sts").get_caller_identity()["Account"] == ACCOUNT
    client = session.client("lambda")
    prepared = []
    for name, source, entry in FILES:
        function = client.get_function(FunctionName=name)
        config = function["Configuration"]
        assert config["FunctionArn"] == arn(name)
        assert config["State"] == "Active" and config["LastUpdateStatus"] == "Successful"
        with urlopen(function["Code"]["Location"], timeout=30) as stream:
            original = stream.read()
        local = (ROOT / source).read_bytes()
        committed = subprocess.check_output(["git", "show", f"HEAD:{source}"], cwd=ROOT)
        with zipfile.ZipFile(io.BytesIO(original)) as archive:
            live = archive.read(entry)
            if normalized(live) == normalized(local):
                prepared.append((name, config, None))
                continue
            if normalized(live) != normalized(committed):
                raise RuntimeError(f"Live {name} differs from the committed source; review before deployment.")
            output = io.BytesIO()
            with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as updated:
                for info in archive.infolist():
                    updated.writestr(info, local if info.filename == entry else archive.read(info.filename))
        prepared.append((name, config, output.getvalue()))

    config = prepared[-1][1]
    assert config["Role"] == f"arn:aws:iam::{ACCOUNT}:role/{CONNECTIONS}-role"
    variables = config["Environment"]["Variables"]
    assert variables["PUBLIC_LAZY_ENROLLMENT"] == "1" and variables["SCANS_TABLE"] == SCANNER
    assert variables["UPLOADS_TABLE"] == UPLOADS

    # Only the two original-document services can receive delegated document changes.
    session.client("iam").put_role_policy(RoleName=CONNECTIONS + "-role", PolicyName="MumbaiSharedDocumentChanges",
        PolicyDocument=json.dumps({"Version": "2012-10-17", "Statement": [{"Effect": "Allow",
            "Action": "lambda:InvokeFunction", "Resource": [arn(SCANNER), arn(UPLOADS)]}]}))
    if variables.get("UPLOADS_FUNCTION") != UPLOADS:
        client.update_function_configuration(FunctionName=CONNECTIONS, RevisionId=config["RevisionId"],
            Environment={"Variables": {**variables, "UPLOADS_FUNCTION": UPLOADS}})
        client.get_waiter("function_updated_v2").wait(FunctionName=CONNECTIONS)

    for name, original, package in prepared:
        current = client.get_function_configuration(FunctionName=name)
        assert current["FunctionArn"] == arn(name)
        assert current["CodeSha256"] == original["CodeSha256"]
        if package is not None:
            result = client.update_function_code(FunctionName=name, ZipFile=package, RevisionId=current["RevisionId"])
            client.get_waiter("function_updated_v2").wait(FunctionName=name)
            verified = client.get_function_configuration(FunctionName=name)
            assert verified["CodeSha256"] == result["CodeSha256"] and verified["LastUpdateStatus"] == "Successful"
        print(f"{name}: active, updated code verified", flush=True)


if __name__ == "__main__":
    main()
