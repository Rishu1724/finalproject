import {
  type HumanReviewDecision,
  type ScanRecord,
  saveHumanReview,
} from "../lib/scanStore";
import { AnalysisReportDetails } from "./ReportLinkCard";
import { ReviewDecisionForm } from "./ReviewDecisionForm";

function ReviewCard({
  scan,
  onReviewed,
}: {
  readonly scan: ScanRecord;
  readonly onReviewed: (scanId: string, decision: HumanReviewDecision, notes: string) => void;
}) {
  return (
    <article className="panel-card human-review-card">
      <div className="human-review-title">
        <div>
          <p className="eyebrow">Pending review · {scan.panel}</p>
          <h2>{scan.analysis?.expiry_tampering?.expiry_date_detected
            ? `Use-by date ${scan.analysis.expiry_tampering.expiry_date_detected}`
            : "Expiry date needs confirmation"}
          </h2>
          <small>Submitted by {scan.displayName} · {scan.createdAt ? new Date(scan.createdAt).toLocaleString() : "time unavailable"}</small>
        </div>
        {scan.imageUrl && <a href={scan.imageUrl} rel="noreferrer" target="_blank">Open original image</a>}
      </div>
      {scan.analysis ? (
        <AnalysisReportDetails analysis={scan.analysis} sourceImageUrl={scan.imageUrl} />
      ) : (
        <p className="review-message">This scan is pending review, but its analysis details were not saved. Check scan persistence and rerun the analysis.</p>
      )}
      <ReviewDecisionForm
        idPrefix={`scan-${scan.id}`}
        onSave={(decision, notes) => saveHumanReview(scan.id, decision, notes)}
        onSaved={(decision, notes) => onReviewed(scan.id, decision, notes)}
      />
    </article>
  );
}

export function HumanReviewQueue({
  scans,
  error,
  onReviewed,
}: {
  readonly scans: ScanRecord[];
  readonly error: string;
  readonly onReviewed: (scanId: string, decision: HumanReviewDecision, notes: string) => void;
}) {
  const pendingScans = scans.filter(
    (scan) => scan.reviewStatus === "pending" || scan.reviewStatus === "in_progress",
  );

  return (
    <section className="human-review-page">
      <div className="section-heading">
        <div><p className="eyebrow">Evidence review queue</p><h2>{pendingScans.length} scan{pendingScans.length === 1 ? "" : "s"} awaiting review</h2></div>
      </div>
      <p className="review-message">Check the source image and OCR before saving an outcome. Automated expiry and print checks are candidates for review, not final certification.</p>
      {error && <div className="inline-warning" role="alert">{error}</div>}
      {pendingScans.length === 0 ? (
        <section className="panel-card review-empty">
          <h3>No pending reviews</h3>
          <p>New scans that need a person to confirm the date or evidence will appear here.</p>
        </section>
      ) : (
        <div className="human-review-list">
          {pendingScans.map((scan) => (
            <ReviewCard key={scan.id} scan={scan} onReviewed={onReviewed} />
          ))}
        </div>
      )}
    </section>
  );
}

