"""Blood donations recorded without a certificate (Documents -> Medical Records -> Blood Donations).

Each donation is a small record in the owner's scanner partition, keyed "_donation#<uuid>" and marked
internalKind "bloodDonation", so every existing document list, count, alert and the sharing service skip it.
A certificate uploaded later is linked by its scan documentId; the certificate itself stays a normal scan.
"""
import re
from datetime import date, datetime, timedelta, timezone
from uuid import UUID, uuid4

PREFIX = "_donation#"
KIND = "bloodDonation"
DONATED_FOR = ("Voluntary", "For a Family Member", "For a Friend", "For a Patient")
FIELDS = ("memberId", "donationDate", "place", "donatedFor", "notes", "certificateId", "createdAt", "updatedAt", "revision")


class Invalid(ValueError):
    """A request the user can correct; its message is shown to them."""


def donation_key(user, raw_id):
    """The record key of "_donation#<uuid>", or Invalid."""
    if not isinstance(raw_id, str) or not raw_id.startswith(PREFIX):
        raise Invalid("Choose a blood donation.")
    try:
        return {"userId": user, "documentId": PREFIX + str(UUID(raw_id[len(PREFIX):]))}
    except ValueError:
        raise Invalid("Choose a blood donation.") from None


def public(item):
    result = {key: item[key] for key in FIELDS if item.get(key) not in (None, "")}
    result["donationId"] = item["documentId"]
    return result


def list_donations(table, key_condition):
    """key_condition: the caller's DynamoDB condition for userId = user AND begins_with(documentId, PREFIX)."""
    args = {"KeyConditionExpression": key_condition, "ConsistentRead": True}
    donations = []
    while True:
        page = table.query(**args)
        donations.extend(public(item) for item in page.get("Items", [])
                         if item.get("internalKind") == KIND and item["documentId"].startswith(PREFIX))
        if "LastEvaluatedKey" not in page:
            return sorted(donations, key=lambda item: item["donationDate"], reverse=True)
        args["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def _text(value, label, limit, required=False):
    if value is None or value == "":
        if required:
            raise Invalid(f"Enter the {label}.")
        return ""
    if not isinstance(value, str):
        raise Invalid(f"Enter a valid {label}.")
    value = " ".join(value.split()) if limit <= 120 else value.strip()
    if len(value) > limit or re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", value):
        raise Invalid(f"Enter a valid {label} (up to {limit} characters).")
    if required and not value:
        raise Invalid(f"Enter the {label}.")
    return value


def _donation_date(value, today):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise Invalid("Enter the donation date.")
    try:
        day = date.fromisoformat(value)
    except ValueError:
        raise Invalid("Enter a valid donation date.") from None
    # A day of leeway, so a donation made today in India is accepted before UTC midnight.
    if day > today + timedelta(days=1):
        raise Invalid("The donation date cannot be in the future.")
    if day.year < 1900:
        raise Invalid("Enter a valid donation date.")
    return value


def save(table, user, raw_id, data, owns_member, now=None):
    """Adds (no expectedRevision) or edits (expectedRevision) a donation. Returns the saved donation."""
    key = donation_key(user, raw_id)
    member = data.get("memberId")
    if not owns_member(user, member):
        raise Invalid("Choose a family member in your account.")
    stamp = now or datetime.now(timezone.utc)
    fields = {
        "memberId": member,
        "donationDate": _donation_date(data.get("donationDate"), stamp.date()),
        "place": _text(data.get("place"), "blood bank, camp or hospital", 120),
        "donatedFor": data.get("donatedFor"),
        "notes": _text(data.get("notes"), "notes", 500),
    }
    if fields["donatedFor"] not in DONATED_FOR:
        raise Invalid("Choose who the donation was for.")
    expected = data.get("expectedRevision")
    item = {**key, "internalKind": KIND, **{name: value for name, value in fields.items() if value}, "updatedAt": stamp.isoformat(),
            "revision": str(uuid4())}
    if expected is None:
        item["createdAt"] = item["updatedAt"]
        condition, values = "attribute_not_exists(documentId)", None
    else:
        if not isinstance(expected, str) or not expected:
            raise Invalid("Refresh the donation before saving.")
        current = table.get_item(Key=key, ConsistentRead=True).get("Item") or {}
        if current.get("internalKind") != KIND:
            raise LookupError("donation")
        # An edit keeps when the donation was added and its linked certificate.
        item["createdAt"] = current.get("createdAt") or item["updatedAt"]
        if current.get("certificateId") and current.get("memberId") == member:
            item["certificateId"] = current["certificateId"]
        condition, values = "internalKind = :kind AND revision = :revision", {":kind": KIND, ":revision": expected}
    args = {"Item": item, "ConditionExpression": condition}
    if values:
        args["ExpressionAttributeValues"] = values
    table.put_item(**args)
    return public(item)


def delete(table, user, raw_id, data):
    key = donation_key(user, raw_id)
    expected = data.get("expectedRevision")
    if not isinstance(expected, str) or not expected:
        raise Invalid("Refresh the donation before deleting it.")
    table.delete_item(Key=key, ConditionExpression="internalKind = :kind AND revision = :revision",
                      ExpressionAttributeValues={":kind": KIND, ":revision": expected})
    return {"deleted": True}


def link_certificate(table, user, raw_id, data, now=None):
    """Links a saved certificate scan of the same family member. A cancelled or unsaved upload is not linked."""
    key = donation_key(user, raw_id)
    try:
        certificate_id = str(UUID(str(data.get("certificateId"))))
    except ValueError:
        raise Invalid("Choose the certificate to link.") from None
    donation = table.get_item(Key=key, ConsistentRead=True).get("Item") or {}
    certificate = table.get_item(Key={"userId": user, "documentId": certificate_id}, ConsistentRead=True).get("Item") or {}
    if donation.get("internalKind") != KIND:
        raise LookupError("donation")
    if (not certificate or certificate.get("internalKind") or certificate.get("reviewPending")
            or certificate.get("memberId") != donation.get("memberId")):
        raise LookupError("certificate")
    revision = str(uuid4())
    table.update_item(Key=key, UpdateExpression="SET certificateId = :certificate, revision = :new, updatedAt = :at",
                      ConditionExpression="internalKind = :kind AND revision = :revision AND memberId = :member",
                      ExpressionAttributeValues={":certificate": certificate_id, ":new": revision,
                                                 ":at": (now or datetime.now(timezone.utc)).isoformat(), ":kind": KIND,
                                                 ":revision": donation["revision"], ":member": donation["memberId"]})
    return public({**donation, "certificateId": certificate_id, "revision": revision})


ACTIONS = {"saveBloodDonation": save, "deleteBloodDonation": delete, "linkBloodDonationCertificate": link_certificate}
