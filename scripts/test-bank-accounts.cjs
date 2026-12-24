// Run against a local production build. No network traffic leaves the browser.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.FAMILYKIT_PLAYWRIGHT || "playwright-core");

async function run() {
  const { preview } = await import("vite");
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.FAMILYKIT_CHROME, headless: true });
    const page = await browser.newPage({ viewport: { width: 412, height: 917 }, serviceWorkers: "block", reducedMotion: "reduce" });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      const claims = btoa(JSON.stringify({ sub: "bank-layout-test", exp: Date.now()/1000 + 3600, email: "test@example.invalid" }));
      for (const type of ["access", "id"]) sessionStorage.setItem("familykit_" + type + "_token", "test." + claims + ".test");
      Object.defineProperty(navigator, "canShare", { value: () => true });
    });
    const base = { memberId: "PROFILE#SELF", category: "Finance & Tax", subcategory: "Bank Accounts",
      fileName: "10000000.png", mime: "image/png", scanStatus: "READY" };
    const bank = { bankName: "State Bank of India", suffix: "3456", holders: "Example Holder", accountType: "Savings" };
    const records = [
      { ...base, documentId: "legacy" },
      { ...base, documentId: "account", bankSummary: { ...bank, groupId: "account" } },
      { ...base, documentId: "statement", bankSummary: { ...bank, groupId: "account", documentKind: "Bank Statement" } },
      { ...base, documentId: "other", bankSummary: { ...bank, groupId: "other", accountType: "Current" } },
    ];
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.hostname === "fixture.invalid") return route.fulfill({ contentType: "image/png",
        body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4////fwAJ+wP9KobjigAAAABJRU5ErkJggg==", "base64") });
      const payload = { success: true, documents: [], members: [], attention: [], pending: false, invitations: [],
        connections: [], profile: { yourName: "Example Holder" }, yourName: "Example Holder", enabled: false };
      if (url.pathname.endsWith("/scans") && !url.search) payload.documents = records;
      if (url.pathname.endsWith("/scans/legacy")) payload.extracted = { details: [
        { fieldKey:"bankName", value:"HDFC BANK LTD" }, { fieldKey:"holders", value:"Sample Holder" },
        { fieldKey:"accountType", value:"Savings" }, { fieldKey:"account number", value:"3456" }
      ] };
      if (url.pathname.endsWith("/original")) payload.url = "https://fixture.invalid/file.png";
      return route.fulfill({ json: payload });
    });
    await page.goto(origin + "/documents?section=Money&group=Bank+Accounts");
    try {
      const rows = page.locator(".bank-row");
      await rows.first().waitFor();
      assert.equal(await rows.count(), 3);
      assert.match(await rows.first().innerText(), /HDFC Bank.*Savings Account.*Sample Holder.*3456/s);
      assert.equal(await page.locator(".fk-family-bottom-nav").count(), 0);
      if (process.env.BANK_SCREENSHOTS) await page.screenshot({path: process.env.BANK_SCREENSHOTS + "/bank-list.png"});
      await rows.nth(1).click();
      await page.locator(".bank-original img").last().waitFor();
      assert.equal(await page.locator(".bank-original").count(), 2);
      assert.equal(await page.locator(".fk-cat-filter-active").innerText(), "Self(Me)");
      assert.equal(await page.getByText("Uploaded image", { exact:true }).count(), 0);
      assert.equal(await page.getByRole("button", {name:"Extracted details"}).count(), 0);
      if (process.env.BANK_SCREENSHOTS) await page.screenshot({path: process.env.BANK_SCREENSHOTS + "/bank-detail.png"});
      await page.getByRole("button", {name:"Search documents"}).click();
      await page.getByRole("searchbox").fill("statement");
      await page.getByText("1 document", {exact:true}).waitFor();
      assert.equal(await page.locator(".bank-original").count(), 1);
      await page.locator(".fk-cat-back").click();
      await rows.nth(2).waitFor();
      await page.setViewportSize({width:320,height:640});
      await rows.first().click();
      await page.getByText("1 document", {exact:true}).waitFor();
      assert.equal(await page.locator(".bank-records").evaluate(el => el.scrollWidth > el.clientWidth), false);
      await page.getByRole("button", {name:"Bank Account actions"}).click();
      await page.getByRole("button", {name:"Extracted details"}).waitFor();
      assert.deepEqual(errors, []);
      console.log("Bank account list, masked legacy details, grouping, filtering and actions passed.");
    } catch (error) {
      console.error(errors, (await page.locator("body").innerText()).slice(0,400));
      throw error;
    }
  } finally {
    await browser?.close();
    server.httpServer.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
