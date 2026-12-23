// Swipe left/right to page through time, like iOS Calendar:
//  - Tagebuch: the previous/next day (on the week strip: the previous/next week)
//  - Woche: the previous/next week
//  - Monat: the previous/next month
// Swipe left = forward in time, swipe right = back. Only a quick, clearly
// horizontal flick counts, so vertical scrolling is never mistaken for one.
// Gestures that start on an entry row are left alone: there a horizontal
// swipe reveals "Löschen" (swipe.js) and a long-press drags (entry-actions.js).

const PAGE_SWIPE_MIN_DX = 60;   // px sideways at least
const PAGE_SWIPE_MAX_MS = 700;  // a flick, not a slow drag

function visibleView(){
  return ['day', 'week', 'month'].find((v) => !document.getElementById(v + 'View').classList.contains('hidden'));
}

// A short slide-in of the new content from the side it came from
function slideIn(el, forward){
  el.classList.remove('slide-from-left', 'slide-from-right');
  void el.offsetWidth; // restart the animation
  el.classList.add(forward ? 'slide-from-right' : 'slide-from-left');
}

async function pageSwipe(view, onStrip, forward){
  const step = forward ? 1 : -1;
  if(view === 'day' && onStrip){
    stripAnchor = new Date(stripAnchor.getTime() + step * 7 * 86400000);
    renderDateBar();
    slideIn(document.getElementById('weekStripDays'), forward);
  } else if(view === 'day'){
    currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate() + step);
    slideIn(document.getElementById('dayView'), forward);
    await renderDay();
  } else if(view === 'week'){
    weekOffset += step;
    slideIn(document.getElementById('weekView'), forward);
    await renderWeek();
  } else if(view === 'month'){
    monthOffset += step;
    slideIn(document.getElementById('monthView'), forward);
    await renderMonth();
  }
}

(function initPageSwipe(){
  const wrap = document.querySelector('.wrap');
  let start = null;
  wrap.addEventListener('touchstart', (e) => {
    start = null;
    if(e.touches.length !== 1) return;
    const target = e.target;
    if(target.closest('.swipe-row, input, select, textarea, .modal-overlay')) return;
    const view = visibleView();
    if(!view) return;
    const t0 = e.touches[0];
    start = { x: t0.clientX, y: t0.clientY, time: Date.now(), view, onStrip: !!target.closest('.weekstrip') };
  }, { passive: true });
  wrap.addEventListener('touchend', (e) => {
    const s = start;
    start = null;
    if(!s || typeof entryDrag !== 'undefined' && entryDrag) return;
    const t1 = e.changedTouches[0];
    const dx = t1.clientX - s.x, dy = t1.clientY - s.y;
    if(Date.now() - s.time > PAGE_SWIPE_MAX_MS) return;
    if(Math.abs(dx) < PAGE_SWIPE_MIN_DX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if(visibleView() !== s.view) return;
    pageSwipe(s.view, s.onStrip, dx < 0);
  }, { passive: true });
  wrap.addEventListener('touchcancel', () => { start = null; }, { passive: true });
})();
