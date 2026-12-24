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

/** Savings, Current, Fixed Deposit, Recurring Deposit or Other — from the account type, else the document names. */
export function accountKind(type, items = []) {
  const text = [type, ...items.flatMap(item => [item.subcategory, item.documentType, item.title, item.fileName])]
    .join(" ").replace(/[_-]/g, " ");
  if (/\brecurring deposit\b|\bRD\b/i.test(text)) return "Recurring Deposit";
  if (/\b(?:fixed|term) deposit\b|\bFD\b|\bFDR\b/i.test(text)) return "Fixed Deposit";
  if (/\bcurrent\b/i.test(type)) return "Current";
  if (/\bsavings?\b|\bSB\b/i.test(type) || /\bsavings? (?:bank )?account\b/i.test(text)) return "Savings";
  return "Other";
}

function shortBank(name, identity) {
  if (identity.initials === "SBI") return "SBI";
  return identity.title && identity.title !== "Bank Account" ? identity.title : name || "Bank";
}

function documentKindLabel(item) {
  const label = bankDocumentLabel(item);
  if (label === "Bank Statement") return "Statement";
  if (label === "Cancelled Cheque") return "Cheque";
  if (/deposit/i.test([item.subcategory, item.title, item.fileName].join(" "))) return "Deposit receipt";
  return "Passbook";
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
    const holder = fields.holders || item.identitySummary?.holderName || profile?.name || "";
    const kind = accountKind(type, items);
    const identity = bankIdentity(bank);
    return {
      ...identity, items, kind,
      type: /^savings?$/i.test(type) ? "Savings Account" : /^current$/i.test(type) ? "Current Account" : type,
      holder,
      relation: profile?.label || "Family",
      suffix: String(fields.suffix || item.identitySummary?.identifierSuffix || "").match(/\d{4}$/)?.[0],
      memberId: item.memberId || null,
      name: `${shortBank(bank, identity)} ${kind === "Other" ? "Account" : kind === "Savings" || kind === "Current" ? `${kind} Account` : kind}`,
      documentKinds: [...new Set(items.map(documentKindLabel))],
      joint: /,|&|\band\b/i.test(holder) && !/\bor\b/i.test(holder) ? true : /\bjoint\b/i.test(type),
      pending: items.some(entry => entry.reviewPending),
    };
  });
}

export function matchingDocuments(account, query) {
  const matches = values => values.join(" ").toLowerCase().includes(query);
  if (!query || matches([account.title, account.type, account.holder, account.relation, account.suffix])) return account.items;
  return account.items.filter(item => matches([bankDocumentLabel(item), item.fileName, item.title]));
}
