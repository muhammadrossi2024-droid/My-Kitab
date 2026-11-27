// One-time migration from the old flat, local-only album lists ("albums"
// in quran-app-my-kitab, "noteAlbums" in quran-app-notes) to the Revision
// Hub's shared Firestore folder tree (utils/hubDb.js).
//
// Runs once per signed-in account per browser (gated by a localStorage
// flag), is additive/non-destructive, and does nothing if there's nothing
// to migrate (a brand-new install, or an account already migrated on
// another device — the old stores are per-browser, so this browser may
// simply never have had any):
//   1. Every old album/note-album becomes a depth-1 folder in Firestore,
//      reusing its original id as the new folder's id — which means every
//      PDF/note that already pointed at that id via albumId needs no
//      remapping, only a field rename.
//   2. Every PDF/note's `albumId` field is renamed to `folderId` in place.
//
// The old "albums"/"noteAlbums" IndexedDB stores are left untouched
// afterwards (harmless, unused leftovers) rather than deleted — dropping
// an IndexedDB object store needs a version bump, which isn't worth
// introducing just to tidy up data nothing reads anymore.
import { collection, doc, setDoc } from "firebase/firestore";
import { db } from "../lib/firebase.js";
import { DEFAULT_FOLDER_COLOR, DEFAULT_FOLDER_EMOJI } from "./hubDb.js";

const FLAG_PREFIX = "mykitab-hub-migrated-v1:";

const KITAB_DB_NAME = "quran-app-my-kitab";
const KITAB_DB_VERSION = 2;
const PDFS_STORE = "pdfs";
const LEGACY_PDF_ALBUMS_STORE = "albums";

const NOTES_DB_NAME = "quran-app-notes";
const NOTES_DB_VERSION = 1;
const NOTES_STORE = "notes";
const LEGACY_NOTE_ALBUMS_STORE = "noteAlbums";

// Mirrors myKitabDb.js's own onupgradeneeded exactly, so whichever module
// happens to open these databases first, both end up with the same stores
// — IndexedDB only runs onupgradeneeded once per version, so every opener
// needs to agree on what gets created.
function openKitabDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KITAB_DB_NAME, KITAB_DB_VERSION);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(PDFS_STORE)) {
        database.createObjectStore(PDFS_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openNotesDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(NOTES_DB_NAME, NOTES_DB_VERSION);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(NOTES_STORE)) {
        const store = database.createObjectStore(NOTES_STORE, { keyPath: "id" });
        store.createIndex("sourceKey", ["source", "sourceKey"], { unique: false });
      }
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

async function readLegacyAlbums(database, storeName) {
  if (!database.objectStoreNames.contains(storeName)) return [];
  const tx = database.transaction(storeName, "readonly");
  return reqToPromise(tx.objectStore(storeName).getAll());
}

async function renameAlbumIdToFolderId(database, storeName) {
  const tx = database.transaction(storeName, "readwrite");
  const store = tx.objectStore(storeName);
  const all = await reqToPromise(store.getAll());
  for (const record of all) {
    if (record.folderId === undefined && record.albumId !== undefined) {
      record.folderId = record.albumId;
      delete record.albumId;
      store.put(record);
    }
  }
  await txToPromise(tx);
}

export async function migrateLegacyAlbumsToFolders(uid) {
  if (!uid || !db) return;
  const flagKey = `${FLAG_PREFIX}${uid}`;
  try {
    if (localStorage.getItem(flagKey) === "done") return;
  } catch {
    // If localStorage is blocked, fall through and just run the migration
    // again — every step here is idempotent (setDoc with a stable id,
    // renaming a field that's then absent on the next pass).
  }

  const foldersCol = collection(db, "users", uid, "folders");

  const kitabDb = await openKitabDb();
  const legacyPdfAlbums = await readLegacyAlbums(kitabDb, LEGACY_PDF_ALBUMS_STORE);
  for (const album of legacyPdfAlbums) {
    await setDoc(
      doc(foldersCol, album.id),
      {
        id: album.id,
        name: album.name,
        parentId: null,
        depth: 1,
        color: DEFAULT_FOLDER_COLOR,
        emoji: DEFAULT_FOLDER_EMOJI,
        pinned: false,
        createdAt: album.createdAt || Date.now(),
        updatedAt: Date.now(),
        deletedAt: null,
        deletionBatchId: null,
        deletionRoot: false,
      },
      { merge: true }
    );
  }
  await renameAlbumIdToFolderId(kitabDb, PDFS_STORE);

  const notesDb = await openNotesDb();
  const legacyNoteAlbums = await readLegacyAlbums(notesDb, LEGACY_NOTE_ALBUMS_STORE);
  for (const album of legacyNoteAlbums) {
    await setDoc(
      doc(foldersCol, album.id),
      {
        id: album.id,
        name: album.name,
        parentId: null,
        depth: 1,
        color: DEFAULT_FOLDER_COLOR,
        emoji: DEFAULT_FOLDER_EMOJI,
        pinned: false,
        createdAt: album.createdAt || Date.now(),
        updatedAt: Date.now(),
        deletedAt: null,
        deletionBatchId: null,
        deletionRoot: false,
      },
      { merge: true }
    );
  }
  await renameAlbumIdToFolderId(notesDb, NOTES_STORE);

  try {
    localStorage.setItem(flagKey, "done");
  } catch {
    // Non-fatal — worst case this re-runs next load, and every step above
    // tolerates that.
  }
}
