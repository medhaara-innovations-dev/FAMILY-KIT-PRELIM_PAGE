import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const appRoutes = [...readFileSync(new URL('./src/main.jsx', import.meta.url), 'utf8').matchAll(/<Route\s+path="([^"]+)"/g)]
  .map(([, path]) => path).filter(path => path !== '*');
const buildVersion = randomUUID();
const buildTime = Date.now();

function routeEntrypoints() {
  return {
    name: "familykit-auth-route-entrypoints",
    writeBundle({ dir }) {
      for (const route of [...appRoutes, '/family/connected'].filter(path => path !== '/' && !path.includes(':'))) {
        const routeDir = join(dir, route.slice(1));
        mkdirSync(routeDir, { recursive: true });
        copyFileSync(join(dir, "index.html"), join(routeDir, "index.html"));
      }
    },
  };
}

function familyKitServiceWorker() {
  return {
    name: "familykit-service-worker",
    transformIndexHtml() {
      return [
        { tag: "meta", attrs: { name: "familykit-build", content: buildVersion }, injectTo: "head" },
        { tag: "meta", attrs: { name: "familykit-build-time", content: String(buildTime) }, injectTo: "head" },
      ];
    },
    configureServer(server) {
      server.middlewares.use("/service-worker.js", (_request, response) => {
        response.setHeader("Content-Type", "application/javascript");
        response.end(readFileSync(new URL("./src/push-worker.js", import.meta.url)));
      });
    },
    generateBundle(_options, bundle) {
      const read = (path) => readFileSync(new URL(path, import.meta.url));
      const worker = Buffer.concat([read("./src/service-worker.js"), read("./src/push-worker.js")]);
      const assets = Object.keys(bundle)
        .filter((name) => /^assets\/.*\.(?:js|css)$/.test(name))
        .map((name) => `/${name}`)
        .sort();
      const version = createHash("sha256")
        .update(worker)
        .update(read("./public/offline.html"))
        .update(assets.join("\n"))
        .digest("hex").slice(0, 16);

      this.emitFile({
        type: "asset",
        fileName: "service-worker.js",
        source: `const CACHE = "familykit-shell-${version}";\nconst ASSETS = ${JSON.stringify(assets)};\nconst APP_ROUTES = ${JSON.stringify(appRoutes)};\n${worker}`,
      });
      this.emitFile({ type: "asset", fileName: "app-version.json",
        source: JSON.stringify({ version: buildVersion }) });
    },
  };
}

export default defineConfig({
  define: { __FK_BUILD_VERSION__: JSON.stringify(buildVersion), __FK_BUILD_TIME__: JSON.stringify(buildTime) },
  plugins: [react(), familyKitServiceWorker(), routeEntrypoints()],
  server: {
    proxy: {
      "/events-api": {
        target: "https://u3ikvf75o4.execute-api.ap-south-1.amazonaws.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/events-api/, ""),
      },
    },
  },
});
