import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";

export const dayNumber = (value) => {
  const iso = normalizedBirthDate(value);
  return iso.length === 10 ? Date.parse(iso) / 86400000 : NaN;
};

// A premium the member marked as paid; its value is the due date that payment covered.
export const premiumPaidFieldId = "familykit-premium-paid-due";
export const premiumPaidThrough = (customFields) =>
  dayNumber(customFields?.find(({ id }) => id === premiumPaidFieldId)?.value);

export function singlePremiumPolicy(policy) {
  return /\b(?:single|one[ -]?time|lump[ -]?sum)\b/i.test(policy.paymentFrequency || "")
    || /\bsingle[ -]premium\b/i.test([policy.planName, policy.coverageType].filter(Boolean).join(" "));
}

const lifePolicy = (type) => /\b(?:life|term|endowment|ulip|whole life|money back|pension|annuity)\b/i.test(type);
const frequencyMonths = (frequency = "") => /\b(?:1\s*month|monthly|per month|every month)\b/i.test(frequency) ? 1
  : /\b(?:3\s*months?|quarterly)\b/i.test(frequency) ? 3
    : /\b(?:6\s*months?|half[ -]?yearly|semi[ -]?annual(?:ly)?)\b/i.test(frequency) ? 6
      : /\b(?:12\s*months?|annual(?:ly)?|yearly|per year)\b/i.test(frequency) ? 12 : 0;

// The same calendar day `months` later (31 Jan + 1 month → 28/29 Feb).
function addMonths(day, months) {
  const date = new Date(day * 86400000);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)) / 86400000;
}

/**
 * The next premium or renewal still to pay, from the dates printed on the policy and today's date.
 * Returns { day, kind: "premium" | "renewal", printed }, { kind: "renewed" | "complete" } when nothing is left to pay,
 * or null (single premium, expired or unknown).
 * paidThrough: the due date covered by the member's latest "Mark as paid" (premiumPaidThrough), if any.
 */
export function premiumSchedule(policy, documentType, renewalCaption, today, paidThrough = NaN) {
  const expiry = dayNumber(policy.expiryDate);
  if (singlePremiumPolicy(policy) || (Number.isFinite(expiry) && expiry < today)) return null;

  const type = [policy.coverageType, policy.planName, documentType].filter(Boolean).join(" ");
  const life = lifePolicy(type);
  const start = [policy.commencementDate, policy.inceptionDate, policy.startDate].map(dayNumber).find(Number.isFinite);
  const months = frequencyMonths(policy.paymentFrequency);
  // Premiums stop at the last premium date, or when the premium paying term ("10 years") ends.
  const termYears = Number(String(policy.premiumPayingTerm || "").match(/\b(\d{1,2})\s*(?:years?|yrs?)\b/i)?.[1]);
  const lastPremium = dayNumber(policy.lastPremiumDueDate);
  const payEnd = Number.isFinite(lastPremium) ? lastPremium
    : Number.isFinite(termYears) && Number.isFinite(start) ? addMonths(start, termYears * 12) - 1 : NaN;
  const open = (due) => Number.isFinite(due) && due >= today && !(due <= paidThrough)
    && (!Number.isFinite(expiry) || due <= expiry);
  const payable = (due) => open(due) && (!Number.isFinite(payEnd) || due <= payEnd);

  const explicit = dayNumber(policy.nextPremiumDueDate);
  if (payable(explicit)) return { day: explicit, kind: "premium", printed: true };
  const renewal = dayNumber(policy.renewalDate);
  const printedRenewal = Number.isFinite(renewal) && !/\bfrom policy (?:start|expiry)\b/i.test(renewalCaption || "");
  if (printedRenewal && open(renewal)) return { day: renewal, kind: life ? "premium" : "renewal", printed: true };

  // Instalments: count forward from the printed due date (or the policy start) by the printed frequency.
  const anchor = Number.isFinite(explicit) ? explicit : printedRenewal && life ? renewal : start;
  if (months && Number.isFinite(anchor)) {
    let due = anchor;
    for (let step = 1; step <= 1200 && (due < today || due <= paidThrough); step += 1) due = addMonths(anchor, step * months);
    if (payable(due)) return { day: due, kind: "premium", printed: false };
  }
  // Non-life cover (motor, health, travel, home, personal accident…) renews on its expiry date when no renewal date is printed.
  if (!life && open(expiry)) return { day: expiry, kind: "renewal", printed: false };
  // Nothing left to pay: the renewal was marked paid (the renewed policy is still to be uploaded) or premiums have ended.
  if (!life && expiry <= paidThrough) return { day: NaN, kind: "renewed" };
  if (payEnd < today || payEnd <= paidThrough) return { day: NaN, kind: "complete" };
  return null;
}

// How long an unpaid bill or premium stays on Home after its due date.
export const OVERDUE_DAYS = 30;

/**
 * The due date of a premium missed in the last OVERDUE_DAYS, or NaN. The first premium (on the start date) was paid when
 * the policy was bought. A monthly premium worked out from the policy is usually debited automatically, so it counts only
 * once the member has marked a premium of this policy as paid.
 */
export function missedPremiumDay(policy, documentType, renewalCaption, today, paidThrough = NaN) {
  const expiry = dayNumber(policy.expiryDate);
  if (Number.isFinite(expiry) && expiry < today) return NaN;
  const missed = premiumSchedule(policy, documentType, renewalCaption, today - OVERDUE_DAYS, paidThrough);
  if (missed?.kind !== "premium" || missed.day >= today) return NaN;
  const starts = [policy.commencementDate, policy.inceptionDate, policy.startDate].map(dayNumber);
  if (starts.some((start) => start >= missed.day)) return NaN;
  if (!missed.printed && frequencyMonths(policy.paymentFrequency) === 1 && !Number.isFinite(paidThrough)) return NaN;
  return missed.day;
}

export function premiumDueDay(policy, documentType, renewalCaption, today, paidThrough) {
  return premiumSchedule(policy, documentType, renewalCaption, today, paidThrough)?.day ?? NaN;
}
