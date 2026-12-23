const assert = require('node:assert/strict');
const { execSync } = require('node:child_process');
const { readFileSync, readdirSync, statSync } = require('node:fs');
const { join } = require('node:path');
const { createServer } = require('node:http');
const { chromium } = require(process.env.FAMILYKIT_PLAYWRIGHT || 'playwright-core');

function snapshot(directory = 'dist', root = directory, files = new Map()) {
  for (const name of readdirSync(directory)) {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) snapshot(path, root, files);
    else files.set('/' + path.slice(root.length + 1).replaceAll('\\', '/'), readFileSync(path));
  }
  return files;
}

const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json', png: 'image/png' };
async function run() {
  execSync('npm run build', { stdio: 'ignore' });
  let files = snapshot();
  const previousFiles = files;
  let delayHomepage = false;
  const staleWorker = process.env.FAMILYKIT_STALE_WORKER === '1';
  const oldVersion = JSON.parse(files.get('/app-version.json')).version;
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    const file = files.has(path) ? path : (path.split('/').pop().includes('.') ? path : '/index.html');
    const navigation = request.headers['sec-fetch-mode'] === 'navigate' || request.headers['sec-fetch-dest'] === 'document';
    const pinned = request.headers.cookie?.includes('deployment=old');
    // Model Amplify's deployment cookie and long-lived index.html and version JSON caches.
    const body = path === '/index.html' || file === '/app-version.json' || (staleWorker && path === '/service-worker.js') ||
      (path === '/' && delayHomepage) || (file === '/index.html' && pinned && !navigation)
      ? previousFiles.get(file) : files.get(file);
    response.writeHead(body ? 200 : 404, {
      'Content-Type': types[file.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-store',
      ...(navigation ? { 'Set-Cookie': `deployment=${files === previousFiles ? 'old' : 'new'}; Path=/; HttpOnly` } : {}),
    });
    response.end(body || 'Not Found');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.FAMILYKIT_CHROME, headless: true });
    const pages = [];
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport });
      await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const page = await context.newPage();
      if (viewport.width === 390) {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'display-mode', value: 'standalone' }] });
      }
      await page.goto(`${origin}/login?test=preserved`);
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      if (staleWorker) {
        // Model an installed PWA that still uses the pre-migration worker URL.
        await page.evaluate(() => navigator.serviceWorker.register('/service-worker.js', { scope: '/', updateViaCache: 'none' }));
        await page.waitForFunction(() => new URL(navigator.serviceWorker.controller.scriptURL).pathname === '/service-worker.js');
      }
      await page.evaluate(async () => {
        sessionStorage.setItem('update-test', 'preserved');
        localStorage.setItem('update-profile-test', 'preserved');
        const legacy = await caches.open('familykit-shell-legacy-test');
        await legacy.put('/assets/old-release.js', new Response('old code'));
        const unrelated = await caches.open('unrelated-cache-test');
        await unrelated.put('/unrelated-test', new Response('preserve'));
      });
      assert.equal(await page.getByRole('button', { name: 'Update Now' }).count(), 0);
      pages.push(page);
    }
    execSync('npm run build', { stdio: 'ignore' });
    files = snapshot();
    const newVersion = JSON.parse(files.get('/app-version.json')).version;
    assert.notEqual(oldVersion, newVersion);
    for (const page of pages) {
      await page.bringToFront();
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      const update = page.getByRole('button', { name: 'Update Now' });
      await update.waitFor({ timeout: 15000 });
      const box = await page.locator('.fk-app-update').boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize().width);
      await page.context().setOffline(true);
      await update.click();
      await page.getByText('Connect to the internet to update FamilyKit.').waitFor();
      await page.context().setOffline(false);
      delayHomepage = true;
      await update.click();
      await page.getByText('The update is still being published. Please try again shortly.').waitFor();
      delayHomepage = false;
      await Promise.all([page.waitForNavigation(), update.click()]);
      await page.waitForFunction(() => !location.search.includes('_fk_update')).catch(async error => {
        console.error('Update navigation:', await page.evaluate(() => ({ path: location.pathname, build: document.querySelector('meta[name="familykit-build"]')?.content, title: document.title, scripts: [...document.scripts].map(script => script.src) })));
        throw error;
      });
      assert.equal(new URL(page.url()).searchParams.get('test'), 'preserved');
      assert.equal(await page.evaluate(() => sessionStorage.getItem('update-test')), 'preserved');
      assert.equal(await page.evaluate(() => localStorage.getItem('update-profile-test')), 'preserved');
      assert.equal(await page.evaluate(async () => Boolean(await caches.match('/assets/old-release.js'))), false);
      assert.equal(await page.evaluate(async () => Boolean(await caches.match('/unrelated-test'))), true);
      await page.waitForFunction(version => navigator.serviceWorker.controller?.scriptURL.includes(`service-worker.${version}.js`), newVersion);
      await page.waitForTimeout(300);
      assert.equal(await update.count(), 0);
      await page.reload();
      await page.waitForFunction(version => document.querySelector('meta[name="familykit-build"]')?.content === version, newVersion);
      console.log(`Passed update with an older deployment cookie, stale index.html and version JSON${staleWorker ? ', and stale service worker' : ''} at ${page.viewportSize().width}px`);
    }
  } finally {
    await browser?.close();
    server.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
