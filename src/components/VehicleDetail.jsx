/*
 * Documents → Vehicle & Travel → Vehicle → one vehicle: its details card, its documents and Download / Share.
 */
import { Bike, CalendarDays, CarFront, IdCard, Truck, UserRound } from "lucide-react";
import { formatEventDate } from "../eventDates.js";
import AssetDetail from "./AssetDetail.jsx";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import { maskedPlate } from "./vehicleRecords.mjs";

const ICONS = { Car: CarFront, "Two-Wheeler": Bike, "Other Vehicle": Truck, "Driving Licence": IdCard };
const TYPE_NAMES = { Car: "Car", "Two-Wheeler": "Two Wheeler", "Other Vehicle": "Vehicle", "Driving Licence": "Driving Licence" };
const spacedPlate = (number) => String(number || "").toUpperCase()
  .replace(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/, (_, state, rto, series, digits) => [state, rto, series, digits].filter(Boolean).join(" "));

/** row: a vehicleRows() entry; owner: display name of its owner / holder; documentName(item) names each paper. */
export default function VehicleDetail({ row, owner, documentName, ...props }) {
  const licence = row.type === "Driving Licence";
  const Icon = ICONS[row.type] || CarFront;
  const date = normalizedBirthDate(row.registrationDate || "");
  const facts = [
    [Icon, "Type", [TYPE_NAMES[row.type] || "Vehicle", row.fuel && `(${row.fuel})`].filter(Boolean).join(" ")],
    [IdCard, licence ? "Licence No." : "Reg. No.", row.number && maskedPlate(row.number), row.number && spacedPlate(row.number)],
    [UserRound, licence ? "Holder" : "Owner", owner],
    [CalendarDays, "Reg. Date", date.length === 10 ? formatEventDate(date) : row.registrationDate],
  ];
  return <AssetDetail title={row.company} Icon={Icon} facts={facts} heading={licence ? "Licence Documents" : "Vehicle Documents"}
    documents={row.documents} documentName={documentName}
    viewerSubtitle={(item) => [documentName(item), maskedPlate(row.number)].filter(Boolean).join(" • ")} {...props} />;
}
