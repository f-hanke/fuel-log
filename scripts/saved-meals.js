// Saved meals: a named set of entries (e.g. "My usual breakfast") that can be
// logged again in one tap.
//  - Created from the day view: each expanded meal group ends with a
//    "save as meal" button, which snapshots that group's current entries.
//  - Used from the add page's Mahlzeiten tab: each saved meal is a group like
//    in Übernehmen — + logs the whole meal, or expand it to log single items.
// Items are stored exactly like day entries (minus `category`), so product
// entries keep their grams/per100 and stay amount-editable after logging.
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

// --- Save modal (opened from the day view's per-meal button) ---
let pendingSaveItems = null;

function openSaveMealModal(category){
  pendingSaveItems = currentEntries.filter((e) => categoryOf(e) === category).map(mealItemOf);
  if(pendingSaveItems.length === 0) return;
  const kcal = pendingSaveItems.reduce((s, e) => s + (Number(e.kcal) || 0), 0);
  document.getElementById('saveMealText').textContent =
    `${pendingSaveItems.length} ${t('mealItemsWord')} · ${Math.round(kcal)} kcal`;
  const nameInput = document.getElementById('saveMealName');
  nameInput.value = t(CATEGORY_LABEL_KEYS[category]);
  document.getElementById('saveMealModal').classList.remove('hidden');
  nameInput.focus();
  nameInput.select();
}
function closeSaveMealModal(){
  pendingSaveItems = null;
  document.getElementById('saveMealModal').classList.add('hidden');
}
async function confirmSaveMeal(){
  const name = document.getElementById('saveMealName').value.trim();
  if(!name || !pendingSaveItems) return;
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  storeSavedMeals([{ id, name, items: pendingSaveItems }, ...loadSavedMeals()]);
  closeSaveMealModal();
  showUndoToast(1, async () => {
    storeSavedMeals(loadSavedMeals().filter((m) => m.id !== id));
  }, t('mealSaved'));
}
document.getElementById('saveMealCancelBtn').addEventListener('click', closeSaveMealModal);
document.getElementById('saveMealConfirmBtn').addEventListener('click', confirmSaveMeal);
document.getElementById('saveMealName').addEventListener('keydown', (e) => {
  if(e.key === 'Enter'){ e.preventDefault(); confirmSaveMeal(); }
});
document.getElementById('saveMealModal').addEventListener('click', (e) => {
  if(e.target.id === 'saveMealModal') closeSaveMealModal();
});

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
      const amount = item.grams != null ? ` · ${fmtMacro(item.grams)} g` : '';
      row.innerHTML = `
        <div>
          <div class="name">${escapeHtml(item.name || t('meal'))}</div>
          <div class="macros">P ${fmtMacro(item.protein)}g · C ${fmtMacro(item.carbs)}g · F ${fmtMacro(item.fat)}g${amount}</div>
        </div>
        <div class="meal-right">
          <span class="kcalval">${Math.round(item.kcal) || 0}</span>
          <button class="quick-add-btn saved-item-add" data-id="${meal.id}" data-item="${i}" title="${t('addBtn')}">+</button>
        </div>
      `;
      itemsEl.appendChild(row);
    });
    const delBtn = document.createElement('button');
    delBtn.className = 'meal-text-btn danger saved-meal-delete';
    delBtn.setAttribute('data-id', meal.id);
    delBtn.textContent = t('mealDelete');
    itemsEl.appendChild(delBtn);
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
    if(meal) await logMealItems(meal.items);
    return;
  }
  // Delete takes two taps: the first arms it (label turns into a question),
  // the second actually removes the meal
  const delBtn = e.target.closest('.saved-meal-delete');
  if(delBtn){
    if(!delBtn.classList.contains('armed')){
      delBtn.classList.add('armed');
      delBtn.textContent = t('mealDeleteConfirm');
      return;
    }
    const id = delBtn.getAttribute('data-id');
    storeSavedMeals(loadSavedMeals().filter((m) => m.id !== id));
    renderSavedMeals();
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
