// "Barcode scannen" on the Suche tab of the add page (see add.js). The scanner
// and a found product take the place of the search results; typing or
// searching brings those back. Found products use the same result rows as
// Suche (search.js, loaded before this file).

// --- Barcode tab: scan with the camera (ZXing), then look the code up ---
let barcodeResults = [];
let codeReader = null;
let scanStream = null;
let scanTimer = null;
let scanCanvas = null;

function resetBarcodeTab(){
  stopScan();
  clearBarcodeResults();
}
// Drops a scanned product (or "not found") and shows the search results again
function clearBarcodeResults(){
  document.getElementById('barcodeStatus').textContent = '';
  document.getElementById('barcodeResults').innerHTML = '';
  barcodeResults = [];
  document.getElementById('searchResults').classList.remove('hidden');
}

// Scanning is done by hand here instead of via ZXing's own decodeFromVideoDevice
// loop. Reason: a barcode can be held facing the camera from any side, but
// ZXing's TRY_HARDER hint only adds a single extra 90°-rotated attempt per
// frame internally — on some phones' camera feeds that still isn't enough to
// catch every orientation (reported: only recognized once rotated exactly
// 90°). This loop instead draws every frame at all four 90° rotations and
// tries each one, so however the product is actually held, one of the four
// always reads it "the right way up". Also asks for a higher-resolution feed
// with continuous autofocus, which helps with a barcode held at an angle or
// partly covered by a finger/shadow (more/sharper bars for the decoder to
// work with) — though one that's mostly covered is still physically
// unreadable; no algorithm can invent bars that were never captured.
async function startScan(){
  document.getElementById('barcodeStatus').textContent = '';
  document.getElementById('barcodeResults').innerHTML = '';
  barcodeResults = [];
  document.getElementById('searchResults').classList.add('hidden');
  document.getElementById('scannerWrap').classList.remove('hidden');
  document.getElementById('captureRow').classList.add('hidden');
  try{
    const hints = new Map();
    hints.set(ZXing.DecodeHintType.TRY_HARDER, true);
    codeReader = new ZXing.BrowserMultiFormatReader(hints);

    // { ideal: ... } throughout — never a hard constraint — so this still
    // works on a device without a rear/"environment" camera or without
    // autofocus control (e.g. a laptop, used while testing) instead of
    // failing outright with an OverconstrainedError
    scanStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 }, height: { ideal: 1080 },
        advanced: [{ focusMode: 'continuous' }],
      },
    });
    const video = document.getElementById('scannerVideo');
    video.srcObject = scanStream;
    await video.play();

    scanCanvas = document.createElement('canvas');
    const ctx = scanCanvas.getContext('2d', { willReadFrequently: true });
    const ROTATIONS = [0, 90, 180, 270];

    scanTimer = setInterval(() => {
      if(!video.videoWidth) return; // stream metadata not loaded yet
      for(const angle of ROTATIONS){
        const rotated = angle === 90 || angle === 270;
        scanCanvas.width = rotated ? video.videoHeight : video.videoWidth;
        scanCanvas.height = rotated ? video.videoWidth : video.videoHeight;
        ctx.save();
        ctx.translate(scanCanvas.width / 2, scanCanvas.height / 2);
        ctx.rotate(angle * Math.PI / 180);
        ctx.drawImage(video, -video.videoWidth / 2, -video.videoHeight / 2);
        ctx.restore();
        try{
          const source = new ZXing.HTMLCanvasElementLuminanceSource(scanCanvas);
          const bitmap = new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source));
          const result = codeReader.decodeBitmap(bitmap);
          stopScan();
          lookupBarcode(result.getText());
          return;
        }catch(e){
          // Not found at this rotation — the next one in ROTATIONS is tried,
          // and if all four miss, the next tick (150ms later) tries again
        }
      }
    }, 150);
  }catch(e){
    document.getElementById('barcodeStatus').textContent = t('cameraError');
    stopScan();
  }
}
function stopScan(){
  if(scanTimer){ clearInterval(scanTimer); scanTimer = null; }
  if(scanStream){ scanStream.getTracks().forEach((track) => track.stop()); scanStream = null; }
  const video = document.getElementById('scannerVideo');
  if(video.srcObject) video.srcObject = null;
  codeReader = null;
  document.getElementById('scannerWrap').classList.add('hidden');
  document.getElementById('captureRow').classList.remove('hidden');
}

async function lookupBarcode(code){
  document.getElementById('barcodeStatus').textContent = t('searching');
  try{
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json`);
    if(!res.ok) throw new Error('bad response');
    const data = await res.json();
    const p = data.product;
    if(data.status !== 1 || !p || !p.product_name || !p.nutriments || !(p.nutriments['energy-kcal_100g'] > 0)){
      barcodeResults = [];
      document.getElementById('barcodeStatus').textContent = t('scanNotFound');
      return;
    }
    barcodeResults = [p];
    rememberProduct(p);
    document.getElementById('barcodeStatus').textContent = '';
    renderResultRows(document.getElementById('barcodeResults'), barcodeResults, 'scanNotFound');
  }catch(e){
    document.getElementById('barcodeStatus').textContent = t('searchError');
  }
}

document.getElementById('scanBtn').addEventListener('click', startScan);
document.getElementById('scanCancelBtn').addEventListener('click', () => {
  stopScan();
  clearBarcodeResults();
});
wireResultContainer('barcodeResults', () => barcodeResults);
