import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { updateFamilyMember } from "../api/familyMembersApi.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";
import { updateFamilyKitProfile } from "../auth/authService.js";
import { CheckCircle2, ChevronRight, FileText, TriangleAlert } from "lucide-react";
import { DOCUMENT_SAVED } from "../api/documentsApi.js";
import { downloadScan, saveScanReview, scannerRequest, stageProfileFiling } from "../api/documentScannerApi.js";
import { saveEvent } from "../api/eventsApi.js";
import ScanDetails, { AadhaarNumber, hideMissingPanFather } from "./ScanDetails.jsx";
import { profileNameCandidates } from "./documentNameMatching.mjs";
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

function reviewDefaults(extracted) {
  if (extracted && Object.hasOwn(extracted, "title") && !extracted.title?.trim() && extracted.documentType) {
    return { ...extracted, title: extracted.documentType };
  }
  return extracted ?? null;
}

function missingFieldCount(data, documentType) {
  return Object.entries(data).reduce((count, [key, value]) => {
    if (["lastFourDigits", "label", "title"].includes(key) || hideMissingPanFather(documentType, value)) return count;
    if (value && typeof value === "object") return count + missingFieldCount(value, documentType);
    return count + (value == null || value === "" ? 1 : 0);
  }, 0);
}

function ReviewFields({ data, onChange, group, documentType }) {
  if (Array.isArray(data)) return data.map((value, index) => hideMissingPanFather(documentType, value) ? null : (
    <fieldset key={index}><legend>Entry {index + 1}</legend>
      {typeof value === "object" && value !== null
        ? <ReviewFields data={value} documentType={documentType} onChange={(next) => onChange(data.map((old, i) => i === index ? next : old))} />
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
      <fieldset key={field}><legend>{label}</legend><ReviewFields data={value} documentType={documentType} onChange={update} group={field} /></fieldset>
    ) : <label key={field} className="fk-extracted-field" data-missing={!optional && (value == null || value === "") ? "true" : undefined}>{label}<input value={value ?? ""} placeholder={optional ? data.documentType : "Not found"} maxLength={500}
      onChange={(event) => update(event.target.value)} /></label>;
  });
}

export default function ScanReview({ scan, profiles, profilesReady, onDone, onRestart, initialMemberId }) {
  const navigate = useNavigate();
  const [phase, setPhase] = useState("scan");
  const [detail, setDetail] = useState(null);
  const [fields, setFields] = useState(null);
  const [selectedMember, setMemberId] = useState(initialMemberId ?? "");
  const [resolution, setResolution] = useState(null);
  const [rejected, setRejected] = useState([]);
  const filing = detail?.filingSuggestion;
  const people = filing?.people ?? [];
  const primaryPeople = people.filter(({ filingRole }) => filingRole === "primary" || filingRole === "joint");
  if (!primaryPeople.length && filing?.subject?.name) primaryPeople.push(filing.subject);
  const memberId = profiles.some((profile) => profile.memberId === selectedMember) ? selectedMember : "";
  const primarySuggestions = memberId ? [] : primaryPeople.map((person) => ({
    person, matches: profileNameCandidates(person, profiles).filter(({ profile }) =>
      !rejected.some((entry) => entry.person === person && entry.id === profile.memberId)),
  }));
  const [category, setCategory] = useState("Other Documents");
  const [subcategory, setSubcategory] = useState("");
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

  function selectMember(id) {
    setMemberId(id);
    setResolution(null);
    setLinks((current) => current.filter((value) => value !== id));
  }

  async function renameProfile() {
    const { person, profile, displayName } = resolution;
    setBusy(true);
    setError("");
    try {
      const result = profile.memberId === SELF_PROFILE_ID
        ? await updateFamilyKitProfile({ yourName: person.name, expectedDocumentProfileName: displayName })
        : await updateFamilyMember(profile.memberId, { name: person.name, expectedDocumentProfileName: displayName });
      if (result) selectMember(profile.memberId);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function createProfile(person) {
    stageProfileFiling(scan.documentId, {
      category, subcategory, linkedMemberIds: links, extracted: reviewDefaults(fields),
    });
    navigate("/family/add", { state: { documentDraft: {
      id: scan.documentId, name: person.name, dateOfBirth: person.dateOfBirth,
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

  const missing = fields ? missingFieldCount(fields, fields.documentType) : 0;
  const edited = JSON.stringify(fields) !== JSON.stringify(reviewDefaults(detail?.extracted));
  const title = fields?.title?.trim() || fields?.documentType || detail?.fileName || scan.fileName;
  const relatedPeople = people.filter(({ filingRole }) => filingRole === "related");
  const knownPeople = new Set([...primaryPeople, ...relatedPeople].map(({ name }) => name.trim().toLowerCase()));
  const legacyNames = [...(detail?.extracted?.coveredMembers ?? []),
    ...(detail?.extracted?.nominees ?? []).map(({ name }) => name)];
  for (const name of legacyNames) {
    if (typeof name !== "string" || !name.trim()) continue;
    const key = name.trim().toLowerCase();
    if (knownPeople.has(key)) continue;
    relatedPeople.push({ name });
    knownPeople.add(key);
  }
  const connectionProfiles = profiles.filter(({ memberId: id }) => id !== memberId);
  const connectionSuggestions = phase === "connections" ? [...primaryPeople, ...relatedPeople].map((person) => ({
    person, matches: profileNameCandidates(person, profiles).filter(({ profile }) => profile.memberId !== memberId),
  })) : [];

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
          <ReviewFields data={fields} documentType={fields.documentType} onChange={setFields} />
          {fields.aadhaar && (fields.aadhaar.lastFourDigits
            ? <AadhaarNumber documentId={scan.documentId} lastFourDigits={fields.aadhaar.lastFourDigits}
                canReveal={detail?.canRevealAadhaar} />
            : <p>Aadhaar number: Not found</p>)}
        </div>}
        <fieldset className="fk-review-filing"><legend>Filing details</legend>
        {primarySuggestions.filter(({ matches }) => matches.length).map(({ person, matches }, index) => (
          <div className="fk-review-notice" data-tone="attention" key={index}>
          <TriangleAlert size={18} aria-hidden="true" />
          <div>
            <strong>{matches.length === 1 ? "Possible profile match" : "Multiple possible profile matches"}</strong>
            <p>Name on document: {person.name}{person.role ? ` (${person.role})` : ""}</p>
            {matches.map(({ profile, displayName }) => (
              <div key={profile.memberId}>
                <p>Name in FamilyKit: {displayName}{profile.relationship ? ` · ${profile.relationship}` : ""}</p>
                <button type="button" className="fk-review-secondary" disabled={busy}
                  onClick={() => {
                    if (person.name === displayName) selectMember(profile.memberId);
                    else setResolution({ person, profile, displayName, step: "compare" });
                  }}>Review this profile</button>
              </div>
            ))}
          </div>
        </div>))}
        {resolution && <fieldset disabled={busy}>
          <legend>Name difference detected</legend>
          <p><strong>Name on uploaded document</strong></p>
          <p>{resolution.person.name} ({detail?.extracted?.documentType || "Document"})</p>
          <p><strong>Existing FamilyKit profile</strong></p>
          <p>{resolution.displayName}{resolution.profile.relationship ? ` (${resolution.profile.relationship})` : ""}</p>
          {resolution.profile.dateOfBirth && <p>Date of birth: {resolution.profile.dateOfBirth.slice(0, 10)}</p>}
          {resolution.step === "compare" ? <>
            <p>Are both names referring to the same person?</p>
            <button type="button" className="fk-review-secondary" onClick={() => setResolution({ ...resolution, step: "name" })}>Yes, same person</button>
            <button type="button" className="fk-review-secondary" onClick={() => {
              const { person, profile } = resolution;
              setRejected((previous) => [...previous, { person, id: profile.memberId }]);
              setResolution(null);
            }}>No, different person</button>
            <button type="button" className="fk-review-secondary" onClick={onDone}>I am not sure. Keep as draft</button>
          </> : <>
            <p>Which name should FamilyKit use for this profile?</p>
            <button type="button" className="fk-review-secondary" onClick={() => selectMember(resolution.profile.memberId)}>Keep existing profile name</button>
            {resolution.step === "rename" ? <button type="button" className="fk-review-secondary" onClick={renameProfile}>Confirm profile name update</button>
              : <button type="button" className="fk-review-secondary" onClick={() => setResolution({ ...resolution, step: "rename" })}>Use document name</button>}
            <button type="button" className="fk-review-secondary" onClick={() => setResolution({ ...resolution, step: "compare" })}>Back</button>
          </>}
        </fieldset>}
        {profilesReady && !resolution && primarySuggestions.filter(({ matches }) => !matches.length).map(({ person }, index) => (
          <div key={index} className="fk-review-notice" data-tone="attention">
            <TriangleAlert size={18} aria-hidden="true" />
            <div>
              <strong>No matching family profile found</strong>
              <p>We couldn’t find a matching profile for {person.name} in your FamilyKit account. Would you like to add one?</p>
              <button type="button" className="fk-review-secondary" disabled={busy}
                onClick={() => createProfile(person)}>Create a family member profile</button>
            </div>
          </div>
        ))}
        <label>Record belongs to<select disabled={busy} value={memberId} onChange={(event) => selectMember(event.target.value)}>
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
            <button className="fk-review-secondary" type="button" disabled={!memberId} onClick={() => setPhase("connections")}>Review connections</button>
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
          {connectionProfiles.map(({ memberId: id, name }) => <label key={id} className="fk-scan-review-check">
            <input type="checkbox" checked={links.includes(id)} onChange={(event) => {
              const checked = event.target.checked;
              setLinks((current) => checked ? [...current, id] : current.filter((value) => value !== id));
            }} /> {name}
          </label>)}
          {connectionSuggestions.map(({ person, matches }, index) => <p key={index}>
            {person.name}{person.role ? ` (${person.role})` : ""}{matches.length > 0 &&
              `: Possible profiles: ${matches.map(({ displayName }) => displayName).join(", ")}`}
          </p>)}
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
