import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Grid2x2, Highlighter, Layers, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { listFolders } from "../utils/hubDb.js";
import {
  createItem,
  getItem,
  updateItem,
  deleteItemPermanently,
  addImageToItem,
  updateImageInItem,
  removeImageFromItem,
} from "../utils/hubItemsDb.js";
import { uploadPhotoBlob, fetchPhotoBlob } from "../utils/hubStorage.js";
import { compressImageFile, generateThumb, renderAdjustedImage } from "../utils/imageTools.js";
import { runOcr } from "../utils/ocr.js";
import { surahMeta } from "../data/surahMeta.js";
import { recordView } from "../utils/recentlyViewed.js";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import FolderSelect from "../components/hub/FolderSelect.jsx";
import TagEditor from "../components/hub/TagEditor.jsx";
import MultiImageUpload from "../components/hub/MultiImageUpload.jsx";
import StorageImage from "../components/hub/StorageImage.jsx";
import ImageAdjustEditor from "../components/hub/ImageAdjustEditor.jsx";
import AnnotationLayer from "../components/hub/AnnotationLayer.jsx";
import PhotoImageViewer from "../components/hub/PhotoImageViewer.jsx";
import AyahRefPicker from "../components/hub/AyahRefPicker.jsx";
import OcclusionEditor from "../components/hub/OcclusionEditor.jsx";
import MakeFlashcardModal from "../components/hub/MakeFlashcardModal.jsx";
import { createCard } from "../utils/cardsDb.js";

function makeImageId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `img-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function surahName(number) {
  return surahMeta.find((s) => s.number === number)?.transliteration || `Surah ${number}`;
}

export default function PhotoNoteEditor() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const isNew = id === "new";
  const navigate = useNavigate();
  const { user } = useAuth();

  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(!isNew);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState(null);

  const [title, setTitle] = useState("");
  const [tags, setTags] = useState([]);
  const [text, setText] = useState("");
  // A brand-new note started from inside a folder (MyKitab.jsx's "+ Add
  // photo note" passes ?folder=<id>) lands in that same folder, same as
  // uploading a PDF while viewing one.
  const [folderId, setFolderId] = useState(() => searchParams.get("folder") || null);
  const [ayahRef, setAyahRef] = useState(null);
  const [folders, setFolders] = useState([]);
  const [saving, setSaving] = useState(false);

  const [uploadProgress, setUploadProgress] = useState(null);
  const [showAyahPicker, setShowAyahPicker] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(null);
  const [adjustImage, setAdjustImage] = useState(null);
  const [annotateImage, setAnnotateImage] = useState(null);
  const [occlusionImage, setOcclusionImage] = useState(null);
  const [occlusionMessage, setOcclusionMessage] = useState(null);
  const [showMakeCardModal, setShowMakeCardModal] = useState(false);
  const [deleteImageTarget, setDeleteImageTarget] = useState(null);
  const [deleteNoteConfirm, setDeleteNoteConfirm] = useState(false);

  useEffect(() => {
    listFolders(user.uid).then(setFolders).catch(() => {});
  }, [user.uid]);

  // Set right before ensureItem() below navigates from "new" to the real
  // id it just created — without this, the load effect's `id` dependency
  // would see that navigation as "a different note to load", re-fetch it
  // from Firestore, and stomp whatever the user had already typed into
  // the title/tags/text/ayah fields with the still-blank freshly-created
  // doc.
  const justCreatedRef = useRef(false);

  useEffect(() => {
    if (isNew) {
      setItem(null);
      setLoading(false);
      return;
    }
    if (justCreatedRef.current) {
      justCreatedRef.current = false;
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getItem(user.uid, id)
      .then((loaded) => {
        if (cancelled) return;
        if (!loaded) {
          setNotFound(true);
          setLoading(false);
          return;
        }
        setItem(loaded);
        setTitle(loaded.title || "");
        setTags(loaded.tags || []);
        setText(loaded.text || "");
        setFolderId(loaded.folderId ?? null);
        setAyahRef(loaded.ayahRef || null);
        setLoading(false);
        recordView({
          type: "photo",
          id: loaded.id,
          title: loaded.title || "Untitled photo note",
          href: `/my-kitab/photo/${loaded.id}`,
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id, isNew, user.uid]);

  // Creates the Firestore doc the first time it's actually needed — either
  // the first photo being added, or the Save button — rather than the
  // instant this page opens, so just browsing to "new photo note" and
  // backing out never leaves an empty draft behind.
  async function ensureItem() {
    if (item) return item;
    const created = await createItem(user.uid, { type: "photo", folderId });
    justCreatedRef.current = true;
    setItem(created);
    navigate(`/my-kitab/photo/${created.id}`, { replace: true });
    return created;
  }

  async function addOneImage(file) {
    const { blob, width, height } = await compressImageFile(file);
    const thumbBlob = await generateThumb(blob);
    const target = await ensureItem();
    const imageId = makeImageId();
    const storagePath = await uploadPhotoBlob(user.uid, target.id, `${imageId}.jpg`, blob);
    const thumbPath = await uploadPhotoBlob(user.uid, target.id, `${imageId}-thumb.jpg`, thumbBlob);
    const image = {
      id: imageId,
      storagePath,
      displayPath: null,
      thumbPath,
      width,
      height,
      rotation: 0,
      crop: null,
      brightness: 0,
      annotations: [],
      ocrText: null,
      ocrStatus: "pending",
    };
    const images = await addImageToItem(user.uid, target.id, image);
    setItem((prev) => ({ ...(prev || target), images }));

    // Fire-and-forget: OCR never blocks the note from being saved, and a
    // failure here just leaves this one image's text unsearchable.
    runOcr(blob).then(async (ocrText) => {
      try {
        const nextImages = await updateImageInItem(user.uid, target.id, imageId, {
          ocrText,
          ocrStatus: ocrText ? "done" : "failed",
        });
        setItem((prev) => (prev ? { ...prev, images: nextImages } : prev));
      } catch {
        // Best-effort — the image itself is already saved either way.
      }
    });
  }

  async function handleAddImages(files) {
    setError(null);
    setUploadProgress({ current: 0, total: files.length });
    for (let i = 0; i < files.length; i++) {
      setUploadProgress({ current: i + 1, total: files.length });
      try {
        await addOneImage(files[i]);
      } catch (err) {
        setError(err.message || "One of these photos couldn't be added.");
      }
    }
    setUploadProgress(null);
  }

  async function handleSaveFields() {
    setSaving(true);
    setError(null);
    try {
      const target = await ensureItem();
      await updateItem(user.uid, target.id, { title: title.trim(), tags, text, folderId, ayahRef });
      navigate("/my-kitab");
    } catch (err) {
      setError(err.message || "Couldn't save this note.");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDeleteNote() {
    setDeleteNoteConfirm(false);
    if (!item) {
      navigate("/my-kitab");
      return;
    }
    await deleteItemPermanently(user.uid, item.id);
    navigate("/my-kitab");
  }

  async function confirmDeleteImage() {
    if (!deleteImageTarget || !item) return;
    await removeImageFromItem(user.uid, item.id, deleteImageTarget.id);
    setItem((prev) => ({ ...prev, images: prev.images.filter((img) => img.id !== deleteImageTarget.id) }));
    setDeleteImageTarget(null);
  }

  async function handleAdjustSave(patch) {
    const sourceBlob = await fetchPhotoBlob(adjustImage.storagePath);
    const { displayBlob, thumbBlob, width, height } = await renderAdjustedImage(sourceBlob, patch);
    const displayPath = await uploadPhotoBlob(user.uid, item.id, `${adjustImage.id}-display.jpg`, displayBlob);
    const thumbPath = await uploadPhotoBlob(user.uid, item.id, `${adjustImage.id}-thumb.jpg`, thumbBlob);
    const images = await updateImageInItem(user.uid, item.id, adjustImage.id, { ...patch, displayPath, thumbPath, width, height });
    setItem((prev) => ({ ...prev, images }));
    setAdjustImage(null);
  }

  async function handleAnnotationChange(nextAnnotations) {
    const imgId = annotateImage?.id;
    if (!imgId || !item) return;
    setAnnotateImage((prev) => (prev ? { ...prev, annotations: nextAnnotations } : prev));
    try {
      const images = await updateImageInItem(user.uid, item.id, imgId, { annotations: nextAnnotations });
      setItem((prev) => (prev ? { ...prev, images } : prev));
    } catch {
      // The editor's own local state above already reflects the change.
    }
  }

  // One occlusion flashcard per box drawn, all pointing at the same
  // image/box list but each hiding just its own `hiddenIndex` — see
  // Flashcard.jsx's OcclusionFace for how that's rendered during review.
  async function handleCreateOcclusionCards(boxes) {
    const image = occlusionImage;
    for (let i = 0; i < boxes.length; i++) {
      await createCard(user.uid, {
        itemId: item.id,
        folderId,
        kind: "occlusion",
        front: title || "Image occlusion",
        occlusion: {
          imageId: image.id,
          storagePath: image.displayPath || image.storagePath,
          boxes,
          hiddenIndex: i,
          width: image.width,
          height: image.height,
        },
      });
    }
    setOcclusionImage(null);
    setOcclusionMessage(`${boxes.length} flashcard${boxes.length === 1 ? "" : "s"} created.`);
    setTimeout(() => setOcclusionMessage(null), 4000);
  }

  if (loading) {
    return (
      <div className="page-library">
        <div className="loading-state">Loading…</div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="page-library">
        <div className="empty-state">This note isn't in your library anymore.</div>
      </div>
    );
  }

  const images = item?.images || [];

  return (
    <div className="page-library">
      <div className="mykitab-viewer-header">
        <Link to="/my-kitab" className="mykitab-viewer-back">
          ‹ My Library
        </Link>
        <div className="mykitab-viewer-title">{isNew && !item ? "New photo note" : title || "Photo note"}</div>
      </div>

      {error && <p className="folder-form-error">{error}</p>}

      <div className="card">
        <label className="folder-form-label" htmlFor="photo-note-title" style={{ marginTop: 0 }}>
          Title
        </label>
        <input
          id="photo-note-title"
          className="mykitab-new-album-input"
          placeholder="Give this note a title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        <div className="folder-form-label">Folder</div>
        <FolderSelect
          folders={folders}
          folderId={folderId}
          onChange={setFolderId}
          onFolderCreated={(folder) => setFolders((prev) => [...prev, folder])}
        />

        <div className="folder-form-label">Tags</div>
        <TagEditor tags={tags} onChange={setTags} />

        <div className="folder-form-label">Linked ayah</div>
        {ayahRef ? (
          <div className="photo-note-ayah-chip">
            <span>
              {surahName(ayahRef.surah)} {ayahRef.surah}:{ayahRef.ayah}
            </span>
            <button type="button" onClick={() => setAyahRef(null)} aria-label="Remove linked ayah">
              <X size={12} strokeWidth={2.5} />
            </button>
          </div>
        ) : (
          <button type="button" className="mykitab-album-chip-new" onClick={() => setShowAyahPicker(true)}>
            + Link an ayah
          </button>
        )}

        <div className="folder-form-label">Notes</div>
        <textarea
          className="note-editor-textarea"
          rows={5}
          placeholder="Write anything about these photos…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>

      <div className="card">
        <div className="form-row-label">Photos</div>

        {images.length === 0 && <p style={{ color: "var(--text-muted)", marginBottom: 14 }}>No photos yet.</p>}

        {images.length > 0 && (
          <div className="photo-note-image-grid">
            {images.map((img, i) => (
              <div className="photo-note-image-card" key={img.id}>
                <button type="button" className="photo-note-image-thumb-btn" onClick={() => setViewerIndex(i)}>
                  <StorageImage
                    path={img.thumbPath || img.displayPath || img.storagePath}
                    className="photo-note-image-thumb"
                    alt=""
                  />
                </button>
                <div className="photo-note-image-actions">
                  <button type="button" onClick={() => setAdjustImage(img)} title="Adjust" aria-label="Adjust photo">
                    <SlidersHorizontal size={14} strokeWidth={2} />
                  </button>
                  <button type="button" onClick={() => setAnnotateImage(img)} title="Annotate" aria-label="Annotate photo">
                    <Highlighter size={14} strokeWidth={2} />
                  </button>
                  <button type="button" onClick={() => setOcclusionImage(img)} title="Image occlusion" aria-label="Create occlusion flashcards">
                    <Grid2x2 size={14} strokeWidth={2} />
                  </button>
                  <button type="button" onClick={() => setDeleteImageTarget(img)} title="Delete" aria-label="Delete photo">
                    <Trash2 size={14} strokeWidth={2} />
                  </button>
                </div>
                <div className={"photo-note-ocr-badge ocr-" + (img.ocrStatus || "pending")}>
                  {img.ocrStatus === "done" ? "Text found" : img.ocrStatus === "failed" ? "No text found" : "Scanning…"}
                </div>
              </div>
            ))}
          </div>
        )}

        <MultiImageUpload onFilesSelected={handleAddImages} disabled={!!uploadProgress} />
        {uploadProgress && (
          <div className="loading-state">
            Adding photo {uploadProgress.current}/{uploadProgress.total}…
          </div>
        )}
        {occlusionMessage && <p className="folder-form-error" style={{ color: "var(--accent)" }}>{occlusionMessage}</p>}
      </div>

      {item && (
        <div className="card">
          <div className="form-row-label">Flashcards</div>
          <p style={{ color: "var(--text-muted)", marginBottom: 14 }}>
            Make a plain front/back flashcard from this note's title and text, or tap the grid icon on a photo above for
            image occlusion.
          </p>
          <button type="button" className="btn" onClick={() => setShowMakeCardModal(true)}>
            <Layers size={14} strokeWidth={2} /> Make flashcard from this note
          </button>
        </div>
      )}

      <div className="note-editor-actions">
        {item ? (
          <button type="button" className="btn btn-danger" onClick={() => setDeleteNoteConfirm(true)}>
            Delete note
          </button>
        ) : (
          <span />
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn" onClick={() => navigate("/my-kitab")}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={handleSaveFields} disabled={saving || !title.trim()}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      {showAyahPicker && (
        <AyahRefPicker
          onPick={(ref) => {
            setAyahRef(ref);
            setShowAyahPicker(false);
          }}
          onClose={() => setShowAyahPicker(false)}
        />
      )}

      {viewerIndex !== null && images.length > 0 && (
        <PhotoImageViewer images={images} startIndex={viewerIndex} onClose={() => setViewerIndex(null)} />
      )}

      {adjustImage && (
        <ImageAdjustEditor image={adjustImage} onSave={handleAdjustSave} onCancel={() => setAdjustImage(null)} />
      )}

      {annotateImage && (
        <div className="hub-fullscreen-editor">
          <div className="hub-fullscreen-header">
            <span style={{ width: 36 }} aria-hidden="true" />
            <span className="hub-fullscreen-title">Annotate photo</span>
            <button type="button" className="btn btn-primary" onClick={() => setAnnotateImage(null)}>
              Done
            </button>
          </div>
          <div className="image-adjust-stage">
            <div className="image-adjust-wrapper" style={{ aspectRatio: `${annotateImage.width} / ${annotateImage.height}` }}>
              <StorageImage
                path={annotateImage.displayPath || annotateImage.storagePath}
                className="image-adjust-img-static"
                alt=""
              />
              <AnnotationLayer annotations={annotateImage.annotations || []} onChange={handleAnnotationChange} />
            </div>
          </div>
        </div>
      )}

      {occlusionImage && (
        <OcclusionEditor image={occlusionImage} onCreateCards={handleCreateOcclusionCards} onCancel={() => setOcclusionImage(null)} />
      )}

      {showMakeCardModal && (
        <MakeFlashcardModal
          itemId={item?.id}
          folderId={folderId}
          defaultFront={title}
          defaultBack={text}
          onCreated={() => setShowMakeCardModal(false)}
          onClose={() => setShowMakeCardModal(false)}
        />
      )}

      {deleteImageTarget && (
        <ConfirmDialog
          title="Delete this photo?"
          message="This photo and any annotations on it will be permanently removed."
          confirmLabel="Delete"
          onCancel={() => setDeleteImageTarget(null)}
          onConfirm={confirmDeleteImage}
        />
      )}

      {deleteNoteConfirm && (
        <ConfirmDialog
          title="Delete this note?"
          message="This photo note and all its photos will be permanently deleted. This can't be undone."
          confirmLabel="Delete"
          onCancel={() => setDeleteNoteConfirm(false)}
          onConfirm={confirmDeleteNote}
        />
      )}
    </div>
  );
}
