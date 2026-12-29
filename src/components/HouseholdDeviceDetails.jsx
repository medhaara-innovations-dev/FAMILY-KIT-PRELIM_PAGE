import { useEffect, useRef, useState } from "react";
import { Download, EllipsisVertical, Lock, Share2, Trash2, X } from "lucide-react";
import { DOCUMENT_SAVED, OPEN_DOCUMENT_UPLOAD } from "../api/documentsApi.js";
import { deleteScan, downloadScan, scannerRequest } from "../api/documentScannerApi.js";
import { warrantyStatus } from "./householdWarrantyStatus.mjs";
import { deviceWarrantyCards, householdCardTitle, isInvoiceOrReceipt, isWarranty, standaloneHouseholdCards, WarrantyCard } from "./HouseholdWarrantyCards.jsx";
import WarrantyOriginals from "./WarrantyOriginals.jsx";
import "./HouseholdDeviceDetails.css";
import { replacementName, replacementOf } from "./educationItems.mjs";
import { downloadOriginals, originalEntry } from "./downloadOriginals.mjs";

const INVOICE = "Purchase Invoice";
const WARRANTY_TYPES = new Set(["Manufacturer Warranty", "Extended Warranty"]);

function Details({ rows }) {
  return <dl className="fk-household-details">{rows.filter(([, value]) => value).map(([label, value]) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

const deviceName = (device) => device.productName || device.modelNumber || device.serialNumber;

export default function HouseholdDeviceDetails({ assetId, memberId, selectedLabel, query, onSelect, onDeleted, records, renderRecord, warrantyOriginalsId, onViewWarranty, profileLabel, onManage }) {
  const [view, setView] = useState(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [manage, setManage] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [deletingWarranty, setDeletingWarranty] = useState(null);
  const [deletingDevice, setDeletingDevice] = useState(false);
  const menu = useRef(null);
  const cardMenu = useRef(null);
  const [selectedCard, setSelectedCard] = useState(null);
  const [shareFile, setShareFile] = useState(null);
  const [menuMessage, setMenuMessage] = useState("");
  const menuOriginal = selectedCard?.receipt || selectedCard?.source;
  const manageOriginal = menuOriginal && onManage?.(menuOriginal);

  useEffect(() => {
    if (!menuOriginal || !navigator.canShare || !navigator.share) return;
    const controller = new AbortController();
    async function prepare() {
      const response = await fetch(await downloadScan(menuOriginal.documentId), { signal: controller.signal });
      if (!response.ok) throw new Error("Could not prepare the original for sharing.");
      const blob = await response.blob();
      if (!controller.signal.aborted) {
        const name = menuOriginal.fileName;
        const extension = name?.split(".").pop()?.toLowerCase();
        const knownTypes = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
        setShareFile(new File([blob], name || "original", { type: knownTypes[extension] || blob.type }));
        setMenuMessage((message) => message === "Preparing the original?" ? "Original ready. Tap Share to choose an app." : message);
      }
    }
    prepare().catch(() => {
      if (!controller.signal.aborted) setMenuMessage("Could not prepare the original for sharing.");
    });
    return () => controller.abort();
  }, [menuOriginal]);
  const standaloneIds = JSON.stringify(records.filter((item) => item.scanStatus === "READY" && !item.sharedSource && (isWarranty(item.subcategory) || isInvoiceOrReceipt(item.subcategory || item.title)))
    .map(({ documentId }) => documentId));

  useEffect(() => {
    const controller = new AbortController();
    const reload = () => setRefresh((value) => value + 1);
    window.addEventListener(DOCUMENT_SAVED, reload);
    const { signal } = controller;
    async function load() {
      const listing = await scannerRequest(`?household=${encodeURIComponent(assetId || "1")}`, { signal });
      if (assetId) return listing;
      const devices = (listing.devices || []).filter((device) => memberId === "all-family" || device.memberId === memberId);
      const requests = [
        ...devices.map(({ assetId: id }) => ({ path: `?household=${encodeURIComponent(id)}`, cards: deviceWarrantyCards })),
        ...JSON.parse(standaloneIds).map((id) => ({ path: `/${encodeURIComponent(id)}`, cards: standaloneHouseholdCards })),
      ];
      const cards = [];
      let incomplete = false;
      for (let offset = 0; offset < requests.length && !signal.aborted; offset += 4) {
        const batch = await Promise.allSettled(requests.slice(offset, offset + 4)
          .map(async (request) => request.cards(await scannerRequest(request.path, { signal }))));
        for (const result of batch) {
          if (result.status === "fulfilled") cards.push(...result.value);
          else incomplete = true;
        }
      }
      return { cards, devices, incomplete };
    }
    load()
      .then((data) => { if (!controller.signal.aborted) { setView(data); setError(""); } })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => { controller.abort(); window.removeEventListener(DOCUMENT_SAVED, reload); };
  }, [assetId, memberId, standaloneIds, refresh]);

  function upload(device, replacement) {
    window.dispatchEvent(new CustomEvent(OPEN_DOCUMENT_UPLOAD, { detail: {
      suggestedAsset: { assetId: device.assetId, memberId: device.memberId }, replacement,
    } }));
  }

  async function viewOriginal(item) {
    setActionError("");
    try {
      await downloadOriginals([originalEntry(item, replacementName(item), (doc) => downloadScan(doc.documentId))]);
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
      `Permanently delete "${item.fileName || item.documentType}" from FamilyKit? This removes the original and its links to any devices.`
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
    const sharedCards = records.filter(item => item.sharedSource && item.sharedDetails?.extracted &&
      (isWarranty(item.subcategory) || isInvoiceOrReceipt(item.subcategory || item.title)))
      .flatMap(item => standaloneHouseholdCards({ ...item, extracted: item.sharedDetails.extracted }));
    const allCards = [...(view.cards || []), ...sharedCards];
    const cards = allCards.filter(({ device, source, plan, receipt }) => !query ||
      [householdCardTitle({ device, source, plan, receipt }), deviceName(device), device.brand, device.modelNumber, source.title, plan?.provider, receipt?.invoice?.sellerName]
        .some((value) => value?.toLowerCase().includes(query)));
    const sourceIdsWithCards = new Set(allCards.map(({ source }) => source.documentId));
    const otherRecords = records.filter((item) => !sourceIdsWithCards.has(item.documentId) &&
      [item.title, item.fileName].some((value) => value?.toLowerCase().includes(query)));
    const deviceIdsWithWarranty = new Set((view.cards || []).map(({ device }) => device.assetId));
    if (warrantyOriginalsId) {
      const groupKey = (card) => card.device.assetId || (card.plan ? card.id.slice(0, card.id.lastIndexOf(":")) : card.id);
      const active = allCards.find((card) => card.id === warrantyOriginalsId);
      if (!active) return <p role="status">Document originals are unavailable for this family filter.</p>;
      const groups = new Map();
      for (const card of [active, ...allCards]) {
        const key = groupKey(card);
        if (groups.has(key)) continue;
        const documents = [card.source, ...(card.documents || []).filter((item) =>
          item.documentId !== card.source.documentId && (isInvoiceOrReceipt(item.documentType) || isWarranty(item.documentType)))];
        groups.set(key, { card, documents });
      }
      const key = groupKey(active);
      return <WarrantyOriginals key={active.id} group={groups.get(key)}
        onManage={onManage}
        others={[...groups].filter(([id]) => id !== key).map(([, group]) => group)}
        onOpenGroup={onViewWarranty} profileLabel={profileLabel}
        onDeviceDetails={active.device.assetId ? () => onSelect(active.device.assetId) : undefined} />;
    }
    const otherDevices = (view.devices || []).filter((device) => !deviceIdsWithWarranty.has(device.assetId) &&
      deviceName(device)?.toLowerCase().includes(query));
    return <section className="fk-household" aria-label="Invoice & Warranties">
      <div className="fk-warranty-results"><h2>Results for {selectedLabel}</h2>
        <span>{cards.length} {cards.length === 1 ? "Card" : "Cards"}</span></div>
      {actionError && <p role="alert">{actionError}</p>}
      {view.incomplete && <p role="alert">Some cards could not load.{" "}
        <button type="button" onClick={() => setRefresh((value) => value + 1)}>Retry</button></p>}
      {cards.length ? <div className="fk-household-grid">{cards.map((card) =>
        <WarrantyCard key={card.id} card={card} onView={() => onViewWarranty(card)} onOpen={card.source.sharedSource ? undefined : () => {
          setShareFile(null);
          setMenuMessage("");
          setSelectedCard(card);
          cardMenu.current?.showModal();
        }} />)}</div> : !view.incomplete && <p>{query ? "No matching invoices, receipts, or warranties." : "No invoice, receipt, or warranty details available."}</p>}
      {otherDevices.length > 0 && <><h2>Other devices</h2>{otherDevices.map((device) =>
        <button key={device.assetId} type="button" className="fk-cat-document-tile" onClick={() => onSelect(device.assetId)}>
          {deviceName(device)}
        </button>)}</>}
      {otherRecords.length > 0 && <><h2>Other documents</h2>{otherRecords.map(renderRecord)}</>}
      <dialog ref={cardMenu} className="fk-document-dialog fk-warranty-card-menu" aria-label="Warranty actions"
        onClose={() => { setSelectedCard(null); setShareFile(null); }}>
        <button type="button" className="fk-document-close" aria-label="Close actions" onClick={() => cardMenu.current?.close()}>
          <X size={16} aria-hidden="true" /></button>
        <h2>More Actions</h2>
        <button type="button" disabled={!menuOriginal} onClick={() => {
          cardMenu.current?.close();
          void viewOriginal(menuOriginal);
        }}><Download size={16} aria-hidden="true" /> Download</button>
        <button type="button" onClick={async () => {
            if (!navigator.canShare || !navigator.share) {
              setMenuMessage("This browser cannot share files directly. Download the original and attach it in WhatsApp, Mail, or another app.");
              return;
            }
            if (!shareFile) {
              setMenuMessage((message) => message === "Could not prepare the original for sharing."
                ? "Could not prepare the original for sharing." : "Preparing the original?");
              return;
            }
            if (!navigator.canShare({ files: [shareFile] })) {
              setMenuMessage("This browser cannot share this file directly. Download the original and attach it in your app.");
              return;
            }
            try {
              await navigator.share({ files: [shareFile] });
              cardMenu.current?.close();
            } catch (cause) {
              if (cause.name !== "AbortError") setMenuMessage("Could not share the original.");
            }
          }}><Share2 size={16} aria-hidden="true" /> Share</button>
        <button type="button" disabled={!manageOriginal} onClick={() => {
          cardMenu.current?.close();
          manageOriginal();
        }}><Lock size={16} aria-hidden="true" /> Manage access</button>
        <button type="button" className="fk-household-delete-warranty" disabled={!selectedCard || Boolean(deletingWarranty)}
          onClick={() => {
            cardMenu.current?.close();
            void removeWarranty(selectedCard.source);
          }}><Trash2 size={16} aria-hidden="true" /> Remove</button>
        {menuMessage && <p role="status">{menuMessage}</p>}
      </dialog>
    </section>;
  }

  const { device, documents } = view;
  if (!device || device.assetId !== assetId) return <p role="status">Loading device…</p>;
  const invoices = documents.filter(({ documentType }) => documentType === INVOICE);
  const serviceReceipts = documents.filter(({ documentType }) => documentType === "Service Receipt");
  const purchaseDocuments = documents.filter(({ documentType }) => documentType !== "Service Receipt");
  const warrantyPurchase = documents.find(({ documentType, purchase }) => documentType !== INVOICE &&
    (purchase?.purchaseDate || purchase?.dealerName || purchase?.dealerAddress))?.purchase;
  const hasWarranty = documents.some(({ warranties }) => warranties.length);
  return <section className="fk-household" aria-label="Device details">
    <article className="fk-aadhaar-review-card fk-household-card">
      <header className="fk-household-device-header"><h2>{deviceName(device)}</h2>
        <button type="button" className="fk-cat-search-btn" aria-label="More device actions" aria-haspopup="dialog"
          disabled={deletingDevice} onClick={() => menu.current?.showModal()}><EllipsisVertical size={20} aria-hidden="true" /></button></header>
      <Details rows={[["Brand", device.brand], ["Model number", device.modelNumber], ["Serial number", device.serialNumber],
        ["Device category", device.category], ["Status", device.status]]} />
      <button type="button" className="fk-document-primary" onClick={() => upload(device)}>Add Document</button>
    </article>
    <h2>Purchase information</h2>
    {invoices.length ? <div className="fk-household-grid">{invoices.map((item) =>
      <article className="fk-aadhaar-review-card fk-household-card" key={item.documentId}>
        <Details rows={[["Invoice number", item.invoice.invoiceNumber], ["Purchase date", item.invoice.purchaseDate || warrantyPurchase?.purchaseDate],
          ["Purchase price", item.purchase.purchasePrice], ["Quantity", item.purchase.quantity],
          ["Line total", item.purchase.lineTotal], ["Line tax", item.purchase.taxAmount],
          ["Final payable", item.purchase.finalPayable], ["Invoice total", item.invoice.invoiceTotal],
          ["Invoice tax", item.invoice.taxAmount], ["Purchased from", item.invoice.sellerName || warrantyPurchase?.dealerName],
          ["Seller address", item.invoice.sellerAddress], ["Seller phone", item.invoice.sellerPhone],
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
    {purchaseDocuments.length === 0 && <p>No purchase or warranty documents linked to this device.</p>}
    <div className="fk-household-grid">{purchaseDocuments.map((item) =>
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
            <button type="button" className="fk-review-secondary"
              onClick={() => upload(device, { ...replacementOf(item), memberId: device.memberId })}>Replace Document</button>
            <button type="button" className="fk-review-secondary" disabled={unlinking || Boolean(deletingWarranty)}
              onClick={() => removeLink(device, item)}>Remove Link</button>
          </>}
        </div>
      </article>)}</div>
    {serviceReceipts.length > 0 && <>
      <h2>Service history</h2>
      <div className="fk-household-grid">{serviceReceipts.map((item) =>
        <article className="fk-aadhaar-review-card fk-household-card" key={item.documentId}>
          <h3>{item.documentType}</h3>
          <Details rows={(item.details || []).map(({ label, value }) => [label, value])} />
          <div className="fk-review-footer-actions">
            <button type="button" className="fk-review-secondary" onClick={() => viewOriginal(item)}>View Original</button>
            {manage && <button type="button" className="fk-review-secondary" disabled={unlinking}
              onClick={() => removeLink(device, item)}>Remove Link</button>}
          </div>
        </article>)}</div>
    </>}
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
