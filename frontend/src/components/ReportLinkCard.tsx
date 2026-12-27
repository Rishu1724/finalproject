import { lazy, Suspense, useEffect, useState } from "react";
import { Icon } from "./Icon";
import {
  AnalysisFinding,
  AnalysisResult,
  HumanReviewDecision,
  SharedReport,
  lookupSharedReport,
  saveSharedReportReview,
} from "../lib/scanStore";
import { ReviewDecisionForm } from "./ReviewDecisionForm";

const ExpiryTamperingReport = lazy(() =>
  import("./ExpiryTamperingReport").then(({ ExpiryTamperingReport: Report }) => ({ default: Report })),
);

export interface ReportLinkCardProps {
  readonly onOpenScan: () => void;
}

function safeSourceUrl(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function RuleFindingCard({ finding }: { readonly finding: AnalysisFinding }) {
  const sourceUrl = safeSourceUrl(finding.source_url);
  return (
    <article className={`report-finding report-finding-${finding.status}`}>
      <div className="report-finding-heading">
        <strong>{finding.title}</strong>
        <span className={`report-status report-status-${finding.status}`}>{finding.status.replaceAll("_", " ")}</span>
      </div>
      {finding.field && <p className="report-field">Label field: {finding.field}</p>}
      <dl className="report-comparison">
        <div>
          <dt>Detected on this panel</dt>
          <dd>{finding.observed_text ? <mark>{finding.observed_text}</mark> : "Not detected in OCR text"}</dd>
        </div>
        {finding.requirement && (
          <div>
            <dt>Rule requirement</dt>
            <dd>{finding.status === "flagged" ? <mark>{finding.requirement}</mark> : finding.requirement}</dd>
          </div>
        )}
      </dl>
      <p className="report-explanation">{finding.explanation}</p>
      {sourceUrl && (
        <a className="report-source-link" href={sourceUrl} rel="noreferrer" target="_blank">
          {finding.authority ?? "Official source"}
          {finding.provision ? ` · ${finding.provision}` : ""}
          <span>{finding.source_title}</span>
        </a>
      )}
      {finding.rule_id && (
        <small className="report-rule-id">
          Rule {finding.rule_id}{finding.version ? ` · version ${finding.version}` : ""}
        </small>
      )}
    </article>
  );
}

export function AnalysisReportDetails({ analysis }: { readonly analysis: AnalysisResult }) {
  const [pdfError, setPdfError] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const ocrText = analysis.ocr.text;

  async function downloadPdf() {
    setPdfBusy(true);
    setPdfError("");
    try {
      const { downloadAnalysisPdf } = await import("../lib/reportPdf");
      downloadAnalysisPdf(analysis);
    } catch (error) {
      setPdfError(error instanceof Error ? error.message : "The PDF report could not be generated.");
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <div className="report-details">
      <div className="report-export-actions">
        <button
          className="button outline-button"
          disabled={pdfBusy}
          onClick={() => void downloadPdf()}
          type="button"
        >
          {pdfBusy ? "Preparing PDF..." : "Download detailed PDF report"}
        </button>
        {pdfError && <small className="report-error" role="alert">{pdfError}</small>}
      </div>
      <section>
        <h3>Rule checks and review findings</h3>
        <p className="report-review-note">
          {analysis.review_required
            ? "Human review is required before treating this as a compliance decision."
            : "Checks used only approved, source-linked rules."}
        </p>
        <div className="report-findings">
          {analysis.findings.map((finding, index) => (
            <RuleFindingCard key={`${finding.rule_id ?? finding.kind}-${index}`} finding={finding} />
          ))}
        </div>
      </section>
      {analysis.expiry_tampering && (
        <Suspense fallback={<p className="report-review-note">Loading expiry-date analysis…</p>}>
          <ExpiryTamperingReport analysis={analysis.expiry_tampering} />
        </Suspense>
      )}
      {analysis.fields.length > 0 && (
        <section>
          <h3>OCR candidate fields</h3>
          <dl className="report-fields">
            {analysis.fields.map((field) => (
              <div key={`${field.rule_id}-${field.name}`}>
                <dt>{field.name}</dt>
                <dd><mark>{field.value}</mark></dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {analysis.source_references.length > 0 && (
        <details className="report-source-catalog">
          <summary>Official source catalogue · references are not active rules unless cited above</summary>
          <ul>
            {analysis.source_references.map((source, index) => {
              const sourceUrl = safeSourceUrl(source.source_url);
              return (
                <li key={`${source.title}-${index}`}>
                  {sourceUrl
                    ? <a href={sourceUrl} rel="noreferrer" target="_blank">{source.title}</a>
                    : <span>{source.title}</span>}
                  <small>{source.authority} · {(source.status ?? "status unknown").replaceAll("_", " ")}</small>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      <details className="report-ocr">
        <summary>Full OCR text · {analysis.ocr.status}</summary>
        <pre>{ocrText || "No text was returned by OCR."}</pre>
        <small>OCR word-box localization: {analysis.ocr.word_boxes_status ?? "not recorded"}</small>
        {analysis.ocr.error && <small className="report-error">{analysis.ocr.error}</small>}
        {analysis.ocr.word_boxes_error && <small className="report-error">{analysis.ocr.word_boxes_error}</small>}
        <small>OCR is candidate evidence. Confirm it against the original package image.</small>
      </details>
    </div>
  );
}

function SharedReportDetails({
  report,
  onReviewSaved,
}: {
  readonly report: SharedReport;
  readonly onReviewSaved: (decision: HumanReviewDecision, notes: string) => void;
}) {
  return report.analysis
    ? (
      <>
        <AnalysisReportDetails analysis={report.analysis} />
        {report.reviewStatus === "pending" && (
          <ReviewDecisionForm
            idPrefix={`report-${report.code}`}
            onSave={async (decision, notes) => {
              await saveSharedReportReview(report.code, decision, notes);
            }}
            onSaved={onReviewSaved}
          />
        )}
        {report.reviewStatus === "completed" && (
          <p className="review-message">
            Manual review recorded: {report.reviewDecision?.replaceAll("_", " ")}
            {report.reviewNotes ? ` · ${report.reviewNotes}` : ""}
          </p>
        )}
      </>
    )
    : <p className="report-review-note">This is an older summary-only report; detailed analysis was not saved. {report.ocrText || report.ocrPreview}</p>;
}

export function ReportLinkCard({ onOpenScan }: ReportLinkCardProps) {
  const [code, setCode] = useState("");
  const [report, setReport] = useState<SharedReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (code.trim().length !== 6 && code.trim().length !== 12) {
      setReport(null);
      setError("");
      return undefined;
    }
    let active = true;
    setError("");
    void lookupSharedReport(code.trim())
      .then((nextReport) => {
        if (active) setReport(nextReport);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not look up this report.");
      });
    return () => {
      active = false;
    };
  }, [code]);

  return (
    <section className="panel-card report-link-card">
      <div className="section-heading">
        <div><p className="eyebrow">Phone report bridge</p><h2>Bring in a mobile analysis</h2></div>
        <Icon name="compare" size={18} />
      </div>
      <p>Open <b>?mode=phone</b> on your phone. After analysis, enter the 12-character report code here.</p>
      <div className="report-code-input">
        <input aria-label="Phone report code" maxLength={12} onChange={(event) => setCode(event.target.value)} placeholder="e.g. 7K2P9Q3R5M8N" value={code} />
        <span>LOOKUP</span>
      </div>
      {error && <small className="report-error">{error}</small>}
      {report ? (
        <div className="shared-report">
          <div className="report-summary">
            <span className="live-pill"><i /> Report synced</span>
            <strong>{report.panel} · {report.status.replaceAll("_", " ")}</strong>
            <small>Submitted by {report.displayName}</small>
            <small>Image quality: {report.qualityStatus.replaceAll("_", " ")} · OCR: {report.ocrStatus}</small>
            {report.qualityIssues.map((issue) => <small className="report-action" key={issue}>{issue}</small>)}
          </div>
          <SharedReportDetails
            report={report}
            onReviewSaved={(decision, notes) => {
              setReport({
                ...report,
                reviewStatus: "completed",
                reviewDecision: decision,
                reviewNotes: notes,
              });
            }}
          />
        </div>
      ) : (
        <button className="text-button" onClick={onOpenScan} type="button">Start a desktop scan instead <Icon name="chevron" size={14} /></button>
      )}
    </section>
  );
}
