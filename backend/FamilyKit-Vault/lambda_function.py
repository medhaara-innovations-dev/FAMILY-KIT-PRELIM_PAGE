"""FamilyKit Secure Vault API.

Stores only end-to-end encrypted data: salts, IVs, wrapped keys and
ciphertext produced in the browser. This function can never read card
numbers, CVVs or passwords. Ownership always comes from the Cognito JWT.
Request bodies and ciphertext are never logged. See docs/16-SECURE-VAULT.md.
"""
import base64
import binascii
import hashlib
import json
import os
import re
from datetime import datetime, timedelta, timezone
from uuid import UUID

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

TABLE_NAME = os.environ["VAULT_TABLE_NAME"]
BUCKET = os.environ["VAULT_BUCKET"]
REGION = os.environ.get("AWS_REGION", "ap-south-1")

table = boto3.resource("dynamodb").Table(TABLE_NAME)
CONNECTIONS_TABLE = os.environ.get("CONNECTIONS_TABLE")
PUSH_FUNCTION = os.environ.get("PUSH_FUNCTION")
connections = boto3.resource("dynamodb").Table(CONNECTIONS_TABLE) if CONNECTIONS_TABLE else None
s3 = boto3.client("s3", region_name=REGION, endpoint_url=f"https://s3.{REGION}.amazonaws.com",
                  config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}))

HEADER_ID = "VAULT"
ITEM_PREFIX = "ITEM#"
SIDES = ("front", "back")
MAX_ITEMS = 200
MAX_ITEM_CIPHERTEXT = 48 * 1024
MAX_BLOB_BYTES = 3 * 1024 * 1024
UPLOAD_SECONDS = 300
DOWNLOAD_SECONDS = 60
B64 = re.compile(r"^[A-Za-z0-9+/]+={0,2}$")
# Plain-text labels the owner chose to reveal so the Money page can count cards while the vault is locked.
# Only cards are labelled; passwords stay fully hidden. Card contents always remain encrypted.
LABELLED_KINDS = ("card",)
MEMBER_ID = re.compile(r"^[A-Za-z0-9#:_-]{1,80}$")


class BadRequest(Exception):
    pass


def reply(status, body):
    return {"statusCode": status,
            "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"},
            "body": json.dumps(body)}


def now():
    return datetime.now(timezone.utc).isoformat()


def user_of(event):
    return (event.get("requestContext", {}).get("authorizer", {}).get("jwt", {})
            .get("claims", {}).get("sub"))


def body_of(event):
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    try:
        body = json.loads(raw)
    except (ValueError, TypeError):
        raise BadRequest("Invalid request body.")
    if not isinstance(body, dict):
        raise BadRequest("Invalid request body.")
    return body


def b64(value, *, min_bytes=1, max_bytes):
    if not isinstance(value, str) or not B64.fullmatch(value) or len(value) > (max_bytes * 4) // 3 + 4:
        raise BadRequest("Invalid encrypted data.")
    try:
        size = len(base64.b64decode(value, validate=True))
    except (binascii.Error, ValueError):
        raise BadRequest("Invalid encrypted data.")
    if not min_bytes <= size <= max_bytes:
        raise BadRequest("Invalid encrypted data.")
    return value


def item_id(value):
    try:
        parsed = str(UUID(str(value)))
    except ValueError:
        raise BadRequest("Invalid vault item.")
    if parsed != value:
        raise BadRequest("Invalid vault item.")
    return parsed


def clean_header(header):
    """Accept only the documented header shape; every secret field is opaque base64."""
    if not isinstance(header, dict) or header.get("version") != 1:
        raise BadRequest("Unsupported vault version.")
    kdf, phrase, recovery = header.get("kdf"), header.get("passphrase"), header.get("recovery")
    if (not isinstance(kdf, dict) or kdf.get("name") != "PBKDF2-SHA256"
            or not isinstance(kdf.get("iterations"), int) or isinstance(kdf.get("iterations"), bool)
            or not 100_000 <= kdf["iterations"] <= 5_000_000
            or not isinstance(phrase, dict) or not isinstance(recovery, dict)):
        raise BadRequest("Invalid vault header.")
    return {
        "version": 1,
        "kdf": {"name": "PBKDF2-SHA256", "iterations": kdf["iterations"], "salt": b64(kdf.get("salt"), min_bytes=16, max_bytes=32)},
        "passphrase": {"iv": b64(phrase.get("iv"), min_bytes=12, max_bytes=12), "key": b64(phrase.get("key"), min_bytes=32, max_bytes=64)},
        "recovery": {"salt": b64(recovery.get("salt"), min_bytes=16, max_bytes=32),
                     "iv": b64(recovery.get("iv"), min_bytes=12, max_bytes=12),
                     "key": b64(recovery.get("key"), min_bytes=32, max_bytes=64)},
    }


def public_header(item):
    header = dict(item["header"])
    header["kdf"] = {**header["kdf"], "iterations": int(header["kdf"]["iterations"])}  # DynamoDB returns Decimal
    header["version"] = int(header["version"])
    return {"header": header, "revision": int(item["revision"]), "updatedAt": item["updatedAt"]}


def public_item(item):
    result = {"itemId": item["recordId"][len(ITEM_PREFIX):], "ciphertext": item["ciphertext"],
              "blobs": sorted(item.get("blobs", [])), "revision": int(item["revision"]),
              "updatedAt": item["updatedAt"]}
    if item.get("kind") in LABELLED_KINDS:
        result["kind"] = item["kind"]
        if item.get("memberId"):
            result["memberId"] = item["memberId"]
    return result


def item_labels(body):
    """Validate the optional plain-text kind and owner labels; returns DynamoDB attributes."""
    kind, member = body.get("kind"), body.get("memberId")
    if kind is None:
        if member is not None:
            raise BadRequest("Invalid vault item label.")
        return {}
    if kind not in LABELLED_KINDS:
        raise BadRequest("Invalid vault item label.")
    if member is not None and (not isinstance(member, str) or not MEMBER_ID.match(member)):
        raise BadRequest("Invalid card owner.")
    return {"kind": kind, **({"memberId": member} if member else {})}


def blob_key(user, iid, side):
    return f"{user}/{iid}/{side}"


def list_items(user):
    items, start = [], None
    while True:
        args = {"KeyConditionExpression": "userId = :u AND begins_with(recordId, :p)",
                "ExpressionAttributeValues": {":u": user, ":p": ITEM_PREFIX}, "ConsistentRead": True}
        if start:
            args["ExclusiveStartKey"] = start
        page = table.query(**args)
        items += page.get("Items", [])
        start = page.get("LastEvaluatedKey")
        if not start:
            return items


def delete_blobs(user, iid):
    s3.delete_objects(Bucket=BUCKET, Delete={"Objects": [{"Key": blob_key(user, iid, side)} for side in SIDES], "Quiet": True})


def require_vault(user):
    item = table.get_item(Key={"userId": user, "recordId": HEADER_ID}, ConsistentRead=True).get("Item")
    if not item:
        raise LookupError("Set up your vault first.")
    return item


# ------------------------------------------------------------------ routes

def get_vault(user, _event):
    item = table.get_item(Key={"userId": user, "recordId": HEADER_ID}, ConsistentRead=True).get("Item")
    return reply(200, public_header(item)) if item else reply(404, {"message": "No vault yet."})


def put_vault(user, event):
    body = body_of(event)
    header = clean_header(body.get("header"))
    expected = body.get("expectedRevision")
    stamp = now()
    try:
        if expected is None:
            table.put_item(Item={"userId": user, "recordId": HEADER_ID, "header": header, "revision": 1,
                                 "createdAt": stamp, "updatedAt": stamp},
                           ConditionExpression="attribute_not_exists(recordId)")
            revision = 1
        else:
            if not isinstance(expected, int) or isinstance(expected, bool):
                raise BadRequest("Invalid revision.")
            # Changing the passphrase must not change the recovery wrap or the vault key.
            current = require_vault(user)
            if current["header"]["recovery"] != header["recovery"]:
                raise BadRequest("The recovery key cannot be changed here.")
            table.update_item(Key={"userId": user, "recordId": HEADER_ID},
                              UpdateExpression="SET header = :h, revision = :next, updatedAt = :t",
                              ConditionExpression="revision = :expected",
                              ExpressionAttributeValues={":h": header, ":next": expected + 1, ":t": stamp, ":expected": expected})
            revision = expected + 1
    except ClientError as error:
        if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return reply(409, {"message": "Your vault changed on another device. Reload and try again."})
        raise
    return reply(200, {"header": header, "revision": revision, "updatedAt": stamp})


def delete_vault(user, _event):
    for item in list_items(user):
        delete_blobs(user, item["recordId"][len(ITEM_PREFIX):])
        table.delete_item(Key={"userId": user, "recordId": item["recordId"]})
    table.delete_item(Key={"userId": user, "recordId": HEADER_ID})
    # A new vault has a new key: old emergency envelopes and this user's contact key are useless.
    for record in emergency_records(user):
        table.delete_item(Key={"userId": user, "recordId": record["recordId"]})
    return reply(200, {"deleted": True})


def get_items(user, _event):
    require_vault(user)
    return reply(200, {"items": [public_item(item) for item in list_items(user)]})


def put_item(user, event):
    require_vault(user)
    iid = item_id((event.get("pathParameters") or {}).get("itemId"))
    body = body_of(event)
    ciphertext = b64(body.get("ciphertext"), min_bytes=29, max_bytes=MAX_ITEM_CIPHERTEXT)
    expected = body.get("expectedRevision")
    blobs = body.get("blobs", [])
    if not isinstance(blobs, list) or any(side not in SIDES for side in blobs) or len(set(blobs)) != len(blobs):
        raise BadRequest("Invalid card images.")
    labels = item_labels(body)
    stamp = now()
    key = {"userId": user, "recordId": ITEM_PREFIX + iid}
    try:
        if expected is None:
            if len(list_items(user)) >= MAX_ITEMS:
                return reply(400, {"message": f"You can store up to {MAX_ITEMS} vault items."})
            table.put_item(Item={**key, "ciphertext": ciphertext, "blobs": sorted(blobs), "revision": 1,
                                 "createdAt": stamp, "updatedAt": stamp, **labels},
                           ConditionExpression="attribute_not_exists(recordId)")
            revision = 1
        else:
            if not isinstance(expected, int) or isinstance(expected, bool):
                raise BadRequest("Invalid revision.")
            values = {":c": ciphertext, ":b": sorted(blobs), ":next": expected + 1, ":t": stamp, ":expected": expected}
            update = "SET ciphertext = :c, blobs = :b, revision = :next, updatedAt = :t"
            for name in ("kind", "memberId"):
                if name in labels:
                    update += f", {name} = :{name}"
                    values[f":{name}"] = labels[name]
            removed_labels = [name for name in ("kind", "memberId") if name not in labels]
            if removed_labels:
                update += " REMOVE " + ", ".join(removed_labels)
            table.update_item(Key=key, UpdateExpression=update, ConditionExpression="revision = :expected",
                              ExpressionAttributeValues=values)
            revision = expected + 1
    except ClientError as error:
        if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return reply(409, {"message": "This card changed on another device. Reload and try again."})
        raise
    removed = [side for side in SIDES if side not in blobs] if expected is not None else []
    if removed:
        s3.delete_objects(Bucket=BUCKET, Delete={"Objects": [{"Key": blob_key(user, iid, side)} for side in removed], "Quiet": True})
    return reply(200, {"itemId": iid, "revision": revision, "updatedAt": stamp})


def delete_item(user, event):
    iid = item_id((event.get("pathParameters") or {}).get("itemId"))
    delete_blobs(user, iid)
    table.delete_item(Key={"userId": user, "recordId": ITEM_PREFIX + iid})
    return reply(200, {"deleted": True})


def upload_url(user, event):
    require_vault(user)
    iid = item_id((event.get("pathParameters") or {}).get("itemId"))
    side = body_of(event).get("side")
    if side not in SIDES:
        raise BadRequest("Choose the front or back of the card.")
    post = s3.generate_presigned_post(
        Bucket=BUCKET, Key=blob_key(user, iid, side),
        Fields={"Content-Type": "application/octet-stream"},
        Conditions=[{"Content-Type": "application/octet-stream"}, ["content-length-range", 29, MAX_BLOB_BYTES]],
        ExpiresIn=UPLOAD_SECONDS)
    return reply(200, {"url": post["url"], "fields": post["fields"]})


def download_url(user, event):
    params = event.get("pathParameters") or {}
    iid = item_id(params.get("itemId"))
    side = params.get("side")
    if side not in SIDES:
        raise BadRequest("Choose the front or back of the card.")
    item = table.get_item(Key={"userId": user, "recordId": ITEM_PREFIX + iid}, ConsistentRead=True).get("Item")
    if not item or side not in item.get("blobs", []):
        return reply(404, {"message": "This card image is unavailable."})
    url = s3.generate_presigned_url("get_object", Params={"Bucket": BUCKET, "Key": blob_key(user, iid, side),
                                                          "ResponseCacheControl": "private, no-store"},
                                    ExpiresIn=DOWNLOAD_SECONDS)
    return reply(200, {"url": url})


# ------------------------------------------------------- emergency access (Phase 4)
#
# The owner nominates their connected FamilyKit family member as a trusted contact.
# The contact's device makes an RSA-OAEP key pair; its private key is stored only as an
# item in the contact's own vault. The owner's device seals the vault key to the contact's
# public key ("envelope"). This function stores the envelope and releases it to the contact
# only after they request access and the owner's waiting period passes without a decline.
# It can never open the envelope. See docs/16-SECURE-VAULT.md.

IDENTITY_ID = "EMERGENCY#IDENTITY"
GRANT_PREFIX = "EMERGENCY#GRANT#"
WAIT_DAYS = (1, 3, 7, 14)
DECLINE_COOLDOWN = timedelta(hours=24)


def emergency_records(user):
    page = table.query(KeyConditionExpression="userId = :u AND begins_with(recordId, :p)",
                       ExpressionAttributeValues={":u": user, ":p": "EMERGENCY#"}, ConsistentRead=True)
    return page.get("Items", [])


def connected_peer(user):
    """The one FamilyKit account this user is connected with, or None (same rules as connections)."""
    if not connections:
        return None
    get = lambda pk: connections.get_item(Key={"pk": pk}, ConsistentRead=True).get("Item")
    membership = get("USER#" + user)
    if not membership:
        return None
    candidates = [membership.get("familyId"), *membership.get("connectionFamilyIds", [])]
    for family_id in filter(None, candidates):
        family = get("FAMILY#" + str(family_id))
        if (family and not family.get("supersededBy") and family.get("secondUser")
                and user in (family.get("firstUser"), family.get("secondUser"))):
            return family["secondUser"] if family["firstUser"] == user else family["firstUser"]
    return None


def identity_of(user):
    return table.get_item(Key={"userId": user, "recordId": IDENTITY_ID}, ConsistentRead=True).get("Item")


def grant_of(owner, contact):
    return table.get_item(Key={"userId": owner, "recordId": GRANT_PREFIX + contact}, ConsistentRead=True).get("Item")


def parse_time(value):
    return datetime.fromisoformat(value) if value else None


def grant_status(grant, contact_identity, current):
    """pending (no request), requested, released, or stale (contact's key changed)."""
    if not contact_identity or contact_identity["fingerprint"] != grant["contactFingerprint"]:
        return "stale"
    release = parse_time(grant.get("releaseAt"))
    if not release:
        return "pending"
    return "released" if release <= current else "requested"


def public_grant(grant, status):
    return {"waitDays": int(grant["waitDays"]), "createdAt": grant["createdAt"], "status": status,
            "contactFingerprint": grant["contactFingerprint"],
            "requestedAt": grant.get("requestedAt"), "releaseAt": grant.get("releaseAt")}


def notify(user):
    """Best-effort push to the owner's devices; never blocks the request."""
    if not PUSH_FUNCTION:
        return
    try:
        boto3.client("lambda").invoke(FunctionName=PUSH_FUNCTION, InvocationType="Event",
                                      Payload=json.dumps({"source": "familykit.vault", "userId": user, "topic": "emergency"}).encode())
    except Exception as error:
        print("Emergency notification failed:", type(error).__name__)


def get_emergency(user, _event):
    current = datetime.now(timezone.utc)
    peer = connected_peer(user)
    mine, peer_identity = identity_of(user), identity_of(peer) if peer else None
    as_owner = as_contact = None
    if peer:
        if grant := grant_of(user, peer):
            as_owner = public_grant(grant, grant_status(grant, peer_identity, current))
        if grant := grant_of(peer, user):
            status = grant_status(grant, mine, current)
            as_contact = {k: v for k, v in public_grant(grant, status).items() if k != "contactFingerprint"}
    return reply(200, {
        "connected": bool(peer),
        "myIdentity": {"fingerprint": mine["fingerprint"], "publicKey": mine["publicKey"]} if mine else None,
        "peerIdentity": {"fingerprint": peer_identity["fingerprint"], "publicKey": peer_identity["publicKey"]} if peer_identity else None,
        "asOwner": as_owner, "asContact": as_contact,
    })


def put_identity(user, event):
    require_vault(user)
    public_key = b64(body_of(event).get("publicKey"), min_bytes=290, max_bytes=600)
    fingerprint = hashlib.sha256(base64.b64decode(public_key)).hexdigest()
    table.put_item(Item={"userId": user, "recordId": IDENTITY_ID, "publicKey": public_key,
                         "fingerprint": fingerprint, "updatedAt": now()})
    return reply(200, {"fingerprint": fingerprint})


def put_grant(user, event):
    require_vault(user)
    peer = connected_peer(user)
    if not peer:
        return reply(409, {"message": "Connect a family member in FamilyKit first."})
    body = body_of(event)
    wait = body.get("waitDays")
    if wait not in WAIT_DAYS or isinstance(wait, bool):
        raise BadRequest("Choose a waiting period of 1, 3, 7 or 14 days.")
    identity = identity_of(peer)
    if not identity or body.get("contactFingerprint") != identity["fingerprint"]:
        return reply(409, {"message": "Your family member's secure key changed. Check the safety code again."})
    envelope = b64(body.get("envelope"), min_bytes=256, max_bytes=512)
    table.put_item(Item={"userId": user, "recordId": GRANT_PREFIX + peer, "contactUser": peer,
                         "contactFingerprint": identity["fingerprint"], "envelope": envelope,
                         "waitDays": wait, "createdAt": now()})
    return reply(200, {"saved": True})


def delete_grant(user, _event):
    for record in emergency_records(user):
        if record["recordId"].startswith(GRANT_PREFIX):
            table.delete_item(Key={"userId": user, "recordId": record["recordId"]})
    return reply(200, {"deleted": True})


def decline_request(user, _event):
    peer = connected_peer(user)
    grant = grant_of(user, peer) if peer else None
    if not grant or not grant.get("releaseAt"):
        return reply(404, {"message": "There is no emergency request to decline."})
    table.update_item(Key={"userId": user, "recordId": GRANT_PREFIX + peer},
                      UpdateExpression="SET lastDeclinedAt = :t REMOVE requestedAt, releaseAt",
                      ExpressionAttributeValues={":t": now()})
    return reply(200, {"declined": True})


def request_access(user, _event):
    peer = connected_peer(user)
    grant = grant_of(peer, user) if peer else None
    if not grant:
        return reply(404, {"message": "You are not a trusted contact for this vault."})
    current = datetime.now(timezone.utc)
    status = grant_status(grant, identity_of(user), current)
    if status == "stale":
        return reply(409, {"message": "Your secure key changed. Ask your family member to add you again."})
    if status in ("requested", "released"):
        return reply(200, public_grant(grant, status))
    declined = parse_time(grant.get("lastDeclinedAt"))
    if declined and current - declined < DECLINE_COOLDOWN:
        return reply(429, {"message": "Your last request was declined. You can ask again 24 hours after that."})
    release = current + timedelta(days=int(grant["waitDays"]))
    try:
        table.update_item(Key={"userId": peer, "recordId": GRANT_PREFIX + user},
                          UpdateExpression="SET requestedAt = :r, releaseAt = :a",
                          ConditionExpression="attribute_exists(recordId) AND attribute_not_exists(releaseAt)",
                          ExpressionAttributeValues={":r": current.isoformat(), ":a": release.isoformat()})
    except ClientError as error:
        if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
    notify(peer)
    grant = grant_of(peer, user)
    return reply(200, public_grant(grant, grant_status(grant, identity_of(user), current)))


def cancel_request(user, _event):
    peer = connected_peer(user)
    grant = grant_of(peer, user) if peer else None
    if grant and grant.get("releaseAt"):
        table.update_item(Key={"userId": peer, "recordId": GRANT_PREFIX + user},
                          UpdateExpression="REMOVE requestedAt, releaseAt")
    return reply(200, {"cancelled": True})


def released_owner(user):
    """The owner whose vault this contact may read now, or None."""
    peer = connected_peer(user)
    grant = grant_of(peer, user) if peer else None
    if grant and grant_status(grant, identity_of(user), datetime.now(timezone.utc)) == "released":
        return peer, grant
    return None, None


def emergency_access(user, _event):
    owner, grant = released_owner(user)
    if not owner:
        return reply(403, {"message": "Emergency access is not open yet."})
    return reply(200, {"envelope": grant["envelope"], "contactFingerprint": grant["contactFingerprint"],
                       "items": [public_item(item) for item in list_items(owner)]})


def emergency_blob(user, event):
    owner, _grant = released_owner(user)
    if not owner:
        return reply(403, {"message": "Emergency access is not open yet."})
    return download_url(owner, event)


ROUTES = {
    "GET /vault": get_vault,
    "PUT /vault": put_vault,
    "DELETE /vault": delete_vault,
    "GET /vault/items": get_items,
    "PUT /vault/items/{itemId}": put_item,
    "DELETE /vault/items/{itemId}": delete_item,
    "POST /vault/items/{itemId}/blobs": upload_url,
    "GET /vault/items/{itemId}/blobs/{side}": download_url,
    "GET /vault/emergency": get_emergency,
    "PUT /vault/emergency/identity": put_identity,
    "PUT /vault/emergency/grant": put_grant,
    "DELETE /vault/emergency/grant": delete_grant,
    "POST /vault/emergency/decline": decline_request,
    "POST /vault/emergency/request": request_access,
    "POST /vault/emergency/cancel": cancel_request,
    "GET /vault/emergency/access": emergency_access,
    "GET /vault/emergency/items/{itemId}/blobs/{side}": emergency_blob,
}


def lambda_handler(event, _context):
    user = user_of(event)
    if not user:
        return reply(401, {"message": "Sign in to open your vault."})
    handler = ROUTES.get(event.get("routeKey", ""))
    if not handler:
        return reply(404, {"message": "Not found."})
    try:
        return handler(user, event)
    except BadRequest as error:
        return reply(400, {"message": str(error)})
    except LookupError as error:
        return reply(404, {"message": str(error)})
    except Exception as error:  # never log request content
        print("Vault error:", type(error).__name__)
        return reply(500, {"message": "Something went wrong. Please try again."})
