"""Offline tests for the Secure Vault Lambda. No AWS calls.

Run from backend/FamilyKit-Vault:  python -m unittest discover -s tests
"""
import base64
import json
import os
import sys
import unittest
import uuid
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


def failed():
    return ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "op")


class FakeTable:
    def __init__(self):
        self.items = {}

    def _key(self, key):
        return key["userId"], key["recordId"]

    def get_item(self, Key, **_):
        item = self.items.get(self._key(Key))
        return {"Item": json.loads(json.dumps(item), parse_int=Decimal)} if item else {}

    def put_item(self, Item, ConditionExpression=None):
        if ConditionExpression and self._key(Item) in self.items:
            raise failed()
        self.items[self._key(Item)] = json.loads(json.dumps(Item))

    def update_item(self, Key, ExpressionAttributeValues, UpdateExpression="", **_):
        item = self.items.get(self._key(Key))
        values = ExpressionAttributeValues
        if not item or item["revision"] != values[":expected"]:
            raise failed()
        if ":h" in values:
            item["header"] = values[":h"]
        if ":c" in values:
            item["ciphertext"], item["blobs"] = values[":c"], values[":b"]
        for name in ("kind", "memberId"):
            if f":{name}" in values:
                item[name] = values[f":{name}"]
        if " REMOVE " in UpdateExpression:
            for name in UpdateExpression.split(" REMOVE ", 1)[1].split(", "):
                item.pop(name.strip(), None)
        item["revision"], item["updatedAt"] = values[":next"], values[":t"]

    def delete_item(self, Key):
        self.items.pop(self._key(Key), None)

    def query(self, ExpressionAttributeValues, **_):
        user, prefix = ExpressionAttributeValues[":u"], ExpressionAttributeValues[":p"]
        return {"Items": [json.loads(json.dumps(v), parse_int=Decimal) for (u, r), v in self.items.items()
                          if u == user and r.startswith(prefix)]}


def b64(n):
    return base64.b64encode(os.urandom(n)).decode()


def header():
    return {"version": 1, "kdf": {"name": "PBKDF2-SHA256", "iterations": 600000, "salt": b64(16)},
            "passphrase": {"iv": b64(12), "key": b64(48)},
            "recovery": {"salt": b64(16), "iv": b64(12), "key": b64(48)}}


class VaultTests(unittest.TestCase):
    def setUp(self):
        self.table, self.s3 = FakeTable(), MagicMock()
        self.s3.generate_presigned_post.return_value = {"url": "https://u", "fields": {"key": "k"}}
        self.s3.generate_presigned_url.return_value = "https://signed"
        for name, value in (("table", self.table), ("s3", self.s3)):
            patcher = patch.object(fn, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def call(self, route, user="alice", body=None, **params):
        event = {"routeKey": route, "pathParameters": params or None,
                 "requestContext": {"authorizer": {"jwt": {"claims": {"sub": user}}} if user else {}}}
        if body is not None:
            event["body"] = json.dumps(body)
        response = fn.lambda_handler(event, None)
        return response["statusCode"], json.loads(response["body"])

    def create(self, user="alice"):
        h = header()
        status, body = self.call("PUT /vault", user, {"header": h})
        self.assertEqual(status, 200)
        return h

    def test_card_labels_are_stored_returned_and_removed(self):
        self.create()
        iid = str(uuid.uuid4())
        route = "PUT /vault/items/{itemId}"
        body = {"ciphertext": b64(40), "blobs": [], "kind": "card", "memberId": "PROFILE#SELF"}
        self.assertEqual(self.call(route, body=body, itemId=iid)[0], 200)
        item = self.call("GET /vault/items")[1]["items"][0]
        self.assertEqual((item["kind"], item["memberId"]), ("card", "PROFILE#SELF"))
        status, saved = self.call(route, body={**body, "memberId": "member-2", "expectedRevision": 1}, itemId=iid)
        self.assertEqual((status, self.call("GET /vault/items")[1]["items"][0]["memberId"]), (200, "member-2"))
        # Saving without labels (for example a password) removes them.
        self.call(route, body={"ciphertext": b64(40), "blobs": [], "expectedRevision": saved["revision"]}, itemId=iid)
        item = self.call("GET /vault/items")[1]["items"][0]
        self.assertNotIn("kind", item)
        self.assertNotIn("memberId", item)

    def test_rejects_unknown_labels(self):
        self.create()
        route = "PUT /vault/items/{itemId}"
        for labels in ({"kind": "password"}, {"memberId": "PROFILE#SELF"},
                       {"kind": "card", "memberId": "bad owner!"}, {"kind": "card", "memberId": 5}):
            with self.subTest(labels=labels):
                body = {"ciphertext": b64(40), "blobs": [], **labels}
                self.assertEqual(self.call(route, body=body, itemId=str(uuid.uuid4()))[0], 400)

    def test_requires_sign_in(self):
        self.assertEqual(self.call("GET /vault", user=None)[0], 401)

    def test_create_and_read_vault_header(self):
        self.assertEqual(self.call("GET /vault")[0], 404)
        h = self.create()
        status, body = self.call("GET /vault")
        self.assertEqual((status, body["header"], body["revision"]), (200, h, 1))
        json.dumps(body)  # Decimal values are converted

    def test_cannot_create_twice(self):
        self.create()
        self.assertEqual(self.call("PUT /vault", body={"header": header()})[0], 409)

    def test_rejects_malformed_header(self):
        bad = header()
        bad["kdf"]["iterations"] = 10
        self.assertEqual(self.call("PUT /vault", body={"header": bad})[0], 400)
        bad = header()
        bad["passphrase"]["key"] = "not base64!"
        self.assertEqual(self.call("PUT /vault", body={"header": bad})[0], 400)

    def test_passphrase_change_keeps_recovery_and_checks_revision(self):
        h = self.create()
        changed = {**header(), "recovery": h["recovery"]}
        self.assertEqual(self.call("PUT /vault", body={"header": changed, "expectedRevision": 1})[0], 200)
        self.assertEqual(self.call("PUT /vault", body={"header": changed, "expectedRevision": 1})[0], 409)
        swapped = header()
        self.assertEqual(self.call("PUT /vault", body={"header": swapped, "expectedRevision": 2})[0], 400)

    def test_items_are_private_to_their_owner(self):
        self.create("alice")
        self.create("bob")
        iid = str(uuid.uuid4())
        self.assertEqual(self.call("PUT /vault/items/{itemId}", "alice", {"ciphertext": b64(64)}, itemId=iid)[0], 200)
        self.assertEqual(len(self.call("GET /vault/items", "alice")[1]["items"]), 1)
        self.assertEqual(self.call("GET /vault/items", "bob")[1]["items"], [])
        # Bob cannot read Alice's image even with her item id.
        self.assertEqual(self.call("GET /vault/items/{itemId}/blobs/{side}", "bob", itemId=iid, side="front")[0], 404)

    def test_item_update_uses_revision(self):
        self.create()
        iid = str(uuid.uuid4())
        self.call("PUT /vault/items/{itemId}", body={"ciphertext": b64(64)}, itemId=iid)
        self.assertEqual(self.call("PUT /vault/items/{itemId}", body={"ciphertext": b64(64), "expectedRevision": 1}, itemId=iid)[0], 200)
        self.assertEqual(self.call("PUT /vault/items/{itemId}", body={"ciphertext": b64(64), "expectedRevision": 1}, itemId=iid)[0], 409)

    def test_item_validation(self):
        self.create()
        iid = str(uuid.uuid4())
        self.assertEqual(self.call("PUT /vault/items/{itemId}", body={"ciphertext": b64(64)}, itemId="../x")[0], 400)
        self.assertEqual(self.call("PUT /vault/items/{itemId}", body={"ciphertext": b64(10)}, itemId=iid)[0], 400)
        self.assertEqual(self.call("PUT /vault/items/{itemId}", body={"ciphertext": b64(60 * 1024)}, itemId=iid)[0], 400)
        self.assertEqual(self.call("PUT /vault/items/{itemId}", body={"ciphertext": b64(64), "blobs": ["side"]}, itemId=iid)[0], 400)

    def test_items_need_a_vault(self):
        self.assertEqual(self.call("PUT /vault/items/{itemId}", body={"ciphertext": b64(64)}, itemId=str(uuid.uuid4()))[0], 404)

    def test_upload_is_scoped_and_size_limited(self):
        self.create()
        iid = str(uuid.uuid4())
        status, _ = self.call("POST /vault/items/{itemId}/blobs", body={"side": "front"}, itemId=iid)
        self.assertEqual(status, 200)
        kwargs = self.s3.generate_presigned_post.call_args.kwargs
        self.assertEqual(kwargs["Key"], f"alice/{iid}/front")
        self.assertIn(["content-length-range", 29, fn.MAX_BLOB_BYTES], kwargs["Conditions"])
        self.assertEqual(self.call("POST /vault/items/{itemId}/blobs", body={"side": "cvv"}, itemId=iid)[0], 400)

    def test_download_only_for_recorded_images(self):
        self.create()
        iid = str(uuid.uuid4())
        self.call("PUT /vault/items/{itemId}", body={"ciphertext": b64(64), "blobs": ["front"]}, itemId=iid)
        self.assertEqual(self.call("GET /vault/items/{itemId}/blobs/{side}", itemId=iid, side="front")[0], 200)
        self.assertEqual(self.call("GET /vault/items/{itemId}/blobs/{side}", itemId=iid, side="back")[0], 404)

    def test_removing_an_image_deletes_it(self):
        self.create()
        iid = str(uuid.uuid4())
        self.call("PUT /vault/items/{itemId}", body={"ciphertext": b64(64), "blobs": ["front", "back"]}, itemId=iid)
        self.s3.delete_objects.reset_mock()
        self.call("PUT /vault/items/{itemId}", body={"ciphertext": b64(64), "blobs": ["front"], "expectedRevision": 1}, itemId=iid)
        deleted = self.s3.delete_objects.call_args.kwargs["Delete"]["Objects"]
        self.assertEqual(deleted, [{"Key": f"alice/{iid}/back"}])

    def test_reset_deletes_everything(self):
        self.create()
        for _ in range(2):
            self.call("PUT /vault/items/{itemId}", body={"ciphertext": b64(64)}, itemId=str(uuid.uuid4()))
        self.assertEqual(self.call("DELETE /vault")[0], 200)
        self.assertEqual(self.table.items, {})
        self.assertEqual(self.s3.delete_objects.call_count, 2)

    def test_errors_do_not_leak_content(self):
        self.create()
        with patch.object(fn, "list_items", side_effect=RuntimeError("secret 4111")), \
                patch("builtins.print") as printed:
            status, body = self.call("GET /vault/items")
        self.assertEqual(status, 500)
        self.assertNotIn("4111", json.dumps(body) + str(printed.call_args))


if __name__ == "__main__":
    unittest.main()
