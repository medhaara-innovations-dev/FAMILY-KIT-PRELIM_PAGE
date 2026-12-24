"""The scanner reads the Google key from Secrets Manager when configured."""
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import extraction_provider


class GoogleCredentialSourceTests(unittest.TestCase):
    def test_secret_takes_precedence_over_env(self):
        client = MagicMock()
        client.get_secret_value.return_value = {"SecretString": '{"from": "secret"}'}
        env = {"GOOGLE_SERVICE_ACCOUNT_SECRET_ID": "familykit/x", "GOOGLE_SERVICE_ACCOUNT_JSON": '{"from": "env"}'}
        with patch.dict(os.environ, env), patch("boto3.client", return_value=client) as make:
            self.assertEqual(extraction_provider.google_service_account_json(), '{"from": "secret"}')
        make.assert_called_once_with("secretsmanager")
        client.get_secret_value.assert_called_once_with(SecretId="familykit/x")

    def test_legacy_env_used_when_no_secret_configured(self):
        with patch.dict(os.environ, {"GOOGLE_SERVICE_ACCOUNT_JSON": '{"from": "env"}'}, clear=False):
            os.environ.pop("GOOGLE_SERVICE_ACCOUNT_SECRET_ID", None)
            self.assertEqual(extraction_provider.google_service_account_json(), '{"from": "env"}')


if __name__ == "__main__":
    unittest.main()
