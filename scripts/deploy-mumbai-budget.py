"""Create the Mumbai Budget resources (backend/FamilyKit-Budget/README.md).

Creates: DynamoDB table, private S3 bucket, IAM role, Lambda function and
routes on the existing personal HTTP API. Safe to re-run: existing
resources are reused and the Lambda code is updated. No existing table, bucket,
Lambda or route is changed.

Usage: python scripts/deploy-mumbai-budget.py [--dry-run] [--profile FamilyKitbackendconnector]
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
NAME = "familykit-mumbai-budget"
BUCKET = f"{NAME}-{ACCOUNT}"
API_ID = "u3ikvf75o4"
ORIGINS = ["https://family-kit-prelim-page.amplify.app"]
ROUTES = ["GET /budget", "POST /budget/expenses", "PUT /budget/expenses/{expenseId}", "DELETE /budget/expenses/{expenseId}",
          "GET /budget/expenses/{expenseId}/attachment", "POST /budget/attachments", "PUT /budget/limit",
          "GET /budget/access", "PUT /budget/access"]
CONNECTIONS, MEMBERS, PROFILES = "familykit-mumbai-connections", "familykit-mumbai-family-members", "familykit-mumbai-auth-20261219-pin"
ROOT = Path(__file__).resolve().parents[1]

parser = argparse.ArgumentParser()
parser.add_argument("--profile", default="FamilyKitbackendconnector")
parser.add_argument("--local-origin", action="append", default=[], help="Extra CORS origin, e.g. http://localhost:5174")
parser.add_argument("--dry-run", action="store_true", help="Check the account and list what would be created")
args = parser.parse_args()
session = boto3.Session(profile_name=args.profile, region_name=REGION)
assert session.client("sts").get_caller_identity()["Account"] == ACCOUNT, "Wrong AWS account"
ddb, s3, iam = session.client("dynamodb"), session.client("s3"), session.client("iam")
lam, gateway = session.client("lambda"), session.client("apigatewayv2")
origins = ORIGINS + args.local_origin

if args.dry_run:
    for table in (CONNECTIONS, MEMBERS, PROFILES):
        print("reads (GetItem only)", ddb.describe_table(TableName=table)["Table"]["TableName"])
    have = {r["RouteKey"] for r in gateway.get_routes(ApiId=API_ID, MaxResults="500")["Items"]}
    print("would create table, role and Lambda", NAME, "and private bucket", BUCKET)
    print("already there:", NAME in ddb.list_tables()["TableNames"], "- new routes:", [r for r in ROUTES if r not in have])
    raise SystemExit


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
# Files of expenses that were never saved.
s3.put_bucket_lifecycle_configuration(Bucket=BUCKET, LifecycleConfiguration={"Rules": [
    {"ID": "EmptyPending", "Status": "Enabled", "Filter": {"Prefix": "pending/"}, "Expiration": {"Days": 1}}]})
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
iam.put_role_policy(RoleName=role_name, PolicyName="BudgetRuntime", PolicyDocument=policy([
    {"Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem", "dynamodb:DeleteItem"],
     "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{NAME}"},
    {"Effect": "Allow", "Action": "dynamodb:GetItem",
     "Resource": [f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{name}" for name in (CONNECTIONS, MEMBERS)]},
    # The profiles table also holds PIN material, so only the name can be read.
    {"Effect": "Allow", "Action": "dynamodb:GetItem", "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{PROFILES}",
     "Condition": {"ForAllValues:StringEquals": {"dynamodb:Attributes": ["userId", "yourName"]},
                   "StringEquals": {"dynamodb:Select": "SPECIFIC_ATTRIBUTES"}}},
    {"Effect": "Allow", "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"], "Resource": f"arn:aws:s3:::{BUCKET}/*"},
    {"Effect": "Allow", "Action": "logs:CreateLogGroup", "Resource": log},
    {"Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"], "Resource": log + ":*"}]))

# Lambda ---------------------------------------------------------------------
package = io.BytesIO()
with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED) as archive:
    archive.write(ROOT / "backend" / "FamilyKit-Budget" / "lambda_function.py", "lambda_function.py")
env = {"Variables": {"BUDGET_TABLE_NAME": NAME, "BUDGET_BUCKET": BUCKET, "CONNECTIONS_TABLE": CONNECTIONS,
                     "MEMBERS_TABLE": MEMBERS, "PROFILES_TABLE": PROFILES}}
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
integration = next((i["IntegrationId"] for i in gateway.get_integrations(ApiId=API_ID, MaxResults="500")["Items"] if i.get("IntegrationUri") == arn), None)
if not integration:
    integration = gateway.create_integration(ApiId=API_ID, IntegrationType="AWS_PROXY", IntegrationUri=arn,
                                             PayloadFormatVersion="2.0")["IntegrationId"]
existing = {r["RouteKey"] for r in gateway.get_routes(ApiId=API_ID, MaxResults="500")["Items"]}
for route in ROUTES:
    if route not in existing:
        gateway.create_route(ApiId=API_ID, RouteKey=route, Target="integrations/" + integration,
                             AuthorizationType="JWT", AuthorizerId=authorizer)
        print("route", route)
try:
    lam.add_permission(FunctionName=NAME, StatementId="BudgetGateway", Action="lambda:InvokeFunction",
                       Principal="apigateway.amazonaws.com", SourceAccount=ACCOUNT,
                       SourceArn=f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API_ID}/*/*/budget*")
except lam.exceptions.ResourceConflictException:
    pass
print("Budget ready on", f"https://{API_ID}.execute-api.{REGION}.amazonaws.com")
