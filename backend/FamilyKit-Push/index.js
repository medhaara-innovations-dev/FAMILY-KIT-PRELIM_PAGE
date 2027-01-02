import { randomBytes } from "node:crypto";
import webpush from "web-push";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, DeleteCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { hash, validEndpoint, validSubscription, validTopics, validReminderId, dueMessages, changes } from "./delivery.js";
import { snoozeUntil } from "./reminders.js";

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const TableName = process.env.PUSH_TABLE;
const eventsTable = process.env.EVENTS_TABLE || "FamilyKit-Events";
const scansTable = process.env.SCANS_TABLE || "FamilyKit-DocumentScanner";
const connectionsTable = process.env.CONNECTIONS_TABLE || "FamilyKit-Connections";
const conflict = e => e.name === "ConditionalCheckFailedException";
function projection(fields) {
  if (!fields) return {};
  const names = Object.fromEntries(fields.split(", ").map((name,i) => ["#f"+i, name]));
  return { ProjectionExpression: Object.keys(names).join(", "), ExpressionAttributeNames: names };
}
const deviceKey = endpoint => ({ pk: "DEVICES", sk: hash(endpoint) });
const get = async (Key, table = TableName, ProjectionExpression) =>
  (await db.send(new GetCommand({ TableName: table, Key, ConsistentRead: true, ...projection(ProjectionExpression) }))).Item;

async function* pages(table, field, value, fields, familyOnly = false) {
  let ExclusiveStartKey;
  do {
    const result = await db.send(new QueryCommand({
      TableName: table, ConsistentRead: true, ExclusiveStartKey,
      KeyConditionExpression: field + " = :key",
      ExpressionAttributeValues: { ":key": value, ...(familyOnly && { ":yes": true }) },
      FilterExpression: familyOnly ? "familyEvent = :yes" : undefined,
      ...projection(fields),
    }));
    yield result.Items;
    ExclusiveStartKey = result.LastEvaluatedKey;
  } while (ExclusiveStartKey);
}

async function records(table, user, projection, familyOnly) {
  const rows = [];
  for await (const page of pages(table, "userId", user, projection, familyOnly)) rows.push(...page);
  return rows;
}

// One signing key per installation, generated once even on concurrent cold starts.
let cachedKeys;
async function keys() {
  if (cachedKeys) return cachedKeys;
  const key = { pk: "CONFIG", sk: "VAPID" };
  let item = await get(key);
  if (!item) {
    item = { ...key, ...webpush.generateVAPIDKeys() };
    try {
      await db.send(new PutCommand({ TableName, Item: item, ConditionExpression: "attribute_not_exists(pk)" }));
    } catch (error) {
      if (!conflict(error)) throw error;
      item = await get(key);
    }
  }
  cachedKeys = { publicKey: item.publicKey, privateKey: item.privateKey, subject: process.env.PUSH_SUBJECT };
  return cachedKeys;
}

const connection = (pk, projection) => get({ pk }, connectionsTable, projection);
const fingerprint = values => hash(JSON.stringify(values.sort()));

async function snapshot(user, selected, withEvents, details) {
  const activity = {};
  const events = [];
  const schedule = "eventId, startDate, endDate, startTime, allDay, recurrence, weekdays, repeatUntil, kind, category, familyEvent, completed, completedOccurrences, exceptions";
  const reminders = schedule + ", reminderTime, reminderDays" + (details ? ", title" : "");
  if (withEvents) events.push(...await records(eventsTable, user, reminders));
  if (selected.includes("updates") && process.env.APP_RELEASE) activity.updates = process.env.APP_RELEASE;
  if (selected.includes("scans") || selected.includes("suggestions")) {
    const scans = await records(scansTable, user, "documentId, scanStatus, internalKind, reviewPending");
    if (selected.includes("scans")) activity.scans = scans.filter(row => !row.internalKind && ["READY","FAILED","STALLED","VALIDATION_BLOCKED"].includes(row.scanStatus))
      .map(row => hash(row.documentId + row.scanStatus)).sort();
    if (selected.includes("suggestions")) activity.suggestions = scans.filter(row => !row.internalKind && row.reviewPending &&
      ["READY", "FAILED", "STALLED", "VALIDATION_BLOCKED"].includes(row.scanStatus)).map(row => hash(row.documentId + row.scanStatus)).sort();
  }
  if (selected.some(t => ["family","connections","sharing"].includes(t))) {
    const membership = await connection("USER#" + user, "familyId, connectionFamilyIds");
    const peers = [];
    const grants = [];
    const ids = new Set([membership?.familyId, ...(membership?.connectionFamilyIds || [])]);
    for (const id of ids) {
      if (!id) continue;
      const family = await connection("FAMILY#" + id, "firstUser, secondUser, supersededBy");
      if (!family?.secondUser || family.supersededBy) continue;
      const peer = family.firstUser === user ? family.secondUser : family.secondUser === user ? family.firstUser : null;
      if (!peer || peers.includes(peer)) continue;
      peers.push(peer);
      // The calendar currently exposes one linked family's shared events.
      if (withEvents && peers.length === 1 && selected.includes("family")) {
        const shared = await records(eventsTable, peer, reminders, true);
        events.push(...shared.map(e => ({ ...e, shared: true, eventId: "shared-" + e.eventId })));
      }
      if (!selected.includes("sharing")) continue;
      const index = await connection("DEPENDENT-INDEX#" + user + "#" + peer, "memberIds");
      for (const member of index?.memberIds || []) {
        const grant = await connection(["DEPENDENT",user,peer,member].join("#"),
          "familyKey, documentAccess, documentIds, documentPermissions");
        if (grant?.familyKey === "FAMILY#" + id && grant.documentAccess !== "none") {
          grants.push(hash(JSON.stringify([peer,member,grant.documentAccess,grant.documentIds,grant.documentPermissions])));
        }
      }
    }
    if (selected.includes("connections")) activity.connections = fingerprint(peers);
    if (selected.includes("sharing")) activity.sharing = fingerprint(grants);
  }
  return { events, activity };
}

const response = (statusCode, body) => ({
  statusCode, headers: { "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify(body)
});
const fail = (status, message) => response(status, { message });
const guard = device => ({
  TableName, Key: { pk: device.pk, sk: device.sk }, ConditionExpression: "userId = :user AND versionId = :v",
  ExpressionAttributeValues: { ":user": device.userId, ":v": device.versionId }
});

// Snoozes of all users are under one key, so each scheduled run reads them with one query.
const snoozeKey = (userId, id) => ({ pk: "SNOOZES", sk: userId + "#" + hash(id) });

async function saveSnooze(userId, id, until) {
  await db.send(new PutCommand({ TableName, Item: { ...snoozeKey(userId, id), userId, id, until,
    expiresAt: Math.floor(until / 1000) + 172800 } }));
}

async function userSnoozes(userId) {
  const rows = [];
  let ExclusiveStartKey;
  do {
    const page = await db.send(new QueryCommand({ TableName, ConsistentRead: true, ExclusiveStartKey,
      KeyConditionExpression: "pk = :key AND begins_with(sk, :user)",
      ExpressionAttributeValues: { ":key": "SNOOZES", ":user": userId + "#" } }));
    rows.push(...page.Items);
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return rows.map(({ id, until }) => ({ id, until }));
}

// The button on an alert works without signing in. Its code was sent only to that phone, works once, and can only
// snooze the one reminder it came with. Only a hash of it is stored.
async function snoozeFromAlert(event) {
  let code;
  try { code = JSON.parse(event.body).code; } catch { /* answered below */ }
  const [, device, delivery, secret] = /^([a-f0-9]{64})\.([a-f0-9]{64})\.([\w-]{43})$/.exec(typeof code === "string" ? code : "") || [];
  if (!secret) return fail(400,"Invalid request.");
  const used = () => fail(410,"This alert can no longer be snoozed.");
  let sent;
  try {
    sent = (await db.send(new UpdateCommand({ TableName, Key: { pk: "DELIVERY#" + device, sk: delivery },
      UpdateExpression: "REMOVE snoozeCode", ConditionExpression: "snoozeCode = :code AND expiresAt > :now",
      ExpressionAttributeValues: { ":code": hash(secret), ":now": Math.floor(Date.now() / 1000) }, ReturnValues: "ALL_OLD" }))).Attributes;
  } catch (error) {
    if (conflict(error)) return used();
    throw error;
  }
  // Signing out or turning alerts off removes the phone, and with it this button.
  if ((await get({ pk: "DEVICES", sk: device }))?.userId !== sent.userId) return used();
  const until = snoozeUntil("10m", new Date());
  await saveSnooze(sent.userId, sent.reminder, until);
  return response(200, { until });
}

async function deliver(device, { id, once, ...message }) {
  const time = Date.now();
  const Key = { pk: "DELIVERY#" + device.sk, sk: once || message.tag };
  const secret = id && randomBytes(32).toString("base64url");
  if (secret) message.snooze = [device.sk, Key.sk, secret].join(".");
  try {
    await db.send(new PutCommand({ TableName, Item: { ...Key, expiresAt: Math.floor(time / 1000) + 172800,
      ...(secret && { userId: device.userId, reminder: id, snoozeCode: hash(secret) }) },
      ConditionExpression: "attribute_not_exists(pk) OR expiresAt < :now",
      ExpressionAttributeValues: { ":now": Math.floor(time / 1000) } }));
  } catch (error) {
    if (conflict(error)) return;
    throw error;
  }
  try {
    const current = await get({ pk: device.pk, sk: device.sk });
    if (current?.versionId !== device.versionId || current.userId !== device.userId) return;
    await webpush.sendNotification(current.subscription, JSON.stringify(message), {
      vapidDetails: await keys(), TTL: 3600, timeout: 6000, urgency: "high", topic: message.tag.slice(0,32)
    });
  } catch (error) {
    if ([404,410].includes(error.statusCode)) {
      await db.send(new DeleteCommand(guard(device)));
      return "expired";
    }
    await db.send(new DeleteCommand({ TableName, Key }));
    throw error;
  }
}

async function api(event) {
  const userId = event.requestContext?.authorizer?.jwt?.claims?.sub;
  if (!userId) return fail(401, "Please sign in again.");
  if (event.routeKey !== "POST /notifications/push") return fail(404,"Unknown route.");
  let body;
  try { body = JSON.parse(event.body); } catch { return fail(400,"Invalid request."); }
  const { action, subscription, topics, details, endpoint = subscription?.endpoint } = body || {};
  if (action === "snoozes") return response(200, { snoozes: await userSnoozes(userId) });
  if (action === "snooze" || action === "unsnooze") {
    if (!validReminderId(body.id)) return fail(400,"Invalid reminder.");
    const until = action === "snooze" && snoozeUntil(body.choice, new Date());
    if (until === null) return fail(400,"Choose another time.");
    if (until) await saveSnooze(userId, body.id, until);
    else await db.send(new DeleteCommand({ TableName, Key: snoozeKey(userId, body.id) }));
    return response(200, { snoozes: await userSnoozes(userId) });
  }
  if (action === "status" && !endpoint) return response(200, { enabled: false, publicKey: (await keys()).publicKey });
  if (!validEndpoint(endpoint)) return fail(400,"Unsupported notification service.");
  const key = deviceKey(endpoint);
  const current = await get(key);
  const own = current?.userId === userId;
  if (action === "status") return response(200, {
    enabled: own, publicKey: (await keys()).publicKey, ...(own && { topics: current.topics, details: current.details === true })
  });
  if (current && !own) return fail(409,"Reconnect this device to enable notifications.");
  if (action === "disable" || action === "pause") {
    if (own) await db.send(new DeleteCommand(guard(current)));
    return response(200, { enabled: false, ...(action === "pause" && own && { topics: current.topics }) });
  }
  if (action === "test" && own) {
    const result = await deliver(current, { topic: "test", tag: hash("test" + Math.floor(Date.now()/30000)) });
    return result === "expired" ? fail(410,"Turn notifications on again.") : response(200,{ accepted: true });
  }
  if (action !== "save" || !validSubscription(subscription) || endpoint !== subscription.endpoint ||
      !validTopics(topics) || ![undefined, true, false].includes(details)) return fail(400,"Invalid notification preferences.");
  const { p256dh, auth } = subscription.keys;
  const { activity } = await snapshot(userId, topics, false);
  // Older app versions do not send details, so their saves keep the saved choice.
  const Item = { ...key, userId, topics, details: details ?? current?.details === true, activity, versionId: crypto.randomUUID(),
    since: current?.since || Date.now(), subscription: { endpoint, keys: { p256dh, auth } } };
  await db.send(new PutCommand({ TableName, Item, ConditionExpression: "attribute_not_exists(pk) OR userId = :user",
    ExpressionAttributeValues: { ":user": userId } }));
  return response(200, { enabled: true, topics, details: Item.details });
}

async function processDevice(device, now, snoozes) {
  if (!device.topics.length) return;
  const { activity, events } = await snapshot(device.userId, device.topics, true, device.details === true);
  const updates = changes(device.activity, activity, device.topics);
  for (const message of [...dueMessages(events, device, now, snoozes), ...updates]) {
    if (await deliver(device, message) === "expired") return;
  }
  if (JSON.stringify(device.activity) !== JSON.stringify(activity)) {
    const params = guard(device);
    await db.send(new UpdateCommand({ ...params, UpdateExpression: "SET activity = :new",
      ExpressionAttributeValues: { ...params.ExpressionAttributeValues, ":new": activity } }));
  }
}

export async function handler(event) {
  if (event.source === "familykit.scheduler" && !event.requestContext) {
    const now = new Date();
    let failed = 0;
    const snoozes = {};
    for await (const page of pages(TableName, "pk", "SNOOZES"))
      for (const { userId, id, until } of page) (snoozes[userId] ||= []).push({ id, until });
    for await (const page of pages(TableName, "pk", "DEVICES")) {
      for (let i = 0; i < page.length; i += 10) {
        const results = await Promise.allSettled(page.slice(i,i+10).map(device => processDevice(device,now,snoozes[device.userId])));
        failed += results.filter(r => r.status === "rejected" && !conflict(r.reason)).length;
      }
    }
    if (failed) throw new Error("Notification delivery failed for " + failed + " device(s)");
    return;
  }
  // Security alert from the vault Lambda (Secure Vault Phase 4). Sent to every device of the
  // owner regardless of topic choices; the text is fixed in the service worker.
  if (event.source === "familykit.vault" && !event.requestContext) {
    if (event.topic !== "emergency" || typeof event.userId !== "string") return;
    const tag = hash("emergency" + event.userId + Math.floor(Date.now() / 60000));
    for await (const page of pages(TableName, "pk", "DEVICES"))
      await Promise.allSettled(page.filter(device => device.userId === event.userId)
        .map(device => deliver(device, { topic: "emergency", tag })));
    return;
  }
  try { return await (event.routeKey === "POST /notifications/snooze" ? snoozeFromAlert(event) : api(event)); }
  catch (error) {
    if (conflict(error)) return fail(409,"Settings changed. Refresh and try again.");
    return fail(503,"Notifications are temporarily unavailable. Try again.");
  }
}
