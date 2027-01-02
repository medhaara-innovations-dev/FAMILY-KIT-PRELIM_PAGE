import test from "node:test";
import assert from "node:assert/strict";
import { enhancePage } from "./enhancePage.mjs";

// A page with lines of writing, a red stamp and, when given, a shadow over its lower half and a lamp's colour.
function page({ paper = [245, 245, 242], shade = () => 1, lamp = [1, 1, 1], photo = false, width = 360, height = 500 } = {}) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let colour = paper;
    if (x > 30 && x < 300 && y > 40 && y < 420 && y % 16 < 3 && x % 7 < 4) colour = [40, 40, 44];
    if (Math.abs(Math.hypot(x - 300, y - 440) - 30) < 4) colour = [200, 30, 40];
    if (photo && x > 250 && x < 340 && y > 20 && y < 130) colour = [90 + (x % 23) * 4, 60 + (y % 19) * 4, 50];
    for (let c = 0; c < 3; c++) data[(y * width + x) * 4 + c] = colour[c] * lamp[c] * shade(x, y) + ((x * 7 + y * 13) % 5);
    data[(y * width + x) * 4 + 3] = 255;
  }
  return { data, width, height };
}
const at = ({ data, width }, x, y) => Array.from(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3));
const white = (colour) => colour.every((value) => value > 246);

test("shadows and lamp light leave white paper and dark writing", () => {
  const image = page({ shade: (x, y) => y > 250 + x / 4 ? 0.5 : 0.95, lamp: [1, 0.9, 0.7] });
  assert.equal(enhancePage(image), "paper");
  for (const [x, y] of [[15, 30], [200, 100], [60, 470], [340, 400]]) assert.ok(white(at(image, x, y)), `${x},${y}: ${at(image, x, y)}`);
  for (const y of [81, 385]) assert.ok(Math.max(...at(image, 113, y)) < 90, `writing at ${y}: ${at(image, 113, y)}`);
  const [red, green] = at(image, 300, 410);
  assert.ok(red - green > 100, "the stamp stays red");
});

test("photos on a page are not washed out", () => {
  const image = page({ photo: true });
  const before = at(image, 295, 75);
  enhancePage(image);
  at(image, 295, 75).forEach((value, c) => assert.ok(Math.abs(value - before[c]) < 45, `${before} became ${at(image, 295, 75)}`));
});

test("coloured paper keeps its colour", () => {
  const image = page({ paper: [244, 170, 192], shade: (x, y) => y > 300 ? 0.6 : 1 });
  enhancePage(image);
  for (const [x, y] of [[15, 30], [60, 470]]) {
    const [red, green] = at(image, x, y);
    assert.ok(red > 235 && green < 215, `${x},${y}: ${at(image, x, y)}`);
  }
});

test("cards are never turned white, and a good picture hardly changes", () => {
  const card = page({ paper: [190, 220, 246] });
  const before = at(card, 15, 30);
  assert.equal(enhancePage(card, "card"), "colour");
  at(card, 15, 30).forEach((value, c) => assert.ok(Math.abs(value - before[c]) < 16));
  const clean = page();
  enhancePage(clean);
  assert.ok(white(at(clean, 15, 30)));
});

test("a strip of table left at the edge is removed, a printed band is kept", () => {
  const strip = page({ shade: (x, y) => y > 494 ? 0.2 : 1 });
  enhancePage(strip);
  assert.ok(white(at(strip, 100, 498)));
  const band = page({ shade: (x, y) => y < 40 ? 0.15 : 1 });
  enhancePage(band);
  assert.ok(Math.max(...at(band, 100, 2)) < 120);
});

test("tiny pictures do not fail", () => {
  for (const [width, height] of [[1, 1], [16, 16], [20, 900], [900, 20]]) enhancePage(page({ width, height }));
});
