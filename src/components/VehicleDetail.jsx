/*
 * Documents → Vehicle & Travel → Vehicle → one vehicle: its documents and Download / Share (the page header names the
 * vehicle, so no details card). A driving licence keeps its details card.
 */
import { CalendarDays, CarFront, IdCard, UserRound } from "lucide-react";
import { formatEventDate } from "../eventDates.js";
import AssetDetail from "./AssetDetail.jsx";
import { normalizedBirthDate } from "./extractedFieldDisplay.mjs";
import { maskedPlate, vehicleCategory } from "./vehicleRecords.mjs";

const spacedPlate = (number) => String(number || "").toUpperCase()
  .replace(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{1,4})$/, (_, state, rto, series, digits) => [state, rto, series, digits].filter(Boolean).join(" "));

/** row: a vehicleRows() entry; owner: display name of its owner / holder; documentName(item) names each paper. */
export default function VehicleDetail({ row, owner, documentName, ...props }) {
  const licence = row.type === "Driving Licence";
  const Icon = licence ? IdCard : CarFront;
  const date = normalizedBirthDate(row.registrationDate || "");
  const facts = [
    [Icon, "Type", [licence ? "Driving Licence" : row.subtype || vehicleCategory(row.type)?.one || "Vehicle",
      row.fuel && `(${row.fuel})`].filter(Boolean).join(" ")],
    [IdCard, licence ? "Licence No." : "Reg. No.", row.number && maskedPlate(row.number), row.number && spacedPlate(row.number)],
    [UserRound, licence ? "Holder" : "Owner", owner],
    [CalendarDays, "Reg. Date", date.length === 10 ? formatEventDate(date) : row.registrationDate],
  ];
  return <AssetDetail title={row.company} Icon={Icon} facts={licence ? facts : null} heading={licence ? "Licence Documents" : "Vehicle Documents"} thumbnailCards
    documents={row.documents} documentName={documentName}
    viewerSubtitle={(item) => [documentName(item), maskedPlate(row.number)].filter(Boolean).join(" • ")} {...props} />;
}
