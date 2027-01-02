import test from "node:test";
import assert from "node:assert/strict";
import { dayNumber, missedPremiumDay, premiumSchedule } from "./insurancePremiumSchedule.mjs";

const today = dayNumber("2026-12-26");
const iso = (result) => result && Number.isFinite(result.day) ? new Date(result.day * 86400000).toISOString().slice(0, 10) : result?.kind ?? null;
const run = (policy, type = "Insurance Policy", paid) => iso(premiumSchedule(policy, type, undefined, today, dayNumber(paid || "")));

test("motor policy without a renewal date renews on its expiry date", () => {
  const digit = { planName: "Digit Two-Wheeler Insurance", coverageType: "Two-Wheeler Insurance", startDate: "2026-07-03", expiryDate: "2027-07-02" };
  assert.equal(run(digit), "2027-07-02");
  assert.equal(premiumSchedule(digit, "Insurance Policy", undefined, today).kind, "renewal");
});

test("a printed renewal or next premium date wins over the expiry date", () => {
  assert.equal(run({ coverageType: "Health Insurance", expiryDate: "2027-07-02", renewalDate: "2027-06-15" }), "2027-06-15");
  assert.equal(run({ coverageType: "Life Insurance", expiryDate: "2040-01-01", nextPremiumDueDate: "2027-02-01", paymentFrequency: "Annual" }), "2027-02-01");
});

test("life premiums count forward from the start date by the printed frequency", () => {
  const life = { coverageType: "Life Insurance", startDate: "2020-01-15", expiryDate: "2045-01-15" };
  assert.equal(run({ ...life, paymentFrequency: "Annual" }), "2027-01-15");
  assert.equal(run({ ...life, paymentFrequency: "Quarterly" }), "2027-01-15");
  assert.equal(run({ ...life, paymentFrequency: "Monthly" }), "2027-01-15");
  assert.equal(run({ ...life, startDate: "2020-03-31", paymentFrequency: "Half-yearly" }), "2027-03-31");
});

test("life policies never use the maturity date as a renewal date", () => {
  assert.equal(run({ coverageType: "Life Insurance", startDate: "2020-01-15", expiryDate: "2045-01-15" }), null);
});

test("premiums stop at the premium paying term or the last premium date", () => {
  const limited = { coverageType: "Life Insurance", startDate: "2015-01-15", expiryDate: "2045-01-15", paymentFrequency: "Annual" };
  assert.equal(run({ ...limited, premiumPayingTerm: "10 years" }), "complete");
  assert.equal(run({ ...limited, premiumPayingTerm: "15 Years" }), "2027-01-15");
  assert.equal(run({ ...limited, lastPremiumDueDate: "2026-01-15" }), "complete");
});

test("health instalments follow the frequency, then the policy renews on expiry", () => {
  const health = { coverageType: "Health Insurance", startDate: "2026-07-01", expiryDate: "2027-06-30", paymentFrequency: "Quarterly" };
  assert.equal(run(health), "2027-01-01");
  assert.equal(run({ ...health, paymentFrequency: "Annual" }), "2027-06-30");
});

test("single premium, expired and unknown policies have nothing due", () => {
  assert.equal(run({ coverageType: "Life Insurance", paymentFrequency: "Single", expiryDate: "2040-01-01" }), null);
  assert.equal(run({ planName: "Single Premium Endowment Plan", coverageType: "Life Insurance", expiryDate: "2040-01-01" }), null);
  assert.equal(run({ coverageType: "Two-Wheeler Insurance", expiryDate: "2026-07-02" }), null);
});

test("marking a premium paid moves on to the next one", () => {
  const life = { coverageType: "Life Insurance", startDate: "2020-01-15", expiryDate: "2045-01-15", paymentFrequency: "Annual" };
  assert.equal(run(life, undefined, "2027-01-15"), "2028-01-15");
  const motor = { coverageType: "Two-Wheeler Insurance", startDate: "2026-07-03", expiryDate: "2027-07-02" };
  assert.equal(run(motor, undefined, "2027-07-02"), "renewed");
});

test("a premium missed in the last 30 days is found until it is marked as paid", () => {
  const missed = (policy, paid) => { const day = missedPremiumDay(policy, "Insurance Policy", undefined, today, dayNumber(paid || ""));
    return Number.isFinite(day) ? new Date(day * 86400000).toISOString().slice(0, 10) : null; };
  const life = { coverageType: "Life Insurance", startDate: "2020-12-10", expiryDate: "2045-12-10", paymentFrequency: "Annual" };
  assert.equal(missed(life), "2026-12-10");
  assert.equal(missed(life, "2026-12-10"), null);
  assert.equal(missed(life, "2027-12-10"), null);
  assert.equal(missed({ ...life, startDate: "2020-11-20" }), null, "more than 30 days ago");
  assert.equal(missed({ ...life, startDate: "2026-12-10" }), null, "the first premium was paid at purchase");
  assert.equal(missed({ ...life, startDate: "2020-12-26" }), null, "due today");
  assert.equal(missed({ ...life, premiumPayingTerm: "5 years" }), null, "premiums have ended");
  assert.equal(missed({ ...life, paymentFrequency: "Single" }), null);
  assert.equal(missed({ ...life, paymentFrequency: "Monthly" }), null, "usually paid automatically");
  assert.equal(missed({ ...life, paymentFrequency: "Monthly" }, "2026-11-10"), "2026-12-10");
  assert.equal(missed({ ...life, paymentFrequency: "Monthly", nextPremiumDueDate: "2026-12-10" }), "2026-12-10");
  assert.equal(missed({ coverageType: "Two-Wheeler Insurance", startDate: "2025-12-20", expiryDate: "2026-12-19" }), null, "expired");
});
