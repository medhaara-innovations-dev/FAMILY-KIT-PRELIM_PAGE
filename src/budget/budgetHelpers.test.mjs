import assert from "node:assert/strict";
import test from "node:test";
import { SELF_ID, expensesCsv, filterExpenses, money, monthLabel, parseAmount, personIdOf, shiftMonth, shortMoney, spentPercent, summarize } from "./budgetHelpers.mjs";

const people = [{ memberId: SELF_ID, name: "Krishna" }, { memberId: "wife", name: "Varalakshmi", isConnected: true }, { memberId: "son", name: "Charan" }];
const item = (amountPaise, id, extra = {}) => ({ expenseId: String(Math.random()), date: "2026-12-20", category: "Other", title: "Item", notes: "",
  amountPaise, expenseType: id ? "individual" : "family", member: id ? { id, name: "" } : null, ...extra });

test("amounts are read and shown without rounding errors", () => {
  assert.deepEqual(["1,000", "₹ 1000.5", "0.07", "1e3", "-5", "", "1.234", "1234567890"].map(parseAmount),
    [100000, 100050, 7, null, null, null, null, null]);
  assert.deepEqual([6000000, 100050, -5000, 0].map(money), ["₹60,000", "₹1,000.50", "−₹50", "₹0"]);
  assert.deepEqual([95000, 4235000, 15000000, 2000000000].map(shortMoney), ["₹950", "₹42.4K", "₹1.5L", "₹2Cr"]);
});

test("months cross the year", () => {
  assert.deepEqual([shiftMonth("2026-12", 1), shiftMonth("2026-01", -1), shiftMonth("2026-06", -12)], ["2027-01", "2025-12", "2025-06"]);
  assert.equal(monthLabel("2026-12"), "Dec 2026");
});

test("total is individual plus family, each expense once", () => {
  const expenses = [item(845000, SELF_ID), item(600000, "wife"), item(200000, "son"), item(100000, "shared:x", { member: { id: "shared:x", name: "Hema" } }),
    item(2490000), item(99, null, { date: "2026-11-30" })];
  const result = summarize(expenses, "2026-12", people);
  assert.deepEqual([result.total, result.individual, result.family], [4235000, 1745000, 2490000]);
  assert.equal(result.members.reduce((sum, member) => sum + member.amountPaise, 0), result.individual);
  assert.deepEqual(result.members.at(-1), { memberId: "shared:x", name: "Hema", outside: true, amountPaise: 100000 });
  assert.equal(result.categories.reduce((sum, row) => sum + row.amountPaise, 0), result.total);
});

test("one person is one row", () => {
  assert.equal(personIdOf(item(1, "connected"), people), "wife");
  assert.equal(personIdOf(item(1, "shared:9", { member: { id: "shared:9", name: " charan " } }), people), "son");
  assert.equal(personIdOf(item(1, "shared:9", { member: { id: "shared:9", name: "Krishna" } }), people), "shared:9");
  assert.equal(personIdOf(item(1), people), null);
});

test("filters and percentages", () => {
  const expenses = [item(1, SELF_ID, { title: "Bike fuel" }), item(2, "son"), item(3, null, { title: "Milk" })];
  const ids = (filter) => filterExpenses(expenses, { month: "2026-12", people, ...filter }).map(({ amountPaise }) => amountPaise);
  assert.deepEqual([ids({}), ids({ scope: "family" }), ids({ member: "son" }), ids({ query: "FUEL" }), ids({ query: "charan" }), ids({ month: "2026-11" })],
    [[1, 2, 3], [3], [2], [1], [2], []]);
  assert.deepEqual([spentPercent(4235000, 6000000), spentPercent(5, 0), spentPercent(120, 100)], [71, null, 120]);
});

test("the download cannot carry formulas", () => {
  const csv = expensesCsv([item(100050, SELF_ID, { title: '=HYPERLINK("x")', notes: "a,b" })], people);
  assert.match(csv, /"Individual","Krishna","Other","'=HYPERLINK\(""x""\)",1000\.50,"a,b"/);
});
