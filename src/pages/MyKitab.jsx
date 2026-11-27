import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Camera,
  CalendarCheck,
  ChevronRight,
  FileText,
  Folder,
  HelpCircle,
  LayoutGrid,
  Layers,
  List,
  Move,
  RotateCcw,
  TrendingUp,
} from "lucide-react";
import {
  addPdf,
  deletePdf,
  listPdfs,
  makePdfId,
  setPdfFolder,
} from "../utils/myKitabDb.js";
import { listNotes, saveNote } from "../utils/notesDb.js";
import { listItems, updateItem, deleteItemPermanently } from "../utils/hubItemsDb.js";
import {
  MAX_FOLDER_DEPTH,
  deleteFolderCascade,
  folderPath,
  listFolders,
  listRecentlyDeletedFolders,
  purgeExpiredDeletions,
  restoreFolderBatch,
  setFolderPinned,
} from "../utils/hubDb.js";
import { migrateLegacyAlbumsToFolders } from "../utils/hubMigrate.js";
import { extractPdfPages } from "../utils/pdfExtract.js";
import { searchMyKitab } from "../utils/myKitabSearch.js";
import { fetchSurahJson } from "../utils/offline.js";
import { listCards } from "../utils/cardsDb.js";
import { isDue } from "../utils/sm2.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useAudioPlayer } from "../context/AudioPlayerContext.jsx";
import SectionHero from "../components/SectionHero.jsx";
import ConfirmDialog from "../components/ConfirmDialog.jsx";
import HubModal from "../components/hub/HubModal.jsx";
import FolderForm from "../components/hub/FolderForm.jsx";
import FolderCard from "../components/hub/FolderCard.jsx";
import MoveToFolderSheet from "../components/hub/MoveToFolderSheet.jsx";
import StorageImage from "../components/hub/StorageImage.jsx";
import SavedAyahCard from "../components/hub/SavedAyahCard.jsx";
import DailyAyahCard from "../components/hub/DailyAyahCard.jsx";
import MakeFlashcardModal from "../components/hub/MakeFlashcardModal.jsx";
import NoteEditor from "../components/NoteEditor.jsx";
import { useLongPress } from "../components/hub/useLongPress.js";

const VIEW_STORAGE_KEY = "mykitab-hub-view";
const DAILY_AYAH_HIDDEN_KEY = "mykitab-daily-ayah-hidden";

// Fallback for when the PDF has no usable /Title metadata — cleans up a raw
// filename into something readable instead of showing it as-is: exported
// filenames almost always use hyphens/underscores as word separators, not
// literal punctuation, and slug-style all-lowercase names read better
// title-cased. Filenames that already mix case (e.g.
// "A-General-Advice-to-All-Muslims-A5-Ibn-Baz") already encode their own
// real capitalization, so that case is left alone rather than reflowed.
function titleFromFilename(name) {
  let title = (name || "").replace(/\.pdf$/i, "").trim();
  title = title.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  if (title && title === title.toLowerCase()) {
    title = title.replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return title;
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(ts) {
  return new Date(ts).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

// Renders a PDF's stored cover Blob as an <img>, managing its object URL's
// lifetime (created on mount/blob-change, revoked on cleanup) so the list
// doesn't leak a URL per PDF. Falls back to a generic document icon for
// PDFs uploaded before this feature existed, or where the first page
// couldn't be rendered.
function PdfCoverThumb({ blob }) {
  const [url, setUrl] = useState(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);

  if (!url) {
    return (
      <div className="mykitab-pdf-thumb mykitab-pdf-thumb-placeholder" aria-hidden="true">
        <FileText className="mykitab-pdf-thumb-icon" />
      </div>
    );
  }
  return <img src={url} alt="" className="mykitab-pdf-thumb" />;
}

// A PDF row — its own component (not inlined in a .map) so useLongPress can
// be called once per item, same reasoning as NoteListItem below.
function PdfListItem({ pdf, onRequestDelete, onRequestMove }) {
  const longPress = useLongPress(() => onRequestMove(pdf.id, pdf.folderId));

  function handleDragStart(e) {
    e.dataTransfer.setData("application/json", JSON.stringify({ type: "pdf", id: pdf.id }));
  }

  return (
    <li
      className="mykitab-pdf-item"
      draggable
      onDragStart={handleDragStart}
      onPointerDown={longPress.onPointerDown}
      onPointerMove={longPress.onPointerMove}
      onPointerUp={longPress.onPointerUp}
      onPointerCancel={longPress.onPointerCancel}
    >
      <Link
        to={`/my-kitab/${pdf.id}`}
        className="mykitab-pdf-info"
        onClick={(e) => longPress.consumeIfLongPress(e)}
      >
        <PdfCoverThumb blob={pdf.coverThumb} />
        <div className="mykitab-pdf-text">
          <div className="mykitab-pdf-title">{pdf.title}</div>
          <div className="mykitab-pdf-meta">
            {pdf.pageCount} page{pdf.pageCount === 1 ? "" : "s"} · {formatSize(pdf.size)} · added{" "}
            {formatDate(pdf.addedAt)}
          </div>
        </div>
      </Link>
      <div className="mykitab-pdf-actions">
        <button
          type="button"
          className="mykitab-move-btn"
          onClick={() => onRequestMove(pdf.id, pdf.folderId)}
          aria-label={`Move ${pdf.title}`}
          title="Move to folder"
        >
          <Move size={14} strokeWidth={2} />
        </button>
        <button
          className="mykitab-delete-btn"
          onClick={() => onRequestDelete(pdf)}
          aria-label={`Delete ${pdf.title}`}
          title="Delete"
        >
          ×
        </button>
      </div>
    </li>
  );
}

function NoteListItem({ note, onRequestMove, onRequestMakeCard }) {
  const longPress = useLongPress(() => onRequestMove(note.id, note.folderId));

  function handleDragStart(e) {
    e.dataTransfer.setData("application/json", JSON.stringify({ type: "note", id: note.id }));
  }

  return (
    <div
      className="mykitab-note-card"
      draggable
      onDragStart={handleDragStart}
      onPointerDown={longPress.onPointerDown}
      onPointerMove={longPress.onPointerMove}
      onPointerUp={longPress.onPointerUp}
      onPointerCancel={longPress.onPointerCancel}
    >
      <div className="mykitab-note-card-top">
        <div className="mykitab-note-card-source">{note.sourceLabel}</div>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            type="button"
            className="mykitab-move-btn"
            onClick={() => onRequestMakeCard(note)}
            aria-label="Make flashcard from this note"
            title="Make flashcard"
          >
            <Layers size={14} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="mykitab-move-btn"
            onClick={() => onRequestMove(note.id, note.folderId)}
            aria-label="Move note"
            title="Move to folder"
          >
            <Move size={14} strokeWidth={2} />
          </button>
        </div>
      </div>
      {note.excerpt && <p className="mykitab-note-card-excerpt">"{note.excerpt}"</p>}
      <p className="mykitab-note-card-text">{note.text}</p>
      {note.tags.length > 0 && (
        <div className="mykitab-note-card-tags">
          {note.tags.map((tag) => (
            <span className="note-tag-chip" key={tag}>
              {tag}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// A photo note's card in the library list — first photo's thumb, title,
// tags. The actual multi-image editing/viewing lives on its own page
// (PhotoNoteEditor.jsx); this is just the entry point into it.
function PhotoItemCard({ item, onRequestMove }) {
  const longPress = useLongPress(() => onRequestMove(item.id, item.folderId));
  const firstImage = item.images?.[0];

  function handleDragStart(e) {
    e.dataTransfer.setData("application/json", JSON.stringify({ type: "photo", id: item.id }));
  }

  return (
    <div
      className="mykitab-pdf-item"
      draggable
      onDragStart={handleDragStart}
      onPointerDown={longPress.onPointerDown}
      onPointerMove={longPress.onPointerMove}
      onPointerUp={longPress.onPointerUp}
      onPointerCancel={longPress.onPointerCancel}
    >
      <Link
        to={`/my-kitab/photo/${item.id}`}
        className="mykitab-pdf-info"
        onClick={(e) => longPress.consumeIfLongPress(e)}
      >
        {firstImage ? (
          <StorageImage path={firstImage.thumbPath || firstImage.storagePath} className="mykitab-pdf-thumb" alt="" />
        ) : (
          <div className="mykitab-pdf-thumb mykitab-pdf-thumb-placeholder" aria-hidden="true">
            <Camera className="mykitab-pdf-thumb-icon" />
          </div>
        )}
        <div className="mykitab-pdf-text">
          <div className="mykitab-pdf-title">{item.title || "Untitled photo note"}</div>
          <div className="mykitab-pdf-meta">
            {item.images?.length || 0} photo{item.images?.length === 1 ? "" : "s"}
            {item.tags?.length > 0 && <> · {item.tags.join(", ")}</>}
          </div>
        </div>
      </Link>
      <div className="mykitab-pdf-actions">
        <button
          type="button"
          className="mykitab-move-btn"
          onClick={() => onRequestMove(item.id, item.folderId)}
          aria-label={`Move ${item.title || "photo note"}`}
          title="Move to folder"
        >
          <Move size={14} strokeWidth={2} />
        </button>
      </div>
    </div>
  );
}

export default function MyKitab() {
  const { user } = useAuth();
  const audioPlayer = useAudioPlayer();

  const [pdfs, setPdfs] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [uploadStatus, setUploadStatus] = useState(null); // { current, total } while uploading
  const [uploadErrors, setUploadErrors] = useState([]);
  const fileInputRef = useRef(null);

  const [folders, setFolders] = useState([]);
  const [foldersLoading, setFoldersLoading] = useState(true);
  const [folderError, setFolderError] = useState(null);
  const [activeFolderId, setActiveFolderId] = useState(null); // null = "My Library" root
  const [view, setView] = useState(() => {
    try {
      return localStorage.getItem(VIEW_STORAGE_KEY) === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  });
  const [folderFormTarget, setFolderFormTarget] = useState(null); // { existing? , parentId } | null
  const [deleteFolderTarget, setDeleteFolderTarget] = useState(null);
  const [dragOverFolderId, setDragOverFolderId] = useState(null);
  const [recentlyDeleted, setRecentlyDeleted] = useState([]);
  const [showRecentlyDeleted, setShowRecentlyDeleted] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState(null); // the pdf record pending confirmation
  const [moveTarget, setMoveTarget] = useState(null); // { type: "pdf"|"note"|"photo", id, currentFolderId } | null

  const [items, setItems] = useState([]); // Revision Hub items — "photo" and "ayah" so far
  const [noteModalTarget, setNoteModalTarget] = useState(null); // a saved-ayah item, while its note editor is open
  const [makeCardTarget, setMakeCardTarget] = useState(null); // a note, while MakeFlashcardModal is open for it
  const [dueCount, setDueCount] = useState(0);
  const [showDailyAyah, setShowDailyAyah] = useState(() => {
    try {
      return localStorage.getItem(DAILY_AYAH_HIDDEN_KEY) !== "true";
    } catch {
      return true;
    }
  });
  const [deleteAyahTarget, setDeleteAyahTarget] = useState(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const debounceRef = useRef(null);
  const requestIdRef = useRef(0);

  const [notes, setNotes] = useState([]);
  const [noteTagFilter, setNoteTagFilter] = useState("");

  async function refreshList() {
    setPdfs(await listPdfs());
    setLoadingList(false);
  }

  async function refreshFolders() {
    const fresh = await listFolders(user.uid);
    setFolders(fresh);
    setFoldersLoading(false);
    return fresh;
  }

  async function refreshRecentlyDeleted() {
    setRecentlyDeleted(await listRecentlyDeletedFolders(user.uid));
  }

  async function refreshNotes() {
    setNotes(await listNotes());
  }

  async function refreshItems() {
    setItems(await listItems(user.uid));
  }

  async function refreshDueCount() {
    const cards = await listCards(user.uid);
    setDueCount(cards.filter((c) => isDue(c)).length);
  }

  useEffect(() => {
    migrateLegacyAlbumsToFolders(user.uid)
      .catch(() => {})
      .then(() => {
        refreshFolders().catch((err) => setFolderError(err.message));
        refreshRecentlyDeleted().catch(() => {});
        purgeExpiredDeletions(user.uid)
          .then(() => refreshRecentlyDeleted().catch(() => {}))
          .catch(() => {});
      });
    refreshList();
    refreshNotes();
    refreshItems().catch(() => {});
    refreshDueCount().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!query.trim()) {
      setResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const requestId = ++requestIdRef.current;
    debounceRef.current = setTimeout(async () => {
      const res = await searchMyKitab(query);
      if (requestIdRef.current === requestId) {
        setResults(res);
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(debounceRef.current);
  }, [query]);

  function changeView(next) {
    setView(next);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // Non-fatal — the toggle still works for this session.
    }
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const errors = [];
    setUploadErrors([]);
    setUploadStatus({ current: 0, total: files.length });

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setUploadStatus({ current: i + 1, total: files.length });
      const label = file.name && file.name.trim() ? file.name : "This file";
      try {
        const buffer = await file.arrayBuffer();
        const { pages, metadataTitle, coverThumb } = await extractPdfPages(buffer);
        // The PDF's own /Title metadata is the real, author-set title when
        // present — prefer it over a filename guess, which was previously
        // (and wrongly) checked first, so metadata never actually won.
        const title = metadataTitle || titleFromFilename(file.name) || "Untitled PDF";
        await addPdf({
          id: makePdfId(),
          title,
          name: file.name && file.name.trim() ? file.name : `${title}.pdf`,
          size: file.size,
          addedAt: Date.now(),
          pageCount: pages.length,
          // Uploading while viewing a specific folder files the new PDF
          // straight into it, rather than always landing at the root.
          folderId: activeFolderId,
          blob: file, // the original File, stored as-is — no re-encoding/compression
          coverThumb,
          pages,
        });
      } catch (err) {
        errors.push(`${label}: ${err?.message || "couldn't be read as a PDF"}`);
      }
    }

    setUploadStatus(null);
    setUploadErrors(errors);
    await refreshList();
  }

  function requestDelete(pdf) {
    setDeleteTarget(pdf);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    await deletePdf(deleteTarget.id);
    setDeleteTarget(null);
    await refreshList();
  }

  function requestMove(type, id, currentFolderId) {
    setMoveTarget({ type, id, currentFolderId });
  }

  async function handleMoveItem(type, id, folderId) {
    if (type === "pdf") {
      await setPdfFolder(id, folderId);
      await refreshList();
    } else if (type === "note") {
      const note = notes.find((n) => n.id === id);
      if (note) {
        await saveNote({ ...note, folderId, updatedAt: Date.now() });
        await refreshNotes();
      }
    } else {
      // Every other Hub item type ("photo", "ayah", and whatever Stage 4
      // adds) just points at a folder by id — no type-specific move logic.
      await updateItem(user.uid, id, { folderId });
      await refreshItems();
    }
  }

  async function handlePickMoveTarget(folderId) {
    if (moveTarget) await handleMoveItem(moveTarget.type, moveTarget.id, folderId);
    setMoveTarget(null);
  }

  function handleDropOnFolder(e, folderId) {
    e.preventDefault();
    setDragOverFolderId(null);
    let data;
    try {
      data = JSON.parse(e.dataTransfer.getData("application/json"));
    } catch {
      return;
    }
    if (!data?.type || !data?.id) return;
    handleMoveItem(data.type, data.id, folderId);
  }

  async function handlePinToggle(folder) {
    await setFolderPinned(user.uid, folder.id, !folder.pinned);
    await refreshFolders();
  }

  // Reuses the app's one audio engine exactly as SurahReader does — a
  // saved ayah's card doesn't have its own playback path, it just hands
  // the full surah (fetched/cached the same way as everywhere else) to
  // the same context so the mini-player, offline cache, etc. all keep
  // working from here too.
  async function handleToggleAyahAudio(item) {
    if (audioPlayer.fullSurahMode) return;
    const isThisPlaying =
      audioPlayer.surahNumber === item.ayahRef.surah && audioPlayer.playingVerse === item.ayahRef.ayah;
    if (isThisPlaying) {
      audioPlayer.stopPlayback();
      return;
    }
    const surahJson = await fetchSurahJson(item.ayahRef.surah);
    audioPlayer.toggleVerse(surahJson, item.ayahRef.ayah);
  }

  async function confirmDeleteAyah() {
    if (!deleteAyahTarget) return;
    await deleteItemPermanently(user.uid, deleteAyahTarget.id);
    setDeleteAyahTarget(null);
    await refreshItems();
  }

  function hideDailyAyah() {
    setShowDailyAyah(false);
    try {
      localStorage.setItem(DAILY_AYAH_HIDDEN_KEY, "true");
    } catch {
      // Non-fatal — it just won't stay hidden across a reload.
    }
  }

  function showDailyAyahAgain() {
    setShowDailyAyah(true);
    try {
      localStorage.removeItem(DAILY_AYAH_HIDDEN_KEY);
    } catch {
      // Non-fatal.
    }
  }

  // The daily-ayah card's own SaveAyahButton needs to know (and update)
  // the same saved-ayah state the "Saved ayahs" section below reads —
  // refreshItems() would also work but means a round-trip just to reflect
  // what we already know happened.
  function handleDailyAyahSaved() {
    refreshItems();
  }

  function handleDailyAyahUnsaved() {
    refreshItems();
  }

  async function confirmDeleteFolder() {
    if (!deleteFolderTarget) return;
    const target = deleteFolderTarget;
    try {
      await deleteFolderCascade(user.uid, target.id);
    } catch (err) {
      setFolderError(err.message || "Couldn't delete this folder.");
    }
    setDeleteFolderTarget(null);
    const fresh = await refreshFolders();
    if (activeFolderId && !fresh.some((f) => f.id === activeFolderId)) {
      setActiveFolderId(target.parentId ?? null);
    }
    await refreshList();
    await refreshNotes();
    await refreshItems();
    await refreshRecentlyDeleted();
  }

  async function handleRestoreFolder(folder) {
    await restoreFolderBatch(user.uid, folder.id);
    await refreshFolders();
    await refreshList();
    await refreshNotes();
    await refreshItems();
    await refreshRecentlyDeleted();
  }

  const breadcrumbPath = folderPath(folders, activeFolderId);
  const activeFolder = breadcrumbPath[breadcrumbPath.length - 1] || null;
  const childFolders = folders.filter((f) => f.parentId === activeFolderId);
  const canCreateFolderHere = !activeFolder || activeFolder.depth < MAX_FOLDER_DEPTH;

  const visiblePdfs = pdfs.filter((p) => p.folderId === activeFolderId);
  const visibleNotesAll = notes.filter((n) => n.folderId === activeFolderId);
  const visibleNotes = visibleNotesAll.filter((n) => {
    const q = noteTagFilter.trim().toLowerCase();
    if (!q) return true;
    return n.tags.some((t) => t.toLowerCase().includes(q));
  });
  const visiblePhotoItems = items.filter((i) => i.type === "photo" && i.folderId === activeFolderId);
  const visibleSavedAyahs = items.filter((i) => i.type === "ayah" && i.folderId === activeFolderId);
  const savedAyahByRef = new Map(
    items.filter((i) => i.type === "ayah" && i.ayahRef).map((i) => [`${i.ayahRef.surah}:${i.ayahRef.ayah}`, i.id])
  );

  function folderItemCount(folder) {
    return (
      pdfs.filter((p) => p.folderId === folder.id).length +
      notes.filter((n) => n.folderId === folder.id).length +
      items.filter((i) => i.folderId === folder.id).length
    );
  }

  // "Last revised" is approximated for now from the most recent
  // addedAt/updatedAt of whatever's directly filed into the folder — the
  // real spaced-repetition review date replaces this once the Revision
  // Engine (Stage 4) exists.
  function folderLastRevisedLabel(folder) {
    const times = [
      ...pdfs.filter((p) => p.folderId === folder.id).map((p) => p.addedAt),
      ...notes.filter((n) => n.folderId === folder.id).map((n) => n.updatedAt),
      ...items.filter((i) => i.folderId === folder.id).map((i) => i.updatedAt),
    ];
    if (times.length === 0) return null;
    return formatDate(Math.max(...times));
  }

  const folderSectionEmpty =
    childFolders.length === 0 &&
    visiblePdfs.length === 0 &&
    visibleNotesAll.length === 0 &&
    visiblePhotoItems.length === 0 &&
    visibleSavedAyahs.length === 0;

  return (
    <div className="page-library">
      <SectionHero
        icon={Folder}
        title="My Library"
        description="Your personal collection of Islamic knowledge — upload PDFs and keep them organized and searchable."
      />

      {showDailyAyah ? (
        <DailyAyahCard
          onDismiss={hideDailyAyah}
          savedByRef={savedAyahByRef}
          onSaved={(refKey, itemId) => handleDailyAyahSaved(refKey, itemId)}
          onUnsaved={(refKey) => handleDailyAyahUnsaved(refKey)}
          locked={false}
        />
      ) : (
        <button type="button" className="daily-ayah-reshow" onClick={showDailyAyahAgain}>
          + Show ayah of the day
        </button>
      )}

      <div className="card revision-entry-card">
        <div className="revision-entry-row">
          <Link to="/my-kitab/revision" className="btn btn-primary revision-entry-btn">
            <CalendarCheck size={16} strokeWidth={2} />
            Today's Revision
            {dueCount > 0 && <span className="revision-due-badge">{dueCount}</span>}
          </Link>
          <Link to="/my-kitab/quiz" className="btn revision-entry-btn">
            <HelpCircle size={16} strokeWidth={2} />
            Quick Quiz
          </Link>
          <Link to="/my-kitab/progress" className="btn revision-entry-btn">
            <TrendingUp size={16} strokeWidth={2} />
            Progress
          </Link>
        </div>
      </div>

      <div className="card mykitab-folders-card">
        <div className="hub-folders-header">
          <div className="form-row-label" style={{ marginBottom: 0 }}>
            Folders
          </div>
          <div className="hub-view-toggle">
            <button
              type="button"
              className={"hub-view-btn" + (view === "grid" ? " active" : "")}
              onClick={() => changeView("grid")}
              aria-label="Grid view"
              aria-pressed={view === "grid"}
              title="Grid view"
            >
              <LayoutGrid size={15} strokeWidth={2} />
            </button>
            <button
              type="button"
              className={"hub-view-btn" + (view === "list" ? " active" : "")}
              onClick={() => changeView("list")}
              aria-label="List view"
              aria-pressed={view === "list"}
              title="List view"
            >
              <List size={15} strokeWidth={2} />
            </button>
          </div>
        </div>

        {folderError && <p className="folder-form-error">{folderError}</p>}

        <div className="hub-breadcrumbs">
          <button
            type="button"
            className={"hub-breadcrumb-link" + (activeFolderId === null ? " active" : "")}
            onClick={() => setActiveFolderId(null)}
          >
            My Library
          </button>
          {breadcrumbPath.map((f) => (
            <span key={f.id} className="hub-breadcrumb-crumb">
              <ChevronRight size={13} className="hub-breadcrumb-sep" aria-hidden="true" />
              <button
                type="button"
                className={"hub-breadcrumb-link" + (activeFolderId === f.id ? " active" : "")}
                onClick={() => setActiveFolderId(f.id)}
              >
                {f.emoji} {f.name}
              </button>
            </span>
          ))}
        </div>

        {recentlyDeleted.length > 0 && (
          <button
            type="button"
            className="hub-recently-deleted-toggle"
            onClick={() => setShowRecentlyDeleted((v) => !v)}
          >
            Recently deleted ({recentlyDeleted.length})
          </button>
        )}

        {showRecentlyDeleted && (
          <div className="hub-recently-deleted-list">
            {recentlyDeleted.map((f) => (
              <div className="hub-recently-deleted-row" key={f.id}>
                <span>
                  {f.emoji} {f.name}
                </span>
                <button type="button" className="btn" onClick={() => handleRestoreFolder(f)}>
                  <RotateCcw size={13} strokeWidth={2} /> Restore
                </button>
              </div>
            ))}
            <p className="hub-recently-deleted-note">
              Deleted folders (and what was filed in them) are kept here for 30 days before being removed for good.
            </p>
          </div>
        )}

        {foldersLoading ? (
          <div className="loading-state">Loading your folders…</div>
        ) : folderSectionEmpty ? (
          <div className="empty-state">
            {activeFolderId
              ? "This folder is empty."
              : 'No folders yet — tap "New folder" to start organizing your library.'}
          </div>
        ) : (
          <div className={"hub-folder-" + view}>
            {childFolders.map((folder) => (
              <FolderCard
                key={folder.id}
                folder={folder}
                view={view}
                itemCount={folderItemCount(folder)}
                lastRevisedLabel={folderLastRevisedLabel(folder)}
                dragOver={dragOverFolderId === folder.id}
                onOpen={() => setActiveFolderId(folder.id)}
                onPinToggle={() => handlePinToggle(folder)}
                onEdit={() => setFolderFormTarget({ existing: folder })}
                onDeleteRequest={() => setDeleteFolderTarget(folder)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverFolderId(folder.id);
                }}
                onDragLeave={() => setDragOverFolderId((id) => (id === folder.id ? null : id))}
                onDrop={(e) => handleDropOnFolder(e, folder.id)}
              />
            ))}
          </div>
        )}

        {canCreateFolderHere && (
          <button
            type="button"
            className="mykitab-album-chip-new"
            style={{ marginTop: 14 }}
            onClick={() => setFolderFormTarget({ parentId: activeFolderId })}
          >
            + New folder
          </button>
        )}
      </div>

      <div className="card mykitab-library-card">
        <div className="form-row-label">Your library{activeFolder ? ` — ${activeFolder.name}` : ""}</div>
        <p style={{ color: "var(--text-muted)", marginBottom: 16 }}>
          Upload your own PDFs to keep them here, on this device, at their original quality.
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          style={{ display: "none" }}
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <button
          className="btn btn-primary mykitab-add-pdf-btn"
          onClick={() => fileInputRef.current?.click()}
          disabled={!!uploadStatus}
        >
          {uploadStatus ? `Adding… (${uploadStatus.current}/${uploadStatus.total})` : "Add PDF"}
        </button>

        {uploadErrors.length > 0 && (
          <div className="mykitab-upload-errors">
            {uploadErrors.map((e) => (
              <div key={e}>{e}</div>
            ))}
          </div>
        )}

        {!loadingList && visiblePdfs.length === 0 && (
          <div className="empty-state">
            {pdfs.length === 0
              ? 'No PDFs added yet — tap "Add PDF" to upload one.'
              : "No PDFs in this folder yet."}
          </div>
        )}

        {visiblePdfs.length > 0 && (
          <ul className="mykitab-pdf-list">
            {visiblePdfs.map((pdf) => (
              <PdfListItem
                key={pdf.id}
                pdf={pdf}
                onRequestDelete={requestDelete}
                onRequestMove={(id, folderId) => requestMove("pdf", id, folderId)}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="card mykitab-photos-card">
        <div className="form-row-label">Photo notes{activeFolder ? ` — ${activeFolder.name}` : ""}</div>
        <p style={{ color: "var(--text-muted)", marginBottom: 16 }}>
          Snap a page, a whiteboard, or your own handwritten notes — add a title, annotate it, and its text
          becomes searchable automatically.
        </p>

        <Link to={`/my-kitab/photo/new${activeFolderId ? `?folder=${activeFolderId}` : ""}`} className="btn btn-primary">
          <Camera size={15} strokeWidth={2} /> Add photo note
        </Link>

        {visiblePhotoItems.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 16 }}>
            {items.length === 0 ? "No photo notes yet." : "No photo notes in this folder yet."}
          </div>
        ) : (
          <ul className="mykitab-pdf-list" style={{ marginTop: 16 }}>
            {visiblePhotoItems.map((photoItem) => (
              <PhotoItemCard
                key={photoItem.id}
                item={photoItem}
                onRequestMove={(id, folderId) => requestMove("photo", id, folderId)}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="card mykitab-ayahs-card">
        <div className="form-row-label">Saved ayahs{activeFolder ? ` — ${activeFolder.name}` : ""}</div>
        <p style={{ color: "var(--text-muted)", marginBottom: 16 }}>
          Tap the bookmark on any ayah in the Quran reader to save it here.
        </p>

        {visibleSavedAyahs.length === 0 ? (
          <div className="empty-state">
            {items.filter((i) => i.type === "ayah").length === 0 ? "No saved ayahs yet." : "No saved ayahs in this folder yet."}
          </div>
        ) : (
          <div className="mykitab-note-list">
            {visibleSavedAyahs.map((item) => (
              <SavedAyahCard
                key={item.id}
                item={item}
                canPlay={!audioPlayer.fullSurahMode}
                isPlaying={audioPlayer.surahNumber === item.ayahRef.surah && audioPlayer.playingVerse === item.ayahRef.ayah}
                hasNote={notes.some((n) => n.source === "quran" && n.refKey === `${item.ayahRef.surah}:${item.ayahRef.ayah}`)}
                onTogglePlay={handleToggleAyahAudio}
                onRequestMove={(id, folderId) => requestMove("ayah", id, folderId)}
                onRequestNote={(target) => setNoteModalTarget(target)}
                onRequestDelete={setDeleteAyahTarget}
                onHifzChange={(itemId, nextHifz) =>
                  setItems((prev) => prev.map((i) => (i.id === itemId ? { ...i, hifz: nextHifz } : i)))
                }
              />
            ))}
          </div>
        )}
      </div>

      <div className="card mykitab-notes-card">
        <div className="form-row-label">Your notes{activeFolder ? ` — ${activeFolder.name}` : ""}</div>
        <p style={{ color: "var(--text-muted)", marginBottom: 16 }}>
          Notes taken by flipping an ayah in the Quran, a page in Mutoon, or via the note button on
          any of your uploaded PDFs — all end up here, organized into folders.
        </p>

        {visibleNotesAll.length > 0 && (
          <input
            className="search-input"
            style={{ marginBottom: 0 }}
            placeholder="Filter by tag…"
            value={noteTagFilter}
            onChange={(e) => setNoteTagFilter(e.target.value)}
          />
        )}

        {notes.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 16 }}>
            No notes yet — tap the notebook icon on an ayah, a Mutoon page, or a PDF page to add
            one.
          </div>
        ) : visibleNotesAll.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 16 }}>
            No notes in this folder yet.
          </div>
        ) : visibleNotes.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 16 }}>
            No notes match this filter.
          </div>
        ) : (
          <div className="mykitab-note-list">
            {visibleNotes.map((note) => (
              <NoteListItem
                key={note.id}
                note={note}
                onRequestMove={(id, folderId) => requestMove("note", id, folderId)}
                onRequestMakeCard={setMakeCardTarget}
              />
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="form-row-label">Search your library</div>
        <p style={{ color: "var(--text-muted)", marginBottom: 16 }}>
          Search only looks inside the PDFs you've uploaded above.
        </p>

        <input
          className="search-input"
          placeholder="Search your uploaded PDFs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        {searching && <div className="loading-state">Searching your PDFs…</div>}

        {!searching && results && results.length === 0 && (
          <div className="empty-state">No matching content found in your uploaded PDFs.</div>
        )}

        {!searching && results && results.length > 0 && (
          <div className="mykitab-result-list">
            {results.map((r, i) => (
              <Link
                to={`/my-kitab/${r.pdfId}?page=${r.pageNumber}&q=${encodeURIComponent(r.matchText)}`}
                className="mykitab-result"
                key={`${r.pdfId}-${r.pageNumber}-${i}`}
              >
                <div className="mykitab-result-ref">
                  {r.pdfTitle} · page {r.pageNumber}
                </div>
                <p className="mykitab-result-excerpt">{r.excerpt}</p>
              </Link>
            ))}
          </div>
        )}

        {!query.trim() && (
          <div className="empty-state">
            {pdfs.length === 0
              ? "Add a PDF above, then search its contents here."
              : "Type a word or phrase to search across your uploaded PDFs."}
          </div>
        )}
      </div>

      {folderFormTarget && (
        <HubModal title={folderFormTarget.existing ? "Edit folder" : "New folder"} onClose={() => setFolderFormTarget(null)}>
          <FolderForm
            existing={folderFormTarget.existing}
            parentId={folderFormTarget.parentId}
            onSaved={async () => {
              setFolderFormTarget(null);
              await refreshFolders();
            }}
            onCancel={() => setFolderFormTarget(null)}
          />
        </HubModal>
      )}

      {moveTarget && (
        <MoveToFolderSheet
          title="Move to folder"
          folders={folders}
          currentFolderId={moveTarget.currentFolderId}
          onPick={handlePickMoveTarget}
          onClose={() => setMoveTarget(null)}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="Delete this PDF?"
          message={`"${deleteTarget.title}" will be permanently removed from your library. This can't be undone.`}
          confirmLabel="Delete"
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        />
      )}

      {deleteFolderTarget && (
        <ConfirmDialog
          title="Delete this folder?"
          message={`"${deleteFolderTarget.name}" and everything filed in it (including any subfolders) will move to Recently Deleted for 30 days, then be removed for good.`}
          confirmLabel="Delete"
          onCancel={() => setDeleteFolderTarget(null)}
          onConfirm={confirmDeleteFolder}
        />
      )}

      {deleteAyahTarget && (
        <ConfirmDialog
          title="Remove this saved ayah?"
          message={`"${deleteAyahTarget.reference}" will be removed from your Library. Any note attached to it is kept — it's still reachable from the ayah itself in the Quran reader.`}
          confirmLabel="Remove"
          onCancel={() => setDeleteAyahTarget(null)}
          onConfirm={confirmDeleteAyah}
        />
      )}

      {noteModalTarget && (
        <HubModal title={noteModalTarget.reference} onClose={() => setNoteModalTarget(null)}>
          <NoteEditor
            source="quran"
            sourceKey={noteModalTarget.ayahRef.surah}
            refKey={`${noteModalTarget.ayahRef.surah}:${noteModalTarget.ayahRef.ayah}`}
            sourceLabel={noteModalTarget.reference}
            excerpt={noteModalTarget.translation}
            existing={notes.find(
              (n) => n.source === "quran" && n.refKey === `${noteModalTarget.ayahRef.surah}:${noteModalTarget.ayahRef.ayah}`
            )}
            onSaved={async () => {
              setNoteModalTarget(null);
              await refreshNotes();
            }}
            onDeleted={async () => {
              setNoteModalTarget(null);
              await refreshNotes();
            }}
            onCancel={() => setNoteModalTarget(null)}
          />
        </HubModal>
      )}

      {makeCardTarget && (
        <MakeFlashcardModal
          itemId={null}
          folderId={makeCardTarget.folderId}
          defaultFront={makeCardTarget.sourceLabel}
          defaultBack={makeCardTarget.text}
          onCreated={async () => {
            setMakeCardTarget(null);
            await refreshDueCount();
          }}
          onClose={() => setMakeCardTarget(null)}
        />
      )}
    </div>
  );
}
