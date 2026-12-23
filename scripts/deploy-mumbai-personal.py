"""Create Mumbai-only diary, notes, events and contacts resources."""
import io
import json
import time
import zipfile
from pathlib import Path

import boto3

REGION = "ap-south-1"
ACCOUNT = "675396683164"
PREFIX = "familykit-mumbai-"
ORIGIN = "https://family-kit-prelim-page.amplify.app"
ROOT = Path(__file__).resolve().parents[1]
session = boto3.Session(profile_name="familykit-mumbai", region_name=REGION)
assert session.client("sts").get_caller_identity()["Account"] == ACCOUNT
ddb = session.client("dynamodb")
iam = session.client("iam")
lam = session.client("lambda")
gateway = session.client("apigatewayv2")

MODULES = [
    ("diary", "Diary", "DIARY_TABLE_NAME", "entryId", ["GET /diary", "POST /diary", "GET /diary/{entryId}", "PUT /diary/{entryId}", "DELETE /diary/{entryId}"]),
    ("notes", "Notes", "NOTES_TABLE_NAME", "noteId", ["GET /notes", "POST /notes", "GET /notes/{noteId}", "PUT /notes/{noteId}", "DELETE /notes/{noteId}"]),
    ("events", "Events", "EVENTS_TABLE_NAME", "eventId", ["GET /events", "POST /events", "PUT /events/{eventId}", "DELETE /events/{eventId}", "PUT /events/{eventId}/occurrences/{occurrenceDate}", "DELETE /events/{eventId}/occurrences/{occurrenceDate}"]),
    ("contacts", "ImportantContacts", "CONTACTS_TABLE", "contactId", ["GET /contacts", "POST /contacts", "GET /contacts/categories", "GET /contacts/{contactId}", "PUT /contacts/{contactId}", "DELETE /contacts/{contactId}"]),
]

def policy(statements):
    return json.dumps({"Version": "2012-10-17", "Statement": statements})

def allow(actions, resource):
    return {"Effect": "Allow", "Action": actions, "Resource": resource}

def table_arn(name):
    return f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{name}"

api = gateway.create_api(Name=PREFIX + "personal", ProtocolType="HTTP", CorsConfiguration={"AllowOrigins": [ORIGIN], "AllowMethods": ["GET", "POST", "PUT", "DELETE", "OPTIONS"], "AllowHeaders": ["authorization", "content-type"]})
api_id = api["ApiId"]
authorizer = gateway.create_authorizer(ApiId=api_id, Name="MumbaiCognito", AuthorizerType="JWT", IdentitySource=["$request.header.Authorization"], JwtConfiguration={"Audience": ["5dnlm5n9i605hgsge6ntlco2a4"], "Issuer": f"https://cognito-idp.{REGION}.amazonaws.com/ap-south-1_aIY55IC92"})["AuthorizerId"]
for suffix, directory, variable, key, routes in MODULES:
    name = PREFIX + suffix
    ddb.create_table(TableName=name, BillingMode="PAY_PER_REQUEST", AttributeDefinitions=[{"AttributeName": k, "AttributeType": "S"} for k in ("userId", key)], KeySchema=[{"AttributeName": "userId", "KeyType": "HASH"}, {"AttributeName": key, "KeyType": "RANGE"}])
    ddb.get_waiter("table_exists").wait(TableName=name)
    role = iam.create_role(RoleName=name + "-role", AssumeRolePolicyDocument=policy([{"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]))["Role"]
    log = f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{name}"
    iam.put_role_policy(RoleName=role["RoleName"], PolicyName="MumbaiPersonalRuntime", PolicyDocument=policy([
        allow(["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"], table_arn(name)),
        allow(["logs:CreateLogGroup"], log), allow(["logs:CreateLogStream", "logs:PutLogEvents"], log + ":*")]))
    package = io.BytesIO()
    with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.write(ROOT / "backend" / ("FamilyKit-" + directory) / "lambda_function.py", "lambda_function.py")
    for attempt in range(12):
        try:
            function = lam.create_function(FunctionName=name, Runtime="python3.14", Role=role["Arn"], Handler="lambda_function.lambda_handler", Code={"ZipFile": package.getvalue()}, Timeout=30, MemorySize=256, Environment={"Variables": {variable: name, "ALLOWED_ORIGIN": ORIGIN}})
            break
        except lam.exceptions.InvalidParameterValueException as error:
            if "cannot be assumed" not in str(error) or attempt == 11:
                raise
            time.sleep(5)
    lam.get_waiter("function_active_v2").wait(FunctionName=name)
    integration = gateway.create_integration(ApiId=api_id, IntegrationType="AWS_PROXY", IntegrationUri=function["FunctionArn"], PayloadFormatVersion="2.0")["IntegrationId"]
    for route in routes:
        gateway.create_route(ApiId=api_id, RouteKey=route, Target="integrations/" + integration, AuthorizationType="JWT", AuthorizerId=authorizer)
    lam.add_permission(FunctionName=name, StatementId="MumbaiPersonalGateway", Action="lambda:InvokeFunction", Principal="apigateway.amazonaws.com", SourceArn=f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{api_id}/*/*/*", SourceAccount=ACCOUNT)
    print(name + " ready", flush=True)
gateway.create_stage(ApiId=api_id, StageName="$default", AutoDeploy=True, DefaultRouteSettings={"ThrottlingBurstLimit": 50, "ThrottlingRateLimit": 25})

# Add read-only sharing to the existing Mumbai connection Lambda.
connection = PREFIX + "connections"
config = lam.get_function_configuration(FunctionName=connection)
assert config["FunctionArn"] == f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{connection}"
assert config["Role"].endswith(":role/" + connection + "-role")
iam.put_role_policy(RoleName=connection + "-role", PolicyName="MumbaiSharedRecords", PolicyDocument=policy([
    allow(["dynamodb:Query"], [table_arn(PREFIX + "events"), table_arn(PREFIX + "contacts")])]))
variables = config["Environment"]["Variables"]
variables.update(EVENTS_TABLE=PREFIX + "events", CONTACTS_TABLE=PREFIX + "contacts")
lam.update_function_configuration(FunctionName=connection, Environment={"Variables": variables}, RevisionId=config["RevisionId"])
lam.get_waiter("function_updated_v2").wait(FunctionName=connection)
print(api["ApiEndpoint"], flush=True)
