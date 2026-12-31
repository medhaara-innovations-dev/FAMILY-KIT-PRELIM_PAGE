import { useEffect, useLayoutEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlignLeft, ChevronLeft, ImagePlus, Info, Layers, LayoutGrid, Smartphone } from "lucide-react";
import { reportCategoryOptions } from "./CategoriesPage.jsx";
import SupportConfirmation from "./components/SupportConfirmation.jsx";
import BackLink from "./components/BackLink.jsx";
import { sendProblemReport } from "./api/familyConnectionsApi.js";

const catalog = reportCategoryOptions();
const allowedImages = new Set(["image/jpeg", "image/png", "image/svg+xml"]);
const maxImageSize = 10 * 1024 * 1024;
const initialReport = { section: "", category: "", documentSection: "", description: "", device: "", includeDevice: true };
const screenshotEdge = 1600;

// Redraw the screenshot as a JPEG no wider or taller than 1600px so it uploads quickly and safely.
async function screenshotJpeg(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, screenshotEdge / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((image.naturalWidth || screenshotEdge) * scale));
    canvas.height = Math.max(1, Math.round((image.naturalHeight || screenshotEdge) * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "#FFFFFF";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) throw new Error("screenshot");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    return btoa(binary);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function ReportProblemPage() {
  const [report, setReport] = useState(initialReport);
  const [screenshot, setScreenshot] = useState(null);
  const [preview, setPreview] = useState("");
  const [fileError, setFileError] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [reference, setReference] = useState("");
  const documentsSelected = report.category === "Documents";
  const platform = navigator.userAgentData?.platform || navigator.platform;

  useEffect(() => {
    if (!screenshot) { setPreview(""); return; }
    const url = URL.createObjectURL(screenshot);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [screenshot]);

  useLayoutEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, [reviewing]);

  function update(field, value) {
    setReport((previous) => ({ ...previous, [field]: value }));
  }

  function chooseScreenshot(event) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = "";
    if (!/\.(?:jpe?g|png|svg)$/i.test(file.name) || (file.type && !allowedImages.has(file.type))) {
      setFileError("Choose a JPEG, JPG, PNG, or SVG image.");
    } else if (file.size > maxImageSize) {
      setFileError("Choose an image that is 10 MB or smaller.");
    } else {
      setScreenshot(file);
      setFileError("");
    }
  }

  async function submitReport() {
    if (sending) return;
    setSending(true);
    setSendError("");
    try {
      let attachment;
      if (screenshot) {
        try {
          attachment = { data: await screenshotJpeg(screenshot) };
        } catch {
          setSendError("We couldn’t attach this screenshot. Remove it or choose a PNG or JPEG, then try again.");
          return;
        }
      }
      const result = await sendProblemReport({
        section: report.section,
        category: report.category,
        ...(documentsSelected && report.documentSection && { documentSection: report.documentSection }),
        description: report.description,
        device: report.device,
        ...(report.includeDevice && { platform: [platform, navigator.userAgent].filter(Boolean).join(" · ").slice(0, 300) }),
        ...(attachment && { screenshot: attachment }),
      });
      setReference(result.reference || "");
      setConfirmation(true);
    } catch (failure) {
      setSendError(failure.status && failure.status < 500 && failure.status !== 404 && failure.status !== 401
        ? failure.message : "We couldn’t send your report. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  function reset() {
    setReference("");
    setSendError("");
    setConfirmation(false);
    setReport(initialReport);
    setScreenshot(null);
    setFileError("");
    setReviewing(false);
  }

  const reviewRows = [
    [LayoutGrid, "Category", report.category],
    [Layers, "Section", [report.section, documentsSelected ? report.documentSection : ""].filter(Boolean).join(" · ")],
    [AlignLeft, "Description", report.description],
    ...(screenshot ? [[ImagePlus, "Screenshot", <>{preview && <img src={preview} alt="Attached screenshot" />}{screenshot.name}</>]] : []),
    [Smartphone, "Device Details", [report.device, report.includeDevice ? platform : ""].filter(Boolean).join(" · ")],
  ];

  return <main className="fk-help-page">
    <div className="fk-help-shell fk-report-shell">
      <header className="fk-help-header fk-glass-header fk-glass-sticky fk-glass-sticky--lift">
        {reviewing ? <button type="button" className="fk-report-back" aria-label="Back to edit report" onClick={() => setReviewing(false)}>
          <ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" />
        </button> : <BackLink to="/help-support" aria-label="Back to Help & Support"><ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" /></BackLink>}
        <h1>{reviewing ? "Review Problem" : "Report a Problem"}</h1>
      </header>
      {reviewing ? <section key="review" className="fk-report-stage">
        <p>Review your details before submitting the report.</p>
        <dl className="fk-report-review">
          {reviewRows.map(([Icon, label, value]) => <div key={label}>
            <span><Icon size={18} aria-hidden="true" /></span>
            <div><dt>{label}</dt><dd>{value}</dd></div>
          </div>)}
        </dl>
        <p className="fk-report-note"><Info size={17} aria-hidden="true" /> Our support team will reply to your registered email.</p>
        {sendError && <p className="fk-report-error" role="alert">{sendError}</p>}
        <button className="fk-feedback-send" type="button" disabled={sending} onClick={submitReport}>{sending ? "Sending…" : "Submit Report"}</button>
      </section> : <form key="form" className="fk-report-stage" onSubmit={(event) => { event.preventDefault(); setReviewing(true); }}>
        <p>Select the screen and category where you found the issue.</p>
        <label>Screen or Section Name <span aria-hidden="true">*</span>
          <input type="text" required maxLength={120} placeholder="e.g., Documents, Reminders, Profile"
            value={report.section} onChange={(event) => update("section", event.target.value)} />
        </label>
        <label>Problem Category
          <select required value={report.category} onChange={(event) => update("category", event.target.value)}>
            <option value="">Select a category</option>
            {catalog.categories.map((category) => <option key={category}>{category}</option>)}
          </select>
        </label>
        {documentsSelected && <label>Document Subcategory
          <select required value={report.documentSection} onChange={(event) => update("documentSection", event.target.value)}>
            <option value="">Select a document subcategory</option>
            {catalog.documentSections.map((category) => <option key={category}>{category}</option>)}
          </select>
        </label>}
        <label>Short Description <span aria-hidden="true">*</span>
          <textarea required maxLength={2000} placeholder="Describe the issue in a few sentences…" value={report.description}
            onChange={(event) => update("description", event.target.value)} />
        </label>
        <div>
          <strong>Upload Screenshot (Optional)</strong>
          <label className="fk-report-upload">
            <input type="file" accept=".jpeg,.jpg,.png,.svg,image/jpeg,image/png,image/svg+xml" onChange={chooseScreenshot} />
            {preview ? <img src={preview} alt="" /> : <ImagePlus size={28} aria-hidden="true" />}
            <strong>{screenshot ? screenshot.name : "Add a screenshot"}</strong>
            <small>JPEG, JPG, PNG, or SVG (up to 10 MB)</small>
          </label>
          {screenshot && <button type="button" className="fk-report-remove" onClick={() => { setScreenshot(null); setFileError(""); }}>Remove screenshot</button>}
          {fileError && <p role="alert">{fileError}</p>}
        </div>
        <label>Device Details <span aria-hidden="true">*</span>
          <input type="text" required placeholder="Your mobile company and model name" maxLength={120} value={report.device}
            onChange={(event) => update("device", event.target.value)} />
        </label>
        <label className="fk-report-device">
          <input type="checkbox" checked={report.includeDevice} onChange={(event) => update("includeDevice", event.target.checked)} />
          Include device details automatically
        </label>
        <div className="fk-report-actions">
          <Link to="/help-support">Cancel</Link>
          <button className="fk-feedback-send" type="submit">Continue</button>
        </div>
      </form>}
      <SupportConfirmation open={confirmation} title="Report sent"
        message={`Thanks for telling us. Our support team will look into it.${reference ? ` Your reference: ${reference}` : ""}`} onClose={reset} />
    </div>
  </main>;
}
