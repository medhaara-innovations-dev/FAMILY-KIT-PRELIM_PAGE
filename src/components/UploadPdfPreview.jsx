import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FileText, X } from "lucide-react";
import { damagedDocumentAlert, damagedDocumentMessage } from "./damagedDocumentMessage.mjs";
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

export default function UploadPdfPreview({ file }) {
  const [pdf, setPdf] = useState(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [fullOpen, setFullOpen] = useState(false);
  const full = useRef(null);
  useEffect(() => {
    let stopped = false;
    let task;
    setPdf(null);
    setError("");
    setPage(1);
    async function load() {
      const [pdfjs, worker, data] = await Promise.all([
        import("pdfjs-dist/legacy/build/pdf.mjs"),
        import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&url"),
        file.arrayBuffer(),
      ]);
      if (stopped) return;
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      task = pdfjs.getDocument({ data, isEvalSupported: false });
      const document = await task.promise;
      if (!stopped) setPdf(document);
    }
    load().catch((failure) => {
      if (stopped) return;
      if (failure.name === "PasswordException") {
        setError("This PDF is password-protected. Choose an unlocked copy to preview it.");
      } else if (failure.name === "InvalidPDFException") {
        setError(damagedDocumentAlert(file));
      } else {
        setError("Could not preview this PDF. Try again or choose another file.");
      }
    });
    return () => { stopped = true; task?.destroy().catch(() => {}); };
  }, [file]);
  const size = file.size >= 1024 ** 2
    ? `${(file.size / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`;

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
    </> : <p role={error ? "alert" : "status"}>{error || "Loading PDF preview…"}</p>}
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
