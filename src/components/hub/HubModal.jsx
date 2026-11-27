import { X } from "lucide-react";

// Generic modal shell for the Revision Hub — one component reused for
// every dialog (new/edit folder, move-to-folder sheet, and later stages'
// flashcard/quiz popups) instead of each feature rolling its own backdrop.
// Visually matches the app's existing ConfirmDialog (same backdrop/card
// pattern) but with a real header + scrollable body for longer content.
export default function HubModal({ title, onClose, children, wide = false }) {
  return (
    <div className="confirm-dialog-backdrop" onClick={onClose}>
      <div
        className={"hub-modal" + (wide ? " hub-modal-wide" : "")}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="hub-modal-header">
          <span className="hub-modal-title">{title}</span>
          <button type="button" className="hub-modal-close" onClick={onClose} aria-label="Close">
            <X size={18} strokeWidth={2} />
          </button>
        </div>
        <div className="hub-modal-body">{children}</div>
      </div>
    </div>
  );
}
