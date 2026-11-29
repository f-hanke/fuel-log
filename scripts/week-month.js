// Week and month views: navigation between periods, the day/week/month panel
// switcher, and the month view's list/heatmap rendering.

// Week/month are only ever reached from their preview card on the day view,
// and only ever go back to the day view — no more cross-navigation between
// the two, so each just has the one "Zurück zum Tag" button.
document.getElementById('toggleWeek').addEventListener('click', async ()=>{
  showView('week');
  weekOffset = 0; // always open on the current week, not wherever we left off last time
  await renderWeek();
});
document.getElementById('toggleWeekBack').addEventListener('click', ()=> showView('day'));

document.getElementById('toggleMonth').addEventListener('click', async ()=>{
  showView('month');
  monthOffset = 0;
  await renderMonth();
});
document.getElementById('toggleMonthBack').addEventListener('click', ()=> showView('day'));

// 0 = the calendar week containing today, -1 = one week earlier, +1 = one week later, ...
let weekOffset = 0;
document.getElementById('prevWeek').addEventListener('click', async ()=>{
  weekOffset -= 1;
  await renderWeek();
});
document.getElementById('nextWeek').addEventListener('click', async ()=>{
  weekOffset += 1;
  await renderWeek();
});

// Week-view render: builds the Mon-Sun calendar week for the current weekOffset,
// loads each day's entries, shows the weekly kcal/protein average and a per-day kcal bar list
async function renderWeek(){
  const listEl = document.getElementById('weekList');
  listEl.innerHTML = `<div class="loading">${t('loadingWeek')}</div>`;

  // Find that week's Monday, regardless of which weekday "today" is, then shift
  // by weekOffset full weeks to navigate to earlier/later weeks
  const today = new Date();
  const dow = today.getDay(); // 0=So, 1=Mo, ... 6=Sa
  const diffToMonday = (dow === 0 ? -6 : 1 - dow);
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() + diffToMonday + weekOffset*7);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  document.getElementById('weekRangeText').textContent =
    `${monday.getDate()}.${monday.getMonth()+1}. – ${sunday.getDate()}.${sunday.getMonth()+1}.`;

  const days = [];
  for(let i=0; i<7; i++){
    days.push(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i));
  }

  const results = [];
  const allEntries = [];
  for(const d of days){
    const entries = await loadEntries(d);
    allEntries.push(...entries);
    results.push({ date: d, totals: sumEntries(entries), logged: entries.length>0 });
  }
  setTopSources('weekTopSources', allEntries);

  const loggedDays = results.filter(r=>r.logged);
  const avgKcal = loggedDays.length ? Math.round(loggedDays.reduce((s,r)=>s+r.totals.kcal,0)/loggedDays.length) : 0;
  const avgProtein = loggedDays.length ? Math.round(loggedDays.reduce((s,r)=>s+r.totals.protein,0)/loggedDays.length) : 0;

  document.getElementById('wsKcalAvg').textContent = avgKcal;
  document.getElementById('wsProteinAvg').textContent = avgProtein + 'g';
  document.getElementById('wsDaysLogged').textContent = loggedDays.length + '/7';
  document.getElementById('wsWeightChange').textContent = fmtWeightDelta(weightChangeInRange(monday, sunday));

  listEl.innerHTML = '';
  results.forEach(r=>{
    const row = document.createElement('div');
    row.className = 'week-day'
      + (isSameDay(r.date, new Date()) ? ' is-today' : '')
      + (isSameDay(r.date, currentDate) ? ' selected' : '');
    row.innerHTML = `
      <div class="wd-label">${t('dow')[r.date.getDay()]}<span class="wd-date">${r.date.getDate()}.${r.date.getMonth()+1}.</span></div>
      <div class="wd-bar-track"><div class="wd-bar-fill" style="width:${pct(r.totals.kcal, TARGETS.kcal)}%"></div></div>
      <div class="wd-kcal">${r.logged ? Math.round(r.totals.kcal) : '–'}</div>
    `;
    row.addEventListener('click', () => jumpToDay(r.date));
    listEl.appendChild(row);
  });
}

// 0 = the calendar month containing today, -1 = one month earlier, +1 = one month later, ...
let monthOffset = 0;

document.getElementById('prevMonth').addEventListener('click', async ()=>{
  monthOffset -= 1;
  await renderMonth();
});
document.getElementById('nextMonth').addEventListener('click', async ()=>{
  monthOffset += 1;
  await renderMonth();
});

// How "on target" a day was, bucketed into a heatmap color class
function heatClass(logged, kcalPct){
  if(!logged) return 'hm-empty';
  if(kcalPct < 50) return 'hm-low';
  if(kcalPct < 80) return 'hm-mid';
  if(kcalPct <= 115) return 'hm-good';
  return 'hm-over';
}

// Month-view render: builds every day of the current monthOffset's calendar month,
// shows the monthly kcal/protein average, and renders the heatmap
async function renderMonth(){
  const heatEl = document.getElementById('monthHeatmap');
  heatEl.innerHTML = `<div class="loading">${t('loadingMonth')}</div>`;

  const base = new Date();
  const first = new Date(base.getFullYear(), base.getMonth() + monthOffset, 1);
  const year = first.getFullYear(), month = first.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  document.getElementById('monthRangeText').textContent = `${t('mon')[month]} ${year}`;

  const days = [];
  for(let d=1; d<=daysInMonth; d++){
    days.push(new Date(year, month, d));
  }

  const results = [];
  const allEntries = [];
  for(const d of days){
    const entries = await loadEntries(d);
    allEntries.push(...entries);
    results.push({ date: d, totals: sumEntries(entries), logged: entries.length>0 });
  }
  setTopSources('monthTopSources', allEntries);

  const loggedDays = results.filter(r=>r.logged);
  const avgKcal = loggedDays.length ? Math.round(loggedDays.reduce((s,r)=>s+r.totals.kcal,0)/loggedDays.length) : 0;
  const avgProtein = loggedDays.length ? Math.round(loggedDays.reduce((s,r)=>s+r.totals.protein,0)/loggedDays.length) : 0;

  document.getElementById('msKcalAvg').textContent = avgKcal;
  document.getElementById('msProteinAvg').textContent = avgProtein + 'g';
  document.getElementById('msDaysLogged').textContent = loggedDays.length + '/' + daysInMonth;
  document.getElementById('msWeightChange').textContent =
    fmtWeightDelta(weightChangeInRange(first, new Date(year, month, daysInMonth)));

  // A Mon-Sun calendar grid, cell color = how close that day was to target
  heatEl.innerHTML = '';
  const grid = document.createElement('div');
  grid.className = 'heatmap-grid';

  [1,2,3,4,5,6,0].forEach((dowIdx) => {
    const h = document.createElement('div');
    h.className = 'heatmap-dow';
    h.textContent = t('dow')[dowIdx];
    grid.appendChild(h);
  });

  const leadingBlanks = (first.getDay() === 0) ? 6 : first.getDay() - 1;
  for(let i=0; i<leadingBlanks; i++){
    const blank = document.createElement('div');
    blank.className = 'heatmap-cell hm-blank';
    grid.appendChild(blank);
  }
  results.forEach(r=>{
    const cell = document.createElement('div');
    const kcalPct = pct(r.totals.kcal, TARGETS.kcal);
    cell.className = 'heatmap-cell ' + heatClass(r.logged, kcalPct) + (isSameDay(r.date, new Date()) ? ' is-today' : '');
    cell.textContent = r.date.getDate();
    if(r.logged) cell.title = `${Math.round(r.totals.kcal)} kcal`;
    cell.addEventListener('click', () => jumpToDay(r.date));
    grid.appendChild(cell);
  });
  heatEl.appendChild(grid);

  const legend = document.createElement('div');
  legend.className = 'heatmap-legend';
  legend.innerHTML = `
    <span class="sw" style="background:var(--bg-panel);border:1px solid var(--line)"></span>${t('legendNone')}
    <span class="sw" style="background:rgba(var(--lime-rgb),0.45)"></span>${t('legendUnder')}
    <span class="sw" style="background:var(--lime)"></span>${t('legendOnTarget')}
    <span class="sw" style="background:var(--amber)"></span>${t('legendOver')}
  `;
  heatEl.appendChild(legend);
}

// --- Top-Quellen (week and month view) ---
// Which foods contributed most of the period's kcal / protein / carbs / fat.
// Entries are grouped by name (case-insensitive), so "Skyr" logged on four
// days is one row with "4×". Top 5 by the chosen value, each with its share
// of the period total, plus one line for everything else. One metric choice
// for both views; each view keeps its own entries to re-render on a switch.
const TOP_SOURCES_MAX = 5;
let topMetric = 'kcal';
const topSourcesEntries = {};

function setTopSources(containerId, entries){
  topSourcesEntries[containerId] = entries;
  renderTopSources(containerId);
}

function renderTopSources(containerId){
  const wrap = document.getElementById(containerId);
  const entries = topSourcesEntries[containerId] || [];
  const total = entries.reduce((s, e) => s + (Number(e[topMetric]) || 0), 0);
  // No entries at all: the whole section is hidden
  wrap.classList.toggle('hidden', entries.length === 0);
  wrap.querySelectorAll('.top-metric .mode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-metric') === topMetric);
  });
  const listEl = wrap.querySelector('.top-list');
  if(!(total > 0)){
    listEl.innerHTML = `<div class="top-empty">${t('topSourcesNone')}</div>`;
    return;
  }

  const groups = new Map();
  entries.forEach((e) => {
    const name = (e.name || t('meal')).trim();
    const key = name.toLowerCase();
    const g = groups.get(key) || { name, count: 0, value: 0 };
    g.count += 1;
    g.value += Number(e[topMetric]) || 0;
    groups.set(key, g);
  });
  const ranked = [...groups.values()].filter((g) => g.value > 0).sort((a, b) => b.value - a.value);
  const top = ranked.slice(0, TOP_SOURCES_MAX);
  const rest = total - top.reduce((s, g) => s + g.value, 0);

  const fmtValue = (v) => topMetric === 'kcal' ? `${Math.round(v)} kcal` : `${fmtGramsShort(v)} g`;
  const share = (v) => Math.round(v / total * 100);
  listEl.innerHTML = top.map((g) => `
    <div class="top-row">
      <div class="top-name"><span class="name">${escapeHtml(g.name)}</span>${g.count > 1 ? `<span class="top-count">${g.count}×</span>` : ''}</div>
      <div class="top-value">${fmtValue(g.value)} · ${share(g.value)} %</div>
      <div class="top-bar"><div style="width:${Math.max(2, share(g.value))}%"></div></div>
    </div>`).join('')
    + (rest > 0.5 ? `
    <div class="top-row top-rest">
      <div class="top-name">${t('topSourcesRest')}</div>
      <div class="top-value">${fmtValue(rest)} · ${share(rest)} %</div>
    </div>` : '');
}

document.querySelectorAll('.top-sources .top-metric').forEach((toggle) => {
  toggle.addEventListener('click', (e) => {
    const btn = e.target.closest('.mode-btn');
    if(!btn) return;
    topMetric = btn.getAttribute('data-metric');
    Object.keys(topSourcesEntries).forEach(renderTopSources);
  });
});

// --- Day view preview cards ---
// Lightweight versions of renderWeek/renderMonth's own averages — just the
// current (offset-0) week/month, no day-by-day rows, so the day view doesn't
// pay for building a list it isn't showing.
async function renderWeekPreview(){
  const today = new Date();
  const dow = today.getDay();
  const diffToMonday = (dow === 0 ? -6 : 1 - dow);
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() + diffToMonday);

  const results = [];
  for(let i=0; i<7; i++){
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const entries = await loadEntries(d);
    results.push({ date: d, totals: sumEntries(entries), logged: entries.length > 0 });
  }
  const loggedDays = results.filter((r) => r.logged);
  const avgKcal = loggedDays.length ? Math.round(loggedDays.reduce((s, r) => s + r.totals.kcal, 0) / loggedDays.length) : 0;

  document.getElementById('weekPreviewStats').textContent = loggedDays.length
    ? `Ø ${avgKcal} kcal · ${loggedDays.length}/7 ${t('wsDaysLogged')}`
    : t('previewEmpty');

  // A thin bar per day — height is that day's % of the kcal target, so the
  // shape of the week is visible at a glance, not just the average number
  document.getElementById('weekPreviewBars').innerHTML = results.map((r) => {
    const h = r.logged ? Math.max(6, pct(r.totals.kcal, TARGETS.kcal)) : 4;
    const cls = 'preview-bar' + (r.logged ? ' has-data' : '') + (isSameDay(r.date, today) ? ' is-today' : '');
    return `<div class="${cls}" style="height:${h}%"></div>`;
  }).join('');
}

async function renderMonthPreview(){
  const today = new Date();
  const year = today.getFullYear(), month = today.getMonth();
  const first = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const results = [];
  for(let d=1; d<=daysInMonth; d++){
    const day = new Date(year, month, d);
    const entries = await loadEntries(day);
    results.push({ date: day, totals: sumEntries(entries), logged: entries.length > 0 });
  }
  const loggedDays = results.filter((r) => r.logged);
  const avgKcal = loggedDays.length ? Math.round(loggedDays.reduce((s, r) => s + r.totals.kcal, 0) / loggedDays.length) : 0;

  document.getElementById('monthPreviewStats').textContent = loggedDays.length
    ? `Ø ${avgKcal} kcal · ${loggedDays.length}/${daysInMonth} ${t('wsDaysLogged')}`
    : t('previewEmpty');

  // Same color buckets as the real heatmap (heatClass, above), just smaller
  // and without day numbers — a glance at the month's shape, not the detail
  const gridEl = document.getElementById('monthPreviewGrid');
  gridEl.innerHTML = '';
  const leadingBlanks = (first.getDay() === 0) ? 6 : first.getDay() - 1;
  for(let i=0; i<leadingBlanks; i++){
    const blank = document.createElement('div');
    blank.className = 'preview-cell hm-blank';
    gridEl.appendChild(blank);
  }
  results.forEach((r) => {
    const cell = document.createElement('div');
    cell.className = 'preview-cell ' + heatClass(r.logged, pct(r.totals.kcal, TARGETS.kcal));
    gridEl.appendChild(cell);
  });
}
