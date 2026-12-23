"""Live Mumbai smoke tests; only synthetic accounts and records are mutated."""
import base64
import json
import secrets
import sys
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

import boto3

session = boto3.Session(profile_name="familykit-mumbai", region_name="ap-south-1")
assert session.client("sts").get_caller_identity()["Account"] == "675396683164"
db = session.resource("dynamodb")
cognito = session.client("cognito-idp")
pool = "ap-south-1_aIY55IC92"
client = "5dnlm5n9i605hgsge6ntlco2a4"
connections = db.Table("familykit-mumbai-connections")
pin_table = db.Table("familykit-mumbai-auth-20261219-pin")
hosts = {"auth": "ephbw57m20", "family": "acipy0uo4e", "personal": "u3ikvf75o4",
         "connections": "kjfkkqpnk7", "documents": "czguffedj3"}
results = []
token = None
cleanup = []

def record(name, expected, actual, passed):
    results.append({"name": name, "expected": expected, "actual": actual, "status": "PASS" if passed else "FAIL"})
    print(name, results[-1]["status"], actual, flush=True)

def request(module, method, path, expected, body=None, auth=True):
    headers = {"Content-Type": "application/json", "Origin": "https://family-kit-prelim-page.amplify.app"}
    if auth and token:
        headers["Authorization"] = "Bearer " + token
    req = Request(f"https://{hosts[module]}.execute-api.ap-south-1.amazonaws.com{path}", method=method,
                  headers=headers, data=json.dumps(body).encode() if body is not None else None)
    try:
        with urlopen(req, timeout=30) as response:
            status, payload = response.status, json.load(response)
    except HTTPError as error:
        status, payload = error.code, json.load(error)
    label = f"{module}: {method} {path.split('?')[0]}" if not any(c.isdigit() for c in path) else f"{module}: {method} record route"
    record(label, f"HTTP {expected}", f"HTTP {status}", status == expected)
    if status != expected:
        raise AssertionError(label)
    return payload

email = "founding-audit-" + secrets.token_hex(8) + "@example.invalid"
password = "Aa!9" + secrets.token_hex(24)
subject = None
created = False
try:
    status = request("connections", "GET", "/founding", 200, auth=False)
    record("Founding status", "founding mode, numeric counts, open enrollment", str(status),
           status["mode"] == "founding" and isinstance(status["displayRemainingFamilies"], int) and isinstance(status["remainingMemberSpots"], int) and status["newFamiliesOpen"])
    cognito.admin_create_user(UserPoolId=pool, Username=email, MessageAction="SUPPRESS",
        UserAttributes=[{"Name": "email", "Value": email}, {"Name": "email_verified", "Value": "true"}])
    created = True
    cognito.admin_set_user_password(UserPoolId=pool, Username=email, Password=password, Permanent=True)
    token = cognito.initiate_auth(ClientId=client, AuthFlow="USER_PASSWORD_AUTH", AuthParameters={"USERNAME": email, "PASSWORD": password})["AuthenticationResult"]["AccessToken"]
    encoded = token.split(".")[1]
    subject = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))["sub"]
    request("auth", "POST", "/pin", 401, {"pin": "4827"}, auth=False)
    request("auth", "POST", "/pin", 200, {"pin": "4827", "yourName": "Founding Audit", "familyName": "Synthetic"})
    membership = connections.get_item(Key={"pk": "USER#" + subject}, ConsistentRead=True).get("Item")
    family = connections.get_item(Key={"pk": "FAMILY#" + membership["familyId"]}, ConsistentRead=True).get("Item") if membership else None
    record("Atomic founding reservation", "PIN and a new family owned by the synthetic Cognito subject", "Owned family and membership present" if family else "Missing membership", bool(family and family["firstUser"] == subject))
    request("auth", "GET", "/profile", 200)
    request("connections", "GET", "/family-connection", 200)
    for module, path, plural in [("family", "/family/members", "members"), ("personal", "/diary", "entries"), ("personal", "/notes", "notes"), ("personal", "/events", "events"), ("personal", "/contacts", "contacts"), ("documents", "/documents", "documents"), ("documents", "/scans", "documents")]:
        try:
            request(module, "GET", path, 401, auth=False)
            payload = request(module, "GET", path, 200)
            record(module + " empty-account isolation " + path, "Empty list", str(len(payload.get(plural, []))) + " records", payload.get(plural) == [])
        except Exception as exc:
            record(module + " list check " + path, "Successful isolation check", type(exc).__name__, False)
    for module, path, entity, key, body in [
        ("family", "/family/members", "member", "memberId", {"name": "Test Member", "relationship": "Mother", "dateOfBirth": "1980-01-01", "mobile": "+919876543210"}),
        ("personal", "/diary", "entry", "entryId", {"entryDate": "2026-12-21", "title": "Test diary", "content": "Synthetic entry", "mood": "happy"}),
        ("personal", "/notes", "note", "noteId", {"title": "Test note", "content": "Synthetic note"}),
        ("personal", "/events", "event", "eventId", {"title": "Test event", "startDate": "2026-12-31", "allDay": True, "category": "Notes", "recurrence": "none"}),
        ("personal", "/contacts", "contact", "contactId", {"name": "Test contact", "category": "Emergency & Safety", "role": "Police Contact", "mobileNumber": "+919000000001"}),
    ]:
        try:
            saved = request(module, "POST", path, 201, body)[entity]
            detail = path + "/" + saved[key]
            cleanup.append((module, detail))
            if entity != "event": request(module, "GET", detail, 200)
            request(module, "PUT", detail, 200, {**body, "name" if "name" in body else "title": "Updated test"})
            request(module, "DELETE", detail, 200)
            cleanup.remove((module, detail))
        except Exception as exc:
            record(module + " CRUD " + path, "Create, read, update, delete", type(exc).__name__, False)
    request("personal", "POST", "/notifications/push", 200, {"action": "status"})
    request("personal", "POST", "/notifications/push", 401, {"action": "status"}, auth=False)
except Exception as exc:
    detail = str(exc.reason) if isinstance(exc, URLError) else type(exc).__name__
    record("Live suite completion", "All smoke tests execute", detail, False)
finally:
    for module, detail in cleanup:
        try: request(module, "DELETE", detail, 200)
        except Exception: pass
    if subject:
        membership = connections.get_item(Key={"pk": "USER#" + subject}, ConsistentRead=True).get("Item")
        if membership:
            # Only the exact test family can be removed. Roll back its reservation atomically.
            family_key = "FAMILY#" + membership["familyId"]
            db.meta.client.transact_write_items(TransactItems=[
                {"Delete": {"TableName": connections.name, "Key": {"pk": family_key}, "ConditionExpression": "firstUser = :u AND attribute_not_exists(secondUser)", "ExpressionAttributeValues": {":u": subject}}},
                {"Delete": {"TableName": connections.name, "Key": {"pk": "USER#" + subject}, "ConditionExpression": "familyId = :f", "ExpressionAttributeValues": {":f": membership["familyId"]}}},
                {"Delete": {"TableName": pin_table.name, "Key": {"userId": subject}}},
                {"Update": {"TableName": connections.name, "Key": {"pk": "CONTROL"}, "UpdateExpression": "ADD families :minus", "ConditionExpression": "families >= :one", "ExpressionAttributeValues": {":minus": -1, ":one": 1}}},
            ])
            record("Test reservation cleanup", "Test family, PIN and membership removed; reservation released", "Transaction successful", True)
        else:
            pin_table.delete_item(Key={"userId": subject})
    if created: cognito.admin_delete_user(UserPoolId=pool, Username=email)
    with open(sys.argv[1], "w", encoding="utf-8") as output:
        json.dump(results, output, indent=2)
if any(row["status"] == "FAIL" for row in results): sys.exit(1)
