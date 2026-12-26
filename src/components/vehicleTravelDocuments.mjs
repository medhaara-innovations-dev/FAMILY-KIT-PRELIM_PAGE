export const vehicleTravelFolder = "Vehicle & Travel";

const travelTypes = [
  ["Train Ticket", /\b(?:train|railway|rail|irctc)\s+(?:e\s+)?(?:ticket|booking|reservation|journey)\b|\brailway reservation\b/],
  ["Bus Ticket", /\b(?:bus|coach)\s+(?:e\s+)?(?:ticket|booking|reservation|journey)\b/],
  ["Flight Ticket", /\b(?:flight|airline|air)\s+(?:e\s+)?(?:ticket|booking|reservation|itinerary)\b/],
  ["Boarding Pass", /\bboarding pass\b/],
  ["Ferry Ticket", /\bferry\s+(?:e\s+)?(?:ticket|booking|reservation)\b/],
  ["Hotel Booking", /\b(?:hotel|accommodation)\s+(?:booking|reservation|confirmation|voucher)\b/],
  ["Travel Itinerary", /\b(?:travel|trip) itinerary\b/],
  ["Travel Ticket", /\b(?:travel|trip)\s+(?:e\s+)?(?:ticket|booking|reservation)\b/],
];

const vehicleTypes = [
  ["Registration Certificate", /\b(?:vehicle registration|registration certificate of vehicle|rc book|vehicle rc)\b/],
  ["PUC Certificate", /\b(?:puc|pucc|pollution under control)\b/],
  ["Vehicle Insurance", /\b(?:motor vehicle|vehicle|motor|car|bike|two wheeler|four wheeler) insurance\b/],
  ["Vehicle Fitness Certificate", /\b(?:vehicle fitness certificate|certificate of fitness)\b/],
  ["Vehicle Permit", /\b(?:vehicle|transport vehicle) permit\b/],
];

const normalize = (value) => String(value || "").toLowerCase().replace(/\.[a-z0-9]+$/i, "")
  .replace(/[^a-z0-9]+/g, " ").trim();

// Driving licences are identity documents: they are listed in Identity & Personal, not with the vehicles.
const drivingLicence = /\bdriv(?:ing|ers?) licen[cs]e\b/;

export function classifyVehicleTravelDocument(item, savedSection) {
  const labels = [item.documentType, item.subcategory, item.title, item.fileName].map(normalize).filter(Boolean);
  for (const label of labels) {
    if (drivingLicence.test(label)) return null;
    const travel = travelTypes.find(([, pattern]) => pattern.test(label));
    if (travel) return { group: "travel", type: travel[0] };
    const vehicle = vehicleTypes.find(([, pattern]) => pattern.test(label));
    if (vehicle) return { group: "vehicle", type: vehicle[0] };
  }
  if (savedSection !== vehicleTravelFolder) return null;
  const type = normalize(item.documentType || item.subcategory);
  if (type === "registration certificate") return { group: "vehicle", type: "Registration Certificate" };
  return { group: /\b(?:travel|trips?)\b/.test(type) ? "travel" : "vehicle",
    type: type && type !== normalize(vehicleTravelFolder) ? type : "" };
}
