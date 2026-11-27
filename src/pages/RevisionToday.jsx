import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { flattenFolders, listFolders } from "../utils/hubDb.js";
import { listCards, gradeCard } from "../utils/cardsDb.js";
import { recordReview } from "../utils/progressDb.js";
import { isDue } from "../utils/sm2.js";
import SectionHero from "../components/SectionHero.jsx";
import Flashcard, { RatingButtons } from "../components/hub/Flashcard.jsx";

const RATING_KEYS = { 1: "again", 2: "hard", 3: "good", 4: "easy" };

export default function RevisionToday() {
  const { user } = useAuth();
  const [folders, setFolders] = useState([]);
  const [folderFilter, setFolderFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [queue, setQueue] = useState([]);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [stats, setStats] = useState({ again: 0, hard: 0, good: 0, easy: 0 });

  useEffect(() => {
    listFolders(user.uid).then(setFolders).catch(() => {});
  }, [user.uid]);

  // Snapshot the due queue once per load (mount, or folder filter change)
  // rather than continuously recomputing "is it due" live — a long
  // mid-session break shouldn't reshuffle the list a user is partway
  // through.
  async function loadQueue() {
    setLoading(true);
    const all = await listCards(user.uid);
    const due = all.filter((c) => isDue(c) && (!folderFilter || c.folderId === folderFilter));
    due.sort((a, b) => a.due - b.due);
    setQueue(due);
    setIndex(0);
    setFlipped(false);
    setStats({ again: 0, hard: 0, good: 0, easy: 0 });
    setLoading(false);
  }

  useEffect(() => {
    loadQueue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.uid, folderFilter]);

  const flatFolders = flattenFolders(folders);
  const current = queue[index];
  const sessionDone = !loading && index >= queue.length && queue.length > 0;

  async function handleRate(rating) {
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

      <div className="card">
        {loading ? (
          <div className="loading-state">Loading…</div>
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
              ratingButtons={<RatingButtons onRate={handleRate} />}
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
