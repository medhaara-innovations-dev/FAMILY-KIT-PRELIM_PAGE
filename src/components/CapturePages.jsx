import { useEffect, useRef, useState } from "react";
import { Camera, Check, ChevronLeft, ChevronRight, CircleCheck, Crop, Images, Plus, RotateCcw, RotateCw, ScanLine, Sparkles, Trash2, TriangleAlert, Zap, ZapOff } from "lucide-react";
import DocumentPreview from "./DocumentPreview.jsx";
import { snapshotSelectedFiles } from "./snapshotSelectedFiles.mjs";
import { compressPhoto, MAX_DOCUMENT_PAGES, PHOTO_PICK_LIMIT, photosToPdf, sizeText } from "./photoCompression.mjs";
import { enhancePage } from "./enhancePage.mjs";
import { CropViewport, cropDocumentImage } from "./SmartDocumentScanner.jsx";

function ImageCrop({ file, onCancel, onApply, disabled }) {
  const [source, setSource] = useState(null);
  const [crop, setCrop] = useState({ zoom: 1, x: 0, y: 0 });
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let dispose = false;
    let bitmap;
    createImageBitmap(file).then((image) => {
      bitmap = image;
      if (dispose) image.close();
      else setSource(image);
    }).catch(() => { if (!dispose) setFailed(true); });
    return () => { dispose = true; bitmap?.close(); };
  }, [file]);

  return <fieldset className="fk-image-crop-editor" disabled={disabled}>
    <legend>Crop document</legend>
    {source ? <CropViewport source={source} crop={crop} onChange={setCrop} />
      : <p role="status">{failed ? "Could not open this image for cropping." : "Loading image…"}</p>}
    <div className="fk-capture-actions">
      <button type="button" onClick={onCancel}>Cancel</button>
      <button type="button" className="fk-document-primary" disabled={!source}
        onClick={() => onApply((picture) => cropDocumentImage(picture, crop))}><Check size={16} aria-hidden="true" /> Apply crop</button>
    </div>
  </fieldset>;
}

function looksBlurry(canvas) {
  const sample = document.createElement("canvas");
  const scale = Math.min(1, 320 / Math.max(canvas.width, canvas.height));
  sample.width = Math.max(3, Math.round(canvas.width * scale));
  sample.height = Math.max(3, Math.round(canvas.height * scale));
  const context = sample.getContext("2d", { willReadFrequently: true });
  context.drawImage(canvas, 0, 0, sample.width, sample.height);
  const { data } = context.getImageData(0, 0, sample.width, sample.height);
  const gray = (i) => .299 * data[4 * i] + .587 * data[4 * i + 1] + .114 * data[4 * i + 2];
  let energy = 0;
  let count = 0;
  for (let y = 1; y < sample.height - 1; y += 1) {
    for (let x = 1; x < sample.width - 1; x += 1) {
      const i = y * sample.width + x;
      const edge = 4 * gray(i) - gray(i - 1) - gray(i + 1) - gray(i - sample.width) - gray(i + sample.width);
      energy += edge * edge;
      count += 1;
    }
  }
  return energy / count < 35;
}

// Enhanced picture → the same picture as it was chosen, for the Auto Enhanced switch. Cropping and turning do both.
const originals = new WeakMap();

async function redraw(file, draw, quality = 0.92) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = draw(bitmap);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new Error("Could not prepare the image.");
    return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), { type: blob.type });
  } finally { bitmap.close(); }
}

async function enhanceFile(file) {
  const result = await redraw(file, (bitmap) => {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    enhancePage(image);
    context.putImageData(image, 0, 0);
    return canvas;
  });
  originals.set(result, file);
  return result;
}

// The same edit on the picture shown and, when it is enhanced, on its original.
async function editBoth(file, draw) {
  const result = await redraw(file, draw);
  if (originals.has(file)) originals.set(result, await redraw(originals.get(file), draw));
  return result;
}

export default function CapturePages({ pages, setPages, camera, onExtract, disabled }) {
  const [active, setActive] = useState(0);
  const [live, setLive] = useState(camera);
  const [blurry, setBlurry] = useState(null);
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [showCrop, setShowCrop] = useState(false);
  const [crop, setCrop] = useState(5);
  const video = useRef(null);
  const input = useRef(null);
  const replacing = useRef(false);
  const index = Math.min(active, pages.length - 1);
  const page = pages[index];
  const imageBytes = camera ? 0 : pages.reduce((total, file) => total + file.size, 0);
  const imageSize = sizeText(imageBytes);

  useEffect(() => {
    if (!live) return;
    setReady(false);
    setTorch(false);
    setTorchSupported(false);
    let stream;
    let closed = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (closed) stream.getTracks().forEach((track) => track.stop());
        else {
          video.current.srcObject = stream;
          setTorchSupported(Boolean(stream.getVideoTracks()[0]?.getCapabilities?.().torch));
        }
      } catch {
        if (!closed) {
          setLive(false);
          setError("Camera unavailable. Use the device camera or choose an image.");
        }
      }
    })();
    return () => { closed = true; stream?.getTracks().forEach((track) => track.stop()); };
  }, [live]);

  async function add(files, fromPicker = false) {
    if (!files.length) return;
    if (files.some((file) => !/\.(jpe?g|png)$/i.test(file.name))) {
      setError("Choose JPEG or PNG images.");
      return;
    }
    const tooBig = files.find((file) => file.size > PHOTO_PICK_LIMIT);
    if (tooBig) {
      setError(`"${tooBig.name}" is ${sizeText(tooBig.size)}. Choose photos up to ${sizeText(PHOTO_PICK_LIMIT)} each.`);
      return;
    }
    const replace = replacing.current && index >= 0;
    if (!replace && pages.length + files.length > MAX_DOCUMENT_PAGES) {
      setError(`Choose up to ${MAX_DOCUMENT_PAGES} images for one document.`);
      return;
    }
    setError("");
    if (fromPicker) setWorking(true);
    try {
      // Picked photos are made smaller on the device, so several pages fit one upload.
      // One at a time, so a phone never holds many full-size photos at once.
      const chosen = fromPicker ? [] : files;
      if (fromPicker) for (const file of await snapshotSelectedFiles(files)) {
        const small = await compressPhoto(file);
        // A picture that cannot be enhanced is used as it is.
        chosen.push(await enhanceFile(small).catch(() => small));
      }
      setPages(replace ? pages.map((item, i) => i === index ? chosen[0] : item) : [...pages, ...chosen]);
      setActive(replace ? index : pages.length);
      setLive(false);
    } catch (failure) {
      setError(failure.message);
    } finally {
      if (fromPicker) setWorking(false);
    }
  }

  function choose(replace, useCamera = camera) {
    replacing.current = replace;
    setError("");
    if (useCamera && navigator.mediaDevices?.getUserMedia) setLive(true);
    else {
      input.current.multiple = !camera && !replace;
      input.current.click();
    }
  }

  async function canvasFile(canvas, name) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new Error("Could not prepare the image.");
    return new File([blob], name, { type: blob.type });
  }

  async function capture() {
    if (working || disabled || !video.current?.videoWidth || pages.length >= MAX_DOCUMENT_PAGES && !replacing.current) return;
    setWorking(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.current.videoWidth;
      canvas.height = video.current.videoHeight;
      canvas.getContext("2d").drawImage(video.current, 0, 0);
      const file = await canvasFile(canvas, "Scanned page.jpg");
      if (looksBlurry(canvas)) {
        setBlurry(file);
        setLive(false);
        return;
      }
      await add([file]);
      replacing.current = false;
    } catch (failure) { setError(failure.message); }
    finally { setWorking(false); }
  }

  async function toggleTorch() {
    const track = video.current?.srcObject?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch }] });
      setTorch(!torch);
    } catch { setError("The camera light is unavailable."); }
  }

  async function transform(rotate) {
    setWorking(true);
    setError("");
    try {
      const file = await editBoth(page, (bitmap) => {
        const canvas = document.createElement("canvas");
        const x = rotate ? 0 : Math.round(bitmap.width * crop / 100);
        const y = rotate ? 0 : Math.round(bitmap.height * crop / 100);
        const width = bitmap.width - 2 * x;
        const height = bitmap.height - 2 * y;
        canvas.width = rotate ? height : width;
        canvas.height = rotate ? width : height;
        const context = canvas.getContext("2d");
        if (rotate) { context.translate(height, 0); context.rotate(Math.PI / 2); }
        context.drawImage(bitmap, x, y, width, height, 0, 0, width, height);
        return canvas;
      });
      setPages(pages.map((item, i) => i === index ? file : item));
    } catch { setError("Could not edit this image."); }
    finally { setWorking(false); }
  }

  // Shows the picture as it was chosen, or enhanced again.
  async function toggleEnhance() {
    setWorking(true);
    setError("");
    try {
      const file = originals.get(page) || await enhanceFile(page);
      setPages(pages.map((item, i) => i === index ? file : item));
    } catch { setError("Could not enhance this image."); }
    finally { setWorking(false); }
  }

  async function extract() {
    setWorking(true);
    setError("");
    try {
      if (pages.length === 1) await onExtract(page);
      else await onExtract(await photosToPdf(pages));
    } catch (failure) { setError(failure.message || "Could not prepare these pages."); }
    finally { setWorking(false); }
  }

  const locked = disabled || working;
  return <section className={live ? "fk-camera-screen" : blurry ? "fk-camera-blur" : camera ? "fk-scan-review fk-camera-review" : "fk-scan-review"} aria-label={live ? "Scan document" : "Review Pages"}>
    <input ref={input} hidden type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" disabled={locked}
      capture={camera ? "environment" : undefined} onChange={(event) => {
        const files = Array.from(event.target.files);
        event.target.value = "";
        if (!locked) void add(files, true);
        replacing.current = false;
      }} />
    {!camera && page && showCrop ? <ImageCrop file={page} disabled={locked}
      onCancel={() => setShowCrop(false)} onApply={async (draw) => {
        setWorking(true);
        setError("");
        try {
          const file = await editBoth(page, draw);
          setPages(pages.map((item, i) => i === index ? file : item));
          setShowCrop(false);
        } catch { setError("Could not crop this image."); }
        finally { setWorking(false); }
      }} /> : blurry ? <>
      <div className="fk-camera-blur-preview">
        <DocumentPreview file={blurry} contentType="image/jpeg" />
        <div className="fk-camera-blur-message" role="status">
          <TriangleAlert size={26} aria-hidden="true" />
          <strong>This page looks blurry</strong>
          <p>Retake for best results.</p>
        </div>
      </div>
      <button className="fk-document-primary fk-camera-retake" type="button" onClick={() => {
        setBlurry(null);
        setLive(true);
      }}><RotateCcw size={17} aria-hidden="true" />Retake Photo</button>
    </> : live ? <>
      <div className="fk-camera-stage">
        <video ref={video} autoPlay playsInline muted onLoadedData={() => setReady(true)} />
        <p className="fk-camera-hint"><ScanLine size={15} aria-hidden="true" /> Keep all four corners visible</p>
        <div className="fk-camera-guide" aria-hidden="true"><i /><i /><i /><i /></div>
        {!ready && <p className="fk-camera-loading" role="status">Opening camera...</p>}
      </div>
      <div className="fk-camera-controls">
        <div className="fk-camera-page-count" aria-label="Captured pages">
          {Array.from({ length: Math.max(2, pages.length) }, (_, i) => pages[i]
            ? <button key={i} type="button" className="fk-camera-page-captured" disabled={locked}
                aria-label={`Review page ${i + 1}`} onClick={() => { setActive(i); setLive(false); }}>
                {i + 1}<Check size={12} aria-hidden="true" />
              </button>
            : <span key={i}>{i + 1}</span>)}
          {pages.length < MAX_DOCUMENT_PAGES && <span aria-hidden="true"><Plus size={15} /></span>}
        </div>
        <div className="fk-camera-actions">
          <button type="button" disabled={!torchSupported || locked} aria-label="Camera light" aria-pressed={torch} onClick={toggleTorch}>
            {torch ? <Zap size={20} /> : <ZapOff size={20} />}
          </button>
          <button type="button" className="fk-camera-shutter" aria-label="Capture page"
            disabled={!ready || locked || (pages.length >= MAX_DOCUMENT_PAGES && !replacing.current)} onClick={capture}><Camera size={26} /></button>
          <button type="button" disabled={locked} aria-label={pages.length ? "Review captured pages" : "Choose an image"}
            onClick={() => pages.length ? setLive(false) : choose(false, false)}>
            {pages.length ? <Check size={22} /> : <Images size={20} />}
          </button>
        </div>
        <p className="fk-camera-status" role="status">{pages.length ? `${pages.length} captured` : ""}</p>
      </div>
    </> : <>
      {!camera && <h3>Review Pages</h3>}
      {!camera && (page ? <p className="fk-image-upload-hint">Check that each page is clear and readable.</p>
        : <div className="fk-image-upload-empty">
          <span><Images size={24} aria-hidden="true" /></span>
          <strong>Choose images to upload</strong>
          <p>Add clear JPG or PNG images of your document.</p>
        </div>)}
      {page && <>
        {!camera && <div className="fk-upload-pdf-info">
          <span className="fk-document-tile-icon"><Images size={20} aria-hidden="true" /></span>
          <div><strong>{page.name}</strong><small>{pages.length} {pages.length === 1 ? "page" : "pages"} · {imageSize}</small></div>
        </div>}
        <div className={camera ? "fk-camera-review-preview" : "fk-camera-review-preview fk-upload-pdf-stage"}>
          {!camera && <button type="button" aria-label="Previous page" disabled={locked || index === 0}
            onClick={() => setActive(index - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>}
          <DocumentPreview file={page} contentType={page.type || "image/jpeg"} />
          {!camera && <>
            <button type="button" aria-label="Next page" disabled={locked || index === pages.length - 1}
              onClick={() => setActive(index + 1)}><ChevronRight size={18} aria-hidden="true" /></button>
            <small aria-live="polite">Page {index + 1} of {pages.length}</small>
          </>}
          {camera && <p><CircleCheck size={16} aria-hidden="true" />Make sure all details are clear</p>}
        </div>
        <div className={camera ? "fk-capture-actions" : "fk-capture-actions fk-image-page-actions"}>
          <button type="button" disabled={locked} onClick={() => choose(true)}><RotateCcw size={18} aria-hidden="true" />{camera ? "Retake" : "Replace"}</button>
          {camera && <button type="button" disabled={locked} aria-expanded={showCrop} onClick={() => setShowCrop(!showCrop)}><Crop size={18} aria-hidden="true" />Crop</button>}
          <button type="button" disabled={locked} onClick={() => transform(true)}><RotateCw size={18} aria-hidden="true" />Rotate</button>
          <button type="button" disabled={locked} onClick={() => setPages(pages.filter((_, i) => i !== index))}><Trash2 size={18} aria-hidden="true" />Delete</button>
          {!camera && <button type="button" disabled={locked} onClick={() => setShowCrop(true)}><Crop size={18} aria-hidden="true" />Crop</button>}
        </div>
        {!camera && <button type="button" className="fk-image-enhance" role="switch" aria-checked={originals.has(page)} disabled={locked} onClick={toggleEnhance}>
          <Sparkles size={16} aria-hidden="true" />Auto Enhance <b>{originals.has(page) ? "On" : "Off"}</b></button>}
        {camera && <details open={showCrop} className="fk-camera-crop-settings"><summary><Crop size={18} aria-hidden="true" />Crop</summary><label>Trim edges ({crop}%)
          <input type="range" min="1" max="30" value={crop} onChange={(event) => setCrop(Number(event.target.value))} /></label>
          <button type="button" disabled={locked} onClick={() => { transform(false); setShowCrop(false); }}>Apply crop</button>
        </details>}
        <div className="fk-capture-pages" aria-label="Captured pages">
          {pages.map((file, i) => <button type="button" key={i} aria-pressed={index === i} disabled={locked}
            onClick={() => setActive(i)}><DocumentPreview file={file} contentType={file.type || "image/jpeg"} />Page {i + 1}</button>)}
          {camera && <button type="button" disabled={locked || pages.length >= MAX_DOCUMENT_PAGES} onClick={() => choose(false)}>
            <Plus size={20} aria-hidden="true" />Add page
          </button>}
        </div>
      </>}
      {(!camera || !page) && <button type="button" className={!camera && !page ? "fk-document-primary" : undefined}
        disabled={locked || pages.length >= MAX_DOCUMENT_PAGES} onClick={() => choose(false)}>
        {!camera && <Plus size={17} aria-hidden="true" />}
        {camera && !pages.length ? "Open camera" : page ? "Add pages" : "Choose images"}
      </button>}
      {camera && <button type="button" disabled={locked || pages.length >= MAX_DOCUMENT_PAGES} onClick={() => choose(false, false)}>Use device camera or choose image</button>}
      {page && <button type="button" className="fk-document-primary" disabled={locked} onClick={extract}><Sparkles size={17} aria-hidden="true" />{locked ? "Preparing document…" : "Extract Details"}</button>}
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
