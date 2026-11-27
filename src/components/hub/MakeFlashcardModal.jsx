import { useState } from "react";
import { useAuth } from "../../context/AuthContext.jsx";
import { createCard } from "../../utils/cardsDb.js";
import HubModal from "./HubModal.jsx";

// A plain front/back "basic" flashcard, pre-filled from whatever note or
// photo note it's made from but editable before it's created — used by
// the "Make flashcard" button on note cards (MyKitab.jsx) and photo notes
// (PhotoNoteEditor.jsx).
export default function MakeFlashcardModal({ itemId, folderId, defaultFront, defaultBack, onCreated, onClose }) {
  const { user } = useAuth();
  const [front, setFront] = useState(defaultFront || "");
  const [back, setBack] = useState(defaultBack || "");
  const [saving, setSaving] = useState(false);

  async function handleCreate(e) {
    e.preventDefault();
    const trimmedFront = front.trim();
    const trimmedBack = back.trim();
    if (!trimmedFront || !trimmedBack) return;
    setSaving(true);
    try {
      const card = await createCard(user.uid, {
        itemId,
        folderId,
        kind: "basic",
        front: trimmedFront,
        back: trimmedBack,
      });
      onCreated(card);
    } finally {
      setSaving(false);
    }
  }

  return (
    <HubModal title="Make flashcard" onClose={onClose}>
      <form onSubmit={handleCreate}>
        <label className="folder-form-label" style={{ marginTop: 0 }}>
          Front
        </label>
        <textarea className="note-editor-textarea" rows={3} value={front} onChange={(e) => setFront(e.target.value)} autoFocus />
        <label className="folder-form-label">Back</label>
        <textarea className="note-editor-textarea" rows={4} value={back} onChange={(e) => setBack(e.target.value)} />
        <div className="folder-form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!front.trim() || !back.trim() || saving}>
            {saving ? "Creating…" : "Create"}
          </button>
        </div>
      </form>
    </HubModal>
  );
}
