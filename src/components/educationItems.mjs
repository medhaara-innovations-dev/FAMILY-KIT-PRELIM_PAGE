import { OPEN_DOCUMENT_UPLOAD } from "../api/documentsApi.js";
import { compactEducationTitle } from "./compactEducationTitle.mjs";

export const keyOf = (item) => item.documentId;
export const isCareer = (item) => /\b(resume|r?sum?|cv|curriculum vitae|offer letter|appointment letter|employment|experience letter|career)\b/i
  .test([item.subcategory, item.title, item.fileName].filter(Boolean).join(" ").replace(/[_-]+/g, " "));
export const nameOf = (item) => {
  const title = item.title || item.subcategory || item.fileName;
  return isCareer(item) || title === item.fileName ? title : compactEducationTitle(title);
};
export const formatOf = (item) => /pdf/i.test(item.mime || item.contentType || item.fileName) ? "PDF"
  : /image|\.(jpe?g|png)$/i.test(item.mime || item.contentType || item.fileName) ? "IMG" : "";
export const canReplace = (item) => item?.scanStatus === "READY" && !item.sharedSource;

/**
 * The name the upload dialog shows as "Replacing …": the name the screen shows for the document,
 * else its saved type or title; the uploaded file name only when nothing was saved.
 */
export function replacementName(item, name) {
  return [name, item.subcategory, item.documentType, item.title, item.fileName]
    .map((value) => typeof value === "string" ? value.trim() : "").find(Boolean) || "this document";
}

/** The replacement detail for OPEN_DOCUMENT_UPLOAD: which document, whose, and its FamilyKit name. */
export const replacementOf = (item, name) =>
  ({ documentId: item.documentId, memberId: item.memberId, fileName: item.fileName, name: replacementName(item, name) });

export function openReplacement(item, name) {
  window.dispatchEvent(new CustomEvent(OPEN_DOCUMENT_UPLOAD, { detail: { replacement: replacementOf(item, name) } }));
}

const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

/**
 * Card caption without the holder's name, which the screen already shows above the cards:
 * "VARANASI VENKATA SURYA ABHIRAM – Intermediate Consolidated MAY-2022 Marks Memo" → "Intermediate Marks Memo".
 */
export function shortName(item) {
  const title = nameOf(item) || "";
  const parts = title.match(/^(.+?)\s+[–—-]\s+(\S.*)$/u);
  const tidy = (text) => text
    .replace(new RegExp(`\\b(?:${MONTHS})\\.?[\\s,/-]*(?:19|20)\\d{2}\\b`, "gi"), "")
    .replace(/\b(?:19|20)\d{2}\b/g, "")
    .replace(/\bconsolidated\b/gi, "")
    .replace(/\s*[-–—,]\s*$/u, "")
    .replace(/\s{2,}/g, " ").trim();
  const holderFirst = parts && /^[\p{L}.' ]+$/u.test(parts[1]) && parts[1].trim().split(/\s+/).length > 1;
  const caption = holderFirst ? parts[2] : title;
  return tidy(caption) || caption;
}
