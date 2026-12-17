import { UserRound } from "lucide-react";

export default function SharedByRow({ name }) {
  return <p className="fk-shared-by-row">
    <UserRound size={18} aria-hidden="true" />
    <span>Shared by {name || "a connected family member"}</span>
  </p>;
}
