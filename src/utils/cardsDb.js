// Firestore-backed storage for the Revision Engine's flashcards and their
// review history — users/{uid}/cards and users/{uid}/reviews. Same
// per-user isolation and folder-delete-cascade pattern as items/folders
// (see utils/hubDb.js), but intentionally its own top-level collection
// rather than another `items` type: a card's lifecycle (SM-2 state,
// review history) is permanent and independent of whatever note/photo/
// ayah it was made from — deleting the source item later must never
// silently erase review history for a card the user has been grading for
// months.
//
// A card is fully self-contained (front/back/occlusion data is copied in
// at creation, not referenced live) EXCEPT an "occlusion" card's image,
// which points at the photo note's actual Storage file — deleting that
// photo note later will orphan the image on any occlusion cards made from
// it. Documented rather than engineered around (reference-counting photo
// images against flashcards felt like real complexity for an edge case).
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
import { computeNextSchedule } from "./sm2.js";

function requireDb() {
  if (!db) throw new Error("Firestore isn't available right now.");
}

function cardsCollection(uid) {
  return collection(db, "users", uid, "cards");
}

function reviewsCollection(uid) {
  return collection(db, "users", uid, "reviews");
}

function withTimeout(promise, ms = 12000) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("This is taking too long — check your connection and try again.")), ms)
    ),
  ]);
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// card: { id, itemId, folderId, kind: "basic"|"occlusion"|"ayah",
//         front, back,
//         occlusion: { imageId, storagePath, boxes: [{x,y,width,height}], hiddenIndex } | null,
//         ayahRef: {surah, ayah} | null,
//         due, interval, ease, reps, lapses, lastReviewedAt, suspended,
//         createdAt, updatedAt, deletedAt, deletionBatchId, deletionRoot }
export async function createCard(uid, data) {
  requireDb();
  const card = {
    folderId: null,
    occlusion: null,
    ayahRef: null,
    due: Date.now(), // new cards are due immediately — no artificial delay before first review
    interval: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    lastReviewedAt: null,
    suspended: false,
    ...data,
    id: makeCardId(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    deletedAt: null,
    deletionBatchId: null,
    deletionRoot: false,
  };
  await withTimeout(setDoc(doc(cardsCollection(uid), card.id), card));
  return card;
}

export async function getCard(uid, id) {
  requireDb();
  const snap = await withTimeout(getDoc(doc(cardsCollection(uid), id)));
  return snap.exists() ? snap.data() : null;
}

export async function listCards(uid) {
  requireDb();
  const snap = await withTimeout(getDocs(cardsCollection(uid)));
  return snap.docs.map((d) => d.data()).filter((c) => !c.deletedAt);
}

// All of this card's existing kin (any card already made from the same
// source item) — used to avoid creating a second "ayah" card for an
// ayah that already has one (e.g. the Hifz tracker auto-creating one
// while a "Make flashcard" button also exists for the same item).
export async function getCardsByItemId(uid, itemId) {
  const all = await listCards(uid);
  return all.filter((c) => c.itemId === itemId);
}

// Shared by HifzControl.jsx (auto-creating a saved ayah's review card) and
// SavedAyahCard.jsx's own explicit "Make flashcard" button, so there's
// exactly one place deciding what a saved ayah's flashcard looks like and
// exactly one guard against creating a second one.
export async function ensureAyahCardForItem(uid, item) {
  const existing = await getCardsByItemId(uid, item.id);
  const found = existing.find((c) => c.kind === "ayah");
  if (found) return found;
  return createCard(uid, {
    itemId: item.id,
    folderId: item.folderId,
    kind: "ayah",
    ayahRef: item.ayahRef,
    front: item.reference,
    arabic: item.arabic,
    translation: item.translation,
  });
}

export async function updateCard(uid, id, patch) {
  requireDb();
  await withTimeout(updateDoc(doc(cardsCollection(uid), id), { ...patch, updatedAt: Date.now() }));
}

export async function deleteCardPermanently(uid, id) {
  requireDb();
  await withTimeout(deleteDoc(doc(cardsCollection(uid), id)));
}

// Grades a card: computes its next SM-2 schedule, persists it, and
// records the review in history. Returns the updated card.
export async function gradeCard(uid, card, rating) {
  requireDb();
  const schedule = computeNextSchedule(card, rating);
  const now = Date.now();
  const updated = { ...card, ...schedule, lastReviewedAt: now, updatedAt: now };
  await withTimeout(setDoc(doc(cardsCollection(uid), card.id), updated));

  const review = {
    id: makeReviewId(),
    cardId: card.id,
    rating,
    reviewedAt: now,
    prevInterval: card.interval || 0,
    newInterval: schedule.interval,
    ease: schedule.ease,
  };
  await withTimeout(setDoc(doc(reviewsCollection(uid), review.id), review));

  return updated;
}

export async function listReviewsForCard(uid, cardId) {
  requireDb();
  const q = query(reviewsCollection(uid), where("cardId", "==", cardId));
  const snap = await withTimeout(getDocs(q));
  return snap.docs.map((d) => d.data()).sort((a, b) => b.reviewedAt - a.reviewedAt);
}

// Every review ever recorded — used by the Progress dashboard (retention
// rate, reviews-per-day, most/least revised folders). Reviews are never
// deleted by the folder-delete cascade (see the module comment above), so
// this is genuinely the full history, not just what's attached to cards
// that still exist.
export async function listAllReviews(uid) {
  requireDb();
  const snap = await withTimeout(getDocs(reviewsCollection(uid)));
  return snap.docs.map((d) => d.data());
}

// --- Folder-delete cascade support (called from hubDb.js) ---------------

export async function softDeleteCardsInFolders(uid, folderIds, deletionBatchId) {
  requireDb();
  const now = Date.now();
  for (const group of chunk(folderIds, 30)) {
    const q = query(cardsCollection(uid), where("folderId", "in", group));
    const snap = await withTimeout(getDocs(q));
    if (snap.empty) continue;
    const batch = writeBatch(db);
    for (const d of snap.docs) batch.update(d.ref, { deletedAt: now, deletionBatchId, updatedAt: now });
    await withTimeout(batch.commit());
  }
}

export async function restoreCardsInBatch(uid, deletionBatchId) {
  requireDb();
  const q = query(cardsCollection(uid), where("deletionBatchId", "==", deletionBatchId));
  const snap = await withTimeout(getDocs(q));
  if (snap.empty) return;
  const batch = writeBatch(db);
  for (const d of snap.docs) batch.update(d.ref, { deletedAt: null, deletionBatchId: null, updatedAt: Date.now() });
  await withTimeout(batch.commit());
}

export async function purgeCardsInBatch(uid, deletionBatchId) {
  requireDb();
  const q = query(cardsCollection(uid), where("deletionBatchId", "==", deletionBatchId));
  const snap = await withTimeout(getDocs(q));
  const batch = writeBatch(db);
  for (const d of snap.docs) batch.delete(d.ref);
  if (!snap.empty) await withTimeout(batch.commit());
}

export function makeCardId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `card-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function makeReviewId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `review-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
