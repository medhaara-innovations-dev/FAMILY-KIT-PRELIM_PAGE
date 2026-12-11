"""Private billing metadata for scanner jobs."""

import json
import os
import re
from decimal import Decimal, InvalidOperation

from boto3.dynamodb.conditions import Key

PARTITION = "_admin#scan-usage"
RECORD_ID = re.compile(r"[0-9T:.+Z-]{10,40}#[0-9a-f-]{36}")


def is_admin(claims):
    groups = claims.get("cognito:groups")
    if isinstance(groups, str):
        groups = groups.strip().strip("[]").split(",")
    return isinstance(groups, list) and any(
        isinstance(group, str) and group.strip().strip('"') == "Admin" for group in groups
    )


def cost_usd(models):
    if not models:
        return None
    try:
        rates = json.loads(os.getenv("SCAN_USAGE_RATES_USD", "{}"))
        total = Decimal(0)
        for model in models:
            if model["missingUsage"]:
                return None
            rate = rates[f'{model["provider"]}/{model["model"]}']
            input_rate = Decimal(str(rate["input"]))
            output_rate = Decimal(str(rate["output"]))
            if any(not value.is_finite() or value < 0 for value in (input_rate, output_rate)):
                return None
            total += (model["inputTokens"] * input_rate + model["outputTokens"] * output_rate) / 1_000_000
        return str(total)
    except (KeyError, TypeError, ValueError, InvalidOperation):
        return None


def start(table, item, run):
    record_id = f'{run["startedAt"]}#{run["runId"]}'
    table.put_item(Item={
        "userId": PARTITION,
        "documentId": record_id,
        "fileName": item["fileName"],
        "startedAt": run["startedAt"],
        "status": "SCANNING",
        "models": [],
        "estimatedCostUsd": None,
    })
    return record_id


def finish(table, record_id, models, status):
    table.update_item(
        Key={"userId": PARTITION, "documentId": record_id},
        UpdateExpression="SET #status = :status, models = :models, estimatedCostUsd = :cost",
        ConditionExpression="attribute_exists(documentId)",
        ExpressionAttributeNames={"#status": "status"},
        ExpressionAttributeValues={":status": status, ":models": models, ":cost": cost_usd(models)},
    )


def list_records(table, cursor):
    options = {"KeyConditionExpression": Key("userId").eq(PARTITION), "ScanIndexForward": False,
               "Limit": 50, "ConsistentRead": True}
    if cursor:
        options["ExclusiveStartKey"] = {"userId": PARTITION, "documentId": cursor}
    result = table.query(**options)
    records = [{**{key: row[key] for key in ("fileName", "startedAt", "status", "estimatedCostUsd")},
                "id": row["documentId"], "models": [
                    {**model, "inputTokens": int(model["inputTokens"]), "outputTokens": int(model["outputTokens"])}
                    for model in row["models"]
                ]} for row in result["Items"]]
    return {"records": records, "nextCursor": result.get("LastEvaluatedKey", {}).get("documentId")}


def delete_record(table, record_id):
    table.delete_item(Key={"userId": PARTITION, "documentId": record_id})
