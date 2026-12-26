/*
 * Document folder names. Code and new records use the names users see. Documents, links and sharing permissions saved
 * before the folders were renamed still carry the earlier names, so every stored category is read through
 * canonicalCategory(); the earlier names appear nowhere else.
 */
const earlierNames = new Map([
  ["Bills & Warranties", "Invoice & Warranties"],
  ["Education & Career", "Education & Work"],
  ["Property & Home", "Property"],
  ["Health & Records", "Medical Records"],
  ["Legal & Family", "Legal"],
  ["Finance", "Money"],
  ["Finance & Tax", "Money"],
  ["Finance and Tax", "Money"],
]);

export function canonicalCategory(category) {
  return earlierNames.get(category) ?? category;
}

// Kept for existing callers: the folder label is now the folder name itself.
export const documentCategoryLabel = canonicalCategory;

// Sharing permissions keyed by folder: earlier names are merged into the current ones.
export function canonicalCategoryPermissions(permissions) {
  if (!permissions || typeof permissions !== "object") return permissions;
  const merged = {};
  for (const [key, levels] of Object.entries(permissions)) {
    const name = canonicalCategory(key);
    merged[name] = merged[name] ? [...new Set([...merged[name], ...levels])] : levels;
  }
  return merged;
}
