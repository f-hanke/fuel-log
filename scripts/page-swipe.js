// Swipe left/right to page through time, like iOS Calendar:
//  - Tagebuch: the previous/next day (on the week strip: the previous/next week)
//  - Woche: the previous/next week
//  - Monat: the previous/next month
// Swipe left = forward in time, swipe right = back.
//
// Feels like a native iOS pager (direct manipulation):
//  - the page follows the finger 1:1 as soon as the drag is clearly sideways
//    (a vertical drag stays normal scrolling, decided once in the first px);
//  - letting go pages over if the drag went past ~30 % of the width OR was
//    flicked fast enough, so a short quick flick works as well as a long pull;
//  - the old page carries on out at the finger's speed, the new one comes in
//    from the other side and settles with a soft spring; a drag that isn't
//    enough springs back to where it was.
// Gestures that start on an entry row are left alone: there a horizontal
// swipe reveals "Löschen" (swipe.js) and a long-press drags (entry-actions.js).

const PAGE_AXIS_LOCK_PX = 10;       // movement before deciding sideways vs scroll
const PAGE_COMMIT_FRACTION = 0.3;   // of the page width
const PAGE_COMMIT_VELOCITY = 0.35;  // px per ms, a flick
const EASE_OUT = 'cubic-bezier(0.25, 0.8, 0.3, 1)';     // leaving: keeps the finger's momentum
const EASE_SPRING = 'cubic-bezier(0.2, 0.95, 0.35, 1.04)'; // arriving: settles with a slight give
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function visibleView(){
  return ['day', 'week', 'month'].find((v) => !document.getElementById(v + 'View').classList.contains('hidden'));
}

function pageElFor(view, onStrip){
  if(view === 'day') return document.getElementById(onStrip ? 'weekStripDays' : 'dayView');
  return document.getElementById(view + 'View');
}

// Moves the data one step and re-renders that page
async function pageStep(view, onStrip, forward){
  const step = forward ? 1 : -1;
  if(view === 'day' && onStrip){
    stripAnchor = new Date(stripAnchor.getTime() + step * 7 * 86400000);
    renderDateBar();
  } else if(view === 'day'){
    currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate() + step);
    await renderDay();
  } else if(view === 'week'){
    weekOffset += step;
    await renderWeek();
  } else if(view === 'month'){
    monthOffset += step;
    await renderMonth();
  }
}

function setPageX(el, x, ms, ease){
  el.style.transition = ms ? `transform ${ms}ms ${ease}, opacity ${ms}ms ${ease}` : 'none';
  el.style.transform = x ? `translate3d(${x}px,0,0)` : '';
  // a hint of fade towards the edge, as the page leaves
  el.style.opacity = x ? String(Math.max(0.55, 1 - Math.abs(x) / el.offsetWidth * 0.6)) : '';
}
function afterTransition(el, ms){
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if(done) return; done = true; el.removeEventListener('transitionend', onEnd); resolve(); };
    const onEnd = (e) => { if(e.target === el && e.propertyName === 'transform') finish(); };
    el.addEventListener('transitionend', onEnd);
    setTimeout(finish, ms + 60); // in case transitionend never fires
  });
}
function clearPageX(el){
  el.style.transition = '';
  el.style.transform = '';
  el.style.opacity = '';
  el.style.willChange = '';
}

let pageAnimating = false;

// Page over: out with the finger's speed, swap the content, in from the other side
async function commitPage(g, forward, velocity){
  const el = g.el;
  const w = el.offsetWidth;
  pageAnimating = true;
  try{
    if(reduceMotion.matches){
      clearPageX(el);
      await pageStep(g.view, g.onStrip, forward);
      return;
    }
    const outX = forward ? -w : w;
    const remaining = Math.abs(outX - g.dx);
    // faster flick = shorter exit, but never abrupt or sluggish
    const outMs = Math.round(Math.min(260, Math.max(130, remaining / Math.max(Math.abs(velocity), 1.2))));
    setPageX(el, outX, outMs, EASE_OUT);
    await afterTransition(el, outMs);
    await pageStep(g.view, g.onStrip, forward);
    setPageX(el, -outX * 0.45, 0);
    void el.offsetWidth; // commit the start position before animating in
    setPageX(el, 0, 340, EASE_SPRING);
    await afterTransition(el, 340);
  } finally {
    clearPageX(el);
    pageAnimating = false;
  }
}

async function cancelPage(g){
  pageAnimating = true;
  setPageX(g.el, 0, 320, EASE_SPRING);
  await afterTransition(g.el, 320);
  clearPageX(g.el);
  pageAnimating = false;
}

(function initPageSwipe(){
  const wrap = document.querySelector('.wrap');
  let g = null; // the gesture in progress

  wrap.addEventListener('touchstart', (e) => {
    g = null;
    if(pageAnimating || e.touches.length !== 1) return;
    const target = e.target;
    if(target.closest('.swipe-row, input, select, textarea, .modal-overlay')) return;
    const view = visibleView();
    if(!view) return;
    const t0 = e.touches[0];
    const onStrip = view === 'day' && !!target.closest('.weekstrip');
    g = { x0: t0.clientX, y0: t0.clientY, dx: 0, axis: null, view, onStrip,
      el: pageElFor(view, onStrip), samples: [{ x: t0.clientX, t: e.timeStamp }] };
  }, { passive: true });

  wrap.addEventListener('touchmove', (e) => {
    if(!g || g.axis === 'v') return;
    if(typeof entryDrag !== 'undefined' && entryDrag){ g = null; return; }
    const t1 = e.touches[0];
    const dx = t1.clientX - g.x0, dy = t1.clientY - g.y0;
    if(!g.axis){
      if(Math.abs(dx) < PAGE_AXIS_LOCK_PX && Math.abs(dy) < PAGE_AXIS_LOCK_PX) return;
      g.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'h' : 'v';
      if(g.axis === 'v') return;
      g.x0 = t1.clientX; // start tracking from here, so the page doesn't jump
      g.el.style.willChange = 'transform';
    }
    e.preventDefault(); // sideways: no vertical scrolling at the same time
    g.dx = t1.clientX - g.x0;
    g.samples.push({ x: t1.clientX, t: e.timeStamp });
    if(g.samples.length > 5) g.samples.shift();
    if(!reduceMotion.matches) setPageX(g.el, g.dx, 0);
  }, { passive: false });

  const end = (e, cancelled) => {
    const cur = g;
    g = null;
    if(!cur || cur.axis !== 'h') return;
    // velocity over the last few samples (px/ms, negative = towards the left)
    const s = cur.samples, a = s[0], b = s[s.length - 1];
    const v = b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0;
    const w = cur.el.offsetWidth || 1;
    const farEnough = Math.abs(cur.dx) > w * PAGE_COMMIT_FRACTION;
    const flicked = Math.abs(v) > PAGE_COMMIT_VELOCITY && Math.sign(v) === Math.sign(cur.dx);
    // a flick back against the drag direction always cancels
    const flickedBack = Math.abs(v) > PAGE_COMMIT_VELOCITY && Math.sign(v) !== Math.sign(cur.dx);
    if(!cancelled && cur.dx !== 0 && (flicked || (farEnough && !flickedBack)) && visibleView() === cur.view){
      commitPage(cur, cur.dx < 0, v);
    } else {
      cancelPage(cur);
    }
  };
  wrap.addEventListener('touchend', (e) => end(e, false), { passive: true });
  wrap.addEventListener('touchcancel', (e) => end(e, true), { passive: true });
})();
