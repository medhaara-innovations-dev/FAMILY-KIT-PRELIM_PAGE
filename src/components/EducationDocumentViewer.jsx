import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Download, EllipsisVertical, FileText, MousePointerClick, MoveHorizontal,
  RefreshCw, Share2, Trash2, UserRound, Users, X, ZoomIn } from "lucide-react";
import SavedDocumentPreview from "./SavedDocumentPreview.jsx";
import useDocumentThumbnail from "./useDocumentThumbnail.js";
import { bundleContents } from "./medicalRecords.mjs";
import { canUseDocumentAction, sharedDocumentActionUrl } from "../api/familyConnectionsApi.js";
import { canReplace, keyOf, openReplacement, shortName } from "./educationItems.mjs";
import { downloadOriginals, originalEntry } from "./downloadOriginals.mjs";

const MAX_ZOOM = 4;
const HINTS_KEY = "fk-education-viewer-hints"; // device preference only: whether the gesture hints were dismissed
const hintsSeen = () => { try { return localStorage.getItem(HINTS_KEY) === "seen"; } catch { return false; } };

/**
 * Education & Work — full-screen certificate viewer (screen 2 of the redesign).
 * Pinch or double-tap to zoom, drag to pan or scroll pages, swipe left/right for the next certificate.
 */
// Jump-to-section labels for a medical bundle (one patient's hospital papers in one file), by printed page kind.
const SECTION_LABELS = { "Discharge Summary": "Discharge", "Lab Report": "Lab Reports", Prescription: "Prescription", "Scan Report": "Scans",
  "Medical Report": "Report", "Hospital Bill": "Bill" };
const rangeText = (ranges) => ranges.map(([from, to]) => from === to ? `${from}` : `${from}–${to}`).join(", ");

// Strip thumbnail for viewers opened without previews from a list (Insurance): render the first page itself, or the
// page the document opens at.
function StripThumb({ record, originalUrl, page = null }) {
  const box = useRef(null);
  const preview = useDocumentThumbnail(record, originalUrl, box, true, page);
  return <span ref={box} className="fk-edu-viewer2-thumb">
    {preview?.urls?.[0] ? <img src={preview.urls[0]} alt="" /> : <FileText size={20} aria-hidden="true" />}</span>;
}

/**
 * Also used by Insurance: titleOf / labelOf / subtitle replace the Education naming when given.
 */
export default function EducationDocumentViewer({ records, startId, previews, memberName, originalUrl, onClose,
  onProfile, onDelete, onManage, onManageRecords, canManage, titleOf = shortName, labelOf = shortName, subtitle,
  extraAction, replaceNameOf, startPageOf }) { // startPageOf(item): the page a document opens at, e.g. a medical bundle's part // replaceNameOf: the "Replacing …" name; defaults to the viewer title // extraAction: optional first ⋮ item { label, icon, onSelect(item) }, e.g. Bank Accounts' Account Details
  const dialog = useRef(null);
  const stage = useRef(null);
  const inner = useRef(null);
  const strip = useRef(null);
  const menu = useRef(null);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const lastTap = useRef(null);
  const prepared = useRef(null);
  const [currentId, setCurrentId] = useState(startId);
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const [pages, setPages] = useState({ current: 1, total: 0 });
  const [hints, setHints] = useState(() => !hintsSeen());
  const [scrolled, setScrolled] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const viewRef = useRef(view);
  viewRef.current = view;
  // The page the open document should scroll to once its earlier pages have loaded.
  const jumpTo = useRef(null);

  const index = Math.max(0, records.findIndex((item) => keyOf(item) === currentId));
  const item = records[index];
  // A bundle with two or more parts gets a label per part; the part on screen is marked, and a tap scrolls to it.
  const sections = bundleContents(item);
  const showSections = sections.length > 1;
  const onSection = (ranges) => ranges.some(([from, to]) => pages.current >= from && pages.current <= to);
  const sectionBar = useRef(null);
  const currentSection = showSections ? sections.findIndex(({ ranges }) => onSection(ranges)) : -1;
  // Keep the marked label in sight when the row is wider than the screen.
  useEffect(() => {
    if (currentSection >= 0) sectionBar.current?.children[currentSection]?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [currentSection, currentId]);
  function jumpToPage(page) {
    jumpTo.current = page;
    setScrolled(true);
    setView((current) => ({ ...current }));
  }

  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);
  useEffect(() => { if (!records.length) dialog.current?.close(); }, [records.length]);
  useEffect(() => {
    setView({ s: 1, x: 0, y: 0 });
    const page = startPageOf?.(records.find((record) => keyOf(record) === currentId));
    jumpTo.current = page > 1 ? page : null;
    setScrolled(false);
    setError("");
    strip.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [currentId]); // eslint-disable-line react-hooks/exhaustive-deps

  function dismissHints() {
    if (!hints) return;
    setHints(false);
    try { localStorage.setItem(HINTS_KEY, "seen"); } catch { /* private mode: hints simply show again next time */ }
  }

  // Keep the document inside the stage: centred when smaller, edges never pulled past the frame when larger.
  function clamp({ s, x, y }) {
    const box = stage.current, content = inner.current;
    if (!box || !content) return { s, x, y };
    const W = box.clientWidth, H = box.clientHeight;
    const w = content.offsetWidth * s, h = content.offsetHeight * s;
    return {
      s,
      x: w <= W ? (W - w) / 2 : Math.min(0, Math.max(W - w, x)),
      y: h <= H ? Math.max(0, (H - h) / 2) : Math.min(0, Math.max(H - h, y)),
    };
  }
  const apply = (next) => setView(clamp(next));

  function zoomAt(scale, px, py) {
    const { s, x, y } = viewRef.current;
    const ns = Math.max(1, Math.min(MAX_ZOOM, scale));
    apply({ s: ns, x: px - (px - x) * ns / s, y: py - (py - y) * ns / s });
  }

  // Page counter and re-centring when pages finish loading or the screen resizes.
  useLayoutEffect(() => {
    const content = inner.current, box = stage.current;
    if (!content || !box) return;
    const images = [...content.querySelectorAll("img")];
    const target = jumpTo.current;
    if (target && images.length >= target && images.slice(0, target).every((image) => image.complete && image.naturalHeight)) {
      jumpTo.current = null;
      setScrolled(true);
      apply({ s: 1, x: 0, y: -images[target - 1].offsetTop });
      return;
    }
    const middle = (box.clientHeight / 2 - view.y) / view.s;
    const current = Math.max(1, images.filter((image) => image.offsetTop <= middle).length);
    setPages((before) => before.current === current && before.total === images.length ? before : { current, total: images.length });
  });
  useEffect(() => {
    const content = inner.current;
    if (!content || typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(() => setView((current) => clamp(current)));
    observer.observe(content);
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, [currentId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Wheel: scroll pages; Ctrl/pinch-trackpad zooms. Needs a non-passive listener to stop the browser zooming the page.
  useEffect(() => {
    const box = stage.current;
    if (!box) return undefined;
    function wheel(event) {
      event.preventDefault();
      const rect = box.getBoundingClientRect();
      const { s, x, y } = viewRef.current;
      if (event.ctrlKey) zoomAt(s * Math.exp(-event.deltaY / 200), event.clientX - rect.left, event.clientY - rect.top);
      else { apply({ s, x: x - event.deltaX, y: y - event.deltaY }); setScrolled(true); }
    }
    box.addEventListener("wheel", wheel, { passive: false });
    return () => box.removeEventListener("wheel", wheel);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function go(step) {
    const next = records[index + step];
    if (next) { setConfirming(false); setCurrentId(keyOf(next)); }
  }

  function local(event) {
    const rect = stage.current.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  function down(event) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, local(event));
    const points = [...pointers.current.values()];
    const { s, x, y } = viewRef.current;
    if (points.length === 2) {
      const [[ax, ay], [bx, by]] = points;
      gesture.current = { kind: "pinch", dist: Math.hypot(bx - ax, by - ay) || 1, mid: [(ax + bx) / 2, (ay + by) / 2], s, x, y };
    } else if (points.length === 1) {
      gesture.current = { kind: "pan", start: points[0], s, x, y, at: performance.now(), moved: 0 };
    }
  }

  function move(event) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, local(event));
    const g = gesture.current;
    if (!g) return;
    const points = [...pointers.current.values()];
    if (g.kind === "pinch" && points.length >= 2) {
      const [[ax, ay], [bx, by]] = points;
      const ns = Math.max(1, Math.min(MAX_ZOOM, g.s * Math.hypot(bx - ax, by - ay) / g.dist));
      const mid = [(ax + bx) / 2, (ay + by) / 2];
      const cx = (g.mid[0] - g.x) / g.s, cy = (g.mid[1] - g.y) / g.s;
      apply({ s: ns, x: mid[0] - cx * ns, y: mid[1] - cy * ns });
      if (ns > 1.05) dismissHints();
    } else if (g.kind === "pan" && points.length === 1) {
      const [px, py] = points[0];
      const dx = px - g.start[0], dy = py - g.start[1];
      g.moved = Math.max(g.moved, Math.hypot(dx, dy));
      if (g.s > 1) apply({ s: g.s, x: g.x + dx, y: g.y + dy });
      else if (Math.abs(dy) > Math.abs(dx)) { apply({ s: 1, x: g.x, y: g.y + dy }); if (Math.abs(dy) > 12) setScrolled(true); }
    }
  }

  function up(event) {
    if (!pointers.current.has(event.pointerId)) return;
    const end = local(event);
    pointers.current.delete(event.pointerId);
    const g = gesture.current;
    const remaining = [...pointers.current.values()];
    if (remaining.length === 1) {
      const { s, x, y } = viewRef.current;
      gesture.current = { kind: "pan", start: remaining[0], s, x, y, at: performance.now(), moved: 99 };
      return;
    }
    gesture.current = null;
    if (!g || g.kind !== "pan" || event.type === "pointercancel") return;
    const dx = end[0] - g.start[0], dy = end[1] - g.start[1];
    if (g.s === 1 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      dismissHints();
      go(dx < 0 ? 1 : -1);
      return;
    }
    if (g.moved < 10 && performance.now() - g.at < 300) {
      const tap = lastTap.current;
      const now = performance.now();
      if (tap && now - tap.at < 320 && Math.hypot(end[0] - tap.x, end[1] - tap.y) < 32) {
        lastTap.current = null;
        if (viewRef.current.s > 1) apply({ s: 1, x: 0, y: viewRef.current.y / viewRef.current.s });
        else { zoomAt(2.5, end[0], end[1]); dismissHints(); }
      } else lastTap.current = { at: now, x: end[0], y: end[1] };
    }
  }

  function keydown(event) {
    if (event.target.closest("input, textarea, select")) return;
    if (event.key === "ArrowRight") go(1);
    if (event.key === "ArrowLeft") go(-1);
    const box = stage.current;
    if (!box) return;
    if (event.key === "+" || event.key === "=") zoomAt(viewRef.current.s * 1.5, box.clientWidth / 2, box.clientHeight / 2);
    if (event.key === "-") zoomAt(viewRef.current.s / 1.5, box.clientWidth / 2, box.clientHeight / 2);
  }

  async function run(task) {
    setBusy(true);
    setError("");
    try { await task(); } catch (cause) {
      if (cause.name === "NotAllowedError") setError("The file is ready. Tap Share again.");
      else if (cause.name !== "AbortError") setError(cause.message || "Something went wrong. Try again.");
    } finally { setBusy(false); }
  }

  const share = () => run(async () => {
    if (prepared.current?.id !== keyOf(item) || prepared.current.expires <= Date.now()) {
      const url = item.sharedSource ? await sharedDocumentActionUrl(item.sharedSource, "share") : await originalUrl(item);
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not prepare the document.");
      const blob = await response.blob();
      prepared.current = { id: keyOf(item), file: new File([blob], item.fileName, { type: item.mime || blob.type }), expires: Date.now() + 60_000 };
    }
    const files = [prepared.current.file];
    if (!navigator.canShare?.({ files })) throw new Error("This device cannot share the file. You can download it instead.");
    await navigator.share({ files });
  });

  const download = () => run(() => downloadOriginals([originalEntry(item, replaceNameOf ? replaceNameOf(item) : titleOf(item), originalUrl)]));

  function fromMenu(task) {
    menu.current?.close();
    task();
  }

  const remove = () => run(async () => {
    const next = records[index + 1] || records[index - 1];
    await onDelete(item);
    setConfirming(false);
    if (next) setCurrentId(keyOf(next));
    else dialog.current?.close();
  });

  if (!item) return null;
  const title = titleOf(item);
  const own = !item.sharedSource;
  const multiPage = pages.total > 1;

  return <dialog ref={dialog} className="fk-edu-viewer2" aria-label={`${title} — certificate viewer`}
    // React passes a nested dialog's close (the ⋮ menu) up to this one; only close for our own.
    onClose={(event) => { if (event.target === dialog.current) onClose(); }} onKeyDown={keydown}>
    <header className="fk-edu-viewer2-header">
      <button type="button" aria-label="Back to documents" onClick={() => dialog.current?.close()}><ArrowLeft size={22} /></button>
      <div className="fk-edu-viewer2-title">
        <h2>{title}</h2>
        <p>{typeof subtitle === "function" ? subtitle(item) : subtitle ?? `${memberName} • Education & Work`}</p>
      </div>
      <button type="button" aria-label="Download" disabled={busy || !canUseDocumentAction(item, "download")} onClick={download}><Download size={21} /></button>
      <button type="button" aria-label="Share" disabled={busy || !canUseDocumentAction(item, "share")} onClick={share}><Share2 size={21} /></button>
      <button type="button" aria-label="Document actions" aria-haspopup="dialog" onClick={() => menu.current?.showModal()}><EllipsisVertical size={21} /></button>
    </header>

    {showSections && <nav ref={sectionBar} className="fk-edu-viewer2-sections" aria-label="Sections of this document">
      {sections.map(({ name, ranges }) => <button key={name} type="button" aria-current={onSection(ranges) ? "true" : undefined}
        aria-label={`${SECTION_LABELS[name] || name}, ${ranges.length === 1 && ranges[0][0] === ranges[0][1] ? "page" : "pages"} ${rangeText(ranges)}`}
        onClick={() => jumpToPage(ranges[0][0])}>{SECTION_LABELS[name] || name} {rangeText(ranges)}</button>)}
    </nav>}

    <div className="fk-edu-viewer2-body">
      <div ref={stage} className="fk-edu-viewer2-stage" data-zoomed={view.s > 1}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div ref={inner} className="fk-edu-viewer2-pages" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}>
          <SavedDocumentPreview key={keyOf(item)} item={item} title={title} originalUrl={originalUrl} documentOnly />
        </div>
      </div>
      {index > 0 && <button type="button" className="fk-edu-viewer2-nav is-prev" aria-label="Previous certificate" onClick={() => go(-1)}><ChevronLeft size={24} /></button>}
      {index < records.length - 1 && <button type="button" className="fk-edu-viewer2-nav is-next" aria-label="Next certificate" onClick={() => go(1)}><ChevronRight size={24} /></button>}
      {multiPage && !scrolled && view.s === 1 && <span className="fk-edu-viewer2-scroll" aria-hidden="true">Scroll for more pages</span>}
      {pages.total > 0 && <span className="fk-edu-viewer2-count" aria-live="polite">{pages.current} of {pages.total}</span>}
      {view.s > 1 && <button type="button" className="fk-edu-viewer2-reset" onClick={() => apply({ s: 1, x: 0, y: view.y / view.s })}>Reset zoom</button>}
    </div>

    {error && <p className="fk-edu-viewer2-error" role="alert">{error}</p>}

    {records.length > 1 && <nav ref={strip} className="fk-edu-viewer2-strip" aria-label="Documents">
      {records.map((record) => {
        const id = keyOf(record);
        const url = previews?.[id]?.url;
        const thumb = previews ? <span className="fk-edu-viewer2-thumb">{url ? <img src={url} alt="" /> : <FileText size={20} aria-hidden="true" />}</span>
          : <StripThumb record={record} originalUrl={originalUrl} page={startPageOf?.(record) > 1 ? startPageOf(record) : null} />;
        return <button key={id} type="button" aria-current={id === keyOf(item)} onClick={() => setCurrentId(id)}>
          {thumb}
          <span>{labelOf(record)}</span>
        </button>;
      })}
    </nav>}

    {hints && <div className="fk-edu-viewer2-hints">
      <span><ZoomIn size={20} aria-hidden="true" /><b>Pinch to Zoom</b></span>
      <span><MousePointerClick size={20} aria-hidden="true" /><b>Double Tap</b> to zoom</span>
      <span><MoveHorizontal size={20} aria-hidden="true" /><b>Swipe</b> for next document</span>
      <button type="button" aria-label="Hide gesture tips" onClick={dismissHints}><X size={16} /></button>
    </div>}

    <dialog ref={menu} className="fk-document-dialog fk-edu-actions" aria-labelledby="fk-edu-viewer-actions">
      <button className="fk-document-close" type="button" aria-label="Close actions" onClick={() => menu.current?.close()}><X size={18} /></button>
      <h2 id="fk-edu-viewer-actions">Document Actions</h2>
      <div className="fk-edu-actions-list">
        {extraAction && <button type="button" onClick={() => fromMenu(() => { dialog.current?.close(); extraAction.onSelect(item); })}>
          <extraAction.icon size={20} aria-hidden="true" /><span>{extraAction.label}</span><ChevronRight size={18} aria-hidden="true" /></button>}
        <button type="button" onClick={() => fromMenu(() => onProfile(item))}>
          <UserRound size={20} aria-hidden="true" /><span>View Profile</span><ChevronRight size={18} aria-hidden="true" /></button>
        <button type="button" disabled={!canManage?.(item)} onClick={() => fromMenu(() => onManageRecords ? onManageRecords([item]) : onManage?.(item))}>
          <Users size={20} aria-hidden="true" /><span>Manage Access</span><ChevronRight size={18} aria-hidden="true" /></button>
        <button type="button" disabled={!canReplace(item)} onClick={() => fromMenu(() => { dialog.current?.close(); openReplacement(item, replaceNameOf ? replaceNameOf(item) : titleOf(item)); })}>
          <RefreshCw size={20} aria-hidden="true" /><span>Replace Document</span><ChevronRight size={18} aria-hidden="true" /></button>
        <button type="button" className="is-danger" disabled={!own} onClick={() => fromMenu(() => setConfirming(true))}>
          <Trash2 size={20} aria-hidden="true" /><span>Remove Document</span><ChevronRight size={18} aria-hidden="true" /></button>
      </div>
    </dialog>

    {confirming && <div className="fk-edu-viewer2-sheet" role="alertdialog" aria-label="Remove document">
      <div className="fk-edu-viewer2-confirm">
        <p>Permanently remove "{title}" from FamilyKit? This cannot be undone.</p>
        <div className="fk-edu-picker-actions">
          <button type="button" className="fk-edu-secondary" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
          <button type="button" className="fk-edu-danger" disabled={busy} onClick={remove}>{busy ? "Removing…" : "Yes, remove"}</button>
        </div>
      </div>
    </div>}

  </dialog>;
}
