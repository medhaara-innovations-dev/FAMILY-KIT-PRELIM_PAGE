"""Create the Mumbai-only connections API. Run once after verifying the account."""
import io
import json
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

import boto3

REGION = "ap-south-1"
ACCOUNT = "675396683164"
NAME = "familykit-mumbai-connections"
PIN = "familykit-mumbai-auth-20261219-pin"
MEMBERS = "familykit-mumbai-family-members"
BUCKET = "familykit-mumbai-family-photos-" + ACCOUNT
POOL = "ap-south-1_aIY55IC92"
CLIENT = "5dnlm5n9i605hgsge6ntlco2a4"
ORIGIN = "https://family-kit-prelim-page.amplify.app"
source = Path(__file__).resolve().parents[1] / "backend/FamilyKit-Connections"
session = boto3.Session(profile_name="familykit-mumbai", region_name=REGION)
assert session.client("sts").get_caller_identity()["Account"] == ACCOUNT

with tempfile.TemporaryDirectory() as temp:
    subprocess.run([sys.executable, "-m", "pip", "install", "--target", temp, "--platform", "manylinux_2_28_x86_64", "--python-version", "3.14", "--only-binary=:all:", "-r", str(source / "requirements.txt")], check=True)
    package = io.BytesIO()
    with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED) as archive:
        for file in Path(temp).rglob("*"):
            if file.is_file():
                archive.write(file, file.relative_to(temp))
        for file in source.rglob("*"):
            if file.is_file() and (file.suffix == ".py" or "preview-assets" in file.parts):
                archive.write(file, file.relative_to(source))

ddb = session.client("dynamodb")
iam = session.client("iam")
lam = session.client("lambda")
api = session.client("apigatewayv2")
for table in (PIN, MEMBERS):
    ddb.describe_table(TableName=table)
ddb.create_table(TableName=NAME, BillingMode="PAY_PER_REQUEST", AttributeDefinitions=[{"AttributeName": "pk", "AttributeType": "S"}], KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}])
ddb.get_waiter("table_exists").wait(TableName=NAME)
ddb.put_item(TableName=NAME, Item={"pk": {"S": "CONTROL"}, "mode": {"S": "public"}, "families": {"N": "0"}})
ddb.update_continuous_backups(TableName=NAME, PointInTimeRecoverySpecification={"PointInTimeRecoveryEnabled": True})

def arn(table):
    return f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{table}"

def allow(actions, resource, **extra):
    return {"Effect": "Allow", "Action": actions, "Resource": resource, **extra}

def policy(statements):
    return json.dumps({"Version": "2012-10-17", "Statement": statements})

role = iam.create_role(RoleName=NAME + "-role", AssumeRolePolicyDocument=policy([{"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]))["Role"]
log = f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{NAME}"
profile_fields = ["userId", "yourName", "familyName", "dateOfBirth", "height", "weight", "bloodGroup", "address", "mobile", "instagramUrl", "facebookUrl", "linkedinUrl"]
iam.put_role_policy(RoleName=role["RoleName"], PolicyName="MumbaiConnectionsRuntime", PolicyDocument=policy([
    allow(["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:ConditionCheckItem"], arn(NAME)),
    allow(["dynamodb:GetItem"], arn(PIN), Condition={"ForAllValues:StringEquals": {"dynamodb:Attributes": profile_fields}, "Null": {"dynamodb:Attributes": "false"}}),
    allow(["dynamodb:GetItem", "dynamodb:Query", "dynamodb:UpdateItem"], arn(MEMBERS)),
    allow(["cognito-idp:ListUsers", "cognito-idp:AdminGetUser"], f"arn:aws:cognito-idp:{REGION}:{ACCOUNT}:userpool/{POOL}"),
    allow(["lambda:InvokeFunction"], f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:familykit-mumbai-scanner"),
    allow(["s3:GetObject"], f"arn:aws:s3:::{BUCKET}/profile-pictures/*"),
    allow(["s3:PutObject", "s3:DeleteObject"], f"arn:aws:s3:::{BUCKET}/profile-pictures/*/*/dependent-*"),
    allow(["logs:CreateLogGroup"], log), allow(["logs:CreateLogStream", "logs:PutLogEvents"], log + ":*")]))
for attempt in range(12):
    try:
        function = lam.create_function(FunctionName=NAME, Runtime="python3.14", Role=role["Arn"], Handler="lambda_function.lambda_handler", Code={"ZipFile": package.getvalue()}, Timeout=30, MemorySize=256, Environment={"Variables": {"TABLE_NAME": NAME, "ACTIVATION_TABLE": PIN, "MEMBERS_TABLE": MEMBERS, "PROFILE_PICTURES_BUCKET": BUCKET, "USER_POOL_ID": POOL, "INVITATION_WEB_ORIGIN": ORIGIN, "PUBLIC_LAZY_ENROLLMENT": "1"}})
        break
    except lam.exceptions.InvalidParameterValueException as error:
        if "cannot be assumed" not in str(error) or attempt == 11:
            raise
        time.sleep(5)
lam.get_waiter("function_active_v2").wait(FunctionName=NAME)
gateway = api.create_api(Name=NAME, ProtocolType="HTTP", CorsConfiguration={"AllowOrigins": [ORIGIN], "AllowMethods": ["GET", "POST", "OPTIONS"], "AllowHeaders": ["authorization", "content-type"]})
api_id = gateway["ApiId"]
authorizer = api.create_authorizer(ApiId=api_id, Name="MumbaiCognito", AuthorizerType="JWT", IdentitySource=["$request.header.Authorization"], JwtConfiguration={"Audience": [CLIENT], "Issuer": f"https://cognito-idp.{REGION}.amazonaws.com/{POOL}"})["AuthorizerId"]
integration = api.create_integration(ApiId=api_id, IntegrationType="AWS_PROXY", IntegrationUri=function["FunctionArn"], PayloadFormatVersion="2.0")["IntegrationId"]
public = ["GET /founding", "GET /invite-card/{previewId}", "GET /invite-card/{previewId}/image.jpg", "POST /invitations/preview",
          "GET /referral-card/{previewId}", "GET /referral-card/{previewId}/image.jpg", "POST /contact"]
protected = ["GET /family-connection", "GET /family-connection/events", "GET /family-connection/contacts", "GET /dependent-profiles"]
protected += ["POST /referrals", "POST /support/report", "POST /support/feedback"]
protected += ["POST /invitations" + suffix for suffix in ("", "/shared", "/cancel", "/decline", "/review", "/accept")]
protected += ["POST /family-connection/" + action for action in ("profile-sharing", "disconnect", "link-profile")]
protected += ["POST /dependent-profiles/" + action for action in ("permissions", "grant", "open", "edit", "photo", "document")]
for route in public + protected:
    auth = {"AuthorizationType": "JWT", "AuthorizerId": authorizer} if route in protected else {"AuthorizationType": "NONE"}
    api.create_route(ApiId=api_id, RouteKey=route, Target="integrations/" + integration, **auth)
lam.add_permission(FunctionName=NAME, StatementId="MumbaiConnectionsGateway", Action="lambda:InvokeFunction", Principal="apigateway.amazonaws.com", SourceArn=f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{api_id}/*/*/*", SourceAccount=ACCOUNT)
api.create_stage(ApiId=api_id, StageName="$default", AutoDeploy=True, DefaultRouteSettings={"ThrottlingBurstLimit": 30, "ThrottlingRateLimit": 15})
print(gateway["ApiEndpoint"], flush=True)
