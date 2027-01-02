// Budget amounts are whole paise everywhere, so totals never pick up rounding errors.
export const SELF_ID = "PROFILE#SELF";
export const CONNECTED_ID = "connected";

export const INDIVIDUAL_CATEGORIES = ["Mobile", "Bike / Vehicle", "Personal shopping", "Food & dining", "Health",
  "Education", "Travel", "Entertainment", "Insurance", "Other"];
export const FAMILY_CATEGORIES = ["Grocery", "Milk", "Electricity", "Water", "Cooking gas", "Internet & TV", "Rent & home",
  "House help", "Household items", "Movies & outings", "Festivals & functions", "Other"];

const whole = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (paise) => `${paise < 0 ? "−" : ""}₹${(paise % 100 ? exact : whole).format(Math.abs(paise) / 100)}`;

/** Short amount for chart labels: ₹950, ₹42.4K, ₹1.5L, ₹2Cr. */
export function shortMoney(paise) {
  const rupees = paise / 100;
  for (const [size, unit] of [[1e7, "Cr"], [1e5, "L"], [1e3, "K"]]) {
    if (rupees >= size) return `₹${Number((rupees / size).toFixed(1))}${unit}`;
  }
  return `₹${Math.round(rupees)}`;
}

/** "1,000.50" → 100050, or null when it is not an amount. */
export function parseAmount(text) {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(text).replace(/[,\s₹]/g, ""));
  return match ? Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0")) : null;
}

export const amountText = (paise) => paise % 100 ? (paise / 100).toFixed(2) : String(paise / 100);

export function shiftMonth(month, by) {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 + by;
  return `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, "0")}`;
}

const monthFormats = {
  label: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", year: "numeric" }),
  short: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short" }),
};
export const monthLabel = (month, style = "label") => monthFormats[style].format(new Date(`${month}-01`));
export const isMonth = (value) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(value || "");

const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The family member (from this user's own list) an expense belongs to, as one id per person. */
export function personIdOf({ member }, people) {
  if (!member) return null;
  if (people.some(({ memberId }) => memberId === member.id)) return member.id;
  if (member.id === CONNECTED_ID) return people.find(({ isConnected }) => isConnected)?.memberId || CONNECTED_ID;
  // Both accounts can keep a profile of the same child. Shared expenses join the one with that name.
  if (member.id.startsWith("shared:") && member.name) {
    const matches = people.filter((person) => person.memberId !== SELF_ID && !person.isConnected && sameName(person.name, member.name));
    if (matches.length === 1) return matches[0].memberId;
  }
  return member.id;
}

const sum = (items) => items.reduce((total, { amountPaise }) => total + amountPaise, 0);
const largestFirst = (groups) => [...groups].map(([name, items]) => ({ name, amountPaise: sum(items), count: items.length }))
  .sort((a, b) => b.amountPaise - a.amountPaise || a.name.localeCompare(b.name));
function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) || []), item]);
  return groups;
}

/** Totals of one month. Each expense is either individual or family, so nothing is counted twice. */
export function summarize(expenses, month, people = []) {
  const items = expenses.filter(({ date }) => date.startsWith(month));
  const family = items.filter(({ expenseType }) => expenseType === "family");
  const individual = items.filter(({ expenseType }) => expenseType !== "family");
  const byPerson = groupBy(individual, (item) => personIdOf(item, people));
  const known = people.map((person) => ({ ...person, amountPaise: sum(byPerson.get(person.memberId) || []) }));
  const others = [...byPerson].filter(([id]) => !people.some(({ memberId }) => memberId === id))
    .map(([id, rows]) => ({ memberId: id, name: rows[0].member.name || "Family member", outside: true, amountPaise: sum(rows) }));
  return { items, total: sum(items), individual: sum(individual), family: sum(family),
    members: [...known, ...others], categories: largestFirst(groupBy(items, ({ category }) => category)) };
}

export const spentPercent = (spent, budget) => budget > 0 ? Math.round(spent / budget * 100) : null;

export const personName = (person) => person?.memberId === SELF_ID ? person.name || "Me" : person?.name || "Family member";

export function filterExpenses(expenses, { month, scope, member, query, people }) {
  const words = (query || "").trim().toLowerCase();
  return expenses.filter((item) => item.date.startsWith(month)
    && (!scope || item.expenseType === scope)
    && (!member || personIdOf(item, people) === member)
    && (!words || [item.title, item.category, item.notes, nameFor(item, people)].some((text) => text?.toLowerCase().includes(words))));
}

export function nameFor(item, people) {
  if (item.expenseType === "family") return "Family";
  const id = personIdOf(item, people);
  return personName(people.find(({ memberId }) => memberId === id) || { memberId: id, name: item.member?.name });
}

// A cell that starts like a formula would run in a spreadsheet, so it is kept as text.
const cell = (value) => {
  const text = String(value ?? "");
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
};
export function expensesCsv(expenses, people) {
  const rows = expenses.map((item) => [item.date, item.expenseType === "family" ? "Family" : "Individual",
    item.expenseType === "family" ? "" : nameFor(item, people), item.category, item.title, item.notes].map(cell)
    .toSpliced(5, 0, (item.amountPaise / 100).toFixed(2)));
  return "\uFEFF" + [["Date", "Type", "Member", "Category", "Title", "Amount (INR)", "Notes"].map(cell), ...rows]
    .map((row) => row.join(",")).join("\r\n");
}

// "Expense added" is shown on the screen the user returns to. Kept in memory only, and shown once.
let notice = null;
export const leaveNotice = (value) => { notice = value; };
export const peekNotice = () => notice;
