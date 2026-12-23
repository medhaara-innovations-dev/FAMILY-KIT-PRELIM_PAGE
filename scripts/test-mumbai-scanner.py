"""Exercise Mumbai upload, ownership, download and scanner queue with synthetic files."""
import io
import json
import secrets
import time
import urllib.error
import urllib.request

import boto3
import requests
from pypdf import PdfWriter

BASE = 'https://czguffedj3.execute-api.ap-south-1.amazonaws.com'
ORIGIN = 'https://family-kit-prelim-page.amplify.app'
POOL = 'ap-south-1_aIY55IC92'
CLIENT = '5dnlm5n9i605hgsge6ntlco2a4'
session = boto3.Session(profile_name='familykit-mumbai', region_name='ap-south-1')
assert session.client('sts').get_caller_identity()['Account'] == '675396683164'
cognito = session.client('cognito-idp')
users = []


def identity():
    email = 'scanner-smoke-' + secrets.token_hex(8) + '@example.invalid'
    password = 'Aa!9' + secrets.token_hex(24)
    cognito.admin_create_user(UserPoolId=POOL, Username=email, MessageAction='SUPPRESS', UserAttributes=[{'Name': 'email', 'Value': email}, {'Name': 'email_verified', 'Value': 'true'}])
    users.append(email)
    cognito.admin_set_user_password(UserPoolId=POOL, Username=email, Password=password, Permanent=True)
    return cognito.initiate_auth(ClientId=CLIENT, AuthFlow='USER_PASSWORD_AUTH', AuthParameters={'USERNAME': email, 'PASSWORD': password})['AuthenticationResult']['AccessToken']


def request(method, path, token=None, body=None, expected=200):
    headers = {'Origin': ORIGIN, 'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    response = requests.request(method, BASE + path, headers=headers, json=body, timeout=30)
    assert response.status_code == expected, (method, path, response.status_code, response.text[:200])
    if token:
        assert response.headers.get('Access-Control-Allow-Origin') == ORIGIN
    print(method, path, response.status_code, flush=True)
    return response.json()


def upload(path, metadata, token, content):
    draft = request('POST', path, token, metadata, 201)
    form = draft['upload']
    response = requests.post(form['url'], data=form['fields'], files={'file': ('synthetic.pdf', content, 'application/pdf')}, timeout=30)
    assert response.ok, response.status_code
    return draft['documentId']


try:
    owner, peer = identity(), identity()
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    buffer = io.BytesIO()
    writer.write(buffer)
    content = buffer.getvalue()
    for route in ('/documents', '/scans'):
        request('GET', route, expected=401)
        assert request('GET', route, owner)['documents'] == []
    doc = upload('/documents/upload', {'contentType': 'application/pdf'}, owner, content)
    path = '/documents/' + doc
    try:
        request('POST', path + '/complete', owner, {'fileName': 'synthetic.pdf', 'memberId': 'PROFILE#SELF'})
        request('GET', path + '/download', peer, expected=404)
        url = request('GET', path + '/download', owner)['url']
        assert requests.get(url, timeout=30).content == content
        assert len(request('GET', '/documents', owner)['documents']) == 1
    finally:
        request('DELETE', path, owner)
    scan = upload('/scans/upload', {'mime': 'application/pdf'}, owner, content)
    path = '/scans/' + scan
    try:
        request('POST', path + '/complete', owner, {'fileName': 'synthetic.pdf', 'memberId': '', 'mime': 'application/pdf', 'reviewPending': True}, 202)
        request('GET', path, peer, expected=404)
        url = request('GET', path + '/original', owner)['url']
        assert requests.get(url, timeout=30).content == content
        for _ in range(30):
            record = request('GET', path, owner)
            if record['scanStatus'] not in ('QUEUED', 'SCANNING'):
                break
            time.sleep(2)
        assert record['scanStatus'] in ('FAILED', 'VALIDATION_BLOCKED'), record['scanStatus']
        print('Worker processed synthetic PDF with no Gemini credentials configured.', flush=True)
    finally:
        request('DELETE', path, owner)
finally:
    for email in users:
        cognito.admin_delete_user(UserPoolId=POOL, Username=email)
