import { useState } from "react";
import { createFolder, updateFolder, FOLDER_COLORS, FOLDER_EMOJIS } from "../../utils/hubDb.js";
import { useAuth } from "../../context/AuthContext.jsx";

// Create/edit form for one folder — name, emoji, color, shared by the
// "+ New folder" and per-folder "Edit" actions in MyKitab.jsx. Lives inside
// a HubModal; owns its own save/cancel row rather than taking a footer
// prop, same pattern as NoteEditor.jsx's self-contained actions row.
export default function FolderForm({ existing, parentId, onSaved, onCancel }) {
  const { user } = useAuth();
  const [name, setName] = useState(existing?.name || "");
  const [color, setColor] = useState(existing?.color || FOLDER_COLORS[0]);
  const [emoji, setEmoji] = useState(existing?.emoji || FOLDER_EMOJIS[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  async function handleSave(e) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setSaving(true);
    setError(null);
    try {
      if (existing) {
        await updateFolder(user.uid, existing.id, { name: trimmed, color, emoji });
        onSaved({ ...existing, name: trimmed, color, emoji });
      } else {
        const folder = await createFolder(user.uid, { name: trimmed, parentId, color, emoji });
        onSaved(folder);
      }
    } catch (err) {
      setError(err.message || "Couldn't save this folder.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="folder-form" onSubmit={handleSave}>
      {error && <p className="folder-form-error">{error}</p>}

      <label className="folder-form-label" htmlFor="folder-name-input">
        Name
      </label>
      <input
        id="folder-name-input"
        className="mykitab-new-album-input"
        placeholder="Folder name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        autoFocus
      />

      <div className="folder-form-label">Colour</div>
      <div className="folder-color-row">
        {FOLDER_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className={"folder-color-swatch" + (color === c ? " active" : "")}
            style={{ background: c }}
            onClick={() => setColor(c)}
            aria-label={`Colour ${c}`}
            aria-pressed={color === c}
          />
        ))}
      </div>

      <div className="folder-form-label">Icon</div>
      <div className="folder-emoji-row">
        {FOLDER_EMOJIS.map((e) => (
          <button
            key={e}
            type="button"
            className={"folder-emoji-swatch" + (emoji === e ? " active" : "")}
            onClick={() => setEmoji(e)}
            aria-label={`Icon ${e}`}
            aria-pressed={emoji === e}
          >
            {e}
          </button>
        ))}
      </div>

      <div className="folder-form-actions">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={!name.trim() || saving}>
          {saving ? "Saving…" : existing ? "Save" : "Create"}
        </button>
      </div>
    </form>
  );
}
