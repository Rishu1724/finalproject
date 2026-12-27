import { useEffect, useMemo, useState } from "react";
import { Icon } from "./Icon";
import { sourceCards } from "../data/dashboardData";
import {
  getProductAssessment,
  type ProductAssessmentStatus,
  type ScanPairing,
  type WorkspaceScanItem,
} from "../lib/scanStore";
import { AnalysisReportDetails } from "./ReportLinkCard";

export function outcomeShortLabel(status: ProductAssessmentStatus | "unanalysed"): string {
  switch (status) {
    case "passed":
      return "Passed";
    case "expired":
      return "Expired";
    case "possible_tampering":
      return "Misprint / Tampering";
    case "needs_human_review":
      return "Needs review";
    default:
      return "Not analysed";
  }
}

export function ScanOutcomeBadge({ item }: { readonly item: WorkspaceScanItem }) {
  const status = item.analysis ? getProductAssessment(item.analysis).status : "unanalysed";
  return (
    <span className={`outcome-badge outcome-badge-${status}`}>
      {outcomeShortLabel(status)}
    </span>
  );
}

function getCandidateField(item: WorkspaceScanItem, pattern: RegExp): string {
  if (!item.analysis) return "";
  const match = item.analysis.fields.find((field) => pattern.test(field.name));
  return match?.value ?? "";
}

export function ScanProductPage({
  pairing,
  onOpenScan,
}: {
  readonly pairing: ScanPairing | null;
  readonly onOpenScan: () => void;
}) {
  const phoneUrl = pairing
    ? `${window.location.origin}${window.location.pathname}?mode=phone&pair=${encodeURIComponent(pairing.code)}`
    : `${window.location.origin}${window.location.pathname}?mode=phone`;

  return (
    <section className="workspace-page-stack">
      <section className="panel-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Guided label capture</p>
            <h2>Scan a packaged food product</h2>
          </div>
          <Icon name="camera" size={20} />
        </div>
        <p className="review-message">
          Upload a clear, well-lit photo of the front, back, ingredients/nutrition, or date-stamp panel. MetriCheck extracts OCR candidate text, checks expiry dates against today&apos;s date in India, inspects character-level print consistency for misprints or overwriting, and passes or flags the item clearly.
        </p>
        <div className="workspace-actions">
          <button className="button primary-button" onClick={onOpenScan} type="button">
            <Icon name="camera" size={15} /> Upload / scan from this device
          </button>
          <a className="button outline-button" href={phoneUrl}>
            Open phone scanner mode
          </a>
        </div>
      </section>
      <section className="panel-card">
        <p className="eyebrow">Tips for accurate OCR</p>
        <div className="impact-steps">
          <div><span>01</span><strong>Keep flat &amp; bright</strong><small>Avoid glare on foil or glossy packs</small></div>
          <div><span>02</span><strong>Frame the stamp</strong><small>Make MRP, PKD, and USE BY readable</small></div>
          <div><span>03</span><strong>Hold steady</strong><small>Wait for camera focus before capture</small></div>
        </div>
      </section>
      <section className="panel-card">
        <p className="eyebrow">Phone pairing status</p>
        <h3>{pairing?.phoneConnected ? `Connected to phone (${pairing.code})` : pairing ? `Waiting for phone (${pairing.code})` : "No phone paired yet"}</h3>
        <p className="review-message">
          {pairing?.phoneConnected
            ? "Every photo scanned on your paired phone automatically runs OCR, expiry, and misprint checks and syncs here."
            : "Create a permanent phone pairing on the Dashboard to send mobile camera scans straight into all tabs here."}
        </p>
      </section>
    </section>
  );
}

export function ComplianceResultsPage({
  items,
  onOpenScan,
}: {
  readonly items: WorkspaceScanItem[];
  readonly onOpenScan: () => void;
}) {
  const [filter, setFilter] = useState<"all" | ProductAssessmentStatus>("all");
  const [expandedKey, setExpandedKey] = useState<string>("");

  const counts = useMemo(() => {
    const result = { all: items.length, passed: 0, expired: 0, possible_tampering: 0, needs_human_review: 0 };
    for (const item of items) {
      if (!item.analysis) continue;
      const status = getProductAssessment(item.analysis).status;
      result[status] += 1;
    }
    return result;
  }, [items]);

  const filtered = useMemo(() => {
    if (filter === "all") return items;
    return items.filter((item) => item.analysis && getProductAssessment(item.analysis).status === filter);
  }, [items, filter]);

  return (
    <section className="workspace-page-stack">
      <div className="filter-chip-row" role="tablist" aria-label="Filter compliance results">
        {(
          [
            ["all", `All (${counts.all})`],
            ["passed", `Passed (${counts.passed})`],
            ["expired", `Expired (${counts.expired})`],
            ["possible_tampering", `Misprint / Tampering (${counts.possible_tampering})`],
            ["needs_human_review", `Needs review (${counts.needs_human_review})`],
          ] as const
        ).map(([value, label]) => (
          <button
            className={filter === value ? "filter-chip active" : "filter-chip"}
            key={value}
            onClick={() => setFilter(value)}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <section className="panel-card review-empty">
          <h3>No matching scan results</h3>
          <p>{items.length === 0 ? "Scan a product on your phone or laptop to see pass, expiry, and misprint outcomes here." : "Try switching to a different outcome filter."}</p>
          {items.length === 0 && (
            <button className="button primary-button" onClick={onOpenScan} type="button">
              <Icon name="camera" size={15} /> Scan first product
            </button>
          )}
        </section>
      ) : (
        filtered.map((item) => {
          const assessment = item.analysis ? getProductAssessment(item.analysis) : null;
          const isOpen = expandedKey === item.key;
          return (
            <article className="panel-card result-summary-card" key={item.key}>
              <div className="human-review-title">
                <div>
                  <div className="result-badge-line">
                    <ScanOutcomeBadge item={item} />
                    <small>{item.source === "paired_phone" ? "Phone scan" : "Desktop scan"} · {item.panel}</small>
                  </div>
                  <h2>{assessment?.label ?? "Analysis unavailable"}</h2>
                  <p className="review-message">{assessment?.explanation ?? "No structured analysis was saved for this scan."}</p>
                  <small>
                    By {item.displayName} · {item.createdAt ? new Date(item.createdAt).toLocaleString() : "time unavailable"}
                    {item.analysis?.expiry_tampering?.expiry_date_detected
                      ? ` · Expiry date: ${item.analysis.expiry_tampering.expiry_date_detected}`
                      : ""}
                    {item.analysis?.expiry_tampering?.misprint_summary
                      ? ` · ${item.analysis.expiry_tampering.misprint_detected ? "Misprint signal detected" : "No misprint signal"}`
                      : ""}
                  </small>
                </div>
                <button
                  className="button outline-button"
                  onClick={() => setExpandedKey(isOpen ? "" : item.key)}
                  type="button"
                >
                  {isOpen ? "Hide report" : "View full report"}
                </button>
              </div>
              {isOpen && item.analysis && (
                <AnalysisReportDetails
                  analysis={item.analysis}
                  sourceImageUrl={item.imageUrl}
                  sourceImageError={item.imageError}
                />
              )}
            </article>
          );
        })
      )}
    </section>
  );
}

interface ListingFieldInput {
  key: string;
  label: string;
  pattern: RegExp;
  placeholder: string;
}

const LISTING_FIELDS: ListingFieldInput[] = [
  { key: "name", label: "Product name / brand", pattern: /product name|brand/i, placeholder: "e.g. Parle-G Gold Biscuits" },
  { key: "net", label: "Net weight / quantity", pattern: /net weight|quantity/i, placeholder: "e.g. 100 g" },
  { key: "mrp", label: "MRP", pattern: /\bmrp\b/i, placeholder: "e.g. 20.00" },
  { key: "expiry", label: "Use-by / expiry date", pattern: /use-by|expiry/i, placeholder: "e.g. 15/08/2027" },
  { key: "fssai", label: "FSSAI license no.", pattern: /fssai/i, placeholder: "14-digit license number" },
  { key: "manufacturer", label: "Manufacturer / marketer", pattern: /manufacturer|marketer/i, placeholder: "Company name" },
];

function normalizeForCompare(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9./-]+/g, " ").trim();
}

export function ListingComparisonPage({ items }: { readonly items: WorkspaceScanItem[] }) {
  const [selectedKey, setSelectedKey] = useState(items[0]?.key ?? "");
  const [listing, setListing] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!selectedKey && items[0]?.key) setSelectedKey(items[0].key);
  }, [items, selectedKey]);

  const selectedItem = items.find((item) => item.key === selectedKey) ?? null;

  const comparisons = useMemo(() => {
    if (!selectedItem) return [];
    return LISTING_FIELDS.map((field) => {
      const packageVal = getCandidateField(selectedItem, field.pattern)
        || (field.key === "expiry" ? selectedItem.analysis?.expiry_tampering?.expiry_date_detected ?? "" : "");
      const listingVal = (listing[field.key] ?? "").trim();
      const ocrText = selectedItem.analysis?.ocr.text ?? "";
      let state: "match" | "discrepancy" | "missing_package" | "not_provided" = "not_provided";
      if (listingVal) {
        if (!packageVal && ocrText && normalizeForCompare(ocrText).includes(normalizeForCompare(listingVal))) {
          state = "match";
        } else if (!packageVal) {
          state = "missing_package";
        } else {
          const normPkg = normalizeForCompare(packageVal).replace(/^₹|^rs\.?\s*/i, "");
          const normList = normalizeForCompare(listingVal).replace(/^₹|^rs\.?\s*/i, "");
          state = normPkg === normList || normPkg.includes(normList) || normList.includes(normPkg)
            ? "match"
            : "discrepancy";
        }
      }
      return { ...field, packageVal, listingVal, state };
    });
  }, [selectedItem, listing]);

  if (items.length === 0) {
    return (
      <section className="panel-card review-empty">
        <h3>Scan a product first</h3>
        <p>Once a product photo is analysed, compare its OCR package declarations against an online marketplace listing here.</p>
      </section>
    );
  }

  return (
    <section className="workspace-page-stack">
      <section className="panel-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Package vs. online listing</p>
            <h2>Compare declarations</h2>
          </div>
          <Icon name="compare" size={18} />
        </div>
        <p className="review-message">
          Discrepancies between a physical package and an online listing are reported separately from legal violations so sellers can fix mismatches before publishing.
        </p>
        <label className="field-label" htmlFor="compare-scan-select">Choose a scanned product</label>
        <select
          className="reference-id-input"
          id="compare-scan-select"
          onChange={(event) => setSelectedKey(event.target.value)}
          value={selectedKey}
        >
          {items.map((item) => (
            <option key={item.key} value={item.key}>
              {item.panel} · {item.displayName} · {item.createdAt ? new Date(item.createdAt).toLocaleString() : "recent"}
            </option>
          ))}
        </select>

        <div className="listing-grid">
          {LISTING_FIELDS.map((field) => (
            <div key={field.key}>
              <label className="field-label" htmlFor={`listing-${field.key}`}>{field.label} (online listing)</label>
              <input
                className="reference-id-input"
                id={`listing-${field.key}`}
                onChange={(event) => setListing((current) => ({ ...current, [field.key]: event.target.value }))}
                placeholder={field.placeholder}
                value={listing[field.key] ?? ""}
              />
            </div>
          ))}
        </div>

        <div className="comparison-table-wrap">
          <table className="comparison-table">
            <thead>
              <tr><th>Field</th><th>Package OCR</th><th>Online listing</th><th>Status</th></tr>
            </thead>
            <tbody>
              {comparisons.map((row) => (
                <tr key={row.key}>
                  <td><strong>{row.label}</strong></td>
                  <td>{row.packageVal || <span className="muted-cell">Not detected</span>}</td>
                  <td>{row.listingVal || <span className="muted-cell">—</span>}</td>
                  <td>
                    <span className={`compare-pill compare-pill-${row.state}`}>
                      {row.state === "match"
                        ? "Match"
                        : row.state === "discrepancy"
                          ? "Discrepancy"
                          : row.state === "missing_package"
                            ? "Not on OCR"
                            : "Enter value"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}

export function ReportsPage({ items }: { readonly items: WorkspaceScanItem[] }) {
  const [openKey, setOpenKey] = useState("");
  const [busyKey, setBusyKey] = useState("");
  const [pdfError, setPdfError] = useState("");

  async function handleDownload(item: WorkspaceScanItem) {
    if (!item.analysis) return;
    setBusyKey(item.key);
    setPdfError("");
    try {
      const { downloadAnalysisPdf } = await import("../lib/reportPdf");
      await downloadAnalysisPdf(item.analysis, item.imageUrl);
    } catch (error) {
      setPdfError(error instanceof Error ? error.message : "Could not generate the PDF report.");
    } finally {
      setBusyKey("");
    }
  }

  return (
    <section className="workspace-page-stack">
      {pdfError && <div className="inline-warning" role="alert">{pdfError}</div>}
      {items.length === 0 ? (
        <section className="panel-card review-empty">
          <h3>No reports generated yet</h3>
          <p>Every analysed desktop or paired phone scan appears here with a downloadable PDF evidence report.</p>
        </section>
      ) : (
        items.map((item) => {
          const isOpen = openKey === item.key;
          const expiry = item.analysis?.expiry_tampering?.expiry_date_detected;
          return (
            <article className="panel-card result-summary-card" key={item.key}>
              <div className="human-review-title">
                <div>
                  <div className="result-badge-line">
                    <ScanOutcomeBadge item={item} />
                    <small>{item.reportCode ? `Code ${item.reportCode}` : "Desktop record"} · {item.panel}</small>
                  </div>
                  <h3>{item.displayName} · {item.createdAt ? new Date(item.createdAt).toLocaleString() : "Recent scan"}</h3>
                  <small>
                    OCR: {item.analysis?.ocr.status ?? "missing"}
                    {expiry ? ` · Expiry: ${expiry}` : ""}
                    {item.analysis?.expiry_tampering?.misprint_detected ? " · Possible misprint" : ""}
                  </small>
                </div>
                <div className="workspace-actions">
                  {item.analysis && (
                    <button
                      className="button primary-button"
                      disabled={busyKey === item.key}
                      onClick={() => void handleDownload(item)}
                      type="button"
                    >
                      {busyKey === item.key ? "Preparing…" : "Download PDF"}
                    </button>
                  )}
                  {item.analysis && (
                    <button
                      className="button outline-button"
                      onClick={() => setOpenKey(isOpen ? "" : item.key)}
                      type="button"
                    >
                      {isOpen ? "Hide" : "Open"}
                    </button>
                  )}
                </div>
              </div>
              {isOpen && item.analysis && (
                <AnalysisReportDetails
                  analysis={item.analysis}
                  sourceImageUrl={item.imageUrl}
                  sourceImageError={item.imageError}
                />
              )}
            </article>
          );
        })
      )}
    </section>
  );
}

interface HealthResponse {
  status?: string;
  ocr_runtime?: string;
  tesseract_version?: string;
  ocr_error?: string;
}

interface ActiveRuleInfo {
  rule_id: string;
  version: string;
  title: string;
  authority: string;
  provision: string;
  product_category: string;
  panels: string[];
  source_url: string;
}

export function RuleManagementPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [rules, setRules] = useState<ActiveRuleInfo[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? `http://${window.location.hostname}:8000`)
    .trim()
    .replace(/\/+$/, "");

  async function refresh() {
    setLoading(true);
    setError("");
    try {
      const [healthRes, rulesRes] = await Promise.all([
        fetch(`${apiBaseUrl}/health`),
        fetch(`${apiBaseUrl}/api/v1/rules`),
      ]);
      if (healthRes.ok) setHealth((await healthRes.json()) as HealthResponse);
      if (rulesRes.ok) {
        const body = (await rulesRes.json()) as { rules?: ActiveRuleInfo[]; message?: string | null };
        setRules(body.rules ?? []);
        setMessage(body.message ?? "");
      } else {
        setError(`Could not load rules (${rulesRes.status}).`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not reach the analysis API.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <section className="workspace-page-stack">
      <section className="panel-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Analysis engine health</p>
            <h2>OCR &amp; API status</h2>
          </div>
          <button className="button outline-button" disabled={loading} onClick={() => void refresh()} type="button">
            {loading ? "Checking…" : "Refresh status"}
          </button>
        </div>
        {error && <div className="inline-warning" role="alert">{error}</div>}
        <dl className="expiry-measures">
          <div><dt>API endpoint</dt><dd className="measure-value-raw">{apiBaseUrl}</dd></div>
          <div><dt>API status</dt><dd>{health?.status ?? (loading ? "Checking…" : "Unavailable")}</dd></div>
          <div><dt>OCR runtime</dt><dd>{health?.ocr_runtime ?? (loading ? "Checking…" : "Unavailable")}</dd></div>
          <div><dt>Tesseract version</dt><dd className="measure-value-raw">{health?.tesseract_version ?? (loading ? "Checking…" : "Unavailable")}</dd></div>
        </dl>
        {health?.ocr_error && <small className="report-error">{health.ocr_error}</small>}
      </section>

      <section className="panel-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Deterministic compliance rules</p>
            <h2>Active rules ({rules.length})</h2>
          </div>
          <Icon name="rules" size={18} />
        </div>
        {rules.length === 0 ? (
          <p className="review-message">
            {message || "No human-verified FSSAI or Legal Metrology rules are active yet. Expiry-date checks and visual misprint inspection still run on every uploaded photo."}
          </p>
        ) : (
          <div className="report-findings">
            {rules.map((rule) => (
              <article className="report-finding report-finding-passed" key={`${rule.rule_id}-${rule.version}`}>
                <div className="report-finding-heading">
                  <strong>{rule.title}</strong>
                  <span className="report-status report-status-passed">Active v{rule.version}</span>
                </div>
                <p className="report-explanation">{rule.authority} · {rule.provision}</p>
                <small className="report-rule-id">{rule.rule_id} · {rule.panels.join(", ")}</small>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="panel-card source-panel">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Official document readiness</p>
            <h2>Government sources</h2>
          </div>
          <Icon name="clipboard" size={18} />
        </div>
        {sourceCards.map((source) => (
          <div className="source-row" key={source.title}>
            <div className={`source-icon ${source.tone}`}><Icon name="file" size={15} /></div>
            <div><strong>{source.title}</strong><small>{source.detail}</small><span className={`source-status ${source.tone}`}>{source.status}</span></div>
          </div>
        ))}
      </section>
    </section>
  );
}

export function SettingsPage({
  pairing,
  onEndPairing,
}: {
  readonly pairing: ScanPairing | null;
  readonly onEndPairing: () => Promise<void>;
}) {
  const [name, setName] = useState(() => window.localStorage.getItem("metricheck_display_name") ?? "");
  const [savedNote, setSavedNote] = useState("");
  const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? `http://${window.location.hostname}:8000`)
    .trim()
    .replace(/\/+$/, "");

  return (
    <section className="workspace-page-stack">
      <section className="panel-card">
        <p className="eyebrow">Workspace preferences</p>
        <h2>Profile &amp; connection</h2>
        <label className="field-label" htmlFor="settings-display-name">Default submitter name</label>
        <input
          className="reference-id-input"
          id="settings-display-name"
          maxLength={120}
          onChange={(event) => {
            setName(event.target.value);
            setSavedNote("");
          }}
          placeholder="Your name"
          value={name}
        />
        <div className="workspace-actions" style={{ marginTop: 10 }}>
          <button
            className="button primary-button"
            onClick={() => {
              window.localStorage.setItem("metricheck_display_name", name.trim());
              setSavedNote("Default name saved in this browser.");
            }}
            type="button"
          >
            Save name
          </button>
        </div>
        {savedNote && <p className="phone-pairing-success">{savedNote}</p>}
        <dl className="expiry-measures" style={{ marginTop: 16 }}>
          <div><dt>Analysis API</dt><dd className="measure-value-raw">{apiBaseUrl}</dd></div>
          <div><dt>Paired phone</dt><dd>{pairing ? `${pairing.code} (${pairing.phoneConnected ? "Connected" : "Waiting"})` : "Not paired"}</dd></div>
        </dl>
        {pairing && (
          <button className="button outline-button" onClick={() => void onEndPairing()} type="button">
            Disconnect paired phone
          </button>
        )}
      </section>
    </section>
  );
}
