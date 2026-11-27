import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck, WifiOff } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { flattenFolders, listFolders } from "../utils/hubDb.js";
import { listCards, gradeCard } from "../utils/cardsDb.js";
import { recordReview } from "../utils/progressDb.js";
import { isDue } from "../utils/sm2.js";
import { fetchPhotoBlob } from "../utils/hubStorage.js";
import { cacheCardImages, cacheTodayCards, getCachedTodayCards, isOnline } from "../utils/hubOffline.js";
import SectionHero from "../components/SectionHero.jsx";
import Flashcard, { RatingButtons } from "../components/hub/Flashcard.jsx";

const RATING_KEYS = { 1: "again", 2: "hard", 3: "good", 4: "easy" };

export default function RevisionToday() {
  const { user } = useAuth();
  const [folders, setFolders] = useState([]);
  const [folderFilter, setFolderFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [offline, setOffline] = useState(false);
  const [queue, setQueue] = useState([]);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [stats, setStats] = useState({ again: 0, hard: 0, good: 0, easy: 0 });

  useEffect(() => {
    listFolders(user.uid).then(setFolders).catch(() => {});
  }, [user.uid]);

  // Snapshot the due queue once per load (mount, folder filter change, or
  // reconnecting) rather than continuously recomputing "is it due" live —
  // a long mid-session break shouldn't reshuffle the list a user is
  // partway through. Tries the network first and, on success, refreshes
  // the offline cache for next time; if that fails (most likely: no
  // connection at all) it falls back to whatever was last cached — see
  // utils/hubOffline.js for why that's read-only (no offline grading).
  async function loadQueue() {
    setLoading(true);
    setLoadError(null);
    try {
      const all = await listCards(user.uid);
      const due = all.filter((c) => isDue(c) && (!folderFilter || c.folderId === folderFilter));
      due.sort((a, b) => a.due - b.due);
      setQueue(due);
      setOffline(false);
      cacheTodayCards(due);
      cacheCardImages(due, fetchPhotoBlob).catch(() => {});
    } catch (err) {
      try {
        const cached = await getCachedTodayCards();
        const due = cached.filter((c) => !folderFilter || c.folderId === folderFilter);
        setQueue(due);
        setOffline(true);
      } catch {
        setLoadError(err.message || "Couldn't load today's revision.");
      }
    }
    setIndex(0);
    setFlipped(false);
    setStats({ again: 0, hard: 0, good: 0, easy: 0 });
    setLoading(false);
  }

  useEffect(() => {
    loadQueue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.uid, folderFilter]);

  // Reconnecting re-fetches the real queue and refreshes the offline
  // cache — the "syncing when back online" half of the offline story.
  useEffect(() => {
    function handleOnline() {
      if (offline) loadQueue();
    }
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline, folderFilter]);

  const flatFolders = flattenFolders(folders);
  const current = queue[index];
  const sessionDone = !loading && index >= queue.length && queue.length > 0;
  const canGrade = !offline && isOnline();

  async function handleRate(rating) {
    if (!canGrade) return;
    await gradeCard(user.uid, current, rating);
    await recordReview(user.uid, rating).catch(() => {});
    const key = RATING_KEYS[rating];
    setStats((prev) => ({ ...prev, [key]: prev[key] + 1 }));
    setFlipped(false);
    setIndex((i) => i + 1);
  }

  return (
    <div className="page-library">
      <SectionHero icon={CalendarCheck} title="Today's Revision" description="Everything due for review, right now." />

      <div className="card">
        <label className="folder-form-label" style={{ marginTop: 0 }} htmlFor="revision-folder-filter">
          Folder
        </label>
        <select
          id="revision-folder-filter"
          className="select-input"
          value={folderFilter}
          onChange={(e) => setFolderFilter(e.target.value)}
        >
          <option value="">All folders</option>
          {flatFolders.map(({ folder, depth }) => (
            <option key={folder.id} value={folder.id}>
              {"— ".repeat(depth)}
              {folder.emoji} {folder.name}
            </option>
          ))}
        </select>
      </div>

      {offline && (
        <div className="card offline-banner">
          <WifiOff size={16} strokeWidth={2} />
          <span>You're offline — showing your last synced cards. Grading needs a connection.</span>
        </div>
      )}

      <div className="card">
        {loading ? (
          <div className="loading-state">Loading…</div>
        ) : loadError ? (
          <div className="empty-state">{loadError}</div>
        ) : queue.length === 0 ? (
          <div className="empty-state">Nothing due right now — you're all caught up. 🎉</div>
        ) : sessionDone ? (
          <div className="revision-session-summary">
            <p className="revision-session-title">Session complete</p>
            <p>
              {queue.length} card{queue.length === 1 ? "" : "s"} reviewed
            </p>
            <div className="revision-session-stats">
              <span>Again: {stats.again}</span>
              <span>Hard: {stats.hard}</span>
              <span>Good: {stats.good}</span>
              <span>Easy: {stats.easy}</span>
            </div>
            <button type="button" className="btn btn-primary" onClick={loadQueue}>
              Check again
            </button>
          </div>
        ) : (
          <>
            <div className="revision-progress">
              {index + 1} / {queue.length}
            </div>
            <Flashcard
              card={current}
              flipped={flipped}
              onFlip={() => setFlipped(true)}
              ratingButtons={
                canGrade ? (
                  <RatingButtons onRate={handleRate} />
                ) : (
                  <p className="offline-rating-note">Reconnect to rate this card.</p>
                )
              }
            />
          </>
        )}
      </div>

      <Link to="/my-kitab" className="btn" style={{ marginTop: 4 }}>
        ‹ Back to My Library
      </Link>
    </div>
  );
}
