# Hosting pawnstorm yourself

pawnstorm is a static website: a folder of HTML, JavaScript, WebAssembly and CSS. There is no server program, database or account behind it. Any web host that serves static files can run it, and it works offline once a model has been downloaded.

The official copy is published automatically from `main` to https://gokuljeyapaul.github.io/pawnstorm/ by this repository's `pages` workflow. This page is for running your own copy.

## 1. Build the folder

You need Node.js (the version in `.nvmrc`) and npm.

```bash
npm ci
```

```bash
npx vite build
```

This produces `dist/`. Upload or serve that folder as it is.

To host under a sub-path (for example `https://example.org/pawnstorm/`), build with that base path:

```bash
npx vite build --base /pawnstorm/
```

The GitHub Pages copy uses `npm run build:pages`, which sets `/pawnstorm/`.

## 2. Serve it

Any of these work:

- **Your computer:** run `npx serve dist` and open the address it prints.
- **Any static host:** GitHub Pages, Netlify, Cloudflare Pages, an S3 bucket, nginx, Apache, or a USB stick behind any plain web server. Point the host at the contents of `dist/`.
- **No special settings are needed.** The app works with default static hosting.

Optional extras, if your host lets you set them:

- **Faster first visit:** send the headers `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Without them, the app's own service worker adds them after the first load and reloads the page once, so models still run with several CPU threads. If neither works, models run on one thread, and the game screen says so.
- **HTTPS:** most hosts give you HTTPS by default. Service workers (offline use and multi-threading) need HTTPS, except on `localhost`.

## 3. What the page connects to

The page only ever talks to:

- **Your site:** the files in `dist/`.
- **Hugging Face:** `huggingface.co`, which redirects to its download servers (`*.hf.co`). This only happens when you choose to download a model. Model files go straight into your browser; they are never stored on your site.
- **Your own model server, if you add one:** an address on your own machine or home network (for example Ollama on `http://localhost:11434`). Public addresses are refused.

There is no telemetry or analytics. The page's Content-Security-Policy, built into `index.html`, blocks connections anywhere else.

If your site is served over HTTPS, browsers only allow plain-`http` model servers on `localhost`. For a model server elsewhere on your network, serve pawnstorm over plain `http` on that network, or give the server HTTPS.

## 4. Data and offline use

- **Stored only in the visitor's browser:** downloaded models, models they added, saved games and benchmark results. Nothing is uploaded.
- **Offline:** after one visit with a downloaded model, the app opens and plays with the network off.
- **Clearing data:** "Clear all data" (home screen, Settings) removes everything, optionally keeping downloaded models.

## 5. Updating

Rebuild and upload the new `dist/`. Visitors get the new version on their next load after it has been fetched in the background, which is usually the second visit after an update.
