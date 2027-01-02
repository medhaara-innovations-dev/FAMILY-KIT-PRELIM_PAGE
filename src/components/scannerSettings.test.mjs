import test from "node:test";
import assert from "node:assert/strict";
import { accepts, addPages, cleanSettings, defaultSettings, guideCorners, guideRect, movePage, videoRect } from "./scannerSettings.mjs";
import { analyzeFrame, steadyWatch, validCorners } from "./smartScanImage.js";

test("unknown or damaged saved preferences fall back to the defaults", () => {
  assert.deepEqual(cleanSettings(null), defaultSettings);
  assert.equal(cleanSettings({ enhance: false }).enhance, false);
  assert.deepEqual(cleanSettings({ autoCapture: "no", filter: "sepia", quality: "high", extra: 1 }), { ...defaultSettings, quality: "high" });
});

test("the camera picture fills its box without being stretched", () => {
  for (const [vw, vh, bw, bh] of [[1080, 1920, 350, 568], [1920, 1080, 350, 568], [1080, 1920, 350, 400], [1080, 1920, 312, 420]]) {
    const rect = videoRect(vw, vh, bw, bh);
    assert.ok(Math.abs(rect.width / rect.height - vw / vh) < 1e-9);
  }
  const tall = videoRect(1080, 1920, 350, 568);
  assert.ok(tall.width >= 350 - 1e-9 && tall.height >= 568);
  const webcam = videoRect(1920, 1080, 350, 568);
  assert.ok(webcam.width <= 350 + 1e-9 && webcam.height < 568, "a wide webcam is shown whole");
});

test("the guide stays in the visible picture, above the controls, in the shape of the document", () => {
  for (const kind of ["document", "card"]) {
    const video = videoRect(1080, 1920, 350, 568);
    const guide = guideRect(kind, video, 350, 568, 120);
    assert.ok(guide.left >= 0 && guide.left + guide.width <= 350 && guide.top >= 0 && guide.top + guide.height <= 448);
    assert.ok(Math.abs(guide.width / guide.height - (kind === "card" ? 1.586 : 1 / 1.414)) < 1e-9);
    const corners = guideCorners(guide, video);
    assert.ok(corners.flat().every((value) => value >= 0 && value <= 1) && validCorners(corners));
  }
});

// A picture with filled rectangles [left, top, right, bottom, grey], with a little texture so it is not "blurry".
function picture(width, height, back, ...shapes) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let value = back;
    for (const [l, t, r, b, grey] of shapes) if (x >= l && x < r && y >= t && y < b) value = grey;
    data.fill(value + ((x * 7 + y * 13) % 5) * 3, (y * width + x) * 4, (y * width + x) * 4 + 3);
  }
  return { data, width, height };
}

test("document and card modes look for different outlines", () => {
  const card = picture(180, 320, 60, [40, 130, 140, 193, 210]);
  assert.ok(analyzeFrame(card, { accept: accepts.card }).corners, "a card is found in card mode");
  assert.ok(analyzeFrame(card, { accept: accepts.auto }).corners, "and in auto detect");
  assert.equal(analyzeFrame(card, { accept: accepts.document }).corners, null, "but is too small for a document");
  const paper = picture(180, 320, 60, [20, 60, 160, 258, 210]);
  assert.ok(analyzeFrame(paper, { accept: accepts.document }).corners);
  const square = picture(180, 320, 60, [30, 100, 150, 220, 210]);
  assert.equal(analyzeFrame(square, { accept: accepts.card }).corners, null, "a square is not a card");
});

test("a frame printed on a full-page photo is not taken for the page edge", () => {
  const printed = picture(180, 320, 235, [20, 40, 160, 280, 40], [23, 43, 157, 277, 235]);
  assert.ok(analyzeFrame(printed).corners, "without the check it would be");
  assert.equal(analyzeFrame(printed, { paper: true }).corners, null);
  assert.ok(analyzeFrame(picture(180, 320, 60, [20, 60, 160, 258, 210]), { paper: true }).corners);
});

test("pages keep their order, and repeated or extra ones are left out", () => {
  const first = [{ id: 1, key: "a" }, { id: 2, key: "" }];
  const result = addPages(first, [{ id: 3, key: "b" }, { id: 4, key: "a" }, { id: 5, key: "b" }, { id: 6, key: "" }, { id: 7, key: "c" }], 4);
  assert.deepEqual(result.pages.map(({ id }) => id), [1, 2, 3, 6]);
  assert.deepEqual([result.added, result.repeated, result.over], [2, 2, 1]);
  assert.equal(first.length, 2);
  assert.deepEqual(movePage([1, 2, 3], 2, 0), [3, 1, 2]);
  assert.deepEqual(movePage([1, 2, 3], 0, -1), [1, 2, 3]);
});

test("rounded, tilted and slanted outlines keep their real corners", () => {
  const [width, height] = [180, 320];
  const shape = (inside) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      data.fill((inside(x, y) ? 210 : 60) + ((x * 7 + y * 13) % 5) * 3, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
    return { data, width, height };
  };
  const near = (found, wanted) => found.every(([x, y], i) => Math.hypot(x * width - wanted[i][0], y * height - wanted[i][1]) < 4);
  // An ID card: 140 x 88 with rounded corners, straight and turned 4 degrees.
  for (const angle of [0, 0.07, -0.07]) {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const card = analyzeFrame(shape((x, y) => {
      const [u, v] = [(x - 90) * cos + (y - 160) * sin, (y - 160) * cos - (x - 90) * sin];
      const [dx, dy] = [Math.max(0, Math.abs(u) - 64), Math.max(0, Math.abs(v) - 38)];
      return dx * dx + dy * dy <= 36;
    }), { accept: accepts.card });
    const wanted = [[-70, -44], [70, -44], [70, 44], [-70, 44]].map(([u, v]) => [90 + u * cos - v * sin, 160 + v * cos + u * sin]);
    assert.ok(card.corners && near(card.corners, wanted), `card at ${angle}: ${JSON.stringify(card.corners)}`);
  }
  // Paper seen from below: narrower at the top.
  const slanted = [[50, 50], [130, 50], [155, 260], [25, 260]];
  const paper = analyzeFrame(shape((x, y) => y >= 50 && y < 260 && x >= 50 - (y - 50) * 25 / 210 && x < 130 + (y - 50) * 25 / 210));
  assert.ok(paper.corners && near(paper.corners, slanted), JSON.stringify(paper.corners));
  // Round things are not documents.
  assert.equal(analyzeFrame(shape((x, y) => (x - 90) ** 2 + (y - 160) ** 2 < 70 ** 2)).corners, null);
});

test("paper is found on a pale table, and when a shadow makes it as bright as the table", () => {
  const [width, height] = [180, 320];
  const scene = (table, paper) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const colour = x >= 25 && x < 155 && y >= 50 && y < 234 ? paper(x, y) : table;
      const text = x > 40 && x < 140 && y > 70 && y < 200 && y % 12 < 2 && x % 5 < 3;
      for (let c = 0; c < 3; c++) data[(y * width + x) * 4 + c] = (text ? 60 : colour[c]) + ((x * 7 + y * 13) % 5);
      data[(y * width + x) * 4 + 3] = 255;
    }
    return { data, width, height };
  };
  assert.ok(analyzeFrame(scene([196, 192, 186], () => [222, 222, 222])).corners, "pale table");
  // The lower half of the page is shaded: same brightness as the table, but bluish instead of brown.
  const shaded = analyzeFrame(scene([168, 160, 146], (x, y) => y > 140 ? [150, 163, 176] : [215, 220, 228]));
  assert.ok(shaded.corners, "shaded page");
  assert.ok(shaded.corners[2][1] > 0.7, "the whole page, not only its bright part");
});

test("a box printed on the page does not replace the page", () => {
  const page = analyzeFrame(picture(180, 320, 190, [15, 40, 165, 252, 215], [30, 65, 150, 225, 60], [33, 68, 147, 222, 215]));
  assert.ok(page.corners[0][0] < 0.13 && page.corners[2][0] > 0.87, JSON.stringify(page.corners));
});

test("a hand-held phone counts as steady, a moving one does not", () => {
  const at = (dx, dy = 0) => [[0.1 + dx, 0.1 + dy], [0.9 + dx, 0.1 + dy], [0.9 + dx, 0.8 + dy], [0.1 + dx, 0.8 + dy]];
  const capturedAfter = (place) => {
    const watch = steadyWatch();
    for (let now = 0; now <= 3000; now += 100) if (watch.see(place(now), now)) return now;
    return null;
  };
  assert.equal(capturedAfter(() => at(0)), 800);
  assert.equal(capturedAfter((now) => at(Math.sin(now / 90) * 0.01, now * 0.00001)), 800, "tremor and drift");
  assert.ok(capturedAfter((now) => now === 300 || now === 400 ? null : at(0)) <= 900, "two missed looks");
  assert.equal(capturedAfter((now) => at(now * 0.0002)), null, "moving to the document");
  assert.equal(capturedAfter((now) => now % 1000 < 500 ? at(0) : null), null, "gone and back");
});
