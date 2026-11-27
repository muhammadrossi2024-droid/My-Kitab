import { useRef } from "react";

// Long-press-to-move on touch, native drag-and-drop on desktop (see
// draggable=true usage in MyKitab.jsx) — this only arms for pointerType
// "touch"/"pen" so an ordinary mouse click on a PDF/note card still just
// navigates/opens it, same as before.
export function useLongPress(onLongPress, { threshold = 500, moveTolerance = 10 } = {}) {
  const timerRef = useRef(null);
  const startRef = useRef(null);
  const firedRef = useRef(false);

  function clear() {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    startRef.current = null;
  }

  function onPointerDown(e) {
    if (e.pointerType === "mouse") return;
    startRef.current = { x: e.clientX, y: e.clientY };
    timerRef.current = setTimeout(() => {
      firedRef.current = true;
      onLongPress();
    }, threshold);
  }

  function onPointerMove(e) {
    if (!startRef.current) return;
    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;
    if (Math.hypot(dx, dy) > moveTolerance) clear();
  }

  function onPointerUp() {
    clear();
  }

  function onPointerCancel() {
    clear();
  }

  // A long-press firing on an element wrapped in a <Link>/<button> would
  // otherwise still be followed by the browser's own click/navigation the
  // instant the finger lifts — callers call this from their onClick to
  // swallow exactly that one follow-up click, then it resets itself.
  function consumeIfLongPress(e) {
    if (firedRef.current) {
      e.preventDefault();
      e.stopPropagation();
      firedRef.current = false;
      return true;
    }
    return false;
  }

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, consumeIfLongPress };
}
