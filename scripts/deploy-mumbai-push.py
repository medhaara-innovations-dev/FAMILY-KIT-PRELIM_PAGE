"""Provision the Mumbai Web Push service using the existing authenticated Events API."""
import io
import json
import time
import zipfile
from pathlib import Path

import boto3

REGION = "ap-south-1"
ACCOUNT = "675396683164"
NAME = "familykit-mumbai-push"
API = "u3ikvf75o4"
AUTH = "gwdrn9"
ORIGIN = "https://family-kit-prelim-page.amplify.app"
SOURCE = Path(__file__).resolve().parents[1] / "backend" / "FamilyKit-Push"
session = boto3.Session(profile_name="familykit-mumbai", region_name=REGION)
if session.client("sts").get_caller_identity()["Account"] != ACCOUNT:
    raise RuntimeError("Unexpected AWS account")

ddb, iam, lam, gateway, scheduler, logs = (session.client(service) for service in
    ("dynamodb", "iam", "lambda", "apigatewayv2", "scheduler", "logs"))
api = gateway.get_api(ApiId=API)
auth = gateway.get_authorizer(ApiId=API, AuthorizerId=AUTH)
assert api["ApiEndpoint"].endswith(".execute-api.ap-south-1.amazonaws.com")
assert auth["JwtConfiguration"]["Issuer"] == "https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_aIY55IC92"
assert ORIGIN in api["CorsConfiguration"]["AllowOrigins"]
tables = {"EVENTS_TABLE": "familykit-mumbai-events", "SCANS_TABLE": "familykit-mumbai-scanner",
          "CONNECTIONS_TABLE": "familykit-mumbai-connections"}
for key, table in tables.items():
    description = ddb.describe_table(TableName=table)["Table"]
    assert description["TableArn"] == f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{table}"
    assert description["KeySchema"][0]["AttributeName"] == ("pk" if key == "CONNECTIONS_TABLE" else "userId")

def policy(statements):
    return json.dumps({"Version": "2012-10-17", "Statement": statements})

def allow(actions, resource):
    return {"Effect": "Allow", "Action": actions, "Resource": resource}

def table_arn(table):
    return f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{table}"

def role(name, service, statements):
    trust = policy([{"Effect": "Allow", "Principal": {"Service": service}, "Action": "sts:AssumeRole"}])
    try:
        result = iam.create_role(RoleName=name, AssumeRolePolicyDocument=trust)["Role"]
    except iam.exceptions.EntityAlreadyExistsException:
        result = iam.get_role(RoleName=name)["Role"]
        iam.update_assume_role_policy(RoleName=name, PolicyDocument=trust)
    iam.put_role_policy(RoleName=name, PolicyName="MumbaiPushRuntime", PolicyDocument=policy(statements))
    return result["Arn"]

package = io.BytesIO()
if not (SOURCE / "node_modules" / "web-push").is_dir():
    raise RuntimeError("Install the locked Lambda dependencies first")
with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED) as archive:
    for file in SOURCE.glob("*.js"):
        archive.write(file, file.name)
    archive.write(SOURCE / "package.json", "package.json")
    for file in (SOURCE / "node_modules").rglob("*"):
        if file.is_file():
            archive.write(file, file.relative_to(SOURCE).as_posix())

try:
    ddb.create_table(TableName=NAME, BillingMode="PAY_PER_REQUEST", SSESpecification={"Enabled": True},
        AttributeDefinitions=[{"AttributeName": key, "AttributeType": "S"} for key in ("pk", "sk")],
        KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}, {"AttributeName": "sk", "KeyType": "RANGE"}])
except ddb.exceptions.ResourceInUseException:
    pass
ddb.get_waiter("table_exists").wait(TableName=NAME)
if ddb.describe_time_to_live(TableName=NAME)["TimeToLiveDescription"]["TimeToLiveStatus"] == "DISABLED":
    ddb.update_time_to_live(TableName=NAME, TimeToLiveSpecification={"Enabled": True, "AttributeName": "expiresAt"})
log_group = "/aws/lambda/" + NAME
try:
    logs.create_log_group(logGroupName=log_group)
except logs.exceptions.ResourceAlreadyExistsException:
    pass
logs.put_retention_policy(logGroupName=log_group, retentionInDays=14)
runtime = role(NAME + "-role", "lambda.amazonaws.com", [
    allow(["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:UpdateItem", "dynamodb:Query"], table_arn(NAME)),
    allow(["dynamodb:Query"], [table_arn(tables["EVENTS_TABLE"]), table_arn(tables["SCANS_TABLE"])]),
    allow(["dynamodb:GetItem"], table_arn(tables["CONNECTIONS_TABLE"])),
    allow(["logs:CreateLogStream", "logs:PutLogEvents"], f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:{log_group}:*")])
arn = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{NAME}"
variables = {"PUSH_TABLE": NAME, "PUSH_SUBJECT": ORIGIN, "APP_RELEASE": "1.0.0", **tables}
try:
    existing = lam.get_function_configuration(FunctionName=NAME)
except lam.exceptions.ResourceNotFoundException:
    for attempt in range(12):
        try:
            lam.create_function(FunctionName=NAME, Runtime="nodejs22.x", Role=runtime, Handler="index.handler",
                Code={"ZipFile": package.getvalue()}, Timeout=55, MemorySize=256, Environment={"Variables": variables})
            break
        except lam.exceptions.InvalidParameterValueException as error:
            if "cannot be assumed" not in str(error) or attempt == 11:
                raise
            time.sleep(5)
else:
    assert existing["FunctionArn"] == arn
    variables["APP_RELEASE"] = existing.get("Environment", {}).get("Variables", {}).get("APP_RELEASE", "1.0.0")
    lam.update_function_code(FunctionName=NAME, ZipFile=package.getvalue())
    lam.get_waiter("function_updated_v2").wait(FunctionName=NAME)
    lam.update_function_configuration(FunctionName=NAME, Environment={"Variables": variables}, Role=runtime)
lam.get_waiter("function_active_v2").wait(FunctionName=NAME)
lam.get_waiter("function_updated_v2").wait(FunctionName=NAME)
route = next((r for r in gateway.get_routes(ApiId=API)["Items"] if r["RouteKey"] == "POST /notifications/push"), None)
if route is None:
    integration = gateway.create_integration(ApiId=API, IntegrationType="AWS_PROXY", IntegrationUri=arn,
        PayloadFormatVersion="2.0")["IntegrationId"]
    gateway.create_route(ApiId=API, RouteKey="POST /notifications/push", Target="integrations/" + integration,
        AuthorizationType="JWT", AuthorizerId=AUTH)
else:
    assert route["AuthorizerId"] == AUTH and route["AuthorizationType"] == "JWT"
    assert gateway.get_integration(ApiId=API, IntegrationId=route["Target"].split("/")[1])["IntegrationUri"] == arn
try:
    lam.add_permission(FunctionName=NAME, StatementId="MumbaiPushApi", Action="lambda:InvokeFunction",
        Principal="apigateway.amazonaws.com", SourceArn=f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API}/*/POST/notifications/push", SourceAccount=ACCOUNT)
except lam.exceptions.ResourceConflictException:
    pass
schedule_role = role(NAME + "-scheduler-role", "scheduler.amazonaws.com", [allow(["lambda:InvokeFunction"], arn)])
schedule = dict(Name=NAME + "-tick", ScheduleExpression="rate(1 minute)", FlexibleTimeWindow={"Mode": "OFF"},
    Target={"Arn": arn, "RoleArn": schedule_role, "Input": json.dumps({"source": "familykit.scheduler"}),
            "RetryPolicy": {"MaximumRetryAttempts": 1, "MaximumEventAgeInSeconds": 120}})
for attempt in range(12):
    try:
        try:
            scheduler.create_schedule(**schedule)
        except scheduler.exceptions.ConflictException:
            scheduler.update_schedule(**schedule)
        break
    except scheduler.exceptions.ValidationException as error:
        if "assume" not in str(error).lower() or attempt == 11:
            raise
        time.sleep(5)
print(arn, flush=True)
