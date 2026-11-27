import { useState } from "react";
import { Plus } from "lucide-react";
import { createFolder, flattenFolders } from "../../utils/hubDb.js";
import { useAuth } from "../../context/AuthContext.jsx";

// The one folder-picking control — a flattened, indented <select> plus an
// inline "+ new folder" form, shared by NoteEditor.jsx and
// PhotoNoteEditor.jsx so every place that files something into a folder
// looks and behaves identically.
export default function FolderSelect({ folders, folderId, onChange, onFolderCreated, label = "Folder" }) {
  const { user } = useAuth();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const flatFolders = flattenFolders(folders);

  async function handleCreate(e) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const folder = await createFolder(user.uid, { name: trimmed });
    onFolderCreated(folder);
    onChange(folder.id);
    setName("");
    setAdding(false);
  }

  if (adding) {
    return (
      <form className="note-editor-new-album" onSubmit={handleCreate}>
        <input
          className="mykitab-new-album-input"
          placeholder="Folder name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
        <button type="submit" className="btn btn-primary">
          Add
        </button>
      </form>
    );
  }

  return (
    <div className="note-editor-album-row">
      <select
        className="select-input note-editor-album-select"
        value={folderId ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        aria-label={label}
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
        onClick={() => setAdding(true)}
        title="New folder"
        aria-label="New folder"
      >
        <Plus size={14} strokeWidth={2.5} />
      </button>
    </div>
  );
}
