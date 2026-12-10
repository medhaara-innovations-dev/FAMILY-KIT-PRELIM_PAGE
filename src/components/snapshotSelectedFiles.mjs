import { sanitizePdfBytes } from "./sanitizePdfBytes.mjs";
import { damagedDocumentAlert } from "./damagedDocumentMessage.mjs";

export async function snapshotSelectedFiles(files) {
  const copies = [];
  for (const file of files) {
    let bytes;
    try {
      bytes = await file.arrayBuffer();
      if (bytes.byteLength !== file.size) throw new Error("File size changed");
    } catch {
      throw new Error(`Could not read "${file.name}". Choose the file again, or select a fresh copy from Downloads.`);
    }
    const pdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    const image = /\.(jpe?g|png)$/i.test(file.name);
    try {
      if (!bytes.byteLength) throw new Error("Empty document");
      const content = pdf ? sanitizePdfBytes(new Uint8Array(bytes)) : bytes;
      const copy = new File([content], file.name, { type: pdf ? "application/pdf" : file.type, lastModified: file.lastModified });
      if (image) {
        const url = URL.createObjectURL(copy);
        try {
          const preview = new Image();
          preview.src = url;
          await preview.decode();
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      copies.push(copy);
    } catch {
      throw new Error(damagedDocumentAlert(file));
    }
  }
  return copies;
}
