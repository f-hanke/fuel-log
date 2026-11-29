// Foto-Schätzung: "Foto vom Essen" on the Suche tab opens a full-screen
// camera (live preview, optional note, shutter, gallery button). The photo is
// shrunk to ~1024 px and sent to our Cloudflare Worker (worker/), which asks
// Claude for ONE overall estimate — no per-ingredient list, since at a
// restaurant nobody knows what exactly went into the food. The result opens
// in a sheet with editable name/kcal/macros and a portion factor; Hinzufügen
// logs it like a Manuell entry (via addEntry, so it also works as a food
// picker for the meal editor).
//
// PHOTO_API_URL is the deployed Worker. While it's empty the button stays
// hidden, so the app works exactly as before until the Worker is set up.
const PHOTO_API_URL = 'https://fuellog-photo.clashcafe5.workers.dev';
const photoApiUrl = () => window.FUELLOG_PHOTO_API || PHOTO_API_URL;

const PHOTO_MAX_SIDE = 1024;
const PHOTO_TIMEOUT_MS = 45000;
const PORTIONS = [0.5, 0.75, 1, 1.5, 2];

let photoStream = null;
let photoBusy = false;
// The estimate for one portion (1×); the fields show base × factor
let photoBase = null;
let photoFactor = 1;

function initPhotoButton(){
  document.getElementById('photoBtn').classList.toggle('hidden', !photoApiUrl());
}

// --- Camera screen ---
// Two steps: the live camera (shutter, or a photo from the library), then a
// review of that photo where the note can still be typed, with "Neues Foto"
// (back to the camera) or "Schätzen". Nothing is sent before "Schätzen".
let photoPending = null;   // data URL of the photo under review
let photoRequestId = 0;    // bumped on close, so a late answer is dropped

function openPhotoCamera(){
  document.getElementById('photoHint').value = '';
  document.getElementById('photoOverlay').classList.remove('hidden');
  return startPhotoStream();
}
// Live preview on — also "Neues Foto" from the review, which keeps the note
async function startPhotoStream(){
  photoPending = null;
  photoBusy = false;
  setPhotoStatus('');
  document.getElementById('photoOverlay').classList.remove('busy', 'review');
  document.getElementById('photoPreview').classList.add('hidden');
  document.getElementById('photoVideo').classList.remove('hidden');
  try{
    photoStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
    });
    const video = document.getElementById('photoVideo');
    video.srcObject = photoStream;
    await video.play();
    document.getElementById('photoShutter').disabled = false;
  }catch(e){
    // No camera (or no permission): the gallery still works
    document.getElementById('photoShutter').disabled = true;
    setPhotoStatus(t('photoCameraError'));
  }
}
function stopPhotoCamera(){
  if(photoStream){ photoStream.getTracks().forEach((tr) => tr.stop()); photoStream = null; }
  document.getElementById('photoVideo').srcObject = null;
}
function closePhotoCamera(){
  stopPhotoCamera();
  photoBusy = false;
  photoPending = null;
  photoRequestId++;
  document.getElementById('photoOverlay').classList.add('hidden');
}
function setPhotoStatus(text){
  const el = document.getElementById('photoStatus');
  el.textContent = text;
  el.classList.toggle('hidden', !text);
}

// Draws any image source into a canvas no bigger than PHOTO_MAX_SIDE and
// returns it as base64 JPEG (small upload, fewer tokens, still plenty of detail)
function photoToJpeg(source, w, h){
  const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}
function loadImageFile(file){
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
    img.src = url; // browsers apply the photo's EXIF rotation when drawing
  });
}

// Freezes the screen on the photo and switches to the review buttons
function showPhotoReview(dataUrl){
  photoPending = dataUrl;
  stopPhotoCamera();
  const preview = document.getElementById('photoPreview');
  preview.src = dataUrl;
  preview.classList.remove('hidden');
  document.getElementById('photoVideo').classList.add('hidden');
  document.getElementById('photoOverlay').classList.add('review');
  setPhotoStatus('');
}

document.getElementById('photoBtn').addEventListener('click', openPhotoCamera);
document.getElementById('photoCancel').addEventListener('click', closePhotoCamera);
document.getElementById('photoShutter').addEventListener('click', () => {
  const video = document.getElementById('photoVideo');
  if(!video.videoWidth) return;
  showPhotoReview(photoToJpeg(video, video.videoWidth, video.videoHeight));
});
document.getElementById('photoGalleryInput').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = ''; // so picking the same photo again still fires
  if(!file) return;
  try{
    const img = await loadImageFile(file);
    showPhotoReview(photoToJpeg(img, img.naturalWidth, img.naturalHeight));
  }catch(err){
    setPhotoStatus(t('photoError'));
  }
});
document.getElementById('photoRetake').addEventListener('click', () => {
  if(!photoBusy) startPhotoStream();
});
document.getElementById('photoSend').addEventListener('click', analyzePhoto);

// Sends the reviewed photo + note, then opens the result sheet. On failure it
// stays on the review with the message: "Schätzen" retries, "Neues Foto"
// goes back to the camera.
async function analyzePhoto(){
  if(!photoPending || photoBusy) return;
  photoBusy = true;
  const dataUrl = photoPending;
  const requestId = ++photoRequestId;
  document.getElementById('photoOverlay').classList.add('busy');
  setPhotoStatus(t('photoAnalyzing'));

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PHOTO_TIMEOUT_MS);
  let result = null, errorKey = 'photoError';
  try{
    const res = await fetch(photoApiUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image: dataUrl.slice(dataUrl.indexOf(',') + 1),
        mediaType: 'image/jpeg',
        hint: document.getElementById('photoHint').value.trim(),
        lang,
      }),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if(res.ok && typeof data.kcal === 'number') result = data;
    else if(data.error === 'not_food') errorKey = 'photoNotFood';
  }catch(e){ /* offline, timeout: generic error */ }
  clearTimeout(timer);

  if(requestId !== photoRequestId) return; // closed meanwhile
  photoBusy = false;
  document.getElementById('photoOverlay').classList.remove('busy');
  if(!result){ setPhotoStatus(t(errorKey)); return; }
  closePhotoCamera();
  openPhotoResult(result, dataUrl);
}

// --- Result sheet ---
function openPhotoResult(est, dataUrl){
  photoBase = { kcal: est.kcal, protein: est.protein, carbs: est.carbs, fat: est.fat };
  photoFactor = 1;
  document.getElementById('photoResultImg').src = dataUrl;
  document.getElementById('photoName').value = est.name || '';
  renderPhotoPortion();
  fillPhotoFields();
  document.getElementById('photoResultModal').classList.remove('hidden');
}
function closePhotoResult(){
  document.getElementById('photoResultModal').classList.add('hidden');
  photoBase = null;
}
const PHOTO_FIELDS = { kcal: 'photoKcal', protein: 'photoProtein', carbs: 'photoCarbs', fat: 'photoFat' };
function fillPhotoFields(){
  for(const [key, id] of Object.entries(PHOTO_FIELDS)){
    document.getElementById(id).value = Math.round(photoBase[key] * photoFactor);
  }
}
function renderPhotoPortion(){
  document.querySelectorAll('#photoPortion .mode-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.getAttribute('data-f')) === photoFactor);
  });
}
document.getElementById('photoPortion').addEventListener('click', (e) => {
  const btn = e.target.closest('.mode-btn');
  if(!btn || !photoBase) return;
  photoFactor = Number(btn.getAttribute('data-f'));
  renderPhotoPortion();
  fillPhotoFields();
});
// A value typed by hand becomes the new base for its field, so switching the
// portion afterwards scales the corrected number, not the original estimate
for(const [key, id] of Object.entries(PHOTO_FIELDS)){
  document.getElementById(id).addEventListener('input', (e) => {
    if(photoBase) photoBase[key] = (Number(e.target.value) || 0) / photoFactor;
  });
}
document.getElementById('photoResultCancel').addEventListener('click', closePhotoResult);
document.getElementById('photoResultModal').addEventListener('click', (e) => {
  if(e.target.id === 'photoResultModal') closePhotoResult();
});
document.getElementById('photoResultAdd').addEventListener('click', async () => {
  if(!photoBase) return;
  const num = (id) => Math.max(0, Number(document.getElementById(id).value) || 0);
  const entry = {
    name: document.getElementById('photoName').value.trim() || t('meal'),
    kcal: num('photoKcal'), protein: num('photoProtein'), carbs: num('photoCarbs'), fat: num('photoFat'),
  };
  closePhotoResult();
  await addEntry(entry);
});

initPhotoButton();
