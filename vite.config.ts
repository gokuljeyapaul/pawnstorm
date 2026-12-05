import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
// Multi-threaded WASM needs cross-origin isolation; the dev and preview servers send the headers.
// Static hosts that cannot (GitHub Pages) get them from the service-worker shim (S1, A30).
const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

// Strict CSP for every build (D8, D16, A26). Not in the dev server, whose live reload needs inline
// scripts. connect-src: this site, the Hugging Face hosts the presets download from (huggingface.co
// redirects to *.hf.co, resolved at build time into versions.json), and local model servers (D4):
// CSP cannot name private IP ranges, so `http:` admits plain-http servers and the app itself only
// connects to loopback or private LAN addresses (src/models/endpoint.ts); on an https site the
// browser additionally blocks plain http except loopback.
export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "connect-src 'self' https://huggingface.co https://*.hf.co http:",
  "img-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-src 'none'",
].join('; ');

function csp(): Plugin {
  return {
    name: 'pawnstorm-csp',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
  };
}

// The list of every file of the build, so the service worker keeps the whole app for offline use
// on its first visit (A24), not only the screens already opened.
function precache(): Plugin {
  return {
    name: 'pawnstorm-precache',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map') && f !== 'arena.html');
      this.emitFile({ type: 'asset', fileName: 'precache.json', source: JSON.stringify(['./', ...files.filter((f) => f !== 'index.html')]) });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [csp(), precache()],
  base: mode === 'pages' ? '/pawnstorm/' : '/',
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD_ID__: JSON.stringify(Date.now().toString(36)), __TEST_HOOKS__: JSON.stringify(mode === 'test') },
  build: {
    target: 'es2022',
    rollupOptions: { input: { main: 'index.html', ...(mode === 'test' ? { arena: 'arena.html' } : {}) } },
  },
  server: { headers: isolation },
  preview: { headers: isolation },
}));
