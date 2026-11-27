// Firestore-backed storage for Revision Hub "items" — the first (and so
// far only) type is "photo" (Stage 2's Photo Notes). Lives under
// users/{uid}/items, same per-user isolation and soft-delete-on-folder-
// delete pattern already established for folders (utils/hubDb.js),
// PDFs (utils/myKitabDb.js) and plain notes (utils/notesDb.js). Later
// stages (Saved Ayahs, the Revision Engine's flashcards) are expected to
// add their own `type` to this same collection rather than inventing a
// parallel one, so one query/listing/move-to-folder flow keeps covering
// every kind of hub content.
//
// An item's images carry only metadata + Storage paths here — the actual
// bytes live in Firebase Storage (utils/hubStorage.js). Every mutation
// below is a plain read-modify-write of the whole document (same pattern
// myKitabDb.js/notesDb.js already use for their own records) rather than
// Firestore array-union tricks, since a personal note's image list is
// small and this keeps per-image edits (rotate/crop/OCR result) simple.
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { db } from "../lib/firebase.js";
import { deletePhoto } from "./hubStorage.js";

function requireDb() {
  if (!db) throw new Error("Firestore isn't available right now.");
}

function itemsCollection(uid) {
  return collection(db, "users", uid, "items");
}

function withTimeout(promise, ms = 12000) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("This is taking too long — check your connection and try again.")), ms)
    ),
  ]);
}

// Firestore's `in` operator caps the list size (30, as of recent server
// versions) — chunking keeps this correct even if a very deep/wide folder
// tree ever pushes past that, rather than silently only matching the first
// 30 folder ids.
function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// image: { id, storagePath (original, immutable), displayPath (adjusted
//          render; null until first rotate/crop/brightness edit),
//          thumbPath (small thumb of the display/original), width,
//          height, rotation: 0|90|180|270, crop: {x,y,width,height}|null,
//          brightness: number, annotations: [...], ocrText, ocrStatus:
//          "pending"|"done"|"failed"|"skipped" }
// item: { id, type, folderId, title, tags, text, createdAt, updatedAt,
//         deletedAt, deletionBatchId, deletionRoot, ...type-specific }
//   type "photo": images: [...] (see above)
//   type "ayah" (Saved Ayahs, Stage 3): ayahRef: {surah, ayah}, arabic,
//     translation, reference — the ayah's own text is cached onto the
//     item at save time so a saved-ayah card never has to re-fetch the
//     whole surah just to render itself; only playing its recitation
//     does (via utils/offline.js's fetchSurahJson, same as every other
//     audio playback in the app).
// `data` carries `type` plus whatever fields that type actually uses (a
// photo note's `images`, a saved ayah's `ayahRef`/`arabic`/`translation`/
// `reference`, …) — kept as a generic merge rather than a fixed per-type
// parameter list, since every new item type (Stage 4's flashcards next)
// otherwise means widening this function's signature again.
export async function createItem(uid, data) {
  requireDb();
  const item = {
    folderId: null,
    title: "",
    tags: [],
    text: "",
    images: [],
    ...data,
    id: makeItemId(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    deletedAt: null,
    deletionBatchId: null,
    deletionRoot: false,
  };
  await withTimeout(setDoc(doc(itemsCollection(uid), item.id), item));
  return item;
}

export async function getItem(uid, id) {
  requireDb();
  const snap = await withTimeout(getDoc(doc(itemsCollection(uid), id)));
  return snap.exists() ? snap.data() : null;
}

export async function listItems(uid) {
  requireDb();
  const snap = await withTimeout(getDocs(itemsCollection(uid)));
  return snap.docs
    .map((d) => d.data())
    .filter((i) => !i.deletedAt)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function updateItem(uid, id, patch) {
  requireDb();
  await withTimeout(updateDoc(doc(itemsCollection(uid), id), { ...patch, updatedAt: Date.now() }));
}

// Permanently deletes one item the user explicitly removed (not the
// 30-day-grace folder-delete path below) — same "immediate, no undo"
// behavior as deleting a PDF or a plain note.
export async function deleteItemPermanently(uid, id) {
  requireDb();
  const item = await getItem(uid, id);
  if (item) {
    for (const image of item.images || []) {
      await deletePhoto(image.storagePath);
      await deletePhoto(image.displayPath);
      await deletePhoto(image.thumbPath);
    }
  }
  await withTimeout(deleteDoc(doc(itemsCollection(uid), id)));
}

async function mutateImages(uid, id, mutate) {
  const ref = doc(itemsCollection(uid), id);
  const snap = await withTimeout(getDoc(ref));
  if (!snap.exists()) throw new Error("This note couldn't be found.");
  const item = snap.data();
  const images = mutate(item.images || []);
  await withTimeout(updateDoc(ref, { images, updatedAt: Date.now() }));
  return images;
}

export async function addImageToItem(uid, id, image) {
  return mutateImages(uid, id, (images) => [...images, image]);
}

export async function updateImageInItem(uid, id, imageId, patch) {
  return mutateImages(uid, id, (images) => images.map((img) => (img.id === imageId ? { ...img, ...patch } : img)));
}

export async function removeImageFromItem(uid, id, imageId) {
  const ref = doc(itemsCollection(uid), id);
  const snap = await withTimeout(getDoc(ref));
  if (!snap.exists()) return;
  const item = snap.data();
  const target = (item.images || []).find((img) => img.id === imageId);
  const images = (item.images || []).filter((img) => img.id !== imageId);
  await withTimeout(updateDoc(ref, { images, updatedAt: Date.now() }));
  if (target) {
    await deletePhoto(target.storagePath);
    await deletePhoto(target.displayPath);
    await deletePhoto(target.thumbPath);
  }
}

// --- Folder-delete cascade support (called from hubDb.js) ---------------

export async function softDeleteItemsInFolders(uid, folderIds, deletionBatchId) {
  requireDb();
  const now = Date.now();
  for (const group of chunk(folderIds, 30)) {
    const q = query(itemsCollection(uid), where("folderId", "in", group));
    const snap = await withTimeout(getDocs(q));
    if (snap.empty) continue;
    const batch = writeBatch(db);
    for (const d of snap.docs) {
      batch.update(d.ref, { deletedAt: now, deletionBatchId, updatedAt: now });
    }
    await withTimeout(batch.commit());
  }
}

export async function restoreItemsInBatch(uid, deletionBatchId) {
  requireDb();
  const q = query(itemsCollection(uid), where("deletionBatchId", "==", deletionBatchId));
  const snap = await withTimeout(getDocs(q));
  if (snap.empty) return;
  const batch = writeBatch(db);
  for (const d of snap.docs) {
    batch.update(d.ref, { deletedAt: null, deletionBatchId: null, updatedAt: Date.now() });
  }
  await withTimeout(batch.commit());
}

export async function purgeItemsInBatch(uid, deletionBatchId) {
  requireDb();
  const q = query(itemsCollection(uid), where("deletionBatchId", "==", deletionBatchId));
  const snap = await withTimeout(getDocs(q));
  for (const d of snap.docs) {
    const item = d.data();
    for (const image of item.images || []) {
      await deletePhoto(image.storagePath);
      await deletePhoto(image.displayPath);
      await deletePhoto(image.thumbPath);
    }
    await withTimeout(deleteDoc(d.ref));
  }
}

export function makeItemId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `item-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
