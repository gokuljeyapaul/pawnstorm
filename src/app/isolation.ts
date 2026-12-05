// Registers the isolation shim (public/sw.js) under the app's base path and reloads once when it
// first takes control, so the page becomes cross-origin isolated. `?nosw=1` turns the shim off
// (and removes it), which is also how the single-threaded path is tested (A30).
const RELOADED = 'pawnstorm-sw-reload';

/** Resolves true when a reload is on its way (the caller should not start the app). */
export async function ensureIsolation(): Promise<boolean> {
  if (!('serviceWorker' in navigator)) return false;
  const base = import.meta.env.BASE_URL;
  if (new URLSearchParams(location.search).get('nosw') === '1') {
    const reg = await navigator.serviceWorker.getRegistration(base);
    await reg?.unregister();
    return false;
  }
  if (crossOriginIsolated) { sessionStorage.removeItem(RELOADED); }
  try {
    // the build id in the script URL makes each deploy install a fresh worker and app-shell copy
    await navigator.serviceWorker.register(`${base}sw.js?v=${__BUILD_ID__}`, { scope: base });
  } catch { return false; } // single-threaded; the app says so
  if (crossOriginIsolated) return false;
  await navigator.serviceWorker.ready;
  // headers already present (dev server) need no reload; otherwise reload once, never in a loop
  if (!sessionStorage.getItem(RELOADED)) {
    sessionStorage.setItem(RELOADED, '1');
    if (navigator.serviceWorker.controller) location.reload();
    else navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    return true;
  }
  return false;
}
