// A simplified SM-2 scheduler — the same 4-button (Again/Hard/Good/Easy)
// shape Anki uses, rather than SM-2's original 0-5 grade scale, since
// that's what's actually usable on a phone mid-revision. Intervals are in
// whole days (this is a daily revision app, not a sub-day cramming tool),
// except "Again", which comes back within the same session rather than
// waiting a full day — otherwise a card you just got wrong would vanish
// from "Today's Revision" until tomorrow, which defeats the point of
// marking it wrong.
export const RATING = { AGAIN: 1, HARD: 2, GOOD: 3, EASY: 4 };

export const RATING_LABELS = {
  [RATING.AGAIN]: "Again",
  [RATING.HARD]: "Hard",
  [RATING.GOOD]: "Good",
  [RATING.EASY]: "Easy",
};

const MIN_EASE = 1.3;
const DEFAULT_EASE = 2.5;
const DAY_MS = 24 * 60 * 60 * 1000;
const AGAIN_DELAY_MS = 10 * 60 * 1000; // 10 minutes — back in the same session's queue

// Pure function: given a card's current SM-2 state and a rating, returns
// its next { interval, ease, reps, lapses, due }. Never mutates `card` or
// touches storage — utils/cardsDb.js's gradeCard() is the impure wrapper
// that actually persists this.
export function computeNextSchedule(card, rating) {
  const interval = card.interval || 0;
  const ease = card.ease || DEFAULT_EASE;
  const reps = card.reps || 0;
  const lapses = card.lapses || 0;

  if (rating === RATING.AGAIN) {
    return {
      interval: 0,
      ease: Math.max(MIN_EASE, ease - 0.2),
      reps: 0,
      lapses: lapses + 1,
      due: Date.now() + AGAIN_DELAY_MS,
    };
  }

  if (rating === RATING.HARD) {
    const nextInterval = Math.max(1, Math.round((interval || 1) * 1.2));
    return {
      interval: nextInterval,
      ease: Math.max(MIN_EASE, ease - 0.15),
      reps: reps + 1,
      lapses,
      due: Date.now() + nextInterval * DAY_MS,
    };
  }

  if (rating === RATING.EASY) {
    const nextInterval = Math.round((interval || 1) * ease * 1.3);
    return {
      interval: nextInterval,
      ease: ease + 0.15,
      reps: reps + 1,
      lapses,
      due: Date.now() + nextInterval * DAY_MS,
    };
  }

  // GOOD — the default "I knew it" rating.
  const nextInterval = reps === 0 ? 1 : Math.round((interval || 1) * ease);
  return {
    interval: nextInterval,
    ease,
    reps: reps + 1,
    lapses,
    due: Date.now() + nextInterval * DAY_MS,
  };
}

export function isDue(card, asOf = Date.now()) {
  return !card.suspended && !card.deletedAt && card.due <= asOf;
}
