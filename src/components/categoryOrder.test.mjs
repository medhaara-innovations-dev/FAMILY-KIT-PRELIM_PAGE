import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { inSavedOrder, moveItem, readCategorySort, saveCategorySort } from "./categoryOrder.mjs";

const list = ["Bills", "Budget", "Money"].map((name) => ({ name }));
const names = (items) => items.map(({ name }) => name);
const memory = () => { const data = {}; return { getItem: (key) => data[key] ?? null, setItem: (key, value) => { data[key] = value; } }; };

test("the built-in category list is alphabetical by the name shown", () => {
  const source = readFileSync(new URL("../CategoriesPage.jsx", import.meta.url), "utf8");
  const block = source.slice(source.indexOf("export const categories = ["), source.indexOf("export const documentSections"));
  const shown = [...block.matchAll(/^ {4}name: "([^"]+)",\s*(?:displayLabel: "([^"]+)")?/gm)].map(([, name, label]) => label || name);
  assert.equal(shown.length, 19);
  assert.deepEqual(shown, [...shown].sort((a, b) => a.localeCompare(b)));
});

test("a saved order keeps new categories at the end and ignores removed or repeated ones", () => {
  assert.deepEqual(names(inSavedOrder(list, ["Money", "Gone", "Money", "Bills"])), ["Money", "Bills", "Budget"]);
  assert.equal(inSavedOrder(list, null), list);
});

test("moving works both ways without changing the original", () => {
  const original = ["a", "b", "c"];
  assert.deepEqual(moveItem(original, 0, 2), ["b", "c", "a"]);
  assert.deepEqual(moveItem(original, 2, 0), ["c", "a", "b"]);
  assert.deepEqual(original, ["a", "b", "c"]);
});

test("each person has their own order, and damaged or blocked storage falls back to A to Z", () => {
  const storage = memory();
  assert.equal(saveCategorySort("one", { mode: "mine", order: ["Money"] }, storage), true);
  assert.deepEqual(readCategorySort("one", storage), { mode: "mine", order: ["Money"] });
  assert.deepEqual(readCategorySort("two", storage), { mode: "az", order: null });
  assert.equal(readCategorySort("one", { getItem: () => "{broken" }).mode, "az");
  assert.equal(readCategorySort("one", { getItem() { throw new Error(); } }).mode, "az");
  assert.equal(saveCategorySort("one", {}, { setItem() { throw new Error(); } }), false);
  assert.equal(saveCategorySort("", {}, storage), false);
});
