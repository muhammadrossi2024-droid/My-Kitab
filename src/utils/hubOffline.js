// Offline caching for the Revision Hub, built on the same two primitives
// utils/offline.js already uses for Qur'an audio/pages: IndexedDB for the
// actual records, Cache Storage for the binary files (here, an occlusion
// card's image) that go with them.
//
// This is deliberately READ-side only: it lets today's due cards and the
// most recently-touched hub items still be *viewed* with no connection,
// and re-caches the latest version the moment a real network fetch
// succeeds again ("syncing when back online"). It does NOT queue
// offline *writes* — grading a card or editing a note still needs a
// connection, same as utils/offline.js itself never queued a write
// either. Building a real offline write queue (conflict resolution,
// replay) is a materially different, much larger feature than "cache
// today's cards and recent notes for offline viewing," so it's flagged
// here rather than attempted.
const DB_NAME = "quran-app-hub-offline";
const DB_VERSION = 1;
const DUE_CARDS_STORE = "dueCards";
const RECENT_ITEMS_STORE = "recentItems";
const IMAGES_STORE = "cachedImages";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DUE_CARDS_STORE)) {
        db.createObjectStore(DUE_CARDS_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(RECENT_ITEMS_STORE)) {
        db.createObjectStore(RECENT_ITEMS_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(IMAGES_STORE)) {
        // Keyed by Storage *path* (e.g. "users/u1/photos/i1/img1.jpg"),
        // not by a getDownloadURL() result — that URL is itself a network
        // call to Firebase, which isn't available offline, so a cache
        // keyed by it could never be looked back up once actually
        // offline. The path is stable and known locally either way.
        db.createObjectStore(IMAGES_STORE, { keyPath: "storagePath" });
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

async function replaceStore(storeName, records) {
  const db = await openDb();
  const tx = db.transaction(storeName, "readwrite");
  const store = tx.objectStore(storeName);
  store.clear();
  for (const record of records) store.put(record);
  await txToPromise(tx);
}

async function readStore(storeName) {
  const db = await openDb();
  const tx = db.transaction(storeName, "readonly");
  return reqToPromise(tx.objectStore(storeName).getAll());
}

export function cacheTodayCards(cards) {
  return replaceStore(DUE_CARDS_STORE, cards).catch(() => {});
}

export function getCachedTodayCards() {
  return readStore(DUE_CARDS_STORE).catch(() => []);
}

export function cacheRecentItems(items) {
  return replaceStore(RECENT_ITEMS_STORE, items).catch(() => {});
}

export function getCachedRecentItems() {
  return readStore(RECENT_ITEMS_STORE).catch(() => []);
}

// Fetches and caches every occlusion card's image so its flashcard can
// still render while offline — best-effort, one failed image never stops
// the rest from caching. `fetchBlob` is utils/hubStorage.js's
// fetchPhotoBlob (kept as a parameter rather than imported directly, so
// this module has no Firebase dependency of its own).
export async function cacheCardImages(cards, fetchBlob) {
  const db = await openDb();
  for (const card of cards) {
    const storagePath = card.occlusion?.storagePath;
    if (card.kind !== "occlusion" || !storagePath) continue;
    try {
      const existing = await reqToPromise(db.transaction(IMAGES_STORE, "readonly").objectStore(IMAGES_STORE).get(storagePath));
      if (existing) continue;
      const blob = await fetchBlob(storagePath);
      const tx = db.transaction(IMAGES_STORE, "readwrite");
      tx.objectStore(IMAGES_STORE).put({ storagePath, blob });
      await txToPromise(tx);
    } catch {
      // Skip this one image — the card still shows, just without its
      // picture, if this is truly offline later.
    }
  }
}

export async function getCachedImageBlobUrl(storagePath) {
  try {
    const db = await openDb();
    const tx = db.transaction(IMAGES_STORE, "readonly");
    const record = await reqToPromise(tx.objectStore(IMAGES_STORE).get(storagePath));
    return record ? URL.createObjectURL(record.blob) : null;
  } catch {
    return null;
  }
}

export function isOnline() {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}
