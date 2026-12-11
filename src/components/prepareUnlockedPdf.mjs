const uploadLimit = 10 * 1024 * 1024;
const renderProfiles = [[1800, 0.85], [1500, 0.76], [1200, 0.66]];

export class UnlockedPdfTooLarge extends Error {}

export async function prepareUnlockedPdf(pdf, original, isCancelled) {
  const { PDFDocument } = await import("pdf-lib");
  for (const [resolution, quality] of renderProfiles) {
    if (isCancelled()) return null;
    const copy = await renderCopy(pdf, PDFDocument, resolution, quality, isCancelled);
    if (isCancelled()) return null;
    if (copy) return new File([copy], original.name, { type: "application/pdf", lastModified: original.lastModified });
  }
  throw new UnlockedPdfTooLarge();
}

async function renderCopy(pdf, PDFDocument, resolution, quality, isCancelled) {
  const output = await PDFDocument.create();
  const canvas = document.createElement("canvas");
  let imageBytes = 0;
  try {
    for (let number = 1; number <= pdf.numPages; number += 1) {
      if (isCancelled()) return null;
      const page = await pdf.getPage(number);
      const originalSize = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: resolution / Math.max(originalSize.width, originalSize.height) });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      try {
        await page.render({ canvas, viewport }).promise;
        if (isCancelled()) return null;
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (!blob) throw new Error("Could not prepare page");
        imageBytes += blob.size;
        if (imageBytes >= uploadLimit) return null;
        const image = await output.embedJpg(await blob.arrayBuffer());
        output.addPage([originalSize.width, originalSize.height]).drawImage(image, {
          x: 0, y: 0, width: originalSize.width, height: originalSize.height,
        });
      } finally {
        page.cleanup();
      }
    }
    const bytes = await output.save();
    return bytes.length <= uploadLimit ? bytes : null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
