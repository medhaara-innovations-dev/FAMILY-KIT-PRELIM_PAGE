const companyBrands = new Map([
  ["hdfc life insurance company limited", "HDFC Life"],
  ["hdfc life insurance company ltd", "HDFC Life"],
  ["hdfc life insurance", "HDFC Life"],
  ["hdfc life", "HDFC Life"],
  ["tata aia life insurance company limited", "Tata AIA"],
  ["tata aia life insurance company ltd", "Tata AIA"],
  ["tata aia life insurance", "Tata AIA"],
  ["tata aia", "Tata AIA"],
  ["life insurance corporation of india", "LIC"],
  ["lic of india", "LIC"],
  ["lic", "LIC"],
  ["icici prudential life insurance company limited", "ICICI Prudential"],
  ["icici prudential life insurance company ltd", "ICICI Prudential"],
  ["icici prudential life insurance", "ICICI Prudential"],
  ["icici prudential", "ICICI Prudential"],
  ["star health and allied insurance company limited", "Star Health"],
  ["star health and allied insurance company ltd", "Star Health"],
  ["star health and allied insurance", "Star Health"],
  ["star health", "Star Health"],
  ["niva bupa health insurance company limited", "Niva Bupa"],
  ["niva bupa health insurance company ltd", "Niva Bupa"],
  ["niva bupa health insurance", "Niva Bupa"],
  ["niva bupa", "Niva Bupa"],
  ["care health insurance limited", "Care Health"],
  ["care health insurance ltd", "Care Health"],
  ["care health insurance", "Care Health"],
  ["care health", "Care Health"],
]);

export function insuranceCompanyDisplay(value) {
  const name = typeof value === "string" ? value.trim() : "";
  const key = name.toLowerCase().replace(/\./g, "").replace(/&/g, " and ").replace(/\s+/g, " ").trim();
  return companyBrands.get(key) || name;
}

export function insuranceCardDisplay({ policy, type, profileName }) {
  return {
    category: type === "Vehicle Insurance" ? "Motor Insurance" : type,
    company: insuranceCompanyDisplay(policy?.insurer) || "Company not available",
    plan: policy?.planName?.trim() || "Not available",
    number: String(policy?.policyNumber || "").trim() || "Not available",
    holder: policy?.policyholder?.trim() || profileName || "Not available",
  };
}
