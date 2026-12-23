"""Enable reference founding enrollment on the existing Mumbai resources."""
import io
import json
import zipfile
from pathlib import Path
from urllib.request import urlopen

import boto3

REGION = "ap-south-1"
ACCOUNT = "675396683164"
AUTH = "familykit-mumbai-auth-20261219"
CONNECTIONS = "familykit-mumbai-connections"
ROOT = Path(__file__).resolve().parents[1]
session = boto3.Session(profile_name="familykit-mumbai", region_name=REGION)
assert session.client("sts").get_caller_identity()["Account"] == ACCOUNT
lam = session.client("lambda")
iam = session.client("iam")
ddb = session.resource("dynamodb")
table = ddb.Table(CONNECTIONS)
arn = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{CONNECTIONS}"

def config(name):
    result = lam.get_function_configuration(FunctionName=name)
    assert result["FunctionArn"] == f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{name}"
    assert result["Role"] == f"arn:aws:iam::{ACCOUNT}:role/{name}-role"
    return result

def ensure_code(name, source):
    # Preserve any other modules and dependencies in the deployed archive.
    with urlopen(lam.get_function(FunctionName=name)["Code"]["Location"], timeout=30) as response:
        existing = response.read()
    with zipfile.ZipFile(io.BytesIO(existing)) as current:
        content = current.read("lambda_function.py")
        if content.replace(b"\r\n", b"\n") == source.read_bytes().replace(b"\r\n", b"\n"):
            return
        # The existing backend may contain Mumbai-only fixes; avoid replacing it wholesale.
        required = b'FAMILY_CONNECTIONS_TABLE' if name == AUTH else b'founding_display_counts'
        if required not in content:
            raise RuntimeError(f"Deployed {name} lacks reference founding code; review its package before updating")

def grant(name, actions):
    iam.put_role_policy(RoleName=name + "-role", PolicyName="MumbaiFoundingEnrollment",
        PolicyDocument=json.dumps({"Version": "2012-10-17", "Statement": [
            {"Effect": "Allow", "Action": actions, "Resource": arn}]}))

auth = config(AUTH)
connections = config(CONNECTIONS)
assert connections["Environment"]["Variables"]["TABLE_NAME"] == CONNECTIONS
assert auth["Environment"]["Variables"]["USER_POOL_ID"] == "ap-south-1_aIY55IC92"
ensure_code(AUTH, ROOT / "backend/familykit-pin-service/lambda_function.py")
ensure_code(CONNECTIONS, ROOT / "backend/FamilyKit-Connections/lambda_function.py")
control = table.get_item(Key={"pk": "CONTROL"}, ConsistentRead=True)["Item"]
assert control["mode"] in ("public", "founding")
grant(AUTH, ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:ConditionCheckItem"])
grant(CONNECTIONS, ["dynamodb:Scan"])
variables = auth["Environment"]["Variables"]
if variables.get("FAMILY_CONNECTIONS_TABLE") != CONNECTIONS:
    variables["FAMILY_CONNECTIONS_TABLE"] = CONNECTIONS
    lam.update_function_configuration(FunctionName=AUTH, Environment={"Variables": variables}, RevisionId=auth["RevisionId"])
    lam.get_waiter("function_updated_v2").wait(FunctionName=AUTH)
if control["mode"] == "public":
    table.update_item(Key={"pk": "CONTROL"}, UpdateExpression="SET #mode = :founding",
        ConditionExpression="#mode = :public AND families = :count",
        ExpressionAttributeNames={"#mode": "mode"},
        ExpressionAttributeValues={":founding": "founding", ":public": "public", ":count": control["families"]})
print("Founding enrollment enabled in Mumbai; stored reservation count preserved.", flush=True)
