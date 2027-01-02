import test from "node:test";
import assert from "node:assert/strict";
import { retryBusy } from "./retryBusy.mjs";

function setup(...answers) {
  const waits = [];
  let sent = 0;
  const send = async () => {
    const answer = answers[Math.min(sent++, answers.length - 1)];
    if (answer instanceof Error) throw answer;
    return { status: answer };
  };
  return { send, waits, wait: async (ms) => { waits.push(ms); }, sent: () => sent };
}

test("a refused request is sent again with growing pauses until it is accepted", async () => {
  const t = setup(429, 429, 200);
  assert.equal((await retryBusy(t.send, t)).status, 200);
  assert.equal(t.sent(), 3);
  assert.ok(t.waits[0] >= 250 && t.waits[0] <= 750 && t.waits[1] >= 500 && t.waits[1] <= 1500);
});

test("it gives up after five tries and returns the refusal", async () => {
  const t = setup(429);
  assert.equal((await retryBusy(t.send, t)).status, 429);
  assert.equal(t.sent(), 5);
});

test("other answers are never repeated", async () => {
  for (const status of [200, 400, 403, 404, 409, 500, 503]) {
    const t = setup(status);
    await retryBusy(t.send, t);
    assert.equal(t.sent(), 1, String(status));
  }
});

test("a lost answer is repeated only for reading", async () => {
  const lost = new TypeError("Failed to fetch");
  const read = setup(lost, 200);
  assert.equal((await retryBusy(read.send, { ...read, readOnly: true })).status, 200);
  const change = setup(lost, 200);
  await assert.rejects(retryBusy(change.send, change), lost);
  assert.equal(change.sent(), 1);
  const expired = setup(new Error("Session expired"), 200);
  await assert.rejects(retryBusy(expired.send, { ...expired, readOnly: true }), /Session expired/);
});

test("leaving the screen stops the retries", async () => {
  const controller = new AbortController();
  const t = setup(429);
  const running = retryBusy(t.send, { signal: controller.signal });
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(running, { name: "AbortError" });
  assert.equal(t.sent(), 1);
});

test("at most four reads run together, and leaving the screen frees the waiting ones", async () => {
  let running = 0, most = 0, sent = 0;
  const send = async () => {
    sent += 1; running += 1; most = Math.max(most, running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running -= 1;
    return { status: 200 };
  };
  const controller = new AbortController();
  const left = Array.from({ length: 10 }, () => retryBusy(send, { readOnly: true, signal: controller.signal }));
  const results = Promise.allSettled(left);
  const stayed = Array.from({ length: 10 }, () => retryBusy(send, { readOnly: true }));
  controller.abort();
  assert.equal((await results).filter(({ status }) => status === "rejected").length, 6);
  assert.equal((await Promise.all(stayed)).length, 10);
  assert.equal(most, 4);
  assert.equal(sent, 14);
  // A failed read gives its turn back too.
  await Promise.allSettled(Array.from({ length: 8 }, () => retryBusy(async () => { throw new Error("no"); }, { readOnly: true })));
  assert.equal((await retryBusy(send, { readOnly: true })).status, 200);
});
