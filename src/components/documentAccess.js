import { canonicalCategoryPermissions } from "./documentCategoryLabels.mjs";
import { documentSection } from "./savedDocumentRoute.mjs";

const scopeLevels = (permissions, scope) => scope === "Bills & Renewals" && !permissions?.[scope]
  ? permissions?.["Invoice & Warranties"] : permissions?.[scope];

export const actions = ["download", "share", "edit", "delete"];
export function categoryScope(doc) {
  if (doc.category === "Nominees") return "Nominees";
  const section = documentSection(doc);
  return section === "Invoice & Warranties" && /\b(?:warrant(?:y|ies)|invoice|receipt)\b/i.test(doc.subcategory || "") ? "Warranties" : section;
}

export function documentGrantActions(grant, file) {
  if (!["view", "edit"].includes(grant?.profileAccess)) return null;
  const id = file.id || `${file.scanStatus ? "scan" : "upload"}:${file.documentId}`;
  if (grant.excludedDocumentIds?.includes(id)) return null;
  if (grant.documentAccess === "future" || (["selected", "existing", "categories"].includes(grant.documentAccess) && grant.documentIds?.includes(id))) return grant.documentPermissions?.[id] || [];
  if (grant.documentAccess === "categories") return scopeLevels(canonicalCategoryPermissions(grant.categoryPermissions), categoryScope(file)) ?? null;
  return null;
}

export function savedAccess(grant, files) {
  if (!["view", "edit"].includes(grant?.profileAccess) || !["selected", "existing", "future", "categories"].includes(grant.documentAccess)) return {};
  const available = new Set(files.map(({ id }) => id));
  const ids = grant.documentAccess === "future" ? [...available] : (grant.documentIds || []);
  return Object.fromEntries(ids.filter(id => available.has(id))
    .map(id => [id, grant.documentPermissions?.[id] || []]));
}

export function accessLabel(grant, files) {
  const access = files.map(file => documentGrantActions(grant, file)).filter(level => level !== null);
  if (!access.length) return "No Access";
  if (access.length === files.length && access.every(level => actions.every(action => level.includes(action)))) {
    return "Full Access";
  }
  return access.some(level => level.length) ? "Limited Access" : "View Only";
}

export function toggleFiles(current, ids, levels) {
  const remove = ids.every(id => current[id]);
  const next = { ...current };
  for (const id of ids) {
    if (remove) delete next[id];
    else if (!next[id]) next[id] = levels;
  }
  return next;
}

export function setAction(current, action, enabled) {
  return Object.fromEntries(Object.entries(current).map(([id, level]) =>
    [id, actions.filter(key => key === action ? enabled : level.includes(key))]));
}

export function accessChanged(saved, draft) {
  return Object.keys(saved).length !== Object.keys(draft).length ||
    Object.entries(saved).some(([id, level]) => !draft[id] ||
      actions.some(action => level.includes(action) !== draft[id].includes(action)));
}
