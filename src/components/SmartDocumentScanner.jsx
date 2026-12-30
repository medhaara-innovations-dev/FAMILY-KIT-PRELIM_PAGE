import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, Crop, Plus, RotateCw, ScanLine, Trash2, AlertTriangle, Zap, ZapOff } from "lucide-react";
import { analyzeFrame, flatten, stableCorners, STABILITY_MS } from "./smartScanImage.js";
import { compressPhoto, MAX_DOCUMENT_PAGES, photosToPdf } from "./photoCompression.mjs";
import "./SmartDocumentScanner.css";

const defaults = { brightness: 4, contrast: 8, filter: "color", rotation: 0, trim: null };
const fullCrop = [0, 0, 1, 1];
const maxPages = MAX_DOCUMENT_PAGES;
const maxPDF = 10 * 1024 * 1024;
const maxImage = 3750000;
const toBlob = (canvas, quality) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not prepare the scanned page.")), "image/jpeg", quality);
});

function canvasFor(source, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d", { willReadFrequently: true }).drawImage(source, 0, 0, width, height);
  return canvas;
}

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

function renderPage(page, flattened) {
  const cropped = cropDocumentImage(flattened, page.trim);
  const canvas = document.createElement("canvas");
  const sideways = page.rotation % 180 !== 0;
  canvas.width = sideways ? cropped.height : cropped.width;
  canvas.height = sideways ? cropped.width : cropped.height;
  const context = canvas.getContext("2d");
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(page.rotation * Math.PI / 180);
  context.drawImage(cropped, -cropped.width / 2, -cropped.height / 2);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  const original = new Uint8ClampedArray(data);
  const stride = canvas.width * 4;
  const contrast = 1 + page.contrast / 100;
  for (let i = 0; i < data.length; i += 4) {
    const gray = original[i] * 0.299 + original[i + 1] * 0.587 + original[i + 2] * 0.114;
    for (let channel = 0; channel < 3; channel++) {
      const p = i + channel;
      const value = page.filter === "gray" ? gray : original[p];
      const x = (i / 4) % canvas.width;
      const sharpen = page.filter === "color" && x > 0 && x < canvas.width - 1 && p >= stride && p < data.length - stride
        ? Math.max(-8, Math.min(8, (4 * original[p] - original[p - 4] - original[p + 4] - original[p - stride] - original[p + stride]) * 0.12))
        : 0;
      data[p] = (value - 128) * contrast + 128 + page.brightness + sharpen;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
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

function Outline({ corners }) {
  return <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    {corners && <polygon points={corners.map(([x, y]) => `${x * 100},${y * 100}`).join(" ")} />}
  </svg>;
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

const guideShapes = {
  document: { label: "Document", subject: "document", ratio: 1 / 1.414 },
  card: { label: "ID / Card", subject: "card", ratio: 1.586 },
};

export function guideRect(kind, frameWidth, frameHeight) {
  const aspect = frameWidth && frameHeight ? frameWidth / frameHeight : 9 / 16;
  const { ratio } = guideShapes[kind] || guideShapes.document;
  let width = 0.86;
  let height = width * aspect / ratio;
  if (height > 0.8) {
    height = 0.8;
    width = height * ratio / aspect;
  }
  return { left: (1 - width) / 2, top: (1 - height) / 2, width, height };
}

const rectCorners = ({ left, top, width, height }) =>
  [[left, top], [left + width, top], [left + width, top + height], [left, top + height]];

function CameraView({ onCapture, onBack, pageNumber, pageCount }) {
  const video = useRef(null);
  const latch = useRef(false);
  const latest = useRef(null);
  const track = useRef(null);
  const callback = useRef(onCapture);
  callback.current = onCapture;
  const [feedback, setFeedback] = useState({ tone: "idle", text: "Starting camera…" });
  const [corners, setCorners] = useState(null);
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState(null);
  const [kind, setKind] = useState("document");
  const [auto, setAuto] = useState(true);
  const [torch, setTorch] = useState(null);
  const settings = useRef({ kind, auto });
  settings.current = { kind, auto };
  const guide = guideRect(kind, size?.[0], size?.[1]);
  const subject = guideShapes[kind].subject;

  function capture() {
    const source = video.current;
    if (latch.current || !source?.videoWidth || source.readyState < 2) return;
    latch.current = true;
    const original = canvasFor(source, source.videoWidth, source.videoHeight);
    const fallback = rectCorners(guideRect(settings.current.kind, source.videoWidth, source.videoHeight));
    callback.current(original, latest.current || fallback);
  }

  async function toggleTorch() {
    const next = !torch;
    try {
      await track.current?.applyConstraints({ advanced: [{ torch: next }] });
      setTorch(next);
    } catch { setTorch(null); }
  }

  useEffect(() => {
    let stopped = false, stream, interval, generation = 0;
    let anchor = null, stableSince = 0;
    const sample = document.createElement("canvas");
    const context = sample.getContext("2d", { willReadFrequently: true });
    const element = video.current;
    const release = () => {
      generation++;
      clearInterval(interval);
      stream?.getTracks().forEach((item) => item.stop());
      element.srcObject = null;
      track.current = null;
      anchor = null;
      latest.current = null;
    };
    async function open() {
      const request = ++generation;
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error();
        const acquired = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (stopped || request !== generation || document.hidden) {
          acquired.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = acquired;
        element.srcObject = stream;
        await element.play();
        if (stopped || request !== generation || document.hidden) return;
        track.current = stream.getVideoTracks()[0] || null;
        setTorch(track.current?.getCapabilities?.().torch ? false : null);
        setSize([element.videoWidth, element.videoHeight]);
        setReady(true);
        interval = setInterval(() => {
          if (latch.current || document.hidden || element.readyState < 2 || !element.videoWidth) return;
          const scale = 320 / Math.max(element.videoWidth, element.videoHeight);
          sample.width = Math.round(element.videoWidth * scale);
          sample.height = Math.round(element.videoHeight * scale);
          context.drawImage(element, 0, 0, sample.width, sample.height);
          const result = analyzeFrame(context.getImageData(0, 0, sample.width, sample.height));
          const { kind: current, auto: automatic } = settings.current;
          const name = guideShapes[current].subject;
          latest.current = result.corners;
          setCorners(result.corners);
          if (!result.corners || !result.quality) {
            anchor = null;
            setFeedback(result.corners
              ? { tone: "warn", text: "Too dark or blurry. Add light and hold steady." }
              : { tone: "idle", text: `Place the ${name} inside the frame` });
            return;
          }
          if (!automatic) {
            anchor = null;
            setFeedback({ tone: "ready", text: `${name[0].toUpperCase()}${name.slice(1)} found. Tap to capture.` });
            return;
          }
          const now = performance.now();
          if (!stableCorners(anchor, result.corners)) {
            anchor = result.corners;
            stableSince = now;
          }
          setFeedback({ tone: "ready", text: "Hold still. Capturing…" });
          if (now - stableSince >= STABILITY_MS) capture();
        }, 100);
      } catch {
        if (stopped || request !== generation) return;
        release();
        if (!stopped) setFeedback({ tone: "error", text: "Camera unavailable. Allow camera access, or go back and upload a file." });
      }
    }
    function visibility() {
      if (document.hidden) {
        release();
        setReady(false);
        setCorners(null);
        setTorch(null);
        setFeedback({ tone: "idle", text: "Camera paused." });
      } else open();
    }
    if (!document.hidden) open();
    document.addEventListener("visibilitychange", visibility);
    return () => { stopped = true; release(); document.removeEventListener("visibilitychange", visibility); };
  }, []);

  const found = Boolean(corners);
  return <div className="fk-smart-camera">
    <div className="fk-smart-camera-top">
      <span className="fk-smart-camera-page">Page {pageNumber}</span>
      <div className="fk-smart-camera-kind" role="radiogroup" aria-label="What are you scanning?">
        {Object.entries(guideShapes).map(([key, shape]) =>
          <button key={key} type="button" role="radio" aria-checked={kind === key} onClick={() => setKind(key)}>{shape.label}</button>)}
      </div>
      {torch !== null
        ? <button type="button" className="fk-smart-camera-icon" aria-pressed={torch} aria-label={torch ? "Turn flash off" : "Turn flash on"} onClick={toggleTorch}>
          {torch ? <Zap size={18} aria-hidden="true" /> : <ZapOff size={18} aria-hidden="true" />}
        </button>
        : <span className="fk-smart-camera-icon-space" aria-hidden="true" />}
    </div>
    <div className="fk-smart-camera-stage">
      <div className="fk-smart-camera-frame">
        <video ref={video} autoPlay playsInline muted />
        {ready && <div className={found ? "fk-smart-camera-guide is-found" : "fk-smart-camera-guide"} aria-hidden="true"
          style={{ left: `${guide.left * 100}%`, top: `${guide.top * 100}%`, width: `${guide.width * 100}%`, height: `${guide.height * 100}%` }}>
          <i /><i /><i /><i />
        </div>}
        <Outline corners={corners} />
      </div>
      {!ready && feedback.tone !== "error" && <span className="fk-smart-camera-loading" aria-hidden="true"><Camera size={28} /></span>}
      <p className={`fk-smart-camera-status is-${feedback.tone}`} role="status">
        {feedback.tone === "ready" ? <Check size={15} aria-hidden="true" /> : feedback.tone === "idle" ? <ScanLine size={15} aria-hidden="true" /> : <AlertTriangle size={15} aria-hidden="true" />}
        <span>{feedback.text}</span>
      </p>
    </div>
    <div className="fk-smart-camera-controls">
      <button type="button" className="fk-smart-camera-side" onClick={onBack}
        aria-label={pageCount ? `Back to review, ${pageCount} ${pageCount === 1 ? "page" : "pages"}` : "Cancel scanning"}>
        {pageCount ? <><span className="fk-smart-camera-count">{pageCount}</span> Review</> : "Cancel"}
      </button>
      <button type="button" className="fk-smart-camera-shutter" disabled={!ready} onClick={capture} aria-label={`Capture ${subject}`}><span /></button>
      <button type="button" className="fk-smart-camera-side fk-smart-camera-auto" role="switch" aria-checked={auto} onClick={() => setAuto(!auto)}>
        Auto <b>{auto ? "On" : "Off"}</b>
      </button>
    </div>
  </div>;
}

export default function SmartDocumentScanner({ setTitle, onBack, onExtract, disabled, scannerAvailable }) {
  const [pages, setPages] = useState([]);
  const [selected, setSelected] = useState(0);
  const [captureIndex, setCaptureIndex] = useState(0);
  const [crop, setCrop] = useState(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [prepared, setPrepared] = useState(null);
  const page = pages[selected];
  const original = page?.original;
  const corners = page?.corners;
  const flattened = useMemo(() => original && flatten(original, corners), [original, corners]);
  const preview = useMemo(() => page && flattened && renderPage(page, flattened), [page, flattened]);

  useEffect(() => {
    setTitle(captureIndex === null ? "Review & Adjust" : "Scan document");
  }, [captureIndex, setTitle]);

  function accept(original, corners) {
    const next = { original, autoCorners: corners, corners, ...defaults };
    setPages((current) => {
      const items = [...current];
      items[captureIndex] = next;
      return items;
    });
    setPrepared(null);
    setSelected(captureIndex);
    setCaptureIndex(null);
  }

  function edit(patch) {
    setPrepared(null);
    setPages((current) => current.map((item, i) => i === selected ? { ...item, ...patch } : item));
  }

  async function extract() {
    setWorking(true);
    setError("");
    try {
      let file = prepared;
      if (!file) {
        if (pages.length === 1) {
          const blob = await toBlob(renderPage(pages[0], flatten(pages[0].original, pages[0].corners)), 0.94);
          file = new File([blob], "Scanned document.jpeg", { type: "image/jpeg" });
          // Too big for one image: made smaller on the device (photoCompression.mjs).
          if (scannerAvailable && file.size > maxImage) file = await compressPhoto(file, maxImage);
        } else {
          // Pages go in at full quality; when the PDF is too big, they are made smaller step by step.
          const scanned = [];
          for (const [index, item] of pages.entries()) {
            const blob = await toBlob(renderPage(item, flatten(item.original, item.corners)), 0.94);
            scanned.push(new File([blob], `Scanned page ${index + 1}.jpg`, { type: "image/jpeg" }));
          }
          file = await photosToPdf(scanned);
        }
        const maximum = pages.length === 1 && scannerAvailable ? maxImage : maxPDF;
        if (file.size > maximum) throw new Error(pages.length === 1 && scannerAvailable
          ? "The scanned image is too large. Use a tighter crop or retake the page. The limit is 3.75 MB."
          : "The scanned document exceeds 10 MB. Remove pages or scan them in separate batches.");
        setPrepared(file);
      }
      await onExtract(file);
    } catch (failure) { setError(failure.message || "Could not prepare this document."); }
    finally { setWorking(false); }
  }

  function remove() {
    setPrepared(null);
    setPages(pages.filter((_, index) => index !== selected));
    setSelected(Math.max(0, selected - 1));
    if (pages.length === 1) setCaptureIndex(0);
  }

  return <section className="fk-smart-scan" aria-label={captureIndex === null ? "Review and adjust pages" : "Camera scanner"}>
    {captureIndex !== null ? <CameraView onCapture={accept} pageNumber={captureIndex + 1} pageCount={pages.length}
      onBack={() => pages.length ? setCaptureIndex(null) : onBack()} /> : page && <>
      {!crop && <div className="fk-smart-scan-frame">
        <Preview source={preview} label={`Page ${selected + 1} preview`} />
      </div>}
      <fieldset disabled={disabled || working}>
        {crop ? <>
          <legend>Crop document</legend>
          <CropViewport source={flattened} crop={crop} onChange={setCrop} />
          <div className="fk-smart-scan-actions fk-smart-scan-capture-actions">
            <button type="button" onClick={() => setCrop(null)}>Cancel</button>
            <button type="button" className="fk-document-primary" onClick={() => { edit({ trim: crop }); setCrop(null); }}><Check size={16} /> Apply crop</button>
          </div>
        </> : <>
          <div className="fk-smart-scan-actions fk-smart-scan-tools">
            <button type="button" onClick={() => setCaptureIndex(selected)}><Camera size={16} /> Retake</button>
            <button type="button" onClick={() => setCrop(page.trim || { zoom: 1, x: 0, y: 0 })}><Crop size={16} /> Crop</button>
            <button type="button" onClick={() => edit({ rotation: (page.rotation + 90) % 360 })}><RotateCw size={16} /> Rotate</button>
            <button type="button" onClick={remove}><Trash2 size={16} /> Delete</button>
          </div>
          <div className="fk-smart-scan-actions">
            <label>Brightness<input type="range" min="-30" max="30" value={page.brightness} onChange={(event) => edit({ brightness: Number(event.target.value) })} /></label>
            <label>Contrast<input type="range" min="-20" max="30" value={page.contrast} onChange={(event) => edit({ contrast: Number(event.target.value) })} /></label>
            <label>Filter<select value={page.filter} onChange={(event) => edit({ filter: event.target.value })}><option value="color">Colour</option><option value="gray">Grayscale</option></select></label>
          </div>
          <button type="button" className="fk-smart-scan-reset" onClick={() => edit({ ...defaults, corners: page.autoCorners })}>Reset adjustments</button>
          <div className="fk-smart-scan-pages" role="group" aria-label="Scanned pages">
            {pages.map((item, index) => <button key={index} type="button" aria-pressed={index === selected} onClick={() => setSelected(index)}>
              <Preview source={canvasFor(item.original, 64, Math.round(64 * item.original.height / item.original.width))} label={`Original page ${index + 1}`} />
              Page {index + 1}
            </button>)}
            <button type="button" disabled={pages.length >= maxPages} onClick={() => setCaptureIndex(pages.length)}><Plus size={16} /> Add page</button>
          </div>
          <div className="fk-smart-scan-actions fk-smart-scan-reorder">
            <button type="button" disabled={selected === 0} onClick={() => {
              const items = [...pages]; [items[selected - 1], items[selected]] = [items[selected], items[selected - 1]];
              setPrepared(null); setPages(items); setSelected(selected - 1);
            }}>Move page earlier</button>
            <button type="button" disabled={selected === pages.length - 1} onClick={() => {
              const items = [...pages]; [items[selected + 1], items[selected]] = [items[selected], items[selected + 1]];
              setPrepared(null); setPages(items); setSelected(selected + 1);
            }}>Move page later</button>
          </div>
          <button type="button" className="fk-document-primary fk-smart-scan-continue" onClick={extract}>{working ? "Preparing pages…" : scannerAvailable ? "Extract Details" : "Confirm and save"}</button>
        </>}
      </fieldset>
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
