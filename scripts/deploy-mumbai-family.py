"""Provision the isolated Mumbai family member and picture APIs."""
import io
import json
import time
import zipfile
from pathlib import Path

import boto3

REGION = "ap-south-1"
ACCOUNT = "675396683164"
PREFIX = "familykit-mumbai-family"
TABLE = PREFIX + "-members"
BUCKET = PREFIX + "-photos-" + ACCOUNT
ORIGIN = "https://family-kit-prelim-page.amplify.app"
ROOT = Path(__file__).resolve().parents[1]
session = boto3.Session(profile_name="familykit-mumbai", region_name=REGION)
if session.client("sts").get_caller_identity()["Account"] != ACCOUNT:
    raise RuntimeError("Unexpected AWS account")

ddb = session.client("dynamodb")
s3 = session.client("s3")
iam = session.client("iam")
lambda_client = session.client("lambda")
gateway = session.client("apigatewayv2")

def policy(statements):
    return json.dumps({"Version": "2012-10-17", "Statement": statements})

def allow(actions, resource):
    return {"Effect": "Allow", "Action": actions, "Resource": resource}

table_arn = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{TABLE}"
ddb.create_table(TableName=TABLE, BillingMode="PAY_PER_REQUEST",
                 AttributeDefinitions=[{"AttributeName": key, "AttributeType": "S"} for key in ("userId", "memberId")],
                 KeySchema=[{"AttributeName": "userId", "KeyType": "HASH"}, {"AttributeName": "memberId", "KeyType": "RANGE"}])
ddb.get_waiter("table_exists").wait(TableName=TABLE)
print("Member table ready", flush=True)
s3.create_bucket(Bucket=BUCKET, CreateBucketConfiguration={"LocationConstraint": REGION})
s3.put_public_access_block(Bucket=BUCKET, PublicAccessBlockConfiguration={
    "BlockPublicAcls": True, "IgnorePublicAcls": True, "BlockPublicPolicy": True, "RestrictPublicBuckets": True})
s3.put_bucket_encryption(Bucket=BUCKET, ServerSideEncryptionConfiguration={"Rules": [{"ApplyServerSideEncryptionByDefault": {"SSEAlgorithm": "AES256"}}]})
s3.put_bucket_cors(Bucket=BUCKET, CORSConfiguration={"CORSRules": [{"AllowedOrigins": [ORIGIN], "AllowedMethods": ["GET", "HEAD", "POST"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 300}]})
print("Private photo bucket ready", flush=True)

def deploy_function(suffix, source, variables, permissions):
    name = PREFIX + "-" + suffix
    role_name = name + "-role"
    role = iam.create_role(RoleName=role_name, AssumeRolePolicyDocument=policy([
        {"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]))["Role"]
    log_arn = f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{name}"
    iam.put_role_policy(RoleName=role_name, PolicyName="MumbaiFamilyRuntime", PolicyDocument=policy(permissions + [
        allow(["logs:CreateLogGroup"], log_arn), allow(["logs:CreateLogStream", "logs:PutLogEvents"], log_arn + ":*")]))
    package = io.BytesIO()
    with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.write(ROOT / source, "lambda_function.py")
    for attempt in range(12):
        try:
            result = lambda_client.create_function(FunctionName=name, Runtime="python3.14", Role=role["Arn"],
                Handler="lambda_function.lambda_handler", Code={"ZipFile": package.getvalue()}, Timeout=30,
                MemorySize=256, Environment={"Variables": variables})
            break
        except lambda_client.exceptions.InvalidParameterValueException as error:
            if "cannot be assumed" not in str(error) or attempt == 11:
                raise
            time.sleep(5)
    lambda_client.get_waiter("function_active_v2").wait(FunctionName=name)
    print(name + " ready", flush=True)
    return result["FunctionArn"]

members = deploy_function("members", "backend/FamilyKit-FamilyMembers/lambda_function.py", {"TABLE_NAME": TABLE}, [
    allow(["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"], table_arn)])
photos = deploy_function("photos", "backend/FamilyKit-ProfilePictures/lambda_function.py", {"FAMILY_MEMBERS_TABLE": TABLE, "PROFILE_PICTURES_BUCKET": BUCKET}, [
    allow(["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"], table_arn),
    allow(["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], f"arn:aws:s3:::{BUCKET}/profile-pictures/*")])

api = gateway.create_api(Name=PREFIX, ProtocolType="HTTP", CorsConfiguration={"AllowOrigins": [ORIGIN],
    "AllowMethods": ["GET", "POST", "PUT", "DELETE", "OPTIONS"], "AllowHeaders": ["authorization", "content-type"]})
api_id = api["ApiId"]
authorizer = gateway.create_authorizer(ApiId=api_id, Name="MumbaiCognito", AuthorizerType="JWT", IdentitySource=["$request.header.Authorization"],
    JwtConfiguration={"Audience": ["5dnlm5n9i605hgsge6ntlco2a4"], "Issuer": f"https://cognito-idp.{REGION}.amazonaws.com/ap-south-1_aIY55IC92"})["AuthorizerId"]
for function, routes in [(members, ["GET /family/members", "POST /family/members", "GET /family/members/{memberId}", "PUT /family/members/{memberId}", "DELETE /family/members/{memberId}"]),
                         (photos, ["POST /profile-picture/upload", "POST /profile-picture/confirm", "GET /profile-picture/photo", "DELETE /profile-picture/photo"])]:
    integration = gateway.create_integration(ApiId=api_id, IntegrationType="AWS_PROXY", IntegrationUri=function, PayloadFormatVersion="2.0")["IntegrationId"]
    for route in routes:
        gateway.create_route(ApiId=api_id, RouteKey=route, Target="integrations/" + integration, AuthorizationType="JWT", AuthorizerId=authorizer)
    lambda_client.add_permission(FunctionName=function, StatementId="MumbaiFamilyGateway", Action="lambda:InvokeFunction", Principal="apigateway.amazonaws.com",
                                 SourceArn=f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{api_id}/*/*/*", SourceAccount=ACCOUNT)
gateway.create_stage(ApiId=api_id, StageName="$default", AutoDeploy=True, DefaultRouteSettings={"ThrottlingBurstLimit": 50, "ThrottlingRateLimit": 25})
print("API endpoint", api["ApiEndpoint"], flush=True)
