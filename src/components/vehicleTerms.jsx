import { Bike, CarFront, IdCard, Truck } from "lucide-react";
import { VEHICLE_TYPES, vehicleTypeLabel } from "./vehicleRecords.mjs";

// Wording for the shared member / type-list screens when they show vehicles.
const ICONS = { Car: CarFront, "Two-Wheeler": Bike, "Other Vehicle": Truck, "Driving Licence": IdCard };
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const icon = (type) => ICONS[type] || CarFront;
const mark = (row) => { const Icon = icon(row.type); return <Icon size={22} />; };
const numberLabel = (row) => row?.type === "Driving Licence" ? "Licence No" : "Reg No";
const countText = (type, count) => type === "Driving Licence" ? plural(count, "Licence", "Licences") : plural(count, "Vehicle", "Vehicles");
const short = { "Registration Certificate": "RC", "Vehicle Insurance": "Insurance", "PUC Certificate": "PUC" };
const stripLabel = (item, row) => !row || row.documents.length === 1 ? row?.company || "Document"
  : `${row.company} • ${short[item.originalTitle] || item.originalTitle}`;

export const vehicleMemberTerms = {
  one: "Vehicle", many: "Vehicles", numberLabel, empty: "No vehicle documents added yet.", section: "vehicle",
  lineLabel: vehicleTypeLabel, chipLabel: vehicleTypeLabel, rank: (type) => VEHICLE_TYPES.indexOf(type), icon, mark, stripLabel,
  total: (rows) => {
    const owned = rows.filter(({ type }) => type !== "Driving Licence").length;
    return owned || !rows.length ? plural(owned, "Vehicle", "Vehicles") : "Driving Licence";
  },
  groupTotal: (list, type) => countText(type, list.length),
};

export const vehicleListTerms = {
  one: "Vehicle", many: "Vehicles", numberLabel, lineLabel: vehicleTypeLabel, tabLabel: vehicleTypeLabel, mark, stripLabel,
  tabsLabel: "Vehicle type", heading: vehicleTypeLabel, countText, nameFirst: true,
};
