import { useMemo, useState } from "react";
import HubModal from "./HubModal.jsx";
import { surahMeta } from "../../data/surahMeta.js";

// Two-step surah → ayah picker for linking a photo note to one ayah. Reuses
// the existing .ayah-picker-grid/.ayah-picker-item look (see SurahReader's
// own jump-to-ayah popover in index.css) for the ayah-number step, since
// that's exactly the same "pick a number from a grid" interaction — just a
// plain searchable list for picking the surah first, which that popover
// doesn't need (it's already inside one surah).
export default function AyahRefPicker({ onPick, onClose }) {
  const [step, setStep] = useState("surah"); // "surah" | "ayah"
  const [surah, setSurah] = useState(null);
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return surahMeta;
    return surahMeta.filter(
      (s) =>
        s.transliteration.toLowerCase().includes(q) ||
        s.englishMeaning.toLowerCase().includes(q) ||
        String(s.number) === q
    );
  }, [query]);

  if (step === "surah") {
    return (
      <HubModal title="Link an ayah" onClose={onClose}>
        <input
          className="search-input"
          style={{ marginBottom: 12 }}
          placeholder="Search surah by name or number…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
        <div className="surah-pick-list">
          {filtered.map((s) => (
            <button
              key={s.number}
              type="button"
              className="surah-pick-row"
              onClick={() => {
                setSurah(s);
                setStep("ayah");
              }}
            >
              <span className="surah-pick-number">{s.number}</span>
              <span className="surah-pick-name">{s.transliteration}</span>
              <span className="surah-pick-meaning">{s.englishMeaning}</span>
            </button>
          ))}
          {filtered.length === 0 && <div className="empty-state">No surah matches that.</div>}
        </div>
      </HubModal>
    );
  }

  return (
    <HubModal title={`${surah.transliteration} — pick an ayah`} onClose={onClose}>
      <button type="button" className="hub-breadcrumb-link" style={{ marginBottom: 10 }} onClick={() => setStep("surah")}>
        ‹ Back to surahs
      </button>
      <div className="ayah-picker-grid">
        {Array.from({ length: surah.verseCount }, (_, i) => i + 1).map((n) => (
          <button key={n} type="button" className="ayah-picker-item" onClick={() => onPick({ surah: surah.number, ayah: n })}>
            {n}
          </button>
        ))}
      </div>
    </HubModal>
  );
}
