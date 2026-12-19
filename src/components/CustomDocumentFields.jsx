import { useState } from "react";
import { saveScanReview } from "../api/documentScannerApi.js";

export function SavedCustomDocumentFields({ document }) {
  const [saved, setSaved] = useState(document);
  const revision = saved.customFieldsRevision;
  return <CustomDocumentFields fields={saved.customFields ?? []}
    onChange={typeof revision === "string" && !saved.reviewPending ? async (customFields) => {
      setSaved(await saveScanReview(saved.documentId, { customFields, customFieldsRevision: revision }));
    } : undefined} />;
}

export default function CustomDocumentFields({ fields, onChange, disabled }) {
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const locked = disabled || saving;

  async function apply(next) {
    if (locked) return;
    setSaving(true);
    setError("");
    try {
      await onChange(next);
      setDraft(null);
    } catch (failure) {
      setError(failure.message || "The custom fields could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  if (!onChange && !fields.length) return null;
  return <fieldset className="fk-review-filing fk-custom-document-fields" disabled={locked}>
    <legend>Custom fields</legend>
    {fields.map((field) => <div key={field.id}>
      <strong>{field.title}</strong>
      <p className="fk-custom-document-field-value">{field.value}</p>
      {onChange && <div>
        <button type="button" className="fk-review-secondary" disabled={Boolean(draft)}
          aria-label={`Edit ${field.title}`} onClick={() => { setError(""); setDraft(field); }}>Edit</button>
        <button type="button" className="fk-review-secondary" disabled={Boolean(draft)}
          aria-label={`Delete ${field.title}`} onClick={() => apply(fields.filter(({ id }) => id !== field.id))}>Delete</button>
      </div>}
    </div>)}
    {onChange && <p>Add any additional information you want to save with this document.</p>}
    {onChange && !draft && fields.length < 20 && <button type="button" className="fk-review-secondary"
      onClick={() => { setError(""); setDraft({ title: "", value: "" }); }}>+ Add Custom Field</button>}
    {draft && <>
      <label>Field title<input placeholder="Enter field title" maxLength={100} value={draft.title}
        onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
      <label>Enter value<textarea placeholder="Enter information" maxLength={1000} rows={3} value={draft.value}
        onChange={(event) => setDraft({ ...draft, value: event.target.value })} /></label>
      <button type="button" className="fk-review-secondary" onClick={() => {
        if (!draft.title.trim() || !draft.value.trim()) {
          setError("Enter a field title and value.");
          return;
        }
        apply(draft.id ? fields.map((field) => field.id === draft.id ? draft : field)
          : [...fields, { ...draft, id: Array.from(crypto.getRandomValues(new Uint8Array(16)),
            (byte) => byte.toString(16).padStart(2, "0")).join("") }]);
      }}>{draft.id ? "Save field" : "Add Field"}</button>
      <button type="button" className="fk-review-secondary"
        onClick={() => { setError(""); setDraft(null); }}>Cancel</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}
