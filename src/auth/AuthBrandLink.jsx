import { Link } from "react-router-dom";
import familyKitLogo from "../assets/images/familykit-logo.svg";

export default function AuthBrandLink({ className = "" }) {
  return (
    <Link to="/" className={`fk-auth-brand ${className}`} aria-label="FamilyKit home">
      <img src={familyKitLogo} alt="" />
      FamilyKit
    </Link>
  );
}
