import { useState } from "react";
import { X } from "lucide-react";

// Tag-chip input — pulled out of NoteEditor.jsx so Photo Notes
// (PhotoNoteEditor.jsx) gets identical tag behavior instead of a second
// copy of the same chip/backspace/comma-commit logic. Commits whatever's
// typed on Enter, comma, or blur (so clicking straight to a Save button —
// which blurs this input first — never drops an in-progress tag).
export default function TagEditor({ tags, onChange, placeholder = "Add tags…" }) {
  const [tagInput, setTagInput] = useState("");

  function commit() {
    const t = tagInput.trim();
    if (t && !tags.some((existing) => existing.toLowerCase() === t.toLowerCase())) {
      onChange([...tags, t]);
    }
    setTagInput("");
  }

  function handleKeyDown(e) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commit();
    } else if (e.key === "Backspace" && !tagInput && tags.length > 0) {
      onChange(tags.slice(0, -1));
    }
  }

  function removeTag(tag) {
    onChange(tags.filter((t) => t !== tag));
  }

  return (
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
        placeholder={tags.length === 0 ? placeholder : "Add another…"}
        value={tagInput}
        onChange={(e) => setTagInput(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={commit}
      />
    </div>
  );
}
