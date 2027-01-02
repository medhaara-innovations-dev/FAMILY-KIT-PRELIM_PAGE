"""FamilyKit Budget: individual and family expenses, the monthly budget, and who may see them.

Every record belongs to the signed-in user who entered it. Another person's record is returned only when
visible_to() allows it, so private expenses never reach another browser, not even inside a total.
Amounts are whole paise. Titles, notes and amounts are never logged.
"""
import json
import logging
import os
import re
from datetime import date, datetime, timedelta, timezone
from uuid import UUID, uuid4

import boto3
from boto3.dynamodb.conditions import Key
from botocore.config import Config
from botocore.exceptions import ClientError

REGION = os.environ.get("AWS_REGION", "ap-south-1")
BUCKET = os.environ["BUDGET_BUCKET"]
db = boto3.resource("dynamodb", region_name=REGION)
table = db.Table(os.environ["BUDGET_TABLE_NAME"])
connections = db.Table(os.environ["CONNECTIONS_TABLE"])
members = db.Table(os.environ["MEMBERS_TABLE"])
profiles = db.Table(os.environ["PROFILES_TABLE"])
s3 = boto3.client("s3", region_name=REGION, endpoint_url=f"https://s3.{REGION}.amazonaws.com",
                  config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}))
logger = logging.getLogger(__name__)

SELF = "PROFILE#SELF"
CONNECTED = "connected"  # A connected account without a family profile yet, as in the app.
EXPENSE, BUDGET, ACCESS = "EXPENSE#", "BUDGET#", "ACCESS#"
DEFAULT_ACCESS = {"individual": False, "family": True}
MAX_PAISE = 100_000_000 * 100
MAX_MONTHS = 12
FILE_TYPES = {"image/jpeg", "image/png", "image/webp", "application/pdf"}
MAX_FILE_BYTES = 10 * 1024 * 1024
IST = timezone(timedelta(hours=5, minutes=30))
EXPENSE_ID = re.compile(r"(\d{4}-\d{2}-\d{2})_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})")


class NotFound(Exception):
    pass


def reply(status, body):
    return {"statusCode": status, "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"},
            "body": json.dumps(body)}


def stamp():
    return datetime.now(timezone.utc).isoformat()


def text(body, field, limit, required=False):
    value = body.get(field) or ""
    if not isinstance(value, str) or len(value.strip()) > limit or required and not value.strip():
        raise ValueError(f"Check the {field} and try again.")
    return value.strip()


def uuid_of(value):
    parsed = str(UUID(value)) if isinstance(value, str) else None
    if parsed is None or parsed != value:
        raise ValueError("Invalid request.")
    return parsed


def month_of(value):
    if not isinstance(value, str) or not re.fullmatch(r"20\d{2}-(0[1-9]|1[0-2])", value):
        raise ValueError("Choose a valid month.")
    return value


def months_before(month, count):
    index = int(month[:4]) * 12 + int(month[5:]) - 1 - count
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def paise(value, allow_zero=False):
    if type(value) is not int or not (0 if allow_zero else 1) <= value <= MAX_PAISE:
        raise ValueError("Enter a valid amount.")
    return value


def record_key(user, expense_id):
    match = EXPENSE_ID.fullmatch(expense_id or "")
    if not match:
        raise NotFound
    return {"userId": user, "recordId": f"{EXPENSE}{match[1]}#{match[2]}"}


def query(user, condition):
    request = {"KeyConditionExpression": Key("userId").eq(user) & condition, "ConsistentRead": True}
    items = []
    while True:
        page = table.query(**request)
        items.extend(page.get("Items", []))
        if not page.get("LastEvaluatedKey"):
            return items
        request["ExclusiveStartKey"] = page["LastEvaluatedKey"]


# ---------------------------------------------------------------- who may see what

def connected_peer(user):
    """The one account this user is connected with, or None (same rules as the connections service)."""
    get = lambda pk: connections.get_item(Key={"pk": pk}, ConsistentRead=True).get("Item")
    membership = get("USER#" + user) or {}
    for family_id in filter(None, [membership.get("familyId"), *membership.get("connectionFamilyIds", [])]):
        family = get("FAMILY#" + str(family_id))
        if (family and not family.get("supersededBy") and family.get("secondUser")
                and user in (family.get("firstUser"), family["secondUser"])):
            first = family["firstUser"] == user
            return {"userId": family["secondUser"] if first else family["firstUser"], "connectionId": str(family_id),
                    # The profile each side keeps for the other.
                    "myProfile": family.get("linkedMemberId" if first else "secondLinkedMemberId"),
                    "theirProfile": family.get("secondLinkedMemberId" if first else "linkedMemberId")}
    return None


def access_of(owner, connection_id):
    """What owner lets this connection see. It belongs to one connection: a new one starts from the defaults."""
    saved = table.get_item(Key={"userId": owner, "recordId": ACCESS + connection_id}, ConsistentRead=True).get("Item") or {}
    return {name: saved[name] if type(saved.get(name)) is bool else default for name, default in DEFAULT_ACCESS.items()}


def is_about(item, peer, viewer):
    """An individual expense that peer entered for the viewer."""
    member = item.get("expenseMember") or {}
    return member.get("userId") == viewer or bool(
        not member.get("userId") and peer["theirProfile"] and member.get("memberId") == peer["theirProfile"])


def visible_to(item, peer, access, viewer):
    """Whether the viewer may see a record entered by peer. Anything unexpected stays hidden."""
    if item.get("expenseType") == "family":
        return access["family"]
    if item.get("expenseType") != "individual":
        return False
    if is_about(item, peer, viewer):
        return True
    about_someone_else = (item.get("expenseMember") or {}).get("userId") not in (None, peer["userId"])
    return access["individual"] and not about_someone_else


def public(item, *, peer=None, viewer=None):
    """The record as the app shows it. Account ids, enteredBy and paidBy stay in the service."""
    day, unique = item["recordId"].removeprefix(EXPENSE).split("#")
    member = item.get("expenseMember")
    if member:
        member = {"id": member["memberId"], "name": member.get("name", "")}
        if peer:
            if is_about(item, peer, viewer):
                member = {"id": SELF, "name": ""}
            elif member["id"] == SELF:
                member = {"id": peer["myProfile"] or CONNECTED, "name": ""}
            else:
                member["id"] = "shared:" + member["id"]
    attachment = item.get("attachment")
    return {"expenseId": f"{day}_{unique}", "date": day, "expenseType": item["expenseType"], "member": member,
            "category": item["category"], "title": item["title"], "amountPaise": int(item["amountPaise"]),
            "notes": item.get("notes", ""), "visibility": item["visibility"], "mine": peer is None,
            "attachment": attachment and {"id": attachment["id"], "name": attachment["name"], "type": attachment["type"]},
            "createdAt": item.get("createdAt", "")}


# ---------------------------------------------------------------- reading

def overview(user, params):
    last = month_of(params.get("month"))
    count = params.get("months", "1")
    if not re.fullmatch(r"[1-9]\d?", count) or int(count) > MAX_MONTHS:
        raise ValueError("Choose up to 12 months.")
    span = Key("recordId").between(f"{EXPENSE}{months_before(last, int(count) - 1)}-01", f"{EXPENSE}{last}-32")
    until = Key("recordId").between(BUDGET, BUDGET + last)
    expenses = [public(item) for item in query(user, span)]
    budgets = query(user, until)
    peer = connected_peer(user)
    if peer:
        access = access_of(peer["userId"], peer["connectionId"])
        expenses += [public(item, peer=peer, viewer=user) for item in query(peer["userId"], span)
                     if visible_to(item, peer, access, user)]
        if access["family"]:
            budgets += query(peer["userId"], until)
    # A budget stays until it is changed: the latest month wins, then the latest change.
    budget = max(budgets, key=lambda item: (item["recordId"], item["updatedAt"]), default=None)
    expenses.sort(key=lambda item: (item["date"], item["createdAt"]), reverse=True)
    return reply(200, {"month": last, "expenses": expenses,
                       "budget": {"amountPaise": int(budget["amountPaise"]), "since": budget["recordId"].removeprefix(BUDGET)}
                       if budget and budget["amountPaise"] else None})


# ---------------------------------------------------------------- writing

def expense_member(user, member_id, current):
    """The person an individual expense belongs to, checked against the user's own family."""
    if member_id == SELF:
        return {"memberId": SELF, "userId": user, "name": ""}
    if not isinstance(member_id, str) or not member_id or len(member_id) > 100:
        raise ValueError("Select a family member.")
    peer = connected_peer(user)
    if member_id == CONNECTED:
        if peer:
            account = profiles.get_item(Key={"userId": peer["userId"]}, ProjectionExpression="yourName",
                                        ConsistentRead=True).get("Item") or {}
            return {"memberId": peer["myProfile"] or CONNECTED, "userId": peer["userId"],
                    "name": str(account.get("yourName") or "Family member")[:120]}
    else:
        profile = members.get_item(Key={"userId": user, "memberId": member_id}, ProjectionExpression="memberId, #name",
                                   ExpressionAttributeNames={"#name": "name"}, ConsistentRead=True).get("Item")
        if profile:
            linked = bool(peer and peer["myProfile"] == member_id)
            return {"memberId": member_id, "name": str(profile.get("name") or "Family member")[:120],
                    **({"userId": peer["userId"]} if linked else {})}
    # An older expense can be corrected after its member's profile or connection is gone.
    if current and current["memberId"] == member_id:
        return current
    raise ValueError("Select a family member.")


def file_key(folder, user, file_id):
    return f"{folder}/{user}/{file_id}"


def store_attachment(user, value):
    """Keep an uploaded file. Uploads start in pending/, which the bucket empties after a day."""
    if not isinstance(value, dict):
        raise ValueError("Attach the file again.")
    file_id = uuid_of(value.get("id"))
    source = file_key("pending", user, file_id)
    try:
        head = s3.head_object(Bucket=BUCKET, Key=source)
    except ClientError as error:
        if error.response["Error"]["Code"] in {"404", "403", "NoSuchKey", "NotFound"}:
            raise ValueError("Attach the file again.") from None
        raise
    if head["ContentType"] not in FILE_TYPES or not 0 < head["ContentLength"] <= MAX_FILE_BYTES:
        raise ValueError("Attach a photo or PDF of up to 10 MB.")
    s3.copy_object(Bucket=BUCKET, Key=file_key("files", user, file_id), CopySource={"Bucket": BUCKET, "Key": source},
                   MetadataDirective="REPLACE", ContentType=head["ContentType"])
    return {"id": file_id, "name": text(value, "name", 150) or "Attachment", "type": head["ContentType"]}


def drop_attachment(user, attachment):
    if not attachment:
        return
    try:
        s3.delete_object(Bucket=BUCKET, Key=file_key("files", user, attachment["id"]))
    except ClientError as error:
        logger.error("Budget attachment not removed: %s", error.response["Error"]["Code"])


def save_expense(user, body, expense_id=None):
    current = None
    if expense_id:
        old_key = record_key(user, expense_id)
        current = table.get_item(Key=old_key, ConsistentRead=True).get("Item")
        if not current:
            raise NotFound
    day = text(body, "date", 10, required=True)
    # Phones just ahead of India's date are accepted; planned spending is not an expense yet.
    if date.fromisoformat(day).isoformat() != day or not "2000-01-01" <= day <= (datetime.now(IST) + timedelta(days=1)).date().isoformat():
        raise ValueError("Choose a date up to today.")
    kind = body.get("expenseType")
    if kind not in {"individual", "family"}:
        raise ValueError("Choose Individual or Family.")
    member = expense_member(user, body.get("memberId"), (current or {}).get("expenseMember")) if kind == "individual" else None
    unique = current["recordId"].rsplit("#", 1)[1] if current else uuid_of(body["id"]) if body.get("id") else str(uuid4())
    now = stamp()
    item = {"userId": user, "recordId": f"{EXPENSE}{day}#{unique}", "expenseType": kind,
            "category": text(body, "category", 40, required=True), "title": text(body, "title", 120, required=True),
            "amountPaise": paise(body.get("amountPaise")), "notes": text(body, "notes", 1000),
            "enteredBy": current["enteredBy"] if current else user, "paidBy": current["paidBy"] if current else user,
            "visibility": "family" if kind == "family" else "private" if member["memberId"] == SELF else "member",
            "createdAt": current["createdAt"] if current else now, "updatedAt": now}
    if member:
        item["expenseMember"] = member
    old_file = (current or {}).get("attachment")
    new_file = body.get("attachment", old_file)
    if new_file and not (old_file and isinstance(new_file, dict) and new_file.get("id") == old_file["id"]):
        new_file = store_attachment(user, new_file)
    else:
        new_file = old_file if new_file else None
    if new_file:
        item["attachment"] = new_file
    added = new_file if new_file and new_file != old_file else None
    try:
        if not current:
            table.put_item(Item=item, ConditionExpression="attribute_not_exists(recordId)")
        elif item["recordId"] == current["recordId"]:
            table.put_item(Item=item, ConditionExpression="attribute_exists(recordId)")
        else:
            # The date is part of the key, so a new date moves the record in one step.
            db.meta.client.transact_write_items(TransactItems=[
                {"Delete": {"TableName": table.name, "Key": old_key, "ConditionExpression": "attribute_exists(recordId)"}},
                {"Put": {"TableName": table.name, "Item": item, "ConditionExpression": "attribute_not_exists(recordId)"}}])
    except ClientError as error:
        if error.response["Error"]["Code"] not in {"ConditionalCheckFailedException", "TransactionCanceledException"}:
            raise
        if not current:
            # The same save sent twice after a lost answer.
            saved = table.get_item(Key={"userId": user, "recordId": item["recordId"]}, ConsistentRead=True).get("Item")
            return reply(200, {"expense": public(saved)})
        drop_attachment(user, added)
        raise NotFound from None
    if old_file and old_file != new_file:
        drop_attachment(user, old_file)
    return reply(200 if current else 201, {"expense": public(item)})


def delete_expense(user, expense_id):
    removed = table.delete_item(Key=record_key(user, expense_id), ReturnValues="ALL_OLD").get("Attributes")
    if not removed:
        raise NotFound
    drop_attachment(user, removed.get("attachment"))
    return reply(200, {"deleted": True})


def start_upload(user, body):
    if body.get("type") not in FILE_TYPES:
        raise ValueError("Attach a photo or PDF of up to 10 MB.")
    file_id = str(uuid4())
    post = s3.generate_presigned_post(
        Bucket=BUCKET, Key=file_key("pending", user, file_id), Fields={"Content-Type": body["type"]},
        Conditions=[{"Content-Type": body["type"]}, ["content-length-range", 1, MAX_FILE_BYTES]], ExpiresIn=300)
    return reply(200, {"id": file_id, "url": post["url"], "fields": post["fields"]})


def open_attachment(user, expense_id, shared):
    owner, peer = user, None
    if shared:
        peer = connected_peer(user)
        if not peer:
            raise NotFound
        owner = peer["userId"]
    item = table.get_item(Key=record_key(owner, expense_id), ConsistentRead=True).get("Item")
    if (not item or not item.get("attachment")
            or peer and not visible_to(item, peer, access_of(owner, peer["connectionId"]), user)):
        raise NotFound
    attachment = item["attachment"]
    url = s3.generate_presigned_url("get_object", ExpiresIn=60, Params={
        "Bucket": BUCKET, "Key": file_key("files", owner, attachment["id"]), "ResponseContentType": attachment["type"],
        "ResponseContentDisposition": "inline", "ResponseCacheControl": "private, no-store"})
    return reply(200, {"url": url, "type": attachment["type"]})


def save_budget(user, body):
    month, amount = month_of(body.get("month")), paise(body.get("amountPaise"), allow_zero=True)
    table.put_item(Item={"userId": user, "recordId": BUDGET + month, "amountPaise": amount, "updatedAt": stamp()})
    return reply(200, {"budget": {"amountPaise": amount, "since": month} if amount else None})


def budget_access(user, body):
    peer = connected_peer(user)
    if body is None:
        return reply(200, {"connected": bool(peer), "access": access_of(user, peer["connectionId"]) if peer else DEFAULT_ACCESS})
    if not peer:
        return reply(409, {"message": "Connect a family member before sharing your budget."})
    if set(body) != set(DEFAULT_ACCESS) or any(type(value) is not bool for value in body.values()):
        raise ValueError("Invalid access settings.")
    table.put_item(Item={"userId": user, "recordId": ACCESS + peer["connectionId"], **body, "updatedAt": stamp()})
    return reply(200, {"connected": True, "access": body})


def lambda_handler(event, _context):
    claims = ((event.get("requestContext") or {}).get("authorizer") or {}).get("jwt", {}).get("claims", {})
    user = claims.get("sub")
    if not user or claims.get("token_use") != "access":
        return reply(401, {"message": "Sign in to open your budget."})
    route = event.get("routeKey")
    params = event.get("queryStringParameters") or {}
    expense_id = (event.get("pathParameters") or {}).get("expenseId")
    try:
        body = json.loads(event.get("body") or "{}")
        if not isinstance(body, dict):
            raise ValueError("Invalid request.")
        if route == "GET /budget":
            return overview(user, params)
        if route == "POST /budget/expenses":
            return save_expense(user, body)
        if route == "PUT /budget/expenses/{expenseId}":
            return save_expense(user, body, expense_id)
        if route == "DELETE /budget/expenses/{expenseId}":
            return delete_expense(user, expense_id)
        if route == "GET /budget/expenses/{expenseId}/attachment":
            return open_attachment(user, expense_id, params.get("shared") == "1")
        if route == "POST /budget/attachments":
            return start_upload(user, body)
        if route == "PUT /budget/limit":
            return save_budget(user, body)
        if route == "GET /budget/access":
            return budget_access(user, None)
        if route == "PUT /budget/access":
            return budget_access(user, body)
        return reply(404, {"message": "Route not found."})
    except NotFound:
        return reply(404, {"message": "This expense is no longer available."})
    except (ValueError, TypeError) as error:
        plain = type(error) is ValueError and str(error).endswith(".") and "isoformat" not in str(error)
        return reply(400, {"message": str(error) if plain else "Check the details and try again."})
    except ClientError as error:
        logger.error("Budget request failed: %s %s", error.operation_name, error.response["Error"]["Code"])
        return reply(503, {"message": "Your budget is temporarily unavailable. Please try again."})
