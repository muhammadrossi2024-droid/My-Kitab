// Canvas-based image processing for photo notes — compression on upload,
// plus non-destructive rotate/crop/brightness: every adjustment re-renders
// a fresh "display" version from the ORIGINAL compressed upload, which is
// never itself touched (see hubItemsDb.js's `images[].storagePath` vs
// `displayPath` — the same reasoning the spec calls for with the
// annotation layer, applied consistently to every edit, not just
// annotations, so there's always exactly one non-destructive source to
// fall back to).
const UPLOAD_MAX_DIM = 1600; // px — generous enough to read clearly, small enough to sync quickly
const THUMB_MAX_DIM = 280;
const JPEG_QUALITY = 0.82;

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This image couldn't be read."));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas, quality = JPEG_QUALITY) {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

function scaledSize(width, height, maxDim) {
  if (width <= maxDim && height <= maxDim) return { width, height };
  const scale = maxDim / Math.max(width, height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

// Compresses a freshly-selected/captured file down to a reasonable upload
// size — this becomes the image's immutable `storagePath` original.
export async function compressImageFile(file, { maxDim = UPLOAD_MAX_DIM, quality = JPEG_QUALITY } = {}) {
  const img = await loadImage(file);
  const { width, height } = scaledSize(img.naturalWidth, img.naturalHeight, maxDim);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, width, height);
  const blob = await canvasToBlob(canvas, quality);
  return { blob, width, height };
}

// A thumb-only pass for a freshly-uploaded image that hasn't been adjusted
// yet — cheaper than renderAdjustedImage() below, which also produces a
// full-size "display" render that would otherwise go unused until the
// first real rotate/crop/brightness edit.
export async function generateThumb(sourceBlob) {
  const img = await loadImage(sourceBlob);
  const { width, height } = scaledSize(img.naturalWidth, img.naturalHeight, THUMB_MAX_DIM);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(img, 0, 0, width, height);
  return canvasToBlob(canvas, 0.75);
}

// Re-renders the original into a "display" version reflecting the current
// rotation/crop/brightness, plus a small thumbnail of that same result.
// `crop` (if any) is normalized 0..1 against the ROTATED frame's own
// dimensions — i.e. apply rotation first, then interpret the crop rect on
// top of that, matching how ImageAdjustEditor.jsx presents the crop box
// over the already-rotated preview.
export async function renderAdjustedImage(sourceBlob, { rotation = 0, crop = null, brightness = 0 } = {}) {
  const img = await loadImage(sourceBlob);
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;
  const rotated = rotation === 90 || rotation === 270;
  const rotW = rotated ? srcH : srcW;
  const rotH = rotated ? srcW : srcH;

  const rotCanvas = document.createElement("canvas");
  rotCanvas.width = rotW;
  rotCanvas.height = rotH;
  const rotCtx = rotCanvas.getContext("2d");
  // Canvas 2D's `filter` applies to whatever drawImage() paints next — a
  // simple, GPU-accelerated way to bake in a brightness boost without a
  // manual per-pixel pass. brightness is -50..50; 0 = unchanged.
  rotCtx.filter = `brightness(${1 + brightness / 100})`;
  rotCtx.save();
  rotCtx.translate(rotW / 2, rotH / 2);
  rotCtx.rotate((rotation * Math.PI) / 180);
  rotCtx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
  rotCtx.restore();

  let finalCanvas = rotCanvas;
  if (crop && crop.width > 0 && crop.height > 0) {
    const cropX = Math.round(crop.x * rotW);
    const cropY = Math.round(crop.y * rotH);
    const cropW = Math.max(1, Math.round(crop.width * rotW));
    const cropH = Math.max(1, Math.round(crop.height * rotH));
    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = cropW;
    cropCanvas.height = cropH;
    cropCanvas.getContext("2d").drawImage(rotCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
    finalCanvas = cropCanvas;
  }

  const displayBlob = await canvasToBlob(finalCanvas);

  const { width: thumbW, height: thumbH } = scaledSize(finalCanvas.width, finalCanvas.height, THUMB_MAX_DIM);
  const thumbCanvas = document.createElement("canvas");
  thumbCanvas.width = thumbW;
  thumbCanvas.height = thumbH;
  thumbCanvas.getContext("2d").drawImage(finalCanvas, 0, 0, thumbW, thumbH);
  const thumbBlob = await canvasToBlob(thumbCanvas, 0.75);

  return { displayBlob, thumbBlob, width: finalCanvas.width, height: finalCanvas.height };
}
