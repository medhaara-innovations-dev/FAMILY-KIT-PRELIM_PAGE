"""Exercise real Mumbai APIs using synthetic accounts, with no email delivery."""
import json
import secrets
import sys
import urllib.error
import urllib.request

import boto3

session = boto3.Session(profile_name="familykit-mumbai", region_name="ap-south-1")
assert session.client("sts").get_caller_identity()["Account"] == "675396683164"
base = sys.argv[1].rstrip("/")
assert base.endswith(".execute-api.ap-south-1.amazonaws.com")
auth = "https://ephbw57m20.execute-api.ap-south-1.amazonaws.com"
family = "https://acipy0uo4e.execute-api.ap-south-1.amazonaws.com"
cognito = session.client("cognito-idp")
pool = "ap-south-1_aIY55IC92"
client = "5dnlm5n9i605hgsge6ntlco2a4"

def request(path, token=None, body=None, expected=200, host=base):
    headers = {"Content-Type": "application/json", "Origin": "https://family-kit-prelim-page.amplify.app"}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(host + path, headers=headers, data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req) as response:
            status, data = response.status, json.load(response)
    except urllib.error.HTTPError as error:
        status, data = error.code, json.load(error)
    assert status == expected, (path, status, data.get("message"))
    print(path, status, flush=True)
    return data

def identity(name):
    email = "connection-smoke-" + secrets.token_hex(8) + "@example.invalid"
    password = "Aa!9" + secrets.token_hex(24)
    cognito.admin_create_user(UserPoolId=pool, Username=email, MessageAction="SUPPRESS", UserAttributes=[{"Name": "email", "Value": email}, {"Name": "email_verified", "Value": "true"}])
    cognito.admin_set_user_password(UserPoolId=pool, Username=email, Password=password, Permanent=True)
    token = cognito.initiate_auth(ClientId=client, AuthFlow="USER_PASSWORD_AUTH", AuthParameters={"USERNAME": email, "PASSWORD": password})["AuthenticationResult"]["AccessToken"]
    request("/pin", token, {"pin": "4827", "yourName": name, "familyName": "Synthetic"}, host=auth)
    return token

assert request("/founding")["newFamiliesOpen"]
request("/family-connection", expected=401)
owner, recipient, stranger = (identity(name) for name in ("Owner Test", "Recipient Test", "Stranger Test"))
assert request("/family-connection", owner)["canInvite"]
fields = {"relationship": "Brother", "reverseRelationship": "Sister"}
first = request("/invitations", owner, fields, 201)
second = request("/invitations", owner, fields, 201)
with urllib.request.urlopen(base + "/invite-card/" + second["previewId"]) as response:
    assert b"og:image" in response.read()
with urllib.request.urlopen(base + "/invite-card/" + second["previewId"] + "/image.jpg") as response:
    assert response.read().startswith(b"\xff\xd8\xff")
print("Invitation preview HTML and JPEG passed", flush=True)
request("/invitations/preview", body={"token": first["token"]}, expected=404)
token = {"token": second["token"]}
assert request("/invitations/preview", body=token)["relationship"] == "Sister"
request("/invitations/accept", owner, token, 403)
assert not request("/invitations/review", recipient, token)["reviewRequired"]
request("/invitations/accept", recipient, token)
request("/invitations/accept", recipient, token)
request("/invitations/accept", stranger, token, 404)
connection = request("/family-connection", owner)["connection"]
assert connection["name"] == "Recipient Test" and connection["relationship"] == "Brother"
assert request("/family-connection", recipient)["connection"]["name"] == "Owner Test"
request("/family-connection/profile-sharing", owner, {"fields": []})
assert request("/family-connection", owner)["mySharedProfileFields"] == []
member = request("/family/members", owner, {"name": "Synthetic Child", "relationship": "Son", "dateOfBirth": "2020-01-01"}, 201, host=family)["member"]
mid = {"memberId": member["memberId"]}
request("/dependent-profiles/open", recipient, mid, 404)
request("/dependent-profiles/permissions", owner, mid)
request("/dependent-profiles/grant", owner, {**mid, "recipient": "connected", "profileAccess": "view", "documentAccess": "none", "expectedRevision": ""})
assert request("/dependent-profiles", recipient)["members"][0]["name"] == "Synthetic Child"
request("/dependent-profiles/open", recipient, mid)
request("/dependent-profiles/edit", recipient, {**mid, "profile": {"name": "Forbidden"}}, 403)
request("/family-connection/disconnect", stranger, {"connectionId": connection["connectionId"]}, 409)
request("/family-connection/disconnect", owner, {"connectionId": connection["connectionId"]})
assert request("/family-connection", recipient)["connection"] is None
assert request("/dependent-profiles", recipient)["members"] == []
third = request("/invitations", owner, fields, 201)
request("/invitations/decline", recipient, {"token": third["token"]})
request("/invitations/preview", body={"token": third["token"]}, expected=404)
fourth = request("/invitations", owner, fields, 201)
request("/invitations/cancel", owner, {"token": fourth["token"]})
request("/invitations/preview", body={"token": fourth["token"]}, expected=404)
print("Invitation, connection, access control and disconnection passed", flush=True)
