const isoDay = /^\d{4}-\d{2}-\d{2}$/;

export function warrantyStatus({ startDate, expiryDate }, now = new Date()) {
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, "0")).join("-");
  const start = isoDay.test(startDate) ? startDate : null;
  const expiry = isoDay.test(expiryDate) ? expiryDate : null;
  if (start && expiry && start > expiry) return "Not Available";
  if (start && start > today) return "Upcoming";
  if (!expiry) return "Not Available";
  if (expiry < today) return "Expired";
  return start ? "Active" : "Not Available";
}
