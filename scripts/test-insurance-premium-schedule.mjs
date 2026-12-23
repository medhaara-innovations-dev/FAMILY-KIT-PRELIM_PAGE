import assert from "node:assert/strict";
import { dayNumber, premiumDueDay } from "../src/components/insurancePremiumSchedule.mjs";

const date = value => dayNumber(value);
const policy = { nextPremiumDueDate: "2022-04-30", paymentFrequency: "Annual", expiryDate: "2041-04-30" };
const due = (overrides = {}, today = "2026-12-22", type = "Term Insurance", caption = "") =>
  premiumDueDay({ ...policy, ...overrides }, type, caption, date(today));

assert.equal(due(), date("2027-04-30"));
assert.equal(due({}, "2027-04-30"), date("2027-04-30"));
assert.equal(due({}, "2027-05-01"), date("2028-04-30"));
assert.equal(due({ paymentFrequency: "Monthly" }), date("2026-12-30"));
assert.equal(due({ paymentFrequency: "Quarterly" }), date("2027-01-30"));
assert.equal(due({ paymentFrequency: "Half-yearly" }), date("2027-04-30"));
assert.equal(due({ nextPremiumDueDate: "2024-01-31", paymentFrequency: "Monthly" }, "2026-02-01"), date("2026-02-28"));
assert.equal(due({ nextPremiumDueDate: "2024-01-31", paymentFrequency: "Monthly" }, "2026-03-01"), date("2026-03-31"));
assert.equal(due({ nextPremiumDueDate: "2024-02-29" }, "2026-01-01"), date("2026-02-28"));
assert.equal(due({ nextPremiumDueDate: "2027-03-15", paymentFrequency: "" }), date("2027-03-15"));
assert.equal(due({ nextPremiumDueDate: null, startDate: "2021-04-30" }), date("2027-04-30"));
assert.equal(due({ nextPremiumDueDate: null, renewalDate: "2022-04-30" }), date("2027-04-30"));
assert.equal(due({ nextPremiumDueDate: null, renewalDate: "2027-04-30", expiryDate: "2027-04-30" }, "2026-12-22", "Health Insurance"), date("2027-04-30"));
assert.ok(Number.isNaN(due({ expiryDate: "2022-04-30" })));
assert.ok(Number.isNaN(due({ expiryDate: "2027-03-31" })));
assert.ok(Number.isNaN(due({ paymentFrequency: "Single Premium", nextPremiumDueDate: "2027-04-30" })));
assert.ok(Number.isNaN(due({ paymentFrequency: "" })));
assert.ok(Number.isNaN(due({ nextPremiumDueDate: null, renewalDate: "2022-04-30", expiryDate: "2022-04-30" }, "2026-12-22", "Health Insurance")));
console.log("18 premium schedule regression checks passed.");
