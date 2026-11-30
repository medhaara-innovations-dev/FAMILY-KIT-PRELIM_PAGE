import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { updateFamilyMember } from "../api/familyMembersApi.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";
import { updateFamilyKitProfile } from "../auth/authService.js";
import { CheckCircle2, ChevronRight, FileText, TriangleAlert } from "lucide-react";
import { DOCUMENT_SAVED } from "../api/documentsApi.js";
import { downloadScan, saveScanReview, scannerRequest } from "../api/documentScannerApi.js";
import { saveEvent } from "../api/eventsApi.js";
import ScanDetails, { AadhaarNumber } from "./ScanDetails.jsx";
import { nameVariationCandidates } from "./documentNameMatching.mjs";
import ScanProgress from "./ScanProgress.jsx";
import "./ScanReview.css";

const categories = ["Identity & Personal", "Education & Career", "Finance & Tax", "Insurance",
  "Property & Home", "Health & Records", "Legal & Family", "Bills & Warranties", "Other Documents"];
const fieldsLabel = (key) => key.replace(/([A-Z])/g, " $1").replace(/^./, (char) => char.toUpperCase());

function suggestedCategory(type = "") {
  if (/insurance|policy|insur/i.test(type)) return "Insurance";
  if (/aadhaar|aadhar|passport|birth certificate|pan card|licen[cs]e/i.test(type)) return "Identity & Personal";
  if (/education|certificate|mark sheet|transcript|diploma/i.test(type)) return "Education & Career";
  if (/bank|tax|payment|statement/i.test(type)) return "Finance & Tax";
  if (/medical|prescription|hospital/i.test(type)) return "Health & Records";
  if (/bill|invoice|warranty/i.test(type)) return "Bills & Warranties";
  if (/property|deed/i.test(type)) return "Property & Home";
  if (/legal|agreement/i.test(type)) return "Legal & Family";
  return "Other Documents";
}

const nameKey = (value) => (value || "").normalize("NFKC").toLocaleLowerCase()
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

export function suggestMember(subject, profiles) {
  const name = nameKey(subject?.name);
  if (!name) return "";
  const matches = profiles.filter((profile) => nameKey(profile.matchName ?? profile.name) === name);
  const birthDate = subject?.dateOfBirth;
  if (!birthDate) return matches.length === 1 ? matches[0].memberId : "";
  const sameBirthDate = matches.filter((profile) => profile.dateOfBirth?.slice(0, 10) === birthDate);
  if (sameBirthDate.length === 1) return sameBirthDate[0].memberId;
  return matches.length === 1 && !matches[0].dateOfBirth ? matches[0].memberId : "";
}

function reviewDefaults(extracted) {
  if (extracted && Object.hasOwn(extracted, "title") && !extracted.title?.trim() && extracted.documentType) {
    return { ...extracted, title: extracted.documentType };
  }
  return extracted ?? null;
}

function missingFieldCount(data) {
  return Object.entries(data).reduce((count, [key, value]) => {
    if (["lastFourDigits", "label", "title"].includes(key)) return count;
    if (value && typeof value === "object") return count + missingFieldCount(value);
    return count + (value == null || value === "" ? 1 : 0);
  }, 0);
}

function ReviewFields({ data, onChange, group }) {
  if (Array.isArray(data)) return data.map((value, index) => (
    <fieldset key={index}><legend>Entry {index + 1}</legend>
      {typeof value === "object" && value !== null
        ? <ReviewFields data={value} onChange={(next) => onChange(data.map((old, i) => i === index ? next : old))} />
        : <input aria-label={`Entry ${index + 1}`} maxLength={500} value={value ?? ""}
          onChange={(event) => onChange(data.map((old, i) => i === index ? event.target.value : old))} />}
    </fieldset>
  ));
  return Object.entries(data).map(([field, value]) => {
    if (field === "lastFourDigits" || field === "label" || (group === "aadhaar" && ["gender", "yearOfBirth"].includes(field))) return null;
    const label = field === "value" && data.label ? data.label : fieldsLabel(field);
    const update = (next) => onChange({ ...data, [field]: next });
    const optional = field === "title";
    return value && typeof value === "object" ? (Array.isArray(value) && !value.length ? null :
      <fieldset key={field}><legend>{label}</legend><ReviewFields data={value} onChange={update} group={field} /></fieldset>
    ) : <label key={field} className="fk-extracted-field" data-missing={!optional && (value == null || value === "") ? "true" : undefined}>{label}<input value={value ?? ""} placeholder={optional ? data.documentType : "Not found"} maxLength={500}
      onChange={(event) => update(event.target.value)} /></label>;
  });
}

export default function ScanReview({ scan, profiles, onDone, onRestart, initialMemberId }) {
  const navigate = useNavigate();
  const [renameChoice, setRenameChoice] = useState("");
  const [phase, setPhase] = useState("scan");
  const [detail, setDetail] = useState(null);
  const [fields, setFields] = useState(null);
  const [selectedMember, setMemberId] = useState(initialMemberId ?? (scan.autoAssign ? null : scan.memberId));
  const subject = detail?.filingSuggestion?.subject;
  const memberId = selectedMember ?? suggestMember(subject, profiles);
  const variations = !memberId && selectedMember === null ? nameVariationCandidates(subject, profiles) : [];
  const [category, setCategory] = useState("Other Documents");
  const [subcategory, setSubcategory] = useState("");
  const [suggested, setSuggested] = useState(false);
  const [links, setLinks] = useState([]);
  const [reminder, setReminder] = useState("");
  const [saved, setSaved] = useState(null);
  const [reminderSaved, setReminderSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recordOpen, setRecordOpen] = useState(false);
  const [error, setError] = useState("");
  const profileName = profiles.find((profile) => profile.memberId === memberId)?.name || "the selected profile";

  async function loadDetails() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const record = await scannerRequest(`/${encodeURIComponent(scan.documentId)}`);
      setDetail(record);
      setFields(reviewDefaults(record.extracted));
      const category = record.filingSuggestion?.category;
      setCategory(categories.includes(category) ? category : suggestedCategory(record.extracted?.documentType));
      setSubcategory((record.filingSuggestion?.subcategory || record.extracted?.documentType || "").slice(0, 100));
      setPhase("details");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (phase !== "details") return;
    document.getElementById("fk-scan-review-heading")?.focus();
  }, [phase]);

  async function original() {
    try {
      window.location.assign(await downloadScan(scan.documentId));
    } catch (failure) {
      setError(failure.message);
    }
  }

  async function confirmRename(profile, displayName) {
    if (busy || !subject?.name || renameChoice !== profile.memberId) return;
    setBusy(true);
    setError("");
    try {
      const expectedDocumentProfileName = displayName;
      const result = profile.memberId === SELF_PROFILE_ID
        ? await updateFamilyKitProfile({ yourName: subject.name, expectedDocumentProfileName })
        : await updateFamilyMember(profile.memberId, { name: subject.name, expectedDocumentProfileName });
      if (result) {
        setMemberId(profile.memberId);
        setRenameChoice("");
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function createProfileFromScan() {
    navigate("/family/add", { state: { documentDraft: {
      id: scan.documentId, name: subject.name, dateOfBirth: subject.dateOfBirth,
    } } });
  }

  async function save() {
    if (busy || !memberId) return;
    setPhase("saving");
    setBusy(true);
    setError("");
    try {
      const record = await saveScanReview(scan.documentId, {
        memberId, category, subcategory, linkedMemberIds: links, extracted: reviewDefaults(fields),
      });
      setSaved(record);
      window.dispatchEvent(new Event(DOCUMENT_SAVED));
      if (reminder) {
        try {
          await saveEvent({ title, startDate: reminder, endDate: reminder,
            allDay: true, recurrence: "none", kind: "reminder", category: category === "Insurance" ? "Insurance" : "Personal",
            reminderTime: "09:00", familyEvent: false });
          setReminderSaved(true);
        } catch {
          setError("Document saved. The reminder could not be created.");
        }
      }
      setPhase("saved");
    } catch (failure) {
      setError(failure.message);
      setPhase("details");
    } finally {
      setBusy(false);
    }
  }

  const missing = fields ? missingFieldCount(fields) : 0;
  const edited = JSON.stringify(fields) !== JSON.stringify(reviewDefaults(detail?.extracted));
  const title = fields?.title?.trim() || fields?.documentType || detail?.fileName || scan.fileName;
  const relatedNames = [...(fields?.coveredMembers || []), ...(fields?.nominees || []).map(({ name }) => name)].filter(Boolean);
  const normalize = (value) => value.trim().toLocaleLowerCase();
  const unmatched = relatedNames.filter((related) =>
    !profiles.some(({ name }) => typeof name === "string" && normalize(related) === normalize(name)));
  function reviewConnections() {
    if (!suggested) {
      setLinks(profiles.filter(({ memberId: id, name }) => id !== memberId && typeof name === "string" &&
        relatedNames.some((related) => normalize(related) === normalize(name))).map(({ memberId: id }) => id));
      setSuggested(true);
    }
    setPhase("connections");
  }

  return <div className={phase === "details" ? "fk-scan-review fk-extracted-review" : "fk-scan-review"}>
    {phase === "scan" ? <ScanProgress scan={scan} onDone={loadDetails} doneLabel="Review details" /> : <>
      <ol className="fk-scan-progress-steps" aria-label="Document steps">
        <li><span>1</span>Capture</li><li aria-current={["details", "connections"].includes(phase) ? "step" : undefined}>
          <span>2</span>Review</li><li aria-current={["ready", "saving", "saved"].includes(phase) ? "step" : undefined}><span>3</span>Save</li>
      </ol>
      {phase === "details" && <>
        <button className="fk-review-original" type="button" onClick={original}>
          <span className="fk-review-file-icon"><FileText size={18} aria-hidden="true" /></span>
          <span><strong>{title}</strong><small>View original</small></span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        <h3 id="fk-scan-review-heading" tabIndex={-1}>Extracted Details</h3>
        <div className="fk-review-notice" data-tone={!fields || missing ? "attention" : "ready"} role="status">
          {!fields || missing ? <TriangleAlert size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
          <div><strong>{!fields || missing ? "Needs attention" : edited ? "Details updated" : "Ready to review"}</strong>
            <p>{!fields ? "No details were extracted. You can still file the original."
              : missing ? "Check any blank fields against the original." : "Check the details against the original before saving."}</p>
          </div>
        </div>
        {fields && <div className="fk-review-field-grid">
          <ReviewFields data={fields} onChange={setFields} />
          {fields.aadhaar && (fields.aadhaar.lastFourDigits
            ? <AadhaarNumber documentId={scan.documentId} lastFourDigits={fields.aadhaar.lastFourDigits}
                canReveal={detail?.canRevealAadhaar} />
            : <p>Aadhaar number: Not found</p>)}
        </div>}
        <fieldset className="fk-review-filing"><legend>Filing details</legend>
        {variations.map(({ profile, displayName }) => (
          <div className="fk-review-notice" data-tone="attention" key={profile.memberId}>
            <TriangleAlert size={18} aria-hidden="true" />
            <div>
              <strong>Name difference detected</strong>
              <p>Name on document: {subject.name}</p>
              <p>Name in FamilyKit: {displayName}</p>
              <p>{profile.matchName ? "Are both names yours?" : "Do both names refer to the same person?"}</p>
              <button type="button" className="fk-review-secondary" disabled={busy} onClick={() => { setRenameChoice(""); setMemberId(profile.memberId); }}>
                Confirm and keep profile name
              </button>
              {renameChoice === profile.memberId ? <>
                <p>Proposed profile name: {subject.name}</p>
                <button type="button" className="fk-review-secondary" disabled={busy} onClick={() => confirmRename(profile, displayName)}>Confirm profile rename</button>
                <button type="button" className="fk-review-secondary" disabled={busy} onClick={() => setRenameChoice("")}>Cancel rename</button>
              </> : <button type="button" className="fk-review-secondary" disabled={busy}
                onClick={() => setRenameChoice(profile.memberId)}>Update profile name</button>}

            </div>
          </div>
        ))}
        {subject?.name && !memberId && <button type="button" className="fk-review-secondary" disabled={busy}
          onClick={createProfileFromScan}>Create a family member profile</button>}
        <label>Record belongs to<select value={memberId} onChange={(event) => {
          const id = event.target.value;
          setMemberId(id);
          setLinks((current) => current.filter((value) => value !== id));
        }}>
          <option value="">Choose a family profile</option>
          {profiles.map(({ memberId: id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}>
          {categories.map((value) => <option key={value}>{value}</option>)}
        </select></label>
        <label>Subcategory<input value={subcategory} maxLength={100} onChange={(event) => setSubcategory(event.target.value)} /></label>

        </fieldset>
        <footer className="fk-review-footer">
          {!memberId && <p>Choose the family profile this document belongs to.</p>}
          <div className="fk-review-footer-actions">
            <button className="fk-review-secondary" type="button" disabled={!memberId} onClick={reviewConnections}>Review connections</button>
            <button type="button" className="fk-document-primary" disabled={!memberId} onClick={save}>
              {edited ? "Save changes" : "Save document"}
            </button>
          </div>
          <small>Make sure all the details are right.</small>
        </footer>
      </>}
      {phase === "connections" && <>
        <h3>Review Connections</h3>
        <fieldset><legend>People linked</legend>
          {profiles.filter(({ memberId: id }) => id !== memberId).map(({ memberId: id, name }) => <label key={id} className="fk-scan-review-check">
            <input type="checkbox" checked={links.includes(id)} onChange={(event) => {
              const checked = event.target.checked;
              setLinks((current) => checked ? [...current, id] : current.filter((value) => value !== id));
            }} /> {name}
          </label>)}
          {relatedNames.length > 0 && <p>Names found in the document: {relatedNames.join(", ")}</p>}
          {unmatched.length > 0 && <p>No family profile matched: {unmatched.join(", ")}</p>}
          <p>Links organize the record. Document access is managed separately.</p>
        </fieldset>
        {fields?.advisorContact?.name && <p>Advisor: {fields.advisorContact.name} {fields.advisorContact.mobile || ""}</p>}
        <button type="button" onClick={() => setPhase("details")}>Back</button>
        <button type="button" className="fk-document-primary" onClick={() => setPhase("ready")}>Continue</button>
      </>}
      {phase === "ready" && <>
        <h3>Ready to Save</h3><p>{title} will be filed under {profileName} in {category}.</p>
        <label>Reminder date (optional)<input type="date" value={reminder} onChange={(event) => setReminder(event.target.value)} /></label>
        <button type="button" onClick={() => setPhase("connections")}>Back</button>
        <button type="button" className="fk-document-primary" onClick={save}>Save document</button>
      </>}
      {phase === "saving" && <p role="status">Saving your document, reviewed details and connections...</p>}
      {phase === "saved" && <>
        <CheckCircle2 size={36} aria-hidden="true" /><h3>Document Saved!</h3>
        <p>{title} was filed under {profileName} in {category}{subcategory ? ` / ${subcategory}` : ""}.</p>
        {reminderSaved && <p>Reminder created for {reminder}.</p>}
        <button type="button" onClick={() => setRecordOpen((open) => !open)}>{recordOpen ? "Hide record" : "View record"}</button>
        {recordOpen && <ScanDetails document={saved} onClose={() => setRecordOpen(false)} />}
        <button type="button" onClick={onRestart}>Scan another document</button>
        <button type="button" className="fk-document-primary" onClick={onDone}>Done</button>
      </>}
    </>}
    {busy && phase === "scan" && <p role="status">Loading extracted details...</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
