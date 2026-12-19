import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import DocumentUploadDialog from "../src/components/DocumentUploadDialog.jsx";
import ScanDetails from "../src/components/ScanDetails.jsx";
import { scannerRequest } from "../src/api/documentScannerApi.js";
import "../src/App.css";

function ScannerFixture() {
  const [documents, setDocuments] = useState([]);
  const [upload, setUpload] = useState(null);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState("");
  async function refresh() {
    try {
      setDocuments((await scannerRequest("")).documents);
      setError("");
    } catch (cause) {
      setError(cause.message);
    }
  }
  useEffect(() => { refresh(); }, []);
  async function open(documentId) {
    try {
      setDetail(await scannerRequest(`/${documentId}`));
    } catch (cause) {
      setError(cause.message);
    }
  }
  return <main>
    <h1>FamilyKit scanner verification</h1>
    <button onClick={() => setUpload({})}>Add a document</button>
    {error && <p role="alert">{error}</p>}
    {documents.map((document) => <section key={document.documentId}>
      <h2>{document.fileName}</h2>
      <button onClick={() => open(document.documentId)}>View Details</button>
      <button onClick={() => setUpload(document)}>Replace original</button>
    </section>)}
    {detail && <ScanDetails document={detail} onClose={() => setDetail(null)} />}
    {upload && <DocumentUploadDialog initialMemberId="PROFILE#SELF"
      replacement={upload.documentId ? upload : undefined}
      onClose={() => { setUpload(null); refresh(); }} />}
  </main>;
}

if (!import.meta.env.DEV || import.meta.env.MODE !== "scanner-mock" ||
    import.meta.env.VITE_SCANNER_API_URL !== "/__scanner_mock" ||
    location.origin !== "http://127.0.0.1:5178") {
  throw new Error("Launch only through the loopback scanner fixture configuration.");
}
createRoot(document.getElementById("root")).render(<MemoryRouter><ScannerFixture /></MemoryRouter>);
