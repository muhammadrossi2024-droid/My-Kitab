import { Link } from "react-router-dom";
import { NotebookPen, Pause, Play, Trash2, Move } from "lucide-react";
import ArabicText from "../ArabicText.jsx";
import { useLongPress } from "./useLongPress.js";

// A saved ayah's card in the library — Arabic, translation, reference,
// recitation playback (via the app's existing audio engine — see
// MyKitab.jsx's handleToggleAyahAudio, which reuses AudioPlayerContext
// exactly as SurahReader does), a note indicator/button, and the same
// move/delete affordances every other Hub item card has.
export default function SavedAyahCard({ item, isPlaying, canPlay, hasNote, onTogglePlay, onRequestMove, onRequestNote, onRequestDelete }) {
  const longPress = useLongPress(() => onRequestMove(item.id, item.folderId));

  function handleDragStart(e) {
    e.dataTransfer.setData("application/json", JSON.stringify({ type: "ayah", id: item.id }));
  }

  return (
    <div
      className="mykitab-note-card saved-ayah-card"
      draggable
      onDragStart={handleDragStart}
      onPointerDown={longPress.onPointerDown}
      onPointerMove={longPress.onPointerMove}
      onPointerUp={longPress.onPointerUp}
      onPointerCancel={longPress.onPointerCancel}
    >
      <div className="mykitab-note-card-top">
        <div className="mykitab-note-card-source">{item.reference}</div>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            type="button"
            className="mykitab-move-btn"
            onClick={() => onRequestMove(item.id, item.folderId)}
            aria-label="Move saved ayah"
            title="Move to folder"
          >
            <Move size={14} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="mykitab-delete-btn"
            onClick={() => onRequestDelete(item)}
            aria-label="Remove saved ayah"
            title="Remove from Library"
          >
            <Trash2 size={13} strokeWidth={2} />
          </button>
        </div>
      </div>

      <p className="ayah-arabic">
        <ArabicText text={item.arabic} />
      </p>
      <p className="ayah-translation">{item.translation}</p>

      <div className="saved-ayah-actions">
        {canPlay && (
          <button type="button" className="btn" onClick={() => onTogglePlay(item)}>
            {isPlaying ? <Pause size={14} strokeWidth={2} /> : <Play size={14} strokeWidth={2} />}
            {isPlaying ? "Pause" : "Play"}
          </button>
        )}
        <button
          type="button"
          className={"btn" + (hasNote ? " saved-ayah-note-has" : "")}
          onClick={() => onRequestNote(item)}
        >
          <NotebookPen size={14} strokeWidth={2} />
          {hasNote ? "Edit note" : "Add note"}
        </button>
        <Link to={`/surah/${item.ayahRef.surah}#ayah-${item.ayahRef.ayah}`} className="btn">
          Jump to ayah
        </Link>
      </div>
    </div>
  );
}
