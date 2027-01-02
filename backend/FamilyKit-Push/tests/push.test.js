import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import webpush from "web-push";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { bellReminders, getDueEventReminders, snoozeText, snoozeUntil, topics, notificationGroups } from "../reminders.js";
import { changes, dueMessages, reminderDetails, validEndpoint, validReminderId, validSubscription, validTopics } from "../delivery.js";
import { handler } from "../index.js";

const event = { eventId:"one", title:"Secret task", kind:"reminder", category:"Personal", startDate:"2026-01-31",
  endDate:"2026-01-31", reminderTime:"09:00", recurrence:"monthly" };
const device = { since: 0, topics: Object.keys(topics) };
const now = new Date("2026-02-28T03:30:25Z");

test("IST, end-of-month repeats and the bell agree", () => {
  assert.equal(getDueEventReminders([event],now)[0].event.startDate, "2026-02-28");
  const messages = dueMessages([event],device,now);
  assert.equal(messages[0].topic,"tasks");
  assert.equal(messages.length,1);
  assert(!JSON.stringify(messages).includes(event.title));
  for (const time of ["03:29","03:36"]) assert.equal(dueMessages([event],device,new Date("2026-02-28T"+time+":00Z")).length,0);
  assert.deepEqual(dueMessages([event],{...device,since:now.getTime()},now),[]);
  assert.deepEqual(dueMessages([event],{...device,topics:["health"]},now),[]);
});

test("completed, cancelled, moved and shared occurrences", () => {
  const date = "2026-02-28";
  const moved = { ...event, exceptions:{[date]:{ startDate:date,endDate:date,reminderTime:"10:00" }} };
  for (const change of [{ completedOccurrences:{[date]:true} }, { exceptions:{[date]:{cancelled:true}} }, moved]) {
    assert.deepEqual(dueMessages([{ ...event,...change }],device,now),[]);
  }
  assert.equal(dueMessages([moved],device,new Date("2026-02-28T04:30:00Z")).length,1);
  assert.equal(dueMessages([{ ...event,shared:true,allDay:true }],device,now)[0].topic,"family");
  assert.deepEqual(dueMessages([{ ...event,shared:true,startTime:"10:00" }],device,now),[]);
});

test("details are sent only to a phone that asked for them, and never the notes", () => {
  const item = { ...event, notes:"private", startTime:"18:00" };
  const [plain] = dueMessages([item],device,now);
  assert.deepEqual(Object.keys(plain),["topic","tag","id"]);
  const [detailed] = dueMessages([item],{...device,details:true},now);
  assert.deepEqual([detailed.title,detailed.text,detailed.tag],["Secret task","Today, 6:00 PM",plain.tag]);
  assert(!JSON.stringify(detailed).includes("private"));
  const text = change => reminderDetails({...item,...change},now).text;
  assert.equal(text({startDate:"2026-03-01",startTime:"00:05",shared:true}),"Tomorrow, 12:05 AM · Shared by family");
  assert.equal(text({startDate:"2026-03-03",allDay:true,startTime:""}),"Tue 3 Mar, all day · in 3 days");
  assert.equal(text({kind:"note"}),"Note reminder");
});

test("activity starts silently, respects topics and ignores deleted scans", () => {
  const before = { connections:"a", sharing:"b", scans:["c"] };
  const after = { connections:"z", sharing:"q", scans:[] };
  assert.deepEqual(changes(null,before,device.topics),[]);
  assert.deepEqual(changes(before,after,["sharing"]).map(m=>m.topic),["sharing"]);
  assert.deepEqual(changes(before,after,device.topics).map(m=>m.topic),["connections","sharing"]);
  assert.equal(changes(after,before,["scans"])[0].topic,"scans");
});

test("only supported endpoints, keys and preferences", () => {
  for (const endpoint of ["http://fcm.googleapis.com/test","https://localhost/test",
    "https://fcm.googleapis.com.example.com/token","https://x@web.push.apple.com/path"]) assert(!validEndpoint(endpoint));
  assert(validEndpoint("https://web.push.apple.com/test"));
  assert(!validSubscription({endpoint:"https://fcm.googleapis.com/test",keys:{auth:"aa"}}));
  assert(validTopics(device.topics));
  assert(!validTopics(["constructor"]));
});

test("the three preference groups control reminder, update and suggestion delivery", () => {
  for (const group of Object.values(notificationGroups)) assert(validTopics(group));
  assert.equal(dueMessages([event], { ...device, topics: notificationGroups.reminders }, now).length, 1);
  assert.equal(dueMessages([event], { ...device, topics: notificationGroups.updates }, now).length, 0);
  const previous = { updates: "1.0.0", suggestions: ["old"] };
  const current = { updates: "1.0.1", suggestions: ["old", "new"] };
  assert.deepEqual(changes(previous, current, notificationGroups.updates).map(m => m.topic), ["updates"]);
  assert.deepEqual(changes(previous, current, notificationGroups.suggestions).map(m => m.topic), ["suggestions"]);
  assert.deepEqual(changes(current, { ...current, suggestions: [] }, notificationGroups.suggestions), []);
  assert.deepEqual(changes({}, current, ["updates", "suggestions"]), []);
});

test("JWT ownership, subscriptions, encrypted push, deduplication and expired endpoints", async t => {
  const rows = new Map();
  const key = item => item.pk + ":" + item.sk;
  t.mock.method(DynamoDBDocumentClient.prototype, "send", async command => {
    const { Key, Item, ConditionExpression } = command.input;
    if (command.constructor.name === "QueryCommand") return { Items:[...rows.values()].filter(r=>r.pk==="DEVICES") };
    if (Item) {
      const sameOwner = ConditionExpression.includes("OR userId = :user") &&
        rows.get(key(Item))?.userId === command.input.ExpressionAttributeValues[":user"];
      if (rows.has(key(Item)) && !sameOwner && ConditionExpression.startsWith("attribute_not_exists")) {
        throw Object.assign(new Error(), {name:"ConditionalCheckFailedException"});
      }
      rows.set(key(Item),Item);
      return {};
    }
    if (command.constructor.name === "DeleteCommand") rows.delete(key(Key));
    return {Item:rows.get(key(Key))};
  });
  process.env.PUSH_SUBJECT = "https://example.org";
  const calls = [];
  const delivery = t.mock.method(webpush,"sendNotification",async (sub,payload,config) => {
    const request = webpush.generateRequestDetails(sub,payload,config);
    assert(!request.body.includes(Buffer.from(payload)));
    calls.push(JSON.parse(payload));
  });
  const endpoint = "https://fcm.googleapis.com/fcm/send/demo";
  const subscription = { endpoint, keys:{p256dh:webpush.generateVAPIDKeys().publicKey,auth:Buffer.alloc(16).toString("base64url")} };
  const request = (sub,action) => handler({ routeKey:"POST /notifications/push",
    requestContext:{authorizer:{jwt:{claims:{sub}}}}, body:JSON.stringify({action,subscription,topics:device.topics}) });
  assert.equal((await request(null,"save")).statusCode,401);
  assert.equal((await request("alice","save")).statusCode,200);
  assert.equal((await request("bob","save")).statusCode,409);
  assert.equal((await request("bob","disable")).statusCode,409);
  assert.equal((await request("bob","pause")).statusCode,409);
  const save = extra => handler({ routeKey:"POST /notifications/push", requestContext:{authorizer:{jwt:{claims:{sub:"alice"}}}},
    body:JSON.stringify({action:"save",subscription,topics:device.topics,...extra}) }).then(r => [r.statusCode, JSON.parse(r.body).details]);
  assert.deepEqual(await save({}),[200,false]);
  assert.deepEqual(await save({details:true}),[200,true]);
  assert.deepEqual(await save({}),[200,true]);
  assert.equal(JSON.parse((await request("alice","status")).body).details,true);
  assert.deepEqual(await save({details:false}),[200,false]);
  assert.equal((await save({details:"yes"}))[0],400);
  assert.deepEqual(JSON.parse((await request("alice","pause")).body), { enabled:false, topics:device.topics });
  assert.equal(JSON.parse((await request("alice","status")).body).enabled,false);
  assert.equal((await request("alice","save")).statusCode,200);
  assert.equal((await request("bob","test")).statusCode,409);
  assert.equal(JSON.parse((await request("bob","status")).body).enabled,false);
  assert.equal((await request("alice","test")).statusCode,200);
  assert.equal((await request("alice","test")).statusCode,200);
  assert.equal(calls.length,1);
  delivery.mock.mockImplementation(async()=>{ throw Object.assign(new Error(),{statusCode:410}); });
  rows.forEach((value,k)=>{ if (value.pk.startsWith("DELIVERY#")) rows.delete(k); });
  assert.equal((await request("alice","test")).statusCode,410);
  assert.equal(JSON.parse((await request("alice","status")).body).enabled,false);
});

test("a scheduled retry delivers a due event once, filtered by device", async t => {
  const clock = Date.parse("2026-02-28T03:30:15Z");
  t.mock.timers.enable({ apis:["Date"], now:clock });
  const phones = ["tasks","insurance"].map((topic,i) => ({
    ...device, pk:"DEVICES", sk:String(i), userId:"test", topics:[topic], activity:{},
    versionId:"v", subscription:{ endpoint:"https://fcm.googleapis.com/device"+i },
  }));
  let claimed = false;
  const keypair = webpush.generateVAPIDKeys();
  t.mock.method(DynamoDBDocumentClient.prototype, "send", async ({ input }) => {
    if (input.Key?.pk === "CONFIG") return { Item:keypair };
    if (input.Key?.pk === "DEVICES") return { Item:phones[Number(input.Key.sk)] };
    if (input.KeyConditionExpression?.startsWith("pk")) return { Items:phones };
    if (input.TableName === "FamilyKit-Events") return { Items:[event] };
    if (input.Item?.pk.startsWith("DELIVERY#")) {
      if (claimed) throw Object.assign(new Error(),{name:"ConditionalCheckFailedException"});
      claimed = true;
      return {};
    }
    if (input.Key?.pk.startsWith("DELIVERY#")) { claimed = false; return {}; }
    throw new Error("Unexpected DB call");
  });
  const attempts = [];
  t.mock.method(webpush,"sendNotification",async (sub,body) => {
    attempts.push([sub.endpoint,JSON.parse(body).topic]);
    if (attempts.length === 1) throw new Error("temporary service interruption");
  });
  const run = () => handler({source:"familykit.scheduler"});
  await assert.rejects(run, /1 device/);
  await run();
  await run();
  assert.deepEqual(attempts, Array(2).fill([phones[0].subscription.endpoint,"tasks"]));
});

test("worker uses supplied text only for detailed reminders and never an external link", async () => {
  const listeners = {};
  let notice, shown, url, task;
  const self = {location:{origin:"https://example.org"}, addEventListener:(type,fn)=>listeners[type]=fn,
    registration:{ showNotification:async (title,data)=>{ shown=title; notice=data; } },
    clients:{matchAll:async()=>[],openWindow:async target=>{ url=target; }} };
  vm.runInNewContext(readFileSync(new URL("../../../src/push-worker.js",import.meta.url),"utf8"),{self,URL});
  const waitUntil = promise => {task=promise;};
  listeners.push({waitUntil,data:{json:()=>({topic:"sharing",body:"private",url:"https://other.org"})}});
  await task;
  assert(!notice.body.includes("private"));
  listeners.notificationclick({waitUntil,notification:{...notice,close(){}}});
  await task;
  assert.equal(url,"https://example.org/notifications?open=documents");
  const show = async message => { listeners.push({waitUntil,data:{json:()=>message}}); await task; return [shown,notice.body]; };
  const tag = "a".repeat(64);
  assert.deepEqual(await show({topic:"tasks",tag,title:"Medicine",text:"Today, 9:00 AM"}),["Medicine","Today, 9:00 AM"]);
  assert.deepEqual(await show({topic:"tasks",tag}),["FamilyKit","You have a reminder. Open FamilyKit for details."]);
  assert.equal((await show({topic:"emergency",tag,title:"Fake",text:"Fake"}))[0],"FamilyKit");
});

test("snooze choices end at the right time in India", () => {
  const at = text => new Date(text + ":00+05:30");
  const end = (choice, time) => { const until = snoozeUntil(choice, at(time)); return until && new Date(until + 330*60000).toISOString().slice(0,16); };
  assert.equal(end("10m","2026-02-28T09:00"),"2026-02-28T09:10");
  assert.equal(end("1h","2026-02-28T23:30"),"2026-03-01T00:30");
  assert.equal(end("evening","2026-02-28T09:00"),"2026-02-28T18:00");
  assert.equal(end("evening","2026-02-28T18:00"),null);
  assert.equal(end("tomorrow","2026-02-28T00:10"),"2026-03-01T09:00");
  assert.equal(end("constructor","2026-02-28T09:00"),null);
  assert.equal(snoozeText(at("2026-02-28T18:00").getTime(),at("2026-02-28T09:00")),"6:00 PM");
  assert.equal(snoozeText(at("2026-03-01T09:00").getTime(),at("2026-02-28T09:00")),"tomorrow, 9:00 AM");
});

test("a snoozed reminder waits, returns once, and ends when the event changes", () => {
  const [{ id }] = getDueEventReminders([event],now);
  assert(validReminderId(id));
  for (const bad of [null,"x","[1,2,3,4]",JSON.stringify(["a"]),JSON.stringify(["a","b","c","d".repeat(300)])]) assert(!validReminderId(bad));
  const until = now.getTime() + 600000, snoozes = [{id,until}];
  const later = new Date(until + 20000);
  assert.equal(dueMessages([event],device,now,snoozes).length,0);
  const [message, ...rest] = dueMessages([event],device,later,snoozes);
  assert.equal(rest.length,0);
  assert.equal(message.tag,dueMessages([event],device,now)[0].tag);
  assert.notEqual(message.once,message.tag);
  assert.equal(dueMessages([event],device,new Date(until + 400000),snoozes).length,0);
  assert.equal(dueMessages([event],{...device,topics:["health"]},later,snoozes).length,0);
  for (const change of [{completedOccurrences:{"2026-02-28":true}},{exceptions:{"2026-02-28":{cancelled:true}}},{reminderTime:"08:00"}]) {
    assert.deepEqual(dueMessages([{...event,...change}],device,later,snoozes),[]);
  }
});

test("the bell shows a snooze, then the reminder as new, also for a daily schedule the next day", () => {
  const daily = { ...event, kind:"schedule", recurrence:"daily", startDate:"2026-02-01", endDate:"2026-02-01" };
  const [item] = bellReminders([daily],now);
  assert.equal(item.readId,item.id);
  const until = snoozeUntil("tomorrow",now), snoozes = [{id:item.id,until}];
  assert.equal(bellReminders([daily],now,snoozes)[0].snoozedUntil,until);
  const next = bellReminders([daily],new Date(until + 60000),snoozes);
  assert.equal(next.length,2);
  const back = next.find(({id}) => id === item.id);
  assert.deepEqual([back.group,back.snoozedUntil,back.readId === item.id],["Today",undefined,false]);
  assert.equal(bellReminders([daily],new Date(until + 60000)).length,1);
});

test("snoozing from an alert works once, without signing in, and only from a phone still signed in", async t => {
  const start = Date.parse("2026-02-28T03:30:15Z");
  t.mock.timers.enable({ apis:["Date"], now:start });
  const rows = new Map(), at = item => item.pk + "|" + item.sk;
  const phone = id => ({ ...device, pk:"DEVICES", sk:id.repeat(64), userId:"alice", activity:{}, versionId:"v",
    subscription:{ endpoint:"https://fcm.googleapis.com/"+id } });
  for (const row of [phone("a"),phone("b"),{ pk:"CONFIG", sk:"VAPID", ...webpush.generateVAPIDKeys() }]) rows.set(at(row),row);
  t.mock.method(DynamoDBDocumentClient.prototype,"send",async command => {
    const { Key, Item, KeyConditionExpression:query, ExpressionAttributeValues:v, ConditionExpression:condition, TableName } = command.input;
    const refuse = () => { throw Object.assign(new Error(),{name:"ConditionalCheckFailedException"}); };
    if (query) return { Items: TableName === "FamilyKit-Events" ? v[":key"] === "alice" ? [event] : []
      : [...rows.values()].filter(row => row.pk === v[":key"] && (!v[":user"] || row.sk.startsWith(v[":user"]))) };
    if (Item) { if (condition && rows.has(at(Item))) refuse(); rows.set(at(Item),structuredClone(Item)); return {}; }
    const row = rows.get(at(Key));
    if (command.constructor.name === "DeleteCommand") { rows.delete(at(Key)); return {}; }
    if (command.constructor.name === "UpdateCommand") {
      if (!row?.snoozeCode || row.snoozeCode !== v[":code"] || row.expiresAt <= v[":now"]) refuse();
      const Attributes = structuredClone(row); delete row.snoozeCode; return { Attributes };
    }
    return { Item:row };
  });
  const sent = [];
  t.mock.method(webpush,"sendNotification",async (sub,body) => { sent.push([sub.endpoint.at(-1),JSON.parse(body)]); });
  const tick = () => handler({source:"familykit.scheduler"});
  const tap = code => handler({ routeKey:"POST /notifications/snooze", body:JSON.stringify({code}) }).then(r => r.statusCode);
  const ask = (sub,body) => handler({ routeKey:"POST /notifications/push", requestContext:{authorizer:{jwt:{claims:{sub}}}},
    body:JSON.stringify(body) }).then(r => [r.statusCode,JSON.parse(r.body)]);
  await tick();
  assert.deepEqual(sent.map(([to]) => to).sort(),["a","b"]);
  for (const [,message] of sent) assert.deepEqual(Object.keys(message).sort(),["snooze","tag","topic"]);
  const code = sent.find(([to]) => to === "a")[1].snooze, other = sent.find(([to]) => to === "b")[1].snooze;
  assert(![...rows.values()].some(row => JSON.stringify(row).includes(code.split(".")[2])));
  for (const wrong of [undefined,{},"x",code + "x"]) assert.equal(await tap(wrong),400);
  assert.equal(await tap(code.slice(0,-43) + "A".repeat(43)),410);
  assert.equal(await tap(code),200);
  assert.equal(await tap(code),410);
  const [,mine] = await ask("alice",{action:"snoozes"});
  assert.equal(mine.snoozes[0].until,start + 600000);
  assert.deepEqual((await ask("bob",{action:"snoozes"}))[1],{snoozes:[]});
  await tick(); assert.equal(sent.length,2);
  t.mock.timers.setTime(start + 600000); await tick(); await tick();
  assert.equal(sent.length,4);
  assert.equal(sent[3][1].tag,sent[0][1].tag);
  // In the app: choose, choose again, cancel. Another account cannot touch it.
  const id = mine.snoozes[0].id;
  assert.equal((await ask("alice",{action:"snooze",id,choice:"evening"}))[1].snoozes.length,1);
  assert.equal((await ask("alice",{action:"snooze",id,choice:"never"}))[0],400);
  assert.equal((await ask("alice",{action:"snooze",id:"x",choice:"1h"}))[0],400);
  assert.equal((await ask(undefined,{action:"snoozes"}))[0],401);
  await ask("bob",{action:"unsnooze",id});
  assert.equal((await ask("alice",{action:"snoozes"}))[1].snoozes.length,1);
  assert.deepEqual((await ask("alice",{action:"unsnooze",id}))[1],{snoozes:[]});
  rows.delete("DEVICES|" + "b".repeat(64));
  assert.equal(await tap(other),410);
  assert.deepEqual((await ask("alice",{action:"snoozes"}))[1],{snoozes:[]});
});

test("the alert's buttons snooze in one tap, open the choices, and never lose a reminder", async () => {
  const listeners = {}, shown = [], requests = [];
  let url, task, ok = true;
  const self = {location:{origin:"https://example.org"}, addEventListener:(type,fn)=>listeners[type]=fn,
    registration:{ showNotification:async (title,data)=>{ shown.push({title,...data}); } },
    clients:{matchAll:async()=>[],openWindow:async target=>{ url=target; }} };
  const fetch = async (to,init) => { requests.push([to,JSON.parse(init.body)]); return { ok }; };
  vm.runInNewContext(readFileSync(new URL("../../../src/push-worker.js",import.meta.url),"utf8"),{self,URL,fetch});
  const waitUntil = promise => {task=promise;}, tag = "a".repeat(64), snooze = [tag,tag,"b".repeat(43)].join(".");
  const push = async message => { listeners.push({waitUntil,data:{json:()=>message}}); await task; return shown.at(-1); };
  const tap = async (notification,action) => { url = undefined; listeners.notificationclick({waitUntil,action,notification:{...notification,close(){}}}); await task; };
  assert.equal((await push({topic:"tasks",tag})).actions,undefined);
  assert.equal((await push({topic:"scans",tag,snooze})).actions,undefined);
  const alert = await push({topic:"tasks",tag,snooze,title:"Medicine",text:"Today"});
  assert.equal(alert.actions.map(({title}) => title).join(),"Snooze 10 min,More times");
  const before = shown.length;
  await tap(alert,"snooze");
  assert.match(requests[0][0],/^https:\/\/[a-z0-9]+\.execute-api\.ap-south-1\.amazonaws\.com\/notifications\/snooze$/);
  assert.deepEqual([requests[0][1].code,url,shown.length],[snooze,undefined,before]);
  ok = false; await tap(alert,"snooze");
  assert.deepEqual([shown.at(-1).title,shown.at(-1).body.includes("not snoozed")],["Medicine",true]);
  await tap(alert,"more"); assert.equal(url,"https://example.org/notifications?open=snooze-" + tag);
  await tap(alert,""); assert.equal(url,"https://example.org/notifications?open=" + tag);
});
