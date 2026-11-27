// Firestore-backed storage for the Revision Hub's folder tree — the one
// organizational concept shared by both uploaded PDFs (myKitabDb.js) and
// notes (notesDb.js), replacing their previous separate, flat "albums" and
// "note albums" lists. Firestore (not IndexedDB) so the folder tree itself
// is identical on every device the moment you sign in, same reasoning as
// customDuasDb.js. The PDFs/notes *filed into* a folder stay exactly where
// they already lived (per-browser IndexedDB) — only the folder shells, and
// which folder each item points to by id, live here.
//
// Soft delete: deleting a folder marks it (and, cascading, every descendant
// folder and every PDF/note filed into any of them) with deletedAt plus a
// shared deletionBatchId — the id of the folder the user actually deleted.
// "Recently deleted" only ever lists deletionRoot:true documents (one row
// per delete action, not one per affected folder), and restoring a row
// clears deletedAt on every document that shares its deletionBatchId.
// purgeExpiredDeletions() hard-deletes anything whose batch is >30 days old.
import {
  collection,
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
import { softDeletePdfsInBatch, restorePdfsInBatch, purgePdfsInBatch } from "./myKitabDb.js";
import { softDeleteNotesInBatch, restoreNotesInBatch, purgeNotesInBatch } from "./notesDb.js";
import { softDeleteItemsInFolders, restoreItemsInBatch, purgeItemsInBatch } from "./hubItemsDb.js";
import { softDeleteCardsInFolders, restoreCardsInBatch, purgeCardsInBatch } from "./cardsDb.js";

export const MAX_FOLDER_DEPTH = 3;
const RECENTLY_DELETED_DAYS = 30;

function requireDb() {
  if (!db) throw new Error("Firestore isn't available right now.");
}

function foldersCollection(uid) {
  return collection(db, "users", uid, "folders");
}

function withTimeout(promise, ms = 12000) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("This is taking too long — check your connection and try again.")), ms)
    ),
  ]);
}

// folder: { id, name, parentId: string|null, depth: 1..MAX_FOLDER_DEPTH,
//           color, emoji, pinned, createdAt, updatedAt,
//           deletedAt: number|null, deletionBatchId: string|null,
//           deletionRoot: boolean }
export async function listFolders(uid) {
  requireDb();
  const snap = await withTimeout(getDocs(foldersCollection(uid)));
  return snap.docs
    .map((d) => d.data())
    .filter((f) => !f.deletedAt)
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || a.name.localeCompare(b.name));
}

// Only the folder actually chosen for deletion, not every cascaded
// descendant — see module comment.
export async function listRecentlyDeletedFolders(uid) {
  requireDb();
  const q = query(foldersCollection(uid), where("deletionRoot", "==", true));
  const snap = await withTimeout(getDocs(q));
  return snap.docs
    .map((d) => d.data())
    .filter((f) => !!f.deletedAt)
    .sort((a, b) => b.deletedAt - a.deletedAt);
}

export async function createFolder(uid, { name, parentId = null, color, emoji }) {
  requireDb();
  let depth = 1;
  if (parentId) {
    const parentSnap = await withTimeout(getDoc(doc(foldersCollection(uid), parentId)));
    const parent = parentSnap.exists() ? parentSnap.data() : null;
    if (!parent) throw new Error("The parent folder couldn't be found.");
    depth = parent.depth + 1;
    if (depth > MAX_FOLDER_DEPTH) {
      throw new Error(`Folders can only be nested ${MAX_FOLDER_DEPTH} levels deep.`);
    }
  }
  const folder = {
    id: makeFolderId(),
    name,
    parentId,
    depth,
    color: color || DEFAULT_FOLDER_COLOR,
    emoji: emoji || DEFAULT_FOLDER_EMOJI,
    pinned: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    deletedAt: null,
    deletionBatchId: null,
    deletionRoot: false,
  };
  await withTimeout(setDoc(doc(foldersCollection(uid), folder.id), folder));
  return folder;
}

// Partial update — name/color/emoji/pinned/parentId. Re-validates depth
// whenever parentId changes.
export async function updateFolder(uid, id, patch) {
  requireDb();
  const ref = doc(foldersCollection(uid), id);
  const next = { ...patch, updatedAt: Date.now() };
  if (Object.prototype.hasOwnProperty.call(patch, "parentId")) {
    if (patch.parentId) {
      const parentSnap = await withTimeout(getDoc(doc(foldersCollection(uid), patch.parentId)));
      const parent = parentSnap.exists() ? parentSnap.data() : null;
      if (!parent) throw new Error("The parent folder couldn't be found.");
      next.depth = parent.depth + 1;
      if (next.depth > MAX_FOLDER_DEPTH) {
        throw new Error(`Folders can only be nested ${MAX_FOLDER_DEPTH} levels deep.`);
      }
    } else {
      next.depth = 1;
    }
  }
  await withTimeout(updateDoc(ref, next));
}

export async function setFolderPinned(uid, id, pinned) {
  return updateFolder(uid, id, { pinned });
}

// Deletes `id` and every descendant folder, soft-deleting every PDF/note
// filed anywhere in that subtree too, all tagged with one deletionBatchId
// (= id) so a single "Recently deleted" row can undo the whole thing.
export async function deleteFolderCascade(uid, id) {
  requireDb();
  const all = (await withTimeout(getDocs(foldersCollection(uid)))).docs.map((d) => d.data());
  const subtreeIds = collectSubtreeIds(all, id);

  const batch = writeBatch(db);
  const now = Date.now();
  for (const folderId of subtreeIds) {
    batch.update(doc(foldersCollection(uid), folderId), {
      deletedAt: now,
      deletionBatchId: id,
      deletionRoot: folderId === id,
      updatedAt: now,
    });
  }
  await withTimeout(batch.commit());

  await softDeletePdfsInBatch(subtreeIds, id);
  await softDeleteNotesInBatch(subtreeIds, id);
  await softDeleteItemsInFolders(uid, subtreeIds, id);
  await softDeleteCardsInFolders(uid, subtreeIds, id);
}

export async function restoreFolderBatch(uid, batchId) {
  requireDb();
  const q = query(foldersCollection(uid), where("deletionBatchId", "==", batchId));
  const snap = await withTimeout(getDocs(q));
  const batch = writeBatch(db);
  for (const d of snap.docs) {
    batch.update(d.ref, { deletedAt: null, deletionBatchId: null, deletionRoot: false, updatedAt: Date.now() });
  }
  await withTimeout(batch.commit());

  await restorePdfsInBatch(batchId);
  await restoreNotesInBatch(batchId);
  await restoreItemsInBatch(uid, batchId);
  await restoreCardsInBatch(uid, batchId);
}

// Hard-deletes every folder/PDF/note belonging to any deletion batch older
// than 30 days. Safe to call opportunistically (e.g. on My Library mount)
// — a no-op when nothing has aged out yet.
export async function purgeExpiredDeletions(uid) {
  requireDb();
  const cutoff = Date.now() - RECENTLY_DELETED_DAYS * 24 * 60 * 60 * 1000;
  const q = query(foldersCollection(uid), where("deletionRoot", "==", true));
  const snap = await withTimeout(getDocs(q));
  const expiredBatchIds = snap.docs.map((d) => d.data()).filter((f) => f.deletedAt < cutoff).map((f) => f.id);
  if (expiredBatchIds.length === 0) return;

  for (const batchId of expiredBatchIds) {
    const inBatchQ = query(foldersCollection(uid), where("deletionBatchId", "==", batchId));
    const inBatchSnap = await withTimeout(getDocs(inBatchQ));
    const batch = writeBatch(db);
    for (const d of inBatchSnap.docs) batch.delete(d.ref);
    await withTimeout(batch.commit());
    await purgePdfsInBatch(batchId);
    await purgeNotesInBatch(batchId);
    await purgeItemsInBatch(uid, batchId);
    await purgeCardsInBatch(uid, batchId);
  }
}

function collectSubtreeIds(allFolders, rootId) {
  const ids = [rootId];
  let frontier = [rootId];
  while (frontier.length > 0) {
    const children = allFolders.filter((f) => frontier.includes(f.parentId)).map((f) => f.id);
    ids.push(...children);
    frontier = children;
  }
  return ids;
}

// Flattens the folder tree into a depth-ordered list ({ folder, depth })
// for anywhere that needs to render it as one indented list — a <select>,
// a move-to-folder sheet, etc.
export function flattenFolders(folders, parentId = null, depth = 0) {
  const children = folders.filter((f) => f.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name));
  return children.flatMap((f) => [{ folder: f, depth }, ...flattenFolders(folders, f.id, depth + 1)]);
}

// Builds the breadcrumb chain from root down to (and including) `folderId`.
export function folderPath(allFolders, folderId) {
  const byId = new Map(allFolders.map((f) => [f.id, f]));
  const path = [];
  let current = folderId ? byId.get(folderId) : null;
  while (current) {
    path.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : null;
  }
  return path;
}

export const FOLDER_COLORS = [
  "#7c3aed", // library purple (app default accent for this page)
  "#2563eb", // mutoon blue
  "#2f6a4f", // quran green
  "#a8710a", // dhikr amber
  "#c0392b", // red
  "#0d9488", // teal
  "#be185d", // pink
  "#52525b", // neutral gray
];

export const FOLDER_EMOJIS = [
  "📁", "📖", "📘", "🕋", "🌙", "⭐", "📝", "🔖", "🎯", "📚", "✏️", "🧠", "✅", "🔁", "❤️", "💭",
];

export const DEFAULT_FOLDER_COLOR = FOLDER_COLORS[0];
export const DEFAULT_FOLDER_EMOJI = FOLDER_EMOJIS[0];

export function makeFolderId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `folder-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
