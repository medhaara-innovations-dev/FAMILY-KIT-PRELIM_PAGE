// FamilyKit Budget. The service decides which expenses this user may see; see backend/FamilyKit-Budget.
import { authenticatedFetch } from "../auth/sessionManager.js";
import { eventsApiBase } from "./eventsApi.js";

async function request(path, { method = "GET", body, signal } = {}) {
  const response = await authenticatedFetch(`${eventsApiBase}/budget${path}`, {
    method, signal, cache: "no-store",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Your budget is unavailable. Please try again.");
  return data;
}

const expensePath = (id) => `/expenses/${encodeURIComponent(id)}`;

/** { month, budget: { amountPaise, since } | null, expenses } for `months` months up to and including `month`. */
export const getBudget = (month, months, signal) => request(`?month=${month}&months=${months}`, { signal });
export const saveBudgetLimit = (month, amountPaise) => request("/limit", { method: "PUT", body: { month, amountPaise } });
export const saveExpense = (expense, expenseId) => request(expenseId ? expensePath(expenseId) : "/expenses",
  { method: expenseId ? "PUT" : "POST", body: expense });
export const deleteExpense = (expenseId) => request(expensePath(expenseId), { method: "DELETE" });
export const getBudgetAccess = (signal) => request("/access", { signal });
export const saveBudgetAccess = (access) => request("/access", { method: "PUT", body: access });

/** Uploads a file for an expense that is about to be saved. It is removed after a day if the expense is not saved. */
export async function uploadAttachment(file) {
  const { id, url, fields } = await request("/attachments", { method: "POST", body: { type: file.type } });
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append("file", file);
  const response = await fetch(url, { method: "POST", body: form }).catch(() => null);
  if (!response?.ok) throw new Error("The attachment could not be uploaded. Please try again.");
  return { id, name: file.name };
}

export const attachmentUrl = ({ expenseId, mine }) =>
  request(`${expensePath(expenseId)}/attachment${mine ? "" : "?shared=1"}`).then(({ url }) => url);
