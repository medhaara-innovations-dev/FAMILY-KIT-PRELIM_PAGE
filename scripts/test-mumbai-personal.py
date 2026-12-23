"""Smoke-test the four Mumbai modules with two synthetic accounts."""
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
connections = "https://kjfkkqpnk7.execute-api.ap-south-1.amazonaws.com"
origin = "https://family-kit-prelim-page.amplify.app"
cognito = session.client("cognito-idp")
pool = "ap-south-1_aIY55IC92"
client = "5dnlm5n9i605hgsge6ntlco2a4"

def request(method, path, token=None, body=None, expected=200, host=base):
    headers = {"Content-Type": "application/json", "Origin": origin}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(host + path, method=method, headers=headers, data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req) as response:
            status, data = response.status, json.load(response)
            assert response.headers.get("Access-Control-Allow-Origin") == origin
    except urllib.error.HTTPError as error:
        status, data = error.code, json.load(error)
    assert status == expected, (method, path, status, data.get("message") or data.get("error"))
    print(method, path, status, flush=True)
    return data

def identity(name):
    email = "personal-smoke-" + secrets.token_hex(8) + "@example.invalid"
    password = "Aa!9" + secrets.token_hex(24)
    cognito.admin_create_user(UserPoolId=pool, Username=email, MessageAction="SUPPRESS", UserAttributes=[{"Name": "email", "Value": email}, {"Name": "email_verified", "Value": "true"}])
    cognito.admin_set_user_password(UserPoolId=pool, Username=email, Password=password, Permanent=True)
    token = cognito.initiate_auth(ClientId=client, AuthFlow="USER_PASSWORD_AUTH", AuthParameters={"USERNAME": email, "PASSWORD": password})["AuthenticationResult"]["AccessToken"]
    request("POST", "/pin", token, {"pin": "4827", "yourName": name, "familyName": "Synthetic"}, host=auth)
    return token

owner, peer = identity("Personal Owner"), identity("Personal Peer")
for path, singular, plural, key, payload in [
    ("/diary", "entry", "entries", "entryId", {"entryDate": "2026-12-20", "title": "Diary test", "content": "Private entry", "mood": "happy"}),
    ("/notes", "note", "notes", "noteId", {"title": "Note test", "content": "Private note", "reminder": True}),
]:
    request("GET", path, expected=401)
    assert request("GET", path, owner)[plural] == []
    request("POST", path, owner, {"content": ""}, 400)
    item = request("POST", path, owner, payload, 201)[singular]
    detail = path + "/" + item[key]
    assert request("GET", detail, owner)[singular]["content"] == payload["content"]
    request("GET", detail, peer, expected=404)
    assert request("GET", path, peer)[plural] == []
    assert request("PUT", detail, owner, {**payload, "title": "Updated"})[singular]["title"] == "Updated"
    request("DELETE", detail, owner)
    assert request("GET", path, owner)[plural] == []

request("GET", "/events", expected=401)
event = {"title": "Shared test", "startDate": "2026-12-31", "allDay": True, "recurrence": "monthly", "familyEvent": True, "category": "Notes", "notes": "private", "reminderTime": "09:00"}
request("POST", "/events", owner, {**event, "startDate": "bad"}, 400)
saved = request("POST", "/events", owner, event, 201)["event"]
event_path = "/events/" + saved["eventId"]
request("PUT", event_path, peer, event, 404)
assert request("GET", "/events", peer)["events"] == []
request("PUT", event_path + "/occurrences/2027-02-28", owner, {"completed": True})
request("DELETE", event_path + "/occurrences/2027-01-31", owner)
private = request("POST", "/events", owner, {**event, "familyEvent": False}, 201)["event"]

request("GET", "/contacts", expected=401)
assert len(request("GET", "/contacts/categories?schema=2", owner)["categories"]) == 14
contact = {"name": "Test contact", "category": "Emergency & Safety", "role": "Police Contact", "mobileNumber": "+919000000001"}
request("POST", "/contacts", owner, {**contact, "mobileNumber": "bad"}, 400)
one = request("POST", "/contacts", owner, contact, 201)["contact"]
two = request("POST", "/contacts", owner, {**contact, "name": "Second"}, 201)["contact"]
request("POST", "/contacts", owner, contact, 409)
contact_path = "/contacts/" + one["contactId"]
request("GET", contact_path, peer, expected=404)
assert request("GET", "/contacts?schema=2", peer)["contacts"] == []
request("PUT", contact_path, owner, {**contact, "name": "Updated contact"})

request("GET", "/family-connection", owner, host=connections)
invite = request("POST", "/invitations", owner, {"relationship": "Brother", "reverseRelationship": "Sister"}, 201, host=connections)
request("POST", "/invitations/accept", peer, {"token": invite["token"]}, host=connections)
shared_events = request("GET", "/family-connection/events", peer, host=connections)["events"]
assert len(shared_events) == 1 and shared_events[0]["eventId"] == saved["eventId"]
assert "notes" not in shared_events[0] and "reminderTime" not in shared_events[0]
assert len(request("GET", "/family-connection/contacts", peer, host=connections)["contacts"]) == 2
assert request("GET", "/diary", peer)["entries"] == []
assert request("GET", "/notes", peer)["notes"] == []
request("DELETE", contact_path, owner)
request("DELETE", "/contacts/" + two["contactId"], owner)
request("DELETE", event_path, owner)
request("DELETE", "/events/" + private["eventId"], owner)
assert request("GET", "/family-connection/events", peer, host=connections)["events"] == []
assert request("GET", "/family-connection/contacts", peer, host=connections)["contacts"] == []
print("All four modules and connected sharing passed", flush=True)
