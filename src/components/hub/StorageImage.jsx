import { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { getPhotoUrl } from "../../utils/hubStorage.js";

// Resolves a Firebase Storage path to a real <img src>, shared by every
// place a photo note's image shows up (library card thumbnail, the note
// editor's image grid, the full-screen viewer) instead of each one
// re-implementing the same getDownloadURL + loading/error states.
export default function StorageImage({ path, alt = "", className, style }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setUrl(null);
    setFailed(false);
    if (!path) return;
    let cancelled = false;
    getPhotoUrl(path)
      .then((u) => {
        if (!cancelled) setUrl(u);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  if (!path || failed) {
    return (
      <div className={(className ? className + " " : "") + "storage-image-placeholder"} style={style} aria-hidden="true">
        <ImageOff size={18} strokeWidth={2} />
      </div>
    );
  }
  if (!url) {
    return <div className={(className ? className + " " : "") + "storage-image-placeholder storage-image-loading"} style={style} aria-hidden="true" />;
  }
  return <img src={url} alt={alt} className={className} style={style} />;
}
