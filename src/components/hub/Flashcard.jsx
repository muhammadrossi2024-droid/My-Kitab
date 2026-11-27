import { useEffect } from "react";
import ArabicText from "../ArabicText.jsx";
import StorageImage from "./StorageImage.jsx";
import { isArabicText } from "../../utils/arabicNormalize.js";
import { RATING, RATING_LABELS } from "../../utils/sm2.js";

// One face of an occlusion card — the image with its target box drawn as
// an opaque mask on the front, and plainly shown (no mask) on the back.
// Other boxes on the same image (made into their own separate cards) are
// never masked here — only the one box this particular card is testing.
function OcclusionFace({ card, flipped }) {
  const { storagePath, boxes, hiddenIndex, width, height } = card.occlusion;
  const box = boxes[hiddenIndex];
  return (
    <div className="occlusion-face" style={width && height ? { aspectRatio: `${width} / ${height}` } : undefined}>
      <StorageImage path={storagePath} className="occlusion-face-img" alt="" />
      {!flipped && box && (
        <div
          className="occlusion-mask"
          style={{
            left: `${box.x * 100}%`,
            top: `${box.y * 100}%`,
            width: `${box.width * 100}%`,
            height: `${box.height * 100}%`,
          }}
        />
      )}
    </div>
  );
}

function renderFace(card, flipped) {
  if (card.kind === "occlusion") return <OcclusionFace card={card} flipped={flipped} />;

  if (card.kind === "ayah") {
    if (!flipped) return <p className="flashcard-prompt">{card.front}</p>;
    return (
      <>
        <p className="flashcard-arabic">
          <ArabicText text={card.arabic} />
        </p>
        <p className="flashcard-translation">{card.translation}</p>
      </>
    );
  }

  const text = flipped ? card.back : card.front;
  if (!text) return <p className="flashcard-prompt">(empty)</p>;
  return isArabicText(text) ? (
    <p className="flashcard-arabic">
      <ArabicText text={text} />
    </p>
  ) : (
    <p className="flashcard-text">{text}</p>
  );
}

// One flashcard: tap/Space to flip, then Again/Hard/Good/Easy (or keys
// 1-4) to rate. Shared by Today's Revision and the Quick Quiz — the quiz
// just doesn't pass an onRate that touches SM-2 scheduling (see
// RevisionQuiz.jsx's own got-it/missed-it buttons instead).
export default function Flashcard({ card, flipped, onFlip, ratingButtons, keyboardShortcuts = true }) {
  useEffect(() => {
    if (!keyboardShortcuts) return;
    function onKeyDown(e) {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if (e.key === " ") {
        e.preventDefault();
        if (!flipped) onFlip();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [flipped, onFlip, keyboardShortcuts]);

  return (
    <div className="flashcard-wrap">
      <div className={"flashcard" + (card.kind === "occlusion" ? " flashcard-image" : "")} onClick={() => !flipped && onFlip()}>
        {renderFace(card, flipped)}
      </div>

      {!flipped ? (
        <button type="button" className="btn btn-primary flashcard-flip-btn" onClick={onFlip}>
          Show answer
        </button>
      ) : (
        ratingButtons
      )}
    </div>
  );
}

// The Again/Hard/Good/Easy row — its own export so RevisionToday.jsx can
// wire real SM-2 grading to it while anything else reusing Flashcard
// (none yet, but kept decoupled) could supply a different action row.
export function RatingButtons({ onRate, keyboardShortcuts = true }) {
  useEffect(() => {
    if (!keyboardShortcuts) return;
    function onKeyDown(e) {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if (["1", "2", "3", "4"].includes(e.key)) onRate(Number(e.key));
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onRate, keyboardShortcuts]);

  return (
    <div className="flashcard-rate-row">
      {[RATING.AGAIN, RATING.HARD, RATING.GOOD, RATING.EASY].map((r) => (
        <button
          key={r}
          type="button"
          className={"flashcard-rate-btn flashcard-rate-" + RATING_LABELS[r].toLowerCase()}
          onClick={() => onRate(r)}
        >
          {RATING_LABELS[r]}
        </button>
      ))}
    </div>
  );
}
