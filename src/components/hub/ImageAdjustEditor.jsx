import { useEffect, useRef, useState } from "react";
import { RotateCcw, RotateCw } from "lucide-react";
import { getPhotoUrl } from "../../utils/hubStorage.js";

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

const DEFAULT_CROP = { x: 0, y: 0, width: 1, height: 1 };
const MIN_CROP_SIZE = 0.1;

// Rotate / crop / brightness, re-derived from the image's untouched
// original every time (see utils/imageTools.js) rather than mutating
// anything — the crop box's normalized coordinates are defined against
// the already-ROTATED frame, which is also how the preview below is laid
// out: the wrapper's own box IS the rotated frame (sized via aspect-ratio
// from the original's natural dimensions), so screen-space drag deltas
// map straight to crop-rect deltas with no extra transform math.
export default function ImageAdjustEditor({ image, onSave, onCancel }) {
  const [sourceUrl, setSourceUrl] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [rotation, setRotation] = useState(image.rotation || 0);
  const [brightness, setBrightness] = useState(image.brightness || 0);
  const [crop, setCrop] = useState(image.crop || DEFAULT_CROP);
  const [saving, setSaving] = useState(false);
  const containerRef = useRef(null);
  const dragRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    getPhotoUrl(image.storagePath)
      .then((url) => {
        if (!cancelled) setSourceUrl(url);
      })
      .catch(() => {
        if (!cancelled) setLoadError("This photo couldn't be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [image.storagePath]);

  const rotated90 = rotation === 90 || rotation === 270;
  const rotW = rotated90 ? image.height : image.width;
  const rotH = rotated90 ? image.width : image.height;

  function rotateBy(delta) {
    const next = ((rotation + delta) % 360 + 360) % 360;
    setRotation(next);
    setCrop(DEFAULT_CROP); // a crop drawn for the old orientation rarely still makes sense
  }

  function toNorm(e) {
    const rect = containerRef.current.getBoundingClientRect();
    return {
      x: clamp((e.clientX - rect.left) / rect.width, 0, 1),
      y: clamp((e.clientY - rect.top) / rect.height, 0, 1),
    };
  }

  function startDrag(mode) {
    return (e) => {
      e.preventDefault();
      e.stopPropagation();
      const p = toNorm(e);
      dragRef.current = { mode, startX: p.x, startY: p.y, startRect: { ...crop } };
      e.target.setPointerCapture?.(e.pointerId);
    };
  }

  function onDragMove(e) {
    if (!dragRef.current) return;
    const p = toNorm(e);
    const dx = p.x - dragRef.current.startX;
    const dy = p.y - dragRef.current.startY;
    const start = dragRef.current.startRect;
    let next = start;
    if (dragRef.current.mode === "move") {
      next = {
        ...start,
        x: clamp(start.x + dx, 0, 1 - start.width),
        y: clamp(start.y + dy, 0, 1 - start.height),
      };
    } else {
      let { x, y, width, height } = start;
      if (dragRef.current.mode.includes("w")) {
        const newX = clamp(start.x + dx, 0, start.x + start.width - MIN_CROP_SIZE);
        width = start.width + (start.x - newX);
        x = newX;
      }
      if (dragRef.current.mode.includes("e")) {
        width = clamp(start.width + dx, MIN_CROP_SIZE, 1 - start.x);
      }
      if (dragRef.current.mode.includes("n")) {
        const newY = clamp(start.y + dy, 0, start.y + start.height - MIN_CROP_SIZE);
        height = start.height + (start.y - newY);
        y = newY;
      }
      if (dragRef.current.mode.includes("s")) {
        height = clamp(start.height + dy, MIN_CROP_SIZE, 1 - start.y);
      }
      next = { x, y, width, height };
    }
    setCrop(next);
  }

  function endDrag() {
    dragRef.current = null;
  }

  function resetCrop() {
    setCrop(DEFAULT_CROP);
  }

  const isFullCrop = crop.x === 0 && crop.y === 0 && crop.width === 1 && crop.height === 1;

  async function handleSave() {
    setSaving(true);
    try {
      await onSave({ rotation, brightness, crop: isFullCrop ? null : crop });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="hub-fullscreen-editor">
      <div className="hub-fullscreen-header">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <span className="hub-fullscreen-title">Adjust photo</span>
        <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>

      <div className="image-adjust-stage">
        {loadError && <div className="empty-state">{loadError}</div>}
        {!loadError && (
          <div className="image-adjust-wrapper" style={{ aspectRatio: `${rotW} / ${rotH}` }}>
            {sourceUrl && (
              <img
                className="image-adjust-img"
                src={sourceUrl}
                alt=""
                style={{
                  filter: `brightness(${1 + brightness / 100})`,
                  transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                  // Only `width` is ever set directly — `height: auto` then
                  // follows the <img>'s own intrinsic aspect ratio, which is
                  // what makes the post-rotation bounding box come out
                  // exactly right (a plain CSS % height can't reference the
                  // wrapper's *width* the way this needs for the 90/270
                  // cases, so this sidesteps that rather than fighting it).
                  width: rotated90 ? `${(image.width / image.height) * 100}%` : "100%",
                  height: "auto",
                }}
              />
            )}
            <div
              className="image-crop-box"
              ref={containerRef}
              onPointerMove={onDragMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <div
                className="image-crop-rect"
                style={{
                  left: `${crop.x * 100}%`,
                  top: `${crop.y * 100}%`,
                  width: `${crop.width * 100}%`,
                  height: `${crop.height * 100}%`,
                }}
                onPointerDown={startDrag("move")}
              >
                {["nw", "ne", "sw", "se"].map((corner) => (
                  <div
                    key={corner}
                    className={`image-crop-handle image-crop-handle-${corner}`}
                    onPointerDown={startDrag(corner)}
                  />
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="image-adjust-controls">
        <div className="image-adjust-row">
          <button type="button" className="btn" onClick={() => rotateBy(-90)} aria-label="Rotate left" title="Rotate left">
            <RotateCcw size={16} strokeWidth={2} />
          </button>
          <button type="button" className="btn" onClick={() => rotateBy(90)} aria-label="Rotate right" title="Rotate right">
            <RotateCw size={16} strokeWidth={2} />
          </button>
          {!isFullCrop && (
            <button type="button" className="btn" onClick={resetCrop}>
              Reset crop
            </button>
          )}
        </div>
        <label className="image-adjust-label" htmlFor="brightness-slider">
          Brightness
        </label>
        <input
          id="brightness-slider"
          type="range"
          min={-50}
          max={50}
          value={brightness}
          onChange={(e) => setBrightness(Number(e.target.value))}
          className="image-adjust-slider"
        />
      </div>
    </div>
  );
}
