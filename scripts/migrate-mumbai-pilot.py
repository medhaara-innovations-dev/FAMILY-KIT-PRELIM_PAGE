"""Copy one verified Sydney account's owned records and objects to Mumbai.

Existing account links, invitation tokens and shared grants are deliberately excluded.
Run only for an approved pilot email. Source credentials are used for reads only.
"""
import argparse
import hashlib
import json
import secrets
import uuid
from urllib.request import Request, urlopen

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError


parser = argparse.ArgumentParser()
parser.add_argument("email")
parser.add_argument("--apply", action="store_true")
args = parser.parse_args()
email = args.email.strip().lower()
source = boto3.Session(profile_name="familykit", region_name="ap-southeast-2")
dest = boto3.Session(profile_name="familykit-mumbai", region_name="ap-south-1")
assert source.client("sts").get_caller_identity()["Account"] == "748348796658"
assert dest.client("sts").get_caller_identity()["Account"] == "675396683164"
source_pool, dest_pool = "ap-southeast-2_XKEDA5qep", "ap-south-1_aIY55IC92"
sc, dc = source.client("cognito-idp"), dest.client("cognito-idp")
sd, dd = source.resource("dynamodb"), dest.resource("dynamodb")
ss, ds = source.client("s3"), dest.client("s3")
connections = "familykit-mumbai-connections"
mapping = {
    "FamilyKitPinCredentials": "familykit-mumbai-auth-20261219-pin",
    "FamilyKitFamilyMembers": "familykit-mumbai-family-members",
    "FamilyKit-DocumentScanner": "familykit-mumbai-scanner",
    "Fkdocuments": "familykit-mumbai-documents",
    "FamilyKit-Diary": "familykit-mumbai-diary",
    "FamilyKit-Notes": "familykit-mumbai-notes",
    "FamilyKit-Events": "familykit-mumbai-events",
    "FamilyKit-ImportantContacts": "familykit-mumbai-contacts",
}
bucket_map = {
    "familykit-document-scanner-748348796658": "familykit-mumbai-documents-675396683164",
    "fk-documents-storage": "familykit-mumbai-documents-675396683164",
    "family-kit-profile-pictures": "familykit-mumbai-family-photos-675396683164",
}


def matching_users(client, pool):
    return [u for p in client.get_paginator("list_users").paginate(
        UserPoolId=pool, Filter=f'email = "{email}"') for u in p["Users"]]


def owned_rows(table):
    rows = []
    query = {"KeyConditionExpression": Key("userId").eq(old), "ConsistentRead": True}
    while True:
        page = table.query(**query)
        rows.extend(page["Items"])
        if not page.get("LastEvaluatedKey"):
            return rows
        query["ExclusiveStartKey"] = page["LastEvaluatedKey"]


users = matching_users(sc, source_pool)
assert len(users) == 1 and users[0]["Enabled"]
assert users[0]["UserStatus"] == "CONFIRMED" or (
    users[0]["UserStatus"] == "EXTERNAL_PROVIDER" and users[0]["Username"].lower().startswith("google_")
), "Source identity must be confirmed or a verified Google identity."
attrs = {a["Name"]: a["Value"] for a in users[0]["Attributes"]}
assert attrs["email_verified"] == "true" and attrs["email"].lower() == email
old = attrs["sub"]
assert not matching_users(dc, dest_pool), "Destination account already exists; refusing overwrite."
rows = {name: owned_rows(sd.Table(name)) for name in mapping}
assert len(rows["FamilyKitPinCredentials"]) == 1
pin = rows["FamilyKitPinCredentials"][0]
assert len(bytes.fromhex(pin["pinHash"])) == 32 and len(bytes.fromhex(pin["salt"])) == 32
assert int(pin["iterations"]) == 600000
assert not owned_rows(sd.Table("FamilyKit-Documents")), "Legacy documents need a separate schema mapping."
for name, records in rows.items():
    print(name, len(records), flush=True)


def strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for v in value.values():
            yield from strings(v)
    elif isinstance(value, (list, set, tuple)):
        for v in value:
            yield from strings(v)


objects = []
for bucket, target in bucket_map.items():
    for page in ss.get_paginator("list_objects_v2").paginate(Bucket=bucket):
        for obj in page.get("Contents", []):
            key = obj["Key"]
            if old in key.split("/"):
                objects.append((bucket, target, key, obj["Size"]))
object_keys = {o[2] for o in objects}
for records in rows.values():
    for row in records:
        for value in strings(row):
            if old in value.split("/") and value.startswith(("documents/", "uploads/", "profile-pictures/")):
                assert value in object_keys, "Referenced source object is missing."
assert len({(o[1], o[2]) for o in objects}) == len(objects), "Conflicting source keys."
print("Owned objects:", len(objects), "bytes:", sum(o[3] for o in objects), flush=True)
if not args.apply:
    raise SystemExit(0)

control = dd.Table(connections).get_item(Key={"pk": "CONTROL"}, ConsistentRead=True)["Item"]
assert control["mode"] == "founding" and control["families"] < 100
assert not matching_users(dc, dest_pool)
password = "Aa!9" + secrets.token_hex(32)
created = dc.admin_create_user(UserPoolId=dest_pool, Username=email, MessageAction="SUPPRESS",
    UserAttributes=[{"Name": "email", "Value": email}, {"Name": "email_verified", "Value": "true"}])["User"]
new = next(a["Value"] for a in created["Attributes"] if a["Name"] == "sub")
username = created["Username"]
copied = []
committed = False
transaction_attempted = False


def rewrite(value):
    if isinstance(value, str):
        for src, dst in bucket_map.items():
            if value == src:
                return dst
        return value.replace(old, new)
    if isinstance(value, dict):
        return {rewrite(k): rewrite(v) for k, v in value.items()}
    if isinstance(value, list):
        return [rewrite(v) for v in value]
    if isinstance(value, set):
        return {rewrite(v) for v in value}
    return value


def verify_api(host, path, token):
    request = Request(f"https://{host}.execute-api.ap-south-1.amazonaws.com{path}",
                      headers={"Authorization": "Bearer " + token})
    with urlopen(request, timeout=30) as response:
        return json.load(response)


try:
    for bucket, target, key, size in objects:
        result = ss.get_object(Bucket=bucket, Key=key)
        data = result["Body"].read()
        assert len(data) == size
        dest_key = rewrite(key)
        metadata = rewrite(result.get("Metadata", {}))
        properties = {k: result[k] for k in ("ContentType", "ContentDisposition", "CacheControl", "ContentEncoding", "ContentLanguage") if k in result}
        ds.put_object(Bucket=target, Key=dest_key, Body=data, Metadata=metadata,
                      IfNoneMatch="*", **properties)
        copied.append((target, dest_key))
        copy = ds.get_object(Bucket=target, Key=dest_key)["Body"].read()
        assert hashlib.sha256(data).digest() == hashlib.sha256(copy).digest()
    print("All object checksums verified", flush=True)
    actions = []
    pin_action = None
    for src, target in mapping.items():
        for row in rows[src]:
            item = rewrite(row)
            action = {"Put": {"TableName": target, "Item": item,
                              "ConditionExpression": "attribute_not_exists(userId)"}}
            if src == "FamilyKitPinCredentials":
                pin_action = action
            else:
                actions.append(action)
    # Keep the account's PIN and membership absent until all owned data is staged.
    # Small transactions also bound payload size for large scanner records.
    if len(actions) > 90:
        transaction_attempted = True
        for offset in range(0, len(actions), 8):
            dd.meta.client.transact_write_items(TransactItems=actions[offset:offset + 8],
                                               ClientRequestToken=str(uuid.uuid4()))
        print("Larger account rows staged successfully", flush=True)
        actions = []
    actions.append(pin_action)
    family_id = str(uuid.uuid4())
    for item in ({"pk": "FAMILY#" + family_id, "firstUser": new},
                 {"pk": "USER#" + new, "familyId": family_id}):
        actions.append({"Put": {"TableName": connections, "Item": item,
                                "ConditionExpression": "attribute_not_exists(pk)"}})
    actions.append({"Update": {"TableName": connections, "Key": {"pk": "CONTROL"},
        "UpdateExpression": "ADD families :one", "ConditionExpression": "#mode = :mode AND families < :cap",
        "ExpressionAttributeNames": {"#mode": "mode"},
        "ExpressionAttributeValues": {":one": 1, ":mode": "founding", ":cap": 100}}})
    transaction_attempted = True
    dd.meta.client.transact_write_items(TransactItems=actions, ClientRequestToken=str(uuid.uuid4()))
    committed = True
    for src, target in mapping.items():
        table = dd.Table(target)
        for row in rows[src]:
            expected = rewrite(row)
            key = {field["AttributeName"]: expected[field["AttributeName"]] for field in table.key_schema}
            assert table.get_item(Key=key, ConsistentRead=True)["Item"] == expected
    print("All owned rows verified", flush=True)
    dc.admin_set_user_password(UserPoolId=dest_pool, Username=username, Password=password, Permanent=True)
    token = dc.initiate_auth(ClientId="5dnlm5n9i605hgsge6ntlco2a4", AuthFlow="USER_PASSWORD_AUTH",
        AuthParameters={"USERNAME": email, "PASSWORD": password})["AuthenticationResult"]["AccessToken"]
    profile = verify_api("ephbw57m20", "/profile", token)
    assert profile["yourName"] == pin["yourName"]
    print("Mumbai profile API passed", flush=True)
    members = verify_api("acipy0uo4e", "/family/members", token)
    assert len(members["members"]) == sum(row["memberId"] != "PROFILE#SELF" for row in rows["FamilyKitFamilyMembers"])
    print("Mumbai member API passed", flush=True)
    scans = verify_api("czguffedj3", "/scans", token)
    assert len(scans["documents"]) == sum(not row.get("internalKind") and not row.get("reviewPending") for row in rows["FamilyKit-DocumentScanner"])
    print("Mumbai scanner API returned", len(scans["documents"]), "current records", flush=True)
    drafts = verify_api("czguffedj3", "/scans?drafts=1", token)["documents"]
    assert len(drafts) == sum(not row.get("internalKind") and bool(row.get("reviewPending")) for row in rows["FamilyKit-DocumentScanner"])
    for row in rows["FamilyKit-DocumentScanner"]:
        if row.get("internalKind") or not row.get("objectKey"):
            continue
        path = "/scans/" + row["documentId"] + "/original"
        url = verify_api("czguffedj3", path, token)["url"]
        with urlopen(url, timeout=30) as response:
            data = response.read()
        source_bucket = next(bucket for bucket, _, key, _ in objects if key == row["objectKey"])
        original = ss.get_object(Bucket=source_bucket, Key=row["objectKey"])["Body"].read()
        assert hashlib.sha256(data).digest() == hashlib.sha256(original).digest()
    print("All current and draft original downloads verified", flush=True)
    contacts = verify_api("u3ikvf75o4", "/contacts", token)["contacts"]
    assert len(contacts) == sum(row["contactId"] != "__EMERGENCY_COUNT__" for row in rows["FamilyKit-ImportantContacts"])
    print("Mumbai contacts API passed", flush=True)
    challenge = dc.initiate_auth(ClientId="5dnlm5n9i605hgsge6ntlco2a4", AuthFlow="CUSTOM_AUTH",
        AuthParameters={"USERNAME": username})
    assert challenge["ChallengeName"] == "CUSTOM_CHALLENGE"
    print("PIN authentication challenge starts successfully", flush=True)
    print("Migration complete. Existing PIN hash preserved; original PIN login requires owner verification.", flush=True)
except Exception:
    if not transaction_attempted:
        for bucket, key in copied:
            ds.delete_object(Bucket=bucket, Key=key)
        dc.admin_delete_user(UserPoolId=dest_pool, Username=username)
        print("Rolled back uncommitted pilot objects and account.", flush=True)
    else:
        print("Transaction was attempted; inspect pilot records before retrying. Committed:", committed, flush=True)
    raise
