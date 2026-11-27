// A small "reviews per day, last 30 days" column chart — plain HTML/CSS
// rather than a charting library (one wasn't worth adding for a single
// embedded 30-bar widget). Single series, so per the usual chart rules
// it carries no legend box; the chart's own caption already says what's
// plotted. Columns are capped at 24px, 4px-rounded top, square at the
// baseline, with a 2px gap between them — a day with zero reviews still
// gets a sliver so every day stays hoverable, not invisible.
export default function ReviewsChart({ days }) {
  const max = Math.max(1, ...days.map((d) => d.count));

  return (
    <div className="reviews-chart">
      <div className="reviews-chart-bars">
        {days.map((d) => {
          const pct = Math.max(3, (d.count / max) * 100);
          return (
            <div className="reviews-chart-bar-wrap" key={d.date}>
              <div className="reviews-chart-tooltip">
                {d.count} review{d.count === 1 ? "" : "s"}
                <br />
                {d.label}
              </div>
              <div className="reviews-chart-bar" style={{ height: `${pct}%` }} />
            </div>
          );
        })}
      </div>
      <div className="reviews-chart-caption">Reviews per day — last 30 days</div>
    </div>
  );
}
