import { useState } from "react";
import { Bookmark } from "lucide-react";
import { useAuth } from "../../context/AuthContext.jsx";
import { createItem, deleteItemPermanently } from "../../utils/hubItemsDb.js";
import { listFolders } from "../../utils/hubDb.js";
import MoveToFolderSheet from "./MoveToFolderSheet.jsx";

// "Save to Library" on an ayah — a bookmark toggle that opens the same
// folder picker used everywhere else in the Hub (MoveToFolderSheet) the
// first time an ayah is saved, and un-saves it (immediate, no folder
// picker needed) on a second tap. `savedItemId`/`onSaved`/`onUnsaved` are
// controlled by the caller (SurahReader.jsx keeps one map of these for
// the whole surah, same pattern as its own notesByRef) rather than this
// button re-querying Firestore for every single ayah on the page.
export default function SaveAyahButton({
  surah,
  ayah,
  arabic,
  translation,
  reference,
  savedItemId,
  onSaved,
  onUnsaved,
  locked,
  onLockedTap,
  size = 15,
}) {
  const { user } = useAuth();
  const [folders, setFolders] = useState(null); // null until first opened — avoids a query per ayah
  const [showPicker, setShowPicker] = useState(false);
  const [busy, setBusy] = useState(false);

  async function openPicker() {
    if (locked) {
      onLockedTap?.();
      return;
    }
    if (!folders) {
      try {
        setFolders(await listFolders(user.uid));
      } catch {
        setFolders([]);
      }
    }
    setShowPicker(true);
  }

  async function handlePick(folderId) {
    setShowPicker(false);
    setBusy(true);
    try {
      const item = await createItem(user.uid, {
        type: "ayah",
        folderId,
        ayahRef: { surah, ayah },
        arabic,
        translation,
        reference,
      });
      onSaved(item.id);
    } finally {
      setBusy(false);
    }
  }

  async function handleUnsave() {
    if (locked) {
      onLockedTap?.();
      return;
    }
    setBusy(true);
    try {
      await deleteItemPermanently(user.uid, savedItemId);
      onUnsaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={"save-ayah-btn" + (savedItemId ? " saved" : "")}
        onClick={savedItemId ? handleUnsave : openPicker}
        disabled={busy}
        aria-label={savedItemId ? "Remove from Library" : "Save to Library"}
        title={savedItemId ? "Saved to Library — tap to remove" : "Save to Library"}
      >
        <Bookmark size={size} strokeWidth={2} fill={savedItemId ? "currentColor" : "none"} />
      </button>
      {showPicker && (
        <MoveToFolderSheet
          title="Save to folder"
          folders={folders || []}
          currentFolderId={null}
          onPick={handlePick}
          onClose={() => setShowPicker(false)}
        />
      )}
    </>
  );
}
