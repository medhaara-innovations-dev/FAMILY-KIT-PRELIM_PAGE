import { saveDocumentFile } from "../api/documentsApi.js";
import { sharedDocumentActionUrl } from "../api/familyConnectionsApi.js";

/*
 * Download for every FamilyKit document. The signed storage links send files as
 * "application/octet-stream" with no name, so phones could not tell a PDF from a
 * photo ("Open with" listed unrelated apps). The file is fetched first, its real
 * type read from its first bytes, and it is saved as "<FamilyKit name>.pdf|.jpg|.png".
 * Android and desktop save it to Downloads. iPhone and iPad open the share sheet
 * (Save Image puts photos in Photos, Save to Files keeps PDFs), because Safari and
 * home-screen apps cannot save straight to Photos; if the tap has expired by the
 * time the file arrives, the file is kept for a minute and the next tap opens it.
 */

const READY_MS = 60_000;
const ready = new Map(); // key -> { file, expires }

export class DownloadReadyError extends Error {
  constructor() { super("The file is ready. Tap Download again."); this.name = "DownloadReadyError"; }
}

export function isAppleMobile() {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent || "")
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

const TYPES = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic" };

/** The file's real type from its first bytes: ["application/pdf", "pdf"], or null when unknown. */
export function sniffType(bytes) {
  const b = bytes;
  if (b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return [TYPES.pdf, "pdf"];
  if (b.length >= 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return [TYPES.jpg, "jpg"];
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return [TYPES.png, "png"];
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46
    && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return [TYPES.webp, "webp"];
  return null;
}

function hintedType(mime, fileName) {
  const ext = String(fileName || "").toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1];
  if (ext && TYPES[ext]) return [TYPES[ext], ext === "jpeg" ? "jpg" : ext];
  const fromMime = Object.entries(TYPES).find(([, type]) => type === mime);
  return fromMime ? [fromMime[1], fromMime[0] === "jpeg" ? "jpg" : fromMime[0]] : null;
}

/** "Sale Deed" + pdf -> "Sale Deed.pdf"; characters phones reject in file names are dropped. */
export function downloadName(name, fileName, ext) {
  const clean = (value) => String(value || "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
  const base = (clean(name) || clean(fileName).replace(/\.[a-z0-9]{2,5}$/i, "") || "FamilyKit document")
    .replace(/\.(pdf|jpe?g|png|webp|heic)$/i, "").slice(0, 80).trim();
  return ext ? `${base}.${ext}` : base;
}

/** A File named after the document, with its real type. */
export async function typedFile(blob, name, fileName, mime) {
  const [type, ext] = sniffType(new Uint8Array(await blob.slice(0, 12).arrayBuffer()))
    || hintedType(mime, fileName) || [blob.type && blob.type !== "application/octet-stream" ? blob.type : "", ""];
  return new File([blob], downloadName(name, fileName, ext), type ? { type } : {});
}

function cached(key) {
  const entry = ready.get(key);
  if (entry && entry.expires > Date.now()) return entry.file;
  ready.delete(key);
  return null;
}

/**
 * The download entry for a saved document: its key, FamilyKit name and how to get its
 * signed link (documents shared with the viewer ask the sharing service).
 */
export const originalEntry = (item, name, originalUrl) => ({
  key: item.documentId || item.fileName, name, fileName: item.fileName, mime: item.mime || item.contentType,
  url: () => item.sharedSource ? sharedDocumentActionUrl(item.sharedSource, "download") : originalUrl(item),
});

async function fetchFile(entry) {
  if (entry.file) return typedFile(entry.file, entry.name, entry.fileName || entry.file.name, entry.mime || entry.file.type);
  const response = await fetch(await entry.url(), { cache: "no-store" }).catch(() => null);
  if (!response?.ok) {
    throw new Error(response?.status === 403
      ? "Storage denied this download. Try again, or ask the owner to check your access."
      : "Could not download the document. Please try again.");
  }
  return typedFile(await response.blob(), entry.name, entry.fileName, entry.mime);
}

/** Two documents with the same name in one download get "Name (2).pdf". */
export function uniqueNames(files) {
  const seen = new Map();
  return files.map((file) => {
    const count = (seen.get(file.name) || 0) + 1;
    seen.set(file.name, count);
    if (count === 1) return file;
    const renamed = file.name.replace(/(\.[a-z0-9]+)?$/i, (ext) => ` (${count})${ext}`);
    return new File([file], renamed, { type: file.type });
  });
}

/**
 * Downloads documents. entries: [{ key, name, fileName, mime, url: async () => signedUrl }] or
 * [{ key, name, file }] for files already in memory. Throws DownloadReadyError when an iPhone
 * needs one more tap to open the share sheet.
 */
export async function downloadOriginals(entries) {
  const list = entries.filter(Boolean);
  if (!list.length) return;
  const apple = isAppleMobile() && typeof navigator.share === "function";
  // Files from an earlier tap are used straight away, so the share sheet opens within this tap.
  let files = list.map(({ key }) => cached(key));
  if (files.some((file) => !file)) {
    files = await Promise.all(list.map((entry, index) => files[index] || fetchFile(entry)));
    list.forEach(({ key }, index) => ready.set(key, { file: files[index], expires: Date.now() + READY_MS }));
  }
  files = uniqueNames(files);
  if (apple && navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files });
    } catch (cause) {
      if (cause?.name === "NotAllowedError") throw new DownloadReadyError();
      if (cause?.name !== "AbortError") throw cause;
      return;
    }
    list.forEach(({ key }) => ready.delete(key));
    return;
  }
  for (const [index, file] of files.entries()) {
    if (index) await new Promise((resolve) => setTimeout(resolve, 250));
    saveDocumentFile(file, file.name);
  }
  list.forEach(({ key }) => ready.delete(key));
}
