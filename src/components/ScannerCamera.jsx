import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertTriangle, Camera, Check, ChevronRight, FileStack, IdCard, Image, ScanLine, Settings, SlidersHorizontal, X, Zap, ZapOff } from "lucide-react";
import { analyzeFrame, sampleFrame, steadyWatch } from "./smartScanImage.js";
import { accepts, cornerMarks, guideCorners, guideRect, looksLikeCard, scanKinds, videoRect } from "./scannerSettings.mjs";
import { canvasFor } from "./scannerPages.js";
import ScannerHeader from "./ScannerHeader.jsx";

const DARK = 45;
const flashNames = { auto: "automatic", on: "on", off: "off" };
const nextFlash = { auto: "on", on: "off", off: "auto" };
const filterStyles = { color: "", gray: "grayscale(1)", bw: "grayscale(1) contrast(2.2)" };
const liveLook = ({ brightness, contrast, filter }) =>
  `${filterStyles[filter]} contrast(${1 + contrast / 100}) brightness(${1 + brightness / 128})`.trim();

export default function ScannerCamera({ settings, onFlash, kind, onKind, findKind, look, paused, replacing, pageNumber, pageCount,
  onCapture, onClose, onReview, onGallery, onDocuments, onAdjust, onSettings }) {
  const video = useRef(null);
  const box = useRef(null);
  const controls = useRef(null);
  const latch = useRef(false);
  const latest = useRef(null);
  const track = useRef(null);
  const torch = useRef(false);
  const [feedback, setFeedback] = useState({ tone: "idle", text: "Starting camera…" });
  const [corners, setCorners] = useState(null);
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState(null);
  const [room, setRoom] = useState({ width: 0, height: 0, reserved: 0 });
  const [hasFlash, setHasFlash] = useState(false);

  const rect = size && room.width ? videoRect(size[0], size[1], room.width, room.height) : null;
  const guide = rect && guideRect(kind, rect, room.width, room.height, room.reserved);
  // The camera loop outlives renders, so it reads the current choices from here.
  const live = useRef({});
  live.current = { settings, kind, findKind, paused, onKind, onCapture, rect, guide };

  useLayoutEffect(() => {
    const measure = () => setRoom({ width: box.current.clientWidth, height: box.current.clientHeight,
      reserved: box.current.clientHeight - controls.current.offsetTop + 10 });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box.current);
    observer.observe(controls.current);
    return () => observer.disconnect();
  }, []);

  async function light(on) {
    if (!track.current || torch.current === on) return;
    torch.current = on;
    try { await track.current.applyConstraints({ advanced: [{ torch: on }] }); } catch { setHasFlash(false); }
  }

  function capture() {
    const source = video.current;
    const { rect, guide, kind } = live.current;
    if (latch.current || live.current.paused || !source?.videoWidth || source.readyState < 2 || !rect) return;
    latch.current = true;
    try {
      const frame = canvasFor(source, source.videoWidth, source.videoHeight);
      live.current.onCapture(frame, latest.current || guideCorners(guide, rect), kind);
    } catch {
      latch.current = false;
      setFeedback({ tone: "error", text: "The page could not be captured. Try again." });
    }
  }

  const { quality, flash, edges } = settings;
  useEffect(() => {
    if (flash !== "auto") light(flash === "on");
    else light(false);
  }, [flash, ready]);

  useEffect(() => {
    if (edges) return;
    latest.current = null;
    setCorners(null);
  }, [edges]);

  useEffect(() => {
    let stopped = false, stream, interval, generation = 0;
    const steady = steadyWatch();
    let shown = null, lost = performance.now(), missed = 0, cards = 0, dark = 0;
    // A page just scanned is often still in view: automatic capture waits until it has been taken away.
    let armed = pageCount === 0 || replacing, emptySince = 0;
    const sample = document.createElement("canvas");
    const context = sample.getContext("2d", { willReadFrequently: true });
    const element = video.current;
    const release = () => {
      generation++;
      clearInterval(interval);
      stream?.getTracks().forEach((item) => item.stop());
      element.srcObject = null;
      track.current = null;
      torch.current = false;
      steady.reset();
      shown = null;
      latest.current = null;
    };
    function show(found) {
      if (found) {
        missed = 0;
        // Small movements are eased so the outline does not shake.
        const close = shown && found.every(([x, y], i) => Math.hypot(x - shown[i][0], y - shown[i][1]) < 0.06);
        shown = close ? found.map(([x, y], i) => [(x + shown[i][0]) / 2, (y + shown[i][1]) / 2]) : found;
      } else if (++missed > 2) shown = null;
      setCorners(shown);
    }
    function check() {
      if (latch.current || document.hidden || element.readyState < 2 || !element.videoWidth) return;
      const { settings, kind, findKind, paused, onKind } = live.current;
      const scale = 320 / Math.max(element.videoWidth, element.videoHeight);
      sample.width = Math.round(element.videoWidth * scale);
      sample.height = Math.round(element.videoHeight * scale);
      context.drawImage(element, 0, 0, sample.width, sample.height);
      const result = analyzeFrame(sampleFrame(sample), { accept: accepts[findKind ? "auto" : kind] });
      if (settings.flash === "auto") {
        // On once it has been dark for a second; it stays on, or its own light would switch it off again.
        dark = result.brightness < DARK ? dark + 1 : 0;
        if (dark === 10) light(true);
      }
      if (!settings.edges) {
        setFeedback({ tone: "idle", text: `Place the ${scanKinds[kind].subject} inside the frame` });
        return;
      }
      latest.current = result.corners;
      show(result.corners);
      if (findKind && result.corners) {
        cards = looksLikeCard(result.ratio) ? Math.min(5, cards + 1) : Math.max(-5, cards - 1);
        if (cards === 5 && kind !== "card") onKind("card");
        if (cards === -5 && kind !== "document") onKind("document");
      }
      const name = scanKinds[kind].subject;
      if (!result.corners) {
        steady.see(null, performance.now());
        emptySince ||= performance.now();
        if (performance.now() - emptySince >= 180) armed = true;
        // Most often the phone is too close and an edge is out of view.
        const unseen = performance.now() - lost > 2500;
        setFeedback({ tone: "idle", text: unseen ? "Move back to show all four edges" : `Place the ${name} inside the frame` });
        return;
      }
      emptySince = 0;
      lost = performance.now();
      if (!result.quality) {
        steady.see(null, performance.now());
        setFeedback({ tone: "warn", text: "Too dark or blurry. Add light and hold steady." });
        return;
      }
      if (!settings.autoCapture || paused) {
        steady.reset();
        setFeedback({ tone: "ready", text: `${name[0].toUpperCase()}${name.slice(1)} found. Tap to capture.` });
        return;
      }
      if (!armed) {
        setFeedback({ tone: "ready", text: "Place the next page, or tap to capture." });
        return;
      }
      setFeedback({ tone: "ready", text: "Hold still. Capturing…" });
      if (steady.see(result.corners, performance.now())) capture();
    }
    async function open() {
      const request = ++generation;
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error();
        const [width, height] = quality === "high" ? [3840, 2160] : [1920, 1080];
        const acquired = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: width }, height: { ideal: height } },
          audio: false,
        });
        if (stopped || request !== generation || document.hidden) {
          acquired.getTracks().forEach((item) => item.stop());
          return;
        }
        stream = acquired;
        element.srcObject = stream;
        await element.play();
        if (stopped || request !== generation || document.hidden) return;
        track.current = stream.getVideoTracks()[0] || null;
        setHasFlash(Boolean(track.current?.getCapabilities?.().torch));
        setSize([element.videoWidth, element.videoHeight]);
        setReady(true);
        interval = setInterval(check, 100);
      } catch (failure) {
        if (stopped || request !== generation) return;
        release();
        setFeedback({ tone: "error", text: failure?.name === "NotAllowedError"
          ? "Camera access is off. Allow it for FamilyKit in your browser settings, or add pages from Gallery."
          : "Camera unavailable. You can still add pages from Gallery." });
      }
    }
    function visibility() {
      if (document.hidden) {
        release();
        setReady(false);
        setCorners(null);
        setHasFlash(false);
        setFeedback({ tone: "idle", text: "Camera paused." });
      } else open();
    }
    // Turning the phone changes the picture's shape.
    const resized = () => { if (element.videoWidth) setSize([element.videoWidth, element.videoHeight]); };
    element.addEventListener("resize", resized);
    if (!document.hidden) open();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      stopped = true;
      release();
      element.removeEventListener("resize", resized);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [quality]);

  const outline = rect && corners?.map(([x, y]) => [rect.left + x * rect.width, rect.top + y * rect.height]);
  const { subject } = scanKinds[kind];
  const StatusIcon = feedback.tone === "ready" ? Check : feedback.tone === "idle" ? ScanLine : AlertTriangle;
  return <div className="fk-scan-camera">
    <ScannerHeader icon={pageCount ? "back" : "close"} label={pageCount ? "Back to scanned pages" : "Close scanner"} onBack={onClose}>
      <button type="button" className="fk-scan-flash" disabled={!hasFlash} onClick={() => onFlash(nextFlash[flash])}
        aria-label={hasFlash ? `Flash ${flashNames[flash]}. Turn ${flashNames[nextFlash[flash]]}` : "Flash is not available on this camera"}>
        {flash === "off" || !hasFlash ? <ZapOff size={17} aria-hidden="true" /> : <Zap size={17} aria-hidden="true" fill={flash === "on" ? "currentColor" : "none"} />}
        {hasFlash && flash === "auto" && <b aria-hidden="true">A</b>}
      </button>
    </ScannerHeader>
    <div ref={box} className="fk-scan-preview">
      <video ref={video} autoPlay playsInline muted style={rect ? { ...rect, filter: liveLook(look) } : { opacity: 0 }} />
      {ready && guide && !outline && <div className="fk-scan-guide" aria-hidden="true" style={guide}><i /><i /><i /><i /></div>}
      {ready && outline && <svg className="fk-scan-outline" aria-hidden="true">
        <polygon points={outline.map((point) => point.join(",")).join(" ")} />
        <path d={cornerMarks(outline)} />
      </svg>}
      {!ready && feedback.tone !== "error" && <span className="fk-scan-starting" aria-hidden="true"><Camera size={30} /></span>}
      {pageCount > 0 && <button type="button" className="fk-scan-count" onClick={onReview}>
        {replacing ? `Retaking page ${pageNumber}` : `${pageCount} ${pageCount === 1 ? "page" : "pages"} · Review`} <ChevronRight size={14} aria-hidden="true" />
      </button>}
      <div ref={controls} className="fk-scan-preview-bottom">
        <p className={`fk-scan-status is-${feedback.tone}`} role="status"><StatusIcon size={15} aria-hidden="true" /><span>{feedback.text}</span></p>
        <div className="fk-scan-kind" role="radiogroup" aria-label="What are you scanning?">
          {Object.entries(scanKinds).map(([key, shape]) =>
            <button key={key} type="button" role="radio" aria-checked={kind === key} onClick={() => onKind(key, true)}>{shape.label}</button>)}
        </div>
        {kind === "card" && <div className="fk-scan-card-note">
          <IdCard size={24} aria-hidden="true" />
          <p><strong>ID / Card Mode</strong>Scan Aadhaar, PAN, Driving Licence or any ID card.</p>
        </div>}
      </div>
    </div>
    <div className="fk-scan-controls">
      <button type="button" onClick={onGallery}><Image size={22} aria-hidden="true" />Gallery</button>
      <button type="button" onClick={onDocuments} aria-label="Multi: add pages from saved documents"><FileStack size={22} aria-hidden="true" />Multi</button>
      <button type="button" className="fk-scan-shutter" disabled={!ready || paused} onClick={capture} aria-label={`Capture ${subject}`}><span /></button>
      <button type="button" onClick={onAdjust}><SlidersHorizontal size={22} aria-hidden="true" />Adjustments</button>
      <button type="button" onClick={onSettings}><Settings size={22} aria-hidden="true" />Settings</button>
    </div>
  </div>;
}
