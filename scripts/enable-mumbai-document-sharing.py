"""Connect the existing Mumbai connections Lambda to Mumbai document storage."""
import json

import boto3

REGION = 'ap-south-1'
ACCOUNT = '675396683164'
NAME = 'familykit-mumbai-connections'
SCANS = 'familykit-mumbai-scanner'
UPLOADS = 'familykit-mumbai-documents'
BUCKET = 'familykit-mumbai-documents-' + ACCOUNT

session = boto3.Session(profile_name='familykit-mumbai', region_name=REGION)
assert session.client('sts').get_caller_identity()['Account'] == ACCOUNT
lambda_client = session.client('lambda')
config = lambda_client.get_function_configuration(FunctionName=NAME)
assert config['FunctionArn'] == f'arn:aws:lambda:{REGION}:{ACCOUNT}:function:{NAME}'
assert config['Role'] == f'arn:aws:iam::{ACCOUNT}:role/{NAME}-role'
variables = config['Environment']['Variables']
assert variables.get('PUBLIC_LAZY_ENROLLMENT') == '1'
assert variables.get('TABLE_NAME') == NAME
ddb = session.client('dynamodb')
for name, key in [(SCANS, 'documentId'), (UPLOADS, 'documentid')]:
    table = ddb.describe_table(TableName=name)['Table']
    assert table['TableArn'] == f'arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{name}'
    assert table['KeySchema'] == [{'AttributeName': 'userId', 'KeyType': 'HASH'}, {'AttributeName': key, 'KeyType': 'RANGE'}]
assert session.client('s3').get_bucket_location(Bucket=BUCKET, ExpectedBucketOwner=ACCOUNT)['LocationConstraint'] == REGION

session.client('iam').put_role_policy(RoleName=NAME + '-role', PolicyName='MumbaiDocumentSharing', PolicyDocument=json.dumps({
    'Version': '2012-10-17', 'Statement': [
        {'Effect': 'Allow', 'Action': ['dynamodb:Query', 'dynamodb:GetItem'],
         'Resource': [f'arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{name}' for name in (SCANS, UPLOADS)]},
        {'Effect': 'Allow', 'Action': ['s3:GetObject'], 'Resource': f'arn:aws:s3:::{BUCKET}/documents/*'},
    ],
}))
variables.update(SCANS_TABLE=SCANS, UPLOADS_TABLE=UPLOADS, SCANS_BUCKET=BUCKET, UPLOADS_BUCKET=BUCKET)
lambda_client.update_function_configuration(FunctionName=NAME, Environment={'Variables': variables}, RevisionId=config['RevisionId'])
lambda_client.get_waiter('function_updated_v2').wait(FunctionName=NAME)
print('Mumbai document sharing configured', flush=True)
