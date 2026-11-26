// Entry point: initial render, and PWA service worker registration/updating.
// Loaded last, after every view module is ready.

applyStaticTranslations();
renderDay();

// Tab bar: Woche/Monat/Gewicht open exactly like their summary cards on the
// day view do (those handlers reset the period to the current one), so the
// tabs just reuse them
document.querySelectorAll('#tabBar .tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.getAttribute('data-tab');
    if(tab === 'day'){ showView('day'); renderDay(); return; }
    const card = { week: 'toggleWeek', month: 'toggleMonth', weight: 'toggleWeight' }[tab];
    document.getElementById(card).click();
  });
});

if ("serviceWorker" in navigator) {
  let swRegistration = null;

  window.addEventListener("load", () => {
    // updateViaCache:'none' tells the browser to never reuse an HTTP-cached copy of
    // sw.js for update checks — always hit the network, so stale CDN/browser caching
    // can't hide a new version from us
    navigator.serviceWorker.register("sw.js", { updateViaCache: 'none' }).then((reg) => {
      swRegistration = reg;
      // Force a fresh check for a newer sw.js every time the app is opened,
      // instead of waiting for the browser's own (slow/unreliable) update timer
      reg.update();
    }).catch(() => {});
  });

  // iOS home-screen apps are often just "resumed" from the background instead of
  // getting a real page load (the load listener above never fires again), so also
  // re-check for updates whenever the app becomes visible/foregrounded again
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && swRegistration) {
      swRegistration.update();
    }
  });
  window.addEventListener("pageshow", () => {
    if (swRegistration) swRegistration.update();
  });

  // Once a new service worker takes control (new version activated),
  // reload automatically so the update is visible without closing the app —
  // this never touches localStorage, so logged meals are never affected.
  // Only do this for a genuine update though: "controllerchange" also fires
  // the very first time a service worker is ever installed for this page
  // (there's no real update to show then, the page just loaded normally a
  // moment ago). Reloading on that first-ever install is pointless at best —
  // and if the browser can't persist the registration (private browsing,
  // storage pressure, some iOS Safari / PWA situations), it installs "fresh"
  // on every single visit, so that pointless reload becomes a permanent
  // reload loop. hadController (read before any of this can happen) tells
  // the two cases apart.
  const hadController = !!navigator.serviceWorker.controller;
  let reloadedForUpdate = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloadedForUpdate) return;
    reloadedForUpdate = true;
    window.location.reload();
  });
}
