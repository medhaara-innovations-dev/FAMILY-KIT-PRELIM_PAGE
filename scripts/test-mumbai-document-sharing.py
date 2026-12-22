"""Verify document-level grants using isolated synthetic accounts and files."""
import io
import secrets
import sys
from uuid import uuid4

import boto3
import requests
from pypdf import PdfWriter

REGION = 'ap-south-1'
ACCOUNT = '675396683164'
CONNECTIONS = 'https://kjfkkqpnk7.execute-api.ap-south-1.amazonaws.com'
DOCUMENTS = 'https://czguffedj3.execute-api.ap-south-1.amazonaws.com'
AUTH = 'https://ephbw57m20.execute-api.ap-south-1.amazonaws.com'
ORIGIN = 'https://family-kit-prelim-page.amplify.app'
POOL = 'ap-south-1_aIY55IC92'
CLIENT = '5dnlm5n9i605hgsge6ntlco2a4'
BUCKET = 'familykit-mumbai-documents-' + ACCOUNT
MEMBER = {'memberId': 'PROFILE#SELF'}
session = boto3.Session(profile_name='familykit-mumbai', region_name=REGION)
assert session.client('sts').get_caller_identity()['Account'] == ACCOUNT
cognito = session.client('cognito-idp')
db = session.resource('dynamodb')
s3 = session.client('s3')
users = []


def request(path, token, data=None, expected=200, host=CONNECTIONS, method=None):
    response = requests.request(method or ('POST' if data is not None else 'GET'), host + path,
                                headers={'Authorization': 'Bearer ' + token, 'Origin': ORIGIN}, json=data, timeout=30)
    assert response.status_code == expected, (path, response.status_code, response.text[:200])
    print(path, response.status_code, flush=True)
    return response.json()


def identity(name):
    email = 'sharing-smoke-' + secrets.token_hex(8) + '@example.invalid'
    password = 'Aa!9' + secrets.token_hex(24)
    result = cognito.admin_create_user(UserPoolId=POOL, Username=email, MessageAction='SUPPRESS', UserAttributes=[{'Name': 'email', 'Value': email}, {'Name': 'email_verified', 'Value': 'true'}])
    sub = next(a['Value'] for a in result['User']['Attributes'] if a['Name'] == 'sub')
    users.append((email, sub))
    cognito.admin_set_user_password(UserPoolId=POOL, Username=email, Password=password, Permanent=True)
    token = cognito.initiate_auth(ClientId=CLIENT, AuthFlow='USER_PASSWORD_AUTH', AuthParameters={'USERNAME': email, 'PASSWORD': password})['AuthenticationResult']['AccessToken']
    request('/pin', token, {'pin': '4827', 'yourName': name, 'familyName': 'Synthetic'}, host=AUTH)
    return token, sub


def permissions(owner):
    return request('/dependent-profiles/permissions', owner, MEMBER)


def grant(owner, ids, actions):
    revision = permissions(owner)['recipients'][0]['revision']
    return request('/dependent-profiles/grant', owner, {**MEMBER, 'recipient': 'connected',
                   'profileAccess': 'view' if ids else 'none', 'documentAccess': 'selected' if ids else 'none',
                   'documentIds': ids, 'documentPermissions': actions, 'expectedRevision': revision})


owner = peer = upload_id = connection_id = scan_key = linked_member = future_key = None
try:
    owner, owner_sub = identity('Sharing Owner')
    peer, _ = identity('Sharing Recipient')
    stranger, _ = identity('Sharing Stranger')
    invitation = request('/invitations', owner, {'relationship': 'Brother', 'reverseRelationship': 'Sister'}, 201)
    request('/invitations/accept', peer, {'token': invitation['token']})
    connection_id = request('/family-connection', owner)['connection']['connectionId']
    if '--linked' in sys.argv:
        linked_member = request('/family-connection/link-profile', owner, {'createForDocuments': True})['memberId']
        assert request('/family-connection/link-profile', owner, {'createForDocuments': True})['memberId'] == linked_member
        assert request('/family-connection', owner)['connection']['linkedMemberId'] == linked_member
        assert request('/family-connection/link-profile', stranger, {'createForDocuments': True}, 409)
        MEMBER = {'memberId': linked_member}
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buffer = io.BytesIO()
    writer.write(buffer)
    content = buffer.getvalue()
    upload = request('/documents/upload', owner, {'contentType': 'application/pdf'}, 201, DOCUMENTS)
    upload_id = upload['documentId']
    form = upload['upload']
    assert requests.post(form['url'], data=form['fields'], files={'file': ('synthetic.pdf', content, 'application/pdf')}, timeout=30).ok
    request(f'/documents/{upload_id}/complete', owner, {**MEMBER, 'fileName': 'synthetic.pdf'}, host=DOCUMENTS)
    # A finalized scanner fixture exercises sharing without requiring a real identity document or Gemini call.
    scan_id = str(uuid4())
    scan_key = {'userId': owner_sub, 'documentId': scan_id}
    object_key = f'documents/{owner_sub}/{scan_id}'
    s3.put_object(Bucket=BUCKET, Key=object_key, Body=content, ContentType='application/pdf', ExpectedBucketOwner=ACCOUNT)
    db.Table('familykit-mumbai-scanner').put_item(Item={**scan_key, **MEMBER, 'objectKey': object_key,
        'fileName': 'synthetic-scan.pdf', 'scanStatus': 'READY', 'category': 'Identity & Personal', 'subcategory': 'Aadhaar Card'})
    ids = ['scan:' + scan_id, 'upload:' + upload_id]
    available = permissions(owner)
    assert available['supportsDocumentActions'] and {d['id'] for d in available['documents']} == set(ids)
    request('/dependent-profiles/open', peer, MEMBER, 404)
    grant(owner, ids, {ids[0]: [], ids[1]: ['download', 'share']})
    opened = request('/dependent-profiles/open', peer, MEMBER)
    assert {d['id']: d['permissions'] for d in opened['documents']} == {ids[0]: [], ids[1]: ['download', 'share']}
    for doc_id in ids:
        for action in ('view', 'download', 'share'):
            body = {**MEMBER, 'documentId': doc_id, 'action': action}
            allowed = action == 'view' or doc_id == ids[1]
            result = request('/dependent-profiles/document', peer, body, 200 if allowed else 403)
            if allowed:
                response = requests.get(result['url'], timeout=30, headers={'Origin': ORIGIN})
                assert response.ok and response.content == content
                assert response.headers.get('Access-Control-Allow-Origin') == ORIGIN
            request('/dependent-profiles/document', stranger, body, 404)
    grant(owner, [ids[0]], {ids[0]: ['download', 'share']})
    for action in ('download', 'share'):
        request('/dependent-profiles/document', peer, {**MEMBER, 'documentId': ids[0], 'action': action})
    request('/dependent-profiles/document', peer, {**MEMBER, 'documentId': ids[1]}, 404)
    grant(owner, [], {})
    request('/dependent-profiles/open', peer, MEMBER, 404)
    print('Document listing, view, download, share, isolation and revocation passed.', flush=True)
    if '--categories' in sys.argv:
        assert linked_member, 'Use --linked with --categories.'
        self_profile = {'memberId': 'PROFILE#SELF'}
        all_actions = ['download', 'share', 'edit', 'delete']
        def category_grant(profile, rules):
            current = request('/dependent-profiles/permissions', owner, profile)['recipients'][0]
            return {**profile, 'recipient': 'connected', 'profileAccess': 'view', 'documentAccess': 'categories',
                    'categoryPermissions': rules, 'documentIds': [], 'documentPermissions': {},
                    'excludedDocumentIds': [], 'expectedRevision': current['revision']}
        request('/dependent-profiles/grant', owner, {'grants': [
            category_grant(MEMBER, {'Identity & Personal': all_actions, 'Other Documents': all_actions}),
            category_grant(self_profile, {'Insurance': all_actions}),
        ]})
        assert request('/dependent-profiles/open', peer, self_profile)['documents'] == []
        future_id = str(uuid4())
        future_key = {'userId': owner_sub, 'documentId': future_id}
        future_object = f'documents/{owner_sub}/{future_id}'
        s3.put_object(Bucket=BUCKET, Key=future_object, Body=content, ContentType='application/pdf', ExpectedBucketOwner=ACCOUNT)
        db.Table('familykit-mumbai-scanner').put_item(Item={**future_key, **self_profile, 'objectKey': future_object,
            'fileName': 'future.pdf', 'scanStatus': 'READY', 'category': 'Insurance', 'subcategory': 'Policy'})
        assert {doc['id'] for doc in request('/dependent-profiles/open', peer, self_profile)['documents']} == {'scan:' + future_id}
        for doc_id in ids:
            request('/dependent-profiles/document', stranger, {**MEMBER, 'documentId': doc_id, 'action': 'delete'}, 404)
            request('/dependent-profiles/document', peer, {**MEMBER, 'documentId': doc_id, 'action': 'edit', 'fileName': 'renamed.pdf'})
        assert {doc['fileName'] for doc in request('/dependent-profiles/open', peer, MEMBER)['documents']} == {'renamed.pdf'}
        rules = {'Identity & Personal': all_actions, 'Other Documents': all_actions}
        request('/dependent-profiles/grant', owner, {**category_grant(MEMBER, rules), 'excludedDocumentIds': [ids[1]]})
        request('/dependent-profiles/document', peer, {**MEMBER, 'documentId': ids[1], 'action': 'delete'}, 404)
        request('/dependent-profiles/grant', owner, category_grant(MEMBER, rules))
        for doc_id in ids:
            request('/dependent-profiles/document', peer, {**MEMBER, 'documentId': doc_id, 'action': 'delete'})
        assert request('/dependent-profiles/open', peer, MEMBER)['documents'] == []
        request('/dependent-profiles/document', peer, {**self_profile, 'documentId': 'scan:' + future_id, 'action': 'delete'})
        print('Atomic multi-profile categories, future sharing, rename, delete, and individual exclusions passed.', flush=True)
finally:
    if connection_id:
        request('/family-connection/disconnect', owner, {'connectionId': connection_id})
    if upload_id:
        request(f'/documents/{upload_id}', owner, host=DOCUMENTS, method='DELETE')
    if scan_key:
        db.Table('familykit-mumbai-scanner').delete_item(Key=scan_key)
        s3.delete_object(Bucket=BUCKET, Key=object_key, ExpectedBucketOwner=ACCOUNT)
    if future_key:
        db.Table('familykit-mumbai-scanner').delete_item(Key=future_key)
        s3.delete_object(Bucket=BUCKET, Key=future_object, ExpectedBucketOwner=ACCOUNT)
    if linked_member:
        db.Table('familykit-mumbai-family-members').delete_item(Key={'userId': owner_sub, 'memberId': linked_member})
    for email, sub in users:
        cognito.admin_delete_user(UserPoolId=POOL, Username=email)
        db.Table('familykit-mumbai-auth-20261219-pin').delete_item(Key={'userId': sub})
