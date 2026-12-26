import { namedMemberIds } from "./insuranceMembers.mjs";

/*
 * Documents → Invoice & Warranties: one row per product. A product's papers (purchase invoice, manufacturer and extended
 * warranties, service receipts) are joined the way the scanner matches household devices: the same serial number (ignoring a printed batch code), or
 * the same model number when either has no serial (brands must not differ), or a device link the user saved. An
 * invoice listing several products appears under each of them.
 */
export const WARRANTY_STATES = ["Under Warranty", "Expiring Soon", "Expired", "No Warranty Info"];
const SOON_DAYS = 60;

const clean = (value) => String(value ?? "").trim();
const code = (value) => clean(value).toUpperCase().replace(/[^A-Z0-9]/g, "");
const word = (value) => clean(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const isoDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(clean(value)) ? clean(value) : "";
const capitalised = (value) => value === value.toUpperCase() && /[A-Z]{4}/.test(value)
  ? value.toLowerCase().replace(/\b\p{L}/gu, (letter) => letter.toUpperCase()) : value;
const rank = (name) => /invoice|receipt|bill/i.test(name) && !/service/i.test(name) ? 0 : /warrant/i.test(name) ? 1 : 2;

export function warrantyState(expiryDate, today) {
  const expiry = isoDay(expiryDate);
  if (!expiry) return "No Warranty Info";
  if (expiry < today) return "Expired";
  const days = (Date.parse(expiry) - Date.parse(today)) / 86400000;
  return days <= SOON_DAYS ? "Expiring Soon" : "Under Warranty";
}

// The products a document is about, with the papers' own dates and parties.
function productsOf(item, extracted) {
  const valueOf = (...keys) => keys.map((key) => clean(extracted?.details?.find(({ fieldKey }) => fieldKey === key)?.value)).find(Boolean) || "";
  const links = Array.isArray(extracted?.householdLinks) ? extracted.householdLinks : [];
  if (Array.isArray(extracted?.products)) {
    const invoice = extracted.invoice || {};
    return extracted.products.map((product, index) => ({
      name: clean(product.productSummary) || clean(product.productName), fullName: clean(product.productName),
      brand: clean(product.brand), model: clean(product.modelNumber), serial: clean(product.serialNumber),
      purchaseDate: isoDay(product.purchaseDate) || isoDay(invoice.purchaseDate), seller: clean(invoice.sellerName) || clean(product.dealerName),
      price: clean(product.finalPayable) || clean(product.lineTotal) || clean(product.purchasePrice),
      buyer: clean(invoice.buyerName),
      expiry: (product.warranties || []).map(({ expiryDate }) => isoDay(expiryDate)).filter(Boolean).sort().pop() || "",
      warranty: (product.warranties || []).map(({ type, duration }) => [type, duration && `(${duration})`].filter(Boolean).join(" ")).filter(Boolean),
      assetId: links.find((link) => Number(link.productIndex) === index)?.assetId || "",
    }));
  }
  return [{
    name: valueOf("productName", "product"), fullName: valueOf("productName", "product"), brand: valueOf("brand"),
    model: valueOf("modelNumber"), serial: valueOf("serialNumber"),
    purchaseDate: isoDay(valueOf("purchaseDate", "invoiceDate", "receiptDate")), seller: valueOf("sellerName", "seller", "supplierName", "provider"),
    price: valueOf("total", "totalAmount"), buyer: valueOf("buyerName", "buyer", "customerName"),
    expiry: isoDay(valueOf("warrantyEndDate", "expiryDate")), warranty: [], assetId: "",
  }];
}

// A serial is often printed beside a batch or date code ("M6G4Z140675 6H41" on the warranty card, "M6G4Z140675" on the
// invoice). Serials match when they are the same, or share a whole part of at least 6 characters.
const serialParts = (value) => new Set(clean(value).split(/[\s,/|;]+/).map(code).filter((part) => part.length >= 6));
function sameSerial(a, b) {
  if (code(a) === code(b)) return true;
  const parts = serialParts(b);
  return [...serialParts(a)].some((part) => parts.has(part));
}

// The scanner's household rule: serials decide when both have one; otherwise model numbers, with no conflicting brand.
function sameProduct(a, b) {
  if (a.assetId && b.assetId) return a.assetId === b.assetId;
  if (a.serial && b.serial) return sameSerial(a.serial, b.serial);
  if (a.brand && b.brand && word(a.brand) !== word(b.brand)) return false;
  if (a.model && b.model) return code(a.model) === code(b.model);
  return false;
}

/**
 * records: the Invoice & Warranties section's documents; details: Map(documentId → extracted, with householdLinks);
 * profiles: name-matching profiles; today: "YYYY-MM-DD".
 * Returns [{ id, title, brand, model, serial, purchaseDate, seller, price, expiry, warranty, state, owner, members, documents }].
 */
export function productRows(records, details, profiles, today) {
  const groups = [];
  for (const item of records.filter((entry) => !entry.reviewPending)) {
    const extracted = item.sharedDetails?.extracted || details.get(item.documentId);
    const paper = extracted?.documentType || item.subcategory || item.title || item.fileName || "Document";
    for (const product of productsOf(item, extracted)) {
      const identified = product.assetId || product.serial || product.model;
      // A paper that fits more than one known product (same model, no serial) is not guessed onto either.
      const fits = identified ? groups.filter((other) => other.products.some((known) => sameProduct(known, product))) : [];
      const group = fits.length === 1 ? fits[0] : null;
      const entry = { item, paper, product, members: namedMemberIds(item, product.buyer ? [product.buyer] : [], [], profiles) };
      if (group) { group.products.push(product); group.entries.push(entry); }
      else groups.push({ products: [product], entries: [entry] });
    }
  }
  return groups.map(({ products, entries }) => {
    entries.sort((a, b) => rank(a.paper) - rank(b.paper));
    const first = (key) => products.find((product) => product[key])?.[key] || "";
    // Invoices carry the purchase details; the longest-running warranty decides the status.
    const invoiceFirst = (key) => entries.find(({ paper, product }) => rank(paper) === 0 && product[key])?.product[key] || first(key);
    const expiry = products.map((product) => product.expiry).filter(Boolean).sort().pop() || "";
    const documents = [...new Map(entries.map(({ item, paper }) => [item.documentId, { ...item, originalTitle: paper }])).values()];
    const name = invoiceFirst("name") || [first("brand"), first("model")].filter(Boolean).join(" ") || documents[0].originalTitle;
    return {
      id: `${documents[0].documentId}:${products[0].serial || products[0].model || products[0].name || 0}`,
      title: capitalised(name), brand: capitalised(first("brand")), model: first("model"), serial: first("serial"),
      purchaseDate: invoiceFirst("purchaseDate"), seller: capitalised(invoiceFirst("seller")), price: invoiceFirst("price"),
      buyer: capitalised(invoiceFirst("buyer")), expiry, warranty: [...new Set(products.flatMap((product) => product.warranty))],
      state: warrantyState(expiry, today), members: [...new Set(entries.flatMap(({ members }) => members))], documents,
    };
  });
}
