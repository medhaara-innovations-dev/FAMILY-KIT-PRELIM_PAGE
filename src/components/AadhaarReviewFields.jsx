import { compactEducationTitle } from "./compactEducationTitle.mjs";
import { useState } from "react";
import { CalendarDays, Contact, FileText, MapPin, Pencil, UserRound, UsersRound } from "lucide-react";
import { AadhaarNumber } from "./ScanDetails.jsx";
import { displayExtractedField, extractedFieldRank } from "./extractedFieldDisplay.mjs";
import { isIncomeOrEwsCertificate, replaceReviewValue, reviewDocumentRows } from "./reviewDocumentFields.mjs";
import "./AadhaarReviewFields.css";

const panFields = [
  ["name", "Name", UserRound],
  ["date of birth", "Date of birth", CalendarDays],
  ["pan number", "PAN number", Contact],
  ["fathers name", "Father's name", UsersRound],
];

const companyPanFields = [
  ["company name", "Company name", FileText],
  ["incorporation date", "Date of incorporation", CalendarDays],
  panFields[2],
];

function AddressField({ label, value, onChange }) {
  return <textarea className="fk-review-address-field" aria-label={label} rows={3} maxLength={500}
    value={value ?? ""} readOnly={!onChange} onChange={onChange} />;
}

export default function AadhaarReviewFields({ fields, onApply, documentId, canReveal, canRevealBankAccount, canRevealPan, canRevealVoterId, canRevealCasteCertificate, canRevealRationCard, editing, setEditing, pan, aadhaar, childNameOnly, education, manualEducationResult, onManualEducationResult,
  originalFields, extraFields = [], additionalCorrections, onApplyAdditional, notice, educationLayout = false }) {
  const [draft, setDraft] = useState(null);
  const [draftAdditional, setDraftAdditional] = useState({});
  const shown = editing && draft ? draft : fields;
  const identity = shown.aadhaar;
  const incomeOrEws = isIncomeOrEwsCertificate(fields.documentType);
  const rows = !aadhaar ? [] : [
    ["fullName", "Name", UserRound],
    [identity.dateOfBirth ? "dateOfBirth" : "yearOfBirth", identity.dateOfBirth?.length === 4 || !identity.dateOfBirth ? "Year of Birth" : "Date of Birth", CalendarDays],
    ["fatherName", "Father’s Name", UsersRound],
    ["lastFourDigits", "Aadhaar Number", Contact],
    ["address", "Address", MapPin],
  ].filter(([key]) => fields.aadhaar[key] || (key === "fullName" && Object.hasOwn(fields.aadhaar, key)))
    .map(([key, fallback, icon]) => [key, fields.aadhaarLabels?.[key] || fallback, icon]);
  const dynamicRows = !pan && !aadhaar ? reviewDocumentRows(originalFields || fields, {
    education: Boolean(education), manualEducationResult: Boolean(onManualEducationResult),
  })
    .sort((a, b) => education || fields.policy || incomeOrEws || ["Driving Licence", "Passport", "Voter ID", "RC Book", "Ration Card", "Birth Certificate", "Bank Details", "Caste Certificate"].includes(fields.documentType) ? 0
      : extractedFieldRank(a.fieldKey, a.label) - extractedFieldRank(b.fieldKey, b.label)) : [];
  const title = shown.title || shown.documentType;

  return <>
    <section className="fk-aadhaar-extracted">
      <header className="fk-review-details-heading">
        <div><h3 id="fk-scan-review-heading" tabIndex={-1}>Extracted Details</h3>
          <p>{(["Passport", "Voter ID", "RC Book", "Ration Card", "Birth Certificate"].includes(fields.documentType) && !onApply) || childNameOnly
            ? "Check the saved details against the original." : "Please verify the information before saving."}</p></div>
        {!editing && (onApply || extraFields.length > 0) && <button className="fk-review-secondary" type="button" onClick={() => {
          setDraft(fields);
          setDraftAdditional(additionalCorrections || {});
          setEditing(true);
        }}><Pencil size={16} aria-hidden="true" /> Edit Details</button>}
      </header>
      {notice}
      <dl className={educationLayout ? "fk-aadhaar-review-card fk-education-review-layout" : "fk-aadhaar-review-card"}>
        {pan && (fields.panHolderType === "company" ? companyPanFields : panFields).map(([key, fallback, Icon]) => {
          const index = fields.details?.findIndex((field, i) =>
            (field.fieldKey ? field.fieldKey === key : field.label === fallback) &&
            (field.value || originalFields?.details?.[i]?.value)) ?? -1;
          if (index < 0) return null;
          const field = shown.details[index];
          const label = field.label || fallback;
          const value = displayExtractedField(field.value, key, label);
          return <div className="fk-aadhaar-review-row" key={key}>
            <dt><Icon size={20} aria-hidden="true" />{label}</dt>
            <dd>{editing ? <input aria-label={label} maxLength={500} value={value ?? ""}
              onChange={(event) => setDraft({ ...shown, details: shown.details.map((entry, i) =>
                i === index ? { ...entry, value: event.target.value } : entry) })} />
              : key === "pan number" && value ? <AadhaarNumber key={documentId} pan documentId={documentId}
                lastFourDigits={value.slice(-4)} canReveal={canRevealPan} /> : value}</dd>
          </div>;
        })}
        {rows.map(([key, label, Icon]) => {
          const value = displayExtractedField(identity[key], key, label);
          return <div className={`fk-aadhaar-review-row${key === "address" ? " fk-aadhaar-review-address" : ""}`} key={key}>
          <dt><Icon size={20} aria-hidden="true" /><span>{label}</span></dt>
          <dd>{key === "lastFourDigits"
            ? <AadhaarNumber documentId={documentId} lastFourDigits={identity.lastFourDigits} canReveal={canReveal} />
            : key === "address" && editing ? <AddressField label={label} value={identity[key]} onChange={(event) =>
                setDraft({ ...shown, aadhaar: { ...identity, [key]: event.target.value } })} />
            : editing ? <textarea aria-label={label} rows={1} maxLength={500}
              value={identity[key] ?? ""} onChange={(event) =>
                setDraft({ ...shown, aadhaar: { ...identity, [key]: event.target.value } })} />
              : value || (key === "fullName" ? "Enter the name from the original" : "")}</dd>
        </div>;
        })}
        {dynamicRows.map(({ path, label, fieldKey }) => {
          if (fieldKey === "manualEducationResult") return <div key={fieldKey} className="fk-education-manual-result">
            <dt><label htmlFor="fk-education-manual-result">{label}</label></dt>
            <dd><input id="fk-education-manual-result" value={manualEducationResult} placeholder="Optional — enter manually if known"
              maxLength={30} onChange={(event) => onManualEducationResult(event.target.value)} />
            <small>Enter a percentage or include CGPA or SGPA after the number. Leave blank if unknown.</small></dd>
          </div>;
          const value = displayExtractedField(path.reduce((node, key) => node?.[key], shown), fieldKey, label);
          const birth = fields.documentType === "Birth Certificate";
          const childName = birth && fieldKey === "childName";
          const canEdit = editing && (!childNameOnly || childName) && !(education && ["percentage", "cgpa", "sgpa"].includes(fieldKey)) &&
            !(birth && fieldKey === "registration number");
          const voterNumber = fields.documentType === "Voter ID" && fieldKey === "voter card number";
          const casteNumber = fields.documentType === "Caste Certificate" && fieldKey === "caste certificate number";
          const rationNumber = fields.documentType === "Ration Card" && fieldKey === "rice card number";
          const maskedNumber = incomeOrEws && fieldKey === "certificate number";
          const rank = extractedFieldRank(fieldKey, label);
          const isAddress = fieldKey === "nativePlace" || /address/i.test(label) || /address/i.test(fieldKey || "");
          const isLicenceRelationship = fields.documentType === "Driving Licence" &&
            fieldKey === "relationship and relative's name";
          const Icon = childName || rank === 0 ? UserRound : rank === 1 ? CalendarDays : isAddress ? MapPin : FileText;
          const layout = isAddress ? " fk-aadhaar-review-address"
            : isLicenceRelationship ? "" : " fk-dynamic-review-row";
          return <div className={`fk-aadhaar-review-row${layout}`} key={JSON.stringify(path)}>
            <dt><Icon size={20} aria-hidden="true" /><span>{label}</span></dt>
            <dd>{childName ? <>
              {canEdit ? <input aria-label={label} placeholder="Enter child name (optional)" maxLength={500}
                value={value || ""} onChange={(event) => setDraft(replaceReviewValue(shown, path, event.target.value))} />
                : value || "Name Not Available"}
              {!canEdit && value && fields.childNameSource && <p>{fields.childNameSource === "user_entered"
                ? "Entered by you" : "Extracted from certificate"}</p>}
              {!canEdit && !value && onApply && <p>Use Edit Details to enter the child’s name.</p>}
            </> : isAddress && canEdit ? <AddressField label={label} value={value} onChange={(event) =>
                setDraft(replaceReviewValue(shown, path, event.target.value))} />
              : fields.documentType === "Bank Details" && fieldKey === "account number"
                ? <AadhaarNumber key={documentId} bankAccount documentId={documentId} lastFourDigits={value} canReveal={canRevealBankAccount} />
              : voterNumber ? <AadhaarNumber key={documentId} voterId documentId={documentId} lastFourDigits={value}
                  canReveal={canRevealVoterId} />
              : casteNumber ? <AadhaarNumber key={documentId} casteCertificate documentId={documentId} lastFourDigits={value}
                  canReveal={canRevealCasteCertificate} />
              : rationNumber ? <AadhaarNumber key={documentId} rationCard documentId={documentId} lastFourDigits={value}
                  canReveal={canRevealRationCard} />
              : maskedNumber ? `•••• ${value}` : canEdit ? <textarea aria-label={label} rows={(value?.length || 0) > 60 ? 3 : 1}
              maxLength={500} value={value ?? ""} onChange={(event) =>
                setDraft(replaceReviewValue(shown, path, event.target.value))} /> : <>
                  {education && fieldKey === "percentage" && typeof value === "string"
                    ? value.replace(/\s*%$/, " percent") : value}
                  {fieldKey === "marksObtained" && education?.maximumMarks && value && ` out of ${education.maximumMarks}`}
                  {education?.manualResult === fieldKey && <p>Entered manually</p>}
                </>}</dd>
          </div>;
        })}
        {extraFields.map(({ id, label, originalValue, correctedValue }) => {
          const value = (editing ? draftAdditional : additionalCorrections)?.[id] ?? correctedValue ?? originalValue;
          const isAddress = /address/i.test(label);
          const Icon = isAddress ? MapPin : FileText;
          return <div className={`fk-aadhaar-review-row ${isAddress ? "fk-aadhaar-review-address" : "fk-dynamic-review-row"}`} key={id}>
            <dt><Icon size={20} aria-hidden="true" />{label}</dt>
            <dd>{isAddress && editing ? <AddressField label={label} value={value} onChange={(event) =>
                setDraftAdditional({ ...draftAdditional, [id]: event.target.value })} />
              : editing ? <textarea aria-label={label} rows={(value?.length || 0) > 60 ? 3 : 1}
              maxLength={500} value={value ?? ""} onChange={(event) =>
                setDraftAdditional({ ...draftAdditional, [id]: event.target.value })} /> : value}</dd>
          </div>;
        })}
        {!(pan ? fields.details?.some(({ value }) => value) : rows.length || dynamicRows.length || extraFields.length) &&
          <div><p role="status">No details were extracted. Check the original before filing.</p></div>}
      </dl>
    </section>
    <div className="fk-aadhaar-review-card fk-aadhaar-metadata">
      <div><span>Document type</span><strong>{education ? compactEducationTitle(fields.documentType) : fields.documentType}</strong></div>
      <div><span>Title</span>{editing && !education && !childNameOnly && !incomeOrEws && !["Birth Certificate", "Caste Certificate"].includes(fields.documentType) && Object.hasOwn(shown, "title")
        ? <textarea aria-label="Document title" rows={title?.length > 35 ? 2 : 1} maxLength={500} value={shown.title ?? ""}
          onChange={(event) => setDraft({ ...shown, title: event.target.value })} />
        : <strong>{education ? compactEducationTitle(title) : title}</strong>}</div>
    </div>
    {editing && <div className="fk-aadhaar-review-columns">
      <button className="fk-review-secondary" type="button" onClick={() => setEditing(false)}>Cancel</button>
      <button className="fk-document-primary" type="button" onClick={() => {
        onApply?.(shown);
        onApplyAdditional?.(draftAdditional);
        setEditing(false);
      }}>Apply changes</button>
    </div>}
  </>;
}
