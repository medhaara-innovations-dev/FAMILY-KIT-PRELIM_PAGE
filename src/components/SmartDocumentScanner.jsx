import { useEffect, useRef, useState } from "react";
import { Camera, Check, Crop, Plus, RotateCw, Trash2 } from "lucide-react";
import { analyzeFrame, flatten, fullFrame, stableCorners, STABILITY_MS, validCorners } from "./smartScanImage.js";
import "./SmartDocumentScanner.css";

const defaults = { brightness: 4, contrast: 8, filter: "color", rotation: 0 };
const maxPages = 8;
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

function renderPage(page) {
  const cropped = flatten(page.original, page.corners);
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

function Outline({ corners, onMove }) {
  const active = useRef(null);
  function move(event) {
    if (active.current === null || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const clamp = (value) => Math.min(1, Math.max(0, value));
    onMove(active.current, [clamp((event.clientX - bounds.left) / bounds.width), clamp((event.clientY - bounds.top) / bounds.height)]);
  }
  return <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"
    onPointerMove={move} onLostPointerCapture={() => { active.current = null; }}>
    {corners && <polygon points={corners.map(([x, y]) => `${x * 100},${y * 100}`).join(" ")} />}
    {onMove && corners.map(([x, y], index) => <circle key={index} cx={x * 100} cy={y * 100} r="3"
      onPointerDown={(event) => {
        active.current = index;
        event.currentTarget.ownerSVGElement.setPointerCapture(event.pointerId);
      }} />)}
  </svg>;
}

function CameraView({ onCapture, onBack }) {
  const video = useRef(null);
  const latch = useRef(false);
  const latest = useRef(null);
  const callback = useRef(onCapture);
  callback.current = onCapture;
  const [feedback, setFeedback] = useState("Starting camera…");
  const [corners, setCorners] = useState(null);
  const [ready, setReady] = useState(false);

  function capture() {
    const source = video.current;
    if (latch.current || !source?.videoWidth || source.readyState < 2) return;
    latch.current = true;
    const original = canvasFor(source, source.videoWidth, source.videoHeight);
    callback.current(original, latest.current || fullFrame);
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
      stream?.getTracks().forEach((track) => track.stop());
      element.srcObject = null;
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
        setReady(true);
        interval = setInterval(() => {
          if (latch.current || document.hidden || element.readyState < 2 || !element.videoWidth) return;
          const scale = 320 / Math.max(element.videoWidth, element.videoHeight);
          sample.width = Math.round(element.videoWidth * scale);
          sample.height = Math.round(element.videoHeight * scale);
          context.drawImage(element, 0, 0, sample.width, sample.height);
          const result = analyzeFrame(context.getImageData(0, 0, sample.width, sample.height));
          latest.current = result.corners;
          setCorners(result.corners);
          if (!result.corners || !result.quality) {
            anchor = null;
            setFeedback(result.corners ? "Hold steady and improve lighting or focus." : "Keep all four document corners visible.");
            return;
          }
          const now = performance.now();
          if (!stableCorners(anchor, result.corners)) {
            anchor = result.corners;
            stableSince = now;
          }
          setFeedback("Hold steady to capture.");
          if (now - stableSince >= STABILITY_MS) capture();
        }, 100);
      } catch {
        if (stopped || request !== generation) return;
        release();
        if (!stopped) setFeedback("Camera unavailable. Check camera permissions or choose an upload option.");
      }
    }
    function visibility() {
      if (document.hidden) {
        release();
        setReady(false);
        setCorners(null);
        setFeedback("Camera paused.");
      } else open();
    }
    if (!document.hidden) open();
    document.addEventListener("visibilitychange", visibility);
    return () => { stopped = true; release(); document.removeEventListener("visibilitychange", visibility); };
  }, []);

  return <>
    <div className="fk-smart-scan-frame"><video ref={video} autoPlay playsInline muted /><Outline corners={corners} /></div>
    <p role="status">{feedback}</p>
    <div className="fk-smart-scan-actions">
      <button type="button" onClick={onBack}>Back</button>
      <button type="button" className="fk-document-primary" disabled={!ready} onClick={capture}><Camera size={18} /> Manual capture</button>
    </div>
  </>;
}

export default function SmartDocumentScanner({ setTitle, onBack, onExtract, disabled, scannerAvailable }) {
  const [pages, setPages] = useState([]);
  const [selected, setSelected] = useState(0);
  const [captureIndex, setCaptureIndex] = useState(0);
  const [crop, setCrop] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [prepared, setPrepared] = useState(null);
  const page = pages[selected];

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

  function moveCorner(index, point) {
    const next = page.corners.map((corner, i) => i === index ? point : corner);
    if (validCorners(next)) edit({ corners: next });
  }

  async function extract() {
    setWorking(true);
    setError("");
    try {
      let file = prepared;
      if (!file) {
        if (pages.length === 1) {
          const blob = await toBlob(renderPage(pages[0]), 0.94);
          file = new File([blob], "Scanned document.jpeg", { type: "image/jpeg" });
        } else {
          const { PDFDocument } = await import("pdf-lib");
          const pdf = await PDFDocument.create();
          pdf.setSubject("FamilyKit captured images");
          for (const item of pages) {
            const blob = await toBlob(renderPage(item), 0.94);
            const image = await pdf.embedJpg(await blob.arrayBuffer());
            const size = image.scale(Math.min(1, 842 / Math.max(image.width, image.height)));
            pdf.addPage([size.width, size.height]).drawImage(image, size);
          }
          file = new File([await pdf.save()], "Scanned document.pdf", { type: "application/pdf" });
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
    {captureIndex !== null ? <CameraView onCapture={accept} onBack={() => pages.length ? setCaptureIndex(null) : onBack()} /> : page && <>
      <div className="fk-smart-scan-frame" data-crop={crop || undefined}>
        <Preview source={crop ? page.original : renderPage(page)} label={`Page ${selected + 1} ${crop ? "original" : "preview"}`} />
        {crop && <Outline corners={page.corners} onMove={moveCorner} />}
      </div>
      <fieldset disabled={disabled || working}>
        {crop ? <>
          <legend>Adjust the page corners</legend>
          {page.corners.map((point, i) => <div className="fk-smart-scan-actions" key={i}>
            {point.map((value, axis) => <label key={axis}>Corner {i + 1} {axis ? "vertical" : "horizontal"}
              <input type="range" min="0" max="100" value={Math.round(value * 100)} onChange={(event) =>
                moveCorner(i, point.map((coordinate, j) => j === axis ? Number(event.target.value) / 100 : coordinate))} />
            </label>)}
          </div>)}
          <button type="button" onClick={() => setCrop(false)}><Check size={16} /> Apply crop</button>
        </> : <>
          <div className="fk-smart-scan-actions">
            <button type="button" onClick={() => setCaptureIndex(selected)}><Camera size={16} /> Retake</button>
            <button type="button" onClick={() => setCrop(true)}><Crop size={16} /> Crop</button>
            <button type="button" onClick={() => edit({ rotation: (page.rotation + 90) % 360 })}><RotateCw size={16} /> Rotate</button>
            <button type="button" onClick={remove}><Trash2 size={16} /> Delete</button>
          </div>
          <div className="fk-smart-scan-actions">
            <label>Brightness<input type="range" min="-30" max="30" value={page.brightness} onChange={(event) => edit({ brightness: Number(event.target.value) })} /></label>
            <label>Contrast<input type="range" min="-20" max="30" value={page.contrast} onChange={(event) => edit({ contrast: Number(event.target.value) })} /></label>
            <label>Filter<select value={page.filter} onChange={(event) => edit({ filter: event.target.value })}><option value="color">Colour</option><option value="gray">Grayscale</option></select></label>
          </div>
          <button type="button" onClick={() => edit({ ...defaults, corners: page.autoCorners })}>Reset adjustments</button>
          <div className="fk-smart-scan-pages" role="group" aria-label="Scanned pages">
            {pages.map((item, index) => <button key={index} type="button" aria-pressed={index === selected} onClick={() => setSelected(index)}>
              <Preview source={canvasFor(item.original, 64, Math.round(64 * item.original.height / item.original.width))} label={`Original page ${index + 1}`} />
              Page {index + 1}
            </button>)}
            <button type="button" disabled={pages.length >= maxPages} onClick={() => setCaptureIndex(pages.length)}><Plus size={16} /> Add page</button>
          </div>
          <div className="fk-smart-scan-actions">
            <button type="button" disabled={selected === 0} onClick={() => {
              const items = [...pages]; [items[selected - 1], items[selected]] = [items[selected], items[selected - 1]];
              setPrepared(null); setPages(items); setSelected(selected - 1);
            }}>Move page earlier</button>
            <button type="button" disabled={selected === pages.length - 1} onClick={() => {
              const items = [...pages]; [items[selected + 1], items[selected]] = [items[selected], items[selected + 1]];
              setPrepared(null); setPages(items); setSelected(selected + 1);
            }}>Move page later</button>
          </div>
          <button type="button" className="fk-document-primary" onClick={extract}>{working ? "Preparing pages…" : scannerAvailable ? "Extract Details" : "Confirm and save"}</button>
        </>}
      </fieldset>
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
