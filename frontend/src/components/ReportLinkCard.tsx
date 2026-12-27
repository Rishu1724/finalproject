import { lazy, Suspense, useEffect, useState, type FormEvent } from "react";
import { Icon } from "./Icon";
import {
  AnalysisFinding,
  AnalysisResult,
  HumanReviewDecision,
  SharedReport,
  createScanPairing,
  getMyScanPairing,
  getProductAssessment,
  lookupSharedReport,
  revokeScanPairing,
  saveSharedReportReview,
  subscribeToPairedReports,
  type ScanPairing,
} from "../lib/scanStore";
import { ReviewDecisionForm } from "./ReviewDecisionForm";

const ExpiryTamperingReport = lazy(() =>
  import("./ExpiryTamperingReport").then(({ ExpiryTamperingReport: Report }) => ({ default: Report })),
);

export interface ReportLinkCardProps {
  readonly onOpenScan: () => void;
  readonly pairing?: ScanPairing | null;
  readonly pairedReports?: SharedReport[];
  readonly pairingError?: string;
  readonly pairingBusy?: boolean;
  readonly onStartPairing?: () => Promise<void>;
  readonly onEndPairing?: () => Promise<void>;
  readonly onPairedReportReviewed?: (reportId: string, decision: HumanReviewDecision, notes: string) => void;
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

export function AnalysisReportDetails({
  analysis,
  sourceImageUrl,
  sourceImageError,
}: {
  readonly analysis: AnalysisResult;
  readonly sourceImageUrl?: string;
  readonly sourceImageError?: string;
}) {
  const [pdfError, setPdfError] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const ocrText = analysis.ocr.text;
  const assessment = getProductAssessment(analysis);
  const history = analysis.scan_history_summary;

  async function downloadPdf() {
    setPdfBusy(true);
    setPdfError("");
    try {
      const { downloadAnalysisPdf } = await import("../lib/reportPdf");
      await downloadAnalysisPdf(analysis, sourceImageUrl);
    } catch (error) {
      setPdfError(error instanceof Error ? error.message : "The PDF report could not be generated.");
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <div className="report-details">
      <section className={`product-assessment product-assessment-${assessment.status}`}>
        <p className="eyebrow">Automated screening conclusion</p>
        <h3>{assessment.label}</h3>
        <p>{assessment.explanation}</p>
        <div className="product-assessment-date">
          <strong>OCR date:</strong>{" "}
          {analysis.expiry_tampering?.expiry_date_detected ?? "No expiry date confidently localized"}
          {" · "}
          <strong>Date check:</strong>{" "}
          {analysis.expiry_tampering?.expiry_assessment?.status.replaceAll("_", " ")
            ?? "Not available"}
        </div>
        {history ? (
          <div className="scan-history-summary">
            <strong>
              Previous similar cases: {history.similarOutcomeCount}
              {" "}({assessment.label.toLowerCase()})
            </strong>
            <span>
              From {history.priorScanCount} earlier analyzed scan(s) in this account:
              {" "}{history.expiredCount} appeared expired,
              {" "}{history.possibleTamperingCount} had possible print tampering,
              {" "}{history.passedCount} passed approved checks, and
              {" "}{history.humanReviewCount} needed human review.
            </span>
            <small>
              Counts are from this Supabase account as of {new Date(history.asOf).toLocaleString()}.
              Similar means the same screening outcome, not the same product. Categories can overlap and are not confirmed incidents or counterfeit findings.
            </small>
          </div>
        ) : (
          <small className="report-review-note">
            {analysis.scan_history_error
              ? `Historical case counts are unavailable: ${analysis.scan_history_error}`
              : "Historical case counts were not saved with this older report."}
          </small>
        )}
      </section>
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
      {sourceImageUrl && (
        <figure className="report-source-photo">
          <figcaption>Original captured package photo · evidence used for OCR</figcaption>
          <img src={sourceImageUrl} alt="Original product package photo analyzed by OCR" />
          <small>Compare the extracted text with this original image; OCR text is a candidate reading, not independent proof.</small>
        </figure>
      )}
      {!sourceImageUrl && (
        <p className="report-review-note">
          {sourceImageError
            ?? "The original captured photo is not available from this report link. Open the authenticated scan history or the paired laptop report to view it."}
        </p>
      )}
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
          <p className="report-review-note">
            Values are extracted from the scanned text and may contain OCR errors. Verify them against the original photo.
          </p>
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
      <details className="report-ocr" open>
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
        <AnalysisReportDetails
          analysis={report.analysis}
          sourceImageUrl={report.imageUrl}
          sourceImageError={report.imageError}
        />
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
    : (
      <>
        <p className="report-review-note">
          This is an older report; its structured analysis was not saved, so no
          rule findings can be reconstructed from this record.
        </p>
        <details className="report-ocr" open>
          <summary>OCR text · {report.ocrStatus}</summary>
          <pre>{report.ocrText || report.ocrPreview || "No OCR text was stored."}</pre>
          <small>OCR is candidate evidence. Confirm it against the original package image.</small>
        </details>
      </>
    );
}

export function ReportLinkCard({
  onOpenScan,
  pairing: controlledPairing,
  pairedReports: controlledReports,
  pairingError: controlledError,
  pairingBusy: controlledBusy,
  onStartPairing,
  onEndPairing,
  onPairedReportReviewed,
}: ReportLinkCardProps) {
  const isControlled = onStartPairing !== undefined;
  const [code, setCode] = useState("");
  const [report, setReport] = useState<SharedReport | null>(null);
  const [error, setError] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const [localPairing, setLocalPairing] = useState<ScanPairing | null>(null);
  const [localPairedReports, setLocalPairedReports] = useState<SharedReport[]>([]);
  const [localPairingBusy, setLocalPairingBusy] = useState(false);
  const [localPairingError, setLocalPairingError] = useState("");
  const [copiedTarget, setCopiedTarget] = useState<"" | "code" | "link">("");

  const pairing = isControlled ? (controlledPairing ?? null) : localPairing;
  const pairedReports = isControlled ? (controlledReports ?? []) : localPairedReports;
  const pairingBusy = isControlled ? Boolean(controlledBusy) : localPairingBusy;
  const pairingError = isControlled ? (controlledError ?? "") : localPairingError;

  const phoneScannerUrl = pairing
    ? `${window.location.origin}${window.location.pathname}?mode=phone&pair=${encodeURIComponent(pairing.code)}`
    : "";

  async function copyText(text: string, target: "code" | "link") {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget(""), 2000);
    } catch {
      if (!isControlled) {
        setLocalPairingError("Could not copy automatically. Select and copy the text manually.");
      }
    }
  }

  useEffect(() => {
    if (isControlled) return undefined;
    let cancelled = false;
    void getMyScanPairing()
      .then((activePairing) => {
        if (cancelled) return;
        if (activePairing) {
          localStorage.setItem("metricheck_scan_pairing_code", activePairing.code);
          setLocalPairing(activePairing);
        } else {
          localStorage.removeItem("metricheck_scan_pairing_code");
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setLocalPairingError(reason instanceof Error ? reason.message : "Could not restore the device pairing.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isControlled]);

  const pairingCode = pairing?.code ?? "";
  const pairingId = pairing?.pairingId ?? "";

  useEffect(() => {
    if (isControlled || !pairingCode || !pairingId) return undefined;
    return subscribeToPairedReports(
      pairingCode,
      setLocalPairedReports,
      (reason) => {
        setLocalPairingError(reason.message);
        if (reason.message.includes("pairing was disconnected")) {
          localStorage.removeItem("metricheck_scan_pairing_code");
          setLocalPairedReports([]);
          setLocalPairing(null);
        }
      },
      (updatedPairing) => {
        setLocalPairing((current) => {
          if (!updatedPairing) return null;
          if (
            current
            && current.pairingId === updatedPairing.pairingId
            && current.code === updatedPairing.code
            && current.expiresAt === updatedPairing.expiresAt
            && current.phoneConnected === updatedPairing.phoneConnected
          ) {
            return current;
          }
          return updatedPairing;
        });
      },
    );
  }, [isControlled, pairingCode, pairingId]);

  async function startPairing() {
    if (onStartPairing) {
      await onStartPairing();
      return;
    }
    setLocalPairingBusy(true);
    setLocalPairingError("");
    try {
      const nextPairing = await createScanPairing();
      localStorage.setItem("metricheck_scan_pairing_code", nextPairing.code);
      setLocalPairedReports([]);
      setLocalPairing(nextPairing);
    } catch (reason) {
      setLocalPairingError(reason instanceof Error ? reason.message : "Could not create a device pairing.");
    } finally {
      setLocalPairingBusy(false);
    }
  }

  async function endPairing() {
    if (onEndPairing) {
      await onEndPairing();
      return;
    }
    if (!pairing) return;
    setLocalPairingBusy(true);
    setLocalPairingError("");
    try {
      await revokeScanPairing(pairing.code);
      localStorage.removeItem("metricheck_scan_pairing_code");
      setLocalPairing(null);
      setLocalPairedReports([]);
    } catch (reason) {
      setLocalPairingError(reason instanceof Error ? reason.message : "Could not end the device pairing.");
    } finally {
      setLocalPairingBusy(false);
    }
  }

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedCode = code.trim().toUpperCase();
    if (normalizedCode.length !== 6 && normalizedCode.length !== 12) {
      setError("Enter the 6- or 12-character code shown on the phone.");
      return;
    }
    setLookupBusy(true);
    setReport(null);
    setError("");
    try {
      const nextReport = await lookupSharedReport(normalizedCode);
      if (nextReport) {
        setReport(nextReport);
      } else {
        setError("No report was found for that code. Check the code and try again.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not look up this report.");
    } finally {
      setLookupBusy(false);
    }
  }

  return (
    <section className="panel-card report-link-card">
      <div className="section-heading">
        <div><p className="eyebrow">Phone report bridge</p><h2>Permanent phone login</h2></div>
        <Icon name="compare" size={18} />
      </div>
      <p>This laptop's unique code is its phone login. Enter it on the phone; it connects automatically and future reports, photos, and reviews sync here until disconnected.</p>
      {pairing ? (
        <div className="pairing-code-panel">
          <span>
            PERMANENT PHONE PAIRING · {pairing.phoneConnected ? "PHONE CONNECTED" : "WAITING FOR PHONE"}
            {pairing.expiresAt ? ` · EXPIRES ${new Date(pairing.expiresAt).toLocaleString()}` : ""}
          </span>
          <strong>{pairing.code}</strong>
          <div className="pairing-actions">
            <button className="button outline-button" onClick={() => void copyText(pairing.code, "code")} type="button">
              {copiedTarget === "code" ? "Code copied" : "Copy code"}
            </button>
            <button className="button primary-button" onClick={() => void copyText(phoneScannerUrl, "link")} type="button">
              {copiedTarget === "link" ? "Phone link copied" : "Copy phone scanner link"}
            </button>
            <a className="button outline-button" href={phoneScannerUrl}>
              Open phone scanner
            </a>
          </div>
          <div className="pairing-link-box">
            <small>Open this link on your phone (it opens Phone Scanner and connects to this laptop automatically):</small>
            <code>{phoneScannerUrl}</code>
          </div>
          <button className="text-button" disabled={pairingBusy} onClick={() => void endPairing()} type="button">
            {pairingBusy ? "Ending session…" : "End phone session"}
          </button>
        </div>
      ) : (
        <button className="button outline-button" disabled={pairingBusy} onClick={() => void startPairing()} type="button">
          {pairingBusy ? "Creating code…" : "Create permanent phone pairing"}
        </button>
      )}
      {pairingError && <small className="report-error" role="alert">{pairingError}</small>}
      {pairing && (
        <div className="paired-reports">
          <h3>Phone scans · {pairedReports.length}</h3>
          {pairedReports.length === 0
            ? (
              <p>
                {pairing.phoneConnected
                  ? "Connected. New phone scans will appear here automatically."
                  : "Waiting for your phone to connect. Open the phone scanner link above on your phone — once connected, new scans will appear here automatically."}
              </p>
            )
            : pairedReports.map((pairedReport) => (
              <div className="shared-report" key={pairedReport.id}>
                <div className="report-summary">
                  <span className="live-pill"><i /> Phone report synced</span>
                  <strong>{pairedReport.panel} · {pairedReport.status.replaceAll("_", " ")}</strong>
                  <small>Submitted by {pairedReport.displayName}</small>
                  <small>Image quality: {pairedReport.qualityStatus.replaceAll("_", " ")} · OCR: {pairedReport.ocrStatus}</small>
                  {pairedReport.qualityIssues.map((issue) => <small className="report-action" key={issue}>{issue}</small>)}
                  <small>Report code: {pairedReport.code}</small>
                </div>
                <SharedReportDetails
                  report={pairedReport}
                  onReviewSaved={(decision, notes) => {
                    if (onPairedReportReviewed) {
                      onPairedReportReviewed(pairedReport.id, decision, notes);
                      return;
                    }
                    setLocalPairedReports((current) => current.map((item) => item.id === pairedReport.id
                      ? { ...item, reviewStatus: "completed", reviewDecision: decision, reviewNotes: notes }
                      : item));
                  }}
                />
              </div>
            ))}
        </div>
      )}
      <details className="legacy-report-lookup">
        <summary>Look up an older individual report code</summary>
      <form className="report-code-input" onSubmit={(event) => void lookup(event)}>
        <input
          aria-label="Phone report code"
          autoCapitalize="characters"
          autoComplete="off"
          maxLength={12}
          onChange={(event) => setCode(event.target.value.replace(/\s/g, "").toUpperCase())}
          placeholder="Enter the code from your phone"
          value={code}
        />
        <button disabled={lookupBusy || (code.length !== 6 && code.length !== 12)} type="submit">
          {lookupBusy ? "LOOKING UP…" : "LOOK UP"}
        </button>
      </form>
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
      </details>
    </section>
  );
}
