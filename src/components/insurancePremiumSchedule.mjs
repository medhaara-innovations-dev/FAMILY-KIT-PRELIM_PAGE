import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";

export const dayNumber = (value) => {
  const iso = normalizedBirthDate(value);
  return iso.length === 10 ? Date.parse(iso) / 86400000 : NaN;
};

export function singlePremiumPolicy(policy) {
  return /\b(?:single|one[ -]?time)\b/i.test(policy.paymentFrequency || "");
}

export function premiumDueDay(policy, documentType, renewalCaption, today) {
  const expiry = dayNumber(policy.expiryDate);
  if (singlePremiumPolicy(policy) || (Number.isFinite(expiry) && expiry < today)) return NaN;

  const explicit = dayNumber(policy.nextPremiumDueDate);
  const renewal = dayNumber(policy.renewalDate);
  const type = [policy.coverageType, policy.planName, documentType].filter(Boolean).join(" ");
  const health = /\bhealth\b/i.test(type);
  const recurringLife = /\b(?:life|term)\b/i.test(type);
  const printedRenewal = Number.isFinite(renewal) && !/\bfrom policy (?:start|expiry)\b/i.test(renewalCaption || "");
  const withinTerm = due => Number.isFinite(due) && due >= today && (!Number.isFinite(expiry) || due <= expiry);

  if (withinTerm(explicit)) return explicit;
  if (!Number.isFinite(explicit) && printedRenewal && withinTerm(renewal)) return renewal;
  // Health coverage renewal is bounded by the recorded coverage expiry.
  if (health && !Number.isFinite(explicit)) return withinTerm(expiry) ? expiry : NaN;

  const frequency = policy.paymentFrequency || "";
  const months = /\b(?:1\s*month|monthly|per month|every month)\b/i.test(frequency) ? 1
    : /\b(?:3\s*months?|quarterly)\b/i.test(frequency) ? 3
      : /\b(?:6\s*months?|half[ -]?yearly|semi[ -]?annual(?:ly)?)\b/i.test(frequency) ? 6
        : /\b(?:12\s*months?|annual(?:ly)?|yearly|per year)\b/i.test(frequency) ? 12 : 0;
  const anchorDay = Number.isFinite(explicit) ? explicit
    : printedRenewal && recurringLife ? renewal
      : recurringLife ? [policy.commencementDate, policy.inceptionDate, policy.startDate].map(dayNumber).find(Number.isFinite) : NaN;
  if (!months || !Number.isFinite(anchorDay)) return NaN;

  const anchor = new Date(anchorDay * 86400000);
  const current = new Date(today * 86400000);
  const monthDelta = (current.getUTCFullYear() - anchor.getUTCFullYear()) * 12
    + current.getUTCMonth() - anchor.getUTCMonth();
  const occurrence = (offset) => {
    const year = anchor.getUTCFullYear();
    const month = anchor.getUTCMonth() + offset;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return Date.UTC(year, month, Math.min(anchor.getUTCDate(), lastDay)) / 86400000;
  };
  const offset = Math.max(0, Math.floor(monthDelta / months) * months);
  const candidate = occurrence(offset);
  const due = candidate < today ? occurrence(offset + months) : candidate;
  return withinTerm(due) ? due : NaN;
}
