import ast
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4


class Conflict(Exception):
    pass


class SharedOriginalTests(unittest.TestCase):
    def setUp(self):
        self.rows = {}
        self.source = {"fileSha256": "a" * 64, "scanStatus": "QUEUED"}
        source = Path(__file__).resolve().parents[1] / "src" / "lambda_function.py"
        tree = ast.parse(source.read_text(encoding="utf-8"))
        names = {"key_for", "blob_key", "store_shared_original", "release_blob"}
        module = ast.Module(body=[node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in names], type_ignores=[])
        self.scope = {"InvalidRequest": ValueError, "record": self.record, "scanner_transaction": self.transaction,
                      "transaction_client": SimpleNamespace(exceptions=SimpleNamespace(TransactionCanceledException=Conflict))}
        exec(compile(module, str(source), "exec"), self.scope)

    def record(self, key):
        return deepcopy(self.rows.get((key["userId"], key["documentId"])))

    def transaction(self, *actions):
        rows = deepcopy(self.rows)
        for action, args in actions:
            key = args.get("Item") or args["Key"]
            index = (key["userId"], key["documentId"])
            current = rows.get(index)
            condition = args["ConditionExpression"]
            if condition == "attribute_not_exists(documentId)":
                if current:
                    raise Conflict()
            else:
                values = args["ExpressionAttributeValues"]
                if not current or current["objectKey"] != values[":object"] or current["refCount"] != values[":count"]:
                    raise Conflict()
            if action == "Put":
                rows[index] = deepcopy(args["Item"])
            else:
                del rows[index]
        self.rows = rows

    def save(self, owner, doc, checksum=None):
        item = {**self.source, "userId": owner, "documentId": doc, "objectKey": f"documents/{owner}/{doc}"}
        if checksum:
            item["fileSha256"] = checksum
        return self.scope["store_shared_original"](item)

    def test_exact_copy_and_last_reference(self):
        a = self.save("owner-a", "one")
        b = self.save("owner-b", "two")
        self.assertEqual(a["objectKey"], b["objectKey"])
        self.assertEqual(b["unusedObjectKey"], "documents/owner-b/two")
        self.assertEqual(b, self.save("owner-b", "two"))
        key = self.scope["blob_key"](a["blobHash"])
        self.assertEqual(self.record(key)["refCount"], 2)
        actions, cleanup = self.scope["release_blob"](a)
        self.assertEqual(cleanup, [])
        self.transaction(*actions)
        actions, cleanup = self.scope["release_blob"](b)
        self.assertEqual(cleanup, [a["objectKey"]])
        self.transaction(*actions)
        self.assertIsNone(self.record(key))
        c = self.save("owner-c", "three")
        self.assertNotEqual(c["objectKey"], a["objectKey"])

    def test_different_bytes_keep_distinct_objects(self):
        a = self.save("owner-a", "one")
        b = self.save("owner-b", "two", "b" * 64)
        self.assertNotEqual(a["objectKey"], b["objectKey"])
        self.assertNotIn("unusedObjectKey", b)

    def test_legacy_original_remains_independent(self):
        actions, cleanup = self.scope["release_blob"]({"objectKey": "documents/owner/legacy"})
        self.assertEqual(actions, [])
        self.assertEqual(cleanup, ["documents/owner/legacy"])

    def test_real_finalize_and_delete_handlers_with_two_owners(self):
        from local_scanner import Storage, fixture, scanner

        class MultiOwnerStorage(Storage):
            def index(self, key):
                return key["userId"], key["documentId"]

        storage = MultiOwnerStorage()
        code = scanner(storage)
        users = [str(uuid4()), str(uuid4())]
        ids = [str(uuid4()), str(uuid4())]
        content = fixture("pan")
        def event(route, owner, doc):
            return {"routeKey": route, "pathParameters": {"documentId": doc},
                    "requestContext": {"authorizer": {"jwt": {"claims": {"sub": owner, "token_use": "access"}}}}}

        with patch.dict("os.environ", {"SHARED_SCAN_STORAGE": "1"}):
            for owner, doc in zip(users, ids):
                storage.put_object(Key=f"uploads/{owner}/{doc}", Body=content, ContentType="application/pdf")
                code["finalize"]({"userId": owner, "documentId": doc},
                                 {"mime": "application/pdf", "fileName": "pan.pdf", "memberId": "PROFILE#SELF"})
            originals = [storage.rows[(owner, doc)]["objectKey"] for owner, doc in zip(users, ids)]
            self.assertEqual(originals[0], originals[1])
            self.assertEqual(len([key for key in storage.files if key.startswith("documents/")]), 1)
            self.assertEqual(code["api"](event("DELETE /scans/{documentId}", users[0], ids[0]))["statusCode"], 200)
            self.assertIn(originals[0], storage.files)
            self.assertEqual(code["api"](event("GET /scans/{documentId}/original", users[1], ids[1]))["statusCode"], 200)
            self.assertEqual(code["api"](event("DELETE /scans/{documentId}", users[1], ids[1]))["statusCode"], 200)
            self.assertNotIn(originals[0], storage.files)


if __name__ == "__main__":
    unittest.main()
