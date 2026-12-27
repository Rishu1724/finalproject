import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./Icon";
import {
  addScanHistorySummary,
  addScanStage,
  analyseScanWithBackend,
  compressImageForUpload,
  createScanSession,
  getScanHistorySummary,
  loadDisplayName,
  saveScanAnalysis,
  warmUpAnalysisApi,
  type AnalysisResult,
  type ScanRecord,
} from "../lib/scanStore";
import { AnalysisReportDetails } from "./ReportLinkCard";

export interface ScanDialogProps {
  readonly onClose: () => void;
  readonly onScanSaved: (scan: ScanRecord) => void;
}

export function ScanDialog({ onClose, onScanSaved }: ScanDialogProps) {
  const [displayName, setDisplayName] = useState(
    () => window.localStorage.getItem("metricheck_display_name") ?? "",
  );
  const [panel, setPanel] = useState("Front panel");
  const [productReferenceId, setProductReferenceId] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [status, setStatus] = useState("");
  const [profileLoadError, setProfileLoadError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null);
  const displayNameEdited = useRef(false);
  const imagePreviewUrl = useMemo(
    () => image ? URL.createObjectURL(image) : null,
    [image],
  );

  useEffect(() => {
    warmUpAnalysisApi();
  }, []);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    };
  }, [imagePreviewUrl]);

  useEffect(() => {
    let cancelled = false;
    void loadDisplayName()
      .then((savedName) => {
        if (!cancelled && !displayNameEdited.current && savedName) setDisplayName(savedName);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setProfileLoadError(error instanceof Error ? error.message : "Could not load the saved profile name.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function analyse() {
    if (!image) return;
    const normalizedDisplayName = displayName.trim();
    if (normalizedDisplayName.length < 2) {
      setStatus("Enter your name before uploading a scan.");
      return;
    }
    window.localStorage.setItem("metricheck_display_name", normalizedDisplayName);
    setIsSubmitting(true);
    setStatus("Optimizing photo for fast upload...");
    try {
      const [uploadFile, priorScanHistory] = await Promise.all([
        compressImageForUpload(image),
        getScanHistorySummary(),
      ]);
      setStatus("Uploading photo and running OCR analysis...");
      const [scan, rawAnalysis] = await Promise.all([
        createScanSession(uploadFile, panel),
        analyseScanWithBackend(uploadFile, panel, productReferenceId),
      ]);
      const analysis = addScanHistorySummary(rawAnalysis, priorScanHistory);
      setAnalysisResult(analysis);
      await saveScanAnalysis(scan.id, analysis);
      const nextStage = analysis.quality.status === "needs_retake" || analysis.review_required
        ? "action_needed"
        : "reconciling_evidence";
      onScanSaved({
        id: scan.id,
        panel,
        status: nextStage,
        analysisStatus: analysis.status,
        reviewStatus: analysis.review_required ? "pending" : "not_required",
        reviewDecision: null,
        reviewNotes: "",
        displayName: window.localStorage.getItem("metricheck_display_name")?.trim() ?? "",
        analysis,
        createdAt: analysis.captured_at,
      });
      await addScanStage(
        scan.id,
        nextStage,
        analysis.findings[0]?.explanation ?? `Analysis status: ${analysis.status}.`,
      );
      setStatus(
        analysis.ocr.status !== "completed"
          ? `Scan saved, but OCR status is "${analysis.ocr.status}". Check the analysis API health before relying on extracted text.`
          : `${analysis.product_assessment?.label ?? "Scan analyzed"} — see the report for the date reading and previous case counts.`,
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "The scan could not be saved.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="dialog-backdrop" role="presentation">
      <section className="scan-dialog" role="dialog" aria-modal="true" aria-labelledby="scan-title">
        <button className="icon-button dialog-close" onClick={onClose} type="button" aria-label="Close scan dialog"><Icon name="x" /></button>
        <div className="dialog-kicker"><Icon name="camera" size={14} /> PHONE SCAN / INDIA</div>
        <h2 id="scan-title">Start a new product scan</h2>
        <p className="dialog-copy">Capture each label panel clearly. MetriCheck checks evidence quality before it applies approved government rules.</p>
        <div className="dialog-phone-hint">
          <span>Scanning from your phone to send reports to your laptop?</span>
          <a href={`${window.location.pathname}?mode=phone`}>Switch to Phone Scanner</a>
        </div>
        <label className="field-label reference-id-label" htmlFor="scan-display-name">Your name (required)</label>
        <input
          autoComplete="name"
          className="reference-id-input"
          id="scan-display-name"
          maxLength={120}
          onChange={(event) => {
            displayNameEdited.current = true;
            setDisplayName(event.target.value);
          }}
          placeholder="Enter your name"
          required
          type="text"
          value={displayName}
        />
        <small className="reference-id-help">Saved with your scan so the dashboard can identify who submitted it.</small>
        {profileLoadError && <small className="report-error" role="status">{profileLoadError}</small>}
        <label className="field-label" htmlFor="panel">Panel being captured</label>
        <select id="panel" value={panel} onChange={(event) => setPanel(event.target.value)}>
          <option>Front panel</option>
          <option>Back panel</option>
          <option>Ingredients and nutrition</option>
          <option>Side or bottom panel</option>
        </select>
        <label className="field-label reference-id-label" htmlFor="product-reference-id">Verified product reference ID (optional)</label>
        <input
          className="reference-id-input"
          id="product-reference-id"
          maxLength={120}
          onChange={(event) => setProductReferenceId(event.target.value)}
          placeholder="Enter a catalog ID, if provided"
          value={productReferenceId}
        />
        <small className="reference-id-help">Used only when a human-verified reference image is configured on the analysis server.</small>
        <label className="mobile-drop">
          <Icon name="camera" size={25} />
          <strong>{image?.name || "Take a photo or choose an image"}</strong>
          <span>Keep the label flat, bright, and inside the frame.</span>
          <input accept="image/*" capture="environment" onChange={(event) => setImage(event.target.files?.[0] ?? null)} type="file" />
        </label>
        <div className="quality-note"><Icon name="shield" size={16} /><span>Unreadable evidence becomes <b>Needs human review</b>, never an automatic violation.</span></div>
        {status && <p className="dialog-status">{status}</p>}
        <button className="button primary-button" disabled={!image || isSubmitting || analysisResult !== null} onClick={analyse} type="button"><Icon name="sparkles" size={16} /> {isSubmitting ? "Saving scan..." : analysisResult ? "Analysis saved" : "Analyse evidence"}</button>
        {analysisResult && <AnalysisReportDetails analysis={analysisResult} sourceImageUrl={imagePreviewUrl ?? undefined} />}
      </section>
    </div>
  );
}
