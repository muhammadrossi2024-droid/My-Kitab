import { useRef, useState } from "react";
import { Camera, ImagePlus } from "lucide-react";

// Camera capture, gallery picker, or drag-drop — one component handing the
// chosen File[] back to the caller, which owns compression/upload/progress
// (PhotoNoteEditor.jsx), same division of responsibility as the file
// <input> in MyKitab.jsx's own PDF upload.
export default function MultiImageUpload({ onFilesSelected, disabled }) {
  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);

  function handlePicked(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length > 0) onFilesSelected(files);
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragOver(false);
    if (disabled) return;
    const files = Array.from(e.dataTransfer.files || []).filter((f) => f.type.startsWith("image/"));
    if (files.length > 0) onFilesSelected(files);
  }

  return (
    <div
      className={"photo-upload-zone" + (dragOver ? " drag-over" : "")}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: "none" }}
        onChange={handlePicked}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: "none" }}
        onChange={handlePicked}
      />
      <div className="photo-upload-buttons">
        <button
          type="button"
          className="btn btn-primary"
          disabled={disabled}
          onClick={() => cameraInputRef.current?.click()}
        >
          <Camera size={15} strokeWidth={2} /> Take photo
        </button>
        <button type="button" className="btn" disabled={disabled} onClick={() => galleryInputRef.current?.click()}>
          <ImagePlus size={15} strokeWidth={2} /> Choose photos
        </button>
      </div>
      <p className="photo-upload-hint">or drag and drop images here</p>
    </div>
  );
}
