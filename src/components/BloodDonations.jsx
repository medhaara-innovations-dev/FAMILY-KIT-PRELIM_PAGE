import { useEffect, useRef, useState } from "react";
import { Award, CalendarClock, ChevronRight, Droplet, EllipsisVertical, FileText, Image, Pencil, Plus, ScanLine, Trash2, X } from "lucide-react";
import { DOCUMENT_SAVED, OPEN_DOCUMENT_UPLOAD } from "../api/documentsApi.js";
import { deleteBloodDonation, listBloodDonations, saveBloodDonation } from "../api/documentScannerApi.js";
import { formatEventDate } from "../eventDates.js";
import { bloodHistoryRows } from "./medicalRecords.mjs";
import { snapshotSelectedFiles } from "./snapshotSelectedFiles.mjs";
import ProfileAvatar from "./ProfileAvatar.jsx";
import RecordListActions from "./RecordListActions.jsx";
import useDocumentThumbnail from "./useDocumentThumbnail.js";
import "./DocumentUploadDialog.css";
import "./EducationDocuments.css";
import "./IdentityTypeDocuments.css";
import "./BloodDonations.css";
import { useReopenDocument } from "./documentReturn.js";

/*
 * Documents → Medical Records → Blood Donations. All Family: a family summary and a card per donor. A family member (or
 * their card): their history, newest first. A certificate opens in the full-screen viewer with Download / Share; a donation
 * added by hand opens its details (Edit, Delete, Add Certificate). Add Donation offers the usual certificate upload (the scanner
 * reads it) or manual entry, which can attach a certificate photo from the gallery. Donations are added for Me and the family
 * members this account manages, never on profiles shared from another account.
 */
export const DONATED_FOR = ["Voluntary", "For a Family Member", "For a Friend", "For a Patient"];
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const dateText = (date) => date ? formatEventDate(date) : "Date not read";
const hasCertificate = (row) => Boolean(row.item) && !row.pending;
const localToday = () => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
};

function Person({ profile, name }) {
  return <ProfileAvatar memberId={profile?.id} connectedPhotoUrl={profile?.connectedPhotoUrl} name={name}
    className="fk-idt-avatar fk-blood-avatar">{name.trim().charAt(0).toUpperCase()}</ProfileAvatar>;
}

function Counts({ rows }) {
  const certificates = rows.filter(hasCertificate).length;
  return <span className="fk-blood-counts">
    <span><Droplet size={15} aria-hidden="true" className="fk-blood-drop" /><b>{rows.length}</b> {rows.length === 1 ? "Donation" : "Donations"}</span>
    <span><Award size={15} aria-hidden="true" /><b>{certificates}</b> {certificates === 1 ? "Certificate" : "Certificates"}</span>
  </span>;
}

function CertificateThumb({ item, originalUrl, className }) {
  const box = useRef(null);
  const preview = useDocumentThumbnail(item, originalUrl, box, true);
  return <span ref={box} className={className}>
    {preview?.urls?.[0] ? <img src={preview.urls[0]} alt="" /> : <FileText size={22} aria-hidden="true" />}
  </span>;
}

// The certificate's first page, or a blood drop for a donation added without one.
function Thumb({ item, originalUrl, className }) {
  return item ? <CertificateThumb item={item} originalUrl={originalUrl} className={className} />
    : <span className={`${className} fk-blood-nothumb`}><Droplet size={24} aria-hidden="true" /></span>;
}

// "Indian Red Cross Society Blood Center, Nellore"; a name that already ends with its city is left as it is.
const placeWithCity = ({ place, city }) => !city || place.toLowerCase().endsWith(city.toLowerCase()) ? place
  : [place, city].filter(Boolean).join(", ");

function DonationRow({ row, originalUrl, onOpen }) {
  return <article className="fk-edu-row fk-idt-row fk-blood-row">
    <button type="button" className="fk-idt-open" aria-label={`Open the donation of ${dateText(row.date)}`} onClick={onOpen} />
    <Thumb item={row.item} originalUrl={originalUrl} className="fk-edu-thumb" />
    <span className="fk-edu-row-text fk-blood-row-text">
      <strong>{dateText(row.date)}</strong>
      {row.pending ? <small className="fk-idt-extra">Review pending</small>
        : (row.place || row.city) && <small className="fk-blood-place">{placeWithCity(row)}</small>}
      {row.purpose && <span className="fk-cat-identity-record-relationship">{row.purpose}</span>}
    </span>
    <ChevronRight size={20} aria-hidden="true" className="fk-edu-row-arrow" />
  </article>;
}

function useModal(open) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, [open]);
  return ref;
}

/** Add Donation: upload the certificate as usual (no typing needed), or enter the donation by hand. */
function AddChoice({ onUpload, onManual, onClose }) {
  const ref = useModal(true);
  return <dialog ref={ref} className="fk-document-dialog fk-edu-picker fk-blood-dialog" aria-labelledby="fk-blood-choice-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <button className="fk-document-close" type="button" aria-label="Close" onClick={onClose}><X size={18} /></button>
    <h2 id="fk-blood-choice-title">Add Donation</h2>
    <p className="fk-edu-picker-hint">Have the certificate? Upload it. The date and blood bank are read from it, so there is no need to
      enter the donation again.</p>
    <div className="fk-blood-choices">
      <button type="button" className="fk-edu-pick fk-blood-choice" onClick={onUpload}>
        <span className="fk-blood-choice-icon"><ScanLine size={22} aria-hidden="true" /></span>
        <span className="fk-edu-pick-text"><strong>Upload Certificate</strong><small>Scan it, or choose a photo or PDF</small></span>
        <ChevronRight size={20} aria-hidden="true" className="fk-edu-row-arrow" />
      </button>
      <button type="button" className="fk-edu-pick fk-blood-choice" onClick={onManual}>
        <span className="fk-blood-choice-icon"><Pencil size={20} aria-hidden="true" /></span>
        <span className="fk-edu-pick-text"><strong>Enter Manually</strong><small>Type the details; add a certificate photo if you have one</small></span>
        <ChevronRight size={20} aria-hidden="true" className="fk-edu-row-arrow" />
      </button>
    </div>
  </dialog>;
}

/**
 * Add Donation / Edit: date (not in the future), the family member, where, who it was for and notes, and (while the donation
 * has no certificate) an optional certificate photo from the gallery, which goes through the usual review after saving.
 */
function DonationForm({ donation, people, memberId, onClose, onSaved }) {
  const ref = useModal(true);
  const [values, setValues] = useState(() => ({
    memberId: donation?.memberId || memberId, donationDate: donation?.donationDate || "", place: donation?.place || "",
    donatedFor: donation?.donatedFor || DONATED_FOR[0], notes: donation?.notes || "",
  }));
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (field) => (event) => setValues((current) => ({ ...current, [field]: event.target.value }));

  async function choosePhoto(event) {
    const [file] = event.target.files;
    event.target.value = "";
    if (!file) return;
    setError("");
    // The same check as Upload Images, where the photo opens next.
    if (!/\.(jpe?g|png)$/i.test(file.name) || !file.size || file.size > 10 * 1024 * 1024) {
      setError("Choose a JPEG or PNG photo up to 10 MB.");
      return;
    }
    try {
      // Copy it now: a photo picked from the gallery can stop being readable later.
      setPhoto((await snapshotSelectedFiles([file]))[0]);
    } catch {
      setError("The photo could not be read. Choose it again.");
    }
  }
  const movesCertificate = donation?.certificateId && values.memberId !== donation.memberId;

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (!values.donationDate) { setError("Enter the donation date."); return; }
    if (values.donationDate > localToday()) { setError("The donation date cannot be in the future."); return; }
    setBusy(true);
    setError("");
    try {
      onSaved(await saveBloodDonation({ ...donation, ...values }), photo);
    } catch (cause) {
      setError(cause.message || "The donation could not be saved. Try again.");
      setBusy(false);
    }
  }

  return <dialog ref={ref} className="fk-document-dialog fk-edu-picker fk-blood-dialog" aria-labelledby="fk-blood-form-title"
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <button className="fk-document-close" type="button" aria-label="Close" disabled={busy} onClick={onClose}><X size={18} /></button>
    <h2 id="fk-blood-form-title">{donation ? "Edit Donation" : "Add Donation"}</h2>
    <form className="fk-blood-form" onSubmit={submit} noValidate>
      <label><span>Family member</span>
        <select value={values.memberId} disabled={busy} onChange={set("memberId")}>
          {people.map((profile) => <option key={profile.id} value={profile.id}>{profile.name || profile.label}</option>)}
        </select>
      </label>
      {movesCertificate && <p className="fk-blood-note">The certificate stays with {people.find(({ id }) => id === donation.memberId)?.name || "the earlier family member"} and is no longer shown with this donation.</p>}
      <label><span>Donation date</span>
        <input type="date" required max={localToday()} value={values.donationDate} disabled={busy} onChange={set("donationDate")} />
      </label>
      <label><span>Blood bank, camp or hospital <small>(optional)</small></span>
        <input value={values.place} maxLength={120} disabled={busy} onChange={set("place")} />
      </label>
      <label><span>Donated for</span>
        <select value={values.donatedFor} disabled={busy} onChange={set("donatedFor")}>
          {DONATED_FOR.map((option) => <option key={option}>{option}</option>)}
        </select>
      </label>
      <label><span>Notes <small>(optional)</small></span>
        <textarea rows={3} value={values.notes} maxLength={500} disabled={busy} onChange={set("notes")} />
      </label>
      {!donation?.certificateId && <div className="fk-blood-attach">
        <span className="fk-blood-attach-title">Certificate <small>(optional)</small></span>
        {photo ? <div className="fk-blood-attached"><Image size={18} aria-hidden="true" /><span>{photo.name}</span>
          <button type="button" aria-label="Remove the photo" disabled={busy} onClick={() => setPhoto(null)}><X size={16} /></button></div>
          : <label className="fk-blood-gallery"><Image size={18} aria-hidden="true" /> Upload from gallery
            <input type="file" accept="image/jpeg,image/png" disabled={busy} onChange={choosePhoto} /></label>}
        {photo && <p className="fk-blood-note">After saving, check the certificate details; it is then added to this donation.</p>}
      </div>}
      {error && <p className="fk-edu-error" role="alert">{error}</p>}
      <div className="fk-edu-picker-actions">
        <button type="button" className="fk-edu-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" className="fk-edu-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </form>
  </dialog>;
}

/** A donation added by hand: what was entered, its certificate (or Add Certificate), and Edit / Delete. */
function DonationDetails({ row, name, originalUrl, onClose, onEdit, onDeleted, onViewCertificate }) {
  const ref = useModal(true);
  const menu = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { donation } = row;

  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = (event) => { if (!menu.current?.contains(event.target)) setMenuOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menuOpen]);

  function addCertificate() {
    onClose();
    window.dispatchEvent(new CustomEvent(OPEN_DOCUMENT_UPLOAD, { detail: { bloodDonation: donation } }));
  }

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await deleteBloodDonation(donation);
      onDeleted();
    } catch (cause) {
      setError(cause.message || "The donation could not be deleted. Try again.");
      setBusy(false);
    }
  }

  const fields = [["Donor", name], ["Donation date", formatEventDate(donation.donationDate)],
    ["Blood bank, camp or hospital", row.place], ["City", row.city], ["Donated for", donation.donatedFor], ["Notes", donation.notes]];
  return <dialog ref={ref} className={`fk-document-dialog fk-edu-picker fk-blood-dialog${confirming ? " is-danger" : ""}`}
    aria-labelledby="fk-blood-details-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
    <div className="fk-blood-dialog-head">
      <h2 id="fk-blood-details-title">Donation Details</h2>
      <div className="fk-blood-menu" ref={menu}>
        <button type="button" aria-label="Donation actions" aria-haspopup="menu" aria-expanded={menuOpen} disabled={busy}
          onClick={() => setMenuOpen(!menuOpen)}><EllipsisVertical size={20} aria-hidden="true" /></button>
        {menuOpen && <div role="menu" className="fk-blood-menu-list">
          <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onEdit(); }}><Pencil size={15} aria-hidden="true" /> Edit</button>
          <button type="button" role="menuitem" className="fk-blood-menu-danger" onClick={() => { setMenuOpen(false); setConfirming(true); }}>
            <Trash2 size={15} aria-hidden="true" /> Delete</button>
        </div>}
      </div>
      <button className="fk-blood-dialog-close" type="button" aria-label="Close" disabled={busy} onClick={onClose}><X size={18} /></button>
    </div>
    <dl className="fk-blood-fields">
      {fields.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    <h3 className="fk-blood-subheading">Certificate</h3>
    {row.item ? <button type="button" className="fk-edu-pick fk-blood-certificate" onClick={onViewCertificate}>
      <Thumb item={row.item} originalUrl={originalUrl} className="fk-edu-pick-thumb" />
      <span className="fk-edu-pick-text"><strong>Blood Donation Certificate</strong><small>Tap to view</small></span>
      <ChevronRight size={20} aria-hidden="true" className="fk-edu-row-arrow" />
    </button> : <div className="fk-blood-nocertificate">
      <p>No certificate added for this donation.</p>
      <button type="button" className="fk-edu-secondary" disabled={busy} onClick={addCertificate}><Plus size={17} aria-hidden="true" /> Add Certificate</button>
    </div>}
    {confirming && <p className="fk-edu-confirm">Delete the donation of {formatEventDate(donation.donationDate)}?
      {row.item ? " The certificate stays in Documents." : ""}</p>}
    {error && <p className="fk-edu-error" role="alert">{error}</p>}
    {confirming && <div className="fk-edu-picker-actions">
      <button type="button" className="fk-edu-secondary" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
      <button type="button" className="fk-edu-danger" disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Delete"}</button>
    </div>}
  </dialog>;
}

/**
 * The account's donations added without a certificate, reloaded when a document is saved. donations is null while loading.
 * enabled false skips the request (a section or profile that cannot have them).
 */
export function useBloodDonations(enabled = true) {
  const [donations, setDonations] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    listBloodDonations(controller.signal)
      .then((list) => { if (!controller.signal.aborted) { setDonations(list); setLoadError(""); } })
      .catch((cause) => { if (!controller.signal.aborted) setLoadError(cause.message || "Donations added without a certificate could not be loaded."); });
    return () => controller.abort();
  }, [enabled, count]);
  useEffect(() => {
    if (!enabled) return undefined;
    const refresh = () => setCount((value) => value + 1);
    window.addEventListener(DOCUMENT_SAVED, refresh);
    return () => window.removeEventListener(DOCUMENT_SAVED, refresh);
  }, [enabled]);
  return { donations, loadError, reload: () => setCount((value) => value + 1) };
}

/**
 * rows: bloodDonationRows() (the certificates); profiles: family strip profiles ({ id, name, label, connectedPhotoUrl }), All
 * Family included; member: the selected profile id, or null for All Family; bloodGroups: Map(profile id → blood group from the
 * profile); ownIds: the profiles donations can be added for; onSelectMember(id); onResume(item) reopens a certificate still in
 * review; viewerActions: the viewer's actions.
 */
export default function BloodDonations({ rows, profiles, member, bloodGroups, ownIds, onSelectMember, onResume, viewerActions }) {
  const { donations, loadError, reload } = useBloodDonations();
  const [viewing, setViewing] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [form, setForm] = useState(null); // { donation } — donation is absent when adding
  const [choosing, setChoosing] = useState(null); // memberId suggested for the new donation

  const people = profiles.filter(({ id }) => id !== "all-family");
  const own = people.filter(({ id }) => ownIds.has(id));
  const nameOf = (profile) => profile?.name || profile?.label || "Family member";
  const history = bloodHistoryRows(rows, donations || [], ownIds);
  const rowsOf = (id) => history.filter(({ memberId }) => memberId === id);
  // Back from View Profile reopens the certificate that was open.
  useReopenDocument(member ? rowsOf(member).filter(hasCertificate).map(({ item }) => item.documentId) : [], setViewing);
  const detail = history.find(({ id, donation }) => donation && id === detailId);
  const changed = () => { setForm(null); setDetailId(null); reload(); };
  // A certificate photo attached while entering a donation goes through the usual review, then is linked to the donation.
  const saved = (donation, photo) => {
    changed();
    if (photo) window.dispatchEvent(new CustomEvent(OPEN_DOCUMENT_UPLOAD, { detail: { bloodDonation: donation, files: [photo] } }));
  };
  const addButton = (memberId) => <button type="button" className="fk-blood-add" disabled={donations === null && !loadError}
    onClick={() => setChoosing({ memberId })}><Plus size={15} aria-hidden="true" /> Add Donation</button>;
  const dialogs = <>
    {loadError && <p className="fk-blood-empty fk-blood-error" role="alert">{loadError}</p>}
    {choosing && <AddChoice onClose={() => setChoosing(null)}
      onManual={() => { setForm({ memberId: choosing.memberId }); setChoosing(null); }}
      onUpload={() => {
        setChoosing(null);
        window.dispatchEvent(new CustomEvent(OPEN_DOCUMENT_UPLOAD, { detail: { bloodCertificate: { memberId: member || null } } }));
      }} />}
    {form && <DonationForm donation={form.donation} people={own} memberId={form.memberId} onClose={() => setForm(null)} onSaved={saved} />}
    {detail && !form && <DonationDetails row={detail} name={nameOf(people.find(({ id }) => id === detail.memberId))}
      originalUrl={viewerActions.originalUrl} onClose={() => setDetailId(null)} onDeleted={changed}
      onEdit={() => setForm({ donation: detail.donation })}
      onViewCertificate={() => { setDetailId(null); setViewing(detail.item.documentId); }} />}
  </>;

  if (!member) {
    const donors = people.filter(({ id }) => rowsOf(id).length);
    const certificates = history.filter(hasCertificate).length;
    return <section className="fk-blood-page" aria-label="Blood donations">
      <div className="fk-blood-summary">
        <span className="fk-blood-mark"><Droplet size={26} aria-hidden="true" /></span>
        <span className="fk-blood-summary-text"><small>Family Summary</small><strong>{plural(donors.length, "Member", "Members")}</strong></span>
        <span className="fk-blood-stat"><b>{history.length}</b><small>{history.length === 1 ? "Donation" : "Donations"}</small></span>
        <span className="fk-blood-stat"><b>{certificates}</b><small>{certificates === 1 ? "Certificate" : "Certificates"}</small></span>
      </div>
      <div className="fk-blood-heading-row">
        <h2 className="fk-blood-heading">Blood Donation History</h2>
        {own.length > 0 && addButton(own.some(({ id }) => id === "PROFILE#SELF") ? "PROFILE#SELF" : own[0].id)}
      </div>
      {donors.length === 0 ? <p className="fk-blood-empty">No blood donations added yet. Add a donation, or upload a certificate with +.</p>
        : <div className="fk-edu-list">
          {donors.map((profile) => <button key={profile.id} type="button" className="fk-edu-row fk-idt-row fk-blood-member"
            onClick={() => onSelectMember(profile.id)}>
            <Person profile={profile} name={nameOf(profile)} />
            <span className="fk-edu-row-text fk-blood-row-text">
              <strong>{nameOf(profile)}</strong>
              {profile.label && <span className="fk-cat-identity-record-relationship">{profile.label}</span>}
              <Counts rows={rowsOf(profile.id)} />
            </span>
            <ChevronRight size={20} aria-hidden="true" className="fk-edu-row-arrow" />
          </button>)}
        </div>}
      {dialogs}
    </section>;
  }

  const profile = people.find(({ id }) => id === member);
  const name = nameOf(profile);
  const memberHistory = rowsOf(member);
  const certificates = memberHistory.filter(hasCertificate);
  const last = memberHistory.filter(({ pending }) => !pending).find(({ date }) => date)?.date;
  const bloodGroup = bloodGroups?.get(member);
  const rowOf = (item) => certificates.find((row) => row.item === item);
  return <section className="fk-blood-page" aria-label={`Blood donations of ${name}`}>
    <div className="fk-blood-person">
      <Person profile={profile} name={name} />
      <span className="fk-blood-row-text">
        <strong>{name}</strong>
        <span className="fk-blood-tags">
          {profile?.label && <span className="fk-cat-identity-record-relationship">{profile.label}</span>}
          {bloodGroup && <span className="fk-blood-group" aria-label={`Blood group ${bloodGroup}`}><Droplet size={12} aria-hidden="true" />{bloodGroup}</span>}
        </span>
        <Counts rows={memberHistory} />
        {last && <small className="fk-idt-extra"><CalendarClock size={14} aria-hidden="true" />Last donated {formatEventDate(last)}</small>}
      </span>
    </div>
    <div className="fk-blood-heading-row">
      <h2 className="fk-blood-heading">Donation History ({memberHistory.length})</h2>
      {ownIds.has(member) && addButton(member)}
    </div>
    {memberHistory.length === 0 ? <p className="fk-blood-empty">No blood donations for {name} yet.
      {ownIds.has(member) ? " Add a donation, or upload a certificate with +." : ""}</p>
      : <div className="fk-edu-list">
        {memberHistory.map((row) => <DonationRow key={row.id} row={row} originalUrl={viewerActions.originalUrl}
          onOpen={() => row.donation ? setDetailId(row.id) : row.pending ? onResume(row.item) : setViewing(row.item.documentId)} />)}
      </div>}
    <RecordListActions rows={certificates.map((row) => ({ ...row, name }))} viewing={viewing} onCloseViewer={() => setViewing(null)}
      pickLabel={(row) => ["Blood Donation Certificate", row.date && formatEventDate(row.date)].filter(Boolean).join(" • ")}
      {...viewerActions} viewer={{
        titleOf: () => "Blood Donation Certificate",
        subtitle: (item) => [name, rowOf(item)?.date && formatEventDate(rowOf(item).date)].filter(Boolean).join(" • "),
        labelOf: (item) => dateText(rowOf(item)?.date),
      }} />
    {dialogs}
  </section>;
}
