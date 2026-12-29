import test from "node:test";
import assert from "node:assert/strict";
import { inkRatio, MIN_INK, PAGE_TEXT } from "./thumbnailPagePick.mjs";

// A width x height page of one colour, with optional dark rectangles [x, y, w, h].
function page(width, height, paper, boxes = []) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([paper, paper, paper, 255], i);
  for (const [bx, by, bw, bh] of boxes) {
    for (let y = by; y < by + bh; y += 1) for (let x = bx; x < bx + bw; x += 1) data.set([20, 20, 20, 255], (y * width + x) * 4);
  }
  return data;
}

test("a blank page has no ink", () => {
  assert.equal(inkRatio(page(100, 140, 255), 100, 140), 0);
});

test("a letterhead alone in the top fifth does not count as content", () => {
  assert.ok(inkRatio(page(100, 140, 255, [[10, 4, 80, 20]]), 100, 140) < MIN_INK);
});

test("a page of text lines counts as content", () => {
  const lines = Array.from({ length: 12 }, (_, n) => [10, 34 + n * 8, 80, 3]);
  assert.ok(inkRatio(page(100, 140, 255, lines), 100, 140) >= MIN_INK);
});

test("a grey camera scan is judged against its own paper", () => {
  assert.equal(inkRatio(page(100, 140, 190), 100, 140), 0);
  const lines = Array.from({ length: 12 }, (_, n) => [10, 34 + n * 8, 80, 3]);
  assert.ok(inkRatio(page(100, 140, 190, lines), 100, 140) >= MIN_INK);
});

test("transparent pixels read as paper", () => {
  assert.equal(inkRatio(new Uint8ClampedArray(100 * 140 * 4), 100, 140), 0);
});

test("key page text", () => {
  assert.ok(PAGE_TEXT.tax.test("INDIAN INCOME TAX RETURN ACKNOWLEDGEMENT  Assessment Year 2025-26"));
  assert.ok(PAGE_TEXT.tax.test("Form ITR-V"));
  assert.ok(!PAGE_TEXT.tax.test("Acknowledgement Number : 123456789012345 Part A General Information"));
  assert.ok(PAGE_TEXT.bank.test("Statement of Account for the period 01-04-2025 to 30-06-2025"));
  assert.ok(PAGE_TEXT.bank.test("Customer Name: K M NOTI  A/c No. XXXXXX4521"));
  assert.ok(!PAGE_TEXT.bank.test("Thank you for banking with us"));
});
