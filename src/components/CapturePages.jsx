import { useEffect, useRef, useState } from "react";
import { Camera, Check, Images, Plus, ScanLine, Zap, ZapOff } from "lucide-react";
import DocumentPreview from "./DocumentPreview.jsx";

export default function CapturePages({ pages, setPages, camera, onExtract, disabled }) {
  const [active, setActive] = useState(0);
  const [live, setLive] = useState(camera);
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [crop, setCrop] = useState(5);
  const video = useRef(null);
  const input = useRef(null);
  const replacing = useRef(false);
  const index = Math.min(active, pages.length - 1);
  const page = pages[index];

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

  function add(file, keepCamera = false) {
    if (!file) return;
    if (!/\.(jpe?g|png)$/i.test(file.name) || !file.size || file.size > 10 * 1024 * 1024) {
      setError("Choose a JPEG or PNG image up to 10 MB.");
      return;
    }
    const replace = replacing.current && index >= 0;
    if (!replace && pages.length >= 8) return;
    setPages(replace ? pages.map((item, i) => i === index ? file : item) : [...pages, file]);
    setActive(replace ? index : pages.length);
    if (!keepCamera) setLive(false);
    setError("");
  }

  function choose(replace, useCamera = camera) {
    replacing.current = replace;
    setError("");
    if (useCamera && navigator.mediaDevices?.getUserMedia) setLive(true);
    else input.current.click();
  }

  async function canvasFile(canvas, name) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new Error("Could not prepare the image.");
    return new File([blob], name, { type: blob.type });
  }

  async function capture() {
    if (working || disabled || !video.current?.videoWidth || pages.length >= 8 && !replacing.current) return;
    setWorking(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.current.videoWidth;
      canvas.height = video.current.videoHeight;
      canvas.getContext("2d").drawImage(video.current, 0, 0);
      add(await canvasFile(canvas, "Scanned page.jpg"), true);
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
      const bitmap = await createImageBitmap(page);
      try {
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
        const file = await canvasFile(canvas, page.name.replace(/\.[^.]+$/, ".jpg"));
        setPages(pages.map((item, i) => i === index ? file : item));
      } finally { bitmap.close(); }
    } catch { setError("Could not edit this image."); }
    finally { setWorking(false); }
  }

  async function extract() {
    setWorking(true);
    setError("");
    try {
      if (pages.length === 1) await onExtract(page);
      else {
        const { PDFDocument } = await import("pdf-lib");
        const pdf = await PDFDocument.create();
        for (const file of pages) {
          const bytes = await file.arrayBuffer();
          const image = /\.png$/i.test(file.name) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
          const size = image.scale(Math.min(1, 842 / Math.max(image.width, image.height)));
          const sheet = pdf.addPage([size.width, size.height]);
          sheet.drawImage(image, size);
        }
        await onExtract(new File([await pdf.save()], "Scanned document.pdf", { type: "application/pdf" }));
      }
    } catch (failure) { setError(failure.message || "Could not prepare these pages."); }
    finally { setWorking(false); }
  }

  const locked = disabled || working;
  return <section className={live ? "fk-camera-screen" : "fk-scan-review"} aria-label={live ? "Scan document" : "Review Pages"}>
    <input ref={input} hidden type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png"
      capture={camera ? "environment" : undefined} onChange={(event) => { add(event.target.files[0]); event.target.value = ""; }} />
    {live ? <>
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
          {pages.length < 8 && <span aria-hidden="true"><Plus size={15} /></span>}
        </div>
        <div className="fk-camera-actions">
          <button type="button" disabled={!torchSupported || locked} aria-label="Camera light" aria-pressed={torch} onClick={toggleTorch}>
            {torch ? <Zap size={20} /> : <ZapOff size={20} />}
          </button>
          <button type="button" className="fk-camera-shutter" aria-label="Capture page"
            disabled={!ready || locked || (pages.length >= 8 && !replacing.current)} onClick={capture}><Camera size={26} /></button>
          <button type="button" disabled={locked} aria-label={pages.length ? "Review captured pages" : "Choose an image"}
            onClick={() => pages.length ? setLive(false) : choose(false, false)}>
            {pages.length ? <Check size={22} /> : <Images size={20} />}
          </button>
        </div>
        <p className="fk-camera-status" role="status">{pages.length ? `${pages.length} captured` : ""}</p>
      </div>
    </> : <>
      <h3>Review Pages</h3>
      <p>Check that each page is clear and readable.</p>
      {page && <>
        <DocumentPreview file={page} contentType={page.type || "image/jpeg"} />
        <div className="fk-capture-pages" aria-label="Captured pages">
          {pages.map((file, i) => <button type="button" key={i} aria-pressed={index === i} disabled={locked}
            onClick={() => setActive(i)}><DocumentPreview file={file} contentType={file.type || "image/jpeg"} />Page {i + 1}</button>)}
        </div>
        <div className="fk-capture-actions">
          <button type="button" disabled={locked} onClick={() => choose(true)}>{camera ? "Retake" : "Replace"}</button>
          <button type="button" disabled={locked} onClick={() => transform(true)}>Rotate</button>
          <button type="button" disabled={locked} onClick={() => setPages(pages.filter((_, i) => i !== index))}>Delete page</button>
        </div>
        <details><summary>Crop</summary><label>Trim edges ({crop}%)
          <input type="range" min="1" max="30" value={crop} onChange={(event) => setCrop(Number(event.target.value))} /></label>
          <button type="button" disabled={locked} onClick={() => transform(false)}>Apply crop</button>
        </details>
      </>}
      <button type="button" disabled={locked || pages.length >= 8} onClick={() => choose(false)}>{camera && !pages.length ? "Open camera" : "Add page"}</button>
      {camera && <button type="button" disabled={locked || pages.length >= 8} onClick={() => choose(false, false)}>Use device camera or choose image</button>}
      {page && <button type="button" className="fk-document-primary" disabled={locked} onClick={extract}>{locked ? "Preparing document…" : "Extract Details"}</button>}
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
