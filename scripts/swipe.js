// Swipe-to-delete rows for lists (used by the day view, day.js). Also
// reports a long-press (finger resting ~0.45 s) via onLongPress, for
// entry-actions.js.

// --- Swipe rows, iOS style: drag a row left to reveal a red "Löschen"
// button behind it (it snaps open past half its width, closed otherwise);
// tapping a closed row runs onTap, tapping an open one just closes it.
// Pointer events + `touch-action: pan-y` on the rows: vertical drags stay
// normal scrolling (the browser cancels the pointer), horizontal ones are ours.
// Set up once per list container, via delegation, so re-rendering the rows
// doesn't stack listeners.
const SWIPE_OPEN = -88;
function setSwipeOffset(content, x){
  content._swipeOffset = x;
  content.style.transform = x ? `translateX(${x}px)` : '';
}
function closeOpenSwipes(except){
  document.querySelectorAll('.swipe-content').forEach((c) => {
    if(c !== except && c._swipeOffset) setSwipeOffset(c, 0);
  });
}
// Touching anywhere outside an open row closes it, like iOS
document.addEventListener('pointerdown', (e) => {
  if(!e.target.closest('.swipe-row')) closeOpenSwipes(null);
}, true);

const LONG_PRESS_MS = 450;
function initSwipeList(listEl, { onTap, onDelete, onLongPress }){
  if(listEl.dataset.swipeInit) return;
  listEl.dataset.swipeInit = '1';
  let drag = null;

  listEl.addEventListener('pointerdown', (e) => {
    const content = e.target.closest('.swipe-content');
    if(!content || e.button > 0) return;
    const d = { content, id: e.pointerId, x: e.clientX, y: e.clientY, base: content._swipeOffset || 0, moved: false };
    drag = d;
    // Only a closed row can be long-pressed (an open one shows Löschen)
    if(onLongPress && !d.base){
      d.timer = setTimeout(() => {
        if(drag !== d || d.moved) return;
        d.long = true;
        onLongPress(Number(content.getAttribute('data-idx')), content, d.x, d.y);
      }, LONG_PRESS_MS);
    }
  });
  listEl.addEventListener('pointermove', (e) => {
    if(!drag || e.pointerId !== drag.id || drag.long) return; // lifted: entry-actions.js takes over
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if(!drag.moved){
      if(Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      clearTimeout(drag.timer);
      if(Math.abs(dy) > Math.abs(dx)){ drag = null; return; } // a scroll, not a swipe
      drag.moved = true;
      closeOpenSwipes(drag.content);
      drag.content.classList.add('dragging');
      try{ drag.content.setPointerCapture(e.pointerId); }catch(err){}
    }
    // a little rubber-band past the open position, none to the right
    let x = drag.base + dx;
    if(x < SWIPE_OPEN) x = SWIPE_OPEN + (x - SWIPE_OPEN) / 3;
    setSwipeOffset(drag.content, Math.min(0, x));
  });
  const finish = (e, cancelled) => {
    if(!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    clearTimeout(d.timer);
    if(d.long) return; // entry-actions.js handles the release
    d.content.classList.remove('dragging');
    if(d.moved){
      setSwipeOffset(d.content, !cancelled && d.content._swipeOffset < SWIPE_OPEN / 2 ? SWIPE_OPEN : 0);
      return;
    }
    if(cancelled) return;
    if(d.base){ setSwipeOffset(d.content, 0); return; } // tap on an open row closes it
    onTap(Number(d.content.getAttribute('data-idx')));
  };
  listEl.addEventListener('pointerup', (e) => finish(e, false));
  listEl.addEventListener('pointercancel', (e) => finish(e, true));
  listEl.addEventListener('click', (e) => {
    const del = e.target.closest('.swipe-delete');
    if(del) onDelete(Number(del.getAttribute('data-idx')));
  });
}
