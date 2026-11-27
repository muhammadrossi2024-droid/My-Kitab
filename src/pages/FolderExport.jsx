import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Printer } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { listFolders } from "../utils/hubDb.js";
import { listItems } from "../utils/hubItemsDb.js";
import { listPdfs } from "../utils/myKitabDb.js";
import { listNotes } from "../utils/notesDb.js";
import ArabicText from "../components/ArabicText.jsx";
import StorageImage from "../components/hub/StorageImage.jsx";
import SectionHero from "../components/SectionHero.jsx";

// Exports one folder's contents to a PDF via the browser's own print
// dialog ("Save as PDF") — no PDF-generation library needed. Direct
// contents only, same as this folder's item count/last-revised already
// are (see FolderCard.jsx) — it doesn't walk into subfolders, so what you
// see in this folder's own lists above is exactly what prints.
export default function FolderExport() {
  const { folderId } = useParams();
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [folder, setFolder] = useState(null);
  const [pdfs, setPdfs] = useState([]);
  const [notes, setNotes] = useState([]);
  const [photoItems, setPhotoItems] = useState([]);
  const [ayahItems, setAyahItems] = useState([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [folders, allPdfs, allNotes, allItems] = await Promise.all([
          listFolders(user.uid),
          listPdfs(),
          listNotes(),
          listItems(user.uid),
        ]);
        if (cancelled) return;
        const match = folders.find((f) => f.id === folderId);
        if (!match) {
          setError("This folder isn't in your library anymore.");
          setLoading(false);
          return;
        }
        setFolder(match);
        setPdfs(allPdfs.filter((p) => p.folderId === folderId));
        setNotes(allNotes.filter((n) => n.folderId === folderId));
        setPhotoItems(allItems.filter((i) => i.type === "photo" && i.folderId === folderId));
        setAyahItems(allItems.filter((i) => i.type === "ayah" && i.folderId === folderId));
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setError(err.message || "Couldn't load this folder.");
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [folderId, user.uid]);

  if (loading) {
    return (
      <div className="page-library">
        <div className="loading-state">Preparing export…</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page-library">
        <div className="empty-state">{error}</div>
        <Link to="/my-kitab" className="btn">
          ‹ Back to My Library
        </Link>
      </div>
    );
  }

  const isEmpty = pdfs.length === 0 && notes.length === 0 && photoItems.length === 0 && ayahItems.length === 0;

  return (
    <div className="page-library folder-export-page">
      <div className="folder-export-toolbar no-print">
        <Link to="/my-kitab" className="btn">
          ‹ Back to My Library
        </Link>
        <button type="button" className="btn btn-primary" onClick={() => window.print()} disabled={isEmpty}>
          <Printer size={15} strokeWidth={2} /> Print / Save as PDF
        </button>
      </div>

      <div className="no-print">
        <SectionHero
          icon={Printer}
          title={`Export: ${folder.name}`}
          description="Review below, then use Print / Save as PDF — your browser's print dialog can save directly to a PDF file."
        />
      </div>

      <div className="folder-export-sheet">
        <div className="folder-export-header">
          <span className="folder-export-emoji">{folder.emoji}</span>
          <h1>{folder.name}</h1>
        </div>

        {isEmpty && <p className="folder-export-empty">This folder is empty.</p>}

        {pdfs.length > 0 && (
          <section className="folder-export-section">
            <h2>PDFs</h2>
            <ul>
              {pdfs.map((pdf) => (
                <li key={pdf.id}>
                  {pdf.title} — {pdf.pageCount} page{pdf.pageCount === 1 ? "" : "s"}
                </li>
              ))}
            </ul>
          </section>
        )}

        {ayahItems.length > 0 && (
          <section className="folder-export-section">
            <h2>Saved ayahs</h2>
            {ayahItems.map((item) => (
              <div className="folder-export-ayah" key={item.id}>
                <p className="folder-export-reference">{item.reference}</p>
                <p className="ayah-arabic">
                  <ArabicText text={item.arabic} />
                </p>
                <p className="ayah-translation">{item.translation}</p>
              </div>
            ))}
          </section>
        )}

        {photoItems.length > 0 && (
          <section className="folder-export-section">
            <h2>Photo notes</h2>
            {photoItems.map((item) => (
              <div className="folder-export-photo-note" key={item.id}>
                <p className="folder-export-reference">{item.title || "Untitled photo note"}</p>
                {item.text && <p>{item.text}</p>}
                {(item.images || []).length > 0 && (
                  <div className="folder-export-image-row">
                    {item.images.map((img) => (
                      <StorageImage
                        key={img.id}
                        path={img.displayPath || img.storagePath}
                        className="folder-export-image"
                        alt=""
                      />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </section>
        )}

        {notes.length > 0 && (
          <section className="folder-export-section">
            <h2>Notes</h2>
            {notes.map((note) => (
              <div className="folder-export-note" key={note.id}>
                <p className="folder-export-reference">{note.sourceLabel}</p>
                {note.excerpt && <p className="folder-export-excerpt">"{note.excerpt}"</p>}
                <p>{note.text}</p>
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
