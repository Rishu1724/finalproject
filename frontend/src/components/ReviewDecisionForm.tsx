import { useState } from "react";
import type { HumanReviewDecision } from "../lib/scanStore";

const REVIEW_DECISIONS: { value: HumanReviewDecision; label: string }[] = [
  { value: "confirmed_expired", label: "Confirmed expired from package" },
  { value: "not_expired", label: "Date is not expired" },
  { value: "suspected_print_tampering", label: "Visual printing concern" },
  { value: "unable_to_verify", label: "Unable to verify; more evidence needed" },
];

export function ReviewDecisionForm({
  idPrefix,
  onSave,
  onSaved,
}: {
  readonly idPrefix: string;
  readonly onSave: (decision: HumanReviewDecision, notes: string) => Promise<void>;
  readonly onSaved?: (decision: HumanReviewDecision, notes: string) => void;
}) {
  const [decision, setDecision] = useState<HumanReviewDecision>("unable_to_verify");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submitReview() {
    setSaving(true);
    setError("");
    try {
      await onSave(decision, notes);
      onSaved?.(decision, notes.trim());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the review.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="review-action">
      <label className="field-label" htmlFor={`${idPrefix}-decision`}>Manual review outcome</label>
      <select
        id={`${idPrefix}-decision`}
        onChange={(event) => setDecision(event.target.value as HumanReviewDecision)}
        value={decision}
      >
        {REVIEW_DECISIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <label className="field-label" htmlFor={`${idPrefix}-notes`}>Reviewer notes (optional)</label>
      <textarea
        id={`${idPrefix}-notes`}
        maxLength={4000}
        onChange={(event) => setNotes(event.target.value)}
        placeholder="Record what you checked on the package"
        rows={3}
        value={notes}
      />
      <small>This records your review outcome; it is not official certification.</small>
      {error && <p className="report-error" role="alert">{error}</p>}
      <button className="button primary-button" disabled={saving} onClick={() => void submitReview()} type="button">
        {saving ? "Saving review..." : "Save review"}
      </button>
    </div>
  );
}
