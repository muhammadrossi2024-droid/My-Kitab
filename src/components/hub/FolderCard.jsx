import { ChevronRight, Pencil, Star, Trash2 } from "lucide-react";

// One folder tile — grid or list layout (view prop), reused for every
// folder shown in MyKitab.jsx. A folder is a drop target for dragged
// PDFs/notes (desktop) but isn't itself draggable in this stage.
export default function FolderCard({
  folder,
  itemCount,
  lastRevisedLabel,
  view,
  dragOver,
  onOpen,
  onPinToggle,
  onEdit,
  onDeleteRequest,
  onDragOver,
  onDragLeave,
  onDrop,
}) {
  return (
    <div
      className={
        "folder-card" + (view === "list" ? " folder-card-list" : " folder-card-grid") + (dragOver ? " drag-over" : "")
      }
      style={{ "--folder-color": folder.color }}
      onClick={onOpen}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") onOpen();
      }}
    >
      <div className="folder-card-badge" aria-hidden="true">
        {folder.emoji}
      </div>
      <div className="folder-card-main">
        <div className="folder-card-name">{folder.name}</div>
        <div className="folder-card-meta">
          {itemCount} item{itemCount === 1 ? "" : "s"}
          {lastRevisedLabel && <> · last revised {lastRevisedLabel}</>}
        </div>
      </div>
      <div className="folder-card-actions" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className={"folder-card-pin" + (folder.pinned ? " active" : "")}
          onClick={onPinToggle}
          aria-label={folder.pinned ? "Unpin folder" : "Pin folder"}
          title={folder.pinned ? "Unpin" : "Pin"}
        >
          <Star size={14} strokeWidth={2} fill={folder.pinned ? "currentColor" : "none"} />
        </button>
        <button type="button" className="folder-card-edit" onClick={onEdit} aria-label="Edit folder" title="Edit">
          <Pencil size={14} strokeWidth={2} />
        </button>
        <button
          type="button"
          className="folder-card-delete"
          onClick={onDeleteRequest}
          aria-label={`Delete folder ${folder.name}`}
          title="Delete"
        >
          <Trash2 size={14} strokeWidth={2} />
        </button>
        {view === "list" && <ChevronRight size={16} className="folder-card-chevron" aria-hidden="true" />}
      </div>
    </div>
  );
}
