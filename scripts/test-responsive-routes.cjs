const { readFileSync } = require('node:fs');
const { chromium } = require(process.env.FAMILYKIT_PLAYWRIGHT || 'playwright-core');

const origin = process.env.FAMILYKIT_TEST_ORIGIN || 'http://127.0.0.1:5188';
const routes = [...readFileSync('src/main.jsx', 'utf8').matchAll(/<Route\s+path="([^"]+)"/g)]
  .map(([, path]) => path === '*' ? '/unknown-route-test' : path.replace(/:[\w]+/g, 'test-record'));
routes.push('/documents?section=Education%20%26%20Career', '/documents?section=Identity%20%26%20Personal&type=Aadhaar%20Card');
const publicPaths = new Set(['/', '/login', '/signup', '/forgot-pin', '/reset-pin', '/invite']);
const viewports = [[320, 640], [390, 844], [768, 1024], [844, 390], [1024, 768], [1440, 900]];

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.FAMILYKIT_CHROME, headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: 'reduce' });
  await context.addInitScript(({ publicPaths }) => {
    if (!publicPaths.includes(location.pathname)) {
      const claims = btoa(JSON.stringify({ sub: 'responsive-test', exp: Math.floor(Date.now() / 1000) + 3600, email: 'test@example.invalid' }));
      sessionStorage.setItem('familykit_access_token', `test.${claims}.test`);
      sessionStorage.setItem('familykit_id_token', `test.${claims}.test`);
    }
  }, { publicPaths: [...publicPaths] });
  // All backend responses are fixtures. The browser never makes a real AWS request.
  await context.route('**/*', async route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      success: true, members: [], documents: [], notes: [], events: [], entries: [], contacts: [], categories: [],
      attention: [], invitations: [], connections: [], nominees: [], pending: [], enabled: false,
      profile: { yourName: 'Test Family', email: 'test@example.invalid' }, yourName: 'Test Family',
    }) });
  });
  const page = await context.newPage();
  page.on('dialog', dialog => dialog.dismiss());
  let errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let failures = 0;
  try {
    for (const path of routes) {
      errors = [];
      await page.setViewportSize({ width: 390, height: 844 });
      const response = await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(120);
      if (!response?.ok()) { console.log('HTTP', path, response?.status()); failures++; continue; }
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(120);
      for (const [width, height] of viewports) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(35);
        const result = await page.evaluate(() => ({
          blank: !document.querySelector('#root')?.innerText.trim(),
          overflow: document.documentElement.scrollWidth - innerWidth,
          offenders: [...document.querySelectorAll('#root *')].filter(el => {
            const r = el.getBoundingClientRect();
            return r.width && r.right > innerWidth + 2 && getComputedStyle(el).position !== 'fixed';
          }).slice(0, 4).map(el => el.className?.baseVal || el.className).map(String),
        }));
        if (result.blank || result.overflow > 2) { failures++; console.log('LAYOUT', path, width, height, JSON.stringify(result)); }
      }
      if (errors.length) { failures++; console.log('ERROR', path, [...new Set(errors)].join(' | ')); }
      console.log('CHECKED', path, '=>', new URL(page.url()).pathname);
    }
  } finally { await browser.close(); }
  console.log(`${routes.length} route cases, ${viewports.length} viewports, ${failures} problems`);
  if (failures) process.exitCode = 1;
}

run().catch(error => { console.error(error); process.exitCode = 1; });
