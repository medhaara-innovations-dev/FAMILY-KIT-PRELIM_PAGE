import { ArrowLeft, X } from "lucide-react";
import familyKitLogo from "../assets/images/familykit-logo.svg";

export default function ScannerHeader({ icon = "back", label = "Back", title = "Scan Document", onBack, children }) {
  return <header className="fk-scan-header">
    <button type="button" className="fk-scan-icon" aria-label={label} onClick={onBack}>
      {icon === "close" ? <X size={24} aria-hidden="true" /> : <ArrowLeft size={24} aria-hidden="true" />}
    </button>
    <span className="fk-scan-brand"><img src={familyKitLogo} alt="" />FamilyKit</span>
    <h2 id="fk-document-dialog-title">{title}</h2>
    <div className="fk-scan-header-actions">{children}</div>
  </header>;
}
