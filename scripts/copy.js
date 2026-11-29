// Kopieren tab of the add page (see add.js).

// --- Übernehmen tab: copy entries already logged on another day ---
// Grouped by meal (breakfast/lunch/dinner/snacks), same as the day view
// itself: each group's header shows a kcal subtotal and a + to copy the
// whole meal in one tap, or tap the header itself to expand it and copy
// entries individually. A copy always lands in the category currently
// selected in addCategory, which may well differ from the source's own.
const CATEGORY_ORDER = ['breakfast', 'lunch', 'dinner', 'snacks'];
const CATEGORY_LABEL_KEYS = { breakfast: 'catBreakfast', lunch: 'catLunch', dinner: 'catDinner', snacks: 'catSnacks' };

let copySourceEntries = [];
// The day currently being browsed in the Übernehmen tab — stepped with ‹ ›
// instead of a date picker, same spirit as the day view's own navigation.
// Never allowed past today: there's nothing to copy from a day that hasn't
// happened yet.
let copySourceDate = new Date();

function resetCopyTab(){
  // Defaults to the day before whichever day is being added to (currentDate),
  // not necessarily today — matters when backfilling a past day too
  copySourceDate = new Date(currentDate.getTime() - 86400000);
  loadCopySource();
}

document.getElementById('copyPrevDay').addEventListener('click', () => {
  copySourceDate = new Date(copySourceDate.getTime() - 86400000);
  loadCopySource();
});
document.getElementById('copyNextDay').addEventListener('click', () => {
  const next = new Date(copySourceDate.getTime() + 86400000);
  if(fmtKey(next) > fmtKey(new Date())) return; // can't browse into the future
  copySourceDate = next;
  loadCopySource();
});

async function loadCopySource(){
  document.getElementById('copyDateText').textContent = fmtLabel(copySourceDate);

  // Flags the source day as "Heute"/"Gestern" when it is one of those — the
  // ‹ › stepper alone makes it easy to lose track of exactly how far back
  // you've gone, same reasoning as the day view's own today-tag
  const tag = document.getElementById('copyDateTag');
  const key = fmtKey(copySourceDate);
  if(key === fmtKey(new Date())){
    tag.textContent = t('today');
    tag.classList.remove('hidden');
  } else if(key === fmtKey(new Date(Date.now() - 86400000))){
    tag.textContent = t('yesterday');
    tag.classList.remove('hidden');
  } else {
    tag.classList.add('hidden');
  }

  copySourceEntries = await loadEntries(copySourceDate);
  renderCopyResults();
}

function renderCopyResults(){
  const resultsEl = document.getElementById('copyResults');
  if(copySourceEntries.length === 0){
    resultsEl.innerHTML = `<div class="search-hint">${t('copyEmpty')}</div>`;
    return;
  }
  resultsEl.innerHTML = '';
  // Keep each entry's index into the flat copySourceEntries array — individual
  // copies (and the edit/delete equivalents elsewhere) always address entries
  // that way, not by position within a single category's own sub-list
  const withIdx = copySourceEntries.map((e, idx) => ({ ...e, idx }));

  CATEGORY_ORDER.forEach((cat) => {
    const entries = withIdx.filter((e) => categoryOf(e) === cat);
    if(entries.length === 0) return;

    const kcalTotal = entries.reduce((s, e) => s + (Number(e.kcal) || 0), 0);
    const group = document.createElement('div');
    group.className = 'meal-group';
    group.innerHTML = `
      <div class="meal-group-header copy-group-toggle" data-category="${cat}">
        <span class="cat-name">${t(CATEGORY_LABEL_KEYS[cat])}</span>
        <span class="cat-meta">
          <span class="cat-kcal">${Math.round(kcalTotal)} kcal</span>
          <span class="group-chevron">▾</span>
          <span class="cat-meta-divider"></span>
          <button class="quick-add-btn copy-group-add" data-category="${cat}" title="${t('addBtn')}">+</button>
        </span>
      </div>
      <div class="copy-group-entries hidden" data-category="${cat}"></div>
    `;
    const entriesEl = group.querySelector('.copy-group-entries');
    entries.forEach((e) => {
      const row = document.createElement('div');
      row.className = 'meal';
      row.innerHTML = `
        <div>
          <div class="name">${escapeHtml(e.name || t('meal'))}</div>
          ${macroChipsHtml(e)}
        </div>
        <div class="meal-right">
          <span class="kcalval">${Math.round(e.kcal) || 0}</span>
          <button class="quick-add-btn copy-entry-add" data-idx="${e.idx}" title="${t('addBtn')}">+</button>
        </div>
      `;
      entriesEl.appendChild(row);
    });
    resultsEl.appendChild(group);
  });
}

// Single delegated listener for the whole tab: a tap can mean "copy this one
// entry", "copy this whole meal", or "expand/collapse this meal" — checked in
// that priority order so the buttons inside a header don't also toggle it
document.getElementById('copyResults').addEventListener('click', async (e) => {
  const entryBtn = e.target.closest('.copy-entry-add');
  if(entryBtn){
    const pushedIdx = await copyEntryToToday(Number(entryBtn.getAttribute('data-idx')));
    markCopied(entryBtn);
    showUndoToast(1, undoAddedEntries([pushedIdx], [entryBtn]));
    return;
  }
  const groupBtn = e.target.closest('.copy-group-add');
  if(groupBtn){
    const cat = groupBtn.getAttribute('data-category');
    const pushedIdxs = await copyGroupToToday(cat);
    markCopied(groupBtn);
    const entryBtns = [...document.querySelectorAll(`.copy-group-entries[data-category="${cat}"] .copy-entry-add`)];
    entryBtns.forEach(markCopied);
    showUndoToast(pushedIdxs.length, undoAddedEntries(pushedIdxs, [groupBtn, ...entryBtns]));
    return;
  }
  const toggle = e.target.closest('.copy-group-toggle');
  if(toggle){
    const cat = toggle.getAttribute('data-category');
    const entriesEl = document.querySelector(`.copy-group-entries[data-category="${cat}"]`);
    const nowHidden = entriesEl.classList.toggle('hidden');
    toggle.querySelector('.group-chevron').textContent = nowHidden ? '▾' : '▴';
  }
});

function markCopied(btn){
  btn.textContent = '✓';
  btn.disabled = true;
  btn.classList.add('copied');
}

// Neither of these navigates back to the day view — copying is often done a
// few entries (or a couple of whole meals) at a time from the same source
// day, so the page stays open (addBack always calls renderDay() on the way
// out to catch up on whatever changed while it was)
// Returns the index the entry landed at (see undoAddedEntries above for why
// an index, not the object itself, is what the undo toast needs)
function pushCopiedEntry(src){
  const { category, ...rest } = src;
  currentEntries.push({ category: document.getElementById('addCategory').value, ...rest });
  return currentEntries.length - 1;
}
async function copyEntryToToday(idx){
  const pushedIdx = pushCopiedEntry(copySourceEntries[idx]);
  await saveEntries(currentDate, currentEntries);
  return pushedIdx;
}
async function copyGroupToToday(category){
  const pushedIdxs = copySourceEntries.filter((e) => categoryOf(e) === category).map(pushCopiedEntry);
  await saveEntries(currentDate, currentEntries);
  return pushedIdxs;
}
