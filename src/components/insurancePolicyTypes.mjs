const policyTypes = [
  ["Vehicle Insurance", /\b(?:motor|vehicle|auto|automobile|car|bike|two wheeler|four wheeler)\b/i],
  ["Health Insurance", /\b(?:health|medical|mediclaim|hospitali[sz]ation)\b/i],
  ["Life Insurance", /\b(?:life|term insurance|term plan|ulip|endowment|whole life)\b/i],
  ["Travel Insurance", /\btravel\b/i],
  ["Property Insurance", /\b(?:home|property|fire)\b/i],
  ["Personal Accident Insurance", /\bpersonal accident\b/i],
];

export const unknownPolicyType = "Unspecified Type";

export function insurancePolicyType(item, extracted) {
  const policy = extracted?.policy || item.policy;
  for (const value of [policy?.coverageType, extracted?.documentType, item.documentType,
    item.subcategory, policy?.planName, item.title, item.fileName]) {
    if (typeof value !== "string") continue;
    const label = value.replace(/[_-]+/g, " ");
    const known = policyTypes.find(([, pattern]) => pattern.test(label));
    if (known) return known[0];
    if (/\binsurance\b/i.test(label) && /^[\p{L} ]+$/u.test(label)) {
      const type = label.trim().replace(/\s+policy$/i, "");
      if (!/^insurance$/i.test(type) && value === policy?.coverageType) return type;
    }
  }
  return unknownPolicyType;
}

const mainLines = ["Life Insurance", "Health Insurance", "Vehicle Insurance"];

// Display name of a policy line: vehicle policies read as Motor Insurance.
export function insuranceLineLabel(type) {
  return type === "Vehicle Insurance" ? "Motor Insurance" : type === unknownPolicyType ? "Other Insurance" : type;
}

// Life, Health and Motor first, then other lines alphabetically, unspecified last.
export function orderInsuranceTypes(types) {
  const rank = (type) => mainLines.includes(type) ? mainLines.indexOf(type) : type === unknownPolicyType ? 99 : 10;
  return [...types].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
