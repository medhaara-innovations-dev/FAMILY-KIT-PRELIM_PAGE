/*
 * Phone photos are made smaller on the device before they are uploaded. A 4–8 MB camera photo becomes a JPEG of
 * about 0.3–0.7 MB with its longest side at 2000 px, which is still sharp for reading and extraction. Pages joined
 * into one PDF use the smaller photos, so several pages fit the upload limit. When a photo or a set of pages is still
 * too big, the next, smaller step is tried.
 */
export const IMAGE_UPLOAD_LIMIT = 3_750_000;
export const PDF_UPLOAD_LIMIT = 10 * 1024 ** 2;
// A photo as picked, before it is made smaller.
export const PHOTO_PICK_LIMIT = 40 * 1024 ** 2;
// Pages (photos) in one document.
export const MAX_DOCUMENT_PAGES = 20;
// [longest side in px, JPEG quality], largest first.
export const PHOTO_STEPS = [[2000, 0.82], [1700, 0.74], [1400, 0.66]];
// A photo this small whose longest side is within the first step is uploaded as it is.
const KEEP_AS_IS = 1_000_000;

export class PhotoTooLarge extends Error {}

export const isPhotoName = (name) => /\.(jpe?g|png)$/i.test(name || "");

// The size of a picture drawn with its longest side at most `edge` (never enlarged).
export function fitWithin(width, height, edge) {
  const scale = Math.min(1, edge / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

// "IMG_2041.PNG" → "IMG_2041.jpg": the upload's type is read from its name.
export const jpegName = (name) => `${String(name || "Photo").replace(/\.(jpe?g|png)$/i, "")}.jpg`;

export const sizeText = (bytes) => bytes >= 1024 ** 2
  ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

async function decode(file) {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch (failure) {
    URL.revokeObjectURL(url);
    throw failure;
  }
  return { image, release: () => URL.revokeObjectURL(url) };
}

function encode(image, edge, quality) {
  const [width, height] = fitWithin(image.naturalWidth, image.naturalHeight, edge);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  // Transparent PNG areas become white paper instead of black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob((blob) => {
    canvas.width = 0;
    canvas.height = 0;
    resolve(blob);
  }, "image/jpeg", quality));
}

/**
 * A JPEG or PNG photo as a JPEG of at most `limit` bytes, its longest side at most 2000 px (smaller steps when still
 * too big). A small photo is kept as it is, and so is a photo that would not get any smaller.
 */
export async function compressPhoto(file, limit = IMAGE_UPLOAD_LIMIT, steps = PHOTO_STEPS) {
  const { image, release } = await decode(file);
  try {
    const longest = Math.max(image.naturalWidth, image.naturalHeight);
    if (file.size <= Math.min(KEEP_AS_IS, limit) && longest <= steps[0][0]) return file;
    for (const [edge, quality] of steps) {
      const blob = await encode(image, edge, quality);
      if (!blob || blob.size > limit) continue;
      if (blob.size >= file.size && file.size <= limit) return file;
      return new File([blob], jpegName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
    }
  } finally {
    release();
  }
  throw new PhotoTooLarge(`"${file.name}" is still over ${sizeText(limit)} after making it smaller. Crop it or choose another photo.`);
}

/**
 * Photos (in order) as one PDF of at most 10 MB, a page per photo. The photos go in as they are first; when the PDF is
 * too big, every photo is made smaller, step by step.
 */
export async function photosToPdf(files, name = "Scanned document.pdf") {
  const { PDFDocument } = await import("pdf-lib");
  for (let step = 0; step <= PHOTO_STEPS.length; step += 1) {
    const pdf = await PDFDocument.create();
    pdf.setSubject("FamilyKit captured images");
    for (const original of files) {
      const file = step ? await compressPhoto(original, IMAGE_UPLOAD_LIMIT, PHOTO_STEPS.slice(step - 1)) : original;
      const bytes = await file.arrayBuffer();
      const image = file.type === "image/png" || /\.png$/i.test(file.name) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      const size = image.scale(Math.min(1, 842 / Math.max(image.width, image.height)));
      pdf.addPage([size.width, size.height]).drawImage(image, size);
    }
    const bytes = await pdf.save();
    if (bytes.length <= PDF_UPLOAD_LIMIT) return new File([bytes], name, { type: "application/pdf" });
  }
  throw new Error(`These ${files.length} pages are still over the 10 MB limit after making them smaller. Remove some pages or upload them as two documents.`);
}
