import { Navigate, useLocation } from "react-router-dom";

export { default as ScanDetails, statusLabels } from "./components/ScanDetails.jsx";

export default function DocumentScannerPage() {
  const { state } = useLocation();
  return <Navigate to="/documents" replace state={state} />;
}
