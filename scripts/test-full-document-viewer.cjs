const assert = require('node:assert/strict');
const { chromium } = require(process.env.FAMILYKIT_PLAYWRIGHT || 'playwright-core');

async function run() {
  const { createServer } = await import('vite');
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  for (let index = 0; index < 6; index++) pdf.addPage().drawText(`Page ${index + 1}`);
  const bytes = Array.from(await pdf.save());
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.FAMILYKIT_CHROME, headless: true });
    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const page = await browser.newPage({ viewport });
      const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
      await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
      await page.goto(origin);
      await page.evaluate(async bytes => {
        const reactModule = await import('/node_modules/.vite/deps/react.js');
        const React = reactModule.default || reactModule;
        const reactDom = await import('/node_modules/.vite/deps/react-dom_client.js');
        const createRoot = reactDom.createRoot || reactDom.default.createRoot;
        const { FullDocumentViewer } = await import('/src/components/SavedDocumentPreview.jsx');
        const host = document.createElement('div');
        document.body.append(host);
        const root = createRoot(host);
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }));
        root.render(React.createElement(FullDocumentViewer, {
          item: { documentId: 'synthetic-pdf', fileName: 'sample.pdf', mime: 'application/pdf' },
          title: 'Sample policy', originalUrl: async () => url,
          onClose: () => { root.unmount(); URL.revokeObjectURL(url); },
        }));
      }, bytes);
      const dialog = page.getByRole('dialog', { name: 'Sample policy original pages' });
      await dialog.locator('img').nth(5).waitFor({ timeout: 30000 });
      assert.equal(await dialog.locator('img').count(), 6);
      assert.equal(await dialog.getByRole('button').count(), 1);
      const box = await dialog.boundingBox();
      assert.equal(box.width, viewport.width);
      assert.equal(box.height, viewport.height);
      await dialog.getByRole('button', { name: 'Close full screen' }).click();
      await dialog.waitFor({ state: 'detached' });
      await page.evaluate(async () => {
        const reactModule = await import('/node_modules/.vite/deps/react.js');
        const reactDom = await import('/node_modules/.vite/deps/react-dom_client.js');
        const { FullDocumentViewer } = await import('/src/components/SavedDocumentPreview.jsx');
        const host = document.createElement('div');
        document.body.append(host);
        const root = (reactDom.createRoot || reactDom.default.createRoot)(host);
        const canvas = document.createElement('canvas');
        canvas.width = 600;
        canvas.height = 800;
        const url = URL.createObjectURL(await new Promise(resolve => canvas.toBlob(resolve, 'image/png')));
        root.render((reactModule.default || reactModule).createElement(FullDocumentViewer, {
          item: { documentId: 'synthetic-image', fileName: 'sample.png', mime: 'image/png' },
          title: 'Sample image', originalUrl: async () => url,
          onClose: () => { root.unmount(); URL.revokeObjectURL(url); },
        }));
      });
      const imageDialog = page.getByRole('dialog', { name: 'Sample image original pages' });
      await imageDialog.locator('img').waitFor();
      assert.equal(await imageDialog.getByRole('button').count(), 1);
      await imageDialog.getByRole('button', { name: 'Close full screen' }).click();
      await imageDialog.waitFor({ state: 'detached' });
      await page.close();
      console.log(`Full-screen six-page PDF and image passed at ${viewport.width}px`);
    }
  } finally {
    await browser?.close();
    await server.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
