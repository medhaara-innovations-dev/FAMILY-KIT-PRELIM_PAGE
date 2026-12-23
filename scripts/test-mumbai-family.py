"""Live smoke test with isolated synthetic identities; no email is sent."""
import base64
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
cognito = session.client("cognito-idp")
pool = "ap-south-1_aIY55IC92"
client = "5dnlm5n9i605hgsge6ntlco2a4"
origin = "https://family-kit-prelim-page.amplify.app"

def identity():
    email = "family-smoke-" + secrets.token_hex(6) + "@example.invalid"
    password = "Aa!9" + secrets.token_hex(24)
    cognito.admin_create_user(UserPoolId=pool, Username=email, MessageAction="SUPPRESS",
        UserAttributes=[{"Name": "email", "Value": email}, {"Name": "email_verified", "Value": "true"}])
    cognito.admin_set_user_password(UserPoolId=pool, Username=email, Password=password, Permanent=True)
    return cognito.initiate_auth(ClientId=client, AuthFlow="USER_PASSWORD_AUTH", AuthParameters={
        "USERNAME": email, "PASSWORD": password})["AuthenticationResult"]["AccessToken"]

def request(method, path, token=None, body=None, expected=200):
    headers = {"Content-Type": "application/json", "Origin": origin}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(base + path, method=method, headers=headers,
        data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req) as response:
            status, data = response.status, json.load(response)
    except urllib.error.HTTPError as error:
        status, data = error.code, json.load(error)
    assert status == expected, (method, path, status, data.get("message") or data.get("error"))
    print(method, path.split("?")[0], status, flush=True)
    return data

owner, other = identity(), identity()
path = "/family/members"
request("GET", path, expected=401)
assert request("GET", path, owner)["members"] == []
member = {"name": "Synthetic Member", "relationship": "Mother", "dateOfBirth": "1980-01-01", "mobile": "+919876543210"}
request("POST", path, owner, {"name": "Invalid"}, 400)
saved = request("POST", path, owner, member, 201)["member"]
member_id = saved["memberId"]
item = path + "/" + member_id
assert request("GET", item, owner)["member"]["name"] == member["name"]
assert request("GET", path, other)["members"] == []
request("GET", item, other, expected=404)
request("PUT", item, other, {"name": "Forbidden"}, 404)
request("POST", path, owner, {**member, "name": "Duplicate Parent", "mobile": "+919876543211"}, 409)
assert request("PUT", item, owner, {"name": "Updated Member"})["member"]["name"] == "Updated Member"
request("POST", "/profile-picture/upload", other, {"memberId": member_id, "contentType": "image/png"}, 404)
photo = request("POST", "/profile-picture/upload", owner, {"memberId": member_id, "contentType": "image/png"})
png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK1sAAAAASUVORK5CYII=")
boundary = "familykit" + secrets.token_hex(10)
parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode() for key, value in photo["upload"]["fields"].items()]
parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="test.png"\r\nContent-Type: image/png\r\n\r\n'.encode() + png + f'\r\n--{boundary}--\r\n'.encode())
with urllib.request.urlopen(urllib.request.Request(photo["upload"]["url"], data=b"".join(parts), headers={"Content-Type": "multipart/form-data; boundary=" + boundary, "Origin": origin})) as response:
    assert response.status in (200, 201, 204)
    assert response.headers.get("Access-Control-Allow-Origin") == origin
    print("S3 upload and browser origin passed", flush=True)
request("POST", "/profile-picture/confirm", owner, {"memberId": member_id, "profilePictureKey": photo["profilePictureKey"]})
retrieved = request("GET", "/profile-picture/photo?memberId=" + member_id, owner)
assert retrieved["hasPhoto"]
with urllib.request.urlopen(retrieved["photoUrl"]) as response:
    assert response.read() == png
request("GET", "/profile-picture/photo?memberId=" + member_id, other, expected=404)
request("DELETE", "/profile-picture/photo", owner, {"memberId": member_id})
assert not request("GET", "/profile-picture/photo?memberId=" + member_id, owner)["hasPhoto"]
request("DELETE", item, other, expected=404)
request("DELETE", item, owner)
assert request("GET", path, owner)["members"] == []
print("Family member CRUD, validation, ownership, and image round trip passed", flush=True)
