// Global search across the whole Revision Hub — PDF titles AND their
// extracted page text (via the existing utils/myKitabSearch.js), plain
// notes' text/tags, photo notes' titles/text/tags/OCR text, and saved
// ayahs' reference/Arabic/translation/tags. Reuses
// utils/arabicNormalize.js's normalizeArabic()/isArabicText() exactly as
// myKitabSearch.js already does, so an Arabic query matches regardless of
// diacritics here too.
import { normalizeArabic, isArabicText } from "./arabicNormalize.js";
import { listPdfs } from "./myKitabDb.js";
import { listNotes } from "./notesDb.js";
import { listItems } from "./hubItemsDb.js";
import { searchMyKitab } from "./myKitabSearch.js";

const DAY_MS = 24 * 60 * 60 * 1000;

function matches(haystack, needle, arabic) {
  if (!haystack) return false;
  return arabic ? normalizeArabic(haystack).includes(needle) : haystack.toLowerCase().includes(needle);
}

function noteHref(note) {
  if (note.source === "quran") {
    const [surah, ayah] = note.refKey.split(":");
    return `/surah/${surah}#ayah-${ayah}`;
  }
  if (note.source === "mutoon") return `/mutoon/${note.sourceKey}`;
  if (note.source === "library") return `/my-kitab/${note.sourceKey}`;
  return "/my-kitab";
}

function datePresetCutoff(preset) {
  const now = Date.now();
  if (preset === "today") return now - DAY_MS;
  if (preset === "week") return now - 7 * DAY_MS;
  if (preset === "month") return now - 30 * DAY_MS;
  return 0;
}

// result: { type: "pdf"|"note"|"photo"|"ayah", id, title, snippet,
//           folderId, tags, date, href }
export async function searchHub(uid, query, filters = {}) {
  const q = query.trim();
  if (!q) return [];
  const arabic = isArabicText(q);
  const needle = arabic ? normalizeArabic(q) : q.toLowerCase();

  const [pdfs, notes, items, pdfContentResults] = await Promise.all([
    listPdfs(),
    listNotes(),
    listItems(uid),
    searchMyKitab(q).catch(() => []),
  ]);

  const results = [];

  for (const pdf of pdfs) {
    if (matches(pdf.title, needle, arabic) || matches(pdf.name, needle, arabic)) {
      results.push({
        type: "pdf",
        id: pdf.id,
        title: pdf.title,
        snippet: `${pdf.pageCount} page${pdf.pageCount === 1 ? "" : "s"}`,
        folderId: pdf.folderId,
        tags: [],
        date: pdf.addedAt,
        href: `/my-kitab/${pdf.id}`,
      });
    }
  }

  const seenPdfPages = new Set();
  for (const r of pdfContentResults) {
    const key = `${r.pdfId}:${r.pageNumber}`;
    if (seenPdfPages.has(key)) continue;
    seenPdfPages.add(key);
    const pdf = pdfs.find((p) => p.id === r.pdfId);
    results.push({
      type: "pdf",
      id: r.pdfId,
      title: `${r.pdfTitle} · page ${r.pageNumber}`,
      snippet: r.excerpt,
      folderId: pdf?.folderId ?? null,
      tags: [],
      date: pdf?.addedAt ?? 0,
      href: `/my-kitab/${r.pdfId}?page=${r.pageNumber}&q=${encodeURIComponent(r.matchText)}`,
    });
  }

  for (const note of notes) {
    const hit =
      matches(note.text, needle, arabic) ||
      matches(note.sourceLabel, needle, arabic) ||
      note.tags.some((t) => matches(t, needle, arabic));
    if (hit) {
      results.push({
        type: "note",
        id: note.id,
        title: note.sourceLabel,
        snippet: note.text,
        folderId: note.folderId,
        tags: note.tags,
        date: note.updatedAt,
        href: noteHref(note),
      });
    }
  }

  for (const item of items) {
    if (item.type === "photo") {
      const ocrHit = (item.images || []).some((img) => matches(img.ocrText, needle, arabic));
      const hit =
        matches(item.title, needle, arabic) ||
        matches(item.text, needle, arabic) ||
        (item.tags || []).some((t) => matches(t, needle, arabic)) ||
        ocrHit;
      if (hit) {
        results.push({
          type: "photo",
          id: item.id,
          title: item.title || "Untitled photo note",
          snippet: item.text || (ocrHit ? "Match found in a photo's scanned text" : ""),
          folderId: item.folderId,
          tags: item.tags || [],
          date: item.updatedAt,
          href: `/my-kitab/photo/${item.id}`,
        });
      }
    } else if (item.type === "ayah" && item.ayahRef) {
      const hit =
        matches(item.reference, needle, arabic) ||
        matches(item.arabic, needle, arabic) ||
        matches(item.translation, needle, arabic) ||
        (item.tags || []).some((t) => matches(t, needle, arabic));
      if (hit) {
        results.push({
          type: "ayah",
          id: item.id,
          title: item.reference,
          snippet: item.translation,
          folderId: item.folderId,
          tags: item.tags || [],
          date: item.updatedAt,
          href: `/surah/${item.ayahRef.surah}#ayah-${item.ayahRef.ayah}`,
        });
      }
    }
  }

  let out = results;
  if (filters.folderId) out = out.filter((r) => r.folderId === filters.folderId);
  if (filters.tag) out = out.filter((r) => r.tags.some((t) => t.toLowerCase().includes(filters.tag.toLowerCase())));
  if (filters.type) out = out.filter((r) => r.type === filters.type);
  if (filters.datePreset) {
    const cutoff = datePresetCutoff(filters.datePreset);
    out = out.filter((r) => r.date >= cutoff);
  }
  return out.sort((a, b) => b.date - a.date);
}
