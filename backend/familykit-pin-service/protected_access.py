"""
FamilyKit Protected tier (Secure Vault Phase 3).

Decides which documents are Protected and checks the short-lived PIN pass
("step-up token") that must accompany requests for their originals.

The PIN service issues the pass after checking the FamilyKit PIN; it is an
HMAC computed by an AWS KMS HMAC key, so no Lambda holds the signing secret.
Identical copies live in the scanner and connections Lambdas; a test keeps
them in sync.
"""
import base64
import os
import re
import time

STEP_UP_HEADER = "x-familykit-step-up"
STEP_UP_SECONDS = 5 * 60
PIN_REQUIRED = {"code": "PIN_REQUIRED", "message": "Enter your FamilyKit PIN to open this document."}

_LEGACY_MONEY = {"finance & tax", "finance", "finance and tax", "money"}

# Same order and patterns as moneyGroups in src/components/MoneyGrid.jsx: the first match wins.
_MONEY_GROUPS = (
    ("Bank Accounts", re.compile(r"(?:bank|savings?|current) accounts?|bank statement|passbook|fixed deposit|recurring deposit|\b(?:fd|rd)\b", re.I)),
    ("Cards", re.compile(r"card", re.I)),
    ("Investments", re.compile(r"invest|fund|stock|bond|etf|demat|equity", re.I)),
    ("Saving Schemes", re.compile(r"saving|ppf|nps|cps|epf|ssy", re.I)),
    ("Gold & Assets", re.compile(r"gold|silver|asset|jewel", re.I)),
    ("Loans", re.compile(r"loan|emi\b|mortgage", re.I)),
    ("Income Tax", re.compile(r"tax|gst|tds|itr|form 16|returns", re.I)),
)
_PROTECTED_MONEY = {"Bank Accounts", "Saving Schemes"}


def money_group(doc):
    for value in (doc.get("subcategory"), doc.get("title"), doc.get("fileName")):
        text = re.sub(r"[_-]", " ", value) if isinstance(value, str) else ""
        for name, pattern in _MONEY_GROUPS:
            if pattern.search(text):
                return name
    return "Other Finance"


def is_protected(doc):
    """Bank Accounts, Saving Schemes and identity documents are Protected."""
    category = str(doc.get("category") or "").strip()
    if category == "Identity & Personal":
        return True
    if (doc.get("subcategory") or "").strip().lower() == "bank passbook":
        return True
    return category.lower() in _LEGACY_MONEY and money_group(doc) in _PROTECTED_MONEY


def _b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text):
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _kms(client):
    if client is not None:
        return client
    import boto3
    return boto3.client("kms")


def issue_token(user, kms=None, now=None):
    expires = int(time.time() if now is None else now) + STEP_UP_SECONDS
    payload = f"v1|{user}|{expires}".encode()
    mac = _kms(kms).generate_mac(KeyId=os.environ["STEP_UP_KEY_ID"], MacAlgorithm="HMAC_SHA_256", Message=payload)["Mac"]
    return {"token": f"{_b64(payload)}.{_b64(mac)}", "expiresAt": expires}


def token_valid(token, user, kms=None, now=None):
    if not isinstance(token, str) or len(token) > 512 or token.count(".") != 1:
        return False
    try:
        encoded, encoded_mac = token.split(".")
        payload, mac = _unb64(encoded), _unb64(encoded_mac)
        version, subject, expires = payload.decode().split("|")
        current = int(time.time() if now is None else now)
        if version != "v1" or subject != user or not current < int(expires) <= current + STEP_UP_SECONDS:
            return False
        return bool(_kms(kms).verify_mac(KeyId=os.environ["STEP_UP_KEY_ID"], MacAlgorithm="HMAC_SHA_256",
                                         Message=payload, Mac=mac).get("MacValid"))
    except Exception:  # Malformed tokens and KMS rejections (KMSInvalidMacException) both fail closed.
        return False


def request_token(event):
    headers = event.get("headers") or {}
    return next((value for name, value in headers.items() if name.lower() == STEP_UP_HEADER), None)


def allowed(event, user, doc, kms=None):
    """True when the document is not Protected or the request carries a valid PIN pass."""
    return not is_protected(doc) or token_valid(request_token(event), user, kms)
