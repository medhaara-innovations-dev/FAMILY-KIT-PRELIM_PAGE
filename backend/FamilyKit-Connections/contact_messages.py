"""Public website contact form: validate, limit each caller, store the message and email the right team."""
import hashlib
import json
import os
import re
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import boto3
from botocore.exceptions import ClientError

HOURLY_LIMIT = 5
NAME_MAX = 100
EMAIL_MAX = 254
MESSAGE_MIN = 10
MESSAGE_MAX = 1000
FIELDS = {"topic", "name", "mobile", "email", "company", "message", "website"}
MOBILE = re.compile(r"[6-9][0-9]{9}")
EMAIL = re.compile(r"[^@\s]+@[^@\s.]+(\.[^@\s.]+)+")
CONTROL_CHARACTERS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
IST = timezone(timedelta(hours=5, minutes=30))

# topic: (subject tag, label, what the team owes the visitor)
TOPICS = {
    "general": ("General", "General question", "Reply within 2 working days."),
    "support": ("Support", "Account or app help", "Reply within 2 working days."),
    "billing": ("Billing", "Billing or refund", "Acknowledge within 48 hours with a ticket number (Refund Policy)."),
    "business": ("Business", "Business or partnership", "Reply when convenient."),
    "privacy": ("Privacy", "Privacy or my data",
                "Verify the account owner from their registered email, then respond within 15 days (Privacy Policy)."),
    "grievance": ("Grievance", "Complaint or grievance",
                  "Acknowledge within 24 hours with this reference and resolve within 15 days (Grievance Redressal Policy)."),
}

_ses = None


def ses():
    global _ses
    if _ses is None:
        _ses = boto3.client("sesv2")
    return _ses


def clean_text(value, label, maximum, *, required=True, multiline=False):
    if value is None:
        value = ""
    if not isinstance(value, str):
        raise ValueError(f"Enter a valid {label}.")
    value = CONTROL_CHARACTERS.sub("", value).strip()
    if multiline:
        value = re.sub(r"\n{3,}", "\n\n", value.replace("\r\n", "\n").replace("\r", "\n"))
    else:
        value = " ".join(value.split())
    if required and not value:
        raise ValueError(f"Enter your {label}.")
    if len(value) > maximum:
        raise ValueError(f"Keep your {label} under {maximum} characters.")
    return value


def clean_message(body):
    if set(body) - FIELDS:
        raise ValueError("Invalid request.")
    topic = body.get("topic")
    if topic not in TOPICS:
        raise ValueError("Choose what your message is about.")
    name = clean_text(body.get("name"), "name", NAME_MAX)
    mobile = clean_text(body.get("mobile"), "mobile number", 10)
    if not MOBILE.fullmatch(mobile):
        raise ValueError("Enter a valid 10-digit mobile number.")
    email = clean_text(body.get("email"), "email address", EMAIL_MAX, required=topic == "privacy").lower()
    if email and not EMAIL.fullmatch(email):
        raise ValueError("Enter a valid email address.")
    company = clean_text(body.get("company"), "company name", NAME_MAX, required=False) if topic == "business" else ""
    message = clean_text(body.get("message"), "message", MESSAGE_MAX, multiline=True)
    if len(message) < MESSAGE_MIN:
        raise ValueError("Add a few more details to your message.")
    values = {"topic": topic, "name": name, "mobile": mobile, "message": message}
    if email:
        values["email"] = email
    if company:
        values["company"] = company
    return values


def allow_caller(table, event, now):
    """One row per caller (hashed address, never the address itself) counting sends in the current hour."""
    address = event.get("requestContext", {}).get("http", {}).get("sourceIp") or "unknown"
    key = {"pk": "CONTACT_RATE#" + hashlib.sha256(address.encode()).hexdigest()}
    window = now // 3600
    try:
        table.update_item(Key=key, UpdateExpression="SET sent = sent + :one",
                          ConditionExpression="#window = :window AND sent < :limit",
                          ExpressionAttributeNames={"#window": "window"},
                          ExpressionAttributeValues={":one": 1, ":window": window, ":limit": HOURLY_LIMIT})
        return True
    except ClientError as error:
        if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
    try:
        table.update_item(Key=key, UpdateExpression="SET #window = :window, sent = :one",
                          ConditionExpression="attribute_not_exists(pk) OR #window <> :window",
                          ExpressionAttributeNames={"#window": "window"},
                          ExpressionAttributeValues={":one": 1, ":window": window})
        return True
    except ClientError as error:
        if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
    return False


def team_address(topic):
    """CONTACT_ROUTES is a JSON object of topic -> address, with an optional "default"."""
    try:
        routes = json.loads(os.environ.get("CONTACT_ROUTES") or "{}")
    except ValueError:
        print("Contact email routes are not valid JSON")
        return None
    address = routes.get(topic) or routes.get("default") if isinstance(routes, dict) else None
    return address if isinstance(address, str) and EMAIL.fullmatch(address) else None


def email_content(values, reference, now):
    tag, label, duty = TOPICS[values["topic"]]
    subject = f"[{tag}] {values['name']} · REF {reference}"
    received = datetime.fromtimestamp(now, IST).strftime("%d %b %Y, %I:%M %p IST")
    lines = ["New message from the FamilyKit website", "",
             f"Topic: {label}", f"Reference: {reference}", f"Received: {received}", "",
             f"Name: {values['name']}", f"Mobile: {values['mobile']}", f"Email: {values.get('email', 'Not given')}"]
    if values.get("company"):
        lines.append(f"Company: {values['company']}")
    lines += ["", "Message:", values["message"], "", f"What to do: {duty}"]
    lines.append("Reply to this email to answer the visitor directly." if values.get("email")
                 else "The visitor gave no email. Call or message them on the mobile number above.")
    return subject, "\n".join(lines)


def notify_team(values, reference, now):
    sender, recipient = os.environ.get("CONTACT_FROM_EMAIL"), team_address(values["topic"])
    if not sender or not recipient:
        return "disabled"
    subject, text = email_content(values, reference, now)
    request = {"FromEmailAddress": f"FamilyKit Website <{sender}>",
               "Destination": {"ToAddresses": [recipient]},
               "Content": {"Simple": {"Subject": {"Data": subject, "Charset": "UTF-8"},
                                      "Body": {"Text": {"Data": text, "Charset": "UTF-8"}}}}}
    if values.get("email"):
        request["ReplyToAddresses"] = [values["email"]]
    try:
        ses().send_email(**request)
        return "sent"
    except ClientError as error:
        print("Contact email failed:", error.response["Error"]["Code"])
        return "failed"


def submit(event, body, *, table, now, reply):
    if body.get("website"):
        # Hidden field only automated senders fill in: accept quietly, store nothing.
        return reply(200, {"received": True})
    values = clean_message(body)
    if not allow_caller(table, event, now):
        return reply(429, {"message": "You have sent several messages already. Please try again in an hour."})
    message_id = str(uuid4())
    reference = message_id[:8].upper()
    key = {"pk": "CONTACT#" + message_id}
    table.put_item(Item={**key, "recordType": "contactMessage", "status": "new", "source": "website",
                         "reference": reference, "createdAt": now, "emailStatus": "pending", **values},
                   ConditionExpression="attribute_not_exists(pk)")
    email_status = notify_team(values, reference, now)
    try:
        table.update_item(Key=key, UpdateExpression="SET emailStatus = :status",
                          ExpressionAttributeValues={":status": email_status})
    except ClientError as error:
        print("Contact email status not saved:", error.response["Error"]["Code"])
    return reply(200, {"received": True, "reference": reference})
