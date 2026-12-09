import { useEffect, useRef, useState } from "react";
import { ChevronRight, Ellipsis, FileText, Trash2, X } from "lucide-react";
import { DOCUMENT_SAVED, OPEN_DOCUMENT_UPLOAD } from "../api/documentsApi.js";
import { deleteScan, downloadScan, scannerRequest } from "../api/documentScannerApi.js";
import { warrantyStatus } from "./householdWarrantyStatus.mjs";
import "./HouseholdDeviceDetails.css";

const INVOICE = "Purchase Invoice";
const WARRANTY_TYPES = new Set(["Manufacturer Warranty", "Extended Warranty"]);

function Details({ rows }) {
  return <dl className="fk-household-details">{rows.filter(([, value]) => value).map(([label, value]) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

const deviceName = (device) => device.productName || device.modelNumber || device.serialNumber;

export default function HouseholdDeviceDetails({ assetId, memberId, query, onSelect, onDeleted, records, renderRecord }) {
  const [view, setView] = useState(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [manage, setManage] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [deletingWarranty, setDeletingWarranty] = useState(null);
  const [deletingDevice, setDeletingDevice] = useState(false);
  const menu = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    const reload = () => setRefresh((value) => value + 1);
    window.addEventListener(DOCUMENT_SAVED, reload);
    scannerRequest(`?household=${encodeURIComponent(assetId || "1")}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) { setView(data); setError(""); } })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => { controller.abort(); window.removeEventListener(DOCUMENT_SAVED, reload); };
  }, [assetId, refresh]);

  function upload(device, replacement) {
    window.dispatchEvent(new CustomEvent(OPEN_DOCUMENT_UPLOAD, { detail: {
      suggestedAsset: { assetId: device.assetId, memberId: device.memberId }, replacement,
    } }));
  }

  async function viewOriginal(item) {
    setActionError("");
    try {
      window.location.assign(await downloadScan(item.documentId));
    } catch (cause) {
      setActionError(cause.message);
    }
  }

  async function removeLink(device, item) {
    if (!window.confirm("Remove the link to this device? The original and any other device links will be kept.")) return;
    setUnlinking(true);
    setActionError("");
    try {
      await scannerRequest(`/${encodeURIComponent(item.documentId)}/review`, { data: {
        action: "unlinkHouseholdDocument", assetId: device.assetId, revision: item.revision,
      } });
      window.dispatchEvent(new Event(DOCUMENT_SAVED));
    } catch (cause) {
      setActionError(cause.message);
    } finally {
      setUnlinking(false);
    }
  }

  async function removeWarranty(item) {
    if (deletingWarranty || !window.confirm(
      `Permanently delete "${item.fileName || item.documentType}" from FamilyKit? This removes the warranty original and its links to any devices.`
    )) return;
    setDeletingWarranty(item.documentId);
    setActionError("");
    try {
      await deleteScan(item.documentId);
      setView((current) => current?.device?.assetId === assetId ? {
        ...current, documents: current.documents.filter(({ documentId }) => documentId !== item.documentId),
      } : current);
      window.dispatchEvent(new Event(DOCUMENT_SAVED));
    } catch (cause) {
      setActionError(cause.message);
    } finally {
      setDeletingWarranty(null);
    }
  }

  async function removeDevice(device) {
    menu.current?.close();
    if (deletingDevice || !window.confirm(
      `Delete "${deviceName(device)}" from Invoice & Warranties? Its invoice and warranty originals will stay in Documents.`
    )) return;
    setDeletingDevice(true);
    setActionError("");
    try {
      await deleteScan(device.assetId);
      onDeleted();
      window.dispatchEvent(new Event(DOCUMENT_SAVED));
    } catch (cause) {
      setActionError(cause.message);
    } finally {
      setDeletingDevice(false);
    }
  }

  if (error) return <><p role="alert">{error}</p><button className="fk-review-secondary" type="button"
    onClick={() => { setError(""); setRefresh((value) => value + 1); }}>Retry</button></>;
  if (!view) return <p role="status">Loading devices…</p>;

  if (!assetId) {
    const devices = (view.devices || []).filter((device) =>
      (memberId === "all-family" || device.memberId === memberId) &&
      [deviceName(device), device.brand, device.modelNumber].some((value) => value?.toLowerCase().includes(query)));
    return <section className="fk-household">
      <h2>Devices</h2>
      {devices.length ? <div className="fk-household-grid">{devices.map((device) =>
        <button key={device.assetId} type="button" className="fk-cat-document-tile" onClick={() => onSelect(device.assetId)}>
          <span className="fk-cat-document-tile-icon"><FileText size={20} aria-hidden="true" /></span>
          <span><strong>{deviceName(device)}</strong>{device.brand && <small>{device.brand}</small>}</span>
          <ChevronRight size={17} aria-hidden="true" />
        </button>)}</div> : <p>{query ? "No matching devices." : "No devices added yet."}</p>}
      {records.length > 0 && <><h2>Other documents</h2>{records.map(renderRecord)}</>}
    </section>;
  }

  const { device, documents } = view;
  if (!device || device.assetId !== assetId) return <p role="status">Loading device…</p>;
  const invoices = documents.filter(({ documentType }) => documentType === INVOICE);
  const warrantyPurchase = documents.find(({ documentType, purchase }) => documentType !== INVOICE &&
    (purchase?.purchaseDate || purchase?.dealerName || purchase?.dealerAddress))?.purchase;
  const hasWarranty = documents.some(({ warranties }) => warranties.length);
  return <section className="fk-household" aria-label="Device details">
    <article className="fk-aadhaar-review-card fk-household-card">
      <header className="fk-household-device-header"><h2>{deviceName(device)}</h2>
        <button type="button" className="fk-cat-search-btn" aria-label="More device actions" aria-haspopup="dialog"
          disabled={deletingDevice} onClick={() => menu.current?.showModal()}><Ellipsis size={20} aria-hidden="true" /></button></header>
      <Details rows={[["Brand", device.brand], ["Model number", device.modelNumber], ["Serial number", device.serialNumber],
        ["Device category", device.category], ["Status", device.status]]} />
      <button type="button" className="fk-document-primary" onClick={() => upload(device)}>Add Document</button>
    </article>
    <h2>Purchase information</h2>
    {invoices.length ? <div className="fk-household-grid">{invoices.map((item) =>
      <article className="fk-aadhaar-review-card fk-household-card" key={item.documentId}>
        <Details rows={[["Invoice number", item.invoice.invoiceNumber], ["Purchase date", item.invoice.purchaseDate || warrantyPurchase?.purchaseDate],
          ["Purchase price", item.purchase.purchasePrice], ["Quantity", item.purchase.quantity],
          ["Final payable", item.purchase.finalPayable], ["Purchased from", item.invoice.sellerName || warrantyPurchase?.dealerName],
          ["Dealer address", warrantyPurchase && (!item.invoice.sellerName ||
            item.invoice.sellerName.trim().toLowerCase() === warrantyPurchase.dealerName?.trim().toLowerCase())
            ? warrantyPurchase.dealerAddress : undefined],
          ["Seller location", item.invoice.sellerCity], ["Buyer name", item.invoice.buyerName]]} />
      </article>)}</div> : <div className="fk-aadhaar-review-card fk-household-card">
        <p>No purchase invoice linked.</p>
        {warrantyPurchase && <Details rows={[["Purchase date", warrantyPurchase.purchaseDate],
          ["Purchased from", warrantyPurchase.dealerName], ["Dealer address", warrantyPurchase.dealerAddress]]} />}
        <button type="button" className="fk-review-secondary" onClick={() => upload(device)}>Add Invoice</button>
      </div>}
    <h2>Documents &amp; Warranties</h2>
    {actionError && <p role="alert">{actionError}</p>}
    {documents.length === 0 && <p>No documents linked to this device.</p>}
    <div className="fk-household-grid">{documents.map((item) =>
      <article className="fk-aadhaar-review-card fk-household-card" key={item.documentId}>
        <h3>{item.documentType}</h3>
        {item.documentType === INVOICE && <Details rows={[["Invoice number", item.invoice.invoiceNumber],
          ["Purchase date", item.invoice.purchaseDate]]} />}
        {item.warranties.map((plan, index) => <section className="fk-household-plan" key={index}>
          {plan.type && <h4>{plan.type}</h4>}
          <Details rows={[["Status", warrantyStatus(plan)], ["Provider", plan.provider], ["Duration", plan.duration],
            ["Start date", plan.startDate], [plan.expirySource === "calculated" ? "Calculated expiry date" : "Expiry date", plan.expiryDate],
            ["Coverage", plan.coverage]]} />
          <Details rows={(plan.components || []).map(({ component, duration }) => [component, duration])} />
        </section>)}
        <div className="fk-review-footer-actions">
          <button type="button" className="fk-review-secondary" onClick={() => viewOriginal(item)}>View Original</button>
          {WARRANTY_TYPES.has(item.documentType) && <button type="button"
            className="fk-review-secondary fk-household-delete-warranty" disabled={Boolean(deletingWarranty) || unlinking}
            onClick={() => removeWarranty(item)}>
            <Trash2 size={15} aria-hidden="true" />
            {deletingWarranty === item.documentId ? "Deleting…" : "Delete Warranty"}
          </button>}
          {manage && <>
            <button type="button" className="fk-review-secondary" onClick={() => upload(device, {
              documentId: item.documentId, memberId: device.memberId, fileName: item.fileName,
            })}>Replace Document</button>
            <button type="button" className="fk-review-secondary" disabled={unlinking || Boolean(deletingWarranty)}
              onClick={() => removeLink(device, item)}>Remove Link</button>
          </>}
        </div>
      </article>)}</div>
    {!hasWarranty && documents.length > 0 && <button type="button" className="fk-review-secondary"
      onClick={() => upload(device)}>Add Warranty</button>}
    <dialog ref={menu} className="fk-document-dialog" aria-label="More actions">
      <button type="button" className="fk-document-close" aria-label="Close actions" onClick={() => menu.current?.close()}>
        <X size={16} aria-hidden="true" /></button>
      <h2>More Actions</h2>
      <button type="button" className="fk-review-secondary" onClick={() => { menu.current?.close(); setManage((value) => !value); }}>
        {manage ? "Done managing documents" : "Manage Linked Documents"}</button>
      <button type="button" className="fk-review-secondary fk-household-delete-warranty"
        disabled={deletingDevice || unlinking || Boolean(deletingWarranty)} onClick={() => removeDevice(device)}>
        <Trash2 size={15} aria-hidden="true" /> Delete Device
      </button>
    </dialog>
  </section>;
}
