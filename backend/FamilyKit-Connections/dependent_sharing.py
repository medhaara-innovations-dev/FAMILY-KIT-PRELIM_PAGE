"""Owner-controlled access to managed family profiles."""
import protected_access
import base64
import binascii
from datetime import datetime, timezone
import re
import os
import json
import boto3
from decimal import Decimal
from uuid import UUID, uuid4

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError


PROFILE_FIELDS = ("name", "dateOfBirth", "bloodGroup", "height", "weight", "mobile", "email", "address")
DOCUMENT_MODES = {"none", "selected", "existing", "future", "categories"}
SELF_PROFILE = "PROFILE#SELF"
DOCUMENT_ACTIONS = {"download", "share", "edit", "delete"}
# The owner's reveal action for each shared identity number the scanner masks. Aadhaar is read separately and, as for
# the owner, needs the caller's own recent FamilyKit PIN.
SHARED_REVEALS = {"PAN Card": "revealPan", "Voter ID": "revealVoterId", "Ration Card": "revealRationCard",
                  "Caste Certificate": "revealCasteCertificate", "Bank Details": "revealBankAccount"}
CATEGORY_SCOPES = {"Identity & Personal", "Education & Work", "Money", "Insurance",
                   "Bills & Renewals", "Invoice & Warranties", "Warranties", "Property", "Medical Records",
                   "Legal", "Vehicle & Travel", "Other Documents", "Nominees"}

# Documents and permissions saved before the folders were renamed (and older app versions) carry the earlier names;
# they are read as the current names here and nowhere else.
EARLIER_CATEGORY_NAMES = {
    "Bills & Warranties": "Invoice & Warranties", "Education & Career": "Education & Work", "Property & Home": "Property",
    "Health & Records": "Medical Records", "Legal & Family": "Legal",
    "Finance": "Money", "Finance & Tax": "Money", "Finance and Tax": "Money",
}


def canonical_category(value):
    return EARLIER_CATEGORY_NAMES.get(value, value) if isinstance(value, str) else value


def canonical_permissions(permissions):
    if not isinstance(permissions, dict):
        return permissions
    merged = {}
    for key, levels in permissions.items():
        name = canonical_category(key)
        merged[name] = sorted(set(merged[name]) | set(levels)) if name in merged and isinstance(levels, list) else levels
    return merged


# Bills & Renewals holds recurring payments (electricity, water, gas, internet, mobile, recharges, DTH, subscriptions,
# society maintenance); Invoice & Warranties holds one-time purchases (invoices, warranties, AMCs, service records).
# Both were filed together before, so a document in Invoice & Warranties whose type names a bill is a bill.
# The same rule runs in the web app (savedDocumentRoute.mjs) and the scanner (category_names.py).
PURCHASE_TYPE = re.compile(r"\b(?:warrant(?:y|ies)|guarantee|amc|annual maintenance contract|tax invoice|purchase|"
                           r"service (?:receipt|record|report)|repair|job card)\b", re.I)
BILL_TYPE = re.compile(r"\b(?:bills?|electricity|power|water|gas|lpg|broadband|internet|wi[ -]?fi|fib(?:er|re)|mobile|"
                       r"postpaid|prepaid|recharge|top[ -]?up|dth|cable tv|subscriptions?|society maintenance|"
                       r"maintenance charges?|utility)\b", re.I)


def is_recurring_bill(category, document_type):
    category = canonical_category(category)
    if category == "Bills & Renewals":
        return True
    text = document_type if isinstance(document_type, str) else ""
    return category == "Invoice & Warranties" and not PURCHASE_TYPE.search(text) and bool(BILL_TYPE.search(text))


def scope_levels(permissions, scope):
    """Permissions saved before Bills & Renewals had its own folder covered bills through Invoice & Warranties."""
    permissions = canonical_permissions(permissions) or {}
    if scope == "Bills & Renewals" and scope not in permissions:
        return permissions.get("Invoice & Warranties")
    return permissions.get(scope)


def category_scope(doc):
    category = canonical_category(doc.get("category"))
    subtype = doc.get("subcategory", "").strip().lower()
    if category == "Vehicles" or (category in (None, "Other Documents") and subtype == "vehicle registration"):
        return "Vehicle & Travel"
    # Saved under "Family" (the scanner's suggestion), these show with their Identity & Personal type in the app.
    if category == "Family" and subtype in {"ration card", "rice card", "birth certificate"}:
        return "Identity & Personal"
    if is_recurring_bill(category, doc.get("subcategory")):
        return "Bills & Renewals"
    if category == "Invoice & Warranties" and re.search(r"\b(?:warrant(?:y|ies)|invoice|receipt)\b", subtype):
        return "Warranties"
    if category == "Identity & Personal" and subtype not in {
        "aadhaar card", "aadhar card", "aadhar", "aadhaar", "birth certificate", "caste certificate",
        "driving licence", "driving license", "income certificate", "ews certificate", "pan card", "pan",
        "ration card", "rice card", "voter card", "voter id", "voter id card", "bank passbook", "passport", "bank accounts"
    }:
        return "Other Documents"
    return category if category in CATEGORY_SCOPES else "Other Documents"


def document_actions(grant, doc):
    return grant.get("documentPermissions", {}).get(doc["id"],
        scope_levels(grant.get("categoryPermissions", {}), category_scope(doc)) or [])


def json_profile(item):
    return {field: str(item[field]) for field in PROFILE_FIELDS if isinstance(item.get(field), (str, Decimal, int))}


def route_request(route, body, user, *, db, table, members, s3, photo_bucket, family_record, profile, get, transact, reply,
                  step_up_token=None):
    def query(resource, condition, fields=None, names=None):
        params = {"KeyConditionExpression": condition, "ConsistentRead": True}
        if fields:
            params["ProjectionExpression"] = fields
        if names:
            params["ExpressionAttributeNames"] = names
        while True:
            try:
                page = resource.query(**params)
            except ClientError as exc:
                print("Document permission query failed:", resource.name, exc.response["Error"]["Code"])
                raise
            yield from page["Items"]
            if not page.get("LastEvaluatedKey"):
                return
            params["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    def pair_for(account):
        family = family_record(account)
        if not family or family.get("supersededBy") or not family.get("secondUser"):
            return None, None
        first, second = family["firstUser"], family["secondUser"]
        return (family, second if account == first else first) if account in (first, second) else (None, None)

    def managed(owner, member_id):
        return members.get_item(Key={"userId": owner, "memberId": member_id}, ProjectionExpression="memberId, #name, relationship, dateOfBirth, bloodGroup, height, weight, mobile, email, address, profilePictureKey, updatedAt",
                                ExpressionAttributeNames={"#name": "name"}, ConsistentRead=True).get("Item")

    def shareable_profile(owner, member_id):
        if member_id == SELF_PROFILE:
            account = profile(owner)
            return {"name": account.get("yourName") or "Family member"} if account else None
        return managed(owner, member_id)

    def profile_photo(owner, member_id, item):
        key = item.get("profilePictureKey")
        prefix = f"profile-pictures/{owner}/{member_id}/"
        if not isinstance(key, str) or not key.startswith(prefix):
            return None
        return s3.generate_presigned_url("get_object", Params={"Bucket": photo_bucket, "Key": key}, ExpiresIn=60)

    def linked(family, owner, member_id):
        return family.get("linkedMemberId" if owner == family["firstUser"] else "secondLinkedMemberId") == member_id

    def grant_key(recipient, owner, member_id):
        return f"DEPENDENT#{recipient}#{owner}#{member_id}"

    def projected_documents(owner, member_id):
        sources = (
            ("scan", "FamilyKit-DocumentScanner", "documentId", "objectKey", "familykit-document-scanner-748348796658"),
            ("upload", "Fkdocuments", "documentid", "s3Key", "fk-documents-storage"),
        )
        for source, name, id_field, path_field, bucket in sources:
            if os.environ.get("PUBLIC_LAZY_ENROLLMENT"):
                name = os.environ.get("SCANS_TABLE" if source == "scan" else "UPLOADS_TABLE")
                bucket = os.environ.get("SCANS_BUCKET" if source == "scan" else "UPLOADS_BUCKET")
                if not name or not bucket:
                    continue
            fields = f"{id_field}, {path_field}, memberId, fileName, createdAt"
            names = None
            if source == "upload":
                fields += ", deleted"
            else:
                fields += ", reviewPending, #category, #subcategory, blobHash"
                names = {"#category": "category", "#subcategory": "subcategory"}
            for item in query(db.Table(name), Key("userId").eq(owner), fields, names):
                if item.get("memberId") != member_id or item.get("deleted") or item.get("reviewPending"):
                    continue
                doc_id = item[id_field]
                object_key = item.get(path_field)
                if object_key != f"documents/{owner}/{doc_id}":
                    checksum = item.get("blobHash") if source == "scan" else None
                    if not isinstance(checksum, str) or not re.fullmatch(r"[a-f0-9]{64}", checksum):
                        continue
                    blob = db.Table(name).get_item(Key={"userId": f"_blob#{checksum}", "documentId": "content"},
                                                  ConsistentRead=True).get("Item") or {}
                    if blob.get("objectKey") != object_key or not object_key or blob.get("refCount", 0) < 1:
                        continue
                yield {"id": f"{source}:{doc_id}", "fileName": item["fileName"],
                       **{field: canonical_category(item[field]) if field == "category" else item[field]
                          for field in ("category", "subcategory") if isinstance(item.get(field), str) and item[field]},
                       "createdAt": item.get("createdAt", ""), "bucket": bucket, "key": object_key}

    def document_list(owner, member_id, grant=None):
        if grant and grant["documentAccess"] == "none":
            return []
        selected = set(grant.get("documentIds", [])) if grant else set()
        excluded = set(grant.get("excludedDocumentIds", [])) if grant else set()
        return [item for item in projected_documents(owner, member_id)
                if not grant or (item["id"] not in excluded and (grant["documentAccess"] == "future" or item["id"] in selected
                or (grant["documentAccess"] == "categories" and scope_levels(grant.get("categoryPermissions", {}), category_scope(item)) is not None)))]

    def activity(owner, member_id):
        audit = get(f"DEPENDENT-HISTORY#{owner}#{member_id}") or {}
        entries = audit.get("activity", [])
        current = (managed(owner, member_id) or {}).get("updatedAt")
        if current and (not entries or current > entries[0]["at"]):
            entries = [{"by": (profile(owner) or {}).get("yourName") or "Profile owner", "at": current, "fields": []}, *entries]
        return entries[:10]

    family, peer = pair_for(user)

    def relationship_for(member_id, grant):
        if member_id == SELF_PROFILE:
            direction = "relationship" if user == family["firstUser"] else "reverseRelationship"
            return family.get(direction) or grant["relationship"]
        return grant["relationship"]

    if route == "POST /dependent-profiles/document" and body.get("action") == "checkAadhaarDuplicate":
        if not peer or (os.environ.get("PUBLIC_LAZY_ENROLLMENT") and not os.environ.get("SCANS_TABLE")):
            return reply(200, {"duplicate": None})
        raw_draft_id = body.get("draftId")
        if not isinstance(raw_draft_id, str):
            raise ValueError("Choose a document draft.")
        draft_id = str(UUID(raw_draft_id))
        scans = db.Table(os.environ.get("SCANS_TABLE", "FamilyKit-DocumentScanner"))

        def read_match_fields(account, document_id):
            return scans.get_item(Key={"userId": account, "documentId": document_id}, ConsistentRead=True,
                                  ProjectionExpression="memberId, reviewPending, scanStatus, fileSha256, aadhaarNumber").get("Item") or {}

        draft = read_match_fields(user, draft_id)
        if draft.get("reviewPending") is not True or draft.get("scanStatus") != "READY":
            return reply(200, {"duplicate": None})
        number = draft.get("aadhaarNumber")
        if not isinstance(number, str) or not re.fullmatch(r"[0-9]{12}", number):
            number = None
        checksum = draft.get("fileSha256")
        for member_id in (get(f"DEPENDENT-INDEX#{user}#{peer}") or {}).get("memberIds", []):
            grant = get(grant_key(user, peer, member_id))
            if (not grant or grant.get("familyKey") != family["pk"]
                    or grant.get("profileAccess") not in {"view", "edit"}):
                continue
            for doc in document_list(peer, member_id, grant):
                if not doc["id"].startswith("scan:") or doc.get("subcategory") not in {None, "Aadhaar Card"}:
                    continue
                original = read_match_fields(peer, doc["id"].split(":", 1)[1])
                if (original.get("memberId") != member_id or original.get("reviewPending")
                        or original.get("scanStatus") != "READY"):
                    continue
                same_number = bool(number and number == original.get("aadhaarNumber"))
                same_file = bool(checksum and checksum == original.get("fileSha256")
                                 and (doc.get("subcategory") == "Aadhaar Card" or original.get("aadhaarNumber")))
                if same_number or same_file:
                    return reply(200, {"duplicate": {"memberId": member_id, "documentId": doc["id"],
                                                     "sharedByName": (profile(peer) or {}).get("yourName")}})
        return reply(200, {"duplicate": None})

    if route == "GET /dependent-profiles":
        if not peer:
            return reply(200, {"members": []})
        granted = get(f"DEPENDENT-INDEX#{user}#{peer}") or {}
        result = []
        for member_id in granted.get("memberIds", []):
            item = shareable_profile(peer, member_id)
            grant = get(grant_key(user, peer, member_id))
            if item and grant and grant.get("familyKey") == family["pk"] and grant.get("profileAccess") in {"view", "edit"}:
                result.append({"memberId": member_id, "name": item.get("name", "Family member"),
                               "relationship": relationship_for(member_id, grant),
                               "isRecipientProfile": linked(family, peer, member_id),
                               "mobile": json_profile(item).get("mobile"),
                               "photoUrl": profile_photo(peer, member_id, item)})
        return reply(200, {"members": result})
    if not peer:
        return reply(404, {"message": "No connected family account is available."})

    if route == "POST /dependent-profiles/grant" and "grants" in body:
        grants = body["grants"]
        if (not isinstance(grants, list) or not 1 <= len(grants) <= 50
                or any(not isinstance(entry, dict) or "grants" in entry or not isinstance(entry.get("memberId"), str)
                       or "expectedRevision" not in entry for entry in grants)
                or len({entry["memberId"] for entry in grants}) != len(grants)):
            raise ValueError("Choose valid family profiles.")
        pending = []
        for entry in grants:
            result = route_request(route, entry, user, db=db, table=table, members=members, s3=s3,
                                   photo_bucket=photo_bucket, family_record=family_record, profile=profile,
                                   get=get, transact=lambda *items: pending.append(items), reply=reply)
            if result["statusCode"] != 200:
                return result
        guard = pending[0][0]
        if any(items[0] != guard for items in pending):
            return reply(409, {"message": "The connection changed. Reopen access settings."})
        adds, removes = set(), set()
        for _, index, _ in pending:
            update = index["Update"]
            target = adds if update["UpdateExpression"].startswith("ADD") else removes
            target.update(update["ExpressionAttributeValues"][":member"])
        if adds & removes or len(adds | removes) != len(grants):
            raise ValueError("Choose each family profile once.")
        # A transaction may address each DynamoDB item only once. Compute the index
        # replacement from its current value and protect it with a compare-and-swap.
        index_key = pending[0][1]["Update"]["Key"]["pk"]
        previous = (get(index_key) or {}).get("memberIds")
        final = (set(previous or ()) | adds) - removes
        index_write = {"TableName": table.name, "Key": {"pk": index_key},
                       "UpdateExpression": "SET memberIds = :final" if final else "REMOVE memberIds",
                       "ConditionExpression": "memberIds = :before" if previous else "attribute_not_exists(memberIds)"}
        args = {**({":final": final} if final else {}), **({":before": previous} if previous else {})}
        if args:
            index_write["ExpressionAttributeValues"] = args
        transact(guard, {"Update": index_write}, *(items[2] for items in pending))
        return reply(200, {"saved": True})

    raw_id = body.get("memberId")
    if not isinstance(raw_id, str):
        raise ValueError("Choose a managed family profile.")
    member_id = SELF_PROFILE if raw_id == SELF_PROFILE else str(UUID(raw_id))
    if route in {"POST /dependent-profiles/permissions", "POST /dependent-profiles/grant"}:
        item = shareable_profile(user, member_id)
        if not item:
            return reply(404, {"message": "This managed profile is unavailable."})
        key = grant_key(peer, user, member_id)
        current = get(key)
        if current and current.get("familyKey") != family["pk"]:
            current = None
        if route.endswith("/permissions"):
            return reply(200, {
                "supportsDocumentActions": True,
                "recipients": [{"id": "connected", "name": (profile(peer) or {}).get("yourName") or "Connected member",
                                "revision": (current or {}).get("revision", ""),
                                **{field: canonical_permissions(current[field]) if field == "categoryPermissions" else current[field]
                                   for field in ("profileAccess", "documentAccess", "documentIds", "documentPermissions", "categoryPermissions", "excludedDocumentIds", "relationship") if current and field in current}}],
                "documents": [{k: doc[k] for k in ("id", "fileName", "category", "subcategory") if k in doc} for doc in document_list(user, member_id)],
                "activity": activity(user, member_id),
            })
        if body.get("recipient") != "connected":
            raise ValueError("Choose a connected family member.")
        access, mode = body.get("profileAccess"), body.get("documentAccess")
        if access not in ("none", "view", "edit") or not isinstance(mode, str) or mode not in DOCUMENT_MODES:
            raise ValueError("Choose valid access permissions.")
        if (member_id == SELF_PROFILE or linked(family, user, member_id)) and (access == "edit" or mode not in {"none", "selected", "categories"}):
            raise ValueError("Choose specific account documents to share.")
        relation = body.get("relationship") or item.get("relationship") or "Family member"
        if not isinstance(relation, str) or not 1 <= len(relation.strip()) <= 80:
            raise ValueError("Enter a relationship for the recipient.")
        ids = body.get("documentIds", [])
        if not isinstance(ids, list) or len(ids) > 200 or any(not isinstance(value, str) for value in ids):
            raise ValueError("Choose valid documents.")
        if access == "none":
            mode = "none"
        if mode in {"selected", "existing", "categories"}:
            available = {doc["id"] for doc in projected_documents(user, member_id)}
            if mode in {"selected", "categories"} and not set(ids) <= available:
                raise ValueError("One of the selected documents is unavailable.")
            ids = sorted(set(current["documentIds"]) & available if mode == "existing" and current
                         and current.get("documentAccess") == "existing" and not body.get("refreshSnapshot")
                         else available if mode == "existing" else set(ids))
            if len(ids) > 200:
                raise ValueError("Select up to 200 documents.")
        else:
            ids = []
        document_permissions = body.get("documentPermissions")
        if "documentPermissions" in body:
            if ("expectedRevision" not in body or mode not in {"none", "selected", "categories"}
                    or not isinstance(document_permissions, dict) or not document_permissions.keys() <= set(ids)
                    or any(not isinstance(actions, list) or len(actions) > len(DOCUMENT_ACTIONS)
                           or any(not isinstance(action, str) or action not in DOCUMENT_ACTIONS for action in actions)
                           for actions in document_permissions.values())):
                raise ValueError("Choose valid document permissions.")
        else:
            document_permissions = {doc_id: actions for doc_id, actions in (current or {}).get("documentPermissions", {}).items()
                                    if doc_id in ids}
        document_permissions = {doc_id: sorted(set(actions)) for doc_id, actions in document_permissions.items()}
        category_permissions = canonical_permissions(body.get("categoryPermissions", {}))
        if (not isinstance(category_permissions, dict) or not category_permissions.keys() <= CATEGORY_SCOPES
                or any(not isinstance(level, list) or any(not isinstance(action, str) or action not in DOCUMENT_ACTIONS for action in level)
                       for level in category_permissions.values())
                or (mode != "categories" and category_permissions)
                or (mode == "categories" and "expectedRevision" not in body)):
            raise ValueError("Choose valid category permissions.")
        if current and current.get("documentAccess") == "categories" and "categoryPermissions" not in body:
            return reply(409, {"message": "Manage category permissions in Access & Permissions first."})
        excluded = body.get("excludedDocumentIds", [])
        if (not isinstance(excluded, list) or len(excluded) > 200 or any(not isinstance(value, str) for value in excluded)
                or (excluded and (mode != "categories" or not set(excluded) <= available or set(excluded) & set(ids)))):
            raise ValueError("Choose valid document exclusions.")
        index = f"DEPENDENT-INDEX#{peer}#{user}"
        peer_guard = {"ConditionCheck": {"TableName": table.name, "Key": {"pk": family["pk"]},
                      "ConditionExpression": "firstUser = :first AND secondUser = :second AND attribute_not_exists(supersededBy)",
                      "ExpressionAttributeValues": {":first": family["firstUser"], ":second": family["secondUser"]}}}
        index_change = {"Update": {"TableName": table.name, "Key": {"pk": index},
                         "UpdateExpression": ("DELETE" if access == "none" else "ADD") + " memberIds :member",
                         "ExpressionAttributeValues": {":member": {member_id}}}}
        grant = {"pk": key, "familyKey": family["pk"], "profileAccess": access, "documentAccess": mode,
                 "documentIds": ids, "documentPermissions": document_permissions, "categoryPermissions": category_permissions,
                 "excludedDocumentIds": sorted(set(excluded)),
                 "relationship": relation.strip(), "revision": str(uuid4())}
        write = {"TableName": table.name, "Item": grant}
        if "expectedRevision" in body:
            expected = body["expectedRevision"]
            if not isinstance(expected, str) or expected != (current or {}).get("revision", ""):
                return reply(409, {"message": "Permissions changed. Reopen Manage Access and try again."})
            if expected:
                write.update(ConditionExpression="revision = :revision", ExpressionAttributeValues={":revision": expected})
            else:
                write["ConditionExpression"] = "attribute_not_exists(revision) OR familyKey <> :activeFamily"
                write["ExpressionAttributeValues"] = {":activeFamily": family["pk"]}
        transact(peer_guard, index_change, {"Put": write})
        return reply(200, {"permissions": {field: grant[field] for field in
                           ("profileAccess", "documentAccess", "documentIds", "documentPermissions", "categoryPermissions", "excludedDocumentIds", "relationship")}})

    grant = get(grant_key(user, peer, member_id))
    item = shareable_profile(peer, member_id) if grant and grant.get("familyKey") == family["pk"] else None
    if not item or grant.get("profileAccess") not in ("view", "edit"):
        return reply(404, {"message": "This shared profile is unavailable."})
    if route == "POST /dependent-profiles/open":
        permitted = document_list(peer, member_id, grant)
        duplicates = {}
        # Compare only documents already authorized by this grant with the caller's own saved scans.
        # Return record IDs, never full PAN numbers or file hashes.
        if os.environ.get("PUBLIC_LAZY_ENROLLMENT") and os.environ.get("SCANS_TABLE"):
            scan_table = db.Table(os.environ["SCANS_TABLE"])
            def identity_keys(row):
                if row.get("reviewPending") or row.get("scanStatus") != "READY" or row.get("internalKind"):
                    return []
                keys = []
                checksum = row.get("fileSha256")
                if isinstance(checksum, str) and re.fullmatch(r"[a-f0-9]{64}", checksum):
                    keys.append(("bytes", checksum))
                extracted = row.get("extracted") or {}
                if extracted.get("documentType") == "PAN Card":
                    for field in extracted.get("details", []):
                        if not isinstance(field, dict) or str(field.get("fieldKey") or field.get("label") or "").lower() != "pan number":
                            continue
                        number = re.sub(r"\s+", "", str(field.get("value", ""))).upper()
                        if re.fullmatch(r"[A-Z]{5}[0-9]{4}[A-Z]", number):
                            keys.append(("pan", number))
                elif extracted.get("documentType") == "Aadhaar Card" and re.fullmatch(r"[0-9]{12}", row.get("aadhaarNumber") or ""):
                    keys.append(("aadhaar", row["aadhaarNumber"]))
                return keys

            own_by_key = {}
            for own in query(scan_table, Key("userId").eq(user)):
                for identity in identity_keys(own):
                    own_by_key.setdefault(identity, set()).add(own["documentId"])
            for doc in permitted:
                if not doc["id"].startswith("scan:"):
                    continue
                original = scan_table.get_item(Key={"userId": peer, "documentId": doc["id"].split(":", 1)[1]},
                                               ConsistentRead=True).get("Item") or {}
                if original.get("memberId") == member_id:
                    ids = sorted({id for identity in identity_keys(original) for id in own_by_key.get(identity, ())})
                    if ids:
                        duplicates[doc["id"]] = ids
        return reply(200, {"member": {**json_profile(item), "memberId": member_id, "relationship": relationship_for(member_id, grant),
                                       "profileAccess": "view" if member_id == SELF_PROFILE or linked(family, peer, member_id) else grant["profileAccess"],
                                       "photoUrl": profile_photo(peer, member_id, item), "updatedAt": item.get("updatedAt", "")},
                           "documents": [{**{field: doc[field] for field in ("id", "fileName", "category", "subcategory") if field in doc},
                                          "permissions": document_actions(grant, doc),
                                          **({"duplicateOf": duplicates[doc["id"]]} if doc["id"] in duplicates else {})}
                                         for doc in permitted],
                           "activity": [] if member_id == SELF_PROFILE else activity(peer, member_id)})
    if route == "POST /dependent-profiles/document":
        doc = next((doc for doc in document_list(peer, member_id, grant) if doc["id"] == body.get("documentId")), None)
        if not doc:
            return reply(404, {"message": "This document is unavailable."})
        action = body.get("action", "view")
        if action == "details":
            if not doc["id"].startswith("scan:"):
                return reply(200, {"details": {}})
            scanner = os.environ.get("SCANS_TABLE")
            if not scanner or not os.environ.get("PUBLIC_LAZY_ENROLLMENT"):
                return reply(503, {"message": "Shared scan details are unavailable."})
            # The active connection and document grant above authorize this exact original.
            # Reuse the scanner's read-only public projection, including its identifier masking.
            event = {"routeKey": "GET /scans/{documentId}",
                     "pathParameters": {"documentId": doc["id"].split(":", 1)[1]},
                     "requestContext": {"authorizer": {"jwt": {"claims": {"sub": peer, "token_use": "access"}}}}}
            result = boto3.client("lambda").invoke(FunctionName=scanner, Payload=json.dumps(event).encode())
            response = json.load(result["Payload"])
            if result.get("FunctionError") or response.get("statusCode") != 200:
                return reply(503, {"message": "Shared scan details are unavailable."})
            detail = json.loads(response["body"])
            if detail.get("reviewPending") or detail.get("memberId") != member_id:
                return reply(404, {"message": "This document is unavailable."})
            # Never include owner IDs, linked asset documents, reveal flags, or editing revisions.
            allowed = ("title", "mime", "scanStatus", "createdAt", "category", "subcategory", "extracted", "education", "additionalFields")
            public_detail = {key: detail[key] for key in allowed if key in detail}
            public_detail["customFields"] = [field for field in detail.get("customFields", [])
                                             if field.get("id") == "familykit-bill-paid-date"]
            return reply(200, {"details": public_detail})
        if action == "revealNumber":
            # The full number of a document shared with the caller (the grant check above). The number is returned only
            # for display and is never stored in the caller's account.
            unavailable = reply(404, {"message": "The full number is unavailable."})
            scanner = os.environ.get("SCANS_TABLE")
            if not doc["id"].startswith("scan:") or not scanner or not os.environ.get("PUBLIC_LAZY_ENROLLMENT"):
                return unavailable
            document_id = doc["id"].split(":", 1)[1]
            original = db.Table(scanner).get_item(Key={"userId": peer, "documentId": document_id},
                                                  ConsistentRead=True).get("Item") or {}
            if (original.get("memberId") != member_id or original.get("reviewPending") or original.get("internalKind")
                    or original.get("scanStatus") != "READY"):
                return unavailable
            document_type = (original.get("extracted") or {}).get("documentType")
            if document_type == "Aadhaar Card":
                if not protected_access.token_valid(step_up_token, user):
                    return reply(403, protected_access.PIN_REQUIRED)
                number = original.get("aadhaarNumber")
                return reply(200, {"number": number}) if isinstance(number, str) and re.fullmatch(r"[0-9]{12}", number) else unavailable
            if document_type not in SHARED_REVEALS:
                return unavailable
            # Use the owner's own reveal so each number is read exactly as the owner sees it.
            event = {"routeKey": "POST /scans/{documentId}/review", "pathParameters": {"documentId": document_id},
                     "body": json.dumps({"action": SHARED_REVEALS[document_type]}),
                     "requestContext": {"authorizer": {"jwt": {"claims": {"sub": peer, "token_use": "access"}}}}}
            result = boto3.client("lambda").invoke(FunctionName=scanner, Payload=json.dumps(event).encode())
            response = json.load(result["Payload"])
            if result.get("FunctionError") or response.get("statusCode") != 200:
                return unavailable
            number = json.loads(response.get("body") or "{}").get("number")
            return reply(200, {"number": number}) if isinstance(number, str) and number else unavailable
        if action != "view" and (not isinstance(action, str)
                                 or action not in document_actions(grant, doc)):
            return reply(403, {"message": "You do not have permission for this document action."})
        if action in {"edit", "delete"}:
            # Use the original owner service for deletion and its existing cleanup logic.
            if not os.environ.get("PUBLIC_LAZY_ENROLLMENT"):
                return reply(503, {"message": "Shared document changes are unavailable."})
            source, document_id = doc["id"].split(":", 1)
            scanner = source == "scan"
            function = os.environ.get("SCANS_TABLE" if scanner else "UPLOADS_FUNCTION")
            if not function:
                return reply(503, {"message": "Shared document changes are unavailable."})
            payload = {"expectedMemberId": member_id}
            if action == "edit":
                name = body.get("fileName")
                if not isinstance(name, str) or not re.fullmatch(r"[^/\\\x00-\x1f]{1,255}", name.strip()):
                    raise ValueError("Enter a valid document name.")
                payload["fileName"] = name.strip()
            route = ("POST" if action == "edit" else "DELETE") + (" /scans/{documentId}" if scanner else " /documents/{documentId}")
            if action == "edit":
                route += "/rename"
            event = {"routeKey": route, "pathParameters": {"documentId": document_id},
                     "body": json.dumps(payload), "requestContext": {"authorizer": {"jwt": {"claims": {"sub": peer, "token_use": "access"}}}}}
            result = boto3.client("lambda").invoke(FunctionName=function, Payload=json.dumps(event).encode())
            response = json.load(result["Payload"])
            if result.get("FunctionError") or response.get("statusCode") != 200:
                return reply(409, {"message": "The document could not be changed. Refresh and try again."})
            return reply(200, {"saved": True} if action == "edit" else {"deleted": True})
        # Protected originals need the viewer's own recent FamilyKit PIN, not the owner's.
        if protected_access.is_protected(doc) and not protected_access.token_valid(step_up_token, user):
            return reply(403, protected_access.PIN_REQUIRED)
        url = s3.generate_presigned_url("get_object", Params={"Bucket": doc["bucket"], "Key": doc["key"],
                                       "ResponseCacheControl": "private, no-store",
                                       "ResponseContentDisposition": "attachment" if action == "download" else "inline"}, ExpiresIn=60)
        return reply(200, {"url": url})
    if route in {"POST /dependent-profiles/edit", "POST /dependent-profiles/photo"}:
        if member_id == SELF_PROFILE or grant["profileAccess"] != "edit" or linked(family, peer, member_id):
            return reply(403, {"message": "You have view-only access to this profile."})
        if body.get("updatedAt") != item.get("updatedAt", ""):
            return reply(409, {"message": "The profile changed. Reopen it before saving."})
        photo_update = route.endswith("/photo")
        values = body.get("profile")
        if not photo_update:
            if not isinstance(values, dict) or not values or values.keys() - set(PROFILE_FIELDS):
                raise ValueError("Choose valid profile fields.")
            for field, value in values.items():
                if not isinstance(value, str) or len(value.strip()) > (1000 if field == "address" else 254):
                    raise ValueError("Check the profile fields.")
                values[field] = value.strip()
            if "name" in values and not values["name"]:
                raise ValueError("Enter a full name.")
            if values.get("mobile") and not re.fullmatch(r"[+]?[0-9]{10,15}", values["mobile"]):
                raise ValueError("Enter a valid mobile number.")
            if values.get("email") and not re.fullmatch(r"[^@\s]+@[^@\s]+[.][^@\s]+", values["email"]):
                raise ValueError("Enter a valid email address.")
            if values.get("dateOfBirth") and datetime.strptime(values["dateOfBirth"], "%Y-%m-%d").date() > datetime.now(timezone.utc).date():
                raise ValueError("Enter a valid date of birth.")
            if any(values.get(field) and not re.fullmatch(r"[0-9]{1,3}(?:[.][0-9]{1,2})?", values[field])
                   for field in ("height", "weight")):
                raise ValueError("Enter height and weight as numbers.")
        stamp = datetime.now(timezone.utc).isoformat()
        photo_key = None
        if photo_update:
            payload, mime = body.get("base64"), body.get("mime")
            formats = {"image/jpeg": (".jpg", b"\xff\xd8\xff"), "image/png": (".png", b"\x89PNG\r\n\x1a\n")}
            if not isinstance(mime, str) or mime not in formats or not isinstance(payload, str) or len(payload) > 1_398_104:
                raise ValueError("Choose a JPEG or PNG up to 1 MB.")
            try:
                content = base64.b64decode(payload, validate=True)
            except (ValueError, binascii.Error):
                raise ValueError("Choose a valid photo.") from None
            extension, signature = formats[mime]
            if len(content) > 1_048_576 or not content.startswith(signature):
                raise ValueError("Choose a valid JPEG or PNG up to 1 MB.")
            photo_key = f"profile-pictures/{peer}/{member_id}/dependent-{uuid4()}{extension}"
            fields = {"profilePictureKey": photo_key}
        else:
            fields = {field: value for field, value in values.items() if value != str(item.get(field, ""))}
        if not fields:
            return reply(200, {"saved": True})
        names = {f"#f{i}": field for i, field in enumerate(fields)}
        args = {f":f{i}": value for i, value in enumerate(fields.values())}
        args[":now"] = stamp
        args[":before"] = item.get("updatedAt", "")
        history_key = f"DEPENDENT-HISTORY#{peer}#{member_id}"
        history = get(history_key) or {}
        revision = str(uuid4())
        entries = [{"by": (profile(user) or {}).get("yourName") or "Connected member",
                    "at": stamp, "fields": list(fields)}] + history.get("activity", [])[:9]
        link_field = "linkedMemberId" if peer == family["firstUser"] else "secondLinkedMemberId"
        if photo_key:
            s3.put_object(Bucket=photo_bucket, Key=photo_key, Body=content, ContentType=mime)
        try:
            transact(
                {"ConditionCheck": {"TableName": table.name, "Key": {"pk": grant["pk"]},
                 "ConditionExpression": "revision = :revision", "ExpressionAttributeValues": {":revision": grant["revision"]}}},
                {"ConditionCheck": {"TableName": table.name, "Key": {"pk": family["pk"]},
                 "ConditionExpression": f"firstUser = :first AND secondUser = :second AND (attribute_not_exists({link_field}) OR {link_field} <> :member)",
                 "ExpressionAttributeValues": {":first": family["firstUser"], ":second": family["secondUser"], ":member": member_id}}},
                {"Update": {"TableName": members.name, "Key": {"userId": peer, "memberId": member_id},
                 "UpdateExpression": "SET updatedAt = :now, " + ", ".join(f"#f{i} = :f{i}" for i in range(len(fields))),
                 "ConditionExpression": "attribute_exists(memberId) AND (attribute_not_exists(updatedAt) OR updatedAt = :before)",
                 "ExpressionAttributeNames": names, "ExpressionAttributeValues": args}},
                {"Put": {"TableName": table.name, "Item": {"pk": history_key, "activity": entries, "revision": revision},
                 "ConditionExpression": "attribute_not_exists(pk)" if not history else "revision = :before",
                 **({"ExpressionAttributeValues": {":before": history["revision"]}} if history else {})}},
            )
        except Exception:
            if photo_key:
                current = managed(peer, member_id) or {}
                if current.get("profilePictureKey") != photo_key:
                    s3.delete_object(Bucket=photo_bucket, Key=photo_key)
            raise
        if photo_key:
            old = item.get("profilePictureKey")
            if isinstance(old, str) and old.startswith(f"profile-pictures/{peer}/{member_id}/dependent-"):
                s3.delete_object(Bucket=photo_bucket, Key=old)
        return reply(200, {"saved": True})
    return reply(404, {"message": "Route not found."})
