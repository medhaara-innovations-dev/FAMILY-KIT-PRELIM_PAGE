import test from "node:test";
import assert from "node:assert/strict";
import { fitWithin, isPhotoName, jpegName, MAX_DOCUMENT_PAGES, PHOTO_STEPS, sizeText } from "./photoCompression.mjs";

test("a photo is drawn with its longest side at most the step's edge, never enlarged", () => {
  assert.deepEqual(fitWithin(4000, 3000, 2000), [2000, 1500]);
  assert.deepEqual(fitWithin(3000, 4000, 2000), [1500, 2000]);
  assert.deepEqual(fitWithin(1200, 900, 2000), [1200, 900]);
  assert.deepEqual(fitWithin(9000, 3, 2000), [2000, 1]);
});

test("steps get smaller, and a document takes up to 20 pages", () => {
  for (let i = 1; i < PHOTO_STEPS.length; i += 1) {
    assert.ok(PHOTO_STEPS[i][0] < PHOTO_STEPS[i - 1][0] && PHOTO_STEPS[i][1] < PHOTO_STEPS[i - 1][1]);
  }
  assert.equal(MAX_DOCUMENT_PAGES, 20);
});

test("a made-smaller photo is named as a JPEG, so its upload type reads right", () => {
  assert.equal(jpegName("IMG_2041.PNG"), "IMG_2041.jpg");
  assert.equal(jpegName("scan.page.jpeg"), "scan.page.jpg");
  assert.equal(jpegName("report.jpg"), "report.jpg");
  assert.ok(isPhotoName("a.JPG") && isPhotoName("b.png") && !isPhotoName("c.pdf") && !isPhotoName(undefined));
});

test("sizes read in MB or KB", () => {
  assert.equal(sizeText(14.25 * 1024 ** 2), "14.3 MB");
  assert.equal(sizeText(300 * 1024), "300 KB");
  assert.equal(sizeText(10), "1 KB");
});
