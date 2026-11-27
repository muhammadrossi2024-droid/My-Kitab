import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { deleteNote, makeNoteId, saveNote } from "../utils/notesDb.js";
import { createFolder, flattenFolders, listFolders } from "../utils/hubDb.js";
import { useAuth } from "../context/AuthContext.jsx";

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
  const [tagInput, setTagInput] = useState("");
  const [folderId, setFolderId] = useState(existing?.folderId ?? null);
  const [folders, setFolders] = useState([]);
  const [addingFolder, setAddingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    listFolders(user.uid).then(setFolders).catch(() => setFolders([]));
  }, [user.uid]);

  const flatFolders = flattenFolders(folders);

  function commitTag() {
    const t = tagInput.trim();
    if (t && !tags.some((existingTag) => existingTag.toLowerCase() === t.toLowerCase())) {
      setTags([...tags, t]);
    }
    setTagInput("");
  }

  function handleTagKeyDown(e) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commitTag();
    } else if (e.key === "Backspace" && !tagInput && tags.length > 0) {
      setTags(tags.slice(0, -1));
    }
  }

  function removeTag(tag) {
    setTags(tags.filter((t) => t !== tag));
  }

  async function handleCreateFolder(e) {
    e.preventDefault();
    const name = newFolderName.trim();
    if (!name) return;
    const folder = await createFolder(user.uid, { name });
    setFolders((prev) => [...prev, folder]);
    setFolderId(folder.id);
    setNewFolderName("");
    setAddingFolder(false);
  }

  async function handleSave() {
    const trimmed = text.trim();
    if (!trimmed) return;
    setSaving(true);
    if (tagInput.trim()) commitTag();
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

      <div className="note-editor-tags">
        {tags.map((tag) => (
          <span className="note-tag-chip" key={tag}>
            {tag}
            <button type="button" onClick={() => removeTag(tag)} aria-label={`Remove tag ${tag}`}>
              <X size={11} strokeWidth={2.5} />
            </button>
          </span>
        ))}
        <input
          className="note-editor-tag-input"
          placeholder={tags.length === 0 ? "Add tags…" : "Add another…"}
          value={tagInput}
          onChange={(e) => setTagInput(e.target.value)}
          onKeyDown={handleTagKeyDown}
          onBlur={commitTag}
        />
      </div>

      <div className="note-editor-album-row">
        {addingFolder ? (
          <form className="note-editor-new-album" onSubmit={handleCreateFolder}>
            <input
              className="mykitab-new-album-input"
              placeholder="Folder name"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              autoFocus
            />
            <button type="submit" className="btn btn-primary">
              Add
            </button>
          </form>
        ) : (
          <>
            <select
              className="select-input note-editor-album-select"
              value={folderId ?? ""}
              onChange={(e) => setFolderId(e.target.value || null)}
              aria-label="Folder"
            >
              <option value="">No folder</option>
              {flatFolders.map(({ folder, depth }) => (
                <option key={folder.id} value={folder.id}>
                  {"— ".repeat(depth)}
                  {folder.emoji} {folder.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="note-editor-new-album-btn"
              onClick={() => setAddingFolder(true)}
              title="New folder"
              aria-label="New folder"
            >
              <Plus size={14} strokeWidth={2.5} />
            </button>
          </>
        )}
      </div>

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
