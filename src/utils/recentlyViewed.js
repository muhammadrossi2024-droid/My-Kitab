// "Recently viewed" / "Continue where you left off" — a small per-browser
// list (not account data, so plain localStorage, same tier as the app's
// other per-device preferences like quranViewMode) of the last 20 Hub
// detail views: opening a PDF in the viewer, or a photo note in its
// editor. Saved ayahs/notes don't have their own dedicated detail view to
// hook into (SurahReader is the Qur'an reader, not a Hub page), so they're
// not tracked here — "continue where you left off" is about hub content
// you were actively reading through, not every ayah you've ever saved.
const KEY = "mykitab-recently-viewed";
const MAX_ENTRIES = 20;

function readList() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeList(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Non-fatal — this is a convenience feature, not data of record.
  }
}

// entry: { type: "pdf"|"photo", id, title, href }
export function recordView(entry) {
  const list = readList().filter((e) => !(e.type === entry.type && e.id === entry.id));
  list.unshift({ ...entry, viewedAt: Date.now() });
  writeList(list.slice(0, MAX_ENTRIES));
}

export function getRecentlyViewed() {
  return readList();
}
