"""Create the Mumbai Secure Vault resources (docs/16-SECURE-VAULT.md).

Creates: DynamoDB table, private S3 bucket, IAM role, Lambda function and
routes on the existing personal HTTP API. Safe to re-run: existing
resources are reused and the Lambda code is updated.

Usage: python scripts/deploy-mumbai-vault.py [--profile FamilyKitbackendconnector]
"""
import argparse
import io
import json
import time
import zipfile
from pathlib import Path

import boto3

REGION = "ap-south-1"
ACCOUNT = "675396683164"
NAME = "familykit-mumbai-vault"
BUCKET = f"{NAME}-{ACCOUNT}"
API_ID = "u3ikvf75o4"
ORIGINS = ["https://family-kit-prelim-page.amplify.app"]
ROUTES = ["GET /vault", "PUT /vault", "DELETE /vault", "GET /vault/items", "PUT /vault/items/{itemId}",
          "DELETE /vault/items/{itemId}", "POST /vault/items/{itemId}/blobs", "GET /vault/items/{itemId}/blobs/{side}"]
ROOT = Path(__file__).resolve().parents[1]

parser = argparse.ArgumentParser()
parser.add_argument("--profile", default="FamilyKitbackendconnector")
parser.add_argument("--local-origin", action="append", default=[], help="Extra CORS origin, e.g. http://localhost:5174")
args = parser.parse_args()
session = boto3.Session(profile_name=args.profile, region_name=REGION)
assert session.client("sts").get_caller_identity()["Account"] == ACCOUNT, "Wrong AWS account"
ddb, s3, iam = session.client("dynamodb"), session.client("s3"), session.client("iam")
lam, gateway = session.client("lambda"), session.client("apigatewayv2")
origins = ORIGINS + args.local_origin


def policy(statements):
    return json.dumps({"Version": "2012-10-17", "Statement": statements})


# DynamoDB -----------------------------------------------------------------
try:
    ddb.create_table(TableName=NAME, BillingMode="PAY_PER_REQUEST", DeletionProtectionEnabled=True,
                     AttributeDefinitions=[{"AttributeName": k, "AttributeType": "S"} for k in ("userId", "recordId")],
                     KeySchema=[{"AttributeName": "userId", "KeyType": "HASH"}, {"AttributeName": "recordId", "KeyType": "RANGE"}])
    ddb.get_waiter("table_exists").wait(TableName=NAME)
    print("table created")
except ddb.exceptions.ResourceInUseException:
    print("table exists")
ddb.update_continuous_backups(TableName=NAME, PointInTimeRecoverySpecification={"PointInTimeRecoveryEnabled": True})

# S3 -------------------------------------------------------------------------
try:
    s3.create_bucket(Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION})
    print("bucket created")
except s3.exceptions.BucketAlreadyOwnedByYou:
    print("bucket exists")
s3.put_public_access_block(Bucket=BUCKET, PublicAccessBlockConfiguration={
    "BlockPublicAcls": True, "IgnorePublicAcls": True, "BlockPublicPolicy": True, "RestrictPublicBuckets": True})
s3.put_bucket_encryption(Bucket=BUCKET, ServerSideEncryptionConfiguration={
    "Rules": [{"ApplyServerSideEncryptionByDefault": {"SSEAlgorithm": "AES256"}, "BucketKeyEnabled": True}]})
s3.put_bucket_ownership_controls(Bucket=BUCKET, OwnershipControls={"Rules": [{"ObjectOwnership": "BucketOwnerEnforced"}]})
s3.put_bucket_cors(Bucket=BUCKET, CORSConfiguration={"CORSRules": [
    {"AllowedOrigins": origins, "AllowedMethods": ["GET", "POST"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 600}]})
s3.put_bucket_policy(Bucket=BUCKET, Policy=policy([{
    "Sid": "DenyInsecureTransport", "Effect": "Deny", "Principal": "*", "Action": "s3:*",
    "Resource": [f"arn:aws:s3:::{BUCKET}", f"arn:aws:s3:::{BUCKET}/*"],
    "Condition": {"Bool": {"aws:SecureTransport": "false"}}}]))

# IAM ------------------------------------------------------------------------
role_name = NAME + "-role"
try:
    role = iam.create_role(RoleName=role_name, AssumeRolePolicyDocument=policy([
        {"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]))["Role"]
    print("role created")
except iam.exceptions.EntityAlreadyExistsException:
    role = iam.get_role(RoleName=role_name)["Role"]
log = f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{NAME}"
iam.put_role_policy(RoleName=role_name, PolicyName="VaultRuntime", PolicyDocument=policy([
    {"Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"],
     "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{NAME}"},
    {"Effect": "Allow", "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"], "Resource": f"arn:aws:s3:::{BUCKET}/*"},
    {"Effect": "Allow", "Action": "logs:CreateLogGroup", "Resource": log},
    {"Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"], "Resource": log + ":*"}]))

# Lambda ---------------------------------------------------------------------
package = io.BytesIO()
with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED) as archive:
    archive.write(ROOT / "backend" / "FamilyKit-Vault" / "lambda_function.py", "lambda_function.py")
env = {"Variables": {"VAULT_TABLE_NAME": NAME, "VAULT_BUCKET": BUCKET}}
try:
    function = lam.get_function(FunctionName=NAME)["Configuration"]
    lam.update_function_code(FunctionName=NAME, ZipFile=package.getvalue())
    lam.get_waiter("function_updated_v2").wait(FunctionName=NAME)
    lam.update_function_configuration(FunctionName=NAME, Environment=env)
    print("function updated")
except lam.exceptions.ResourceNotFoundException:
    for attempt in range(12):
        try:
            function = lam.create_function(FunctionName=NAME, Runtime="python3.14", Role=role["Arn"],
                                           Handler="lambda_function.lambda_handler", Code={"ZipFile": package.getvalue()},
                                           Timeout=15, MemorySize=256, Environment=env)
            break
        except lam.exceptions.InvalidParameterValueException as error:
            if "cannot be assumed" not in str(error) or attempt == 11:
                raise
            time.sleep(5)
    print("function created")
lam.get_waiter("function_active_v2").wait(FunctionName=NAME)
arn = lam.get_function(FunctionName=NAME)["Configuration"]["FunctionArn"]

# API Gateway ----------------------------------------------------------------
authorizer = next(a["AuthorizerId"] for a in gateway.get_authorizers(ApiId=API_ID)["Items"] if a["AuthorizerType"] == "JWT")
integration = next((i["IntegrationId"] for i in gateway.get_integrations(ApiId=API_ID)["Items"] if i.get("IntegrationUri") == arn), None)
if not integration:
    integration = gateway.create_integration(ApiId=API_ID, IntegrationType="AWS_PROXY", IntegrationUri=arn,
                                             PayloadFormatVersion="2.0")["IntegrationId"]
existing = {r["RouteKey"] for r in gateway.get_routes(ApiId=API_ID)["Items"]}
for route in ROUTES:
    if route not in existing:
        gateway.create_route(ApiId=API_ID, RouteKey=route, Target="integrations/" + integration,
                             AuthorizationType="JWT", AuthorizerId=authorizer)
        print("route", route)
try:
    lam.add_permission(FunctionName=NAME, StatementId="VaultGateway", Action="lambda:InvokeFunction",
                       Principal="apigateway.amazonaws.com", SourceAccount=ACCOUNT,
                       SourceArn=f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API_ID}/*/*/vault*")
except lam.exceptions.ResourceConflictException:
    pass
print("Secure Vault ready on", f"https://{API_ID}.execute-api.{REGION}.amazonaws.com")
