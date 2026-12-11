const uploadLimit = 10 * 1024 * 1024;

export async function prepareUnlockedPdf(pdf, original, isCancelled) {
  const { PDFDocument } = await import("pdf-lib");
  const output = await PDFDocument.create();
  const canvas = document.createElement("canvas");
  let imageBytes = 0;
  try {
    for (let number = 1; number <= pdf.numPages; number += 1) {
      if (isCancelled()) return null;
      const page = await pdf.getPage(number);
      const originalSize = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 1800 / Math.max(originalSize.width, originalSize.height) });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      try {
        await page.render({ canvas, viewport }).promise;
        if (isCancelled()) return null;
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
        if (!blob) throw new Error("Could not prepare page");
        imageBytes += blob.size;
        if (imageBytes >= uploadLimit) throw new Error("Upload limit exceeded");
        const image = await output.embedJpg(await blob.arrayBuffer());
        output.addPage([originalSize.width, originalSize.height]).drawImage(image, {
          x: 0, y: 0, width: originalSize.width, height: originalSize.height,
        });
      } finally {
        page.cleanup();
      }
    }
    const bytes = await output.save();
    if (bytes.length > uploadLimit) throw new Error("Upload limit exceeded");
    return new File([bytes], original.name, { type: "application/pdf", lastModified: original.lastModified });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
