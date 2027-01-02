/*
 * Scanner preferences and the sizes of the camera screen. Preferences belong to this phone (localStorage); no scanned
 * page or document detail is ever kept there.
 */
const KEY = "familykit.scanner.settings";

export const settingChoices = {
  filter: ["color", "gray", "bw"],
  quality: ["standard", "high"],
  documentType: ["auto", "document", "card"],
  format: ["image", "pdf"],
  flash: ["auto", "on", "off"],
};
export const defaultSettings = {
  autoCapture: true, edges: true, enhance: true, filter: "color", quality: "standard", documentType: "auto", format: "image", flash: "auto",
};

export function cleanSettings(saved) {
  const result = { ...defaultSettings };
  for (const key of Object.keys(result)) {
    const value = saved?.[key];
    if (settingChoices[key] ? settingChoices[key].includes(value) : typeof value === "boolean") result[key] = value;
  }
  return result;
}

export function readSettings() {
  try { return cleanSettings(JSON.parse(localStorage.getItem(KEY))); } catch { return { ...defaultSettings }; }
}

export function saveSettings(settings) {
  // Without storage (private window), the choices last until the scanner closes.
  try { localStorage.setItem(KEY, JSON.stringify(cleanSettings(settings))); } catch { /* not kept */ }
}

export const filterNames = { color: "Colour", gray: "Grayscale", bw: "Black & White" };

// Longest side of a finished page, in px.
export const qualityEdge = { standard: 2000, high: 3200 };

export const scanKinds = {
  document: { label: "Document", subject: "document", ratio: 1 / 1.414 },
  card: { label: "ID / Card", subject: "card", ratio: 1.586 },
};

// Bank-card shape (1.586), with room for a tilted phone. A4 paper is 1.414.
export const looksLikeCard = (ratio) => ratio >= 1.48 && ratio <= 1.75;

// Which outlines count, by what is being scanned. Cards and long receipts fill less of the picture than a sheet of paper.
export const accepts = {
  document: (area, ratio) => area >= 0.14 || (area >= 0.07 && ratio >= 2.2),
  card: (area, ratio) => area >= 0.05 && ratio >= 1.3 && ratio <= 1.95,
  auto: (area, ratio) => area >= 0.14 || (area >= 0.07 && ratio >= 2.2) || (area >= 0.05 && looksLikeCard(ratio)),
};

/**
 * Where the camera picture goes in its box, in px, never stretched. It fills the box and the overflow is cut off,
 * unless that would hide over a third of the picture (a wide webcam in a tall box): then all of it is shown.
 */
export function videoRect(videoWidth, videoHeight, boxWidth, boxHeight) {
  const fill = Math.max(boxWidth / videoWidth, boxHeight / videoHeight);
  const visible = (boxWidth * boxHeight) / (videoWidth * fill * videoHeight * fill);
  const scale = visible < 0.65 ? Math.min(boxWidth / videoWidth, boxHeight / videoHeight) : fill;
  const width = videoWidth * scale;
  const height = videoHeight * scale;
  return { left: (boxWidth - width) / 2, top: (boxHeight - height) / 2, width, height };
}

// The guide frame in px: as large as fits in the visible picture, above the controls at the bottom of the box.
export function guideRect(kind, video, boxWidth, boxHeight, reserved = 0) {
  const { ratio } = scanKinds[kind] || scanKinds.document;
  const left = Math.max(0, video.left);
  const top = Math.max(0, video.top);
  const right = Math.min(boxWidth, video.left + video.width);
  const bottom = Math.max(top + 40, Math.min(boxHeight - reserved, video.top + video.height));
  const width = Math.min((right - left) * 0.88, (bottom - top) * 0.92 * ratio);
  const height = width / ratio;
  return { left: (left + right - width) / 2, top: (top + bottom - height) / 2, width, height };
}

// The guide frame as corners of the camera picture (0 to 1), for a capture without a detected edge.
export function guideCorners(guide, video) {
  const x = (value) => Math.max(0, Math.min(1, (value - video.left) / video.width));
  const y = (value) => Math.max(0, Math.min(1, (value - video.top) / video.height));
  const [l, t, r, b] = [x(guide.left), y(guide.top), x(guide.left + guide.width), y(guide.top + guide.height)];
  return [[l, t], [r, t], [r, b], [l, b]];
}

// An L at each corner that follows the document's own edges, as SVG path data. Points are in px.
export function cornerMarks(points, length = 17) {
  const toward = (from, to) => {
    const span = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const step = Math.min(length, span / 3) / span;
    return [from[0] + (to[0] - from[0]) * step, from[1] + (to[1] - from[1]) * step];
  };
  return points.map((point, index) => {
    const before = toward(point, points[(index + 3) % 4]);
    const after = toward(point, points[(index + 1) % 4]);
    return `M${before.join(" ")}L${point.join(" ")}L${after.join(" ")}`;
  }).join("");
}

// Adds pages in order, leaving out ones already in the scan (same content) and ones over the page limit.
export function addPages(pages, incoming, limit) {
  const known = new Set(pages.map((page) => page.key).filter(Boolean));
  const added = [];
  let repeated = 0;
  let over = 0;
  for (const page of incoming) {
    if (page.key && known.has(page.key)) { repeated += 1; continue; }
    if (pages.length + added.length >= limit) { over += 1; continue; }
    if (page.key) known.add(page.key);
    added.push(page);
  }
  return { pages: [...pages, ...added], added: added.length, repeated, over };
}

export function movePage(pages, from, to) {
  if (to < 0 || to >= pages.length || from === to) return pages;
  const items = [...pages];
  items.splice(to, 0, ...items.splice(from, 1));
  return items;
}
