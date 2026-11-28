// Shared state (targets, language, theme) and generic helpers used by every
// view (day.js, week-month.js, settings.js). Loaded first so those files can
// rely on everything here already being defined.

// Daily macro targets. Loaded from localStorage (set via Settings), falling back
// to sensible defaults the first time the app runs.
const DEFAULT_TARGETS = { kcal: 3200, protein: 130, carbs: 460, fat: 90 };
function loadTargets(){
  try{
    const raw = localStorage.getItem('fuellog:targets');
    if(raw){
      const p = JSON.parse(raw);
      return {
        kcal: Number(p.kcal) || DEFAULT_TARGETS.kcal,
        protein: Number(p.protein) || DEFAULT_TARGETS.protein,
        carbs: Number(p.carbs) || DEFAULT_TARGETS.carbs,
        fat: Number(p.fat) || DEFAULT_TARGETS.fat,
      };
    }
  }catch(e){}
  return { ...DEFAULT_TARGETS };
}
let TARGETS = loadTargets();
function saveTargets(newTargets){
  TARGETS = newTargets;
  try{ localStorage.setItem('fuellog:targets', JSON.stringify(newTargets)); }catch(e){}
}

// UI text lives in i18n/de.js and i18n/en.js (loaded before this file), each
// defining a TRANSLATIONS_DE / TRANSLATIONS_EN object. t(key) below looks up
// the active language.
const TRANSLATIONS = { de: TRANSLATIONS_DE, en: TRANSLATIONS_EN };

let lang = localStorage.getItem('fuellog:lang') === 'en' ? 'en' : 'de';
function t(key){ return TRANSLATIONS[lang][key]; }

// Apply the active language to every static (non-rendered) piece of UI text
function applyStaticTranslations(){
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.getAttribute('data-i18n'));
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.getAttribute('data-i18n-placeholder'));
  });
}

// Re-render whichever of day/week/month is currently visible (e.g. after the
// language or targets changed in Settings)
async function refreshCurrentView(){
  if(!document.getElementById('dayView').classList.contains('hidden')) await renderDay();
  if(!document.getElementById('weekView').classList.contains('hidden')) await renderWeek();
  if(!document.getElementById('monthView').classList.contains('hidden')) await renderMonth();
  if(!document.getElementById('weightView').classList.contains('hidden')) await renderWeight();
}

// Switch the active UI language, re-render, and reflect the choice in Settings
async function setLang(newLang){
  lang = newLang;
  localStorage.setItem('fuellog:lang', lang);
  applyStaticTranslations();
  document.getElementById('langDeBtn').classList.toggle('active', lang === 'de');
  document.getElementById('langEnBtn').classList.toggle('active', lang === 'en');
  await refreshCurrentView();
}

// Dark/light theme. The actual <html data-theme="..."> attribute is already set as
// early as possible by the inline script in index.html (to avoid a flash of the
// wrong theme); this just keeps our own state and the Settings buttons in sync.
let theme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
function setTheme(newTheme){
  theme = newTheme;
  try{ localStorage.setItem('fuellog:theme', theme); }catch(e){}
  if(theme === 'light'){
    document.documentElement.setAttribute('data-theme', 'light');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  document.getElementById('themeColorMeta').setAttribute('content', theme === 'light' ? '#F2F2F7' : '#000000');
  document.getElementById('themeDarkBtn').classList.toggle('active', theme === 'dark');
  document.getElementById('themeLightBtn').classList.toggle('active', theme === 'light');
}

// Switches between the day/week/month panels (only one is ever visible at a time)
function showView(view){
  document.getElementById('dayView').classList.toggle('hidden', view !== 'day');
  document.getElementById('datebar').classList.toggle('hidden', view !== 'day');
  document.getElementById('weekView').classList.toggle('hidden', view !== 'week');
  document.getElementById('monthView').classList.toggle('hidden', view !== 'month');
  document.getElementById('weightView').classList.toggle('hidden', view !== 'weight');
  document.getElementById('addView').classList.toggle('hidden', view !== 'add');
  // Nav bar title + tab bar follow the visible page; the add page is a pushed
  // page with its own back button, so it hides both
  const titleKey = { week: 'showWeek', month: 'showMonth', weight: 'showWeight' }[view] || 'tabDay';
  const titleEl = document.getElementById('navTitle');
  titleEl.setAttribute('data-i18n', titleKey);
  titleEl.textContent = t(titleKey);
  document.querySelector('.topbar').classList.toggle('hidden', view === 'add');
  document.getElementById('navAddBtn').classList.toggle('hidden', view !== 'day');
  document.getElementById('tabBar').classList.toggle('hidden', view === 'add');
  document.querySelectorAll('#tabBar .tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === view);
  });
  // All views share one page-level scroll; without this, switching views while
  // scrolled down (e.g. tapping "Gewicht" from partway down the day view) would
  // leave the new view starting at that same scroll offset instead of its top.
  document.querySelector('.wrap').scrollTo(0, 0);
}

// Jump straight to a given day (used when tapping a row/cell in week or month view)
function jumpToDay(d){
  currentDate = new Date(d);
  showView('day');
  renderDay();
}

// Date -> "YYYY-MM-DD", used as the localStorage key suffix for a day's entries
function fmtKey(d){
  const y=d.getFullYear(), m=String(d.getMonth()+1).padStart(2,'0'), day=String(d.getDate()).padStart(2,'0');
  return `${y}-${m}-${day}`;
}
// Date -> human-readable label (in the active language) shown in the date bar
function fmtLabel(d){
  return `${t('dow')[d.getDay()]}, ${d.getDate()}. ${t('mon')[d.getMonth()]} ${d.getFullYear()}`;
}
function isSameDay(a,b){ return fmtKey(a)===fmtKey(b); }
// Inverse of fmtKey: "YYYY-MM-DD" -> local Date. Deliberately not `new Date(key)` —
// that parses as UTC and can shift the calendar day in negative-UTC-offset timezones.
function parseDateKey(key){
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// Load all logged meals for one day from localStorage (empty array if none/corrupt)
async function loadEntries(dateObj){
  const key = 'fuellog:entries:' + fmtKey(dateObj);
  try{
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  }catch(e){
    return [];
  }
}
// Persist one day's meal list to localStorage, keyed by date
async function saveEntries(dateObj, entries){
  const key = 'fuellog:entries:' + fmtKey(dateObj);
  try{
    localStorage.setItem(key, JSON.stringify(entries));
  }catch(e){
    console.error('Speichern fehlgeschlagen', e);
  }
}

// Add up kcal/protein/carbs/fat across a day's meal entries
function sumEntries(entries){
  return entries.reduce((acc,e)=>{
    acc.kcal += Number(e.kcal)||0;
    acc.protein += Number(e.protein)||0;
    acc.carbs += Number(e.carbs)||0;
    acc.fat += Number(e.fat)||0;
    return acc;
  }, {kcal:0,protein:0,carbs:0,fat:0});
}

// Clamp a value's percentage of a target to 0-100, for progress bar widths
function pct(val, target){ return Math.max(0, Math.min(100, Math.round((val/target)*100))); }

// Formats a macro (protein/carbs/fat) gram value with up to 2 decimal places,
// trimming trailing zeros (12 -> "12", 12.5 -> "12.5", 12.34 -> "12.34") — kcal
// stays whole everywhere via Math.round, this is only for the gram macros
function fmtMacro(val){
  return (Number(val) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

// Short gram value for the macro chips: whole grams from 10 g up, one
// decimal below that (0.4 g, 5.6 g, 47 g) — enough precision for a glance
function fmtGramsShort(val){
  const v = Number(val) || 0;
  return v >= 10 ? String(Math.round(v)) : v.toLocaleString(undefined, { maximumFractionDigits: 1 });
}
// The macro line under an entry: optional amount (for entries that have
// grams), then a colored dot + grams for protein, carbs and fat
function macroChipsHtml(e){
  const amount = e.grams != null ? `<span class="mchip">${fmtMacro(e.grams)} g</span>` : '';
  const chip = (cls, key, labelKey) =>
    `<span class="mchip ${cls}" title="${t(labelKey)}"><i></i>${fmtGramsShort(e[key])} g</span>`;
  return `<div class="macros mchips">${amount}${chip('p', 'protein', 'labelProtein')}${chip('c', 'carbs', 'labelCarbs')}${chip('f', 'fat', 'labelFat')}</div>`;
}
// A meal's total macros, written out with labels (this line doubles as the
// legend for the dot colors in the entry rows underneath)
function macroTotalsHtml(totals){
  const chip = (cls, key, labelKey) =>
    `<span class="mchip ${cls}"><i></i>${t(labelKey)} <b>${fmtGramsShort(totals[key])} g</b></span>`;
  return chip('p', 'protein', 'labelProtein') + chip('c', 'carbs', 'labelCarbs') + chip('f', 'fat', 'labelFat');
}

// Scales a normalized {kcal,protein,carbs,fat} per-100g object to a gram amount.
// Used for entries added via Suche/Barcode, which store their product's per100g
// values so the logged amount can still be seen/changed later (day.js's edit
// modal) — unlike Schnelleingabe entries, which only ever store the final totals.
function scaleFromPer100(per100, grams){
  const factor = grams / 100;
  const round2 = (v) => Math.round(v * 100) / 100;
  return {
    kcal: Math.round((per100.kcal || 0) * factor),
    protein: round2((per100.protein || 0) * factor),
    carbs: round2((per100.carbs || 0) * factor),
    fat: round2((per100.fat || 0) * factor),
  };
}

// Escape user-entered meal names before inserting them as innerHTML, to avoid XSS
function escapeHtml(str){
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}
