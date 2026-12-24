const labels = new Map([
  ["Bills & Warranties", "Invoice & Warranties"],
  ["Education & Career", "Education & Work"],
  ["Property & Home", "Property"],
  ["Health & Records", "Medical Records"],
  ["Legal & Family", "Legal"],
]);

export function moneySection(category) {
  return ["Finance", "Finance & Tax", "Finance and Tax"].includes(category) ? "Money" : category;
}

export function documentCategoryLabel(category) {
  return labels.get(category) ?? moneySection(category);
}
