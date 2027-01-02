const storageKey = (subject) => `familykit.categories.order.${subject}`;
const AZ = { mode: "az", order: null };

/** This person's saved choice on this phone: { mode: "az" | "mine", order: category names or null }. */
export function readCategorySort(subject, storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(storageKey(subject)));
    if (!Array.isArray(saved?.order)) return AZ;
    return { mode: saved.mode === "mine" ? "mine" : "az", order: saved.order.filter((name) => typeof name === "string") };
  } catch { return AZ; }
}

/** False when the phone cannot store it (private browsing or full storage). */
export function saveCategorySort(subject, sort, storage = globalThis.localStorage) {
  try {
    if (!subject) return false;
    storage.setItem(storageKey(subject), JSON.stringify(sort));
    return true;
  } catch { return false; }
}

/** Categories in the saved order; ones added to the app later follow at the end, removed ones are ignored. */
export function inSavedOrder(categories, order) {
  if (!order) return categories;
  const known = [...new Set(order)].map((name) => categories.find((category) => category.name === name)).filter(Boolean);
  return [...known, ...categories.filter((category) => !known.includes(category))];
}

export function moveItem(list, from, to) {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
