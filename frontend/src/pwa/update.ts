/** An app back after this long looks for a new version. A trip to the file picker is shorter,
 * so the photos just picked are never lost to a reload. */
const AWAY_MS = 10 * 60_000;

/** Reloads when a new version takes over, and looks for one when the app comes back after a
 * while. A first install takes over a page that already runs the new code, so it does not
 * reload. */
export function keepUpdated() {
  const workers = navigator.serviceWorker;
  if (!workers) return;
  if (workers.controller) workers.addEventListener("controllerchange", () => location.reload());
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hiddenAt = Date.now();
    else if (Date.now() - hiddenAt >= AWAY_MS) void workers.ready.then((r) => r.update());
  });
}
