// IndexedDB storage for user notes/flashcards taken on Quran ayahs, Mutoon
// pages, and pages of the user's own uploaded PDFs — same client-side,
// per-browser storage model as myKitabDb.js. Notes stay local-only for now
// (full Firestore sync for note content lands with the rest of the
// Revision Hub's `items` in a later stage); only the folder a note is
// filed into (`folderId`) points at a folder shared with PDFs, which does
// live in Firestore — see utils/hubDb.js.
const DB_NAME = "quran-app-notes";
const DB_VERSION = 1;
const NOTES_STORE = "notes";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(NOTES_STORE)) {
        const store = db.createObjectStore(NOTES_STORE, { keyPath: "id" });
        store.createIndex("sourceKey", ["source", "sourceKey"], { unique: false });
      }
      // v1 also created a "noteAlbums" store, since replaced by the
      // Revision Hub's shared Firestore folder tree (hubDb.js) — see the
      // matching comment in myKitabDb.js for why it's left alone rather
      // than dropped.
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

// See the matching helper in myKitabDb.js — same reasoning.
function effectiveFolderId(note) {
  if (note.folderId !== undefined) return note.folderId;
  return note.albumId ?? null;
}

// note: { id, source: "quran"|"mutoon"|"library", sourceKey (surah number /
//         mutoon bookId / pdf id — scopes the sourceKey index), refKey
//         (unique per note-able unit, e.g. "2:255", "<bookId>-section-3-0",
//         "<pdfId>-page-4"), sourceLabel (human-readable reference shown in
//         My Library), excerpt (short original-text snippet), text (the
//         user's note), tags: string[], folderId: string|null, createdAt,
//         updatedAt, deletedAt, deletionBatchId }
export async function listNotes() {
  const db = await openDb();
  const tx = db.transaction(NOTES_STORE, "readonly");
  const all = await reqToPromise(tx.objectStore(NOTES_STORE).getAll());
  return all
    .filter((n) => !n.deletedAt)
    .map((n) => ({ ...n, folderId: effectiveFolderId(n) }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

// Notes for one surah/book/pdf, keyed by refKey — the shape every reader
// page wants: "does ayah 2:255 already have a note, and what does it say."
export async function listNotesBySourceKey(source, sourceKey) {
  const db = await openDb();
  const tx = db.transaction(NOTES_STORE, "readonly");
  const index = tx.objectStore(NOTES_STORE).index("sourceKey");
  const all = await reqToPromise(index.getAll(IDBKeyRange.only([source, sourceKey])));
  const byRefKey = new Map();
  for (const note of all) {
    if (note.deletedAt) continue;
    byRefKey.set(note.refKey, { ...note, folderId: effectiveFolderId(note) });
  }
  return byRefKey;
}

export async function saveNote(note) {
  const db = await openDb();
  const tx = db.transaction(NOTES_STORE, "readwrite");
  tx.objectStore(NOTES_STORE).put({ deletedAt: null, deletionBatchId: null, ...note });
  await txToPromise(tx);
  return note;
}

export async function deleteNote(id) {
  const db = await openDb();
  const tx = db.transaction(NOTES_STORE, "readwrite");
  tx.objectStore(NOTES_STORE).delete(id);
  await txToPromise(tx);
}

// Soft-deletes every note filed into one of `folderIds`, tagging it with
// `deletionBatchId` — called from hubDb.deleteFolderCascade().
export async function softDeleteNotesInBatch(folderIds, deletionBatchId) {
  const db = await openDb();
  const tx = db.transaction(NOTES_STORE, "readwrite");
  const store = tx.objectStore(NOTES_STORE);
  const all = await reqToPromise(store.getAll());
  const now = Date.now();
  for (const note of all) {
    if (folderIds.includes(effectiveFolderId(note))) {
      note.deletedAt = now;
      note.deletionBatchId = deletionBatchId;
      store.put(note);
    }
  }
  await txToPromise(tx);
}

export async function restoreNotesInBatch(deletionBatchId) {
  const db = await openDb();
  const tx = db.transaction(NOTES_STORE, "readwrite");
  const store = tx.objectStore(NOTES_STORE);
  const all = await reqToPromise(store.getAll());
  for (const note of all) {
    if (note.deletionBatchId === deletionBatchId) {
      note.deletedAt = null;
      note.deletionBatchId = null;
      store.put(note);
    }
  }
  await txToPromise(tx);
}

export async function purgeNotesInBatch(deletionBatchId) {
  const db = await openDb();
  const tx = db.transaction(NOTES_STORE, "readwrite");
  const store = tx.objectStore(NOTES_STORE);
  const all = await reqToPromise(store.getAll());
  for (const note of all) {
    if (note.deletionBatchId === deletionBatchId) store.delete(note.id);
  }
  await txToPromise(tx);
}

export function makeNoteId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `note-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
