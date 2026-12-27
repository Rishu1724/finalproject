import { lazy, Suspense, useEffect, useState } from "react";
import { Icon } from "./components/Icon";
import { navigation, sourceCards } from "./data/dashboardData";
import {
  getProductAssessment,
  type ScanRecord,
  subscribeToUserScans,
} from "./lib/scanStore";

const HumanReviewQueue = lazy(() =>
  import("./components/HumanReviewQueue").then(({ HumanReviewQueue: Queue }) => ({ default: Queue })),
);
const PhoneScanApp = lazy(() =>
  import("./components/PhoneScanApp").then(({ PhoneScanApp: PhoneApp }) => ({ default: PhoneApp })),
);
const ReportLinkCard = lazy(() =>
  import("./components/ReportLinkCard").then(({ ReportLinkCard: ReportCard }) => ({ default: ReportCard })),
);
const AnalysisReportDetails = lazy(() =>
  import("./components/ReportLinkCard").then(({ AnalysisReportDetails: ReportDetails }) => ({ default: ReportDetails })),
);
const ScanDialog = lazy(() =>
  import("./components/ScanDialog").then(({ ScanDialog: Dialog }) => ({ default: Dialog })),
);

function App() {
  const isPhoneMode = new URLSearchParams(window.location.search).get("mode") === "phone";
  const [activePage, setActivePage] = useState("dashboard");
  const [isScanOpen, setIsScanOpen] = useState(false);
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [firebaseError, setFirebaseError] = useState("");

  useEffect(() => {
    if (isPhoneMode) return undefined;
    return subscribeToUserScans(setScans, (error) => setFirebaseError(error.message));
  }, [isPhoneMode]);

  const latestScan = scans[0];
  const latestAssessment = latestScan?.analysis
    ? getProductAssessment(latestScan.analysis)
    : null;
  const passedScans = scans.filter((scan) => scan.analysisStatus === "passed").length;
  const flaggedScans = scans.filter((scan) => scan.analysisStatus === "flagged").length;
  const scansAwaitingReview = scans.filter(
    (scan) => scan.reviewStatus === "pending" || scan.reviewStatus === "in_progress",
  ).length;
  const liveMetrics = [
    { value: scans.length ? String(scans.length) : "—", label: "Products scanned", note: scans.length ? "Stored evidence sessions" : "No scans stored yet" },
    { value: String(passedScans), label: "Passed checks", note: "Approved rules only" },
    { value: String(flaggedScans), label: "Products flagged", note: "Potential failures need review" },
    { value: String(scansAwaitingReview), label: "Awaiting human review", note: "Evidence or rule findings need review" },
  ];

  if (isPhoneMode) {
    return (
      <Suspense fallback={<p className="report-review-note">Loading phone scanner…</p>}>
        <PhoneScanApp onDesktopView={() => { window.location.href = window.location.pathname; }} />
      </Suspense>
    );
  }

  return (
    <div className="dashboard-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark"><Icon name="shield" size={18} /></span><span>Metri<span>Check</span> <small>AI</small></span></div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <button
              className={activePage === item.id ? "nav-item active" : "nav-item"}
              key={item.id}
              onClick={() => setActivePage(item.id)}
              type="button"
            >
              <Icon name={item.icon} size={16} />
              <span>{item.label}</span>
              {item.id === "review" && <em>{scansAwaitingReview}</em>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="workspace-label">WORKSPACE</div>
          <button className="nav-item" type="button"><Icon name="settings" size={16} /><span>Settings</span></button>
          <p>Decision-support tool.<br />Not an official legal authority.</p>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <button className="mobile-menu icon-button" type="button" aria-label="Open menu"><Icon name="menu" /></button>
          <div className="search-box"><Icon name="search" size={16} /><input placeholder="Search scans by product" type="search" /></div>
          <div className="top-actions">
            <button className="icon-button" aria-label="Notifications" type="button"><Icon name="bell" /></button>
            <button className="icon-button" aria-label="Profile" type="button"><Icon name="user" /></button>
          </div>
        </header>
        <main className="dashboard-main">
          <div className="mobile-scanner-banner">
            <div>
              <strong>Using your phone?</strong>
              <span>Switch to Phone Scanner to connect with your laptop and sync photos & reports automatically.</span>
            </div>
            <a className="button primary-button" href={`${window.location.pathname}?mode=phone`}>
              <Icon name="camera" size={14} /> Open Phone Scanner
            </a>
          </div>
          <div className="page-heading">
            <div>
              <p className="eyebrow">METRICHECK WORKSPACE / INDIA</p>
              <h1>{activePage === "dashboard" ? "Dashboard" : navigation.find((item) => item.id === activePage)?.label}</h1>
              <p className="subheading">Your evidence-first packaged-food verification workspace.</p>
            </div>
            <button className="button primary-button" onClick={() => setIsScanOpen(true)} type="button">
              <Icon name="camera" size={15} /> Scan new product
            </button>
          </div>
          {activePage === "dashboard" ? (
            <>
              <section className="metric-grid">
                {liveMetrics.map((metric) => (
                  <article className="metric-card" key={metric.label}>
                    <span className="metric-value">{metric.value}</span>
                    <strong>{metric.label}</strong>
                    <small>{metric.note}</small>
                  </article>
                ))}
              </section>
              {firebaseError && <div className="inline-warning"><Icon name="alert" size={15} /> {firebaseError}</div>}
              <Suspense fallback={<p className="report-review-note">Loading reports…</p>}>
                <ReportLinkCard onOpenScan={() => setIsScanOpen(true)} />
              </Suspense>
              <section className="dashboard-grid">
                <div className="main-column">
                  {latestScan ? (
                    <section className="panel-card live-scan-card">
                      <div className="section-heading">
                        <div><p className="eyebrow">Live evidence session</p><h2>Latest scan: {latestAssessment?.label ?? latestScan.analysisStatus?.replaceAll("_", " ") ?? latestScan.status.replaceAll("_", " ")}</h2></div>
                        <span className="live-pill"><i /> Live</span>
                      </div>
                      <div className="scan-summary">
                        <div className="scan-thumbnail">{latestScan.imageUrl ? <img src={latestScan.imageUrl} alt="Latest captured label panel" /> : <Icon name="camera" size={22} />}</div>
                        <div>
                          <strong>{latestScan.panel}</strong>
                          <p>{latestAssessment?.explanation
                            ?? "Evidence is stored. OCR or rule uncertainty remains a human-review case."}</p>
                          <span className="scan-stage">{latestScan.reviewStatus.replaceAll("_", " ")}</span>
                        </div>
                      </div>
                      <button className="button outline-button" onClick={() => setActivePage("history")} type="button">
                        Open scan history <Icon name="chevron" size={15} />
                      </button>
                      {latestScan.analysis && (
                        <Suspense fallback={<p className="report-review-note">Loading latest scan analysis…</p>}>
                          <AnalysisReportDetails analysis={latestScan.analysis} sourceImageUrl={latestScan.imageUrl} />
                        </Suspense>
                      )}
                    </section>
                  ) : (
                    <section className="panel-card empty-panel">
                      <div className="empty-illustration"><Icon name="camera" size={23} /></div>
                      <div>
                        <p className="eyebrow">Your first evidence session</p>
                        <h2>Start with a clear package panel</h2>
                        <p>Use your phone camera to capture a package panel. We keep findings linked to image evidence.</p>
                        <button className="button outline-button" onClick={() => setIsScanOpen(true)} type="button">Start guided scan <Icon name="chevron" size={15} /></button>
                      </div>
                    </section>
                  )}
                  <section className="panel-card">
                    <div className="section-heading"><div><p className="eyebrow">Impact loop</p><h2>From scan to improvement</h2></div><span className="section-caption">Original workflow</span></div>
                    <div className="impact-steps">
                      <div><span>01</span><strong>Capture</strong><small>Package panel image</small></div>
                      <div><span>02</span><strong>Verify</strong><small>Evidence and approved rules</small></div>
                      <div><span>03</span><strong>Improve</strong><small>Fix, rescan, compare</small></div>
                    </div>
                  </section>
                </div>
                <aside className="right-column">
                  <section className="panel-card source-panel">
                    <div className="section-heading"><div><p className="eyebrow">Rule readiness</p><h2>Government sources</h2></div><Icon name="clipboard" size={18} /></div>
                    {sourceCards.map((source) => (
                      <div className="source-row" key={source.title}>
                        <div className={`source-icon ${source.tone}`}><Icon name="file" size={15} /></div>
                        <div><strong>{source.title}</strong><small>{source.detail}</small><span className={`source-status ${source.tone}`}>{source.status}</span></div>
                      </div>
                    ))}
                    <button className="text-button" onClick={() => setActivePage("rules")} type="button">Open rule management <Icon name="chevron" size={14} /></button>
                  </section>
                  <section className="panel-card principle-card">
                    <div className="principle-icon"><Icon name="sparkles" size={17} /></div>
                    <p className="eyebrow">Core principle</p>
                    <h3>Not detected ≠ not compliant</h3>
                    <p>A blurry photo is an evidence problem. Request a clearer capture before calling a rule failed.</p>
                  </section>
                </aside>
              </section>
            </>
          ) : activePage === "history" ? (
            <section className="scan-history-page">
              <div className="section-heading">
                <div><p className="eyebrow">Stored evidence</p><h2>{scans.length} scan{scans.length === 1 ? "" : "s"}</h2></div>
              </div>
              {scans.length === 0 ? (
                <section className="panel-card review-empty">
                  <h3>No saved scans yet</h3>
                  <p>Successfully saved scans and their OCR analysis will appear here.</p>
                </section>
              ) : (
                <div className="scan-history-list">
                  {scans.map((scan) => (
                    <article className="panel-card scan-history-card" key={scan.id}>
                      <div className="human-review-title">
                        <div>
                          <p className="eyebrow">{scan.panel} · {scan.reviewStatus.replaceAll("_", " ")}</p>
                          <h2>{scan.analysisStatus?.replaceAll("_", " ") ?? scan.status.replaceAll("_", " ")}</h2>
                          <small>Submitted by {scan.displayName} · {scan.createdAt ? new Date(scan.createdAt).toLocaleString() : "time unavailable"}</small>
                        </div>
                        {scan.imageUrl && <a href={scan.imageUrl} rel="noreferrer" target="_blank">Open original image</a>}
                      </div>
                      {scan.analysis ? (
                        <Suspense fallback={<p className="report-review-note">Loading scan analysis…</p>}>
                          <AnalysisReportDetails analysis={scan.analysis} sourceImageUrl={scan.imageUrl} />
                        </Suspense>
                      ) : (
                        <p className="review-message">Analysis details are not stored for this scan. Run a new scan after applying the current Supabase schema.</p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          ) : activePage === "review" ? (
            <Suspense fallback={<p className="report-review-note">Loading human review queue…</p>}>
              <HumanReviewQueue
                scans={scans}
                error={firebaseError}
                onReviewed={(scanId, decision, notes) => {
                  setScans((current) => current.map((scan) => scan.id === scanId
                    ? { ...scan, reviewStatus: "completed", reviewDecision: decision, reviewNotes: notes }
                    : scan));
                }}
              />
            </Suspense>
          ) : (
            <section className="panel-card page-placeholder">
              <div className="empty-illustration"><Icon name={activePage === "scan" ? "camera" : "file"} size={23} /></div>
              <p className="eyebrow">Module ready for the next build step</p>
              <h2>{navigation.find((item) => item.id === activePage)?.label}</h2>
              <p>This module will show real scan records after capture, evidence review, and approved rule execution.</p>
              <button className="button primary-button" onClick={() => setIsScanOpen(true)} type="button"><Icon name="camera" size={15} /> Begin with a scan</button>
            </section>
          )}
        </main>
        <footer><span>MetriCheck AI · Research prototype</span><span>Source-linked · Human-reviewed · India</span></footer>
      </div>
      {isScanOpen && (
        <Suspense fallback={<p className="report-review-note">Loading scan form…</p>}>
          <ScanDialog
            onClose={() => setIsScanOpen(false)}
            onScanSaved={(scan) => {
              setScans((current) => [scan, ...current.filter((existing) => existing.id !== scan.id)]);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
