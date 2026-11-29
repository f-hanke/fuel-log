# Fuel Log

A lightweight nutrition and macro tracker, built as an installable Progressive Web App. No account, no backend, no build step — everything runs in the browser and your data stays in `localStorage` on your device.

**Live:** https://f-hanke.github.io/fuel-log/

## Features

- **Daily tracking** — log meals into Breakfast / Lunch / Dinner / Snacks, with kcal/protein/carbs/fat targets shown as fillable progress rings
- **Three ways to add a food**
  - Search real products via the [Open Food Facts](https://world.openfoodfacts.org/) database, scaled to the amount you ate
  - Scan a barcode with your camera
  - Quick manual entry (name + macros)
- **Saved meals** — create meals (e.g. your usual breakfast) in the add page's Mahlzeiten tab, edit their foods and amounts, and log a whole meal in one tap
- **Week and month overviews**, with a GitHub-style heatmap for the month view
- **Weight tracking** — log body weight over time and see it charted
- **Settings**
  - German / English UI
  - Dark / light theme
  - Editable daily macro targets, or auto-calculate them from body stats (Mifflin-St Jeor)
- **Installable PWA** — add to your home screen, works offline, auto-updates in the background

## Install on your phone

Fuel Log is a PWA, so it installs like an app straight from the browser — no App/Play Store needed.

**iOS (Safari):**
1. Open https://f-hanke.github.io/fuel-log/ in Safari (must be Safari, not Chrome — other iOS browsers can't install PWAs)
2. Tap the **Share** icon
3. Tap **"Add to Home Screen"**, then **Add**

**Android (Chrome):**
1. Open https://f-hanke.github.io/fuel-log/ in Chrome
2. Tap the **⋮** menu
3. Tap **"Add to Home screen"** (or accept the "Install app" prompt if Chrome shows one automatically), then **Add**/**Install**

Either way you get a normal-looking home screen icon that opens full-screen with no browser bar. It works fully offline after the first load, and updates itself in the background the next time you open it with internet access.

## Tech

Plain HTML/CSS/JS, no framework and no build step. State lives in `localStorage`; a Service Worker precaches the app shell and serves it network-first (falling back to cache when offline).

```
index.html
styles.css
sw.js                  service worker (bump CACHE_NAME on every change)
manifest.json           PWA manifest
icons/                  home screen icons
i18n/                   de.js / en.js translation strings
scripts/
  state.js               shared state, i18n, date helpers
  day.js                 day view rendering + edit/delete
  add.js                 add-food page: search / barcode / copy / quick entry
  saved-meals.js         saved meals: Mahlzeiten tab + meal editor
  week-month.js           week + month views, heatmap
  weight.js               weight tracking + chart
  settings.js             settings modal
  main.js                 entry point + service worker registration
```

External dependency: [ZXing](https://github.com/zxing-js/library) (loaded from a CDN) for barcode scanning.

## Running locally

No build step — just serve the folder statically, e.g.:

```
python3 -m http.server 8000
```

then open `http://localhost:8000`. (Opening `index.html` directly via `file://` won't work — the Service Worker requires `http(s)`.)

## Deployment

Hosted on GitHub Pages from the `main` branch. After any change to a cached file, bump `CACHE_NAME` in `sw.js` — otherwise installed/home-screen instances keep serving the old cached version.

## Foto-Schätzung (optional)

"Foto vom Essen" on the Suche tab estimates one meal from a photo (camera or
library, plus an optional note) and logs it as a single editable entry. The
photo goes to a small Cloudflare Worker in `worker/`, which holds the Claude
API key and asks Claude for the estimate. The button stays hidden until
`PHOTO_API_URL` in `scripts/photo.js` is set.

Setup, once:

```sh
cd worker
npm install
npx wrangler login                          # Cloudflare account
npx wrangler secret put ANTHROPIC_API_KEY   # paste the key, never commit it
npx wrangler deploy                         # prints the Worker URL
npm test                                    # offline test, no key needed
```

Then put the Worker URL into `PHOTO_API_URL` and set a monthly spend limit for
the key in the Anthropic Console (the Worker only accepts calls from the app's
origin, but that's no hard cost cap).
