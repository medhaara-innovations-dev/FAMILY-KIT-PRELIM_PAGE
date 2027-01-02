import json
import logging
import os
import uuid
from calendar import monthrange
from datetime import date, datetime, time, timezone

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

table = boto3.resource("dynamodb").Table(os.environ["EVENTS_TABLE_NAME"])
logger = logging.getLogger(__name__)
CATEGORIES = {"Personal", "Work", "Health", "Birthday", "Anniversary", "Festival", "Family", "Insurance",
              "Bills", "Documents", "Notes", "Education", "Home"}
# Older app versions do not send these, so an update keeps the saved value.
OPTIONAL_FIELDS = ("familyEvent", "weekdays", "repeatUntil", "reminderDays", "memberId", "memberName", "noteId")


def respond(status, body):
    return {"statusCode": status, "headers": {"Content-Type": "application/json"}, "body": json.dumps(body)}


def text(body, field, limit, default=""):
    value = body.get(field, default)
    if not isinstance(value, str) or len(value.strip()) > limit:
        raise ValueError(f"Invalid {field}.")
    return value.strip()


def iso_date(value):
    parsed = date.fromisoformat(value)
    if parsed.isoformat() != value:
        raise ValueError("Use a valid date.")
    return parsed


def clock(value):
    if len(value) != 5 or time.fromisoformat(value).strftime("%H:%M") != value:
        raise ValueError("Use a valid time.")
    return value


def clean(body):
    if not isinstance(body, dict):
        raise ValueError("Invalid event.")
    title = text(body, "title", 120)
    start = text(body, "startDate", 10)
    end = text(body, "endDate", 10, start) or start
    iso_date(start)
    iso_date(end)
    family_event = body.get("familyEvent", False)
    if type(family_event) is not bool:
        raise ValueError("Invalid Family event setting.")
    all_day = body.get("allDay", False)
    if type(all_day) is not bool:
        raise ValueError("Invalid all-day setting.")
    start_time = "" if all_day else clock(text(body, "startTime", 5, "09:00"))
    end_time = "" if all_day else clock(text(body, "endTime", 5, start_time))
    if (end, end_time) < (start, start_time):
        raise ValueError("End must be on or after the start.")
    reminder = text(body, "reminderTime", 5)
    if reminder:
        clock(reminder)
    recurrence = text(body, "recurrence", 12, "none")
    kind = text(body, "kind", 12, "special")
    category = text(body, "category", 20, "Personal")
    if (not title or recurrence not in {"none", "daily", "weekly", "monthly", "yearly"}
            or kind not in {"special", "reminder", "schedule", "note"} or category not in CATEGORIES):
        raise ValueError("Enter a title and select valid event options.")
    if kind in {"schedule", "note"} and start != end:
        raise ValueError("A schedule or note reminder starts and ends on the same day.")
    note_id = text(body, "noteId", 100)
    if kind == "note" and (not note_id or not reminder or recurrence != "none" or family_event):
        raise ValueError("A note reminder is private and needs its note and a time.")
    # Days of the week as digits, Sunday = 0, for example "135".
    weekdays = text(body, "weekdays", 7) if recurrence == "weekly" else ""
    if recurrence == "weekly" and (not weekdays or set(weekdays) - set("0123456") or len(set(weekdays)) != len(weekdays)):
        raise ValueError("Select the days of the week.")
    until = text(body, "repeatUntil", 10) if recurrence != "none" else ""
    if until and iso_date(until) < iso_date(start):
        raise ValueError("The last day must be on or after the start.")
    reminder_days = text(body, "reminderDays", 1) if reminder else ""
    if reminder_days not in {"", "1", "2", "3", "7"}:
        raise ValueError("Invalid reminder days.")
    return {
        "title": title, "startDate": start, "endDate": end, "startTime": start_time,
        "endTime": end_time, "allDay": all_day, "reminderTime": reminder,
        "recurrence": recurrence, "kind": kind, "category": category,
        "notes": text(body, "notes", 2000),
        "familyEvent": family_event, "weekdays": "".join(sorted(weekdays)), "repeatUntil": until,
        "reminderDays": reminder_days,
        "memberId": text(body, "memberId", 100), "memberName": text(body, "memberName", 120),
        "noteId": note_id,
    }


def public(item):
    return {key: value for key, value in item.items() if key != "userId"}


def is_occurrence(original, selected):
    first = iso_date(original["startDate"])
    until = original.get("repeatUntil")
    if selected < first or until and selected > iso_date(until):
        return False
    if original["recurrence"] == "daily":
        return True
    if original["recurrence"] == "weekly":
        return str(selected.isoweekday() % 7) in original.get("weekdays", "")
    if original["recurrence"] == "yearly" and selected.month != first.month:
        return False
    # A date the month does not have, such as 29 February, falls on its last day.
    return original["recurrence"] in {"monthly", "yearly"} and selected.day == min(first.day, monthrange(selected.year, selected.month)[1])


def lambda_handler(event, context):
    request = event.get("requestContext") or {}
    user = ((request.get("authorizer") or {}).get("jwt") or {}).get("claims", {}).get("sub")
    if not user:
        return respond(401, {"message": "Sign in to access events."})
    method = (request.get("http") or {}).get("method")
    params = event.get("pathParameters") or {}
    event_id = params.get("eventId")
    occurrence = params.get("occurrenceDate")
    key = {"userId": user, "eventId": event_id}
    exists = "attribute_exists(userId) AND attribute_exists(eventId)"
    try:
        if method == "GET" and not event_id:
            query = {"KeyConditionExpression": Key("userId").eq(user)}
            items = []
            while True:
                page = table.query(**query)
                items.extend(public(item) for item in page.get("Items", []))
                if not page.get("LastEvaluatedKey"):
                    return respond(200, {"events": items})
                query["ExclusiveStartKey"] = page["LastEvaluatedKey"]

        if method == "POST" and not event_id:
            fields = clean(json.loads(event.get("body") or "{}"))
            item = {**fields, "userId": user, "eventId": str(uuid.uuid4()), "exceptions": {}}
            table.put_item(Item=item, ConditionExpression="attribute_not_exists(eventId)")
            return respond(201, {"event": public(item)})

        if occurrence and method in {"PUT", "DELETE"}:
            original = table.get_item(Key=key, ConsistentRead=True).get("Item")
            if not original:
                return respond(404, {"message": "Event not found."})
            selected = iso_date(occurrence)
            if not is_occurrence(original, selected):
                raise ValueError("Select a valid recurring occurrence.")
            body = json.loads(event.get("body") or "{}") if method == "PUT" else {}
            if isinstance(body, dict) and set(body) == {"completed"}:
                if type(body["completed"]) is not bool or original.get("exceptions", {}).get(occurrence, {}).get("cancelled"):
                    raise ValueError("Invalid completion.")
                names = {"#recurrence": "recurrence", "#start": "startDate"}
                values = {":repeat": original["recurrence"], ":start": original["startDate"]}
                if "completedOccurrences" not in original:
                    names["#completed"] = "completedOccurrences"
                    values[":initial"] = {occurrence: True} if body["completed"] else {}
                    expression = "SET #completed = :initial"
                    guard = " AND attribute_not_exists(#completed)"
                else:
                    names.update({"#completed": "completedOccurrences", "#date": occurrence})
                    expression = "REMOVE #completed.#date"
                    if body["completed"]:
                        values[":done"] = True
                        expression = "SET #completed.#date = :done"
                    guard = " AND attribute_exists(#completed)"
                result = table.update_item(Key=key, UpdateExpression=expression,
                    ConditionExpression=exists + " AND #recurrence = :repeat AND #start = :start" + guard,
                    ExpressionAttributeNames=names, ExpressionAttributeValues=values, ReturnValues="ALL_NEW")
                return respond(200, {"event": public(result["Attributes"])})
            changed = {"cancelled": True}
            if method == "PUT":
                # One occurrence never repeats by itself; sharing, repeat and member belong to the series.
                changed = clean({**body, "recurrence": "none"} if isinstance(body, dict) else body)
                for field in ("familyEvent", "weekdays", "repeatUntil", "memberId", "memberName", "noteId"):
                    changed.pop(field)
            result = table.update_item(
                Key=key, UpdateExpression="SET #exceptions.#occurrence = :value",
                ConditionExpression=exists + " AND #recurrence = :repeat AND #start = :start",
                ExpressionAttributeNames={"#exceptions": "exceptions", "#occurrence": occurrence,
                                          "#recurrence": "recurrence", "#start": "startDate"},
                ExpressionAttributeValues={":value": changed, ":repeat": original["recurrence"], ":start": original["startDate"]},
                ReturnValues="ALL_NEW",
            )
            return respond(200, {"event": public(result["Attributes"])})

        if event_id and method == "PUT":
            body = json.loads(event.get("body") or "{}")
            if isinstance(body, dict) and set(body) == {"completed"}:
                if type(body["completed"]) is not bool:
                    raise ValueError("Invalid completion.")
                result = table.update_item(Key=key, UpdateExpression="SET #completed = :done",
                    ConditionExpression=exists + " AND #recurrence = :none",
                    ExpressionAttributeNames={"#completed": "completed", "#recurrence": "recurrence"},
                    ExpressionAttributeValues={":done": body["completed"], ":none": "none"}, ReturnValues="ALL_NEW")
                return respond(200, {"event": public(result["Attributes"])})
            fields = clean(body)
            for field in OPTIONAL_FIELDS:
                if field not in body:
                    fields.pop(field)
            current = table.get_item(Key=key, ConsistentRead=True).get("Item")
            if not current:
                return respond(404, {"message": "Event not found."})
            if (current["startDate"], current["recurrence"]) != (fields["startDate"], fields["recurrence"]):
                fields["exceptions"] = {}
                fields["completedOccurrences"] = {}
                fields["completed"] = False
            elif "weekdays" in fields and current.get("weekdays", "") != fields["weekdays"]:
                # Keep the done history, but drop single-day edits that may no longer be on a chosen day.
                fields["exceptions"] = {}
            names = {f"#f{i}": field for i, field in enumerate(fields)}
            values = {f":v{i}": value for i, value in enumerate(fields.values())}
            expression = ", ".join(f"#f{i} = :v{i}" for i in range(len(fields)))
            result = table.update_item(
                Key=key, UpdateExpression=f"SET {expression}", ConditionExpression=exists,
                ExpressionAttributeNames=names, ExpressionAttributeValues=values, ReturnValues="ALL_NEW",
            )
            return respond(200, {"event": public(result["Attributes"])})

        if event_id and method == "DELETE":
            table.delete_item(Key=key, ConditionExpression=exists)
            return respond(200, {"deleted": True})

        return respond(405, {"message": "Method unavailable."})
    except (ValueError, TypeError):
        return respond(400, {"message": "Check the event title, dates, times, and options."})
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return respond(409 if occurrence else 404, {"message": "The event changed or is unavailable."})
        logger.error("Events data request failed: %s", error.response.get("Error", {}).get("Code"))
        return respond(500, {"message": "Unable to process the event."})
