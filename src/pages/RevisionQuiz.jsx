import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, HelpCircle, X } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { flattenFolders, listFolders } from "../utils/hubDb.js";
import { listCards } from "../utils/cardsDb.js";
import SectionHero from "../components/SectionHero.jsx";
import Flashcard from "../components/hub/Flashcard.jsx";

const QUIZ_SIZE = 10;

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// A casual practice round — self-graded "Got it"/"Missed it", scored out
// of (up to) 10, deliberately NOT touching SM-2 scheduling. Today's
// Revision (RevisionToday.jsx) is the real spaced-repetition queue; this
// is just a quick, repeatable way to test yourself on a folder's cards.
export default function RevisionQuiz() {
  const { user } = useAuth();
  const [folders, setFolders] = useState([]);
  const [folderFilter, setFolderFilter] = useState("");
  const [allCards, setAllCards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [questions, setQuestions] = useState(null); // null until "Start quiz"
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [score, setScore] = useState(0);

  useEffect(() => {
    Promise.all([listFolders(user.uid), listCards(user.uid)])
      .then(([f, c]) => {
        setFolders(f);
        setAllCards(c);
        setLoading(false);
      })
      .catch((err) => {
        setLoadError(err.message || "Couldn't load your flashcards.");
        setLoading(false);
      });
  }, [user.uid]);

  const flatFolders = flattenFolders(folders);
  const pool = allCards.filter((c) => !folderFilter || c.folderId === folderFilter);

  function startQuiz() {
    setQuestions(shuffle(pool).slice(0, QUIZ_SIZE));
    setIndex(0);
    setFlipped(false);
    setScore(0);
  }

  function handleAnswer(correct) {
    if (correct) setScore((s) => s + 1);
    setFlipped(false);
    setIndex((i) => i + 1);
  }

  if (loading) {
    return (
      <div className="page-library">
        <div className="loading-state">Loading…</div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="page-library">
        <div className="empty-state">{loadError}</div>
        <Link to="/my-kitab" className="btn" style={{ marginTop: 4 }}>
          ‹ Back to My Library
        </Link>
      </div>
    );
  }

  const current = questions?.[index];
  const finished = questions && index >= questions.length;

  return (
    <div className="page-library">
      <SectionHero icon={HelpCircle} title="Quick Quiz" description="10 random questions from a folder — see how you do." />

      {!questions && (
        <div className="card">
          <label className="folder-form-label" style={{ marginTop: 0 }} htmlFor="quiz-folder-filter">
            Folder
          </label>
          <select
            id="quiz-folder-filter"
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
          <p style={{ color: "var(--text-muted)", marginTop: 10 }}>
            {pool.length === 0
              ? "No flashcards in this folder yet."
              : `${pool.length} flashcard${pool.length === 1 ? "" : "s"} available.`}
          </p>
          <button type="button" className="btn btn-primary" style={{ marginTop: 12 }} onClick={startQuiz} disabled={pool.length === 0}>
            Start quiz
          </button>
        </div>
      )}

      {questions && !finished && (
        <div className="card">
          <div className="revision-progress">
            {index + 1} / {questions.length}
          </div>
          <Flashcard
            card={current}
            flipped={flipped}
            onFlip={() => setFlipped(true)}
            ratingButtons={
              <div className="quiz-answer-row">
                <button type="button" className="btn flashcard-rate-again" onClick={() => handleAnswer(false)}>
                  <X size={14} strokeWidth={2} /> Missed it
                </button>
                <button type="button" className="btn btn-primary" onClick={() => handleAnswer(true)}>
                  <Check size={14} strokeWidth={2} /> Got it
                </button>
              </div>
            }
          />
        </div>
      )}

      {finished && (
        <div className="card revision-session-summary">
          <p className="revision-session-title">
            You scored {score}/{questions.length}
          </p>
          <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
            <button type="button" className="btn" onClick={() => setQuestions(null)}>
              Change folder
            </button>
            <button type="button" className="btn btn-primary" onClick={startQuiz}>
              Try again
            </button>
          </div>
        </div>
      )}

      <Link to="/my-kitab" className="btn" style={{ marginTop: 4 }}>
        ‹ Back to My Library
      </Link>
    </div>
  );
}
