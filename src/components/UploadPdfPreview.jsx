import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FileText, X } from "lucide-react";
import { damagedDocumentAlert, damagedDocumentMessage } from "./damagedDocumentMessage.mjs";
import { prepareUnlockedPdf, UnlockedPdfTooLarge } from "./prepareUnlockedPdf.mjs";
import { PDF_UPLOAD_LIMIT, sizeText } from "./photoCompression.mjs";
import "./UploadPdfPreview.css";

function PdfPage({ pdf, number, thumbnail = false, lazy = thumbnail }) {
  const canvas = useRef(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const element = canvas.current;
    let stopped = false;
    let render;
    setFailed(false);
    async function draw() {
      const page = await pdf.getPage(number);
      if (stopped) return;
      const original = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: (thumbnail ? 160 : 1400) / Math.max(original.width, original.height),
      });
      element.width = Math.ceil(viewport.width);
      element.height = Math.ceil(viewport.height);
      render = page.render({ canvas: element, viewport });
      await render.promise;
    }
    const start = () => draw().catch(() => { if (!stopped) setFailed(true); });
    const observer = lazy && typeof IntersectionObserver === "function"
      ? new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting) { observer.disconnect(); start(); }
      }) : null;
    if (observer) observer.observe(element);
    else start();
    return () => { stopped = true; observer?.disconnect(); render?.cancel(); };
  }, [pdf, number, thumbnail, lazy]);
  return <><canvas ref={canvas} hidden={failed} aria-hidden="true" />
    {failed && (thumbnail ? <FileText size={18} aria-hidden="true" /> : <p role="alert">{damagedDocumentMessage}</p>)}</>;
}

export default function UploadPdfPreview({ file, onUploadState }) {
  const [pdf, setPdf] = useState(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [fullOpen, setFullOpen] = useState(false);
  const [passwordState, setPasswordState] = useState("");
  // A PDF over the upload limit: "working" while a smaller copy is made, then the copy's size.
  const [smaller, setSmaller] = useState(null);
  const passwordInput = useRef(null);
  const submitPassword = useRef(null);
  const full = useRef(null);
  useEffect(() => {
    let stopped = false;
    let task;
    let protectedPdf = false;
    let opened = false;
    setPdf(null);
    setError("");
    setPage(1);
    setPasswordState("");
    setSmaller(null);
    const oversized = file.size > PDF_UPLOAD_LIMIT;
    async function load() {
      const [pdfjs, worker, data] = await Promise.all([
        import("pdfjs-dist/legacy/build/pdf.mjs"),
        import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&url"),
        file.arrayBuffer(),
      ]);
      if (stopped) return;
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      task = pdfjs.getDocument({ data, isEvalSupported: false });
      task.onPassword = (updatePassword, reason) => {
        if (stopped) return;
        protectedPdf = true;
        onUploadState({ source: file, status: "locked" });
        submitPassword.current = updatePassword;
        setPasswordState(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD ? "incorrect" : "required");
      };
      const document = await task.promise;
      if (stopped) return;
      opened = true;
      setPdf(document);
      submitPassword.current = null;
      if (protectedPdf) {
        setPasswordState("preparing");
        const unlocked = await prepareUnlockedPdf(document, file, () => stopped);
        if (stopped || !unlocked) return;
        onUploadState({ source: file, status: "ready", file: unlocked });
        setPasswordState("ready");
      } else if (oversized) {
        // Each page is redrawn as a picture, step by step smaller, until the copy fits (as for an unlocked copy).
        setSmaller("working");
        const copy = await prepareUnlockedPdf(document, file, () => stopped);
        if (stopped || !copy) return;
        onUploadState({ source: file, status: "ready", file: copy });
        setSmaller(copy.size);
      } else {
        onUploadState({ source: file, status: "ready", file });
      }
    }
    load().catch((failure) => {
      if (stopped) return;
      if (opened && oversized && !protectedPdf) {
        setSmaller(null);
        setError(failure instanceof UnlockedPdfTooLarge
          ? `This PDF is ${sizeText(file.size)}. Even a smaller copy is over the 10 MB upload limit. Upload it as two or more parts.`
          : "This PDF is over the 10 MB upload limit and FamilyKit couldn’t make a smaller copy. Upload a smaller PDF.");
      } else if (opened && protectedPdf) {
        setError(failure instanceof UnlockedPdfTooLarge
          ? "The password worked, but the unlocked copy is still over the 10 MiB upload limit. Upload a smaller unlocked copy."
          : "The password worked, but FamilyKit couldn’t prepare the pages for upload. Please upload an unlocked copy.");
      } else if (failure.name === "PasswordException" || protectedPdf) {
        setError("Could not unlock this PDF. Please upload an unlocked copy.");
      } else if (failure.name === "InvalidPDFException") {
        setError(damagedDocumentAlert(file));
      } else {
        setError("Could not preview this PDF. Try again or choose another file.");
      }
      submitPassword.current = null;
      setPasswordState("");
    });
    return () => { stopped = true; submitPassword.current = null; task?.destroy().catch(() => {}); };
  }, [file, onUploadState]);

  function unlock() {
    const input = passwordInput.current;
    if (!input?.value || !submitPassword.current) return;
    const password = input.value;
    input.value = "";
    setPasswordState("preparing");
    submitPassword.current(password);
  }
  const size = sizeText(file.size);

  return <section className="fk-document-preview--pdf fk-upload-pdf" aria-label="PDF preview">
    <div className="fk-upload-pdf-info">
      <span className="fk-document-tile-icon"><FileText size={20} aria-hidden="true" /></span>
      <div><strong>{file.name}</strong><small>{pdf && `${pdf.numPages} ${pdf.numPages === 1 ? "page" : "pages"} · `}{size}</small></div>
    </div>
    {pdf ? <>
      <div className="fk-upload-pdf-stage">
        <button type="button" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft size={18} /></button>
        <PdfPage key={page} pdf={pdf} number={page} />
        <button type="button" aria-label="Next page" disabled={page === pdf.numPages} onClick={() => setPage(page + 1)}><ChevronRight size={18} /></button>
        <small aria-live="polite">Page {page} of {pdf.numPages}</small>
      </div>
      <div className="fk-upload-pdf-thumbnails" role="group" aria-label="PDF pages">
        {Array.from({ length: pdf.numPages }, (_, index) => <button key={index} type="button"
          aria-label={`Show page ${index + 1}`} aria-pressed={page === index + 1} onClick={() => setPage(index + 1)}>
          <PdfPage pdf={pdf} number={index + 1} thumbnail />
        </button>)}
      </div>
    </> : passwordState === "required" || passwordState === "incorrect" ? <div className="fk-upload-pdf-password">
      <p role="status">This document is password-protected. Enter its password to extract the details, or upload an unlocked copy.</p>
      {passwordState === "incorrect" && <p role="alert">That password didn’t work. Please try again.</p>}
      <label>Document password<input ref={passwordInput} type="password" autoComplete="off" onKeyDown={(event) => {
        if (event.key === "Enter") { event.preventDefault(); unlock(); }
      }} /></label>
      <button type="button" className="fk-document-primary" onClick={unlock}>Unlock and continue</button>
      <small>The password stays in this browser. Extracting uploads an unlocked copy of the pages.</small>
    </div> : <p role={error ? "alert" : "status"}>{error || (passwordState === "preparing" ? "Preparing unlocked pages…" : "Loading PDF preview…")}</p>}
    {pdf && error && <p role="alert">{error}</p>}
    {pdf && passwordState === "preparing" && <p role="status">Password accepted. Preparing an unlocked copy for upload…</p>}
    {passwordState === "ready" && <p role="status">Unlocked. Extracting will upload an unlocked copy of the pages.</p>}
    {pdf && smaller === "working" && <p role="status">This PDF is {size}, over the 10 MB upload limit. Making a smaller copy for upload…</p>}
    {typeof smaller === "number" && <p role="status">This PDF was {size}, so FamilyKit made a smaller copy ({sizeText(smaller)}) for upload.</p>}
    <button className="fk-document-file fk-pdf-preview-action" type="button" disabled={!pdf}
      onClick={() => { full.current.showModal(); setFullOpen(true); }}><FileText size={18} aria-hidden="true" /> Open PDF preview</button>
    <dialog className="fk-document-dialog fk-upload-pdf-full" ref={full} aria-label="Full PDF preview"
      onClose={() => setFullOpen(false)}
      onCancel={(event) => { event.stopPropagation(); }}>
      <button type="button" className="fk-document-close" aria-label="Close PDF preview"
        onClick={() => full.current.close()}><X size={18} aria-hidden="true" /></button>
      <h2>PDF preview</h2>
      {fullOpen && pdf && Array.from({ length: pdf.numPages }, (_, index) => <div key={index} className="fk-upload-pdf-full-page">
        <small>Page {index + 1} of {pdf.numPages}</small>
        <PdfPage pdf={pdf} number={index + 1} lazy />
      </div>)}
    </dialog>
  </section>;
}
