import { useEffect, useState } from "react";

export default function useDocumentThumbnail(item, originalUrl, tile, firstPageOnly = false) {
  const [preview, setPreview] = useState(null);
  const id = item.documentId;
  useEffect(() => {
    const controller = new AbortController();
    const urls = [];
    let task;
    async function load() {
      const mime = item.mime || item.contentType;
      if (mime && !["application/pdf", "image/jpeg", "image/png"].includes(mime)) return;
      const result = await fetch(await originalUrl(item), { signal: controller.signal, cache: "no-store" });
      if (!result.ok) return;
      let blob = await result.blob();
      let count = 1;
      if (mime === "application/pdf" || /\.pdf$/i.test(item.fileName)) {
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
          (item.fileName === "Scanned document.pdf" && /pdf-lib/i.test(info?.Producer || ""));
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
      if (mime) blob = new Blob([blob], { type: mime });
      if (controller.signal.aborted) return;
      urls.push(URL.createObjectURL(blob));
      setPreview({ urls: [...urls], count });
    }
    const start = () => load().catch(() => {}).finally(() => task?.destroy().catch(() => {}));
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
  }, [id, firstPageOnly]);
  return preview;
}
