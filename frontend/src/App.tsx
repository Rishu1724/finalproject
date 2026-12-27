import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Icon } from "./components/Icon";
import { navigation, sourceCards } from "./data/dashboardData";
import {
  createScanPairing,
  getMyScanPairing,
  getProductAssessment,
  revokeScanPairing,
  subscribeToPairedReports,
  subscribeToUserScans,
  type HumanReviewDecision,
  type ScanPairing,
  type ScanRecord,
  type SharedReport,
  type WorkspaceScanItem,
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
const WorkspacePages = lazy(() =>
  import("./components/WorkspacePages").then((mod) => ({
    default: mod.ScanProductPage,
  })),
);
const ComplianceResultsPage = lazy(() =>
  import("./components/WorkspacePages").then(({ ComplianceResultsPage: Page }) => ({ default: Page })),
);
const ListingComparisonPage = lazy(() =>
  import("./components/WorkspacePages").then(({ ListingComparisonPage: Page }) => ({ default: Page })),
);
const ReportsPage = lazy(() =>
  import("./components/WorkspacePages").then(({ ReportsPage: Page }) => ({ default: Page })),
);
const RuleManagementPage = lazy(() =>
  import("./components/WorkspacePages").then(({ RuleManagementPage: Page }) => ({ default: Page })),
);
const SettingsPage = lazy(() =>
  import("./components/WorkspacePages").then(({ SettingsPage: Page }) => ({ default: Page })),
);
const ScanOutcomeBadge = lazy(() =>
  import("./components/WorkspacePages").then(({ ScanOutcomeBadge: Badge }) => ({ default: Badge })),
);

function App() {
  const isPhoneMode = new URLSearchParams(window.location.search).get("mode") === "phone";
  const [activePage, setActivePage] = useState("dashboard");
  const [isScanOpen, setIsScanOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [firebaseError, setFirebaseError] = useState("");
  const [pairing, setPairing] = useState<ScanPairing | null>(null);
  const [pairedReports, setPairedReports] = useState<SharedReport[]>([]);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairingError, setPairingError] = useState("");

  useEffect(() => {
    if (isPhoneMode) return undefined;
    return subscribeToUserScans(setScans, (error) => setFirebaseError(error.message));
  }, [isPhoneMode]);

  useEffect(() => {
    if (isPhoneMode) return undefined;
    let cancelled = false;
    void getMyScanPairing()
      .then((activePairing) => {
        if (cancelled) return;
        if (activePairing) {
          localStorage.setItem("metricheck_scan_pairing_code", activePairing.code);
          setPairing(activePairing);
        } else {
          localStorage.removeItem("metricheck_scan_pairing_code");
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setPairingError(reason instanceof Error ? reason.message : "Could not restore the device pairing.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isPhoneMode]);

  const pairingCode = pairing?.code ?? "";
  const pairingId = pairing?.pairingId ?? "";

  useEffect(() => {
    if (isPhoneMode || !pairingCode || !pairingId) return undefined;
    return subscribeToPairedReports(
      pairingCode,
      setPairedReports,
      (reason) => {
        setPairingError(reason.message);
        if (reason.message.includes("pairing was disconnected")) {
          localStorage.removeItem("metricheck_scan_pairing_code");
          setPairedReports([]);
          setPairing(null);
        }
      },
      (updatedPairing) => {
        setPairing((current) => {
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
  }, [isPhoneMode, pairingCode, pairingId]);

  async function startPairing() {
    setPairingBusy(true);
    setPairingError("");
    try {
      const nextPairing = await createScanPairing();
      localStorage.setItem("metricheck_scan_pairing_code", nextPairing.code);
      setPairedReports([]);
      setPairing(nextPairing);
    } catch (reason) {
      setPairingError(reason instanceof Error ? reason.message : "Could not create a device pairing.");
    } finally {
      setPairingBusy(false);
    }
  }

  async function endPairing() {
    if (!pairing) return;
    setPairingBusy(true);
    setPairingError("");
    try {
      await revokeScanPairing(pairing.code);
      localStorage.removeItem("metricheck_scan_pairing_code");
      setPairing(null);
      setPairedReports([]);
    } catch (reason) {
      setPairingError(reason instanceof Error ? reason.message : "Could not end the device pairing.");
    } finally {
      setPairingBusy(false);
    }
  }

  const allItems = useMemo<WorkspaceScanItem[]>(() => {
    const desktopItems: WorkspaceScanItem[] = scans.map((scan) => ({
      key: `desktop-${scan.id}`,
      source: "desktop",
      id: scan.id,
      panel: scan.panel,
      status: scan.status,
      analysisStatus: scan.analysisStatus,
      reviewStatus: scan.reviewStatus,
      reviewDecision: scan.reviewDecision,
      reviewNotes: scan.reviewNotes,
      displayName: scan.displayName,
      analysis: scan.analysis,
      imageUrl: scan.imageUrl,
      createdAt: scan.createdAt,
    }));
    const phoneItems: WorkspaceScanItem[] = pairedReports.map((report) => ({
      key: `phone-${report.id}`,
      source: "paired_phone",
      id: report.id,
      reportCode: report.code,
      panel: report.panel,
      status: report.status,
      analysisStatus:
        report.status === "passed" || report.status === "flagged" || report.status === "needs_human_review"
          ? report.status
          : report.analysis?.status ?? null,
      reviewStatus: report.reviewStatus,
      reviewDecision: report.reviewDecision,
      reviewNotes: report.reviewNotes,
      displayName: report.displayName,
      analysis: report.analysis,
      imageUrl: report.imageUrl,
      imageError: report.imageError,
      createdAt: report.createdAt,
    }));
    return [...desktopItems, ...phoneItems].sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    });
  }, [scans, pairedReports]);

  const filteredItems = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return allItems;
    return allItems.filter((item) => {
      const haystack = [
        item.panel,
        item.displayName,
        item.reportCode ?? "",
        item.analysis?.ocr.text ?? "",
        item.analysis?.expiry_tampering?.expiry_date_detected ?? "",
        item.analysis?.fields.map((field) => `${field.name} ${field.value}`).join(" ") ?? "",
      ].join(" ").toLowerCase();
      return haystack.includes(term);
    });
  }, [allItems, searchQuery]);

  const latestItem = allItems[0];
  const latestAssessment = latestItem?.analysis
    ? getProductAssessment(latestItem.analysis)
    : null;
  const passedScans = allItems.filter(
    (item) => item.analysis && getProductAssessment(item.analysis).status === "passed",
  ).length;
  const flaggedScans = allItems.filter((item) => {
    if (!item.analysis) return item.analysisStatus === "flagged";
    const status = getProductAssessment(item.analysis).status;
    return status === "expired" || status === "possible_tampering" || item.analysisStatus === "flagged";
  }).length;
  const scansAwaitingReview = allItems.filter(
    (item) => item.reviewStatus === "pending" || item.reviewStatus === "in_progress",
  ).length;
  const liveMetrics = [
    { value: allItems.length ? String(allItems.length) : "—", label: "Products scanned", note: allItems.length ? "Desktop + paired phone scans" : "No scans stored yet" },
    { value: String(passedScans), label: "Passed screening", note: "Valid date & no misprint" },
    { value: String(flaggedScans), label: "Expired / Misprint", note: "Flagged for verification" },
    { value: String(scansAwaitingReview), label: "Awaiting human review", note: "Evidence or findings need review" },
  ];

  function handleItemReviewed(item: WorkspaceScanItem, decision: HumanReviewDecision, notes: string) {
    if (item.source === "paired_phone") {
      setPairedReports((current) => current.map((report) => report.id === item.id
        ? { ...report, reviewStatus: "completed", reviewDecision: decision, reviewNotes: notes }
        : report));
    } else {
      setScans((current) => current.map((scan) => scan.id === item.id
        ? { ...scan, reviewStatus: "completed", reviewDecision: decision, reviewNotes: notes }
        : scan));
    }
  }

  function navigate(page: string) {
    setActivePage(page);
    setMobileNavOpen(false);
  }

  if (isPhoneMode) {
    return (
      <Suspense fallback={<p className="report-review-note">Loading phone scanner…</p>}>
        <PhoneScanApp onDesktopView={() => { window.location.href = window.location.pathname; }} />
      </Suspense>
    );
  }

  const pageTitle = activePage === "dashboard"
    ? "Dashboard"
    : activePage === "settings"
      ? "Settings"
      : navigation.find((item) => item.id === activePage)?.label ?? "Dashboard";

  return (
    <div className="dashboard-shell">
      <aside className={mobileNavOpen ? "sidebar open" : "sidebar"}>
        <div className="brand"><span className="brand-mark"><Icon name="shield" size={18} /></span><span>Metri<span>Check</span> <small>AI</small></span></div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <button
              className={activePage === item.id ? "nav-item active" : "nav-item"}
              key={item.id}
              onClick={() => navigate(item.id)}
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
          <button
            className={activePage === "settings" ? "nav-item active" : "nav-item"}
            onClick={() => navigate("settings")}
            type="button"
          >
            <Icon name="settings" size={16} /><span>Settings</span>
          </button>
          <p>Decision-support tool.<br />Not an official legal authority.</p>
        </div>
      </aside>
      {mobileNavOpen && <button aria-label="Close menu" className="sidebar-backdrop" onClick={() => setMobileNavOpen(false)} type="button" />}
      <div className="main-shell">
        <header className="topbar">
          <button
            className="mobile-menu icon-button"
            onClick={() => setMobileNavOpen((open) => !open)}
            type="button"
            aria-label="Open menu"
          >
            <Icon name="menu" />
          </button>
          <div className="search-box">
            <Icon name="search" size={16} />
            <input
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search scans by product, date, or OCR text"
              type="search"
              value={searchQuery}
            />
          </div>
          <div className="top-actions">
            <button className="icon-button" aria-label="Human review alerts" onClick={() => navigate("review")} type="button"><Icon name="bell" /></button>
            <button className="icon-button" aria-label="Settings" onClick={() => navigate("settings")} type="button"><Icon name="user" /></button>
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
              <h1>{pageTitle}</h1>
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
                <ReportLinkCard
                  onOpenScan={() => setIsScanOpen(true)}
                  onStartPairing={startPairing}
                  onEndPairing={endPairing}
                  onPairedReportReviewed={(reportId, decision, notes) => {
                    setPairedReports((current) => current.map((item) => item.id === reportId
                      ? { ...item, reviewStatus: "completed", reviewDecision: decision, reviewNotes: notes }
                      : item));
                  }}
                  pairing={pairing}
                  pairedReports={pairedReports}
                  pairingBusy={pairingBusy}
                  pairingError={pairingError}
                />
              </Suspense>
              <section className="dashboard-grid">
                <div className="main-column">
                  {latestItem ? (
                    <section className="panel-card live-scan-card">
                      <div className="section-heading">
                        <div>
                          <p className="eyebrow">
                            Live evidence session · {latestItem.source === "paired_phone" ? "Paired phone" : "Desktop"}
                          </p>
                          <h2>Latest scan: {latestAssessment?.label ?? latestItem.analysisStatus?.replaceAll("_", " ") ?? latestItem.status.replaceAll("_", " ")}</h2>
                        </div>
                        <Suspense fallback={null}>
                          <ScanOutcomeBadge item={latestItem} />
                        </Suspense>
                      </div>
                      <div className="scan-summary">
                        <div className="scan-thumbnail">{latestItem.imageUrl ? <img src={latestItem.imageUrl} alt="Latest captured label panel" /> : <Icon name="camera" size={22} />}</div>
                        <div>
                          <strong>{latestItem.panel} · {latestItem.displayName}</strong>
                          <p>{latestAssessment?.explanation
                            ?? "Evidence is stored. OCR or rule uncertainty remains a human-review case."}</p>
                          <span className="scan-stage">{latestItem.reviewStatus.replaceAll("_", " ")}</span>
                        </div>
                      </div>
                      <div className="workspace-actions">
                        <button className="button outline-button" onClick={() => navigate("results")} type="button">
                          Open compliance results <Icon name="chevron" size={15} />
                        </button>
                        <button className="button outline-button" onClick={() => navigate("history")} type="button">
                          Open scan history <Icon name="chevron" size={15} />
                        </button>
                      </div>
                      {latestItem.analysis && (
                        <Suspense fallback={<p className="report-review-note">Loading latest scan analysis…</p>}>
                          <AnalysisReportDetails
                            analysis={latestItem.analysis}
                            sourceImageUrl={latestItem.imageUrl}
                            sourceImageError={latestItem.imageError}
                          />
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
                    <button className="text-button" onClick={() => navigate("rules")} type="button">Open rule management <Icon name="chevron" size={14} /></button>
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
          ) : activePage === "scan" ? (
            <Suspense fallback={<p className="report-review-note">Loading scan tools…</p>}>
              <WorkspacePages onOpenScan={() => setIsScanOpen(true)} pairing={pairing} />
            </Suspense>
          ) : activePage === "results" ? (
            <Suspense fallback={<p className="report-review-note">Loading compliance results…</p>}>
              <ComplianceResultsPage items={filteredItems} onOpenScan={() => setIsScanOpen(true)} />
            </Suspense>
          ) : activePage === "listing" ? (
            <Suspense fallback={<p className="report-review-note">Loading listing comparison…</p>}>
              <ListingComparisonPage items={filteredItems} />
            </Suspense>
          ) : activePage === "history" ? (
            <section className="scan-history-page">
              <div className="section-heading">
                <div><p className="eyebrow">Stored evidence</p><h2>{filteredItems.length} scan{filteredItems.length === 1 ? "" : "s"}</h2></div>
              </div>
              {filteredItems.length === 0 ? (
                <section className="panel-card review-empty">
                  <h3>No matching scans</h3>
                  <p>{allItems.length === 0 ? "Successfully saved desktop and paired phone scans will appear here." : "Try clearing your search filter."}</p>
                </section>
              ) : (
                <div className="scan-history-list">
                  {filteredItems.map((item) => (
                    <article className="panel-card scan-history-card" key={item.key}>
                      <div className="human-review-title">
                        <div>
                          <div className="result-badge-line">
                            <Suspense fallback={null}><ScanOutcomeBadge item={item} /></Suspense>
                            <small>{item.source === "paired_phone" ? "Paired phone" : "Desktop"} · {item.panel} · {item.reviewStatus.replaceAll("_", " ")}</small>
                          </div>
                          <h2>{item.analysis ? getProductAssessment(item.analysis).label : item.status.replaceAll("_", " ")}</h2>
                          <small>
                            Submitted by {item.displayName} · {item.createdAt ? new Date(item.createdAt).toLocaleString() : "time unavailable"}
                            {item.reportCode ? ` · Report ${item.reportCode}` : ""}
                          </small>
                        </div>
                        {item.imageUrl && <a href={item.imageUrl} rel="noreferrer" target="_blank">Open original image</a>}
                      </div>
                      {item.analysis ? (
                        <Suspense fallback={<p className="report-review-note">Loading scan analysis…</p>}>
                          <AnalysisReportDetails
                            analysis={item.analysis}
                            sourceImageUrl={item.imageUrl}
                            sourceImageError={item.imageError}
                          />
                        </Suspense>
                      ) : (
                        <p className="review-message">Analysis details are not stored for this scan. Run a new scan after applying the current Supabase schema.</p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          ) : activePage === "reports" ? (
            <Suspense fallback={<p className="report-review-note">Loading reports…</p>}>
              <ReportsPage items={filteredItems} />
            </Suspense>
          ) : activePage === "review" ? (
            <Suspense fallback={<p className="report-review-note">Loading human review queue…</p>}>
              <HumanReviewQueue
                items={filteredItems}
                error={firebaseError || pairingError}
                onReviewed={handleItemReviewed}
              />
            </Suspense>
          ) : activePage === "rules" ? (
            <Suspense fallback={<p className="report-review-note">Loading rule management…</p>}>
              <RuleManagementPage />
            </Suspense>
          ) : (
            <Suspense fallback={<p className="report-review-note">Loading settings…</p>}>
              <SettingsPage onEndPairing={endPairing} pairing={pairing} />
            </Suspense>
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
