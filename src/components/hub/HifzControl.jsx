import { useState } from "react";
import { useAuth } from "../../context/AuthContext.jsx";
import { updateItem } from "../../utils/hubItemsDb.js";
import { ensureAyahCardForItem, updateCard } from "../../utils/cardsDb.js";

const STATES = [
  { value: "memorising", label: "Memorising" },
  { value: "memorised", label: "Memorised" },
  { value: "review", label: "Needs review" },
];

// The Hifz tracker's 3-state control on a saved ayah — tapping the
// already-active chip clears it back to "none". Moving to "memorised"
// auto-creates its spaced-repetition card if one doesn't already exist
// (so it actually "returns for review on a schedule", per the spec,
// without the user also having to tap a separate "Make flashcard"
// button); moving to "review" pushes an existing card's due date to now
// so it reappears in Today's Revision right away, or creates one if this
// ayah somehow never got one.
export default function HifzControl({ item, onChange }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);

  async function setStatus(value) {
    const next = item.hifz === value ? "none" : value;
    setBusy(true);
    try {
      await updateItem(user.uid, item.id, { hifz: next });
      if (next === "memorised") {
        await ensureAyahCardForItem(user.uid, item);
      } else if (next === "review") {
        const card = await ensureAyahCardForItem(user.uid, item);
        await updateCard(user.uid, card.id, { due: Date.now() });
      }
      onChange(next);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hifz-control">
      {STATES.map((s) => (
        <button
          key={s.value}
          type="button"
          className={"hifz-chip" + (item.hifz === s.value ? " active" : "")}
          onClick={() => setStatus(s.value)}
          disabled={busy}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}
