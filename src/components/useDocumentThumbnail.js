import { useEffect, useState } from "react";

export default function useDocumentThumbnail(item, originalUrl, tile, firstPageOnly = false) {
  const [preview, setPreview] = useState(null);
  const id = item.documentId;
  const { mime, contentType, fileName } = item;
  useEffect(() => {
    const controller = new AbortController();
    const urls = [];
    let task;
    async function load() {
      const imageTypes = ["jpeg", "png", "webp", "gif", "avif", "bmp", "heic", "heif", "tiff"];
      const extension = fileName?.split(".").pop()?.toLowerCase();
      const imageExtension = { jpg: "jpeg", tif: "tiff" }[extension] || extension;
      const types = [mime, contentType].map((value) => value?.split(";")[0].trim().toLowerCase());
      const isImage = (type) => imageTypes.some((name) => type === `image/${name}`);
      const imageType = types.find(isImage) || (imageTypes.includes(imageExtension) ? `image/${imageExtension}` : "");
      const expectedPdf = types.includes("application/pdf") || extension === "pdf";
      const signedUrl = await originalUrl(item);
      if (controller.signal.aborted) return;
      const result = await fetch(signedUrl, { signal: controller.signal, cache: "no-store" }).catch((error) => {
        if (!(error instanceof TypeError) || !imageType || expectedPdf || controller.signal.aborted) throw error;
        // A cross-origin image can display directly when the browser blocks reading its bytes.
        return null;
      });
      if (!result) {
        if (!controller.signal.aborted) setPreview({ urls: [signedUrl], count: 1 });
        return;
      }
      if (!result.ok) throw new Error("Could not load document preview.");
      let blob = await result.blob();
      let count = 1;
      const bytes = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
      const hasPdfHeader = String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-";
      if (expectedPdf || blob.type === "application/pdf" || hasPdfHeader) {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
        const data = await blob.arrayBuffer();
        if (controller.signal.aborted) return;
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        task = pdfjs.getDocument({ data, isEvalSupported: false });
        const pdf = await task.promise;
        count = pdf.numPages;
        const { info } = await pdf.getMetadata().catch(() => ({}));
        const imageBundle = info?.Subject === "FamilyKit captured images" ||
          (fileName === "Scanned document.pdf" && /pdf-lib/i.test(info?.Producer || ""));
        for (let index = 1; index <= (imageBundle && !firstPageOnly ? count : 1); index += 1) {
          if (controller.signal.aborted) return;
          const page = await pdf.getPage(index);
          const dimensions = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(1, 600 / Math.max(dimensions.width, dimensions.height)) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await page.render({ canvas, viewport }).promise;
          const image = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
          page.cleanup();
          if (!image || controller.signal.aborted) return;
          urls.push(URL.createObjectURL(image));
        }
        if (!controller.signal.aborted) setPreview({ urls: [...urls], count });
        return;
      }
      if (!isImage(blob.type)) {
        const detectedImage = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? "image/jpeg"
          : String.fromCharCode(...bytes) === "\x89PNG\r\n\x1a\n" ? "image/png" : imageType;
        if (!detectedImage) throw new Error("Unsupported preview format.");
        blob = new Blob([blob], { type: detectedImage });
      }
      if (controller.signal.aborted) return;
      urls.push(URL.createObjectURL(blob));
      setPreview({ urls: [...urls], count });
    }
    const start = () => load().catch(() => {
      if (!controller.signal.aborted) setPreview({ urls: [], failed: true });
    }).finally(() => task?.destroy().catch(() => {}));
    const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { observer.disconnect(); start(); }
    }) : null;
    if (observer) observer.observe(tile.current);
    else start();
    return () => {
      observer?.disconnect();
      controller.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [id, firstPageOnly, mime, contentType, fileName, item.updatedAt]);
  return preview;
}
