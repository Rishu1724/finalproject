import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Icon } from "./Icon";
import { AnalysisReportDetails } from "./ReportLinkCard";
import { ReviewDecisionForm } from "./ReviewDecisionForm";
import {
  connectPhoneToScanPairing,
  disconnectPhoneFromScanPairing,
  loadDisplayName,
  publishSharedReport,
  resolveScanPairing,
  saveSharedReportReview,
  warmUpAnalysisApi,
  type AnalysisResult,
} from "../lib/scanStore";

export interface PhoneScanAppProps {
  readonly onDesktopView: () => void;
}

export function PhoneScanApp({ onDesktopView }: PhoneScanAppProps) {
  const initialPairFromUrl = useMemo(() => {
    const raw = new URLSearchParams(window.location.search).get("pair")?.trim().toUpperCase() ?? "";
    return /^[A-HJ-NP-Z2-9]{12}$/.test(raw) ? raw : "";
  }, []);
  const [image, setImage] = useState<File | null>(null);
  const [panel, setPanel] = useState("Front panel");
  const [productReferenceId, setProductReferenceId] = useState("");
  const [reportCode, setReportCode] = useState("");
  const [pairingCode, setPairingCode] = useState(
    () => initialPairFromUrl || localStorage.getItem("metricheck_phone_pairing_code") || "",
  );
  const [pairingConnected, setPairingConnected] = useState(false);
  const [pairingStatus, setPairingStatus] = useState(() => {
    if (initialPairFromUrl) return "Connecting to your laptop automatically...";
    return localStorage.getItem("metricheck_phone_pairing_code")
      ? "Checking the saved laptop session..."
      : "";
  });
  const [pairingBusy, setPairingBusy] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null);
  const [reviewComplete, setReviewComplete] = useState(false);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [displayName, setDisplayName] = useState(() => localStorage.getItem("metricheck_display_name") ?? "");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const displayNameEdited = useRef(false);
  const autoConnectCode = useRef("");
  const [profileLoadError, setProfileLoadError] = useState("");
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

  useEffect(() => {
    const normalizedCode = pairingCode.trim().toUpperCase();
    if (
      normalizedCode.length !== 12
      || pairingConnected
      || pairingBusy
      || localStorage.getItem("metricheck_phone_pairing_code") === normalizedCode
      || autoConnectCode.current === normalizedCode
    ) return;
    const timeout = window.setTimeout(() => {
      autoConnectCode.current = normalizedCode;
      void connectToLaptop();
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [pairingCode, pairingConnected, pairingBusy]);

  useEffect(() => {
    if (initialPairFromUrl && localStorage.getItem("metricheck_phone_pairing_code") !== initialPairFromUrl) {
      localStorage.removeItem("metricheck_phone_pairing_code");
      return;
    }
    const savedCode = localStorage.getItem("metricheck_phone_pairing_code");
    if (!savedCode) return;
    let cancelled = false;
    void resolveScanPairing(savedCode)
      .then((pairing) => {
        if (cancelled) return;
        setPairingConnected(Boolean(pairing));
        setPairingStatus(pairing
          ? "Permanently connected to this laptop. Scans will sync until either device disconnects."
          : "The saved laptop pairing was disconnected. Enter a new code to pair again.");
        if (!pairing) localStorage.removeItem("metricheck_phone_pairing_code");
      })
      .catch((error: unknown) => {
        if (!cancelled) setPairingStatus(error instanceof Error ? error.message : "Could not check the saved laptop pairing.");
      });
    return () => {
      cancelled = true;
    };
  }, [initialPairFromUrl]);

  async function connectToLaptop() {
    const normalizedCode = pairingCode.trim().toUpperCase();
    if (normalizedCode.length !== 12) {
      setPairingConnected(false);
      setPairingStatus("Enter the 12-character code shown on the laptop dashboard.");
      return;
    }
    autoConnectCode.current = normalizedCode;
    setPairingBusy(true);
    setPairingStatus("Checking the pairing code...");
    try {
      const pairing = await connectPhoneToScanPairing(normalizedCode);
      if (!pairing) {
        setPairingConnected(false);
        setPairingStatus("The laptop pairing could not be confirmed. Check the code and try again.");
        return;
      }
      localStorage.setItem("metricheck_phone_pairing_code", pairing.code);
      setPairingCode(pairing.code);
      setPairingConnected(true);
      setPairingStatus("Permanently connected to this laptop. Scans will sync until either device disconnects.");
    } catch (error) {
      setPairingConnected(false);
      setPairingStatus(error instanceof Error ? error.message : "Could not connect to the laptop.");
    } finally {
      setPairingBusy(false);
    }
  }

  async function disconnectFromLaptop() {
    setPairingBusy(true);
    try {
      await disconnectPhoneFromScanPairing(pairingCode);
      localStorage.removeItem("metricheck_phone_pairing_code");
      const currentUrl = new URL(window.location.href);
      if (currentUrl.searchParams.has("pair")) {
        currentUrl.searchParams.delete("pair");
        window.history.replaceState({}, "", currentUrl.toString());
      }
      setPairingCode("");
      setPairingConnected(false);
      setPairingStatus("Phone disconnected from the laptop. Pairing again requires a new code.");
    } catch (error) {
      setPairingStatus(error instanceof Error ? error.message : "Could not disconnect from the laptop.");
    } finally {
      setPairingBusy(false);
    }
  }

  function choosePhoto() {
    fileInputRef.current?.click();
  }

  function handlePhoto(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0] ?? null;
    if (selected) warmUpAnalysisApi();
    setImage(selected);
    setReportCode("");
    setAnalysisResult(null);
    setReviewComplete(false);
    setStatus(selected ? "Photo captured. Review it, then create the analysis report." : "");
  }

  async function publish() {
    if (!image) return;
    if (displayName.trim().length < 2) {
      setStatus("Enter your real name before creating the report.");
      return;
    }
    if (pairingCode.trim() && !pairingConnected) {
      setStatus("Reconnect to the laptop or clear the pairing code before scanning.");
      return;
    }
    localStorage.setItem("metricheck_display_name", displayName.trim());
    setBusy(true);
    setStatus("Uploading and preparing your report...");
    try {
      const report = await publishSharedReport(
        image,
        panel,
        productReferenceId,
        pairingConnected ? pairingCode : "",
        (progressMessage) => setStatus(progressMessage),
      );
      setReportCode(report.code);
      setAnalysisResult(report.analysis);
      if (report.analysis.ocr.status !== "completed") {
        setStatus(
          `Report saved, but OCR status is "${report.analysis.ocr.status}". Check the analysis API health before relying on extracted text.`,
        );
      } else if (report.stageWarning) {
        setStatus(`Report is ready, but the scan timeline needs attention: ${report.stageWarning}`);
      } else {
        const similarCount = report.analysis.scan_history_summary?.similarOutcomeCount;
        setStatus(
          `${report.analysis.product_assessment?.label ?? "Analysis complete"}. `
          + (similarCount === undefined
            ? "Past case counts are unavailable; see the report for the reason."
            : `${similarCount} similar prior case(s) found in this account.`),
        );
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "The report could not be created.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="phone-workspace">
      <header className="phone-header">
        <div className="brand"><span className="brand-mark"><Icon name="shield" size={18} /></span><span>Metri<span>Check</span> <small>AI</small></span></div>
        <button className="phone-desktop-link" onClick={onDesktopView} type="button">Laptop dashboard</button>
      </header>
      <section className="phone-hero">
        <p className="eyebrow">MOBILE EVIDENCE CAPTURE</p>
        <h1>Scan a food label<br /><span>with confidence.</span></h1>
        <p>Capture one clear panel. We read candidate text and securely show the original photo and full report on your paired laptop.</p>
      </section>
      <section className="phone-card">
        <div className="phone-pairing">
          {pairingConnected && (
            <div className="phone-paired-banner" role="status">
              <span className="live-pill"><i /> Laptop connected</span>
              <strong>Paired to {pairingCode}</strong>
              <small>Every scan you submit here automatically syncs its photo and report to your laptop.</small>
            </div>
          )}
          <label className="field-label" htmlFor="phone-pairing-code">Laptop login code</label>
          <div className="phone-pairing-controls">
            <input
              autoCapitalize="characters"
              autoComplete="off"
              className="phone-name-input"
              id="phone-pairing-code"
              maxLength={12}
              onChange={(event) => {
                const nextCode = event.target.value.replace(/\s/g, "").toUpperCase();
                if (nextCode !== pairingCode) autoConnectCode.current = "";
                setPairingCode(nextCode);
                setPairingConnected(false);
                setPairingStatus(
                  nextCode
                    ? "Code changed. Connect again to share scans with the laptop."
                    : "",
                );
                localStorage.removeItem("metricheck_phone_pairing_code");
              }}
              placeholder="Enter laptop code to connect automatically"
              value={pairingCode}
            />
            {pairingConnected
              ? <button className="button outline-button" disabled={pairingBusy} onClick={() => void disconnectFromLaptop()} type="button">{pairingBusy ? "Disconnecting…" : "Disconnect"}</button>
              : <button className="button outline-button" disabled={pairingBusy || pairingCode.length !== 12} onClick={() => void connectToLaptop()} type="button">{pairingBusy ? "Connecting…" : "Connect"}</button>}
          </div>
          <small className={pairingConnected ? "phone-pairing-success" : "phone-field-help"} role="status">
            {pairingStatus || "Finish entering the 12-character code and this phone connects automatically. The link stays until either device disconnects."}
          </small>
        </div>
        <label className="field-label" htmlFor="phone-name">Your name</label>
        <input
          autoComplete="name"
          className="phone-name-input"
          id="phone-name"
          maxLength={120}
          onChange={(event) => {
            displayNameEdited.current = true;
            setDisplayName(event.target.value);
          }}
          placeholder="Enter your real name"
          required
          value={displayName}
        />
        <small className="phone-field-help">Saved with your scan record so reports have a clear owner.</small>
        {profileLoadError && <small className="report-error" role="status">{profileLoadError}</small>}
        <label className="field-label" htmlFor="phone-panel">What are you capturing?</label>
        <select id="phone-panel" value={panel} onChange={(event) => setPanel(event.target.value)}>
          <option>Front panel</option>
          <option>Back panel</option>
          <option>Ingredients and nutrition</option>
          <option>Side or bottom panel</option>
        </select>
        <label className="field-label" htmlFor="phone-reference-id">Verified product reference ID (optional)</label>
        <input
          className="phone-name-input"
          id="phone-reference-id"
          maxLength={120}
          onChange={(event) => setProductReferenceId(event.target.value)}
          placeholder="Enter a catalog ID, if provided"
          value={productReferenceId}
        />
        <small className="phone-field-help">Only matches a human-verified image configured on the analysis server.</small>
        <div className="phone-capture">
          <Icon name="camera" size={30} />
          <strong>{image ? image.name : "Take a label photo"}</strong>
          <span>Use bright, even light and keep all text inside the frame.</span>
          {imagePreviewUrl && <img className="phone-preview" src={imagePreviewUrl} alt="Selected package label" />}
          <button className="button outline-button capture-button" onClick={choosePhoto} type="button">
            <Icon name="camera" size={16} /> {image ? "Retake photo" : "Open camera"}
          </button>
          <input ref={fileInputRef} accept="image/*" capture="environment" onChange={handlePhoto} type="file" />
          <small>Camera unavailable? The button also lets you choose a photo from your gallery.</small>
        </div>
        <button className="button primary-button phone-submit" disabled={!image || busy} onClick={publish} type="button">
          <Icon name="sparkles" size={16} /> {busy ? "Analysing..." : "Create analysis report"}
        </button>
        {status && <p className="phone-status" role="status">{status}</p>}
        {reportCode && <div className="report-code"><span>REPORT CODE</span><strong>{reportCode}</strong><small>The full report is shown below and can also be opened from the laptop dashboard.</small></div>}
        {analysisResult && <AnalysisReportDetails analysis={analysisResult} sourceImageUrl={imagePreviewUrl ?? undefined} />}
        {reportCode && analysisResult?.review_required && !reviewComplete && (
          <ReviewDecisionForm
            idPrefix={`phone-report-${reportCode}`}
            onSave={async (decision, notes) => {
              await saveSharedReportReview(reportCode, decision, notes);
            }}
            onSaved={() => setReviewComplete(true)}
          />
        )}
        {reviewComplete && <p className="phone-status" role="status">Your review decision and notes were saved with the report.</p>}
      </section>
      <p className="phone-safety"><Icon name="shield" size={14} /> Images stay in private Storage; your account and permanently paired laptop can view the captured photo.</p>
    </main>
  );
}
