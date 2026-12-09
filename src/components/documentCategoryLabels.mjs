const labels = new Map([
  ["Bills & Warranties", "Invoice & Warranties"],
  ["Education & Career", "Education & Work"],
  ["Property & Home", "Property"],
  ["Health & Records", "Medical Records"],
  ["Legal & Family", "Legal"],
]);

export function documentCategoryLabel(category) {
  return labels.get(category) ?? category;
}
