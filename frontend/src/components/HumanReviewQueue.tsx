import {
  getProductAssessment,
  type HumanReviewDecision,
  type WorkspaceScanItem,
  saveHumanReview,
  saveSharedReportReview,
} from "../lib/scanStore";
import { AnalysisReportDetails } from "./ReportLinkCard";
import { ReviewDecisionForm } from "./ReviewDecisionForm";

function ReviewCard({
  item,
  onReviewed,
}: {
  readonly item: WorkspaceScanItem;
  readonly onReviewed: (item: WorkspaceScanItem, decision: HumanReviewDecision, notes: string) => void;
}) {
  const assessment = item.analysis ? getProductAssessment(item.analysis) : null;
  return (
    <article className="panel-card human-review-card">
      <div className="human-review-title">
        <div>
          <p className="eyebrow">
            Pending review · {item.source === "paired_phone" ? "Paired phone" : "Desktop"} · {item.panel}
          </p>
          <h2>{assessment?.label ?? (item.analysis?.expiry_tampering?.expiry_date_detected
            ? `Use-by date ${item.analysis.expiry_tampering.expiry_date_detected}`
            : "Expiry date needs confirmation")}
          </h2>
          <small>
            Submitted by {item.displayName} · {item.createdAt ? new Date(item.createdAt).toLocaleString() : "time unavailable"}
            {item.reportCode ? ` · Report ${item.reportCode}` : ""}
          </small>
        </div>
        {item.imageUrl && <a href={item.imageUrl} rel="noreferrer" target="_blank">Open original image</a>}
      </div>
      {item.analysis ? (
        <AnalysisReportDetails
          analysis={item.analysis}
          sourceImageUrl={item.imageUrl}
          sourceImageError={item.imageError}
        />
      ) : (
        <p className="review-message">This scan is pending review, but its analysis details were not saved. Check scan persistence and rerun the analysis.</p>
      )}
      <ReviewDecisionForm
        idPrefix={`review-${item.key}`}
        onSave={async (decision, notes) => {
          if (item.source === "paired_phone" && item.reportCode) {
            await saveSharedReportReview(item.reportCode, decision, notes);
          } else {
            await saveHumanReview(item.id, decision, notes);
          }
        }}
        onSaved={(decision, notes) => onReviewed(item, decision, notes)}
      />
    </article>
  );
}

export function HumanReviewQueue({
  items,
  error,
  onReviewed,
}: {
  readonly items: WorkspaceScanItem[];
  readonly error: string;
  readonly onReviewed: (item: WorkspaceScanItem, decision: HumanReviewDecision, notes: string) => void;
}) {
  const pendingItems = items.filter(
    (item) => item.reviewStatus === "pending" || item.reviewStatus === "in_progress",
  );

  return (
    <section className="human-review-page">
      <div className="section-heading">
        <div><p className="eyebrow">Evidence review queue</p><h2>{pendingItems.length} scan{pendingItems.length === 1 ? "" : "s"} awaiting review</h2></div>
      </div>
      <p className="review-message">Check the source image and OCR before saving an outcome. Automated expiry, misprint, and pass checks are screening aids, not final certification.</p>
      {error && <div className="inline-warning" role="alert">{error}</div>}
      {pendingItems.length === 0 ? (
        <section className="panel-card review-empty">
          <h3>No pending reviews</h3>
          <p>New scans from this laptop or your paired phone that need review will appear here.</p>
        </section>
      ) : (
        <div className="human-review-list">
          {pendingItems.map((item) => (
            <ReviewCard key={item.key} item={item} onReviewed={onReviewed} />
          ))}
        </div>
      )}
    </section>
  );
}

