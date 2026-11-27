import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { getPhotoUrl } from "../../utils/hubStorage.js";
import AnnotationLayer from "./AnnotationLayer.jsx";

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const SWIPE_THRESHOLD = 60; // px

// Full-screen viewer for one photo note's images — pinch-zoom (two-pointer
// distance, same approach as MyKitabViewer.jsx's PDF reader) and swipe
// left/right between images when not zoomed in. Annotations are composited
// read-only on top via the same AnnotationLayer used to draw them.
export default function PhotoImageViewer({ images, startIndex = 0, onClose }) {
  const [index, setIndex] = useState(startIndex);
  const [url, setUrl] = useState(null);
  const [zoom, setZoom] = useState(1);

  const pointers = useRef(new Map());
  const pinchStartDist = useRef(null);
  const pinchStartZoom = useRef(1);
  const swipeStartX = useRef(null);
  const swipeStartY = useRef(null);

  const image = images[index];

  useEffect(() => {
    setZoom(1);
    setUrl(null);
    if (!image) return;
    let cancelled = false;
    getPhotoUrl(image.displayPath || image.storagePath).then((u) => {
      if (!cancelled) setUrl(u);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, image?.displayPath, image?.storagePath]);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") goTo(index + 1);
      if (e.key === "ArrowLeft") goTo(index - 1);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  function goTo(next) {
    if (next < 0 || next >= images.length) return;
    setIndex(next);
  }

  function onPointerDown(e) {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [p1, p2] = Array.from(pointers.current.values());
      pinchStartDist.current = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      pinchStartZoom.current = zoom;
      swipeStartX.current = null;
    } else if (pointers.current.size === 1 && zoom === 1) {
      swipeStartX.current = e.clientX;
      swipeStartY.current = e.clientY;
    }
  }

  function onPointerMove(e) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinchStartDist.current) {
      const [p1, p2] = Array.from(pointers.current.values());
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, pinchStartZoom.current * (dist / pinchStartDist.current))));
    }
  }

  function onPointerUp(e) {
    if (pointers.current.size === 1 && swipeStartX.current !== null && zoom === 1) {
      const dx = e.clientX - swipeStartX.current;
      const dy = e.clientY - (swipeStartY.current ?? e.clientY);
      if (Math.abs(dx) > SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy)) {
        goTo(dx < 0 ? index + 1 : index - 1);
      }
    }
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinchStartDist.current = null;
    swipeStartX.current = null;
    swipeStartY.current = null;
  }

  if (!image) return null;

  return (
    <div className="hub-fullscreen-editor photo-viewer">
      <div className="hub-fullscreen-header">
        <button type="button" className="photo-viewer-close" onClick={onClose} aria-label="Close">
          <X size={20} strokeWidth={2} />
        </button>
        <span className="hub-fullscreen-title">
          {index + 1} / {images.length}
        </span>
        <span style={{ width: 36 }} aria-hidden="true" />
      </div>

      <div
        className="photo-viewer-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {images.length > 1 && (
          <>
            <button
              type="button"
              className="photo-viewer-nav photo-viewer-nav-prev"
              onClick={() => goTo(index - 1)}
              disabled={index === 0}
              aria-label="Previous photo"
            >
              <ChevronLeft size={22} strokeWidth={2} />
            </button>
            <button
              type="button"
              className="photo-viewer-nav photo-viewer-nav-next"
              onClick={() => goTo(index + 1)}
              disabled={index === images.length - 1}
              aria-label="Next photo"
            >
              <ChevronRight size={22} strokeWidth={2} />
            </button>
          </>
        )}

        <div className="photo-viewer-zoom" style={{ transform: `scale(${zoom})` }}>
          <div className="photo-viewer-frame" style={{ aspectRatio: `${image.width} / ${image.height}` }}>
            {url && <img src={url} alt="" className="photo-viewer-img" />}
            <AnnotationLayer annotations={image.annotations || []} readOnly onChange={() => {}} />
          </div>
        </div>
      </div>
    </div>
  );
}
