import { useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import StorageImage from "./StorageImage.jsx";

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function makeBoxId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `box-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

const DEFAULT_BOX = { width: 0.3, height: 0.12 };
const MIN_BOX_SIZE = 0.04;

// Draw boxes over a photo note's image, then "Create cards" makes one
// occlusion flashcard per box — each one hides just that box on its own
// front face (see Flashcard.jsx's OcclusionFace), so reviewing them tests
// one hidden region at a time rather than all of them at once.
export default function OcclusionEditor({ image, onCreateCards, onCancel }) {
  const [boxes, setBoxes] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [creating, setCreating] = useState(false);
  const containerRef = useRef(null);
  const dragRef = useRef(null);

  function toNorm(e) {
    const rect = containerRef.current.getBoundingClientRect();
    return {
      x: clamp((e.clientX - rect.left) / rect.width, 0, 1),
      y: clamp((e.clientY - rect.top) / rect.height, 0, 1),
    };
  }

  function addBox() {
    const box = {
      id: makeBoxId(),
      x: clamp(0.5 - DEFAULT_BOX.width / 2, 0, 1 - DEFAULT_BOX.width),
      y: clamp(0.5 - DEFAULT_BOX.height / 2, 0, 1 - DEFAULT_BOX.height),
      width: DEFAULT_BOX.width,
      height: DEFAULT_BOX.height,
    };
    setBoxes((prev) => [...prev, box]);
    setSelectedId(box.id);
  }

  function removeBox(id) {
    setBoxes((prev) => prev.filter((b) => b.id !== id));
    if (selectedId === id) setSelectedId(null);
  }

  function startDrag(boxId, mode) {
    return (e) => {
      e.preventDefault();
      e.stopPropagation();
      setSelectedId(boxId);
      const box = boxes.find((b) => b.id === boxId);
      const p = toNorm(e);
      dragRef.current = { boxId, mode, startX: p.x, startY: p.y, startRect: { ...box } };
      e.target.setPointerCapture?.(e.pointerId);
    };
  }

  function onDragMove(e) {
    if (!dragRef.current) return;
    const { boxId, mode, startX, startY, startRect } = dragRef.current;
    const p = toNorm(e);
    const dx = p.x - startX;
    const dy = p.y - startY;
    let next = startRect;
    if (mode === "move") {
      next = {
        ...startRect,
        x: clamp(startRect.x + dx, 0, 1 - startRect.width),
        y: clamp(startRect.y + dy, 0, 1 - startRect.height),
      };
    } else {
      let { x, y, width, height } = startRect;
      if (mode.includes("w")) {
        const newX = clamp(startRect.x + dx, 0, startRect.x + startRect.width - MIN_BOX_SIZE);
        width = startRect.width + (startRect.x - newX);
        x = newX;
      }
      if (mode.includes("e")) {
        width = clamp(startRect.width + dx, MIN_BOX_SIZE, 1 - startRect.x);
      }
      if (mode.includes("n")) {
        const newY = clamp(startRect.y + dy, 0, startRect.y + startRect.height - MIN_BOX_SIZE);
        height = startRect.height + (startRect.y - newY);
        y = newY;
      }
      if (mode.includes("s")) {
        height = clamp(startRect.height + dy, MIN_BOX_SIZE, 1 - startRect.y);
      }
      next = { x, y, width, height };
    }
    setBoxes((prev) => prev.map((b) => (b.id === boxId ? { ...b, ...next } : b)));
  }

  function endDrag() {
    dragRef.current = null;
  }

  async function handleCreateCards() {
    setCreating(true);
    try {
      await onCreateCards(boxes.map(({ id, ...rect }) => rect));
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="hub-fullscreen-editor">
      <div className="hub-fullscreen-header">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <span className="hub-fullscreen-title">Image occlusion</span>
        <button type="button" className="btn btn-primary" onClick={handleCreateCards} disabled={boxes.length === 0 || creating}>
          {creating ? "Creating…" : `Create ${boxes.length || ""} card${boxes.length === 1 ? "" : "s"}`}
        </button>
      </div>

      <div className="image-adjust-stage">
        <div
          className="image-adjust-wrapper occlusion-editor-wrapper"
          style={{ aspectRatio: `${image.width} / ${image.height}` }}
          onClick={() => setSelectedId(null)}
        >
          <StorageImage path={image.displayPath || image.storagePath} className="image-adjust-img-static" alt="" />
          <div className="image-crop-box" ref={containerRef} onPointerMove={onDragMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
            {boxes.map((box) => (
              <div
                key={box.id}
                className={"occlusion-box" + (selectedId === box.id ? " selected" : "")}
                style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.width * 100}%`, height: `${box.height * 100}%` }}
                onPointerDown={startDrag(box.id, "move")}
                onClick={(e) => e.stopPropagation()}
              >
                {selectedId === box.id && (
                  <>
                    {["nw", "ne", "sw", "se"].map((corner) => (
                      <div key={corner} className={`image-crop-handle image-crop-handle-${corner}`} onPointerDown={startDrag(box.id, corner)} />
                    ))}
                    <button
                      type="button"
                      className="occlusion-box-delete"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeBox(box.id);
                      }}
                      aria-label="Delete this box"
                    >
                      <Trash2 size={12} strokeWidth={2} />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="image-adjust-controls">
        <button type="button" className="btn" onClick={addBox}>
          <Plus size={14} strokeWidth={2} /> Add box
        </button>
        <p className="image-adjust-label" style={{ marginTop: 10 }}>
          Draw a box over each part you want to hide and recall — tap a box to resize or delete it. Each box becomes its own
          flashcard.
        </p>
      </div>
    </div>
  );
}
