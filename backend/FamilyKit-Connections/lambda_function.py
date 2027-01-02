"""Dedicated founding-family enrollment and single-use invitations."""
import base64
import hashlib
import json
import os
import re
import secrets
import time
from datetime import date, datetime, timezone
from email.message import EmailMessage
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from uuid import UUID, uuid4

import boto3
from boto3.dynamodb.conditions import Attr, Key
from dependent_sharing import route_request as dependent_sharing
import protected_access
import contact_messages
from invitation_card import render_invitation_card
from referral_card import render_referral_card
from botocore.exceptions import ClientError
from botocore.config import Config

db = boto3.resource("dynamodb")
cognito = boto3.client("cognito-idp")
s3 = boto3.client("s3", config=Config(signature_version="s3v4", s3={"us_east_1_regional_endpoint": "regional"}), endpoint_url=f'https://s3.{os.environ["AWS_REGION"]}.amazonaws.com' if os.environ.get("AWS_REGION") else None)
photo_bucket = os.environ.get("PROFILE_PICTURES_BUCKET", "family-kit-profile-pictures")
table = db.Table(os.environ["TABLE_NAME"])
profiles = db.Table(os.environ["ACTIVATION_TABLE"])
members = db.Table(os.environ.get("MEMBERS_TABLE", "FamilyKitFamilyMembers"))
REVIEW_FIELDS = {"yourName": 100, "dateOfBirth": 10, "height": 16, "weight": 16, "bloodGroup": 16, "address": 1000}
SHARE_FIELDS = set(REVIEW_FIELDS) - {"yourName"} | {"mobile", "instagramUrl", "facebookUrl", "linkedinUrl"}
CAP = 100
MEMBERS_PER_FAMILY = 2
family_count_cache = (0, None)
CONTROL = "CONTROL"
RELATIONS = {"Father", "Mother", "Parent", "Spouse", "Son", "Daughter", "Child",
             "Brother", "Sister", "Sibling", "Grandfather", "Grandmother", "Grandchild", "Other"}


def reply(status, body):
    return {"statusCode": status, "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"},
            "body": json.dumps(body)}


def get(key):
    return table.get_item(Key={"pk": key}, ConsistentRead=True).get("Item")


def put(item):
    return {"Put": {"TableName": table.name, "Item": item, "ConditionExpression": "attribute_not_exists(pk)"}}


def update(key, expression, condition, values):
    item = {"TableName": table.name, "Key": {"pk": key}, "UpdateExpression": expression,
            "ConditionExpression": condition, "ExpressionAttributeValues": values}
    if key == CONTROL:
        item["ExpressionAttributeNames"] = {"#mode": "mode"}
    return {"Update": item}


def transact(*items):
    db.meta.client.transact_write_items(TransactItems=list(items))


def profile(user):
    return profiles.get_item(Key={"userId": user}, ProjectionExpression="yourName, familyName",
                             ConsistentRead=True).get("Item")


def managed_profile(owner, member_id):
    if not isinstance(member_id, str) or not member_id:
        raise ValueError("Choose a valid family profile.")
    member_id = str(UUID(member_id))
    fields = "memberId, #name, dateOfBirth, height, weight, bloodGroup, address"
    item = members.get_item(Key={"userId": owner, "memberId": member_id},
                            ProjectionExpression=fields, ExpressionAttributeNames={"#name": "name"},
                            ConsistentRead=True).get("Item")
    if not item:
        raise ValueError("That family profile is unavailable.")
    return item


def review_values(body):
    values = body.get("profile", {})
    if not isinstance(values, dict) or values.keys() - REVIEW_FIELDS.keys():
        raise ValueError("Invalid profile details.")
    result = {}
    for field, value in values.items():
        if not isinstance(value, str) or len(value.strip()) > REVIEW_FIELDS[field]:
            raise ValueError("Check the profile details and try again.")
        value = value.strip()
        if field == "yourName" and not value:
            raise ValueError("Enter your full name or skip that field.")
        if field == "dateOfBirth" and value:
            if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value) or date.fromisoformat(value) > date.today():
                raise ValueError("Enter a valid date of birth.")
        if field in {"height", "weight"} and value and not re.fullmatch(r"[0-9]{1,3}(?:[.][0-9]{1,2})?", value):
            raise ValueError("Enter height and weight as numbers.")
        result[field] = value
    return result


def profile_update(user, values):
    names = {f"#field{i}": field for i, field in enumerate(values)}
    params = {f":value{i}": value for i, value in enumerate(values.values())}
    return {"Update": {"TableName": profiles.name, "Key": {"userId": user},
                       "UpdateExpression": "SET " + ", ".join(f"#field{i} = :value{i}" for i in range(len(values))),
                       "ConditionExpression": "attribute_exists(userId)",
                       "ExpressionAttributeNames": names, "ExpressionAttributeValues": params}}


def connected_photo(user):
    member_id = "PROFILE#SELF"
    item = members.get_item(Key={"userId": user, "memberId": member_id},
                            ProjectionExpression="profilePictureKey", ConsistentRead=True).get("Item") or {}
    key = item.get("profilePictureKey")
    prefix = f"profile-pictures/{user}/{member_id}/"
    if not isinstance(key, str) or not key.startswith(prefix):
        return None
    return s3.generate_presigned_url("get_object", Params={"Bucket": photo_bucket, "Key": key}, ExpiresIn=300)


def auto_link_profile(user, other, family, relationship, is_inviter):
    field = "linkedMemberId" if is_inviter else "secondLinkedMemberId"
    if family.get(field):
        return family[field]
    pool = os.environ.get("USER_POOL_ID")
    if not pool:
        return None
    subject = str(UUID(other))
    accounts = cognito.list_users(UserPoolId=pool, Filter=f'sub = "{subject}"').get("Users", [])
    if len(accounts) != 1 or not accounts[0].get("Enabled"):
        return None
    attributes = {item["Name"]: item["Value"] for item in accounts[0].get("Attributes", [])}
    email = attributes.get("email", "").strip().casefold()
    if not email or attributes.get("email_verified") != "true":
        return None
    request = {
        "KeyConditionExpression": Key("userId").eq(user),
        "ProjectionExpression": "memberId, email, relationship",
        "ConsistentRead": True,
    }
    matches = []
    while True:
        page = members.query(**request)
        matches.extend(item["memberId"] for item in page["Items"]
                       if item["memberId"] != "PROFILE#SELF"
                       and str(item.get("email", "")).strip().casefold() == email
                       and item.get("relationship") == relationship)
        if len(matches) > 1:
            return None
        if "LastEvaluatedKey" not in page:
            break
        request["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    if len(matches) != 1:
        return None
    try:
        transact(update(family["pk"], f"SET {field} = :member",
                        f"attribute_not_exists({field}) AND firstUser = :first AND secondUser = :second AND attribute_not_exists(supersededBy)",
                        {":member": matches[0], ":first": family["firstUser"], ":second": family["secondUser"]}))
    except ClientError as error:
        if error.response["Error"]["Code"] != "TransactionCanceledException":
            raise
        return (get(family["pk"]) or {}).get(field)
    return matches[0]


def connection_share_fields(family, is_inviter):
    if is_inviter:
        return family.get("firstSharedProfileFields", sorted(SHARE_FIELDS))
    if family.get("recipientSharingCustomized"):
        return family.get("sharedProfileFields", [])
    return sorted(SHARE_FIELDS)


def shared_details(user, fields):
    allowed = sorted(SHARE_FIELDS.intersection(fields))
    if not allowed:
        return {}
    item = profiles.get_item(Key={"userId": user}, ProjectionExpression=", ".join(allowed),
                             ConsistentRead=True).get("Item") or {}
    return {field: item[field] for field in allowed if isinstance(item.get(field), str)}


def invite_key(token):
    if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        raise ValueError("Invalid invitation link.")
    return "INVITE#" + hashlib.sha256(token.encode()).hexdigest()


def active_invite(invite, now):
    return invite and invite["state"] == "PENDING" and invite["expiresAt"] > now


def disconnect(user, connection_id):
    key = "FAMILY#" + str(UUID(connection_id))
    family = get(key) or {}
    first, second = family.get("firstUser"), family.get("secondUser")
    if not second or user not in (first, second) or family.get("supersededBy"):
        return reply(409, {"message": "This connection is no longer available. Refresh My Family."})
    changes = [update(key, "SET supersededBy = :closed REMOVE secondUser, inviteKey",
                      "firstUser = :first AND secondUser = :second AND attribute_not_exists(supersededBy)",
                      {":first": first, ":second": second, ":closed": "DISCONNECTED"})]
    for participant in (first, second):
        member_key = "USER#" + participant
        membership = get(member_key) or {}
        home = membership.get("familyId")
        if not home:
            return reply(409, {"message": "The family membership could not be verified."})
        ids = membership.get("connectionFamilyIds", [])
        new_home = home
        if home == connection_id:
            new_home = str(uuid4())
            changes.append(put({"pk": "FAMILY#" + new_home, "firstUser": participant}))
        values = {":home": home, ":newHome": new_home, ":remaining": [item for item in ids if item != connection_id]}
        condition = "familyId = :home AND "
        if "connectionFamilyIds" in membership:
            condition += "connectionFamilyIds = :before"
            values[":before"] = ids
        else:
            condition += "attribute_not_exists(connectionFamilyIds)"
        changes.append(update(member_key, "SET familyId = :newHome, connectionFamilyIds = :remaining", condition, values))
    transact(*changes)
    return reply(200, {"disconnected": True})


def family_record(user):
    membership = get("USER#" + user)
    if not membership:
        return None
    own = get("FAMILY#" + membership["familyId"])
    if own and own.get("firstUser") == user and own.get("secondUser"):
        return own
    for family_id in membership.get("connectionFamilyIds", []):
        connected = get("FAMILY#" + str(family_id))
        if connected and user in (connected.get("firstUser"), connected.get("secondUser")) \
                and not connected.get("supersededBy"):
            return connected
    return own


def ensure_family(user):
    family = family_record(user)
    if family or not os.environ.get("PUBLIC_LAZY_ENROLLMENT") or not profile(user):
        return family
    family_id = str(uuid4())
    try:
        transact(put({"pk": "FAMILY#" + family_id, "firstUser": user}),
                 put({"pk": "USER#" + user, "familyId": family_id}))
    except ClientError as error:
        if error.response["Error"]["Code"] != "TransactionCanceledException":
            raise
    return family_record(user)


SHARED_EVENT_FIELDS = (
    "eventId", "title", "startDate", "endDate", "startTime", "endTime", "allDay", "recurrence",
    "kind", "category", "familyEvent", "completed", "completedOccurrences", "exceptions",
    "weekdays", "repeatUntil", "memberName",
)
SHARED_CONTACT_FIELDS = ("contactId", "name", "category", "role", "customRole", "relation", "mobileNumber", "email", "photo")


def early_reminder(item, days):
    """The reminder family shares: only one set for days before. A reminder on the day itself stays private."""
    time = item.get("reminderTime")
    return {"reminderDays": days, "reminderTime": time} if days and time else {"reminderDays": ""}


def family_records(route, user):
    family = family_record(user)
    events = route.endswith("/events")
    key = "events" if events else "contacts"
    if not family or family.get("supersededBy") or not family.get("secondUser"):
        return {key: []}
    first, second = family["firstUser"], family["secondUser"]
    if user not in (first, second):
        return {key: []}
    other = second if user == first else first
    fields = SHARED_EVENT_FIELDS + ("reminderDays", "reminderTime") if events else SHARED_CONTACT_FIELDS
    aliases = {f"#field{i}": field for i, field in enumerate(fields)}
    params = {"KeyConditionExpression": Key("userId").eq(other),
              "ProjectionExpression": ", ".join(aliases), "ExpressionAttributeNames": aliases,
              "ConsistentRead": True}
    if events:
        params["FilterExpression"] = Attr("familyEvent").eq(True)
    name = os.environ.get("EVENTS_TABLE" if events else "CONTACTS_TABLE")
    if os.environ.get("PUBLIC_LAZY_ENROLLMENT") and not name:
        return {key: []}
    source = db.Table(name or ("FamilyKit-Events" if events else "FamilyKit-ImportantContacts"))
    records = []
    while True:
        page = source.query(**params)
        for item in page["Items"]:
            if events and item.get("familyEvent") is not True or not events and not item.get("name"):
                continue
            result = {field: item[field] for field in fields if field in item}
            if events:
                # Only the creator is reminded about a shared schedule.
                private = item.get("kind") == "schedule"
                days = "" if private else item.get("reminderDays", "")
                result.pop("reminderTime", None)
                result.update(early_reminder(item, days))
            if events and isinstance(result.get("exceptions"), dict):
                occurrence_fields = {"title", "startDate", "endDate", "startTime", "endTime", "allDay",
                                     "kind", "category", "cancelled"}
                result["exceptions"] = {
                    date: {**{field: value for field, value in occurrence.items() if field in occurrence_fields},
                           **early_reminder(occurrence, "" if private else occurrence.get("reminderDays", days))}
                    for date, occurrence in result["exceptions"].items() if isinstance(occurrence, dict)
                }
            result["shared"] = True
            records.append(result)
        if not page.get("LastEvaluatedKey"):
            return {key: records}
        params["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def verified_recipient(claims):
    username = claims.get("username") or claims.get("cognito:username")
    pool = os.environ.get("USER_POOL_ID")
    if not username or not pool:
        return None
    identity = cognito.admin_get_user(UserPoolId=pool, Username=username)
    attrs = {item["Name"]: item["Value"] for item in identity["UserAttributes"]}
    if (identity.get("Enabled") and attrs.get("sub") == claims["sub"]
            and attrs.get("email_verified") == "true"):
        return attrs.get("email", "").strip().lower()
    return None


def report_account(user, claims):
    """Name and verified email of the signed-in account, for the support team's reply."""
    details = {}
    try:
        details["name"] = ((profile(user) or {}).get("yourName") or "").strip()
        details["email"] = verified_recipient(claims)
    except ClientError as error:
        print("Report account lookup unavailable:", error.response["Error"]["Code"])
    return details


def email_digest(address):
    return hashlib.sha256(address.encode()).hexdigest()


def gmail_request(request, step):
    try:
        with urlopen(request, timeout=8) as response:
            return json.load(response)
    except HTTPError as error:
        with error:
            try:
                details = json.loads(error.read(4096)).get("error")
            except (ValueError, OSError):
                details = None
        if isinstance(details, dict):
            details = details.get("status")
        codes = {"invalid_grant", "invalid_client", "unauthorized_client", "PERMISSION_DENIED",
                 "UNAUTHENTICATED", "RESOURCE_EXHAUSTED", "FAILED_PRECONDITION", "INVALID_ARGUMENT"}
        print("Invitation Gmail failure:", step, error.code,
              details if isinstance(details, str) and details in codes else "unclassified")
        raise


def send_invitation_email(sender, address, content):
    secret = boto3.client("secretsmanager").get_secret_value(SecretId=os.environ["GMAIL_SECRET_NAME"])
    credentials = json.loads(secret["SecretString"])
    token_request = Request("https://oauth2.googleapis.com/token", data=urlencode({
        "client_id": credentials["GOOGLE_CLIENT_ID"],
        "client_secret": credentials["GOOGLE_CLIENT_SECRET"],
        "refresh_token": credentials["GOOGLE_REFRESH_TOKEN"],
        "grant_type": "refresh_token",
    }).encode(), method="POST")
    access_token = gmail_request(token_request, "token refresh")["access_token"]

    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = sender, address, "Your FamilyKit invitation"
    message.set_content(content)
    raw = base64.urlsafe_b64encode(message.as_bytes()).decode("ascii")
    send = Request("https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
                   data=json.dumps({"raw": raw}).encode(), method="POST",
                   headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"})
    if not gmail_request(send, "send").get("id"):
        raise ValueError("Mail provider did not accept the invitation.")


def invitation_email_enabled():
    return bool(os.environ.get("INVITATION_FROM_EMAIL") and os.environ.get("INVITATION_WEB_ORIGIN")
                and os.environ.get("GMAIL_SECRET_NAME") and os.environ.get("USER_POOL_ID"))


def founding_display_counts():
    global family_count_cache
    pool = os.environ.get("USER_POOL_ID")
    if not pool:
        return None, None
    now = time.monotonic()
    if now < family_count_cache[0]:
        return family_count_cache[1]

    current_accounts = set()
    verified_accounts = set()
    for page in cognito.get_paginator("list_users").paginate(UserPoolId=pool):
        for user in page.get("Users", []):
            attrs = {attribute["Name"]: attribute["Value"] for attribute in user.get("Attributes", [])}
            subject = attrs.get("sub")
            if not subject or not user.get("Enabled"):
                continue
            current_accounts.add(subject)
            if user.get("UserStatus") in {"CONFIRMED", "EXTERNAL_PROVIDER"} and attrs.get("email_verified") == "true":
                verified_accounts.add(subject)

    connected = 0
    request = {
        "ProjectionExpression": "pk, firstUser, secondUser, supersededBy",
        "FilterExpression": Attr("pk").begins_with("FAMILY#") & Attr("secondUser").exists()
                            & Attr("supersededBy").not_exists(),
        "ConsistentRead": True,
    }
    while True:
        page = table.scan(**request)
        connected += sum(
            item.get("firstUser") in current_accounts
            and item.get("secondUser") in current_accounts
            and item["firstUser"] != item["secondUser"]
            for item in page["Items"]
        )
        if "LastEvaluatedKey" not in page:
            break
        request["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    counts = max(0, CAP - connected), max(0, CAP * MEMBERS_PER_FAMILY - len(verified_accounts))
    family_count_cache = (now + 60, counts)
    return counts


def lambda_handler(event, _context):
    route = event.get("routeKey")
    if route == "GET /founding":
        control = get(CONTROL) or {}
        mode = control.get("mode", "closed")
        remaining = max(0, CAP - int(control.get("families", 0)))
        display_families = member_spots = None
        if mode == "founding":
            try:
                display_families, member_spots = founding_display_counts()
            except ClientError as error:
                print("Founding Cognito count unavailable:", error.response["Error"]["Code"])
        return reply(200, {"mode": mode, "remainingFamilies": remaining, "displayRemainingFamilies": display_families,
                           "remainingMemberSpots": member_spots,
                           "newFamiliesOpen": mode == "public" or (mode == "founding" and remaining > 0)})
    try:
        body = json.loads(event.get("body") or "{}")
        if not isinstance(body, dict):
            raise ValueError("Invalid request.")
        now = int(time.time())
        if route == "POST /contact":
            return contact_messages.submit(event, body, table=table, now=now, reply=reply)
        if route in {"GET /invite-card/{previewId}", "GET /invite-card/{previewId}/image.jpg"}:
            return render_invitation_card(event, get=get, active_invite=active_invite, now=now,
                                          web_origin=os.environ.get("INVITATION_WEB_ORIGIN", ""),
                                          members=members, s3=s3, photo_bucket=photo_bucket)
        if route in {"GET /referral-card/{previewId}", "GET /referral-card/{previewId}/image.jpg"}:
            return render_referral_card(event, get=get, web_origin=os.environ.get("INVITATION_WEB_ORIGIN", ""))
        if route == "POST /invitations/preview":
            invitation = get(invite_key(body.get("token")))
            if not active_invite(invitation, now):
                return reply(404, {"message": "This invitation is unavailable or has expired."})
            return reply(200, {"inviterName": invitation["inviterName"],
                               "relationship": invitation["reverseRelationship"]})

        claims = event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims", {})
        user = claims.get("sub")
        if not user or claims.get("token_use") != "access":
            return reply(401, {"message": "Sign in to continue."})
        user_key = "USER#" + user
        if route == "POST /support/report":
            return contact_messages.submit_report(body, user, table=table, now=now, reply=reply,
                                                  account=lambda: report_account(user, claims))
        if route == "POST /support/feedback":
            return contact_messages.submit_feedback(body, user, table=table, now=now, reply=reply,
                                                    account=lambda: report_account(user, claims))
        if route in {"GET /family-connection/events", "GET /family-connection/contacts"}:
            return reply(200, family_records(route, user))
        if route == "GET /family-connection":
            family = ensure_family(user)
            if not family:
                return reply(200, {"connection": None, "invitation": None, "canInvite": False})
            other = family.get("secondUser") if user == family["firstUser"] else family["firstUser"]
            invitation = get(family["inviteKey"]) if family.get("inviteKey") else None
            other_profile = profile(other) if other else None
            connection = None
            if other_profile:
                is_inviter = user == family["firstUser"]
                connection = {"connectionId": family["pk"].removeprefix("FAMILY#"),
                              "name": other_profile.get("yourName") or "Family member",
                              "relationship": family["relationship"] if is_inviter else family["reverseRelationship"]}
                linked = family.get("linkedMemberId" if is_inviter else "secondLinkedMemberId")
                if not linked:
                    try:
                        linked = auto_link_profile(user, other, family, connection["relationship"], is_inviter)
                    except (ClientError, ValueError):
                        print("Automatic profile link unavailable")
                if linked:
                    connection["linkedMemberId"] = linked
                connection.update(shared_details(other, connection_share_fields(family, not is_inviter)))
                try:
                    connection["photoUrl"] = connected_photo(other)
                except ClientError as error:
                    print("Connected profile photo unavailable:", error.response["Error"]["Code"])
            return reply(200, {
                "connection": connection,
                "mySharedProfileFields": connection_share_fields(family, user == family["firstUser"]),
                "invitation": {"relationship": invitation["relationship"],
                               "shared": bool(invitation.get("sharedAt"))}
                if active_invite(invitation, now) and user == family["firstUser"] else None,
                "canInvite": user == family["firstUser"] and not other,
                "emailEnabled": invitation_email_enabled(),
            })

        if route == "POST /founding/enroll":
            existing = get(user_key)
            if existing:
                return reply(200, {"familyId": existing["familyId"]})
            return reply(409, {"message": "Founding enrollment takes place during registration."})

        account = profile(user)
        if not account:
            return reply(403, {"message": "Complete FamilyKit registration first."})
        if route == "POST /referrals":
            name = " ".join(str(account.get("yourName") or "").split())[:100]
            if not name:
                return reply(409, {"message": "Add your name in Profile Settings first."})
            preview_id = secrets.token_hex(32)
            table.put_item(Item={"pk": "REFERRAL#" + preview_id, "inviterName": name, "createdAt": now},
                           ConditionExpression=Attr("pk").not_exists())
            return reply(201, {"previewId": preview_id, "inviterName": name})
        if route and route.split(" ", 1)[-1].startswith("/dependent-profiles"):
            return dependent_sharing(route, body, user, db=db, table=table, members=members, s3=s3,
                                     photo_bucket=photo_bucket, family_record=family_record, profile=profile,
                                     get=get, transact=transact, reply=reply,
                                     step_up_token=protected_access.request_token(event))
        if route == "POST /family-connection/disconnect":
            return disconnect(user, str(body.get("connectionId", "")))
        if route == "POST /family-connection/profile-sharing":
            family = family_record(user)
            if not family or not family.get("secondUser") or user not in (family["firstUser"], family["secondUser"]):
                return reply(409, {"message": "Connect an account before sharing profile details."})
            fields = body.get("fields")
            if not isinstance(fields, list) or len(fields) > len(SHARE_FIELDS) or any(
                not isinstance(field, str) or field not in SHARE_FIELDS for field in fields
            ):
                raise ValueError("Select valid profile fields.")
            unique_fields = sorted(set(fields))
            field = "firstSharedProfileFields" if user == family["firstUser"] else "sharedProfileFields"
            expression = f"SET {field} = :fields"
            values = {":fields": unique_fields, ":first": family["firstUser"], ":second": family["secondUser"]}
            if user == family["secondUser"]:
                expression += ", recipientSharingCustomized = :customized"
                values[":customized"] = True
            transact(update(family["pk"], expression,
                            "firstUser = :first AND secondUser = :second AND attribute_not_exists(supersededBy)",
                            values))
            return reply(200, {"mySharedProfileFields": unique_fields})
        if route == "POST /family-connection/link-profile":
            family = family_record(user)
            if not family or not family.get("secondUser") or family.get("supersededBy") or user not in (family["firstUser"], family["secondUser"]):
                return reply(409, {"message": "Connect an account before linking a profile."})
            first = family["firstUser"] == user
            field = "linkedMemberId" if first else "secondLinkedMemberId"
            if body.get("createForDocuments") is True:
                if family.get(field):
                    return reply(200, {"linked": True, "memberId": family[field]})
                other = family["secondUser"] if first else family["firstUser"]
                other_profile = profile(other)
                if not other_profile:
                    return reply(409, {"message": "Connected profile is unavailable."})
                relationship = family["relationship"] if first else family["reverseRelationship"]
                linked = auto_link_profile(user, other, family, relationship, first)
                if linked:
                    return reply(200, {"linked": True, "memberId": linked})
                member_id = str(uuid4())
                stamp = datetime.now(timezone.utc).isoformat()
                try:
                    transact(update(family["pk"], f"SET {field} = :member",
                                    f"firstUser = :first AND secondUser = :second AND attribute_not_exists({field}) AND attribute_not_exists(supersededBy)",
                                    {":member": member_id, ":first": family["firstUser"], ":second": family["secondUser"]}),
                             {"Update": {"TableName": members.name, "Key": {"userId": user, "memberId": member_id},
                                         "UpdateExpression": "SET #name = :name, relationship = :relation, createdAt = :stamp, updatedAt = :stamp",
                                         "ConditionExpression": "attribute_not_exists(memberId)",
                                         "ExpressionAttributeNames": {"#name": "name"},
                                         "ExpressionAttributeValues": {":name": other_profile.get("yourName") or "Family member", ":relation": relationship, ":stamp": stamp}}})
                except ClientError as error:
                    if error.response["Error"]["Code"] != "TransactionCanceledException":
                        raise
                    current = get(family["pk"]) or {}
                    if current.get("supersededBy") or user not in (current.get("firstUser"), current.get("secondUser")) or not current.get(field):
                        raise
                    member_id = current[field]
                return reply(200, {"linked": True, "memberId": member_id})
            profile_item = managed_profile(user, body.get("memberId"))
            transact(update(family["pk"], f"SET {field} = :member",
                            "firstUser = :first AND secondUser = :second AND "
                            f"(attribute_not_exists({field}) OR {field} = :member)",
                            {":member": profile_item["memberId"], ":first": family["firstUser"],
                             ":second": family["secondUser"]}))
            return reply(200, {"linked": True})
        if route == "POST /invitations":
            family = ensure_family(user)
            if not family or family["firstUser"] != user or family.get("secondUser"):
                return reply(409, {"message": "Your family does not have an available invitation slot."})
            relationship, reverse = body.get("relationship"), body.get("reverseRelationship")
            if relationship not in RELATIONS or reverse not in RELATIONS:
                raise ValueError("Choose a relationship for both family members.")
            delivery_address = body.get("recipientEmail")
            sender = os.environ.get("INVITATION_FROM_EMAIL")
            origin = os.environ.get("INVITATION_WEB_ORIGIN", "").rstrip("/")
            if delivery_address is not None:
                if not isinstance(delivery_address, str):
                    raise ValueError("Enter a valid recipient email.")
                delivery_address = delivery_address.strip().lower()
                if len(delivery_address) > 254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", delivery_address):
                    raise ValueError("Enter a valid recipient email.")
                target = urlsplit(origin)
                if not invitation_email_enabled() or target.scheme != "https" or not target.hostname or target.path or target.query or target.fragment:
                    return reply(503, {"message": "Email invitations are unavailable. You can still create a link."})
                if delivery_address == verified_recipient(claims):
                    raise ValueError("Enter a family member's email address.")
            linked = {}
            if body.get("memberId"):
                if delivery_address is not None:
                    raise ValueError("Share linked profile invitations manually.")
                managed = managed_profile(user, body["memberId"])
                linked = {"linkedMemberId": managed["memberId"]}
            elif delivery_address:
                linked["recipientDigest"] = email_digest(delivery_address)
            token = secrets.token_urlsafe(32)
            key = invite_key(token)
            previous = get(family["inviteKey"]) if family.get("inviteKey") else None
            guard = "attribute_not_exists(secondUser) AND attribute_not_exists(supersededBy) AND "
            values = {":key": key}
            changes = []
            if family.get("inviteKey"):
                guard += "inviteKey = :previous"
                values[":previous"] = family["inviteKey"]
                if previous and previous["state"] == "PENDING":
                    changes.append(update(previous["pk"], "SET #state = :cancelled",
                                          "#state = :pending", {":cancelled": "CANCELLED", ":pending": "PENDING"}))
                    changes[-1]["Update"]["ExpressionAttributeNames"] = {"#state": "state"}
            else:
                guard += "attribute_not_exists(inviteKey)"
            transact(
                update(family["pk"], "SET inviteKey = :key", guard, values),
                put({"pk": key, "familyKey": family["pk"], "inviter": user,
                     "inviterName": account.get("yourName") or "A family member", "state": "PENDING",
                     "expiresAt": now + 7 * 86400, "relationship": relationship, "reverseRelationship": reverse,
                     "previewPersonalized": body.get("personalizePreview") is True, **linked}),
                *changes,
            )
            if delivery_address:
                try:
                    send_invitation_email(sender, delivery_address, (
                        f"{account.get('yourName') or 'A family member'} invited you to connect on FamilyKit. "
                        f"They will appear as your {reverse}.\n\n"
                        f"{origin}/?invite=1#token={token}\n\n"
                        "Sign in or sign up with this email address, then accept. The link expires in 7 days."
                    ))
                except (ClientError, URLError, TimeoutError, KeyError, ValueError) as error:
                    print("Invitation email failed:", type(error).__name__)
                    return reply(502, {"message": "Email delivery could not start. Please try again."})
                table.update_item(Key={"pk": key}, UpdateExpression="SET sharedAt = :now",
                                  ConditionExpression="attribute_exists(pk)",
                                  ExpressionAttributeValues={":now": int(time.time())})
                return reply(201, {"sent": True})
            return reply(201, {"token": token, "previewId": key.removeprefix("INVITE#")})

        if route in {"POST /invitations/shared", "POST /invitations/cancel", "POST /invitations/decline", "POST /invitations/accept", "POST /invitations/review"}:
            token = body.get("token")
            if route.endswith("/cancel") and not token:
                family = family_record(user)
                key = family.get("inviteKey") if family and family["firstUser"] == user else None
                if not key:
                    return reply(404, {"message": "No pending invitation."})
            else:
                key = invite_key(token)
            invitation = get(key)
            if invitation and invitation.get("acceptedBy") == user and route.endswith("/accept"):
                return reply(200, {"connected": True})
            if not active_invite(invitation, now):
                return reply(404, {"message": "This invitation is unavailable or has expired."})
            owner_action = route.endswith(("/shared", "/cancel"))
            if owner_action != (invitation["inviter"] == user):
                return reply(403, {"message": "This action is unavailable for your account."})
            if not owner_action and invitation.get("recipientDigest"):
                address = verified_recipient(claims)
                if not address or not secrets.compare_digest(email_digest(address), invitation["recipientDigest"]):
                    return reply(403, {"message": "Sign in with the verified email that received this invitation."})
            if not owner_action and invitation.get("reservedFor") not in (None, user):
                return reply(403, {"message": "This invitation is reserved for another account."})
            linked_id = invitation.get("linkedMemberId")
            requires_profile_review = bool(linked_id and invitation.get("recipientDigest"))
            if route.endswith("/review"):
                if not requires_profile_review:
                    return reply(200, {"reviewRequired": False})
                managed = managed_profile(invitation["inviter"], linked_id)
                hints = {}
                current = shared_details(user, REVIEW_FIELDS)
                current["yourName"] = account.get("yourName")
                for field in REVIEW_FIELDS:
                    value = current.get(field) or managed.get("name" if field == "yourName" else field)
                    if value is not None:
                        hints[field] = str(value)
                return reply(200, {"reviewRequired": True, "profile": hints})
            values = {":pending": "PENDING", ":now": now}
            if route.endswith("/shared"):
                expression = "SET sharedAt = :now"
            elif route.endswith("/accept"):
                expression = "SET #state = :accepted, acceptedBy = :user"
                values.update({":accepted": "ACCEPTED", ":user": user})
            else:
                expression = "SET #state = :closed"
                values[":closed"] = "CANCELLED" if owner_action else "REJECTED"
            change = update(key, expression, "#state = :pending AND expiresAt > :now", values)
            change["Update"]["ExpressionAttributeNames"] = {"#state": "state"}
            if not owner_action:
                change["Update"]["ConditionExpression"] += " AND (attribute_not_exists(reservedFor) OR reservedFor = :requester)"
                values[":requester"] = user
            if route.endswith("/accept"):
                family_key = invitation["familyKey"]
                membership = get(user_key)
                if not membership:
                    membership_changes = [put({"pk": user_key, "familyId": family_key.removeprefix("FAMILY#"),
                                               "connectionFamilyIds": [family_key.removeprefix("FAMILY#")]})]
                else:
                    membership_changes = [update(user_key,
                        "SET connectionFamilyIds = list_append(if_not_exists(connectionFamilyIds, :empty), :connection)",
                        "attribute_exists(pk) AND (attribute_not_exists(connectionFamilyIds) OR NOT contains(connectionFamilyIds, :connectionId))",
                        {":empty": [], ":connection": [family_key.removeprefix("FAMILY#")], ":connectionId": family_key.removeprefix("FAMILY#")})]
                family_values = {":user": user, ":relation": invitation["relationship"],
                                 ":reverse": invitation["reverseRelationship"], ":invite": key}
                family_expression = "SET secondUser = :user, relationship = :relation, reverseRelationship = :reverse"
                if linked_id:
                    managed_profile(invitation["inviter"], linked_id)
                    family_values[":member"] = linked_id
                    family_expression += ", linkedMemberId = :member"
                if requires_profile_review:
                    if body.get("reviewed") is not True:
                        raise ValueError("Review the profile details before accepting.")
                    reviewed = review_values(body)
                    family_values[":fields"] = [field for field, value in reviewed.items() if value]
                    family_expression += ", sharedProfileFields = :fields"
                    if reviewed:
                        membership_changes.append(profile_update(user, reviewed))
                transact(
                    change,
                    update(family_key, family_expression,
                           "inviteKey = :invite AND attribute_not_exists(secondUser) AND attribute_not_exists(supersededBy)",
                           family_values),
                    *membership_changes,
                )
                return reply(200, {"connected": True})
            transact(change)
            return reply(200, {"updated": True})
        return reply(404, {"message": "Route not found."})
    except (ValueError, TypeError) as error:
        return reply(400, {"message": str(error) if isinstance(error, ValueError) and not isinstance(error, json.JSONDecodeError) else "Invalid request."})
    except ClientError as error:
        if error.response["Error"]["Code"] == "TransactionCanceledException":
            if route == "POST /founding/enroll":
                existing = get(user_key)
                if existing:
                    return reply(200, {"familyId": existing["familyId"]})
            return reply(409, {"message": "The family slot or invitation is unavailable. Refresh and try again."})
        print("Connections request failed:", error.operation_name, error.response["Error"]["Code"])
        return reply(503, {"message": "Family connections are temporarily unavailable."})

