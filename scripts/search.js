// Suche tab of the add page (see add.js): text search via Open Food Facts,
// the recently used products, and the result rows with their inline amount
// editor (grams or servings), which the Barcode tab (barcode.js) reuses.
//
// Suche/Barcode entries also store `grams` + `per100` (the product's per-100g
// values) on the entry itself — day.js's edit modal uses that to let you see
// and change the logged amount later, instead of only raw macro numbers.
// Manuell entries have neither field, and are always edited as raw numbers,
// since there's no underlying product to scale from.

// --- Shared result-row rendering (used by both Suche and Barcode) ---
// Each result has a quick + button (adds 100g instantly, no scrolling/typing)
// and can also be tapped to expand an inline amount editor right underneath
// itself — never a separate section at the bottom of the page.

// A product's per-100g nutriments, normalized to our own {kcal,protein,carbs,fat}
// naming — this is what gets stored on the entry (as `per100`) alongside the
// gram amount used, so day.js's edit modal can later show/change the amount
// instead of just raw macro numbers, for anything added via Suche/Barcode.
function per100Of(product){
  const n = product.nutriments;
  return {
    kcal: n['energy-kcal_100g'] || 0,
    protein: n['proteins_100g'] || 0,
    carbs: n['carbohydrates_100g'] || 0,
    fat: n['fat_100g'] || 0,
  };
}
function scaledMacros(product, grams){
  return scaleFromPer100(per100Of(product), grams);
}
function macroSummary(product, grams){
  const m = scaledMacros(product, grams);
  return `${m.kcal} kcal · ${fmtMacro(m.protein)}g P · ${fmtMacro(m.carbs)}g C · ${fmtMacro(m.fat)}g F`;
}

// --- Units: grams (always), serving (from the source's serving size, e.g.
// "1 scoop = 35 g" for protein powder).
// The amount editor counts in the selected unit, but the entry itself always
// stores grams, so editing and the macro maths stay exactly as they were.

// Gram amount for an amount typed in a given unit. Anything missing a weight
// for that unit just yields 0 — the unit option isn't offered in that case.
function gramsForUnit(p, unit, amount){
  if(unit === 'serving') return Math.round(amount * (p.serving_quantity || 0));
  return amount;
}
function gramsFor(container, p, idx){
  const amount = Number(container.querySelector(`.grams-input[data-idx="${idx}"]`).value) || 0;
  const unit = container.querySelector(`.unit-select[data-idx="${idx}"]`).value;
  return gramsForUnit(p, unit, amount);
}

// The unit choices for one row: grams always, plus the serving if the source
// gives a serving size (Open Food Facts' serving_quantity)
function unitOptionsHtml(p){
  const opts = [`<option value="g">g</option>`];
  if(p.serving_quantity > 0){
    opts.push(`<option value="serving">${t('unitServing')} (${Math.round(p.serving_quantity)} g)</option>`);
  }
  return opts.join('');
}

// Shows the gram equivalent (when not already in grams) next to the macros
function updateDetailPreview(container, p, idx){
  const unit = container.querySelector(`.unit-select[data-idx="${idx}"]`).value;
  const grams = gramsFor(container, p, idx);
  const prefix = unit === 'g' ? '' : `≈ ${grams} g · `;
  container.querySelector(`.detail-macros[data-idx="${idx}"]`).textContent = prefix + macroSummary(p, grams);
}

function buildResultRow(p, idx){
  const kcal100 = Math.round(p.nutriments['energy-kcal_100g']);
  const wrap = document.createElement('div');
  wrap.className = 'search-result-wrap';
  wrap.innerHTML = `
    <div class="meal search-result" data-idx="${idx}">
      <div>
        <div class="name">${escapeHtml(p.product_name)}</div>
        <div class="macros">${escapeHtml(p.brands || '')}</div>
      </div>
      <div class="meal-right">
        <span class="kcalval">${kcal100} kcal/100g</span>
        <button class="quick-add-btn" data-idx="${idx}" title="${t('addBtn')}">+</button>
      </div>
    </div>
    <div class="search-result-detail hidden" data-idx="${idx}">
      <div class="row">
        <div class="macrocell">
          <label class="mini">${t('searchAmount')}</label>
          <input type="number" class="grams-input" data-idx="${idx}" value="100" min="1">
        </div>
        <div class="macrocell">
          <label class="mini">${t('searchUnit')}</label>
          <select class="unit-select" data-idx="${idx}">${unitOptionsHtml(p)}</select>
        </div>
      </div>
      <div class="detail-macros" data-idx="${idx}">${macroSummary(p, 100)}</div>
      <button class="add-submit confirm-add-btn" data-idx="${idx}">${t('addBtn')}</button>
    </div>
  `;
  return wrap;
}
function renderResultRows(container, products, emptyKey){
  if(products.length === 0){
    container.innerHTML = `<div class="search-hint">${t(emptyKey)}</div>`;
    return;
  }
  container.innerHTML = '';
  products.forEach((p, idx) => container.appendChild(buildResultRow(p, idx)));
}

// Expands/collapses the inline amount editor for one result within a
// container, closing any other open one in that same container. Returns
// whether it was just opened.
function toggleResultDetail(container, idx){
  const target = container.querySelector(`.search-result-detail[data-idx="${idx}"]`);
  const wasHidden = target.classList.contains('hidden');
  container.querySelectorAll('.search-result-detail').forEach((d) => d.classList.add('hidden'));
  if(wasHidden){
    target.classList.remove('hidden');
    const gramsInput = target.querySelector('.grams-input');
    gramsInput.focus();
    gramsInput.select();
  }
  return wasHidden;
}

// Wires the quick-add / expand / confirm / live-preview interactions for one
// results container. `getProducts` is called lazily so it always reads the
// current array (search results get replaced on every new search)
function wireResultContainer(containerId, getProducts){
  const container = document.getElementById(containerId);
  container.addEventListener('click', async (e) => {
    const quickBtn = e.target.closest('.quick-add-btn');
    if(quickBtn){
      const p = getProducts()[Number(quickBtn.getAttribute('data-idx'))];
      rememberProduct(p);
      await addEntry({ name: p.product_name, grams: 100, per100: per100Of(p), ...scaledMacros(p, 100) });
      return;
    }
    const confirmBtn = e.target.closest('.confirm-add-btn');
    if(confirmBtn){
      const idx = Number(confirmBtn.getAttribute('data-idx'));
      const p = getProducts()[idx];
      const grams = gramsFor(container, p, idx);
      rememberProduct(p);
      await addEntry({ name: p.product_name, grams, per100: per100Of(p), ...scaledMacros(p, grams) });
      return;
    }
    const row = e.target.closest('.search-result');
    if(row){
      const idx = Number(row.getAttribute('data-idx'));
      toggleResultDetail(container, idx);
    }
  });
  container.addEventListener('input', (e) => {
    const gramsInput = e.target.closest('.grams-input');
    if(!gramsInput) return;
    const idx = Number(gramsInput.getAttribute('data-idx'));
    updateDetailPreview(container, getProducts()[idx], idx);
  });
  container.addEventListener('change', (e) => {
    const unitSelect = e.target.closest('.unit-select');
    if(!unitSelect) return;
    // Switching unit resets the amount to something sensible for it:
    // 100 g, or one serving
    const idx = Number(unitSelect.getAttribute('data-idx'));
    container.querySelector(`.grams-input[data-idx="${idx}"]`).value = unitSelect.value === 'g' ? 100 : 1;
    updateDetailPreview(container, getProducts()[idx], idx);
  });
}

// --- Suche tab: text search via Open Food Facts ---
// Open Food Facts is German-language friendly (most products are German
// packaging with German names), so it's the only source. OFF ranks by
// popularity, so a very short query like "Ei" is flooded by "Eis", Mayo, etc.
// and the eggs never make the top 50. QUERY_ALIASES adds the plural form for
// such queries, so both are searched and merged.
let searchResults = [];

const QUERY_ALIASES = { ei: ['eier'] };

// --- Recently used / scanned products ---
// Every product that was added or scanned is remembered (newest first), so
// it can be found again without searching — shown at the top of the Suche tab
// when it's empty, and ranked above fresh results when it matches a search.
const RECENT_KEY = 'fuellog:recentProducts';
const RECENT_MAX = 30;

function loadRecent(){
  // Entries saved before USDA was removed are dropped (they carry an fdcId)
  try{ return (JSON.parse(localStorage.getItem(RECENT_KEY)) || []).filter((r) => !r.fdcId); }catch(e){ return []; }
}
function productKey(p){
  return `${p.product_name}|${p.brands || ''}`;
}
function rememberProduct(p){
  // Only the fields needed to rebuild the row and scale the macros — no
  // transient loading flags
  const clean = {
    product_name: p.product_name,
    brands: p.brands,
    nutriments: p.nutriments,
    serving_quantity: p.serving_quantity,
  };
  const key = productKey(clean);
  const list = [clean, ...loadRecent().filter((r) => productKey(r) !== key)].slice(0, RECENT_MAX);
  try{ localStorage.setItem(RECENT_KEY, JSON.stringify(list)); }catch(e){}
}

// Shows the recently used products as the idle content of the Suche tab —
// or, with a query, those of them that match it. This is what the first
// keystroke shows: an instant, local-only result from what's already been
// used before, well before the network search (only triggered by Suchen/
// Enter — see runSearch) has a chance to answer.
function showRecents(query){
  const resultsEl = document.getElementById('searchResults');
  const all = loadRecent();
  searchResults = query
    ? all.filter((r) => relevanceScore(r.product_name, query) > 0)
        .sort((a, b) => relevanceScore(b.product_name, query) - relevanceScore(a.product_name, query))
    : all;
  if(searchResults.length === 0){ resultsEl.innerHTML = ''; return; }
  renderResultRows(resultsEl, searchResults, 'searchNoResults');
  resultsEl.insertAdjacentHTML('afterbegin', `<div class="search-section-label">${t('recentLabel')}</div>`);
}

function resetSearchTab(){
  document.getElementById('searchInput').value = '';
  showRecents();
}

async function fetchOffResults(query){
  const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(query)}&search_simple=1&action=process&json=1&page_size=50&fields=product_name,brands,nutriments,serving_quantity`;
  const getJson = async () => {
    const res = await fetch(url);
    if(!res.ok) throw new Error('off bad response');
    return res.json();
  };
  // Open Food Facts occasionally answers 503 for a moment (and such an error
  // response comes without CORS headers, so the browser reports it as a failed
  // fetch) — one retry after a short pause covers that
  let data;
  try{ data = await getJson(); }
  catch(e){
    await new Promise((r) => setTimeout(r, 800));
    data = await getJson();
  }
  // Only keep products that actually have a name and a positive kcal/100g
  // value — Open Food Facts entries are user-submitted and often incomplete,
  // and a 0 kcal entry is essentially always missing data, not a real food
  return (data.products || []).filter(
    (p) => p.product_name && p.nutriments && p.nutriments['energy-kcal_100g'] > 0
  );
}

// Open Food Facts ranks by popularity, not by how well a name matches the query,
// so this re-scores results by name: "Eier" (starts with "ei") ranks above a
// long name that only contains "ei" somewhere inside.
function relevanceScore(name, query){
  const n = (name || '').toLowerCase();
  const q = query.toLowerCase().trim();
  if(!q) return 0;
  if(n === q) return 100;
  if(n.startsWith(q)) return 80 - Math.min(20, n.length - q.length);
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if(new RegExp(`\\b${escaped}\\b`).test(n)) return 60 - Math.min(30, n.length - q.length);
  if(n.includes(q)) return 20 - Math.min(15, n.length - q.length);
  return 0;
}

async function runSearch(){
  const query = document.getElementById('searchInput').value.trim();
  const resultsEl = document.getElementById('searchResults');
  clearBarcodeResults();
  if(!query){ showRecents(); return; }

  resultsEl.innerHTML = `<div class="loading">${t('searching')}</div>`;
  const terms = [query, ...(QUERY_ALIASES[query.toLowerCase()] || [])];
  const outcomes = await Promise.allSettled(terms.map(fetchOffResults));
  if(outcomes.every((o) => o.status === 'rejected')){
    resultsEl.innerHTML = `<div class="search-hint">${t('searchError')}</div>`;
    return;
  }

  // Merge the query's own results with its aliases', dropping duplicates. Alias
  // hits get a small ranking boost: for "Ei" the plural results are what's meant,
  // and a name like "Eis" would otherwise rank just above "Eier" by letter count.
  const seen = new Set();
  const boosted = new Set();
  const offResults = [];
  outcomes.forEach((o, i) => {
    if(o.status !== 'fulfilled') return;
    o.value.forEach((p) => {
      const key = productKey(p);
      if(seen.has(key)) return;
      seen.add(key);
      if(i > 0) boosted.add(key);
      offResults.push(p);
    });
  });
  const score = (p) => relevanceScore(p.product_name, query) + (boosted.has(productKey(p)) ? 10 : 0);

  // Recently used products that match the query go first, and are dropped from
  // the fresh results so the same product doesn't appear twice
  const recents = loadRecent()
    .filter((r) => relevanceScore(r.product_name, query) > 0)
    .sort((a, b) => relevanceScore(b.product_name, query) - relevanceScore(a.product_name, query));
  const recentKeys = new Set(recents.map(productKey));
  const fresh = offResults
    .filter((p) => !recentKeys.has(productKey(p)))
    .sort((a, b) => score(b) - score(a));
  searchResults = [...recents, ...fresh];

  renderResultRows(resultsEl, searchResults, 'searchNoResults');
}

document.getElementById('searchBtn').addEventListener('click', runSearch);
document.getElementById('searchInput').addEventListener('keydown', (e) => {
  if(e.key === 'Enter'){ e.preventDefault(); runSearch(); }
});
// Every keystroke re-filters the recently used products locally — no network
// request, so it's instant. The actual Open Food Facts search only ever
// happens via runSearch (Suchen button / Enter), which overwrites this.
document.getElementById('searchInput').addEventListener('input', () => {
  clearBarcodeResults();
  showRecents(document.getElementById('searchInput').value.trim());
});
wireResultContainer('searchResults', () => searchResults);
