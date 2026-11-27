import HubModal from "./HubModal.jsx";
import { flattenFolders } from "../../utils/hubDb.js";

// One indented list for picking a destination folder — the
// long-press-on-mobile move action, and the explicit "Move" button every
// item card also exposes on desktop so moving never strictly requires a
// drag gesture.
export default function MoveToFolderSheet({ title, folders, currentFolderId, onPick, onClose }) {
  const rows = flattenFolders(folders);
  return (
    <HubModal title={title} onClose={onClose}>
      <div className="move-sheet-list">
        <button
          type="button"
          className={"move-sheet-row" + (currentFolderId === null ? " active" : "")}
          onClick={() => onPick(null)}
        >
          No folder
        </button>
        {rows.map(({ folder, depth }) => (
          <button
            key={folder.id}
            type="button"
            className={"move-sheet-row" + (currentFolderId === folder.id ? " active" : "")}
            style={{ paddingInlineStart: 16 + depth * 18 }}
            onClick={() => onPick(folder.id)}
          >
            <span className="move-sheet-row-emoji" aria-hidden="true">
              {folder.emoji}
            </span>
            {folder.name}
          </button>
        ))}
        {rows.length === 0 && <p className="folder-form-error" style={{ color: "var(--text-muted)" }}>No folders yet — create one first.</p>}
      </div>
    </HubModal>
  );
}
