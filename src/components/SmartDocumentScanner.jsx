import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Camera, Check, ChevronLeft, ChevronRight, EllipsisVertical, FileStack, FileText, IdCard, Image, Maximize, Plus,
  ScanText, Settings, SlidersHorizontal, Trash2, X } from "lucide-react";
import { compressPhoto, IMAGE_UPLOAD_LIMIT, MAX_DOCUMENT_PAGES, PDF_UPLOAD_LIMIT, photosToPdf } from "./photoCompression.mjs";
import { baseLook, cameraPage, finishPage, photoPage, savedPage } from "./scannerPages.js";
import { addPages, movePage, readSettings, saveSettings } from "./scannerSettings.mjs";
import ScannerCamera from "./ScannerCamera.jsx";
import ScannerHeader from "./ScannerHeader.jsx";
import { AdjustSheet, CropScreen, ManagePages, PagePicture, SavedDocuments, ScannerSettings, Sheet } from "./ScannerPanels.jsx";
import "./SmartDocumentScanner.css";

const fullCrop = [0, 0, 1, 1];
const count = (number, word) => `${number} ${word}${number === 1 ? "" : "s"}`;

/* The crop frame of Upload Images (CapturePages.jsx). */
export function cropDocumentImage(flattened, trim) {
  const { zoom, x, y, bounds = fullCrop } = trim || { zoom: 1, x: 0, y: 0 };
  const [left, top, right, bottom] = bounds;
  const width = flattened.width * (right - left) / zoom;
  const height = flattened.height * (bottom - top) / zoom;
  const cropped = document.createElement("canvas");
  cropped.width = Math.max(1, Math.round(width));
  cropped.height = Math.max(1, Math.round(height));
  cropped.getContext("2d").drawImage(flattened, flattened.width * (0.5 + (left - 0.5 - x) / zoom),
    flattened.height * (0.5 + (top - 0.5 - y) / zoom), width, height, 0, 0, cropped.width, cropped.height);
  return cropped;
}

function Preview({ source, label }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext("2d").drawImage(source, 0, 0);
  }, [source]);
  return <canvas ref={ref} role="img" aria-label={label} />;
}

export function CropViewport({ source, crop, onChange }) {
  const pointers = useRef(new Map());
  const cornerDrag = useRef(null);
  const current = useRef(crop);
  current.current = crop;
  const limit = (crop.zoom - 1) / 2;
  const clamp = (value, max) => Math.max(-max, Math.min(max, value));
  function update(next) {
    current.current = next;
    onChange(next);
  }
  function pan(x, y) {
    update({ ...crop, x: clamp(x, limit), y: clamp(y, limit) });
  }
  function move(event) {
    const active = pointers.current;
    if (!active.has(event.pointerId)) return;
    const before = [...active.values()];
    active.set(event.pointerId, [event.clientX, event.clientY]);
    const after = [...active.values()];
    const frame = event.currentTarget.getBoundingClientRect();
    const midpoint = ([first, second = first], axis) => (first[axis] + second[axis]) / 2;
    const span = ([first, second]) => second ? Math.hypot(second[0] - first[0], second[1] - first[1]) : 1;
    const previous = current.current;
    const zoom = Math.max(1, Math.min(3, previous.zoom * span(after) / Math.max(1, span(before))));
    const ratio = zoom / previous.zoom;
    const max = (zoom - 1) / 2;
    function offset(axis, origin, size, prior) {
      const from = (midpoint(before, axis) - origin) / size - 0.5;
      const to = (midpoint(after, axis) - origin) / size - 0.5;
      return clamp(to - (from - prior) * ratio, max);
    }
    update({ ...previous, zoom, x: offset(0, frame.left, frame.width, previous.x),
      y: offset(1, frame.top, frame.height, previous.y) });
  }
  const [left, top, right, bottom] = crop.bounds || fullCrop;
  function resize(horizontal, vertical, x, y) {
    const bounds = [...(current.current.bounds || fullCrop)];
    if (horizontal !== null) bounds[horizontal] = horizontal === 0 ? Math.max(0, Math.min(bounds[2] - 0.1, x))
      : Math.min(1, Math.max(bounds[0] + 0.1, x));
    if (vertical !== null) bounds[vertical] = vertical === 1 ? Math.max(0, Math.min(bounds[3] - 0.1, y))
      : Math.min(1, Math.max(bounds[1] + 0.1, y));
    update({ ...current.current, bounds });
  }
  return <>
    <p>Drag the frame edges or corners to crop. Pinch to zoom.</p>
    <div className="fk-smart-crop-stage">
    <div className="fk-smart-crop-viewport" tabIndex={0}
      aria-label="Document crop preview. Use arrow keys to move the image."
      style={{ "--crop-x": `${crop.x * 100}%`, "--crop-y": `${crop.y * 100}%`, "--crop-zoom": crop.zoom }}
      onPointerDown={(event) => {
        if (event.button !== 0 || pointers.current.size >= 2) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
      }}
      onPointerUp={(event) => { pointers.current.delete(event.pointerId); }}
      onPointerCancel={(event) => { pointers.current.delete(event.pointerId); }}
      onLostPointerCapture={(event) => { pointers.current.delete(event.pointerId); }}
      onPointerMove={move}
      onKeyDown={(event) => {
        const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!direction) return;
        event.preventDefault();
        pan(crop.x + direction[0] * 0.02, crop.y + direction[1] * 0.02);
      }}>
      <Preview source={source} label="Document being cropped" />
      <div className="fk-smart-crop-outline" style={{ inset: `${top * 100}% ${(1 - right) * 100}% ${(1 - bottom) * 100}% ${left * 100}%` }}>
        {[
          [0, 1, left, top, "top left"], [null, 1, 0, top, "top"],
          [2, 1, right, top, "top right"], [2, null, right, 0, "right"],
          [2, 3, right, bottom, "bottom right"], [null, 3, 0, bottom, "bottom"],
          [0, 3, left, bottom, "bottom left"], [0, null, left, 0, "left"],
        ].map(([h, v, x, y, side]) =>
          <button key={side} type="button" className="fk-smart-crop-corner" aria-label={`Resize crop from ${side}`}
            data-x={h === null ? "center" : h === 0 ? "left" : "right"}
            data-y={v === null ? "center" : v === 1 ? "top" : "bottom"}
            onPointerDown={(event) => {
              event.stopPropagation();
              if (event.button !== 0 || cornerDrag.current) return;
              const frame = event.currentTarget.parentElement.parentElement.getBoundingClientRect();
              cornerDrag.current = { id: event.pointerId, width: frame.width, height: frame.height, x, y,
                startX: event.clientX, startY: event.clientY };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const drag = cornerDrag.current;
              if (drag?.id !== event.pointerId) return;
              resize(h, v, drag.x + (event.clientX - drag.startX) / drag.width, drag.y + (event.clientY - drag.startY) / drag.height);
            }}
            onLostPointerCapture={(event) => {
              if (cornerDrag.current?.id === event.pointerId) cornerDrag.current = null;
            }}
            onKeyDown={(event) => {
              const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
              if (!delta) return;
              event.preventDefault();
              event.stopPropagation();
              resize(h, v, x + delta[0] * 0.02, y + delta[1] * 0.02);
            }} />)}
      </div>
    </div>
    </div>
  </>;
}

/*
 * The scanner: camera, scanned pages and their editing. Pages live only in memory until Extract, when they become one
 * image or PDF and go to the document review (onExtract).
 */
export default function SmartDocumentScanner({ onBack, onExtract, busy, error, onClearError, profiles, scannerAvailable, backRef }) {
  const [settings, setSettings] = useState(readSettings);
  const [pages, setPages] = useState([]);
  const [selected, setSelected] = useState(0);
  const [view, setView] = useState("camera");
  const [origin, setOrigin] = useState("camera");
  const [sheet, setSheet] = useState("");
  const [retaking, setRetaking] = useState(false);
  const [kind, setKind] = useState(settings.documentType === "card" ? "card" : "document");
  const [findKind, setFindKind] = useState(settings.documentType === "auto");
  const [look, setLook] = useState({ ...baseLook, filter: settings.filter, enhance: settings.enhance });
  const [working, setWorking] = useState("");
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState(null);
  const [prepared, setPrepared] = useState(null);
  const gallery = useRef(null);
  const strip = useRef(null);
  const swipe = useRef(null);
  const index = Math.min(selected, Math.max(0, pages.length - 1));
  const page = pages[index];

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (view === "review") strip.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [view, index, pages.length]);

  function change(next, at = index) {
    setPrepared(null);
    setFailure("");
    onClearError();
    setNotice(null);
    setPages(next);
    setSelected(Math.max(0, Math.min(at, next.length - 1)));
  }

  function edit(patch) {
    change(pages.map((item, i) => i === index ? { ...item, ...patch } : item));
  }

  function remove(at) {
    const next = pages.filter((_, i) => i !== at);
    change(next, at < index ? index - 1 : index);
    setNotice({ text: `Page ${at + 1} deleted.`, undo: { pages, selected: index } });
    if (!next.length) { setSheet(""); setRetaking(false); setView("camera"); }
  }

  function undo() {
    const before = notice.undo;
    change(before.pages, before.selected);
    setSheet("");
    setView(before.pages.length ? "review" : "camera");
  }

  function addAll(incoming, problems = []) {
    const result = addPages(pages, incoming, MAX_DOCUMENT_PAGES);
    if (result.added) {
      change(result.pages, pages.length);
      setRetaking(false);
      setView("review");
    }
    const text = [
      result.added && `${count(result.added, "page")} added.`,
      result.repeated && `${count(result.repeated, "page")} already in this scan.`,
      result.over && `${count(result.over, "page")} left out: a scan can have up to ${MAX_DOCUMENT_PAGES} pages.`,
      ...problems,
    ].filter(Boolean).join(" ");
    if (text) setNotice({ text, undo: result.added ? { pages, selected: index } : null });
  }

  async function pickPhotos(event) {
    const files = Array.from(event.target.files);
    event.target.value = "";
    if (!files.length || working) return;
    setNotice(null);
    const ready = [], problems = [];
    try {
      // One photo at a time, so a phone never holds many full-size photos at once.
      for (const [position, file] of files.entries()) {
        setWorking(files.length > 1 ? `Adding photo ${position + 1} of ${files.length}…` : "Adding photo…");
        try { ready.push(await photoPage(file, settings)); } catch (cause) { problems.push(cause.message); }
      }
      addAll(ready, problems);
    } finally { setWorking(""); }
  }

  async function addSaved(items) {
    if (working) return;
    setWorking("Adding pages…");
    try {
      const ready = [];
      for (const { file, key } of items) ready.push(await savedPage(file, key, settings));
      addAll(ready);
    } catch {
      setNotice({ text: "These pages could not be added. Try again." });
    } finally { setWorking(""); }
  }

  function capture(frame, corners, scanned) {
    const next = cameraPage(frame, corners, scanned, look);
    if (retaking) change(pages.map((item, i) => i === index ? next : item));
    else change([...pages, next], pages.length);
    setRetaking(false);
    setView("review");
  }

  function openCamera(retake = false) {
    setSheet("");
    if (!retake && pages.length >= MAX_DOCUMENT_PAGES) {
      setNotice({ text: `A scan can have up to ${MAX_DOCUMENT_PAGES} pages.` });
      return;
    }
    setNotice(null);
    setRetaking(retake);
    setView("camera");
  }

  function addPage() {
    if (pages.length < MAX_DOCUMENT_PAGES) setSheet("add");
    else setNotice({ text: `A scan can have up to ${MAX_DOCUMENT_PAGES} pages.` });
  }

  function open(next) {
    if (next === "documents" && pages.length >= MAX_DOCUMENT_PAGES) {
      setSheet("");
      setNotice({ text: `A scan can have up to ${MAX_DOCUMENT_PAGES} pages.` });
      return;
    }
    setSheet("");
    setOrigin(view);
    setView(next);
  }

  function changeSettings(patch) {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveSettings(next);
    setPrepared(null);
    if (patch.documentType) {
      setFindKind(patch.documentType === "auto");
      if (patch.documentType !== "auto") setKind(patch.documentType);
    }
    if (patch.filter) setLook((current) => ({ ...current, filter: next.filter }));
    if ("enhance" in patch) setLook((current) => ({ ...current, enhance: next.enhance }));
  }

  const back = useCallback(() => {
    if (working || busy) return;
    if (sheet) setSheet("");
    else if (view === "crop" || view === "full") setView("review");
    else if (view === "settings" || view === "documents") setView(origin);
    else if (view === "camera" && pages.length) { setRetaking(false); setView("review"); }
    else if (view === "review") setSheet("discard");
    else onBack();
  }, [working, busy, sheet, view, origin, pages.length, onBack]);
  // The phone's Back button and Escape close one step at a time.
  useEffect(() => {
    backRef.current = back;
    return () => { backRef.current = null; };
  }, [back, backRef]);

  async function finish() {
    if (working || busy) return;
    setFailure("");
    onClearError();
    setNotice(null);
    try {
      let file = prepared;
      if (!file) {
        const finished = [];
        for (const [position, item] of pages.entries()) {
          setWorking(pages.length > 1 ? `Preparing page ${position + 1} of ${pages.length}…` : "Preparing page…");
          // Lets the message show before the page is drawn.
          await new Promise((resolve) => setTimeout(resolve, 20));
          finished.push(new File([await finishPage(item, settings.quality)], `Scanned page ${position + 1}.jpg`, { type: "image/jpeg" }));
        }
        if (pages.length === 1 && settings.format === "image") {
          file = new File(finished, "Scanned document.jpeg", { type: "image/jpeg" });
          const maximum = scannerAvailable ? IMAGE_UPLOAD_LIMIT : PDF_UPLOAD_LIMIT;
          // Too big for one image: made smaller on the device (photoCompression.mjs).
          if (file.size > maximum) file = await compressPhoto(file, maximum);
        } else file = await photosToPdf(finished);
        setPrepared(file);
      }
      setWorking("Uploading…");
      await onExtract(file);
    } catch (cause) { setFailure(cause.message || "Could not prepare this document."); }
    finally { setWorking(""); }
  }

  const step = (by) => setSelected(Math.max(0, Math.min(pages.length - 1, index + by)));
  const message = failure || error;
  return <section className="fk-scan" aria-label="Document scanner">
    {/* Opens the phone's photos. Chosen photos become pages of this scan. */}
    <input ref={gallery} hidden type="file" accept="image/*" multiple aria-label="Choose photos" onChange={pickPhotos} />
    {view === "camera" && <ScannerCamera settings={settings} onFlash={(flash) => changeSettings({ flash })}
      kind={kind} onKind={(next, chosen) => { setKind(next); if (chosen) setFindKind(false); }} findKind={findKind} look={look}
      paused={Boolean(sheet || working)} replacing={retaking} pageNumber={index + 1} pageCount={pages.length}
      onCapture={capture} onClose={back} onReview={() => { setRetaking(false); setView("review"); }}
      onGallery={() => gallery.current.click()} onDocuments={() => open("documents")} onAdjust={() => setSheet("adjust")} onSettings={() => open("settings")} />}

    {view === "review" && page && <div className="fk-scan-sheaf">
      <ScannerHeader label="Close scan" onBack={back}>
        <button type="button" className="fk-scan-icon" aria-label={`Delete page ${index + 1}`} onClick={() => remove(index)}><Trash2 size={22} aria-hidden="true" /></button>
        <button type="button" className="fk-scan-icon" aria-label="More options" onClick={() => setSheet("menu")}><EllipsisVertical size={22} aria-hidden="true" /></button>
      </ScannerHeader>
      <div className="fk-scan-page" onTouchStart={(event) => { swipe.current = event.touches.length === 1 ? [event.touches[0].clientX, event.touches[0].clientY] : null; }}
        onTouchEnd={(event) => {
          const start = swipe.current;
          swipe.current = null;
          if (!start || event.touches.length) return;
          const dx = event.changedTouches[0].clientX - start[0];
          if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(event.changedTouches[0].clientY - start[1])) step(dx < 0 ? 1 : -1);
        }}>
        <div className="fk-scan-chips">
          <span>{page.kind === "card" ? <IdCard size={17} aria-hidden="true" /> : <FileText size={17} aria-hidden="true" />}{page.kind === "card" ? "ID / Card Scan" : "Document Scan"}</span>
          {page.enhance && <span className="is-good">Auto Enhanced <Check size={15} aria-hidden="true" /></span>}
        </div>
        <div className={`fk-scan-page-picture${page.kind === "card" ? " is-card" : ""}`}><PagePicture page={page} label={`Page ${index + 1}`} /></div>
        {pages.length > 1 && <>
          <button type="button" className="fk-scan-step is-before" aria-label="Previous page" disabled={index === 0} onClick={() => step(-1)}><ChevronLeft size={20} aria-hidden="true" /></button>
          <button type="button" className="fk-scan-step is-after" aria-label="Next page" disabled={index === pages.length - 1} onClick={() => step(1)}><ChevronRight size={20} aria-hidden="true" /></button>
        </>}
        <p className="fk-scan-page-number" aria-live="polite">Page {index + 1} of {pages.length}</p>
        <button type="button" className="fk-scan-expand" aria-label="View full screen" onClick={() => setView("full")}><Maximize size={18} aria-hidden="true" /></button>
      </div>
      <div className="fk-scan-strip-head"><h3>Scanned Pages ({pages.length})</h3><button type="button" onClick={() => setSheet("manage")}>Manage Pages</button></div>
      <div ref={strip} className="fk-scan-strip" role="group" aria-label="Scanned pages">
        {pages.map((item, i) => <button key={item.id} type="button" aria-pressed={i === index} onClick={() => setSelected(i)}>
          <PagePicture page={item} edge={200} /><span>Page {i + 1}</span>{i === index && <i aria-hidden="true"><Check size={13} /></i>}
        </button>)}
        <button type="button" className="fk-scan-add" onClick={addPage}><Plus size={24} aria-hidden="true" />Add Page</button>
      </div>
      <div className="fk-scan-bar">
        <button type="button" onClick={() => setSheet("adjust")}><SlidersHorizontal size={20} aria-hidden="true" /><span>Adjustments</span></button>
        <button type="button" className="fk-scan-done" onClick={finish}><ScanText size={20} aria-hidden="true" />Extract</button>
      </div>
    </div>}

    {view === "full" && page && <div className="fk-scan-full">
      <ScannerHeader icon="close" label="Close full screen" title={`Page ${index + 1} of ${pages.length}`} onBack={back} />
      <div><PagePicture page={page} label={`Page ${index + 1}, full screen`} /></div>
    </div>}
    {view === "crop" && page && <CropScreen page={page} pageNumber={index + 1} onCancel={back}
      onApply={(corners) => { edit({ corners }); setView("review"); setSheet("adjust"); }} />}
    {view === "settings" && <ScannerSettings settings={settings} onChange={changeSettings} onBack={back} />}
    {view === "documents" && <SavedDocuments profiles={profiles} room={MAX_DOCUMENT_PAGES - pages.length} onAdd={addSaved} onBack={back} />}

    {sheet === "adjust" && (view === "review"
      ? <AdjustSheet look={page} pageNumber={index + 1} onChange={edit} onClose={() => setSheet("")}
        onCrop={() => { setSheet(""); setView("crop"); }} onRotate={() => edit({ rotation: (page.rotation + 90) % 360 })}
        onReset={() => edit({ ...page.startLook, rotation: 0, corners: page.autoCorners })} />
      : <AdjustSheet look={look} onChange={(patch) => setLook({ ...look, ...patch })} onClose={() => setSheet("")}
        onReset={() => setLook({ ...baseLook, filter: settings.filter, enhance: settings.enhance })} />)}
    {sheet === "manage" && <ManagePages pages={pages} selected={index} onClose={() => setSheet("")} onDelete={remove}
      onSelect={(at) => { setSelected(at); setSheet(""); }}
      onMove={(from, to) => change(movePage(pages, from, to), index === from ? to : index === to ? from : index)} />}
    {sheet === "add" && <Sheet title="Add Page" onClose={() => setSheet("")}>
      <div className="fk-scan-sources">
        <button type="button" onClick={() => openCamera()}><Camera size={24} aria-hidden="true" />Scan with Camera</button>
        <button type="button" onClick={() => { setSheet(""); gallery.current.click(); }}><Image size={24} aria-hidden="true" />Choose from Gallery</button>
      </div>
    </Sheet>}
    {sheet === "menu" && <Sheet title={`Page ${index + 1}`} onClose={() => setSheet("")}>
      <div className="fk-scan-menu">
        <button type="button" className="fk-scan-row" onClick={() => openCamera(true)}><Camera size={18} aria-hidden="true" /> Retake page</button>
        <button type="button" className="fk-scan-row" disabled={index === 0} onClick={() => { change(movePage(pages, index, index - 1), index - 1); setSheet(""); }}><ArrowUp size={18} aria-hidden="true" /> Move page earlier</button>
        <button type="button" className="fk-scan-row" disabled={index === pages.length - 1} onClick={() => { change(movePage(pages, index, index + 1), index + 1); setSheet(""); }}><ArrowDown size={18} aria-hidden="true" /> Move page later</button>
        <button type="button" className="fk-scan-row" onClick={() => open("documents")}><FileStack size={18} aria-hidden="true" /> Add from saved documents</button>
        <button type="button" className="fk-scan-row" onClick={() => open("settings")}><Settings size={18} aria-hidden="true" /> Scanner Settings</button>
        <button type="button" className="fk-scan-row is-danger" onClick={() => setSheet("discard")}><Trash2 size={18} aria-hidden="true" /> Discard scan</button>
      </div>
    </Sheet>}
    {sheet === "discard" && <Sheet title="Discard this scan?" onClose={() => setSheet("")}>
      <p>{count(pages.length, "scanned page")} will be removed. Your phone&rsquo;s photos and saved documents stay as they are.</p>
      <div className="fk-scan-tools">
        <button type="button" onClick={() => setSheet("")}>Keep scanning</button>
        <button type="button" className="is-danger" onClick={onBack}>Discard</button>
      </div>
    </Sheet>}

    {message && !working && <div className="fk-scan-notice is-error" role="alert"><span>{message}</span>
      <button type="button" aria-label="Dismiss" onClick={() => { setFailure(""); onClearError(); }}><X size={16} aria-hidden="true" /></button></div>}
    {notice && !message && !working && <div className="fk-scan-notice" role="status"><span>{notice.text}</span>{notice.undo && <button type="button" onClick={undo}>Undo</button>}</div>}
    {(working || busy) && <div className="fk-scan-working" role="status"><i aria-hidden="true" /><p>{working || "Uploading…"}</p></div>}
  </section>;
}
