"""Website contact form, in-app problem reports and feedback: validate, limit each sender, store, email the right team."""
import base64
import binascii
import hashlib
import json
import os
import re
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import formataddr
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


def caller_address(event):
    return event.get("requestContext", {}).get("http", {}).get("sourceIp") or "unknown"


def allow_sender(table, prefix, identity, now):
    """One row per sender (hashed, never the raw address or account ID) counting sends in the current hour."""
    key = {"pk": prefix + hashlib.sha256(identity.encode()).hexdigest()}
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
    if not allow_sender(table, "CONTACT_RATE#", caller_address(event), now):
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


# ---- In-app "Report a problem" (signed-in users) ----

REPORT_FIELDS = {"section", "category", "documentSection", "description", "device", "platform", "screenshot"}
SCREENSHOT_MAX = 2 * 1024 * 1024
REPORT_DUTY = "Reply within 2 working days. Ask for more detail if the issue cannot be reproduced."


def clean_report(body):
    if set(body) - REPORT_FIELDS:
        raise ValueError("Invalid request.")
    values = {
        "section": clean_text(body.get("section"), "screen or section name", 120),
        "category": clean_text(body.get("category"), "problem category", 80, required=False),
        "documentSection": clean_text(body.get("documentSection"), "document subcategory", 80, required=False),
        "description": clean_text(body.get("description"), "description", 2000, multiline=True),
        "device": clean_text(body.get("device"), "device details", 120),
        "platform": clean_text(body.get("platform"), "platform details", 300, required=False),
    }
    if len(values["description"]) < MESSAGE_MIN:
        raise ValueError("Add a few more details to the description.")
    image = None
    screenshot = body.get("screenshot")
    if screenshot is not None:
        if not isinstance(screenshot, dict) or not isinstance(screenshot.get("data"), str):
            raise ValueError("Attach the screenshot again.")
        try:
            image = base64.b64decode(screenshot["data"], validate=True)
        except (binascii.Error, ValueError):
            raise ValueError("Attach the screenshot again.") from None
        if not image.startswith(b"\xff\xd8\xff"):
            raise ValueError("Attach the screenshot again.")
        if len(image) > SCREENSHOT_MAX:
            raise ValueError("Choose a smaller screenshot.")
    return {key: value for key, value in values.items() if value}, image


def report_email(values, account, reference, now, image, sender, recipient):
    name = account.get("name") or "FamilyKit user"
    received = datetime.fromtimestamp(now, IST).strftime("%d %b %Y, %I:%M %p IST")
    section = " · ".join(filter(None, [values.get("section"), values.get("documentSection")]))
    lines = ["New problem report from the FamilyKit app", "",
             f"Reference: {reference}", f"Received: {received}", "",
             f"Name: {name}", f"Account email: {account.get('email') or 'Not available'}", "",
             f"Screen or section: {section}", f"Category: {values.get('category', 'Not given')}",
             f"Device: {values['device']}", f"Platform: {values.get('platform', 'Not shared')}",
             f"Screenshot: {'Attached' if image else 'None'}", "",
             "Description:", values["description"], "", f"What to do: {REPORT_DUTY}",
             "Reply to this email to answer the user directly." if account.get("email")
             else "No verified account email was found. Reply from the app or ask the team to look up the account."]
    message = EmailMessage()
    message["From"] = formataddr(("FamilyKit App", sender))
    message["To"] = recipient
    message["Subject"] = f"[Problem] {name} · REF {reference}"
    if account.get("email"):
        message["Reply-To"] = account["email"]
    message.set_content("\n".join(lines))
    if image:
        message.add_attachment(image, maintype="image", subtype="jpeg", filename=f"screenshot-{reference}.jpg")
    return message


def notify_support(values, account, reference, now, image):
    sender, recipient = os.environ.get("CONTACT_FROM_EMAIL"), team_address("support")
    if not sender or not recipient:
        return "disabled"
    message = report_email(values, account, reference, now, image, sender, recipient)
    try:
        ses().send_email(FromEmailAddress=sender, Destination={"ToAddresses": [recipient]},
                         Content={"Raw": {"Data": message.as_bytes()}})
        return "sent"
    except ClientError as error:
        print("Problem report email failed:", error.response["Error"]["Code"])
        return "failed"


def submit_report(body, user, *, table, now, reply, account):
    values, image = clean_report(body)
    if not allow_sender(table, "REPORT_RATE#", user, now):
        return reply(429, {"message": "You have sent several reports already. Please try again in an hour."})
    details = account() or {}
    message_id = str(uuid4())
    reference = message_id[:8].upper()
    key = {"pk": "REPORT#" + message_id}
    item = {**key, "recordType": "problemReport", "status": "new", "source": "app", "reference": reference,
            "createdAt": now, "userId": user, "hasScreenshot": bool(image), "emailStatus": "pending", **values}
    if details.get("email"):
        item["accountEmail"] = details["email"]
    table.put_item(Item=item, ConditionExpression="attribute_not_exists(pk)")
    email_status = notify_support(values, details, reference, now, image)
    try:
        table.update_item(Key=key, UpdateExpression="SET emailStatus = :status",
                          ExpressionAttributeValues={":status": email_status})
    except ClientError as error:
        print("Problem report email status not saved:", error.response["Error"]["Code"])
    return reply(200, {"received": True, "reference": reference})


# ---- In-app feedback (signed-in users) ----

FEEDBACK_FIELDS = {"rating", "thoughts", "tags", "publicConsent", "displayName"}
FEEDBACK_RATINGS = ["Bad", "Okay", "Good", "Very Good", "Excellent"]
FEEDBACK_TAGS = ["Easy to use", "Helpful reminders", "Needs improvement", "Organised Documents"]
FEEDBACK_MAX = 500


def clean_feedback(body):
    if set(body) - FEEDBACK_FIELDS:
        raise ValueError("Invalid request.")
    rating = body.get("rating")
    if isinstance(rating, bool) or not isinstance(rating, int) or not 1 <= rating <= 5:
        raise ValueError("Choose a rating from 1 to 5 stars.")
    thoughts = clean_text(body.get("thoughts"), "thoughts", FEEDBACK_MAX, required=False, multiline=True)
    tags = body.get("tags") or []
    if not isinstance(tags, list) or any(tag not in FEEDBACK_TAGS for tag in tags):
        raise ValueError("Choose tags from the list.")
    consent = body.get("publicConsent", False)
    if not isinstance(consent, bool):
        raise ValueError("Invalid request.")
    values = {"rating": rating, "tags": [tag for tag in FEEDBACK_TAGS if tag in tags], "publicConsent": consent}
    if thoughts:
        values["thoughts"] = thoughts
    if consent:
        display_name = clean_text(body.get("displayName"), "name to show", 40)
        if len(display_name) < 2:
            raise ValueError("Enter the name to show with your review.")
        values["displayName"] = display_name
        # Nothing is shown publicly until the team approves it.
        values["testimonialStatus"] = "pending"
    return values


def feedback_content(values, account, reference, now):
    name = account.get("name") or "FamilyKit user"
    stars = "★" * values["rating"] + "☆" * (5 - values["rating"])
    received = datetime.fromtimestamp(now, IST).strftime("%d %b %Y, %I:%M %p IST")
    subject = f"[Feedback] {stars} {name} · REF {reference}"
    lines = ["New feedback from the FamilyKit app", "",
             f"Rating: {stars} {values['rating']}/5 ({FEEDBACK_RATINGS[values['rating'] - 1]})",
             f"Tags: {', '.join(values['tags']) or 'None'}", f"Reference: {reference}", f"Received: {received}", "",
             f"Name: {name}", f"Account email: {account.get('email') or 'Not available'}", "",
             "Thoughts:", values.get("thoughts") or "(No comments)", "",
             (f"Website permission: Yes, show as \"{values['displayName']}\". Awaiting your approval; check the comment "
              "has no personal or family details before publishing.") if values.get("publicConsent")
             else "Website permission: No. Do not show this feedback publicly.", "",
             "Reply to this email to thank the user or ask a follow-up question." if account.get("email")
             else "No verified account email was found."]
    return subject, "\n".join(lines)


def notify_feedback(values, account, reference, now):
    sender, recipient = os.environ.get("CONTACT_FROM_EMAIL"), team_address("support")
    if not sender or not recipient:
        return "disabled"
    subject, text = feedback_content(values, account, reference, now)
    request = {"FromEmailAddress": formataddr(("FamilyKit App", sender)),
               "Destination": {"ToAddresses": [recipient]},
               "Content": {"Simple": {"Subject": {"Data": subject, "Charset": "UTF-8"},
                                      "Body": {"Text": {"Data": text, "Charset": "UTF-8"}}}}}
    if account.get("email"):
        request["ReplyToAddresses"] = [account["email"]]
    try:
        ses().send_email(**request)
        return "sent"
    except ClientError as error:
        print("Feedback email failed:", error.response["Error"]["Code"])
        return "failed"


def submit_feedback(body, user, *, table, now, reply, account):
    values = clean_feedback(body)
    if not allow_sender(table, "FEEDBACK_RATE#", user, now):
        return reply(429, {"message": "You have sent feedback several times already. Please try again in an hour."})
    details = account() or {}
    message_id = str(uuid4())
    reference = message_id[:8].upper()
    key = {"pk": "FEEDBACK#" + message_id}
    item = {**key, "recordType": "feedback", "source": "app", "reference": reference, "createdAt": now,
            "userId": user, "emailStatus": "pending", **values}
    if details.get("email"):
        item["accountEmail"] = details["email"]
    table.put_item(Item=item, ConditionExpression="attribute_not_exists(pk)")
    email_status = notify_feedback(values, details, reference, now)
    try:
        table.update_item(Key=key, UpdateExpression="SET emailStatus = :status",
                          ExpressionAttributeValues={":status": email_status})
    except ClientError as error:
        print("Feedback email status not saved:", error.response["Error"]["Code"])
    return reply(200, {"received": True, "reference": reference})
