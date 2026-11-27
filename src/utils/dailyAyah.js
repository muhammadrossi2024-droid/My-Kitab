// A deterministic "ayah of the day" — the same ayah for the whole day
// (and identical across every device, with nothing to store), rotating
// to a different one tomorrow. This is a stable pseudo-random pick across
// the whole Qur'an seeded by today's date, not a curated/editorial
// "meaningful ayahs" list — building and maintaining a real curated list
// is a content task, not a code one, so this is flagged as the simpler
// stand-in it is.
import { surahMeta } from "../data/surahMeta.js";

const TOTAL_AYAHS = surahMeta.reduce((sum, s) => sum + s.verseCount, 0);

function dayOfYear(d) {
  const start = new Date(d.getFullYear(), 0, 0);
  return Math.floor((d - start) / (24 * 60 * 60 * 1000));
}

export function ayahOfTheDay(date = new Date()) {
  const seed = date.getFullYear() * 1000 + dayOfYear(date);
  let remaining = seed % TOTAL_AYAHS;
  for (const s of surahMeta) {
    if (remaining < s.verseCount) return { surah: s.number, ayah: remaining + 1 };
    remaining -= s.verseCount;
  }
  return { surah: 1, ayah: 1 };
}
