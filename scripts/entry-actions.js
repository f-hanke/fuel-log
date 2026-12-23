// Actions on logged entries in the day view (day.js renders the rows):
//  - Long-press an entry: it lifts. Drag it onto another meal to move it
//    there; let go without dragging to get its action sheet (move to, change
//    amount, duplicate, copy to tomorrow, save as meal, delete).
//  - The "…" button in a meal's header: the same for the whole meal.
// Every change offers "Rückgängig" in the undo toast (add.js).
// The long-press itself is detected by the swipe rows (swipe.js, onLongPress).

const CAT_LABEL_KEYS = { breakfast: 'catBreakfast', lunch: 'catLunch', dinner: 'catDinner', snacks: 'catSnacks' };
function catLabel(cat){ return t(CAT_LABEL_KEYS[cat]); }

// --- Action sheet (iOS style): a title, a list of actions, Abbrechen ---
let actionSheetOpenedAt = 0;
function openActionSheet(title, items){
  document.getElementById('actionSheetTitle').textContent = title;
  const list = document.getElementById('actionSheetItems');
  list.innerHTML = '';
  items.forEach((item) => {
    const btn = document.createElement('button');
    btn.className = 'action-item' + (item.destructive ? ' destructive' : '');
    btn.textContent = item.label;
    btn.addEventListener('click', () => {
      closeActionSheet();
      item.onClick();
    });
    list.appendChild(btn);
  });
  actionSheetOpenedAt = Date.now();
  document.getElementById('actionSheet').classList.remove('hidden');
}
function closeActionSheet(){
  document.getElementById('actionSheet').classList.add('hidden');
}
document.getElementById('actionSheetCancel').addEventListener('click', closeActionSheet);
document.getElementById('actionSheet').addEventListener('click', (e) => {
  // The click that follows the long-press release lands on the overlay that
  // just opened under the finger; it must not close the sheet straight away
  if(Date.now() - actionSheetOpenedAt < 450) return;
  if(e.target.id === 'actionSheet') closeActionSheet();
});

function moveToSheet(indices, fromCat){
  openActionSheet(t('actMoveTo'), Object.keys(MEAL_CATEGORIES)
    .filter((cat) => cat !== fromCat)
    .map((cat) => ({ label: catLabel(cat), onClick: () => moveEntries(indices, cat) })));
}

function openEntrySheet(idx){
  const entry = currentEntries[idx];
  if(!entry) return;
  const cat = categoryOf(entry);
  openActionSheet(entry.name || t('meal'), [
    { label: t('actMoveTo'), onClick: () => moveToSheet([idx], cat) },
    { label: t(isProductEntry(entry) ? 'actChangeAmount' : 'actEdit'), onClick: () => openEditModal(idx) },
    { label: t('actDuplicate'), onClick: () => duplicateEntry(idx) },
    { label: t('actCopyTomorrow'), onClick: () => copyToTomorrow([idx]) },
    { label: t('actSaveAsMeal'), onClick: () => openSaveMealSheet([idx], entry.name || '') },
    { label: t('deleteEntryBtn'), destructive: true, onClick: () => deleteEntryAt(idx) },
  ]);
}

function openMealSheet(cat){
  const indices = currentEntries.map((e, i) => (categoryOf(e) === cat ? i : -1)).filter((i) => i >= 0);
  if(indices.length === 0) return;
  openActionSheet(catLabel(cat), [
    { label: t('actMoveAllTo'), onClick: () => moveToSheet(indices, cat) },
    { label: t('actCopyTomorrow'), onClick: () => copyToTomorrow(indices) },
    { label: t('actSaveAsMeal'), onClick: () => openSaveMealSheet(indices, catLabel(cat)) },
    { label: t('actDeleteAll'), destructive: true, onClick: () => deleteEntries(indices) },
  ]);
}

// --- The changes. Each saves the day, re-renders, and offers undo. Undo
// restores the day as it was right before (a snapshot), read back onto the
// same date even if the view moved on to another day meanwhile. ---
function snapshotUndo(date, before){
  return async () => {
    await saveEntries(date, before);
    renderDay();
  };
}

async function moveEntries(indices, cat){
  const date = new Date(currentDate);
  const before = JSON.parse(JSON.stringify(currentEntries));
  const moved = [...indices].sort((a, b) => a - b).map((i) => currentEntries[i]).filter(Boolean);
  if(moved.length === 0) return;
  // Highest index first, so removing one doesn't shift the others; then
  // appended, so they end up last in their new meal
  [...indices].sort((a, b) => b - a).forEach((i) => currentEntries.splice(i, 1));
  moved.forEach((e) => currentEntries.push({ ...e, category: cat }));
  await saveEntries(date, currentEntries);
  await renderDay();
  openMealGroup(cat);
  showUndoToast(moved.length, snapshotUndo(date, before), `${t('movedTo')} ${catLabel(cat)}`);
}

async function duplicateEntry(idx){
  const date = new Date(currentDate);
  const before = JSON.parse(JSON.stringify(currentEntries));
  const entry = currentEntries[idx];
  if(!entry) return;
  currentEntries.splice(idx + 1, 0, JSON.parse(JSON.stringify(entry)));
  await saveEntries(date, currentEntries);
  renderDay();
  showUndoToast(1, snapshotUndo(date, before), t('duplicated'));
}

async function copyToTomorrow(indices){
  const tomorrow = new Date(currentDate);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const copies = [...indices].sort((a, b) => a - b)
    .map((i) => currentEntries[i]).filter(Boolean)
    .map((e) => JSON.parse(JSON.stringify(e)));
  if(copies.length === 0) return;
  const target = await loadEntries(tomorrow);
  const before = JSON.parse(JSON.stringify(target));
  await saveEntries(tomorrow, [...target, ...copies]);
  showUndoToast(copies.length, snapshotUndo(tomorrow, before),
    copies.length > 1 ? `${copies.length} ${t('copiedTomorrowSuffix')}` : t('copiedTomorrow'));
}

async function deleteEntries(indices){
  const date = new Date(currentDate);
  const before = JSON.parse(JSON.stringify(currentEntries));
  [...indices].sort((a, b) => b - a).forEach((i) => currentEntries.splice(i, 1));
  await saveEntries(date, currentEntries);
  renderDay();
  showUndoToast(indices.length, snapshotUndo(date, before),
    indices.length > 1 ? `${indices.length} ${t('entriesDeletedSuffix')}` : t('entryDeleted'));
}

// --- "Als Mahlzeit speichern": asks for a name, then stores a saved meal
// (saved-meals.js) made of these entries ---
let saveMealIndices = null;
function openSaveMealSheet(indices, name){
  saveMealIndices = indices;
  document.getElementById('saveMealName').value = name;
  document.getElementById('saveMealModal').classList.remove('hidden');
}
function closeSaveMealSheet(){
  saveMealIndices = null;
  document.getElementById('saveMealModal').classList.add('hidden');
}
document.getElementById('saveMealCancel').addEventListener('click', closeSaveMealSheet);
document.getElementById('saveMealModal').addEventListener('click', (e) => {
  if(e.target.id === 'saveMealModal') closeSaveMealSheet();
});
document.getElementById('saveMealSave').addEventListener('click', () => {
  const name = document.getElementById('saveMealName').value.trim();
  if(!name || !saveMealIndices) return;
  const items = saveMealIndices.map((i) => currentEntries[i]).filter(Boolean).map(mealItemOf);
  closeSaveMealSheet();
  if(items.length === 0) return;
  const meal = { id: newMealId(), name, items };
  storeSavedMeals([meal, ...loadSavedMeals()]);
  showUndoToast(1, async () => {
    storeSavedMeals(loadSavedMeals().filter((m) => m.id !== meal.id));
  }, t('mealSavedToast'));
});

// Opens a meal's list if it's collapsed (after something was moved into it)
function openMealGroup(cat){
  const listEl = document.getElementById('mealList' + MEAL_CATEGORIES[cat]);
  if(listEl && listEl.classList.contains('hidden')) toggleMealGroup(cat);
}

// --- Long-press, then drag onto another meal ---
// swipe.js calls startEntryLift once a finger has rested ~0.45 s on a row.
// From then on this file follows the pointer at document level: moving more
// than a few px picks the entry up (a floating copy follows the finger, the
// meal under it is highlighted); letting go moves it there. Letting go
// without moving opens the action sheet instead.
let entryDrag = null;

function startEntryLift(idx, content, x, y){
  closeOpenSwipes(null);
  content.classList.add('lifted');
  entryDrag = { idx, content, x0: x, y0: y, x, y, ghost: null, target: null,
    from: categoryOf(currentEntries[idx] || {}), raf: 0 };
}

function mealGroupAt(x, y){
  const el = document.elementFromPoint(x, y);
  const group = el && el.closest('.meal-group');
  const header = group && group.querySelector('.meal-group-header[data-category]');
  return header ? { group, cat: header.getAttribute('data-category') } : null;
}

function setDropTarget(hit){
  const d = entryDrag;
  const cat = hit && hit.cat !== d.from ? hit.cat : null;
  if(cat === d.target) return;
  document.querySelectorAll('.meal-group.drop-target').forEach((g) => g.classList.remove('drop-target'));
  d.target = cat;
  if(cat) hit.group.classList.add('drop-target');
}

// Keeps the list scrolling while the finger rests near the top or bottom edge
function dragAutoScroll(){
  const d = entryDrag;
  if(!d || !d.ghost) return;
  const wrap = document.querySelector('.wrap');
  const r = wrap.getBoundingClientRect();
  const tabBar = document.getElementById('tabBar').getBoundingClientRect();
  const bottom = Math.min(r.bottom, tabBar.top);
  let dy = 0;
  if(d.y < r.top + 70) dy = -Math.ceil((r.top + 70 - d.y) / 6);
  else if(d.y > bottom - 70) dy = Math.ceil((d.y - (bottom - 70)) / 6);
  if(dy){
    wrap.scrollTop += dy;
    setDropTarget(mealGroupAt(d.x, d.y));
  }
  d.raf = requestAnimationFrame(dragAutoScroll);
}

document.addEventListener('pointermove', (e) => {
  const d = entryDrag;
  if(!d) return;
  d.x = e.clientX; d.y = e.clientY;
  if(!d.ghost){
    if(Math.hypot(d.x - d.x0, d.y - d.y0) < 6) return;
    const rect = d.content.getBoundingClientRect();
    const ghost = d.content.cloneNode(true);
    ghost.classList.add('entry-ghost');
    ghost.classList.remove('lifted');
    // as wide as the meal's card, like a lifted iOS cell
    const card = d.content.closest('.meal-group').getBoundingClientRect();
    Object.assign(ghost.style, { left: card.left + 'px', top: rect.top + 'px', width: card.width + 'px', transform: '', margin: '0' });
    document.body.appendChild(ghost);
    d.ghost = ghost;
    d.top0 = rect.top;
    d.content.classList.remove('lifted');
    d.content.closest('.swipe-row').classList.add('drag-source');
    d.raf = requestAnimationFrame(dragAutoScroll);
  }
  d.ghost.style.top = (d.top0 + d.y - d.y0) + 'px';
  setDropTarget(mealGroupAt(d.x, d.y));
});

function endEntryDrag(e){
  const d = entryDrag;
  if(!d) return;
  entryDrag = null;
  cancelAnimationFrame(d.raf);
  d.content.classList.remove('lifted');
  const row = d.content.closest('.swipe-row');
  if(row) row.classList.remove('drag-source');
  document.querySelectorAll('.meal-group.drop-target').forEach((g) => g.classList.remove('drop-target'));
  if(d.ghost){
    d.ghost.remove();
    if(d.target && e.type === 'pointerup') moveEntries([d.idx], d.target);
    return;
  }
  openEntrySheet(d.idx);
}
document.addEventListener('pointerup', endEntryDrag);
document.addEventListener('pointercancel', endEntryDrag);
// While an entry is lifted the page must not scroll under the finger (iOS
// would otherwise start scrolling and cancel the drag)
document.addEventListener('touchmove', (e) => { if(entryDrag) e.preventDefault(); }, { passive: false });
// No context menu / callout for the long-press on desktop browsers
document.addEventListener('contextmenu', (e) => {
  if(e.target.closest('.meal-group .swipe-content')) e.preventDefault();
});
