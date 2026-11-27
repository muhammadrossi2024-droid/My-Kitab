// IndexedDB storage for the My Kitab personal library — each record holds
// the uploaded PDF's blob plus its extracted per-page text (so search never
// has to re-parse the PDF), stored client-side per-browser like the app's
// existing localStorage progress/settings and Cache Storage offline audio.
// Deliberately kept local-only even after the Revision Hub's folders moved
// to Firestore (see utils/hubDb.js): a PDF's `folderId` just points at one
// of those cloud folder ids, but the PDF itself — including its original
// file — never leaves this device, so a laptop upload doesn't try to push
// a large blob down to a phone on mobile data.
const DB_NAME = "quran-app-my-kitab";
const DB_VERSION = 2;
const STORE = "pdfs";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
      // v2 also created an "albums" store, since replaced by the Revision
      // Hub's shared Firestore folder tree (hubDb.js) — no longer created
      // for new databases, but intentionally left untouched (and unused)
      // in any existing database that already has it, since IndexedDB
      // can't drop a store without a version bump and there's nothing in
      // it worth migrating around for.
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txToPromise(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Reads a record's effective folder id, falling back to the pre-Hub
// `albumId` field for a PDF not yet touched by hubMigrate.js's one-time
// migration (it renames the field in place, but this keeps old records
// usable even if that migration hasn't run yet for some reason).
function effectiveFolderId(record) {
  if (record.folderId !== undefined) return record.folderId;
  return record.albumId ?? null;
}

// record: { id, title, name, size, addedAt, pageCount, folderId, blob,
//           coverThumb, pages: [{ pageNumber, text }], deletedAt,
//           deletionBatchId }
// folderId is null for a PDF not filed into any folder. coverThumb is a
// small PNG Blob of the rendered first page, or null if it couldn't be
// generated. deletedAt/deletionBatchId implement "Recently deleted" when a
// folder this PDF was filed into gets deleted — see hubDb.js.
export async function addPdf(record) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put({ deletedAt: null, deletionBatchId: null, ...record });
  await txToPromise(tx);
}

// Metadata only (no pages text) — cheap-ish to load for the list view.
// coverThumb (a small Blob) is included since the list needs it to render
// thumbnails; the far larger original PDF `blob` is deliberately excluded.
export async function listPdfs() {
  const db = await openDb();
  const tx = db.transaction(STORE, "readonly");
  const all = await reqToPromise(tx.objectStore(STORE).getAll());
  return all
    .filter((r) => !r.deletedAt)
    .map(({ id, title, name, size, addedAt, pageCount, coverThumb, ...rest }) => ({
      id,
      title,
      name,
      size,
      addedAt,
      pageCount,
      folderId: effectiveFolderId(rest),
      coverThumb: coverThumb ?? null,
    }))
    .sort((a, b) => b.addedAt - a.addedAt);
}

// Full records including extracted page text, for search only. Excludes
// soft-deleted PDFs — content pending permanent deletion shouldn't surface
// in search results.
export async function getAllPdfsFull() {
  const db = await openDb();
  const tx = db.transaction(STORE, "readonly");
  const all = await reqToPromise(tx.objectStore(STORE).getAll());
  return all.filter((r) => !r.deletedAt);
}

// One full record (blob + pages) — for opening a single PDF in the viewer.
export async function getPdf(id) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readonly");
  return reqToPromise(tx.objectStore(STORE).get(id));
}

export async function deletePdf(id) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).delete(id);
  await txToPromise(tx);
}

// Moves a PDF into a folder, or back to "All PDFs" when folderId is null.
export async function setPdfFolder(id, folderId) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  const store = tx.objectStore(STORE);
  const record = await reqToPromise(store.get(id));
  if (record) {
    record.folderId = folderId;
    delete record.albumId;
    store.put(record);
  }
  await txToPromise(tx);
}

// Soft-deletes every PDF filed into one of `folderIds`, tagging it with
// `deletionBatchId` so hubDb.restoreFolderBatch()/purgeExpiredDeletions()
// can find it again later. Called from hubDb.deleteFolderCascade().
export async function softDeletePdfsInBatch(folderIds, deletionBatchId) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  const store = tx.objectStore(STORE);
  const all = await reqToPromise(store.getAll());
  const now = Date.now();
  for (const record of all) {
    if (folderIds.includes(effectiveFolderId(record))) {
      record.deletedAt = now;
      record.deletionBatchId = deletionBatchId;
      store.put(record);
    }
  }
  await txToPromise(tx);
}

export async function restorePdfsInBatch(deletionBatchId) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  const store = tx.objectStore(STORE);
  const all = await reqToPromise(store.getAll());
  for (const record of all) {
    if (record.deletionBatchId === deletionBatchId) {
      record.deletedAt = null;
      record.deletionBatchId = null;
      store.put(record);
    }
  }
  await txToPromise(tx);
}

export async function purgePdfsInBatch(deletionBatchId) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  const store = tx.objectStore(STORE);
  const all = await reqToPromise(store.getAll());
  for (const record of all) {
    if (record.deletionBatchId === deletionBatchId) store.delete(record.id);
  }
  await txToPromise(tx);
}

// crypto.randomUUID() is only defined in secure contexts (https/localhost) —
// this falls back to a plain random ID so adding a PDF can't fail outright
// just because it's opened over e.g. a plain-http LAN address.
export function makePdfId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `pdf-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
