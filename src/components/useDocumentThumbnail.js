import { useEffect, useState } from "react";
import { inkRatio, INK_PAGES, MIN_INK, PAGE_TEXT, TEXT_PAGES } from "./thumbnailPagePick.mjs";

// The page each document's thumbnail settled on, kept only while the app is open.
const chosenPages = new Map();

/**
 * pagePick (with firstPageOnly): "blank", "tax" or "bank" shows a PDF's first page with content, or its key page
 * (thumbnailPagePick.mjs), instead of page 1; a number shows that page (e.g. a medical bundle's part).
 */
export default function useDocumentThumbnail(item, originalUrl, tile, firstPageOnly = false, pagePick = null) {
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
        const renderPage = async (index) => {
          const page = await pdf.getPage(index);
          const dimensions = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(1, 600 / Math.max(dimensions.width, dimensions.height)) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          await page.render({ canvas, viewport }).promise;
          page.cleanup();
          return canvas;
        };
        const keep = async (canvas) => {
          const image = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
          if (!image || controller.signal.aborted) return false;
          urls.push(URL.createObjectURL(image));
          return true;
        };
        if (firstPageOnly && pagePick && count > 1) {
          // The key page by its text (PDFs that have text), else the first page with content.
          const key = `${id}:${item.updatedAt || ""}:${pagePick}`;
          let index = typeof pagePick === "number" ? Math.min(Math.max(1, Math.round(pagePick)), count) : chosenPages.get(key) || 0;
          for (let number = 1; !index && PAGE_TEXT[pagePick] && number <= Math.min(count, TEXT_PAGES); number += 1) {
            if (controller.signal.aborted) return;
            const page = await pdf.getPage(number);
            const content = await page.getTextContent().catch(() => ({ items: [] }));
            page.cleanup();
            if (PAGE_TEXT[pagePick].test(content.items.map(({ str }) => str).join(" "))) index = number;
          }
          let canvas = null;
          if (index) canvas = await renderPage(index);
          else {
            let best = null;
            for (let number = 1; number <= Math.min(count, INK_PAGES); number += 1) {
              if (controller.signal.aborted) return;
              const page = await renderPage(number);
              const ink = inkRatio(page.getContext("2d").getImageData(0, 0, page.width, page.height).data, page.width, page.height);
              if (!best || ink > best.ink) best = { number, canvas: page, ink };
              if (ink >= MIN_INK) break;
            }
            index = best.number;
            canvas = best.canvas;
          }
          chosenPages.set(key, index);
          if (controller.signal.aborted || !(await keep(canvas))) return;
        } else {
          for (let index = 1; index <= (imageBundle && !firstPageOnly ? count : 1); index += 1) {
            if (controller.signal.aborted) return;
            if (!(await keep(await renderPage(index)))) return;
          }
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
  }, [id, firstPageOnly, pagePick, mime, contentType, fileName, item.updatedAt]);
  return preview;
}
