"""Offline tests for vault emergency access (Secure Vault Phase 4). No AWS calls.

Run from backend/FamilyKit-Vault:  python -m unittest discover -s tests
"""
import base64
import json
import os
import re
import sys
import unittest
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import MagicMock, patch

from botocore.exceptions import ClientError

os.environ.setdefault("AWS_DEFAULT_REGION", "ap-south-1")
os.environ.setdefault("VAULT_TABLE_NAME", "test-vault")
os.environ.setdefault("VAULT_BUCKET", "test-bucket")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
with patch("boto3.resource"), patch("boto3.client"):
    import lambda_function as fn

OWNER, CONTACT, STRANGER = "owner-sub", "contact-sub", "stranger-sub"


class Table:
    """In-memory table that understands the SET/REMOVE updates the emergency routes use."""

    def __init__(self, key_names=("userId", "recordId")):
        self.key_names, self.items = key_names, {}

    def _key(self, key):
        return tuple(key[name] for name in self.key_names)

    def get_item(self, Key, **_):
        item = self.items.get(self._key(Key))
        return {"Item": json.loads(json.dumps(item), parse_int=Decimal)} if item else {}

    def put_item(self, Item, ConditionExpression=None):
        self.items[self._key(Item)] = json.loads(json.dumps(Item))

    def delete_item(self, Key):
        self.items.pop(self._key(Key), None)

    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues=None, ConditionExpression=None):
        item = self.items.get(self._key(Key))
        if ConditionExpression and (not item or ("attribute_not_exists(releaseAt)" in ConditionExpression and "releaseAt" in item)):
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        values = ExpressionAttributeValues or {}
        set_part, _, remove_part = UpdateExpression.partition("REMOVE")
        for name, value in re.findall(r"(\w+) = (:\w+)", set_part):
            item[name] = values[value]
        for name in filter(None, (n.strip() for n in remove_part.split(","))):
            item.pop(name, None)

    def query(self, ExpressionAttributeValues, **_):
        user, prefix = ExpressionAttributeValues[":u"], ExpressionAttributeValues[":p"]
        return {"Items": [json.loads(json.dumps(v), parse_int=Decimal) for (u, r), v in self.items.items()
                          if u == user and r.startswith(prefix)]}


def key_b64(size=422):
    return base64.b64encode(os.urandom(size)).decode()


class EmergencyTests(unittest.TestCase):
    def setUp(self):
        self.table, self.connections, self.s3 = Table(), Table(("pk",)), MagicMock()
        self.s3.generate_presigned_url.return_value = "https://signed"
        self.lambda_client = MagicMock()
        for name, value in (("table", self.table), ("connections", self.connections), ("s3", self.s3),
                            ("PUSH_FUNCTION", "push-fn")):
            patcher = patch.object(fn, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        client = patch.object(fn.boto3, "client", return_value=self.lambda_client)
        client.start()
        self.addCleanup(client.stop)
        # OWNER and CONTACT are connected; both have vaults.
        self.connections.put_item({"pk": "USER#" + OWNER, "familyId": "fam"})
        self.connections.put_item({"pk": "USER#" + CONTACT, "familyId": "own-c", "connectionFamilyIds": ["fam"]})
        self.connections.put_item({"pk": "FAMILY#fam", "firstUser": OWNER, "secondUser": CONTACT})
        for user in (OWNER, CONTACT, STRANGER):
            self.table.put_item({"userId": user, "recordId": "VAULT", "header": {}, "revision": 1, "updatedAt": "t"})
        self.table.put_item({"userId": OWNER, "recordId": "ITEM#11111111-1111-4111-8111-111111111111",
                             "ciphertext": "AAAA", "blobs": ["front"], "revision": 1, "updatedAt": "t"})

    def call(self, user, route, body=None, path=None):
        event = {"routeKey": route, "body": json.dumps(body or {}), "pathParameters": path or {},
                 "requestContext": {"authorizer": {"jwt": {"claims": {"sub": user}}}}}
        result = fn.lambda_handler(event, None)
        return result["statusCode"], json.loads(result["body"])

    def nominate(self, wait=3):
        status, body = self.call(CONTACT, "PUT /vault/emergency/identity", {"publicKey": key_b64()})
        self.assertEqual(status, 200)
        return self.call(OWNER, "PUT /vault/emergency/grant",
                         {"waitDays": wait, "contactFingerprint": body["fingerprint"], "envelope": key_b64(384)})

    def age_request(self, days):
        grant = self.table.items[(OWNER, fn.GRANT_PREFIX + CONTACT)]
        grant["releaseAt"] = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()

    def test_full_flow_releases_only_after_wait(self):
        self.assertEqual(self.nominate()[0], 200)
        self.assertEqual(self.call(CONTACT, "GET /vault/emergency")[1]["asContact"]["status"], "pending")
        self.assertEqual(self.call(CONTACT, "GET /vault/emergency/access")[0], 403)
        status, body = self.call(CONTACT, "POST /vault/emergency/request")
        self.assertEqual((status, body["status"]), (200, "requested"))
        self.lambda_client.invoke.assert_called_once()
        self.assertEqual(json.loads(self.lambda_client.invoke.call_args.kwargs["Payload"])["userId"], OWNER)
        self.assertEqual(self.call(OWNER, "GET /vault/emergency")[1]["asOwner"]["status"], "requested")
        self.assertEqual(self.call(CONTACT, "GET /vault/emergency/access")[0], 403)
        self.age_request(0.01)
        status, body = self.call(CONTACT, "GET /vault/emergency/access")
        self.assertEqual(status, 200)
        self.assertEqual(len(body["items"]), 1)
        self.assertIn("envelope", body)
        status, _ = self.call(CONTACT, "GET /vault/emergency/items/{itemId}/blobs/{side}",
                              path={"itemId": "11111111-1111-4111-8111-111111111111", "side": "front"})
        self.assertEqual(status, 200)
        self.assertTrue(self.s3.generate_presigned_url.call_args.kwargs["Params"]["Key"].startswith(OWNER + "/"))

    def test_owner_decline_stops_release_and_cooldown_applies(self):
        self.nominate()
        self.call(CONTACT, "POST /vault/emergency/request")
        self.assertEqual(self.call(OWNER, "POST /vault/emergency/decline")[0], 200)
        self.assertEqual(self.call(CONTACT, "GET /vault/emergency")[1]["asContact"]["status"], "pending")
        self.assertEqual(self.call(CONTACT, "POST /vault/emergency/request")[0], 429)

    def test_repeat_request_does_not_restart_the_clock(self):
        self.nominate()
        first = self.call(CONTACT, "POST /vault/emergency/request")[1]["releaseAt"]
        self.assertEqual(self.call(CONTACT, "POST /vault/emergency/request")[1]["releaseAt"], first)

    def test_revoke_and_disconnect_close_access(self):
        self.nominate()
        self.call(CONTACT, "POST /vault/emergency/request")
        self.age_request(1)
        self.assertEqual(self.call(CONTACT, "GET /vault/emergency/access")[0], 200)
        self.connections.items[("FAMILY#fam",)]["supersededBy"] = "other"
        self.assertEqual(self.call(CONTACT, "GET /vault/emergency/access")[0], 403)
        del self.connections.items[("FAMILY#fam",)]["supersededBy"]
        self.call(OWNER, "DELETE /vault/emergency/grant")
        self.assertEqual(self.call(CONTACT, "GET /vault/emergency/access")[0], 403)

    def test_changed_contact_key_makes_grant_stale(self):
        self.nominate()
        self.call(CONTACT, "PUT /vault/emergency/identity", {"publicKey": key_b64()})
        self.assertEqual(self.call(OWNER, "GET /vault/emergency")[1]["asOwner"]["status"], "stale")
        self.assertEqual(self.call(CONTACT, "POST /vault/emergency/request")[0], 409)

    def test_validation(self):
        identity = self.call(CONTACT, "PUT /vault/emergency/identity", {"publicKey": key_b64()})[1]
        bad_wait = {"waitDays": 2, "contactFingerprint": identity["fingerprint"], "envelope": key_b64(384)}
        self.assertEqual(self.call(OWNER, "PUT /vault/emergency/grant", bad_wait)[0], 400)
        wrong_key = {**bad_wait, "waitDays": 7, "contactFingerprint": "0" * 64}
        self.assertEqual(self.call(OWNER, "PUT /vault/emergency/grant", wrong_key)[0], 409)
        self.assertEqual(self.call(STRANGER, "PUT /vault/emergency/grant", {**bad_wait, "waitDays": 7})[0], 409)
        self.assertEqual(self.call(OWNER, "PUT /vault/emergency/identity", {"publicKey": "short"})[0], 400)

    def test_strangers_and_owners_cannot_use_contact_routes(self):
        self.nominate()
        self.assertEqual(self.call(STRANGER, "POST /vault/emergency/request")[0], 404)
        self.assertEqual(self.call(OWNER, "POST /vault/emergency/request")[0], 404)
        self.assertEqual(self.call(STRANGER, "GET /vault/emergency/access")[0], 403)

    def test_reset_vault_removes_emergency_records(self):
        self.nominate()
        self.call(OWNER, "DELETE /vault")
        self.call(CONTACT, "DELETE /vault")
        self.assertFalse([k for k in self.table.items if k[1].startswith("EMERGENCY#")])


if __name__ == "__main__":
    unittest.main()
