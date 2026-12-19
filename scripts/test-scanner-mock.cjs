const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { mkdir } = require("node:fs/promises");
const { join } = require("node:path");
const { chromium } = require(process.env.FAMILYKIT_PLAYWRIGHT || "playwright-core");

const origin = "http://127.0.0.1:5178";
const mock = "/__scanner_mock";
const shots = process.env.FAMILYKIT_SCANNER_SCREENSHOTS;

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.FAMILYKIT_CHROME, headless: true });
  const blocked = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const pdfBuiltin = url.protocol === "chrome-extension:" && url.hostname === "mhjfbmdgcfjbbpaeojofohoefgiehjai";
    if (url.origin === origin || pdfBuiltin ||
        (url.protocol === "chrome:" && url.hostname === "resources")) return route.continue();
    blocked.push(url.href);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  const button = (name) => page.getByRole("button", { name, exact: true });
  async function shot(label) {
    if (shots) {
      await mkdir(shots, { recursive: true });
      await page.screenshot({ path: join(shots, `${page.viewportSize().width}-${label}.png`) });
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Overflow in ${label}`);
  }
  async function upload(kind, replacementFile, fileName = `${kind}.pdf`) {
    if (replacementFile) {
      await page.locator("main > section").filter({ has: page.getByRole("heading", { name: replacementFile, exact: true }) })
        .getByRole("button", { name: "Replace original" }).click();
    } else await button("Add a document").click();
    const response = await context.request.get(`${origin}${mock}/fixture/${kind}`);
    assert(response.ok());
    await page.locator('input[type="file"][accept=".pdf,application/pdf"]').setInputFiles({
      name: fileName, mimeType: "application/pdf", buffer: await response.body(),
    });
    await shot("upload");
    await button("Extract Details").click();
    await page.getByRole("progressbar").waitFor();
    await shot("extracting");
    await button("Review details").click();
    if (replacementFile) {
      const select = page.locator("dialog select:visible").first();
      const option = select.locator("option").filter({ hasText: replacementFile });
      await select.selectOption(await option.getAttribute("value"));
      await button("Continue").click();
    }
    await page.getByRole("heading", { name: "Extracted Details", exact: true }).waitFor();
    await shot("review");
  }
  async function save(replacement = false) {
    const verify = page.getByRole("checkbox", { name: /checked the original/ });
    if (await verify.isVisible()) await verify.check();
    await page.getByRole("button", { name: replacement ? "Replace existing document" : /^(Save document|Save changes)$/ }).click();
    await button("Done").click();
  }
  async function documents() {
    const response = await context.request.get(`${origin}${mock}/scans`);
    assert(response.ok());
    return (await response.json()).documents;
  }
  async function detail(item) {
    return (await context.request.get(`${origin}${mock}/scans/${item.documentId}`)).json();
  }
  async function proof(item) {
    return (await context.request.get(`${origin}${mock}/proof/${item.documentId}`)).json();
  }
  async function show(file) {
    await page.locator("main > section").filter({ has: page.getByRole("heading", { name: file, exact: true }) })
      .getByRole("button", { name: "View Details" }).click();
    await button("Close details").waitFor();
  }
  async function policy(file, expected, state) {
    const start = performance.now();
    await show(file);
    if (file === "policy.pdf") await page.getByText("Corrected Fixture Policyholder", { exact: true }).waitFor();
    if (state === "miss" || state === "failure") {
      await page.getByRole("status").getByText("Reading additional policy details…", { exact: true }).waitFor();
      await shot(`${file}-opening`);
    }
    await page.getByText(expected, { exact: true }).waitFor();
    console.log(`${file} ${state}: ${Math.round(performance.now() - start)} ms browser mock observation`);
    await page.getByText(expected, { exact: true }).scrollIntoViewIfNeeded();
    await shot(state === "failure" ? "policy-error" : "policy-details");
    await button("Close details").click();
  }
  try {
    await page.goto(`${origin}/scanner-mock.html`);
    await upload("pan");
    await page.getByLabel("Name", { exact: true }).fill("Fixture Corrected");
    await save();
    const original = (await documents()).find((item) => item.fileName === "pan.pdf");
    const originalProof = await proof(original);
    await show("pan.pdf");
    await page.getByText("Fixture Corrected", { exact: true }).waitFor();
    await button("Close details").click();
    await upload("pan-replacement", "pan.pdf");
    await save(true);
    const replacement = (await documents()).find((item) => item.fileName === "pan-replacement.pdf");
    assert.equal(replacement.documentId, original.documentId);
    assert.equal((await detail(replacement)).extracted.details[0].value, "Fixture Revised");
    const replacementProof = await proof(replacement);
    assert(replacementProof.runId && replacementProof.savedRevision);
    assert.notEqual(replacementProof.runId, originalProof.runId);
    assert.notEqual(replacementProof.savedRevision, originalProof.savedRevision);
    assert.equal(replacementProof.archiveCount, 1);
    console.log("PAN edit, save, reopen and replacement verified.");

    await page.setViewportSize({ width: 360, height: 800 });
    await upload("novel");
    await page.getByLabel("Issuing authority", { exact: true }).fill("Corrected Synthetic Council");
    await save();
    const novelBefore = (await documents()).find((item) => item.fileName === "novel.pdf");
    const novelProof = await proof(novelBefore);
    await show("novel.pdf");
    await page.getByText("Corrected Synthetic Council", { exact: true }).waitFor();
    await page.getByText(/Supplementary document processing method/).waitFor();
    await page.getByText("Fixture Applicant", { exact: true }).waitFor();
    await page.getByText("Nominee name (page 2)", { exact: true }).waitFor();
    await page.getByText(/Long synthetic supporting text/).scrollIntoViewIfNeeded();
    await shot("novel-details");
    await button("Close details").click();
    await upload("novel", "novel.pdf", "novel-replacement.pdf");
    await save(true);
    const novelAfter = (await documents()).find((item) => item.fileName === "novel-replacement.pdf");
    const novelReplacementProof = await proof(novelAfter);
    assert.equal(novelAfter.documentId, novelBefore.documentId);
    assert.notEqual(novelReplacementProof.runId, novelProof.runId);
    assert.notEqual(novelReplacementProof.savedRevision, novelProof.savedRevision);
    assert.equal(novelReplacementProof.archiveCount, 1);
    await show("novel-replacement.pdf");
    await page.getByText("Synthetic Council", { exact: true }).waitFor();
    await button("Close details").click();
    console.log("Novel two-page document and long supporting field verified.");

    await page.setViewportSize({ width: 1440, height: 900 });
    await upload("policy");
    await page.getByLabel("Policyholder", { exact: true }).fill("Corrected Fixture Policyholder");
    await save();
    await policy("policy.pdf", "24 months", "miss");
    await policy("policy.pdf", "24 months", "hit");
    const metrics = await (await context.request.get(`${origin}${mock}/metrics`)).json();
    assert.equal(metrics["policy:additional"], 1);
    await upload("policy-replacement", "policy.pdf");
    await save(true);
    await policy("policy-replacement.pdf", "36 months", "miss");
    await policy("policy-replacement.pdf", "36 months", "hit");
    const replacedMetrics = await (await context.request.get(`${origin}${mock}/metrics`)).json();
    assert.equal(replacedMetrics["policy-replacement:additional"], 1);
    await upload("policy-error");
    await save();
    await policy("policy-error.pdf", "Could not load additional policy details.", "failure");
    await policy("policy-error.pdf", "24 months", "miss");
    for (const width of [360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await policy("policy-replacement.pdf", "36 months", "hit");
    }
    await page.route(`${origin}${mock}/scans`, (route) => route.abort("connectionrefused"));
    await page.reload();
    await page.getByText("The local scanner is unavailable. Start it on port 8765.", { exact: true }).waitFor();
    assert.deepEqual(blocked, [], "Unexpected external browser requests");
  } catch (error) {
    await shot("failure").catch(() => {});
    console.error((await page.locator("body").innerText()).slice(0, 1600));
    throw error;
  } finally {
    await browser.close();
  }
}

async function main() {
  let backend;
  try {
    if (process.env.FAMILYKIT_SCANNER_START_BACKEND === "1") {
      backend = spawn("python", ["-B", "backend/FamilyKit-DocumentScanner/tests/local_scanner.py"],
        { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
      await new Promise((resolve, reject) => {
        backend.stdout.once("data", resolve);
        backend.once("error", reject);
        backend.once("exit", (code) => reject(Error(`Mock backend exited with code ${code}`)));
      });
    }
    await run();
  } finally {
    backend?.kill();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
