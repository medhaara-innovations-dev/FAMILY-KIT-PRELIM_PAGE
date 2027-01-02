import { analyzeFrame, flatten, fullFrame, sampleFrame } from "./smartScanImage.js";
import { accepts, looksLikeCard, qualityEdge } from "./scannerSettings.mjs";
import { enhancePage } from "./enhancePage.mjs";
import { PHOTO_PICK_LIMIT, sizeText } from "./photoCompression.mjs";

/*
 * A scanned page keeps its original file untouched, plus a small copy for the screen. Crop, rotation and colours are
 * only notes on the page; they are applied to the original when the document is finished.
 */
export const baseLook = { brightness: 0, contrast: 0 };
const PREVIEW_EDGE = 1200;

export const toBlob = (canvas, quality) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not prepare the scanned page.")), "image/jpeg", quality);
});

export function canvasFor(source, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  // Transparent areas become white paper instead of black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function within(source, width, height, edge) {
  const scale = Math.min(1, edge / Math.max(width, height));
  return canvasFor(source, width * scale, height * scale);
}

async function openImage(file, edge) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return within(image, image.naturalWidth, image.naturalHeight, edge);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function contentKey(file) {
  // Hashing needs HTTPS (or localhost); without it, repeated photos are not recognised.
  if (!crypto.subtle) return "";
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The document's edges in a still picture, or the whole picture when there is no clear paper on a different background.
export function stillCorners(preview, documentType = "auto") {
  const sample = within(preview, preview.width, preview.height, 320);
  const result = analyzeFrame(sampleFrame(sample), { accept: accepts[documentType], paper: true });
  return { corners: result.corners || fullFrame, found: Boolean(result.corners), ratio: result.ratio };
}

const shapeOf = ({ width, height }) => Math.max(width, height) / Math.min(width, height);

// startLook is what Reset goes back to.
function newPage(details, { brightness, contrast, filter, enhance }) {
  const startLook = { brightness, contrast, filter, enhance };
  return { id: crypto.getRandomValues(new Uint32Array(2)).join("-"), rotation: 0, ...details, ...startLook, startLook };
}

export function cameraPage(frame, corners, kind, look) {
  // Browsers save pictures as low-priority work, which can take seconds on a busy phone. The page is shown at once and
  // finishPage waits for its file.
  const file = toBlob(frame, 0.95);
  file.catch(() => {});
  return newPage({ file, key: "", kind, preview: within(frame, frame.width, frame.height, PREVIEW_EDGE), corners, autoCorners: corners }, look);
}

export async function photoPage(file, settings) {
  const name = file.name ? `"${file.name}"` : "This photo";
  if (file.size > PHOTO_PICK_LIMIT) throw new Error(`${name} is ${sizeText(file.size)}. Choose photos up to ${sizeText(PHOTO_PICK_LIMIT)} each.`);
  let preview;
  try {
    preview = await openImage(file, PREVIEW_EDGE);
  } catch {
    throw new Error(`${name} could not be opened. Choose a JPG or PNG photo.`);
  }
  const still = settings.edges ? stillCorners(preview, settings.documentType) : { corners: fullFrame };
  const kind = settings.documentType !== "auto" ? settings.documentType
    : looksLikeCard(still.found ? still.ratio : shapeOf(preview)) ? "card" : "document";
  return newPage({ file, key: await contentKey(file), kind, preview, corners: still.corners, autoCorners: still.corners }, { ...baseLook, filter: settings.filter, enhance: settings.enhance });
}

// A page copied from a saved document: already cropped, so it is used whole.
export async function savedPage(file, key, settings) {
  const preview = await openImage(file, PREVIEW_EDGE);
  return newPage({ file, key, kind: looksLikeCard(shapeOf(preview)) ? "card" : "document", preview, corners: fullFrame,
    autoCorners: fullFrame }, { ...baseLook, filter: settings.filter, enhance: false });
}

/**
 * The pages of a saved document as pictures. The saved document itself is only read.
 */
export async function readSavedPages(url, { signal, limit }) {
  const response = await fetch(url, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("The document could not be opened. Try again.");
  const blob = await response.blob();
  const head = String.fromCharCode(...new Uint8Array(await blob.slice(0, 5).arrayBuffer()));
  if (head !== "%PDF-") return { files: [blob], total: 1 };
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false });
  try {
    const pdf = await task.promise;
    const files = [];
    for (let number = 1; number <= Math.min(limit, pdf.numPages); number += 1) {
      signal.throwIfAborted();
      const page = await pdf.getPage(number);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: qualityEdge.standard / Math.max(size.width, size.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      files.push(await toBlob(canvas, 0.92));
      canvas.width = 0;
      page.cleanup();
    }
    return { files, total: pdf.numPages };
  } catch (failure) {
    if (failure.name === "PasswordException") throw new Error("This document needs a password, so its pages cannot be added here.");
    throw failure;
  } finally {
    task.destroy().catch(() => {});
  }
}

// Each pixel compared with the paper around it, so shadows turn white and the writing stays black.
function blackAndWhite(data, width, height, brightness, contrast) {
  const gray = new Float32Array(width * height);
  const sums = new Float64Array((width + 1) * (height + 1));
  const stride = width + 1;
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      gray[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
      row += gray[i];
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
    }
  }
  // Paper is never taken as much darker than the brightest parts, so photos and solid dark areas stay dark.
  const levels = new Uint32Array(256);
  for (const value of gray) levels[Math.round(value)]++;
  let white = 255;
  for (let seen = levels[255]; white > 0 && seen < gray.length * 0.1; seen += levels[white]) white--;
  const darkest = white * 0.6;
  const reach = Math.max(4, Math.round(Math.max(width, height) / 32));
  const steep = 6 * contrast;
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - reach), bottom = Math.min(height, y + reach + 1);
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - reach), right = Math.min(width, x + reach + 1);
      const around = (sums[bottom * stride + right] - sums[top * stride + right] - sums[bottom * stride + left] + sums[top * stride + left])
        / ((bottom - top) * (right - left));
      const i = y * width + x;
      const value = (gray[i] / Math.max(darkest, around, 1) - 0.8 + brightness / 200) * steep * 255 + 90;
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = value;
    }
  }
}

// The cropped page, cleaned up when the page asks for it.
export function straighten(source, { corners, enhance, kind }) {
  const flat = flatten(source, corners);
  if (enhance) {
    const context = flat.getContext("2d");
    const image = context.getImageData(0, 0, flat.width, flat.height);
    enhancePage(image, kind);
    context.putImageData(image, 0, 0);
  }
  return flat;
}

export function renderPage(page, flattened) {
  const canvas = document.createElement("canvas");
  const sideways = page.rotation % 180 !== 0;
  canvas.width = sideways ? flattened.height : flattened.width;
  canvas.height = sideways ? flattened.width : flattened.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(page.rotation * Math.PI / 180);
  context.drawImage(flattened, -flattened.width / 2, -flattened.height / 2);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  const contrast = 1 + page.contrast / 100;
  if (page.filter === "bw") {
    blackAndWhite(data, canvas.width, canvas.height, page.brightness, contrast);
    context.putImageData(image, 0, 0);
    return canvas;
  }
  if (page.filter === "color" && !page.contrast && !page.brightness) return canvas;
  for (let i = 0; i < data.length; i += 4) {
    const gray = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    for (let p = i; p < i + 3; p++) data[p] = ((page.filter === "gray" ? gray : data[p]) - 128) * contrast + 128 + page.brightness;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

// The finished page, made from its original.
export async function finishPage(page, quality) {
  const source = await openImage(await page.file, qualityEdge[quality] || qualityEdge.standard);
  const canvas = renderPage(page, straighten(source, page));
  const blob = await toBlob(canvas, 0.94);
  source.width = 0;
  canvas.width = 0;
  return blob;
}
