// Firestore-backed storage for the Revision Hub's progress tracking —
// users/{uid}/revisionStats. One sparse daily doc per day that actually
// had a review (keyed "YYYY-MM-DD", the user's own LOCAL date — not UTC,
// so a streak doesn't break just because it's past midnight UTC but still
// "today" where the user actually is), plus one "meta" doc for the
// running streak, weekly goal, and earned badges.
//
// Deliberately separate from cardsDb.js's `reviews` collection (the full,
// permanent per-review audit trail) — this is the cheap, pre-aggregated
// summary the dashboard actually reads, so it doesn't have to replay
// potentially thousands of review records on every visit. recordReview()
// keeps the two in sync by being called right alongside gradeCard().
import { collection, doc, getDoc, getDocs, setDoc } from "firebase/firestore";
import { db } from "../lib/firebase.js";
import { RATING } from "./sm2.js";

const META_DOC_ID = "meta";
const DEFAULT_WEEKLY_GOAL = 20;

function requireDb() {
  if (!db) throw new Error("Firestore isn't available right now.");
}

function statsCollection(uid) {
  return collection(db, "users", uid, "revisionStats");
}

function withTimeout(promise, ms = 12000) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("This is taking too long — check your connection and try again.")), ms)
    ),
  ]);
}

// The user's own local calendar date — see module comment for why this
// isn't `toISOString()` (which is UTC and can disagree with "today" near
// midnight).
export function dateKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function defaultMeta() {
  return { streakCurrent: 0, streakBest: 0, lastActiveDate: null, weeklyGoal: DEFAULT_WEEKLY_GOAL, badges: [] };
}

export async function getMeta(uid) {
  requireDb();
  const snap = await withTimeout(getDoc(doc(statsCollection(uid), META_DOC_ID)));
  return snap.exists() ? { ...defaultMeta(), ...snap.data() } : defaultMeta();
}

export async function setWeeklyGoal(uid, goal) {
  requireDb();
  await withTimeout(setDoc(doc(statsCollection(uid), META_DOC_ID), { weeklyGoal: goal }, { merge: true }));
}

// day: { date, reviews, correct } for every day that's had at least one
// review — sparse, so a day with none simply has no doc (the dashboard
// fills the gaps with zeroes itself).
export async function listDailyStats(uid) {
  requireDb();
  const snap = await withTimeout(getDocs(statsCollection(uid)));
  return snap.docs.filter((d) => d.id !== META_DOC_ID).map((d) => d.data());
}

// Called right alongside cardsDb.gradeCard() for every real spaced-
// repetition review (never for Quick Quiz answers — see RevisionQuiz.jsx's
// own module comment on why quiz stays outside SM-2/streak tracking
// entirely). Bumps today's daily doc and advances the streak.
export async function recordReview(uid, rating) {
  requireDb();
  const today = dateKey();

  const dayRef = doc(statsCollection(uid), today);
  const daySnap = await withTimeout(getDoc(dayRef));
  const day = daySnap.exists() ? daySnap.data() : { date: today, reviews: 0, correct: 0 };
  day.reviews += 1;
  if (rating !== RATING.AGAIN) day.correct += 1;
  await withTimeout(setDoc(dayRef, day));

  const metaRef = doc(statsCollection(uid), META_DOC_ID);
  const metaSnap = await withTimeout(getDoc(metaRef));
  const meta = metaSnap.exists() ? { ...defaultMeta(), ...metaSnap.data() } : defaultMeta();
  if (meta.lastActiveDate !== today) {
    const yesterday = dateKey(new Date(Date.now() - 24 * 60 * 60 * 1000));
    meta.streakCurrent = meta.lastActiveDate === yesterday ? meta.streakCurrent + 1 : 1;
    meta.streakBest = Math.max(meta.streakBest, meta.streakCurrent);
    meta.lastActiveDate = today;
  }
  await withTimeout(setDoc(metaRef, meta));

  return { day, meta };
}

// A small, fixed set of milestones — tasteful rather than exhaustive, per
// the spec. Each `check` reads the same aggregate `stats` object the
// Progress dashboard already computes for itself (RevisionProgress.jsx),
// so adding a badge later never means a new query.
export const BADGE_DEFS = [
  { id: "first-review", label: "First Review", description: "Reviewed your first flashcard" },
  { id: "first-ayah", label: "First Saved Ayah", description: "Saved your first ayah to the Library" },
  { id: "streak-7", label: "Week-Long Streak", description: "A 7-day revision streak" },
  { id: "streak-30", label: "Month-Long Streak", description: "A 30-day revision streak" },
  { id: "reviews-100", label: "Centurion", description: "100 flashcard reviews" },
  { id: "reviews-500", label: "Dedicated", description: "500 flashcard reviews" },
  { id: "hifz-10", label: "Ten Ayahs", description: "10 ayahs marked Memorised" },
  { id: "hifz-50", label: "Half a Hundred", description: "50 ayahs marked Memorised" },
];

const BADGE_CHECKS = {
  "first-review": (s) => s.totalReviews >= 1,
  "first-ayah": (s) => s.savedAyahCount >= 1,
  "streak-7": (s) => s.streakBest >= 7,
  "streak-30": (s) => s.streakBest >= 30,
  "reviews-100": (s) => s.totalReviews >= 100,
  "reviews-500": (s) => s.totalReviews >= 500,
  "hifz-10": (s) => s.memorisedCount >= 10,
  "hifz-50": (s) => s.memorisedCount >= 50,
};

// Checks `stats` (whatever RevisionProgress.jsx already computed) against
// every badge not yet earned, persists any newly-earned ones onto the meta
// doc, and returns just the newly-earned definitions (so the dashboard can
// show a "you earned a badge" moment instead of just silently updating).
export async function checkAndAwardBadges(uid, stats, meta) {
  const earnedIds = new Set((meta.badges || []).map((b) => b.id));
  const newly = BADGE_DEFS.filter((def) => !earnedIds.has(def.id) && BADGE_CHECKS[def.id](stats));
  if (newly.length === 0) return [];

  const nextBadges = [...(meta.badges || []), ...newly.map((def) => ({ id: def.id, earnedAt: Date.now() }))];
  await setDoc(doc(statsCollection(uid), META_DOC_ID), { badges: nextBadges }, { merge: true });
  return newly;
}
