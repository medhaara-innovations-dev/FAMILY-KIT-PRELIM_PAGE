import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { canonicalCategory, canonicalCategoryPermissions, documentCategoryLabel } from "./documentCategoryLabels.mjs";
import { documentSection, savedDocumentRoute } from "./savedDocumentRoute.mjs";

const earlier = { "Bills & Warranties": "Invoice & Warranties", "Education & Career": "Education & Work",
  "Property & Home": "Property", "Health & Records": "Medical Records", "Legal & Family": "Legal" };

test("documents saved under an earlier folder name open in the renamed folder", () => {
  for (const [old, current] of Object.entries(earlier)) {
    assert.equal(canonicalCategory(old), current);
    assert.equal(documentCategoryLabel(old), current);
    assert.equal(documentSection({ category: old, subcategory: "Anything" }), current);
    assert.equal(documentSection({ category: current, subcategory: "Anything" }), current);
    assert.equal(new URL(savedDocumentRoute({ documentId: "d", category: old }), "https://x").searchParams.get("section"), current);
  }
  assert.equal(documentSection({ category: "Finance & Tax" }), "Money");
  assert.equal(documentSection({ category: "Vehicles" }), "Vehicle & Travel");
  assert.equal(documentSection({ category: "Family", subcategory: "Ration Card" }), "Identity & Personal");
  assert.equal(new URL(savedDocumentRoute({ documentId: "d", category: "Family", subcategory: "Birth Certificate" }), "https://x")
    .searchParams.get("type"), "Birth Certificate");
  assert.equal(documentSection({ category: "Something else" }), "Other Documents");
});

test("sharing permissions saved under earlier names merge into the current names", () => {
  assert.deepEqual(canonicalCategoryPermissions({ "Education & Career": ["download"], "Education & Work": ["share"], Insurance: [] }),
    { "Education & Work": ["download", "share"], Insurance: [] });
  assert.equal(canonicalCategoryPermissions(undefined), undefined);
});

test("earlier folder names appear only in the lookup", () => {
  const files = (dir) => readdirSync(dir).flatMap((name) => statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]);
  for (const file of files("src").filter((name) => /\.(jsx?|mjs|css)$/.test(name) && !/documentCategoryLabels\.mjs$|\.test\.mjs$/.test(name))) {
    const text = readFileSync(file, "utf8");
    for (const old of Object.keys(earlier)) {
      // Also as written in JSX text ("&amp;") or spelled out in labels ("Education and Career").
      for (const spelling of [old, old.replace("&", "&amp;"), old.replace("&", "and")]) {
        assert.ok(!text.toLowerCase().includes(spelling.toLowerCase()), `${spelling} in ${file}`);
      }
    }
  }
});

test("View record after a scan opens the section's own screen, not the single-record page", async () => {
  const { savedDocumentListRoute } = await import("./savedDocumentRoute.mjs");
  const query = (route) => Object.fromEntries(new URL(route, "https://x").searchParams);
  assert.deepEqual(query(savedDocumentListRoute({ documentId: "b", category: "Family", subcategory: "Birth Certificate" })),
    { section: "Identity & Personal", type: "Birth Certificate" });
  assert.deepEqual(query(savedDocumentListRoute({ documentId: "m", category: "Medical Records", subcategory: "Lab Report" })),
    { section: "Medical Records" });
  assert.deepEqual(query(savedDocumentListRoute({ documentId: "f", category: "Money", subcategory: "Mutual Fund Statement" }, "Investments")),
    { section: "Money", group: "Investments" });
  assert.deepEqual(query(savedDocumentListRoute({ documentId: "w", category: "Bills & Renewals", subcategory: "Water Bill" })),
    { section: "Bills & Renewals", category: "1", record: "w" });
});
