import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Sparkles, X } from "lucide-react";
import ArabicText from "../ArabicText.jsx";
import { fetchSurahJson } from "../../utils/offline.js";
import { ayahOfTheDay } from "../../utils/dailyAyah.js";
import SaveAyahButton from "./SaveAyahButton.jsx";

// The optional "ayah of the day" at the top of the hub — purely
// presentational and controlled by the parent (MyKitab.jsx owns the
// show/hide preference) rather than managing its own visibility, so
// there's one source of truth for "is this on" that a settings link
// elsewhere can also flip.
export default function DailyAyahCard({ onDismiss, savedByRef, onSaved, onUnsaved, locked, onLockedTap }) {
  const [verse, setVerse] = useState(null);
  const [surahInfo, setSurahInfo] = useState(null);

  useEffect(() => {
    const { surah, ayah } = ayahOfTheDay();
    fetchSurahJson(surah)
      .then((data) => {
        setSurahInfo(data);
        setVerse(data.verses.find((v) => v.number === ayah));
      })
      .catch(() => {});
  }, []);

  if (!verse || !surahInfo) return null; // a nice-to-have, not core — fail quiet rather than show an error card

  const refKey = `${surahInfo.number}:${verse.number}`;
  const reference = `${surahInfo.name.transliteration} ${surahInfo.number}:${verse.number}`;

  return (
    <div className="card daily-ayah-card">
      <div className="daily-ayah-header">
        <span className="daily-ayah-label">
          <Sparkles size={13} strokeWidth={2} /> Ayah of the day
        </span>
        <button type="button" className="daily-ayah-dismiss" onClick={onDismiss} aria-label="Hide daily ayah">
          <X size={14} strokeWidth={2} />
        </button>
      </div>
      <p className="ayah-arabic">
        <ArabicText text={verse.arabic} />
      </p>
      <p className="ayah-translation">{verse.translation}</p>
      <div className="daily-ayah-actions">
        <SaveAyahButton
          surah={surahInfo.number}
          ayah={verse.number}
          arabic={verse.arabic}
          translation={verse.translation}
          reference={reference}
          savedItemId={savedByRef.get(refKey) || null}
          onSaved={(itemId) => onSaved(refKey, itemId)}
          onUnsaved={() => onUnsaved(refKey)}
          locked={locked}
          onLockedTap={onLockedTap}
        />
        <Link to={`/surah/${surahInfo.number}#ayah-${verse.number}`} className="btn">
          Jump to ayah
        </Link>
      </div>
    </div>
  );
}
