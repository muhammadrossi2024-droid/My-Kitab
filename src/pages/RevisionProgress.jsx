import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Award, Flame, TrendingUp } from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { listFolders } from "../utils/hubDb.js";
import { listItems } from "../utils/hubItemsDb.js";
import { listCards, listAllReviews } from "../utils/cardsDb.js";
import { BADGE_DEFS, checkAndAwardBadges, dateKey, getMeta, listDailyStats, setWeeklyGoal } from "../utils/progressDb.js";
import { ayahToJuz } from "../utils/mushaf.js";
import { RATING } from "../utils/sm2.js";
import SectionHero from "../components/SectionHero.jsx";
import ReviewsChart from "../components/hub/ReviewsChart.jsx";

const DAY_MS = 24 * 60 * 60 * 1000;
const TOTAL_JUZ = 30;

function last30Days(dailyStats) {
  const byDate = new Map(dailyStats.map((d) => [d.date, d]));
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * DAY_MS);
    const key = dateKey(d);
    const entry = byDate.get(key);
    days.push({
      date: key,
      count: entry?.reviews || 0,
      label: d.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    });
  }
  return days;
}

export default function RevisionProgress() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [meta, setMeta] = useState(null);
  const [dailyStats, setDailyStats] = useState([]);
  const [allReviews, setAllReviews] = useState([]);
  const [allCards, setAllCards] = useState([]);
  const [folders, setFolders] = useState([]);
  const [ayahItems, setAyahItems] = useState([]);
  const [juzByItemId, setJuzByItemId] = useState(new Map());
  const [newBadges, setNewBadges] = useState([]);
  const [goalInput, setGoalInput] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [metaData, daily, reviews, cards, folderList, items] = await Promise.all([
        getMeta(user.uid),
        listDailyStats(user.uid),
        listAllReviews(user.uid),
        listCards(user.uid),
        listFolders(user.uid),
        listItems(user.uid),
      ]);
      if (cancelled) return;

      const savedAyahs = items.filter((i) => i.type === "ayah");
      const juzEntries = await Promise.all(
        savedAyahs.map(async (i) => [i.id, i.ayahRef ? await ayahToJuz(i.ayahRef.surah, i.ayahRef.ayah) : null])
      );
      if (cancelled) return;

      const stats = {
        totalReviews: reviews.length,
        streakBest: metaData.streakBest,
        savedAyahCount: savedAyahs.length,
        memorisedCount: savedAyahs.filter((i) => i.hifz === "memorised").length,
      };
      const earned = await checkAndAwardBadges(user.uid, stats, metaData);

      if (cancelled) return;
      setMeta(metaData);
      setDailyStats(daily);
      setAllReviews(reviews);
      setAllCards(cards);
      setFolders(folderList);
      setAyahItems(savedAyahs);
      setJuzByItemId(new Map(juzEntries));
      setNewBadges(earned);
      setGoalInput(String(metaData.weeklyGoal));
      setLoading(false);
    }
    load().catch((err) => {
      setLoadError(err.message || "Couldn't load your progress.");
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [user.uid]);

  const days = useMemo(() => last30Days(dailyStats), [dailyStats]);

  const retention = useMemo(() => {
    const cutoff = Date.now() - 30 * DAY_MS;
    const recent = allReviews.filter((r) => r.reviewedAt >= cutoff);
    if (recent.length === 0) return null;
    const correct = recent.filter((r) => r.rating !== RATING.AGAIN).length;
    return Math.round((correct / recent.length) * 100);
  }, [allReviews]);

  const weeklyReviewCount = useMemo(() => {
    const cutoff = Date.now() - 7 * DAY_MS;
    return allReviews.filter((r) => r.reviewedAt >= cutoff).length;
  }, [allReviews]);

  const folderBreakdown = useMemo(() => {
    const cardFolderById = new Map(allCards.map((c) => [c.id, c.folderId]));
    const reviewCountByFolder = new Map();
    const foldersWithCards = new Set(allCards.map((c) => c.folderId).filter((f) => f));
    for (const folderId of foldersWithCards) reviewCountByFolder.set(folderId, 0);
    for (const review of allReviews) {
      const folderId = cardFolderById.get(review.cardId);
      if (folderId && reviewCountByFolder.has(folderId)) {
        reviewCountByFolder.set(folderId, reviewCountByFolder.get(folderId) + 1);
      }
    }
    const folderById = new Map(folders.map((f) => [f.id, f]));
    const rows = Array.from(reviewCountByFolder.entries())
      .map(([folderId, count]) => ({ folder: folderById.get(folderId), count }))
      .filter((r) => r.folder);
    const mostRevised = [...rows].sort((a, b) => b.count - a.count).slice(0, 3);
    const leastRevised = [...rows].sort((a, b) => a.count - b.count).slice(0, 3);
    return { mostRevised, leastRevised, hasAny: rows.length > 0 };
  }, [allCards, allReviews, folders]);

  const juzStats = useMemo(() => {
    const byJuz = new Map();
    for (const item of ayahItems) {
      const juz = juzByItemId.get(item.id);
      if (!juz) continue;
      const entry = byJuz.get(juz) || { total: 0, memorised: 0 };
      entry.total += 1;
      if (item.hifz === "memorised" || item.hifz === "review") entry.memorised += 1;
      byJuz.set(juz, entry);
    }
    return Array.from({ length: TOTAL_JUZ }, (_, i) => {
      const juz = i + 1;
      const entry = byJuz.get(juz);
      return { juz, total: entry?.total || 0, memorised: entry?.memorised || 0 };
    });
  }, [ayahItems, juzByItemId]);

  async function handleSaveGoal(e) {
    e.preventDefault();
    const goal = Math.max(1, parseInt(goalInput, 10) || 1);
    await setWeeklyGoal(user.uid, goal);
    setMeta((prev) => ({ ...prev, weeklyGoal: goal }));
  }

  const today = dateKey();
  const reviewedToday = meta?.lastActiveDate === today;
  const earnedBadgeIds = new Set((meta?.badges || []).map((b) => b.id));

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

  return (
    <div className="page-library">
      <SectionHero icon={TrendingUp} title="Progress" description="Your revision habit, at a glance." />

      {newBadges.length > 0 && (
        <div className="card progress-badge-toast">
          <Award size={18} strokeWidth={2} />
          <span>
            New badge{newBadges.length > 1 ? "s" : ""} earned: {newBadges.map((b) => b.label).join(", ")}
          </span>
        </div>
      )}

      {!reviewedToday && (
        <div className="card progress-reminder-card">
          <p>You haven't revised today yet — a few minutes keeps your streak alive.</p>
          <Link to="/my-kitab/revision" className="btn btn-primary">
            Revise now
          </Link>
        </div>
      )}

      <div className="card progress-streak-card">
        <div className="progress-streak-row">
          <div className="progress-stat">
            <Flame size={20} strokeWidth={2} className="progress-stat-icon" />
            <div>
              <div className="progress-stat-value">{meta.streakCurrent}</div>
              <div className="progress-stat-label">day streak</div>
            </div>
          </div>
          <div className="progress-stat">
            <div>
              <div className="progress-stat-value">{meta.streakBest}</div>
              <div className="progress-stat-label">best streak</div>
            </div>
          </div>
          <div className="progress-stat">
            <div>
              <div className="progress-stat-value">{retention === null ? "—" : `${retention}%`}</div>
              <div className="progress-stat-label">retention (30d)</div>
            </div>
          </div>
        </div>

        <div className="progress-goal-row">
          <div className="progress-goal-label">
            Weekly goal: {weeklyReviewCount}/{meta.weeklyGoal} reviews
          </div>
          <div className="progress-bar-track">
            <div
              className="progress-bar-fill"
              style={{ width: `${Math.min(100, (weeklyReviewCount / meta.weeklyGoal) * 100)}%` }}
            />
          </div>
          <form className="progress-goal-form" onSubmit={handleSaveGoal}>
            <input
              type="number"
              min={1}
              className="mykitab-new-album-input progress-goal-input"
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              aria-label="Weekly review goal"
            />
            <button type="submit" className="btn">
              Set goal
            </button>
          </form>
        </div>
      </div>

      <div className="card">
        <ReviewsChart days={days} />
      </div>

      <div className="card">
        <div className="form-row-label">Most &amp; least revised folders</div>
        {!folderBreakdown.hasAny ? (
          <div className="empty-state">Review a few flashcards and this fills in.</div>
        ) : (
          <div className="progress-folder-lists">
            <div>
              <div className="progress-folder-list-title">Most revised</div>
              {folderBreakdown.mostRevised.map(({ folder, count }) => (
                <div className="progress-folder-row" key={folder.id}>
                  <span>
                    {folder.emoji} {folder.name}
                  </span>
                  <span className="progress-folder-count">{count}</span>
                </div>
              ))}
            </div>
            <div>
              <div className="progress-folder-list-title">Least revised</div>
              {folderBreakdown.leastRevised.map(({ folder, count }) => (
                <div className="progress-folder-row" key={folder.id}>
                  <span>
                    {folder.emoji} {folder.name}
                  </span>
                  <span className="progress-folder-count">{count}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="form-row-label">Hifz progress by juz</div>
        {ayahItems.length === 0 ? (
          <div className="empty-state">Save and mark some ayahs as Memorising/Memorised to see this fill in.</div>
        ) : (
          <>
            <div className="juz-grid">
              {juzStats.map(({ juz, total, memorised }) => {
                const fraction = total > 0 ? memorised / total : 0;
                return (
                  <div
                    key={juz}
                    className="juz-cell"
                    style={total > 0 ? { background: `color-mix(in srgb, var(--accent) ${Math.round(fraction * 85 + 10)}%, var(--bg-elevated))` } : undefined}
                    title={total > 0 ? `Juz ${juz}: ${memorised}/${total} memorised` : `Juz ${juz}: no saved ayahs`}
                  >
                    {juz}
                  </div>
                );
              })}
            </div>
            <p className="juz-grid-caption">Darker = more of that juz's saved ayahs are memorised.</p>
          </>
        )}
      </div>

      <div className="card">
        <div className="form-row-label">Milestones</div>
        <div className="badge-grid">
          {BADGE_DEFS.map((badge) => {
            const earned = earnedBadgeIds.has(badge.id);
            return (
              <div key={badge.id} className={"badge-chip" + (earned ? " earned" : "")}>
                <Award size={16} strokeWidth={2} />
                <div>
                  <div className="badge-chip-label">{badge.label}</div>
                  <div className="badge-chip-desc">{badge.description}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <Link to="/my-kitab" className="btn" style={{ marginTop: 4 }}>
        ‹ Back to My Library
      </Link>
    </div>
  );
}
