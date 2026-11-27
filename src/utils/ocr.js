// Background OCR (English + Arabic) for photo notes — runs after a note is
// already saved, so a slow or failed OCR pass never blocks saving the note
// itself (see PhotoNoteEditor.jsx: it fires this and moves on, updating the
// item's ocrStatus/ocrText whenever it eventually settles).
//
// tesseract.js is imported lazily (dynamic import, only when OCR is first
// actually run) — its own default options already point workerPath/
// corePath/langPath at its published jsdelivr CDN build (with SIMD vs.
// non-SIMD wasm core auto-detected), which is the officially-supported
// zero-config path for bundler-based apps, so those are left alone rather
// than hand-rolled here.
let workerPromise = null;

function getWorker() {
  if (!workerPromise) {
    workerPromise = import("tesseract.js").then(({ createWorker }) => createWorker("eng+ara"));
  }
  return workerPromise;
}

const OCR_TIMEOUT_MS = 30000;

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("OCR timed out")), ms)),
  ]);
}

// Returns the recognized text, or null on any failure — never throws, since
// a failed OCR pass should just leave the photo note's text search
// unaffected rather than surfacing an error anywhere.
export async function runOcr(blob) {
  try {
    const worker = await withTimeout(getWorker(), OCR_TIMEOUT_MS);
    const { data } = await withTimeout(worker.recognize(blob), OCR_TIMEOUT_MS);
    const text = (data?.text || "").trim();
    return text || null;
  } catch {
    return null;
  }
}
