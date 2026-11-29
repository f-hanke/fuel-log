// Saved meals: a named set of foods (e.g. "My usual breakfast") that can be
// logged again in one tap.
//  - Mahlzeiten tab on the add page: lists the saved meals. + logs a whole
//    meal; expanding one shows its foods (each can be logged on its own) and
//    a "Mahlzeit bearbeiten" row. "Neue Mahlzeit" at the top creates one.
//  - Meal editor (#mealEditView): name, the foods with editable grams, remove
//    a food, add foods, delete the meal. Adding a food opens the add page in
//    "pick mode" (see openFoodPicker in add.js): Suche/Scan/Manuell then hand
//    the chosen food back to the editor instead of logging it for the day.
// Items are stored exactly like day entries (minus `category`), so product
// foods keep their grams/per100 and stay amount-editable after logging.
// Stored under fuellog:savedMeals, which export/import picks up automatically
// (settings.js backs up every fuellog: key).

const SAVED_MEALS_KEY = 'fuellog:savedMeals';

function loadSavedMeals(){
  try{
    const list = JSON.parse(localStorage.getItem(SAVED_MEALS_KEY));
    return Array.isArray(list) ? list : [];
  }catch(e){ return []; }
}
function storeSavedMeals(list){
  try{ localStorage.setItem(SAVED_MEALS_KEY, JSON.stringify(list)); }catch(e){}
}
// An entry without its day-specific bits (category, and the render-time idx)
function mealItemOf(entry){
  const { category, idx, ...rest } = entry;
  return rest;
}
function newMealId(){
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// --- Mahlzeiten tab on the add page ---
function resetMealsTab(){
  renderSavedMeals();
}

function renderSavedMeals(){
  const resultsEl = document.getElementById('mealsResults');
  const meals = loadSavedMeals();
  if(meals.length === 0){
    resultsEl.innerHTML = `<div class="search-hint">${t('mealsEmpty')}</div>`;
    return;
  }
  resultsEl.innerHTML = '';
  meals.forEach((meal) => {
    const kcal = meal.items.reduce((s, e) => s + (Number(e.kcal) || 0), 0);
    const group = document.createElement('div');
    group.className = 'meal-group';
    group.innerHTML = `
      <div class="meal-group-header saved-meal-toggle" data-id="${meal.id}">
        <span class="cat-left"><span class="cat-name">${escapeHtml(meal.name)}</span></span>
        <span class="cat-meta">
          <span class="cat-kcal">${Math.round(kcal)} kcal</span>
          <span class="group-chevron">▾</span>
          <span class="cat-meta-divider"></span>
          <button class="quick-add-btn saved-meal-add" data-id="${meal.id}" title="${t('addBtn')}">+</button>
        </span>
      </div>
      <div class="meal-macros">${meal.items.length} ${t('mealItemsWord')}</div>
      <div class="saved-meal-items hidden" data-id="${meal.id}"></div>
    `;
    const itemsEl = group.querySelector('.saved-meal-items');
    meal.items.forEach((item, i) => {
      const row = document.createElement('div');
      row.className = 'meal';
      row.innerHTML = `
        <div>
          <div class="name">${escapeHtml(item.name || t('meal'))}</div>
          ${macroChipsHtml(item)}
        </div>
        <div class="meal-right">
          <span class="kcalval">${Math.round(item.kcal) || 0}</span>
          <button class="quick-add-btn saved-item-add" data-id="${meal.id}" data-item="${i}" title="${t('addBtn')}">+</button>
        </div>
      `;
      itemsEl.appendChild(row);
    });
    const editBtn = document.createElement('button');
    editBtn.className = 'meal-text-btn saved-meal-edit';
    editBtn.setAttribute('data-id', meal.id);
    editBtn.textContent = t('editMealTitle');
    itemsEl.appendChild(editBtn);
    resultsEl.appendChild(group);
  });
}

// Logs the given items into the selected category, returns to the day view,
// and offers the usual undo
async function logMealItems(items){
  const category = document.getElementById('addCategory').value;
  const pushedIdxs = items.map((item) => {
    currentEntries.push({ ...mealItemOf(item), category });
    return currentEntries.length - 1;
  });
  await saveEntries(currentDate, currentEntries);
  showView('day');
  renderDay();
  showUndoToast(pushedIdxs.length, undoAddedEntries(pushedIdxs));
}

document.getElementById('newMealBtn').addEventListener('click', () => openMealEditor(null));

document.getElementById('mealsResults').addEventListener('click', async (e) => {
  const findMeal = (id) => loadSavedMeals().find((m) => m.id === id);

  const itemBtn = e.target.closest('.saved-item-add');
  if(itemBtn){
    const meal = findMeal(itemBtn.getAttribute('data-id'));
    const item = meal && meal.items[Number(itemBtn.getAttribute('data-item'))];
    if(item) await logMealItems([item]);
    return;
  }
  const mealBtn = e.target.closest('.saved-meal-add');
  if(mealBtn){
    const meal = findMeal(mealBtn.getAttribute('data-id'));
    if(meal && meal.items.length) await logMealItems(meal.items);
    return;
  }
  const editBtn = e.target.closest('.saved-meal-edit');
  if(editBtn){
    const meal = findMeal(editBtn.getAttribute('data-id'));
    if(meal) openMealEditor(meal);
    return;
  }
  const toggle = e.target.closest('.saved-meal-toggle');
  if(toggle){
    const id = toggle.getAttribute('data-id');
    const itemsEl = document.querySelector(`.saved-meal-items[data-id="${id}"]`);
    const nowHidden = itemsEl.classList.toggle('hidden');
    toggle.querySelector('.group-chevron').textContent = nowHidden ? '▾' : '▴';
  }
});

// --- Meal editor ---
// mealDraft is a working copy; nothing is stored until Speichern. It lives on
// while the food picker is open, so foods picked there land in the same draft.
let mealDraft = null;

function openMealEditor(meal){
  mealDraft = meal
    ? JSON.parse(JSON.stringify(meal))
    : { id: null, name: '', items: [] };
  document.getElementById('mealEditName').value = mealDraft.name;
  showMealEditor();
}

// (Re)shows the editor for the current draft — also the way back from the
// food picker
function showMealEditor(){
  document.getElementById('mealEditTitle').textContent = t(mealDraft.id ? 'editMealTitle' : 'newMealTitle');
  const delBtn = document.getElementById('mealEditDelete');
  delBtn.classList.toggle('hidden', !mealDraft.id);
  delBtn.classList.remove('armed');
  delBtn.textContent = t('mealDelete');
  renderMealEditItems();
  showView('mealEdit');
}

// Leaves the editor for the Mahlzeiten tab of the add page it came from
function closeMealEditor(){
  mealDraft = null;
  showView('add');
  switchAddTab('meals');
  renderSavedMeals();
}

function renderMealEditItems(){
  const listEl = document.getElementById('mealEditItems');
  if(mealDraft.items.length === 0){
    listEl.innerHTML = `<div class="search-hint">${t('mealEditEmpty')}</div>`;
  } else {
    listEl.innerHTML = mealDraft.items.map((item, i) => `
      <div class="meal edit-item" data-item="${i}">
        <div>
          <div class="name">${escapeHtml(item.name || t('meal'))}</div>
          ${isProductEntry(item) ? `
            <label class="grams-inline">
              <input type="number" class="edit-item-grams" data-item="${i}" value="${item.grams}" min="1" inputmode="decimal">
              <span>g</span>
            </label>` : ''}
          <div class="edit-item-macros">${macroChipsHtml({ ...item, grams: null })}</div>
        </div>
        <div class="meal-right">
          <span class="kcalval edit-item-kcal">${Math.round(item.kcal) || 0}</span>
          <button class="del-btn edit-item-remove" data-item="${i}" title="${t('deleteTooltip')}">✕</button>
        </div>
      </div>`).join('');
  }
  updateMealEditSummary();
}

// The totals line and whether Speichern is possible (needs a name and at
// least one food)
function updateMealEditSummary(){
  const totals = sumEntries(mealDraft.items);
  document.getElementById('mealEditSummary').innerHTML = mealDraft.items.length
    ? `<span class="mchip">${mealDraft.items.length} ${t('mealItemsWord')}</span><span class="mchip">${Math.round(totals.kcal)} kcal</span>${macroTotalsHtml(totals)}`
    : '';
  const name = document.getElementById('mealEditName').value.trim();
  document.getElementById('mealEditSave').disabled = !name || mealDraft.items.length === 0;
}

const mealEditItemsEl = document.getElementById('mealEditItems');
// Changing grams rescales that food from its per-100 g values. Only that
// row's numbers are updated (not a full re-render), so the field keeps focus
// while typing.
mealEditItemsEl.addEventListener('input', (e) => {
  const input = e.target.closest('.edit-item-grams');
  if(!input) return;
  const i = Number(input.getAttribute('data-item'));
  const item = mealDraft.items[i];
  const grams = Number(input.value) || 0;
  Object.assign(item, { grams }, scaleFromPer100(item.per100, grams));
  const row = mealEditItemsEl.querySelector(`.edit-item[data-item="${i}"]`);
  row.querySelector('.edit-item-kcal').textContent = Math.round(item.kcal) || 0;
  row.querySelector('.edit-item-macros').innerHTML = macroChipsHtml({ ...item, grams: null });
  updateMealEditSummary();
});
mealEditItemsEl.addEventListener('click', (e) => {
  const removeBtn = e.target.closest('.edit-item-remove');
  if(!removeBtn) return;
  mealDraft.items.splice(Number(removeBtn.getAttribute('data-item')), 1);
  renderMealEditItems();
});

document.getElementById('mealEditName').addEventListener('input', () => {
  mealDraft.name = document.getElementById('mealEditName').value;
  updateMealEditSummary();
});

document.getElementById('mealEditAddFood').addEventListener('click', () => {
  openFoodPicker({
    onPick: (entry) => {
      mealDraft.items.push(mealItemOf(entry));
      showMealEditor();
    },
    onCancel: showMealEditor,
  });
});

document.getElementById('mealEditCancel').addEventListener('click', closeMealEditor);

document.getElementById('mealEditSave').addEventListener('click', () => {
  const name = document.getElementById('mealEditName').value.trim();
  // A food whose grams were cleared to 0 is dropped rather than saved as nothing
  const items = mealDraft.items.filter((item) => !isProductEntry(item) || item.grams > 0);
  if(!name || items.length === 0) return;
  const meal = { id: mealDraft.id || newMealId(), name, items };
  const list = loadSavedMeals();
  const idx = list.findIndex((m) => m.id === meal.id);
  if(idx >= 0) list[idx] = meal; else list.unshift(meal);
  storeSavedMeals(list);
  closeMealEditor();
});

// Delete takes two taps: the first arms it (label turns into a question),
// the second removes the meal
document.getElementById('mealEditDelete').addEventListener('click', () => {
  const btn = document.getElementById('mealEditDelete');
  if(!btn.classList.contains('armed')){
    btn.classList.add('armed');
    btn.textContent = t('mealDeleteConfirm');
    return;
  }
  storeSavedMeals(loadSavedMeals().filter((m) => m.id !== mealDraft.id));
  closeMealEditor();
});
