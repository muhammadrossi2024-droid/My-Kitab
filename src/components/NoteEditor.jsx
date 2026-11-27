import { useEffect, useState } from "react";
import { deleteNote, makeNoteId, saveNote } from "../utils/notesDb.js";
import { listFolders } from "../utils/hubDb.js";
import { useAuth } from "../context/AuthContext.jsx";
import TagEditor from "./hub/TagEditor.jsx";
import FolderSelect from "./hub/FolderSelect.jsx";

// The note-taking form itself — shared verbatim by the Quran/Mutoon flip
// cards (as the card's back face) and the PDF viewer's note popover (which
// doesn't flip, but needs the exact same fields), so a note always looks
// and behaves the same regardless of where it was taken.
export default function NoteEditor({
  source,
  sourceKey,
  refKey,
  sourceLabel,
  excerpt,
  existing,
  onSaved,
  onDeleted,
  onCancel,
}) {
  const { user } = useAuth();
  const [text, setText] = useState(existing?.text || "");
  const [tags, setTags] = useState(existing?.tags || []);
  const [folderId, setFolderId] = useState(existing?.folderId ?? null);
  const [folders, setFolders] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    listFolders(user.uid).then(setFolders).catch(() => setFolders([]));
  }, [user.uid]);

  async function handleSave() {
    const trimmed = text.trim();
    if (!trimmed) return;
    setSaving(true);
    const note = {
      id: existing?.id || makeNoteId(),
      source,
      sourceKey,
      refKey,
      sourceLabel,
      excerpt,
      text: trimmed,
      tags,
      folderId,
      createdAt: existing?.createdAt || Date.now(),
      updatedAt: Date.now(),
    };
    await saveNote(note);
    setSaving(false);
    onSaved(note);
  }

  async function handleDelete() {
    if (!existing) return;
    await deleteNote(existing.id);
    onDeleted(existing.id);
  }

  return (
    <div className="note-editor">
      {excerpt && <p className="note-editor-excerpt">"{excerpt}"</p>}

      <textarea
        className="note-editor-textarea"
        placeholder="Write a note…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        autoFocus
      />

      <TagEditor tags={tags} onChange={setTags} />

      <FolderSelect
        folders={folders}
        folderId={folderId}
        onChange={setFolderId}
        onFolderCreated={(folder) => setFolders((prev) => [...prev, folder])}
      />

      <div className="note-editor-actions">
        {existing ? (
          <button type="button" className="btn btn-danger" onClick={handleDelete}>
            Delete
          </button>
        ) : (
          <span />
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSave}
            disabled={!text.trim() || saving}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
