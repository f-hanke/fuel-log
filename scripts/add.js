// Add-food page (a full view, not a popup — opened via the green + in the
// tab bar or by tapping a category's + on the day view). This file is the
// page itself: opening it, the tab switcher, pick mode (the page as a food
// picker for the meal editor), addEntry() + the undo toast, and the Manuell
// tab. Each other tab lives in its own file, loaded right after this one:
//  - search.js: Suche (Open Food Facts text search, recently used products)
//    and the result rows + amount editor shared with Barcode
//  - barcode.js: Barcode (camera scan, then lookup by code)
//  - saved-meals.js: Mahlzeiten
//  - copy.js: Kopieren (entries already logged on another day)
//  - photo.js: "Foto vom Essen" on the Suche tab
// Suche, Barcode, Manuell and the photo estimate all end up calling
// addEntry() to append to currentEntries (from day.js), save, and return to
// the day view. Kopieren is the exception: it stays open after each copy so
// several entries can be pulled from the same source day in one go.

function defaultCategoryByTime(){
  const h = new Date().getHours();
  if(h < 11) return 'breakfast';
  if(h < 15) return 'lunch';
  if(h < 20) return 'dinner';
  return 'snacks';
}

// Opens the add page pre-set to the given category, always starting on the
// search tab with all four tabs reset to a blank state
function openAddPage(category){
  setPickMode(null);
  document.getElementById('addCategory').value = category;
  switchAddTab('search');
  resetSearchTab();
  resetBarcodeTab();
  resetCopyTab();
  resetMealsTab();
  resetQuickTab();
  showView('add');
}

// --- Pick mode: the add page as a food picker for the meal editor
// (saved-meals.js). Suche/Scan/Manuell work as usual, but the chosen food is
// handed to pick.onPick instead of being logged for the day; the category
// picker and the Mahlzeiten/Kopieren tabs are hidden since they don't apply.
let pick = null;
function setPickMode(p){
  pick = p;
  const on = !!p;
  document.getElementById('addCategoryRow').classList.toggle('hidden', on);
  document.getElementById('addModeMeals').classList.toggle('hidden', on);
  document.getElementById('addModeCopy').classList.toggle('hidden', on);
  const title = document.getElementById('addNavTitle');
  title.setAttribute('data-i18n', on ? 'addFoodBtn' : 'sectionAdd');
  title.textContent = t(on ? 'addFoodBtn' : 'sectionAdd');
}
function openFoodPicker(p){
  setPickMode(p);
  switchAddTab('search');
  resetSearchTab();
  resetBarcodeTab();
  resetQuickTab();
  showView('add');
}

document.getElementById('tabAddBtn').addEventListener('click', ()=>{
  openAddPage(defaultCategoryByTime());
});
// Tapping a meal's own + opens the add page pre-set to that category;
// tapping anywhere else on the header just expands/collapses its list
document.querySelectorAll('.meal-group-header').forEach((header)=>{
  header.addEventListener('click', (e)=>{
    const category = header.getAttribute('data-category');
    if(e.target.closest('.cat-add-btn')){
      openAddPage(category);
    } else {
      toggleMealGroup(category);
    }
  });
});
document.getElementById('addBack').addEventListener('click', ()=>{
  stopScan();
  if(pick){
    const { onCancel } = pick;
    setPickMode(null);
    onCancel();
    return;
  }
  showView('day');
  // Übernehmen can silently add several entries while this page stays open
  // (see copyEntryToToday) — always refresh so none of that is stale once back
  renderDay();
});

function switchAddTab(tab){
  document.getElementById('addModeSearch').classList.toggle('active', tab === 'search');
  document.getElementById('addModeBarcode').classList.toggle('active', tab === 'barcode');
  document.getElementById('addModeMeals').classList.toggle('active', tab === 'meals');
  document.getElementById('addModeCopy').classList.toggle('active', tab === 'copy');
  document.getElementById('addModeQuick').classList.toggle('active', tab === 'quick');
  document.getElementById('addSearchTab').classList.toggle('hidden', tab !== 'search');
  document.getElementById('addBarcodeTab').classList.toggle('hidden', tab !== 'barcode');
  document.getElementById('addMealsTab').classList.toggle('hidden', tab !== 'meals');
  document.getElementById('addCopyTab').classList.toggle('hidden', tab !== 'copy');
  document.getElementById('addQuickTab').classList.toggle('hidden', tab !== 'quick');
  if(tab !== 'barcode') stopScan();
}
document.getElementById('addModeSearch').addEventListener('click', ()=> switchAddTab('search'));
document.getElementById('addModeBarcode').addEventListener('click', ()=> switchAddTab('barcode'));
document.getElementById('addModeMeals').addEventListener('click', ()=> switchAddTab('meals'));
document.getElementById('addModeCopy').addEventListener('click', ()=> switchAddTab('copy'));
document.getElementById('addModeQuick').addEventListener('click', ()=> switchAddTab('quick'));

// --- Undo toast: a brief "Rückgängig" affordance after adding, shared by
// all four tabs. Suche/Barcode/Schnelleingabe all funnel through addEntry()
// below; Übernehmen is wired separately where it copies entries, since it
// doesn't navigate away and can add several entries in one tap (a whole meal).
let undoToastTimer = null;
// `text` optionally overrides the default "Hinzugefügt" / "n Einträge
// hinzugefügt" message (used e.g. by saved-meals.js for "Mahlzeit gespeichert")
function showUndoToast(count, onUndo, text){
  const toastEl = document.getElementById('undoToast');
  document.getElementById('undoToastText').textContent = text ||
    (count > 1 ? `${count} ${t('entriesAddedSuffix')}` : t('entryAdded'));

  // Replacing the button swaps out any previous click listener in one go —
  // simpler than tracking/removing the old one by hand, and correct even if
  // another add happens while the toast from the last one is still showing
  clearTimeout(undoToastTimer);
  const oldBtn = document.getElementById('undoToastBtn');
  const btn = oldBtn.cloneNode(true);
  oldBtn.replaceWith(btn);
  btn.addEventListener('click', async () => {
    clearTimeout(undoToastTimer);
    toastEl.classList.remove('show');
    await onUndo();
  });

  toastEl.classList.add('show');
  undoToastTimer = setTimeout(() => toastEl.classList.remove('show'), 2000);
}

// Removes entries that were just pushed to currentEntries, by index — NOT by
// object reference: renderDay() always reloads currentEntries fresh from
// storage (day.js, currentEntries = entries, parsed anew from JSON), so by
// the time "Rückgängig" is actually clicked, the object pushed a moment ago
// no longer exists anywhere in the array, only an equivalent-looking new one
// does. Each index is the position the entry was pushed to (addEntry/
// pushCopiedEntry below always append, so that's currentEntries.length right
// before the push) — correct as long as nothing else reshuffled the array in
// the few seconds the toast is up, which holds for the normal case this is
// meant for. Highest index first, so removing one doesn't shift the others.
function undoAddedEntries(indices, markedBtns){
  return async () => {
    [...indices].sort((a, b) => b - a).forEach((idx) => {
      if(idx >= 0 && idx < currentEntries.length) currentEntries.splice(idx, 1);
    });
    await saveEntries(currentDate, currentEntries);
    renderDay();
    (markedBtns || []).forEach((btn) => {
      btn.textContent = '+';
      btn.disabled = false;
      btn.classList.remove('copied');
    });
  };
}

// Shared by Suche/Barcode/Schnelleingabe: append the finished entry, persist, and return to the day view
async function addEntry(entry){
  if(pick){
    const { onPick } = pick;
    setPickMode(null);
    stopScan();
    onPick(entry);
    return;
  }
  const full = { category: document.getElementById('addCategory').value, ...entry };
  const idx = currentEntries.length;
  currentEntries.push(full);
  await saveEntries(currentDate, currentEntries);
  showView('day');
  renderDay();
  showUndoToast(1, undoAddedEntries([idx]));
}

// --- Schnelleingabe tab: unchanged manual entry, just relocated onto this page ---
function resetQuickTab(){
  document.getElementById('aName').value = '';
  document.getElementById('aKcal').value = '';
  document.getElementById('aProtein').value = '';
  document.getElementById('aCarbs').value = '';
  document.getElementById('aFat').value = '';
}
document.getElementById('addConfirmBtn').addEventListener('click', async ()=>{
  const name = document.getElementById('aName').value.trim();
  const kcal = document.getElementById('aKcal').value;
  if(!name || !kcal){ return; }
  await addEntry({
    name,
    kcal: Number(kcal)||0,
    protein: Number(document.getElementById('aProtein').value)||0,
    carbs: Number(document.getElementById('aCarbs').value)||0,
    fat: Number(document.getElementById('aFat').value)||0,
  });
});
