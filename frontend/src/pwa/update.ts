/** An app back after this long looks for a new version. A trip to the file picker is shorter,
 * so the photos just picked are never lost to a reload. */
const AWAY_MS = 10 * 60_000;

/**
 * Runs a new version as soon as it is there. The service worker takes over on its own
 * (`skipWaiting`), but the open page keeps running the old code until it loads again, so it
 * reloads when a new worker takes over. A first install takes over a page that already runs
 * the new code, so it does not reload. The installed app on a phone is rarely loaded afresh,
 * so it also looks for a new version when it comes back after a while.
 */
export function keepUpdated() {
  const workers = navigator.serviceWorker;
  if (!workers) return;
  const updating = workers.controller !== null;
  workers.addEventListener("controllerchange", () => {
    if (updating) location.reload();
  });
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt >= AWAY_MS) {
      void workers.getRegistration().then((registration) => registration?.update());
    }
  });
}
