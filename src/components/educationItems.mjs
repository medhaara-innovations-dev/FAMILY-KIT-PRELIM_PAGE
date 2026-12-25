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

export function openReplacement(item) {
  window.dispatchEvent(new CustomEvent(OPEN_DOCUMENT_UPLOAD, { detail: {
    replacement: { documentId: item.documentId, memberId: item.memberId, fileName: item.fileName },
  } }));
}

const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";

/** Card caption: "VARANASI VENKATA SURYA ABHIRAM – Intermediate Consolidated MAY-2022 Marks Memo" → "VVS ABHIRAM Intermediate Marks Memo". */
export function shortName(item) {
  const title = nameOf(item) || "";
  const parts = title.match(/^(.+?)\s+[–—-]\s+(\S.*)$/u);
  const tidy = (text) => text
    .replace(new RegExp(`\\b(?:${MONTHS})\\.?[\\s,/-]*(?:19|20)\\d{2}\\b`, "gi"), "")
    .replace(/\b(?:19|20)\d{2}\b/g, "")
    .replace(/\bconsolidated\b/gi, "")
    .replace(/\s*[-–—,]\s*$/u, "")
    .replace(/\s{2,}/g, " ").trim();
  if (!parts) return tidy(title) || title;
  const words = parts[1].trim().split(/\s+/);
  const person = /^[\p{L}.' ]+$/u.test(parts[1]) && words.length > 1
    ? `${words.slice(0, -1).map((word) => word.replace(/[^\p{L}]/gu, "")[0] || "").join("").toUpperCase()} ${words.at(-1)}`
    : parts[1].trim();
  return `${person} ${tidy(parts[2]) || parts[2]}`.trim();
}
