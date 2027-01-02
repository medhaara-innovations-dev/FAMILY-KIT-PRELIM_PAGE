import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronRight, Crop, FileText, Info, RotateCcw, RotateCw, ScanLine, Search, Trash2, X } from "lucide-react";
import { validCorners, fullFrame } from "./smartScanImage.js";
import { readSavedPages, renderPage, stillCorners, straighten, within } from "./scannerPages.js";
import { defaultSettings, filterNames } from "./scannerSettings.mjs";
import ScannerHeader from "./ScannerHeader.jsx";
import useDocuments from "./useDocuments.js";
import { downloadDocument } from "../api/documentsApi.js";
import { downloadScan } from "../api/documentScannerApi.js";
import { formatEventDate } from "../eventDates.js";

// A page as it will be saved, drawn no larger than edge px.
export function PagePicture({ page, edge = 1200, label }) {
  const ref = useRef(null);
  const { preview, corners, enhance, kind, brightness, contrast, filter, rotation } = page;
  const flat = useMemo(() => straighten(within(preview, preview.width, preview.height, edge), { corners, enhance, kind }), [preview, corners, enhance, kind, edge]);
  useEffect(() => {
    const picture = renderPage({ brightness, contrast, filter, rotation }, flat);
    const canvas = ref.current;
    canvas.width = picture.width;
    canvas.height = picture.height;
    canvas.getContext("2d").drawImage(picture, 0, 0);
  }, [flat, brightness, contrast, filter, rotation]);
  return <canvas ref={ref} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

export function Sheet({ title, onClose, clear = false, children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.focus({ preventScroll: true }); }, []);
  return <>
    <button type="button" className={`fk-scan-scrim${clear ? " is-clear" : ""}`} aria-label={`Close ${title}`} tabIndex={-1} onClick={onClose} />
    <section ref={ref} className="fk-scan-sheet" role="dialog" aria-label={title} tabIndex={-1}>
      <header><h3>{title}</h3><button type="button" className="fk-scan-icon" aria-label={`Close ${title}`} onClick={onClose}><X size={20} aria-hidden="true" /></button></header>
      {children}
    </section>
  </>;
}

function Choices({ label, value, options, onChange }) {
  return <div className="fk-scan-choices" role="radiogroup" aria-label={label}>
    {options.map(([key, name]) => <button key={key} type="button" role="radio" aria-checked={value === key} onClick={() => onChange(key)}>{name}</button>)}
  </div>;
}

// look: the page being edited, or the camera's adjustments for the next pages.
export function AdjustSheet({ look, pageNumber, onChange, onCrop, onRotate, onReset, onClose }) {
  return <Sheet title={pageNumber ? `Adjust page ${pageNumber}` : "Camera adjustments"} onClose={onClose} clear>
    {pageNumber && <div className="fk-scan-tools">
      <button type="button" onClick={onCrop}><Crop size={18} aria-hidden="true" /> Crop</button>
      <button type="button" onClick={onRotate}><RotateCw size={18} aria-hidden="true" /> Rotate</button>
    </div>}
    <Switch label="Auto Enhance" hint="Removes shadows and makes the writing clear." checked={look.enhance} onChange={(enhance) => onChange({ enhance })} />
    <div className="fk-scan-sliders">
      <label>Brightness<input type="range" min="-60" max="60" value={look.brightness} onChange={(event) => onChange({ brightness: Number(event.target.value) })} /></label>
      <label>Contrast<input type="range" min="-40" max="60" value={look.contrast} onChange={(event) => onChange({ contrast: Number(event.target.value) })} /></label>
    </div>
    <Choices label="Filter" value={look.filter} options={Object.entries(filterNames)} onChange={(filter) => onChange({ filter })} />
    <div className="fk-scan-sheet-end">
      <small>{pageNumber ? "Changes apply to this page only." : "Used for the next pages you capture. Crop and rotate after capturing."}</small>
      <button type="button" onClick={onReset}><RotateCcw size={15} aria-hidden="true" /> Reset</button>
    </div>
  </Sheet>;
}

export function ManagePages({ pages, selected, onSelect, onMove, onDelete, onClose }) {
  return <Sheet title="Manage Pages" onClose={onClose}>
    <ol className="fk-scan-manage">
      {pages.map((page, index) => <li key={page.id} aria-current={index === selected || undefined}>
        <button type="button" className="fk-scan-manage-page" onClick={() => onSelect(index)}>
          <PagePicture page={page} edge={160} /> Page {index + 1}
        </button>
        <button type="button" className="fk-scan-icon" aria-label={`Move page ${index + 1} earlier`} disabled={index === 0} onClick={() => onMove(index, index - 1)}><ArrowUp size={18} aria-hidden="true" /></button>
        <button type="button" className="fk-scan-icon" aria-label={`Move page ${index + 1} later`} disabled={index === pages.length - 1} onClick={() => onMove(index, index + 1)}><ArrowDown size={18} aria-hidden="true" /></button>
        <button type="button" className="fk-scan-icon" aria-label={`Delete page ${index + 1}`} onClick={() => onDelete(index)}><Trash2 size={18} aria-hidden="true" /></button>
      </li>)}
    </ol>
  </Sheet>;
}

const cornerNames = ["top left", "top right", "bottom right", "bottom left"];

export function CropScreen({ page, pageNumber, onApply, onCancel }) {
  const canvas = useRef(null);
  const drag = useRef(null);
  const [corners, setCorners] = useState(page.corners);
  const [note, setNote] = useState("Drag the corners to the edges of the document.");
  useEffect(() => {
    const { preview } = page;
    canvas.current.width = preview.width;
    canvas.current.height = preview.height;
    canvas.current.getContext("2d").drawImage(preview, 0, 0);
  }, [page]);
  function place(index, x, y) {
    const next = corners.map((point, i) => i === index ? [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))] : point);
    // Corners that cross over cannot make a page.
    if (validCorners(next)) setCorners(next);
  }
  function find() {
    const still = stillCorners(page.preview, page.kind);
    if (still.found) setCorners(still.corners);
    setNote(still.found ? "Edges found. Drag a corner to correct it." : "No clear edges found. Drag the corners yourself.");
  }
  return <div className="fk-scan-crop">
    <ScannerHeader label="Cancel crop" title={`Crop page ${pageNumber}`} onBack={onCancel} />
    <div className="fk-scan-crop-stage">
      <div className="fk-scan-crop-picture">
        <canvas ref={canvas} role="img" aria-label="Original page" />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="fk-scan-crop-outside" fillRule="evenodd" d={`M0 0H100V100H0ZM${corners.map(([x, y]) => `${x * 100} ${y * 100}`).join("L")}Z`} />
          <polygon points={corners.map(([x, y]) => `${x * 100},${y * 100}`).join(" ")} />
        </svg>
        {corners.map(([x, y], index) => <button key={index} type="button" className="fk-scan-crop-corner" style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
          aria-label={`Move ${cornerNames[index]} corner. Use the arrow keys.`}
          onPointerDown={(event) => {
            if (event.button !== 0 || drag.current) return;
            const frame = canvas.current.getBoundingClientRect();
            drag.current = { id: event.pointerId, frame, x: x - event.clientX / frame.width, y: y - event.clientY / frame.height };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const from = drag.current;
            if (from?.id === event.pointerId) place(index, from.x + event.clientX / from.frame.width, from.y + event.clientY / from.frame.height);
          }}
          onLostPointerCapture={() => { drag.current = null; }}
          onKeyDown={(event) => {
            const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
            if (!step) return;
            event.preventDefault();
            place(index, x + step[0] * 0.01, y + step[1] * 0.01);
          }} />)}
      </div>
    </div>
    <p role="status">{note}</p>
    <div className="fk-scan-bar">
      <button type="button" onClick={find}><ScanLine size={18} aria-hidden="true" /> Find edges</button>
      <button type="button" onClick={() => setCorners(fullFrame)}>Whole photo</button>
      <button type="button" className="fk-scan-done" onClick={() => onApply(corners)}><Check size={20} aria-hidden="true" /> Apply</button>
    </div>
  </div>;
}

function Switch({ label, hint, checked, disabled, onChange }) {
  return <button type="button" className="fk-scan-switch" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}>
    <span><strong>{label}</strong><small>{hint}</small></span><i aria-hidden="true" />
  </button>;
}

export function ScannerSettings({ settings, onChange, onBack }) {
  const [about, setAbout] = useState(false);
  const choose = (label, key, options, hint) => <div className="fk-scan-setting">
    <strong>{label}</strong>
    <Choices label={label} value={settings[key]} options={options} onChange={(value) => onChange({ [key]: value })} />
    {hint && <small>{hint}</small>}
  </div>;
  return <div className="fk-scan-settings">
    <ScannerHeader title="Scanner Settings" onBack={onBack} />
    <div className="fk-scan-settings-body">
      <section><h3>Capture Preferences</h3>
        <Switch label="Auto Capture" hint={settings.edges ? "Takes the picture by itself when the document is clear and steady." : "Needs Auto Edge Detection."}
          checked={settings.autoCapture && settings.edges} disabled={!settings.edges} onChange={(autoCapture) => onChange({ autoCapture })} />
        <Switch label="Auto Edge Detection" hint="Finds the document and crops to its edges." checked={settings.edges} onChange={(edges) => onChange({ edges })} />
      </section>
      <section><h3>Image Preferences</h3>
        <Switch label="Auto Enhance" hint="Removes shadows, whitens paper and sharpens writing. Stamps, signatures and photos keep their colours."
          checked={settings.enhance} onChange={(enhance) => onChange({ enhance })} />
        {choose("Default Filter", "filter", Object.entries(filterNames))}
        {choose("Scan Quality", "quality", [["standard", "Standard"], ["high", "High Quality"]], "High Quality keeps small print sharper and makes larger files.")}
      </section>
      <section><h3>Document Preferences</h3>
        {choose("Default Document Type", "documentType", [["auto", "Auto Detect"], ["document", "Document"], ["card", "ID Card"]])}
      </section>
      <section><h3>Save Preferences</h3>
        {choose("Default File Format", "format", [["pdf", "PDF"], ["image", "Image"]], "Scans with more than one page are always saved as one PDF.")}
      </section>
      <section><h3>Other</h3>
        <button type="button" className="fk-scan-row" onClick={() => onChange(defaultSettings)}><RotateCcw size={18} aria-hidden="true" /> Reset Scanner Settings</button>
        <button type="button" className="fk-scan-row" aria-expanded={about} onClick={() => setAbout(!about)}><Info size={18} aria-hidden="true" /> About Scanner</button>
        {about && <p>FamilyKit Scanner finds, crops and cleans up pages on this phone. A scan can have up to 20 pages. Nothing is uploaded until you tap Extract, and you check the details before they are saved.</p>}
      </section>
      <small>These settings are saved on this phone.</small>
    </div>
  </div>;
}

const nameOf = (item) => item.title || item.subcategory || item.fileName || "Document";

export function SavedDocuments({ profiles, room, onAdd, onBack }) {
  const { documents, error } = useDocuments(true, true);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(null);
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  const people = useMemo(() => new Map(profiles.map(({ memberId, name }) => [memberId, name])), [profiles]);
  const shown = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (documents || []).filter((item) => !item.reviewPending && (!item.scanStatus || item.scanStatus === "READY"))
      .map((item) => ({ item, name: nameOf(item), person: people.get(item.memberId) || "", date: String(item.createdAt || "") }))
      .filter(({ item, name, person }) => {
        const text = `${name} ${person} ${item.category || ""} ${item.subcategory || ""} ${item.fileName || ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [documents, people, search]);

  async function choose(entry) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setOpen({ ...entry, loading: true });
    try {
      const { item } = entry;
      const url = await (item.scanStatus ? downloadScan : downloadDocument)(item.documentId);
      const { files, total } = await readSavedPages(url, { signal: controller.signal, limit: room });
      if (controller.signal.aborted) return;
      setOpen({ ...entry, total, pages: files.map((file, index) => ({ file, key: `${item.documentId}:${index + 1}`, url: URL.createObjectURL(file), use: true })) });
    } catch (failure) {
      if (!controller.signal.aborted) setOpen({ ...entry, error: failure.message || "The document could not be opened." });
    }
  }
  const pages = open?.pages;
  useEffect(() => () => pages?.forEach(({ url }) => URL.revokeObjectURL(url)), [pages?.[0]?.url]);
  function close() {
    request.current?.abort();
    setOpen(null);
  }
  const using = pages?.filter(({ use }) => use) || [];

  if (open) return <div className="fk-scan-settings">
    <ScannerHeader title="Saved document" label="Back to saved documents" onBack={close} />
    <div className="fk-scan-settings-body">
      <section className="fk-scan-saved-head"><h3>{open.name}</h3>{open.person && <p>{open.person}</p>}</section>
      {open.loading && <p role="status">Opening document…</p>}
      {open.error && <p role="alert">{open.error}</p>}
      {pages && <>
        <p>Choose the pages to add to this scan. Your saved document will not change.</p>
        <div className="fk-scan-saved-pages">
          {pages.map((page, index) => <button key={page.key} type="button" role="checkbox" aria-checked={page.use} aria-label={`Page ${index + 1}`}
            onClick={() => setOpen({ ...open, pages: pages.map((item, i) => i === index ? { ...item, use: !item.use } : item) })}>
            <img src={page.url} alt="" /><span>Page {index + 1}</span>{page.use && <i><Check size={14} aria-hidden="true" /></i>}
          </button>)}
        </div>
        {open.total > pages.length && <small>Only {pages.length} of {open.total} pages fit. A scan can have up to 20 pages.</small>}
      </>}
    </div>
    {pages && <div className="fk-scan-bar"><button type="button" className="fk-scan-done" disabled={!using.length} onClick={() => onAdd(using)}>
      Add {using.length} {using.length === 1 ? "page" : "pages"} to this scan</button></div>}
  </div>;
  return <div className="fk-scan-settings">
    <ScannerHeader title="Saved Documents" onBack={onBack} />
    <div className="fk-scan-settings-body">
      <label className="fk-scan-search"><Search size={18} aria-hidden="true" />
        <input type="search" aria-label="Search saved documents" placeholder="Search by name or person" value={search}
          onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} /></label>
      {error && !documents && <p role="alert">{error}</p>}
      {!documents && !error && <p role="status">Loading your documents…</p>}
      {documents && !shown.length && <p>{search.trim() ? "No documents match your search." : "You have no saved documents yet."}</p>}
      <ul className="fk-scan-library">
        {shown.map((entry) => <li key={entry.item.documentId}><button type="button" className="fk-scan-row" onClick={() => choose(entry)}>
          <span className="fk-scan-saved-icon"><FileText size={18} aria-hidden="true" /></span>
          <span><strong>{entry.name}</strong><small>{[entry.person, entry.date && formatEventDate(entry.date.slice(0, 10))].filter(Boolean).join(" · ")}</small></span>
          <ChevronRight size={18} aria-hidden="true" />
        </button></li>)}
      </ul>
    </div>
  </div>;
}
