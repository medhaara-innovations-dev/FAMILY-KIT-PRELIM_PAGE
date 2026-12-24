const aliases = {
  bankname: "bankName", nameofbank: "bankName", holders: "holders", holdername: "holders",
  accountholdername: "holders", accountholdersname: "holders", accounttype: "accountType",
  typeofaccount: "accountType", accountnumber: "suffix", accountno: "suffix",
};

export function maskedBankFields(extracted) {
  const fields = {};
  for (const row of extracted?.details || []) {
    const key = aliases[String(row.fieldKey || row.label).toLowerCase().replace(/[^a-z]/g, "")];
    const value = String(row.value || "").trim();
    if (!key || !value) continue;
    if (key === "suffix") fields.suffix = value.match(/\d{4}$/)?.[0];
    else fields[key] = value;
  }
  return fields;
}

const banks = [
  [/\b(?:HDFC|housing development finance corporation)\b/i, "HDFC", "HDFC Bank", "#e76920"],
  [/\b(?:SBI|state bank of india)\b/i, "SBI", "SBI Bank", "#0062cc"],
  [/\bICICI\b/i, "ICICI", "ICICI Bank", "#300b8a"],
];

function bankIdentity(name) {
  const match = banks.find(([pattern]) => pattern.test(name));
  if (match) return { initials: match[1], title: match[2], color: match[3] };
  const initials = name.split(/\s+/).map(word => word[0]).join("").slice(0,5).toUpperCase();
  return { initials, title: name || "Bank Account", color: "#0062cc" };
}

export function bankDocumentLabel(item) {
  const kind = item.bankSummary?.documentKind;
  if (kind === "Bank Statement" || kind === "Cancelled Cheque") return kind;
  if (kind === "Bank Passbook") return "Bank Account";
  const text = [item.subcategory, item.documentType, item.title, item.fileName].join(" ").replace(/[_-]/g, " ");
  if (/\bstatement\b/i.test(text)) return "Bank Statement";
  if (/\bcancelled cheque\b/i.test(text)) return "Cancelled Cheque";
  return "Bank Account";
}

export function bankAccounts(records, details, profiles) {
  const groups = new Map();
  for (const item of records) {
    const fields = item.bankSummary || details.get(item.documentId) || maskedBankFields(item.sharedDetails?.extracted);
    // Only the owner's scanner can establish a match. Last four digits are display-only.
    const groupId = !item.sharedSource && !item.reviewPending && item.bankSummary?.groupId;
    const key = groupId ? JSON.stringify([item.memberId, groupId]) : item.documentId;
    if (!groups.has(key)) groups.set(key, { items: [], fields: {} });
    const group = groups.get(key);
    group.items.push(item);
    for (const [field, value] of Object.entries(fields)) {
      if (value && !group.fields[field]) group.fields[field] = value;
    }
  }
  return [...groups.values()].map(({ items, fields }) => {
    items.sort((a,b) => Number(bankDocumentLabel(a) !== "Bank Account") - Number(bankDocumentLabel(b) !== "Bank Account"));
    const item = items[0];
    const profile = profiles.find(p => p.id === item.memberId);
    const type = fields.accountType || "";
    const bank = fields.bankName || banks.find(([pattern]) => pattern.test([item.title, item.fileName].join(" ")))?.[1] || "";
    return {
      ...bankIdentity(bank), items,
      type: /^savings?$/i.test(type) ? "Savings Account" : /^current$/i.test(type) ? "Current Account" : type,
      holder: fields.holders || item.identitySummary?.holderName || profile?.name || "",
      relation: profile?.label || "Family",
      suffix: String(fields.suffix || item.identitySummary?.identifierSuffix || "").match(/\d{4}$/)?.[0],
    };
  });
}

export function matchingDocuments(account, query) {
  const matches = values => values.join(" ").toLowerCase().includes(query);
  if (!query || matches([account.title, account.type, account.holder, account.relation, account.suffix])) return account.items;
  return account.items.filter(item => matches([bankDocumentLabel(item), item.fileName, item.title]));
}
