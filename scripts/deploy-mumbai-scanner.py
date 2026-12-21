"""Provision the isolated Mumbai scanner and original-document API."""
import io
import json
import time
import zipfile
from pathlib import Path

import boto3

REGION = 'ap-south-1'
ACCOUNT = '675396683164'
PREFIX = 'familykit-mumbai-'
ORIGIN = 'https://family-kit-prelim-page.amplify.app'
ROOT = Path(__file__).resolve().parents[1]
session = boto3.Session(profile_name='familykit-mumbai', region_name=REGION)
assert session.client('sts').get_caller_identity()['Account'] == ACCOUNT
ddb, s3, iam, lam, gateway = [session.client(service) for service in ('dynamodb', 's3', 'iam', 'lambda', 'apigatewayv2')]
bucket = PREFIX + 'documents-' + ACCOUNT
members = PREFIX + 'family-members'
scanner = PREFIX + 'scanner'
documents = PREFIX + 'documents'


def policy(statements):
    return json.dumps({'Version': '2012-10-17', 'Statement': statements})


def allow(actions, resource):
    return {'Effect': 'Allow', 'Action': actions, 'Resource': resource}


def table_arn(name):
    return f'arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{name}'


def package(source, dependencies=None):
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
        for directory in filter(None, [source, dependencies]):
            for path in directory.rglob('*'):
                if path.is_file() and '__pycache__' not in path.parts and path.suffix != '.pyc':
                    archive.write(path, path.relative_to(directory).as_posix())
    return output.getvalue()


def create_table(name, sort_key, stream=False):
    config = {'StreamSpecification': {'StreamEnabled': True, 'StreamViewType': 'NEW_IMAGE'}} if stream else {}
    try:
        ddb.describe_table(TableName=name)
    except ddb.exceptions.ResourceNotFoundException:
        ddb.create_table(TableName=name, BillingMode='PAY_PER_REQUEST',
                     AttributeDefinitions=[{'AttributeName': key, 'AttributeType': 'S'} for key in ('userId', sort_key)],
                     KeySchema=[{'AttributeName': 'userId', 'KeyType': 'HASH'}, {'AttributeName': sort_key, 'KeyType': 'RANGE'}], **config)
    ddb.get_waiter('table_exists').wait(TableName=name)
    for attempt in range(12):
        try:
            ddb.update_continuous_backups(TableName=name, PointInTimeRecoverySpecification={'PointInTimeRecoveryEnabled': True})
            break
        except ddb.exceptions.ContinuousBackupsUnavailableException:
            if attempt == 11:
                raise
            time.sleep(5)
    return ddb.describe_table(TableName=name)['Table']


def create_function(name, table, code, variables, stream=None):
    role = iam.create_role(RoleName=name + '-role', AssumeRolePolicyDocument=policy([
        {'Effect': 'Allow', 'Principal': {'Service': 'lambda.amazonaws.com'}, 'Action': 'sts:AssumeRole'}]))['Role']
    log = f'arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{name}'
    statements = [allow(['logs:CreateLogGroup'], log), allow(['logs:CreateLogStream', 'logs:PutLogEvents'], log + ':*'),
                  allow(['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem', 'dynamodb:Query'], table_arn(table)),
                  allow(['dynamodb:GetItem'], table_arn(members)),
                  allow(['s3:GetObject', 's3:PutObject', 's3:DeleteObject'], [f'arn:aws:s3:::{bucket}/{prefix}/*' for prefix in ('uploads', 'documents')])]
    if stream:
        statements.append(allow(['dynamodb:DescribeStream', 'dynamodb:GetRecords', 'dynamodb:GetShardIterator', 'dynamodb:ListStreams'], stream))
    iam.put_role_policy(RoleName=role['RoleName'], PolicyName='MumbaiDocumentsRuntime', PolicyDocument=policy(statements))
    for attempt in range(12):
        try:
            result = lam.create_function(FunctionName=name, Runtime='python3.14', Role=role['Arn'], Handler='lambda_function.lambda_handler', Code={'ZipFile': code}, Timeout=180 if stream else 30, MemorySize=1024 if stream else 256, Environment={'Variables': variables})
            break
        except lam.exceptions.InvalidParameterValueException as error:
            if 'cannot be assumed' not in str(error) or attempt == 11:
                raise
            time.sleep(5)
    lam.get_waiter('function_active_v2').wait(FunctionName=name)
    return result['FunctionArn']


def main():
    dependencies = ROOT / 'node_modules' / '.scanner-linux'
    assert (dependencies / 'google' / 'auth').exists() and (dependencies / 'pypdf').exists()
    scan_code = package(ROOT / 'backend' / 'FamilyKit-DocumentScanner' / 'src', dependencies)
    document_code = package(ROOT / 'backend' / 'document_uploader')
    assert len(scan_code) < 50 * 1024**2
    ddb.describe_table(TableName=members)
    try:
        s3.create_bucket(Bucket=bucket, CreateBucketConfiguration={'LocationConstraint': REGION})
    except s3.exceptions.BucketAlreadyOwnedByYou:
        assert s3.get_bucket_location(Bucket=bucket, ExpectedBucketOwner=ACCOUNT)['LocationConstraint'] == REGION
    s3.put_public_access_block(Bucket=bucket, PublicAccessBlockConfiguration=dict(BlockPublicAcls=True, IgnorePublicAcls=True, BlockPublicPolicy=True, RestrictPublicBuckets=True))
    s3.put_bucket_encryption(Bucket=bucket, ServerSideEncryptionConfiguration={'Rules': [{'ApplyServerSideEncryptionByDefault': {'SSEAlgorithm': 'AES256'}}]})
    s3.put_bucket_cors(Bucket=bucket, CORSConfiguration={'CORSRules': [{'AllowedOrigins': [ORIGIN, 'http://localhost:5173'], 'AllowedMethods': ['GET', 'POST'], 'AllowedHeaders': ['*']}]})
    s3.put_bucket_lifecycle_configuration(Bucket=bucket, LifecycleConfiguration={'Rules': [{'ID': 'ExpireStaging', 'Status': 'Enabled', 'Filter': {'Prefix': 'uploads/'}, 'Expiration': {'Days': 1}}]})
    stream = create_table(scanner, 'documentId', True)['LatestStreamArn']
    create_table(documents, 'documentid')
    scan_arn = create_function(scanner, scanner, scan_code, {'SCAN_BUCKET': bucket, 'SCANS_TABLE': scanner, 'MEMBERS_TABLE': members, 'SCANNER_EXTRACTION_PROVIDER': 'gemini', 'GEMINI_MODEL_ID': 'gemini-3.5-flash-lite', 'GEMINI_LOCATION': 'global', 'GOOGLE_SERVICE_ACCOUNT_JSON': '{}'}, stream)
    doc_arn = create_function(documents, documents, document_code, {'DOCUMENTS_BUCKET': bucket, 'DOCUMENTS_TABLE': documents, 'MEMBERS_TABLE': members})
    lam.create_event_source_mapping(EventSourceArn=stream, FunctionName=scanner, StartingPosition='TRIM_HORIZON', BatchSize=1, MaximumRetryAttempts=2, MaximumRecordAgeInSeconds=600, FilterCriteria={'Filters': [{'Pattern': json.dumps({'eventName': ['INSERT'], 'dynamodb': {'NewImage': {'scanStatus': {'S': ['QUEUED']}}}})}]})
    api = gateway.create_api(Name=PREFIX + 'document-api', ProtocolType='HTTP', CorsConfiguration={'AllowOrigins': [ORIGIN, 'http://localhost:5173'], 'AllowMethods': ['GET', 'POST', 'DELETE', 'OPTIONS'], 'AllowHeaders': ['authorization', 'content-type']})
    api_id = api['ApiId']
    auth = gateway.create_authorizer(ApiId=api_id, Name='MumbaiCognito', AuthorizerType='JWT', IdentitySource=['$request.header.Authorization'], JwtConfiguration={'Audience': ['5dnlm5n9i605hgsge6ntlco2a4'], 'Issuer': f'https://cognito-idp.{REGION}.amazonaws.com/ap-south-1_aIY55IC92'})['AuthorizerId']
    for name, arn, routes in [(scanner, scan_arn, ['GET /scans', 'POST /scans/upload', 'POST /scans/{documentId}/complete', 'POST /scans/{documentId}/review', 'GET /scans/{documentId}', 'DELETE /scans/{documentId}', 'POST /scans/{documentId}/aadhaar/reveal', 'GET /scans/{documentId}/original']), (documents, doc_arn, ['GET /documents', 'POST /documents/upload', 'POST /documents/{documentId}/complete', 'GET /documents/{documentId}/download', 'DELETE /documents/{documentId}'])]:
        integration = gateway.create_integration(ApiId=api_id, IntegrationType='AWS_PROXY', IntegrationUri=arn, PayloadFormatVersion='2.0')['IntegrationId']
        for route in routes:
            gateway.create_route(ApiId=api_id, RouteKey=route, Target='integrations/' + integration, AuthorizationType='JWT', AuthorizerId=auth)
        lam.add_permission(FunctionName=name, StatementId='MumbaiDocumentGateway', Action='lambda:InvokeFunction', Principal='apigateway.amazonaws.com', SourceArn=f'arn:aws:execute-api:{REGION}:{ACCOUNT}:{api_id}/*/*/*', SourceAccount=ACCOUNT)
    gateway.create_stage(ApiId=api_id, StageName='$default', AutoDeploy=True, DefaultRouteSettings={'ThrottlingBurstLimit': 20, 'ThrottlingRateLimit': 10})
    print(api['ApiEndpoint'], flush=True)


if __name__ == '__main__':
    main()
