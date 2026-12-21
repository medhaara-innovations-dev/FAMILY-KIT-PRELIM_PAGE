import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

function authRouteEntrypoints() {
  return {
    name: "familykit-auth-route-entrypoints",
    writeBundle({ dir }) {
      for (const route of ["signup", "login", "my-family", "my-profile", "forgot-pin", "reset-pin", "family", "family/add", "invite", "refer-family", "refer-family/history", "access-permissions", "family/connected", "diary", "diary/new", "notes", "notes/new", "notes/details", "events", "important-contacts", "notifications", "notification-settings", "categories", "documents", "documents/scanner", "nominees"]) {
        const routeDir = join(dir, route);
        mkdirSync(routeDir, { recursive: true });
        copyFileSync(join(dir, "index.html"), join(routeDir, "index.html"));
      }
    },
  };
}

function familyKitServiceWorker() {
  return {
    name: "familykit-service-worker",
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
        source: `const CACHE = "familykit-shell-${version}";\nconst ASSETS = ${JSON.stringify(assets)};\n${worker}`,
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), familyKitServiceWorker(), authRouteEntrypoints()],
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
