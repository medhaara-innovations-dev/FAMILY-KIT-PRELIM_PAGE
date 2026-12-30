import { useEffect, useRef, useState } from "react";
import { Car, Check, ChevronRight, Download, HeartPlus, HeartPulse, Share2, ShieldCheck, X } from "lucide-react";
import { canUseDocumentAction, sharedDocumentActionUrl } from "../api/familyConnectionsApi.js";
import { unknownPolicyType } from "./insurancePolicyTypes.mjs";
import EducationDocumentViewer from "./EducationDocumentViewer.jsx";
import "./EducationDocuments.css";
import "./InsuranceSummary.css";
import { downloadOriginals, originalEntry } from "./downloadOriginals.mjs";
import { useReopenDocument } from "./documentReturn.js";
import { RecordThumb } from "./InsurancePolicyList.jsx";
import { EyeButton, useNumberReveal } from "./NumberReveal.jsx";

const MAIN_TYPES = ["Life Insurance", "Health Insurance", "Vehicle Insurance"];
const ICONS = { "Life Insurance": HeartPulse, "Health Insurance": HeartPlus, "Vehicle Insurance": Car };
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const lineLabel = (type) => type === "Vehicle Insurance" ? "Motor Insurance" : type === unknownPolicyType ? "Other Insurance" : type;
const chipLabel = (type) => lineLabel(type).replace(/\s+Insurance$/i, "");
const rank = (type) => MAIN_TYPES.includes(type) ? MAIN_TYPES.indexOf(type) : type === unknownPolicyType ? 99 : 10;
const initials = (name) => (name || "?").replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).slice(0, 2)
  .map((word) => word.charAt(0)).join("").toUpperCase() || "?";
const masked = (number) => {
  const value = String(number || "").replace(/\s/g, "");
  if (!value) return "Not available";
  return value.length > 4 ? `•••• ${value.slice(-4)}` : value;
};

// Label for a policy's uploaded file in the viewer strip; the first unlabelled file is taken as the policy itself.
/*
 * A card whose number can be revealed (policy.reveal: { id, item, reveal, type, label }, e.g. a bank account): the whole
 * card opens the viewer through a layer under the eye button, as on the Identity & Personal cards.
 */
function RevealCard({ policy, label, thumb, onOpen }) {
  const { number, busy, error, toggle } = useNumberReveal(policy.reveal, policy.reveal.type);
  return <article className="fk-ins-policy fk-ins-policy--thumb fk-ins-policy--reveal">
    <button type="button" className="fk-idt-open" aria-label={`Open ${policy.company}`} onClick={onOpen} />
    {thumb}
    <span className="fk-ins-policy-text">
      <strong>{policy.company}</strong>
      {policy.plan && <small>{policy.plan}</small>}
      <small>{label}: <b>{number || masked(policy.number)}</b></small>
      {error && <small className="fk-idt-error" role="alert">{error}</small>}
    </span>
    <EyeButton shown={Boolean(number)} busy={busy} label={policy.reveal.label} onClick={toggle} />
  </article>;
}

function documentLabel(item, index) {
  const text = [item.documentType, item.subcategory, item.title, item.fileName].filter(Boolean).join(" ").replace(/[_-]+/g, " ");
  if (/\bproposal\b/i.test(text)) return "Proposal Form";
  if (/\b(?:premium|receipt|renewal notice|payment)\b/i.test(text)) return "Premium Receipt";
  if (/\bschedule\b/i.test(text)) return "Policy Schedule";
  if (/\bpolicy\b/i.test(text) || index === 0) return "Policy Document";
  return "Other Document";
}

// Wording and grouping for the screen; other sections (e.g. Vehicles) pass their own.
export const insuranceTerms = {
  one: "Policy", many: "Policies", numberLabel: "Policy No", empty: "No insurance policies added yet.", section: "insurance",
  lineLabel, chipLabel, rank, icon: (type) => ICONS[type] || ShieldCheck,
  mark: (policy) => initials(policy.company), stripLabel: null,
  nameBar: false, // Insurance hides the "Name · N Policies" bar; other sections keep it.
};

/**
 * Insurance — one family member's policies (screen 2, opened from the family summary or the family strip).
 * policies: [{ id, type, company, plan, number, documents }] — one entry per policy; documents are its uploaded originals.
 */
// onOpen: optional — called first when a row is tapped; returning true means it was handled and the viewer stays closed.
// thumbnailCards: show each policy as the approved thumbnail card (its first page, initials until it loads; no arrow)
// under plain type headings. Documents → Insurance and the Money lists (Bank Accounts, Saving Schemes, Money groups) turn
// it on; the Card Wallet keeps the grouped rows. thumbnailPage: which page the thumbnails show ("blank", "tax" or "bank",
// see thumbnailPagePick.mjs; Money only, as a trial); page 1 when not given.
export default function InsuranceMemberPolicies({ name, policies, originalUrl, onProfile, onDelete, onManage, onManageRecords, canManage,
  terms = insuranceTerms, onOpen, viewerAction, footer = true, thumbnailCards = false, thumbnailPage = null }) { // footer: false hides Download / Share (e.g. encrypted cards)
  const { one, many, numberLabel, lineLabel: typeLabel, chipLabel: typeChip, rank: typeRank } = terms;
  const lowerOne = one.toLowerCase();
  const lowerMany = many.toLowerCase();
  const numberName = (policy) => typeof numberLabel === "function" ? numberLabel(policy) : numberLabel;
  const picker = useRef(null);
  const [type, setType] = useState("");
  const [picking, setPicking] = useState(null);
  const [picked, setPicked] = useState([]);
  const [shareFiles, setShareFiles] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [viewing, setViewing] = useState(null); // documentId the viewer opened on

  const types = [...new Set(policies.map((policy) => policy.type))].sort((a, b) => typeRank(a) - typeRank(b) || a.localeCompare(b));
  const shown = types.filter((value) => !type || value === type);
  // The viewer pages through every document on screen, in list order; each file knows its policy for the header.
  const visible = shown.flatMap((value) => policies.filter((policy) => policy.type === value));
  const viewerRecords = visible.flatMap(({ documents }) => documents);
  // Back from View Profile reopens the document that was open.
  useReopenDocument(viewerRecords.map(({ documentId }) => documentId), setViewing);
  const policyOf = (item) => visible.find(({ documents }) => documents.includes(item));
  const stripLabel = (item) => {
    const policy = policyOf(item);
    if (!policy) return "Document";
    if (terms.stripLabel) return terms.stripLabel(item, policy);
    return policy.documents.length === 1 ? policy.company : `${policy.company} • ${documentLabel(item, policy.documents.indexOf(item))}`;
  };
  const allowed = (policy) => policy.documents.length > 0 && policy.documents.every((item) => canUseDocumentAction(item, picking));
  const eligible = picking ? policies.filter(allowed) : [];
  const chosen = policies.filter(({ id }) => picked.includes(id));
  const allPicked = eligible.length > 0 && eligible.every(({ id }) => picked.includes(id));

  useEffect(() => { if (type && !types.includes(type)) setType(""); }, [type, types.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (picking && picker.current && !picker.current.open) picker.current.showModal(); }, [picking]);

  // Sharing files needs the tap that opens the share sheet, so prepare the files as they are picked.
  const pickedKey = picking === "share" ? picked.join(",") : "";
  useEffect(() => {
    if (!pickedKey) return undefined;
    const controller = new AbortController();
    const items = policies.filter(({ id }) => pickedKey.split(",").includes(id)).flatMap(({ documents }) => documents);
    Promise.all(items.map(async (item) => {
      const url = item.sharedSource ? await sharedDocumentActionUrl(item.sharedSource, "share") : await originalUrl(item);
      const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error("A document could not be prepared for sharing.");
      const blob = await response.blob();
      return new File([blob], item.fileName, { type: item.mime || item.contentType || blob.type });
    })).then((files) => { if (!controller.signal.aborted) setShareFiles({ key: pickedKey, files }); })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [pickedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const files = shareFiles?.key === pickedKey && pickedKey ? shareFiles.files : null;

  // Download / Share: when only one policy can be used it starts ticked; with several, nothing is ticked.
  function start(kind) {
    const usable = policies.filter((policy) => policy.documents.length > 0 && policy.documents.every((item) => canUseDocumentAction(item, kind)));
    setError("");
    setPicked(usable.length === 1 ? [usable[0].id] : []);
    setPicking(kind);
  }

  function stop() {
    picker.current?.close();
    setPicking(null);
    setPicked([]);
  }

  async function confirm() {
    if (!chosen.length) return;
    setBusy(true);
    setError("");
    try {
      if (picking === "download") {
        await downloadOriginals(chosen.flatMap(({ documents }) => documents).map((item) => originalEntry(item, stripLabel(item), originalUrl)));
      } else {
        if (!files) return;
        if (!navigator.canShare?.({ files })) throw new Error("This device cannot share these files. You can download them instead.");
        await navigator.share({ files });
      }
      stop();
    } catch (cause) {
      if (cause.name === "NotAllowedError") setError("The files are ready. Tap Share again.");
      else if (cause.name !== "AbortError") setError(cause.message || "Something went wrong. Try again.");
    } finally { setBusy(false); }
  }

  return <section className={`fk-ins-member-page${thumbnailCards ? " fk-ins-member-page--cards" : ""}`} aria-label={`${name} ${terms.section} ${lowerMany}`}>
    {terms.nameBar !== false && <div className="fk-ins-member-name">
      <strong>{name}</strong>
      <span>{terms.total ? terms.total(policies) : plural(policies.length, one, many)}</span>
    </div>}

    {types.length > 0 && <div className="fk-ins-type-chips" role="group" aria-label="Policy type">
      <button type="button" aria-pressed={!type} onClick={() => setType("")}>All ({policies.length})</button>
      {types.map((value) => <button key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)}>
        {typeChip(value)} ({policies.filter((policy) => policy.type === value).length})</button>)}
    </div>}

    {!policies.length && <p className="fk-ins-empty" role="status">{terms.empty}</p>}
    {shown.map((value) => {
      const list = policies.filter((policy) => policy.type === value);
      const Icon = terms.icon(value);
      return <section key={value} className="fk-ins-group" aria-label={typeLabel(value)}>
        <header>
          <Icon size={20} aria-hidden="true" />
          <h3>{typeLabel(value)}</h3>
          <span>{terms.groupTotal ? terms.groupTotal(list, value) : plural(list.length, one, many)}</span>
        </header>
        {list.map((policy) => thumbnailCards && policy.reveal && numberName(policy) && policy.number
          ? <RevealCard key={policy.id} policy={policy} label={numberName(policy)}
            thumb={<RecordThumb item={policy.documents[0]} originalUrl={originalUrl} pagePick={thumbnailPage}>{terms.mark(policy)}</RecordThumb>}
            onOpen={() => { if (!onOpen?.(policy)) setViewing(policy.documents[0].documentId); }} />
          : <button key={policy.id} type="button" className={`fk-ins-policy${thumbnailCards ? " fk-ins-policy--thumb" : ""}`}
          onClick={() => { if (!onOpen?.(policy)) setViewing(policy.documents[0].documentId); }}>
          {thumbnailCards ? <RecordThumb item={policy.documents[0]} originalUrl={originalUrl} pagePick={thumbnailPage}>{terms.mark(policy)}</RecordThumb>
            : <span className="fk-ins-policy-mark" aria-hidden="true">{terms.mark(policy)}</span>}
          <span className="fk-ins-policy-text">
            <strong>{policy.company}</strong>
            {policy.plan && <small>{policy.plan}</small>}
            {numberName(policy) && <small>{numberName(policy)}: <b>{masked(policy.number)}</b></small>}
          </span>
          {!thumbnailCards && <ChevronRight size={18} aria-hidden="true" />}
        </button>)}
      </section>;
    })}

    {footer && policies.length > 0 && <div className="fk-edu-footer">
      <button type="button" className="fk-edu-secondary" onClick={() => start("download")}><Download size={17} aria-hidden="true" /> Download</button>
      <button type="button" className="fk-edu-primary" onClick={() => start("share")}><Share2 size={17} aria-hidden="true" /> Share</button>
    </div>}

    {viewing && viewerRecords.length > 0 && <EducationDocumentViewer records={viewerRecords} startId={viewing}
      memberName={name} originalUrl={originalUrl} onClose={() => setViewing(null)}
      titleOf={(item) => policyOf(item)?.company || "Document"}
      subtitle={(item) => numberName(policyOf(item)) ? `${name} • ${numberName(policyOf(item))}: ${masked(policyOf(item)?.number)}` : name}
      labelOf={stripLabel} replaceNameOf={stripLabel}
      onProfile={onProfile} onDelete={onDelete} onManage={onManage} onManageRecords={onManageRecords} canManage={canManage}
      extraAction={viewerAction} />}

    <dialog ref={picker} className="fk-document-dialog fk-edu-picker" aria-labelledby="fk-ins-picker-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) stop(); }}>
      {picking && <>
        <button className="fk-document-close" type="button" aria-label="Close" disabled={busy} onClick={stop}><X size={18} /></button>
        <h2 id="fk-ins-picker-title">{picking === "share" ? "Share" : "Download"} {lowerMany}</h2>
        <p className="fk-edu-picker-hint">Tick the {lowerMany} you want to {picking}. Every document of a {lowerOne} is included.</p>
        <div className="fk-edu-picker-bar">
          <span>{picked.length} of {eligible.length} selected</span>
          <button type="button" disabled={busy || !eligible.length} onClick={() => setPicked(allPicked ? [] : eligible.map(({ id }) => id))}>
            {allPicked ? "Clear all" : "Select all"}</button>
        </div>
        <div className="fk-edu-picker-list" role="group" aria-label={many}>
          {policies.map((policy) => {
            const ok = allowed(policy);
            const on = picked.includes(policy.id);
            return <button key={policy.id} type="button" className="fk-edu-pick" role="checkbox" aria-checked={on} disabled={!ok || busy}
              onClick={() => { setError(""); setPicked((current) => on ? current.filter((id) => id !== policy.id) : [...current, policy.id]); }}>
              <span className={`fk-edu-check${on ? " is-on" : ""}`} aria-hidden="true">{on && <Check size={14} />}</span>
              <span className="fk-edu-pick-thumb fk-ins-pick-mark">{terms.mark(policy)}</span>
              <span className="fk-edu-pick-text">
                <strong>{policy.company}</strong>
                <small>{ok ? `${typeLabel(policy.type)} • ${plural(policy.documents.length, "document", "documents")}`
                  : `${picking === "share" ? "Sharing" : "Download"} not allowed for this shared ${lowerOne}`}</small>
              </span>
            </button>;
          })}
        </div>
        {error && <p className="fk-edu-error" role="alert">{error}</p>}
        <div className="fk-edu-picker-actions">
          <button type="button" className="fk-edu-secondary" disabled={busy} onClick={stop}>Cancel</button>
          <button type="button" className="fk-edu-primary" disabled={busy || !chosen.length || (picking === "share" && !files)} onClick={confirm}>
            {picking === "share" && chosen.length > 0 && !files ? "Preparing…" : busy ? "Please wait…"
              : `${picking === "share" ? "Share" : "Download"}${chosen.length ? ` (${chosen.length})` : ""}`}
          </button>
        </div>
      </>}
    </dialog>
  </section>;
}
