import { useRef, useState } from "react";
import { Eraser, Highlighter, Pencil, Type, Undo2 } from "lucide-react";
import ConfirmDialog from "../ConfirmDialog.jsx";

const COLORS = ["#e11d48", "#f59e0b", "#2563eb", "#16a34a", "#111111"];

function makeAnnotationId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `ann-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

// A pen/highlighter/text overlay drawn on top of a photo — stored as its
// own vector data (annotations: [...]) completely separate from the image
// underneath, which is why rotate/crop/brightness and OCR never have to
// account for it, and why the original upload is never touched by it.
// Normalized (0..1) coordinates throughout, via an <svg viewBox="0 0 1 1">
// with vector-effect="non-scaling-stroke" on every stroke so line
// thickness stays a constant screen size regardless of the image's actual
// pixel dimensions or display size.
//
// Also used read-only (no toolbar, no pointer handling) by
// PhotoImageViewer.jsx to show the same annotations composited over the
// full-screen photo.
export default function AnnotationLayer({ annotations, readOnly = false, onChange }) {
  const [tool, setTool] = useState("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [currentStroke, setCurrentStroke] = useState(null);
  const [textDraft, setTextDraft] = useState(null); // { x, y, value } | null
  const [confirmClear, setConfirmClear] = useState(false);
  const containerRef = useRef(null);

  function toNorm(e) {
    const rect = containerRef.current.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  }

  function handlePointerDown(e) {
    if (readOnly) return;
    if (tool === "text") {
      setTextDraft({ ...toNorm(e), value: "" });
      return;
    }
    e.target.setPointerCapture?.(e.pointerId);
    setCurrentStroke([toNorm(e)]);
  }

  function handlePointerMove(e) {
    if (!currentStroke) return;
    setCurrentStroke((prev) => [...prev, toNorm(e)]);
  }

  function commitStroke() {
    if (currentStroke && currentStroke.length > 1) {
      const stroke = { id: makeAnnotationId(), tool, color, points: currentStroke };
      onChange([...annotations, stroke]);
    }
    setCurrentStroke(null);
  }

  function commitText() {
    if (textDraft && textDraft.value.trim()) {
      onChange([...annotations, { id: makeAnnotationId(), tool: "text", color, x: textDraft.x, y: textDraft.y, text: textDraft.value.trim() }]);
    }
    setTextDraft(null);
  }

  function handleUndo() {
    onChange(annotations.slice(0, -1));
  }

  function pointsToAttr(points) {
    return points.map((p) => `${p.x} ${p.y}`).join(" ");
  }

  const strokes = annotations.filter((a) => a.tool === "pen" || a.tool === "highlighter");
  const texts = annotations.filter((a) => a.tool === "text");

  return (
    <div
      className={"annotation-layer" + (readOnly ? " annotation-layer-readonly" : "")}
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={commitStroke}
      onPointerCancel={commitStroke}
    >
      <svg className="annotation-svg" viewBox="0 0 1 1" preserveAspectRatio="none">
        {strokes.map((s) => (
          <polyline
            key={s.id}
            points={pointsToAttr(s.points)}
            fill="none"
            stroke={s.color}
            strokeWidth={s.tool === "highlighter" ? 20 : 3}
            strokeOpacity={s.tool === "highlighter" ? 0.35 : 1}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {currentStroke && (
          <polyline
            points={pointsToAttr(currentStroke)}
            fill="none"
            stroke={color}
            strokeWidth={tool === "highlighter" ? 20 : 3}
            strokeOpacity={tool === "highlighter" ? 0.35 : 1}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      {texts.map((t) => (
        <div key={t.id} className="annotation-text-box" style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%`, color: t.color }}>
          {t.text}
        </div>
      ))}

      {textDraft && (
        <input
          className="annotation-text-input"
          style={{ left: `${textDraft.x * 100}%`, top: `${textDraft.y * 100}%`, color }}
          value={textDraft.value}
          autoFocus
          onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitText();
            if (e.key === "Escape") setTextDraft(null);
          }}
          onBlur={commitText}
        />
      )}

      {!readOnly && (
        <div className="annotation-toolbar" onPointerDown={(e) => e.stopPropagation()}>
          <div className="annotation-tool-group">
            <button
              type="button"
              className={"annotation-tool-btn" + (tool === "pen" ? " active" : "")}
              onClick={() => setTool("pen")}
              aria-label="Pen"
              title="Pen"
            >
              <Pencil size={16} strokeWidth={2} />
            </button>
            <button
              type="button"
              className={"annotation-tool-btn" + (tool === "highlighter" ? " active" : "")}
              onClick={() => setTool("highlighter")}
              aria-label="Highlighter"
              title="Highlighter"
            >
              <Highlighter size={16} strokeWidth={2} />
            </button>
            <button
              type="button"
              className={"annotation-tool-btn" + (tool === "text" ? " active" : "")}
              onClick={() => setTool("text")}
              aria-label="Text"
              title="Text"
            >
              <Type size={16} strokeWidth={2} />
            </button>
          </div>
          <div className="annotation-color-row">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={"annotation-color-swatch" + (color === c ? " active" : "")}
                style={{ background: c }}
                onClick={() => setColor(c)}
                aria-label={`Colour ${c}`}
              />
            ))}
          </div>
          <div className="annotation-tool-group">
            <button
              type="button"
              className="annotation-tool-btn"
              onClick={handleUndo}
              disabled={annotations.length === 0}
              aria-label="Undo"
              title="Undo"
            >
              <Undo2 size={16} strokeWidth={2} />
            </button>
            <button
              type="button"
              className="annotation-tool-btn"
              onClick={() => setConfirmClear(true)}
              disabled={annotations.length === 0}
              aria-label="Clear all"
              title="Clear all"
            >
              <Eraser size={16} strokeWidth={2} />
            </button>
          </div>
        </div>
      )}

      {confirmClear && (
        <ConfirmDialog
          title="Clear all annotations?"
          message="Every pen, highlighter and text mark on this photo will be removed. The photo itself is unaffected."
          confirmLabel="Clear"
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => {
            onChange([]);
            setConfirmClear(false);
          }}
        />
      )}
    </div>
  );
}

export { makeAnnotationId };
