"""Deploy the verified scanner and connection changes only in Mumbai."""
import io
from pathlib import Path
import subprocess
from urllib.request import urlopen
import zipfile

import boto3

ACCOUNT = "675396683164"
REGION = "ap-south-1"
ROOT = Path(__file__).resolve().parents[1]
FUNCTIONS = [
    ("familykit-mumbai-connections", "backend/FamilyKit-Connections/dependent_sharing.py", "dependent_sharing.py"),
    ("familykit-mumbai-scanner", "backend/FamilyKit-DocumentScanner/src/lambda_function.py", "lambda_function.py"),
]


def normalized(data):
    return data.replace(b"\r\n", b"\n")


def main():
    session = boto3.Session(profile_name="familykit-mumbai", region_name=REGION)
    assert session.client("sts").get_caller_identity()["Account"] == ACCOUNT
    client = session.client("lambda")
    prepared = []
    for name, source, entry in FUNCTIONS:
        function = client.get_function(FunctionName=name)
        config = function["Configuration"]
        assert config["FunctionArn"] == f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{name}"
        assert config["State"] == "Active" and config["LastUpdateStatus"] == "Successful"
        baseline = subprocess.check_output(["git", "show", f"HEAD:{source}"], cwd=ROOT)
        local = (ROOT / source).read_bytes()
        with urlopen(function["Code"]["Location"], timeout=30) as stream:
            original = stream.read()
        with zipfile.ZipFile(io.BytesIO(original)) as archive:
            live = archive.read(entry)
            if normalized(live) == normalized(local):
                prepared.append((name, config, None))
                continue
            if normalized(live) != normalized(baseline):
                raise RuntimeError(f"Live {name} differs from both the committed and local sources.")
            output = io.BytesIO()
            with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as updated:
                for info in archive.infolist():
                    updated.writestr(info, local if info.filename == entry else archive.read(info.filename))
            prepared.append((name, config, output.getvalue()))
    # Shared-document authorization must understand the reference format before enabling scanner reuse.
    for name, original, package in prepared:
        current = client.get_function_configuration(FunctionName=name)
        assert current["RevisionId"] == original["RevisionId"]
        if package:
            result = client.update_function_code(FunctionName=name, ZipFile=package, RevisionId=current["RevisionId"])
            client.get_waiter("function_updated_v2").wait(FunctionName=name)
            current = client.get_function_configuration(FunctionName=name)
            assert current["CodeSha256"] == result["CodeSha256"] and current["LastUpdateStatus"] == "Successful"
        print(f"{name}: code verified", flush=True)

    name = FUNCTIONS[-1][0]
    current = client.get_function_configuration(FunctionName=name)
    variables = current["Environment"]["Variables"]
    if variables.get("SHARED_SCAN_STORAGE") != "1":
        client.update_function_configuration(FunctionName=name, RevisionId=current["RevisionId"],
                                             Environment={"Variables": {**variables, "SHARED_SCAN_STORAGE": "1"}})
        client.get_waiter("function_updated_v2").wait(FunctionName=name)
    final = client.get_function_configuration(FunctionName=name)
    assert final["Environment"]["Variables"]["SHARED_SCAN_STORAGE"] == "1"
    assert final["LastUpdateStatus"] == "Successful"
    print("Exact-copy scanner storage enabled in Mumbai.", flush=True)


if __name__ == "__main__":
    main()
