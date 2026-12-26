const structural = new Set(["title", "documentType", "label", "fieldKey", "policyCaptions", "shareCaption", "printedLabels", "productSummary", "lastFourDigits", "childNameSource"]);
const invoiceAmounts = new Set(["invoiceTotal", "taxAmount", "purchasePrice", "lineTotal", "finalPayable"]);
export const isIncomeOrEwsCertificate = (type) => type === "Income Certificate" || type === "EWS Certificate";
const captionFor = (key) => key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (letter) => letter.toUpperCase());
const policyLabels = {
  policyholder: "Policyholder / Proposer", insurer: "Insurer", planName: "Plan name",
  inceptionDate: "Policy inception date", startDate: "Policy start date", expiryDate: "Policy expiry date",
  premium: "Premium amount", paymentFrequency: "Payment frequency",
  vehicleRegistrationNumber: "Vehicle registration number", vehicleMake: "Vehicle make", vehicleModel: "Vehicle model",
  premiumPayingTerm: "Premium paying term", lastPremiumDueDate: "Last premium due date",
};

const educationOrder = [
  "studentName", "fatherName", "qualification", "specialization", "rollNumber", "marksObtained",
  "percentage", "cgpa", "sgpa", "manualEducationResult", "rank", "grade", "passingYear", "institution",
  "institutionCity", "institutionDistrict", "board", "classesAttended", "studyPeriod", "dateOfBirth", "issueDate",
];

export function reviewDocumentRows(extracted, { education = false, manualEducationResult = false } = {}) {
  const rows = [];
  function visit(node, path, groups) {
    for (const [key, value] of Object.entries(node ?? {})) {
      if (structural.has(key)) continue;
      const fieldPath = [...path, key];
      const percentageCaption = key === "value" && node.fieldKey === "percentage"
        ? node.label?.replace(/\(\s*%\s*\)|%/g, "").trim() : null;
      const rowLabel = key === "value" && (node.fieldKey === "percentage"
        ? (/\p{L}/u.test(percentageCaption || "") ? percentageCaption : captionFor(node.fieldKey))
        : node.label || (node.fieldKey && captionFor(node.fieldKey)));
      const label = Array.isArray(node) ? `Entry ${Number(key) + 1}` : rowLabel || captionFor(key);
      if (value && typeof value === "object") {
        const nextGroups = key === "details" && Array.isArray(value) ? groups
          : [...groups, label];
        visit(value, fieldPath, nextGroups);
      } else if (typeof value === "string" && (value.trim() ||
        (extracted?.documentType === "Birth Certificate" && key === "value" && node.fieldKey === "childName"))) {
        const groupLabel = rowLabel && groups.length === 1 && /^Entry \d+$/.test(groups[0])
          ? label : [...groups, label].join(" · ");
        const policyCaption = path[0] === "advisorContact" || (path[0] === "policy" && key === "renewalDate")
          ? extracted.policyCaptions?.[key] : null;
        rows.push({ path: fieldPath, label: policyCaption || groupLabel, fieldKey: key === "value" ? node.fieldKey : key });
      }
    }
  }
  visit(extracted, [], []);
  if (education) {
    const fields = new Map(rows.map((row) => [row.fieldKey, row]));
    if (manualEducationResult && fields.has("marksObtained") && !["percentage", "cgpa", "sgpa"].some((key) => fields.has(key))) {
      fields.set("manualEducationResult", { fieldKey: "manualEducationResult", label: "Percentage / CGPA", path: [] });
    }
    return educationOrder.flatMap((key) => fields.has(key) ? [fields.get(key)] : []);
  }
  if (Array.isArray(extracted?.products) && ["Purchase Invoice", "Manufacturer Warranty", "Extended Warranty"].includes(extracted.documentType)) {
    const invoice = extracted.documentType === "Purchase Invoice";
    return rows.filter(({ fieldKey, path }) => !invoice || !invoiceAmounts.has(fieldKey)
      || (path[0] === "invoice" && fieldKey === "invoiceTotal")).map((row) => {
      const [section, productIndex, group, warrantyIndex, subsection, componentIndex] = row.path;
      const caption = captionFor(row.fieldKey);
      if (section === "invoice") {
        const label = row.fieldKey === "invoiceTotal" ? "Total Amount"
          : row.fieldKey === "purchaseDate" ? "Purchase Date"
            : extracted.invoice?.printedLabels?.[row.fieldKey] || caption;
        return { ...row, label };
      }
      if (section !== "products") return row;
      const product = extracted.products[productIndex];
      const prefixes = [];
      if (extracted.products.length > 1) {
        prefixes.push(product.productName || product.modelNumber || `Product ${Number(productIndex) + 1}`);
      }
      if (group === "warranties") {
        const warranty = product.warranties[warrantyIndex];
        if (product.warranties.length > 1) prefixes.push(`Warranty ${Number(warrantyIndex) + 1}`);
        if (subsection === "components" && warranty.components.length > 1) {
          prefixes.push(warranty.components[componentIndex]?.component || `Component ${Number(componentIndex) + 1}`);
        }
        prefixes.push(subsection === "components"
          ? (row.fieldKey === "component" ? "Component" : `Component ${caption.toLowerCase()}`)
          : `Warranty ${caption.toLowerCase()}`);
      } else prefixes.push(caption);
      return { ...row, label: prefixes.join(" · ") };
    });
  }
  if (extracted?.policy) {
    const headline = ({ fieldKey }) => ["policyholder", "insurer", "planName"].includes(fieldKey);
    const policies = [...Object.keys(policyLabels), "sumInsured", "nextPremiumDueDate"].flatMap((key) => rows.filter(({ path }) =>
      path[0] === "policy" && path[1] === key).map((row) =>
      ({ ...row, label: extracted.policyCaptions?.[key] || policyLabels[key] || captionFor(key) })));
    const related = (group) => rows.filter(({ path }) => path[0] === group);
    return [
      ...policies.filter(headline),
      ...related("coveredMembers").map((row) => ({ ...row, label: `Insured member ${Number(row.path[1]) + 1}` })),
      ...policies.filter((row) => !headline(row)),
      ...related("nominees").map((row) => row.fieldKey === "share"
        ? { ...row, label: extracted.nominees[row.path[1]]?.shareCaption || row.label }
        :
        ({ ...row, label: `Nominee ${Number(row.path[1]) + 1} · ${row.fieldKey === "dateOfBirth" ? "Date of birth" : captionFor(row.fieldKey)}` })),
      ...related("advisorContact").map((row) => ({ ...row,
        label: extracted.policyCaptions?.[row.fieldKey] || (row.fieldKey === "name" ? "Advisor name" : "Advisor mobile number") })),
    ];
  }
  if (extracted?.documentType === "Ration Card") {
    return rows.map((row) => row.path[0] === "familyMembers"
      ? { ...row, label: `Family member ${Number(row.path[1]) + 1}`, fieldKey: "name" } : row);
  }
  if (extracted?.documentType === "Driving Licence") {
    const sectionOrder = { details: 0, vehicleClasses: 1, licenceValidity: 2 };
    return rows.filter(({ path }) => path[0] !== "licenceValidity" || path[2] === "date")
      .sort((a, b) => (sectionOrder[a.path[0]] ?? 3) - (sectionOrder[b.path[0]] ?? 3)).map((row) => {
      const [group, index] = row.path;
      if (group === "vehicleClasses") return { ...row, label: `Class of vehicle · ${Number(index) + 1}` };
      if (group === "licenceValidity") {
        const scope = extracted.licenceValidity[index]?.scope;
        return { ...row, label: scope ? `Licence validity · ${scope}` : "Licence validity" };
      }
      return row;
    });
  }
  return rows;
}

export function replaceReviewValue(node, [key, ...rest], value) {
  const copy = Array.isArray(node) ? [...node] : { ...node };
  copy[key] = rest.length ? replaceReviewValue(node[key], rest, value) : value;
  return copy;
}
