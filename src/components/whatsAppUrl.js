// Numbers saved without "+" but with the country code ("919876543210") need the "+" to be dialled.
export function getDialNumber(mobile) {
  const value = String(mobile ?? "").trim();
  return /^91\d{10}$/.test(value) ? `+${value}` : value;
}

export function getWhatsAppUrl(mobile) {
  const value = String(mobile ?? "").trim();
  const digits = value.replace(/\D/g, "");
  if (!digits) return null;

  const number = !value.startsWith("+") && digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${number}`;
}
