import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
// Multi-threaded WASM needs cross-origin isolation; the dev and preview servers send the headers.
// Static hosts that cannot (GitHub Pages) get them from the service-worker shim (S1, A30).
const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

export default defineConfig(({ mode }) => ({
  base: mode === 'pages' ? '/pawnstorm/' : '/',
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __TEST_HOOKS__: JSON.stringify(mode === 'test') },
  build: {
    target: 'es2022',
    rollupOptions: { input: { main: 'index.html', ...(mode === 'test' ? { arena: 'arena.html' } : {}) } },
  },
  server: { headers: isolation },
  preview: { headers: isolation },
}));
