import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const origin = "http://127.0.0.1:5178";
const prefix = "/__scanner_mock";
const modules = {
  "authService.js": `export const getFamilyKitProfile = async () => ({ yourName: "Fixture Person" });
    export const updateFamilyKitProfile = async () => { throw Error("Profile writes are disabled in the scanner fixture."); };`,
  "sessionManager.js": `export const getValidAccessToken = async () => "synthetic";
    export async function authenticatedFetch(path, options) {
      const url = new URL(path, location.origin);
      if (url.origin !== location.origin || !url.pathname.startsWith("${prefix}/"))
        throw Error("The isolated scanner accepts only the local mock endpoint.");
      try { return await fetch(url, { ...options, credentials: "omit" }); }
      catch (error) { if (error.name === "AbortError") throw error;
        throw Error("The local scanner is unavailable. Start it on port 8765."); }
    }`,
  "familyMembersApi.js": `export const getFamilyMembers = async () => [];
    export const updateFamilyMember = async () => { throw Error("Profile writes are disabled in the scanner fixture."); };`,
};

export default defineConfig(({ command, mode }) => {
  if (command !== "serve" || mode !== "scanner-mock") {
    throw new Error("The scanner fixture must be served with --mode scanner-mock.");
  }
  return {
    envDir: false,
    define: { "import.meta.env.VITE_SCANNER_API_URL": JSON.stringify(prefix) },
    plugins: [{
      name: "scanner-fixtures",
      enforce: "pre",
      resolveId(source, importer) {
        const module = source.split("/").pop();
        if (importer && /\/(?:DocumentUploadDialog\.jsx|ScanReview\.jsx|documentScannerApi\.js)$/.test(importer)
            && Object.hasOwn(modules, module)) return `\0scanner-fixture:${module}`;
      },
      load(id) {
        if (id.startsWith("\0scanner-fixture:")) return modules[id.split(":")[1]];
      },
      transform(code, id) {
        if (id.endsWith("/src/App.css")) {
          return code.replace(/^@import url\("https:\/\/fonts\.googleapis\.com\/[^"\n]+"\);\s*$/gm, "");
        }
      },
    }, react()],
    server: {
      host: "127.0.0.1",
      port: 5178,
      strictPort: true,
      hmr: false,
      headers: {
        "Content-Security-Policy": `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src ${origin}; img-src 'self' data: blob:; frame-src 'self' blob:; worker-src 'self' blob:; font-src 'self'; form-action 'self'; base-uri 'none'`,
      },
      proxy: { [prefix]: { target: "http://127.0.0.1:8765" } },
    },
  };
});
