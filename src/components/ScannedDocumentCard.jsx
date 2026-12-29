import { canonicalCategory } from "./documentCategoryLabels.mjs";
import { compactEducationTitle } from "./compactEducationTitle.mjs";
import { useState } from "react";
import { DOCUMENT_SAVED } from "../api/documentsApi.js";
import { deleteScan, downloadScan, scannerRequest } from "../api/documentScannerApi.js";
import { ScanDetails, statusLabels } from "../DocumentScannerPage.jsx";
import { downloadOriginals, originalEntry } from "./downloadOriginals.mjs";

export default function ScannedDocumentCard({ item, profileName, inlineDetails = false, onViewRecords, onManage }) {
  const [details, setDetails] = useState(null);
  const [loadingView, setLoadingView] = useState(false);
  const [viewError, setViewError] = useState("");

  async function view(documentId, action = "view") {
    setViewError("");
    setLoadingView(true);
    try {
      if (action === "delete") {
        await deleteScan(documentId);
        setDetails(null);
        window.dispatchEvent(new Event(DOCUMENT_SAVED));
      } else if (action === "download") await downloadOriginals([originalEntry(item, item.title || item.subcategory, (doc) => downloadScan(doc.documentId))]);
      else setDetails(await scannerRequest(`/${encodeURIComponent(documentId)}`));
    } catch (error) {
      setViewError(error.message);
    } finally {
      setLoadingView(false);
    }
  }

  const detailsView = details && <ScanDetails document={details} onClose={() => setDetails(null)} />;

  return <>
    <article className="fk-cat-document-group fk-cat-scan-card" key={item.documentId}>
      <div>
        <h4>{inlineDetails ? (item.education || canonicalCategory(item.category) === "Education & Work"
          ? compactEducationTitle(item.title || item.subcategory) || item.fileName
          : item.title || item.subcategory || item.fileName) : item.fileName}</h4>
        <p>{profileName && `${profileName} · `}{statusLabels[item.scanStatus] || item.scanStatus}</p>
      </div>
      <div className="fk-scanner-actions">
        {onViewRecords && <button type="button" onClick={onViewRecords}>View Records</button>}
        {item.scanStatus === "READY" && <button type="button" disabled={loadingView}
          aria-expanded={inlineDetails ? Boolean(details) : undefined}
          onClick={() => inlineDetails && details ? setDetails(null) : view(item.documentId)}>
          {inlineDetails ? (details ? "Hide details" : "View details") : "View"}
        </button>}
        <button type="button" disabled={loadingView} onClick={() => view(item.documentId, "download")}>Download original</button>
        {onManage && <button type="button" onClick={onManage}>Manage access</button>}
        <button type="button" disabled={loadingView} onClick={() => {
          if (window.confirm(`Permanently delete "${item.fileName}" and its scanned details?`)) view(item.documentId, "delete");
        }}>Delete</button>
      </div>
      {inlineDetails && detailsView && <div className="fk-cat-scan-card-details">{detailsView}</div>}
    </article>
    {viewError && <p role="alert">{viewError}</p>}
    {!inlineDetails && detailsView}
  </>;
}
