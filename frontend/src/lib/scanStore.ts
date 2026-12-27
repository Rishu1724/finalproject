import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabase } from "./supabase";

const STORAGE_BUCKET = "scan-images";
const SIGNED_URL_TTL_SECONDS = 60 * 60;

export type ScanStage =
  | "captured"
  | "quality_check"
  | "reading_label"
  | "reconciling_evidence"
  | "action_needed";

export type AnalysisStatus = "passed" | "flagged" | "needs_human_review";

export interface AnalysisFinding {
  readonly kind: string;
  readonly status: AnalysisStatus;
  readonly title: string;
  readonly field: string | null;
  readonly observed_text: string | null;
  readonly requirement: string | null;
  readonly explanation: string;
  readonly rule_id: string | null;
  readonly version: string | null;
  readonly authority: string | null;
  readonly source_title: string | null;
  readonly provision: string | null;
  readonly source_url: string | null;
}

export interface ExpiryTamperingResult {
  readonly status: string;
  readonly status_label: string;
  readonly visual_assessment: string;
  readonly expiry_date_detected: string | null;
  readonly expiry_assessment?: {
    readonly status: string;
    readonly appears_expired: boolean | null;
    readonly parsed_date: string | null;
    readonly evaluation_date: string;
    readonly explanation: string;
  };
  readonly date_context: string | null;
  readonly date_localization_method?: string;
  readonly ocr_confidence: number | null;
  readonly font_consistency: {
    readonly status: string;
    readonly observations?: string[];
    readonly median_stroke_width_over_height?: number | null;
  };
  readonly alignment_consistency: { readonly status: string; readonly median_baseline_y?: number | null };
  readonly character_spacing: { readonly status: string; readonly digit_to_digit_gaps_px?: number[] };
  readonly printing_consistency: {
    readonly status: string;
    readonly median_contrast?: number | null;
    readonly median_background_texture_stddev?: number | null;
    readonly laplacian_variance?: number | null;
  };
  readonly suspicious_character: {
    readonly character: string;
    readonly position: number;
    readonly box: number[];
    readonly reasons: string[];
  } | null;
  readonly suspicious_characters: readonly {
    readonly character: string;
    readonly position: number;
    readonly box: number[];
    readonly reasons: string[];
  }[];
  readonly suspicious_print_regions?: readonly {
    readonly box: number[];
    readonly reason: string;
    readonly component_area_px?: number;
    readonly median_component_area_px?: number;
    readonly component_height_px?: number;
    readonly median_component_height_px?: number;
  }[];
  readonly reasons: string[];
  readonly reference_comparison: {
    readonly status: string;
    readonly reason?: string;
    readonly different_measures?: string[];
    readonly measurements?: readonly {
      readonly measure: string;
      readonly current: number;
      readonly reference: number;
      readonly ratio: number;
      readonly differs: boolean;
    }[];
    readonly date_value_differs?: boolean;
    readonly current_expiry_date?: string;
    readonly reference_expiry_date?: string;
    readonly reference?: {
      readonly status?: string;
      readonly reason?: string;
      readonly product_reference_id?: string;
      readonly reference_id?: string;
      readonly source?: string;
      readonly verification_status?: string;
      readonly verified_by?: string;
      readonly verified_at?: string;
      readonly sha256?: string;
    };
    readonly date_value_comparison?: string;
  };
  readonly image_quality: {
    readonly status: string;
    readonly issues: string[];
    readonly laplacian_variance: number | null;
  };
  readonly region_bbox: number[] | null;
  readonly character_measurements: readonly {
    readonly character: string;
    readonly position: number;
    readonly box: number[];
    readonly width_px: number;
    readonly height_px: number;
    readonly stroke_width_px: number;
    readonly stroke_width_over_height: number;
    readonly ink_density: number;
    readonly edge_density: number;
    readonly contrast: number | null;
    readonly background_texture_stddev: number | null;
    readonly baseline_y: number;
  }[];
  readonly heatmap_png_base64: string | null;
  readonly manual_verification_required: boolean;
  readonly product_reference_id: string | null;
}

export interface AnalysisResult {
  readonly scan_id: string;
  readonly captured_at: string;
  readonly panel: string;
  readonly product_category: string;
  readonly image: { readonly filename: string; readonly content_type: string; readonly bytes: number };
  readonly status: AnalysisStatus;
  readonly review_required: boolean;
  readonly quality: {
    readonly width: number;
    readonly height: number;
    readonly brightness: number;
    readonly issues: string[];
    readonly status: string;
  };
  readonly ocr: {
    readonly status: string;
    readonly text: string;
    readonly message: string;
    readonly error?: string | null;
    readonly word_boxes_status?: string;
    readonly word_boxes_error?: string | null;
  };
  readonly expiry_tampering?: ExpiryTamperingResult;
  readonly fields: { readonly name: string; readonly value: string; readonly status: string; readonly rule_id: string }[];
  readonly findings: AnalysisFinding[];
  readonly rules_applied: {
    readonly rule_id: string;
    readonly version: string;
    readonly title: string;
    readonly status: AnalysisStatus;
    readonly authority: string;
    readonly source_title: string;
    readonly provision: string;
    readonly source_url: string;
  }[];
  readonly source_references: {
    readonly authority: string | null;
    readonly title: string | null;
    readonly status: string | null;
    readonly source_url: string | null;
  }[];
  readonly source_manifest: string;
}

export interface ScanRecord {
  readonly id: string;
  readonly panel: string;
  readonly status: ScanStage;
  readonly analysisStatus: AnalysisStatus | null;
  readonly reviewStatus: string;
  readonly reviewDecision: string | null;
  readonly reviewNotes: string | null;
  readonly displayName: string;
  readonly analysis: AnalysisResult | null;
  readonly imageUrl?: string;
  readonly createdAt?: string;
}

export interface SharedReport {
  readonly id: string;
  readonly code: string;
  readonly panel: string;
  readonly status: string;
  readonly qualityStatus: string;
  readonly qualityIssues: string[];
  readonly ocrStatus: string;
  readonly ocrPreview: string;
  readonly ocrText: string;
  readonly analysis: AnalysisResult | null;
  readonly reviewStatus: string;
  readonly reviewDecision: HumanReviewDecision | null;
  readonly reviewNotes: string;
  readonly displayName: string;
  readonly createdAt?: string;
}

interface ScanRow {
  id: string;
  current_panel: string;
  status: ScanStage;
  analysis_status: AnalysisStatus | null;
  review_status: string;
  review_decision: string | null;
  review_notes: string | null;
  display_name: string;
  analysis_result: AnalysisResult | null;
  image_path: string;
  created_at: string;
}

type ScanRowWithoutReview = Omit<
  ScanRow,
  "review_status" | "review_decision" | "review_notes"
>;

interface SharedReportRow {
  id: string;
  code: string;
  panel: string;
  status: string;
  quality_status: string;
  quality_issues: string[];
  ocr_status: string;
  ocr_preview: string;
  ocr_text: string;
  analysis_result: AnalysisResult | null;
  review_status: string;
  review_decision: HumanReviewDecision | null;
  review_notes: string;
  display_name: string;
  created_at: string;
}

function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      "Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
    );
  }
  return supabase;
}

async function ensureAnonymousUser(client: SupabaseClient) {
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw new Error(`Could not read the Supabase session: ${sessionError.message}`);
  if (sessionData.session?.user) return sessionData.session.user.id;

  const { data, error } = await client.auth.signInAnonymously();
  if (error) throw new Error(`Could not start an anonymous Supabase session: ${error.message}`);
  if (!data.user) throw new Error("Supabase did not return an authenticated user.");
  return data.user.id;
}

async function saveDisplayName(client: SupabaseClient, userId: string, displayName: string) {
  const { error } = await client.from("profiles").upsert({
    id: userId,
    display_name: displayName,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(`Could not save the profile: ${error.message}`);
}

export async function loadDisplayName() {
  const client = requireSupabase();
  const userId = await ensureAnonymousUser(client);
  const { data, error } = await client
    .from("profiles")
    .select("display_name")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the saved profile name: ${error.message}`);

  const savedName = data?.display_name?.trim();
  if (savedName) {
    window.localStorage.setItem("metricheck_display_name", savedName);
    return savedName;
  }
  return window.localStorage.getItem("metricheck_display_name")?.trim() ?? "";
}

export async function createScanSession(file: File, panel: string) {
  if (!isSupabaseConfigured) {
    throw new Error("Supabase is not configured. Add its URL and public anon key to the frontend environment.");
  }

  const client = requireSupabase();
  const userId = await ensureAnonymousUser(client);
  const displayName = window.localStorage.getItem("metricheck_display_name")?.trim() ?? "";
  if (displayName.length < 2) throw new Error("Enter your real name before uploading a scan.");
  await saveDisplayName(client, userId, displayName);

  const scanId = crypto.randomUUID();
  const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "package-image";
  const imagePath = `${userId}/${scanId}/${safeFileName}`;
  const { error: uploadError } = await client.storage
    .from(STORAGE_BUCKET)
    .upload(imagePath, file, { contentType: file.type, upsert: false });
  if (uploadError) throw new Error(`Could not store the image: ${uploadError.message}`);

  const { error: scanError } = await client.from("scans").insert({
    id: scanId,
    owner_uid: userId,
    display_name: displayName,
    product_category: "packaged_food",
    status: "captured",
    current_panel: panel,
    image_path: imagePath,
  });
  if (scanError) throw new Error(`Image stored, but the scan record could not be saved: ${scanError.message}`);

  const { error: eventError } = await client.from("scan_events").insert({
    scan_id: scanId,
    owner_uid: userId,
    stage: "captured",
    panel,
    message: "Panel uploaded from phone camera.",
  });
  if (eventError) throw new Error(`Scan saved, but its capture event could not be recorded: ${eventError.message}`);
  return scanId;
}

export async function addScanStage(scanId: string, stage: ScanStage, message: string) {
  const client = requireSupabase();
  const userId = await ensureAnonymousUser(client);
  const { error: scanError } = await client
    .from("scans")
    .update({ status: stage, updated_at: new Date().toISOString() })
    .eq("id", scanId);
  if (scanError) throw new Error(`Could not update the scan stage: ${scanError.message}`);

  const { error: eventError } = await client.from("scan_events").insert({
    scan_id: scanId,
    owner_uid: userId,
    stage,
    message,
  });
  if (eventError) throw new Error(`Could not record the scan event: ${eventError.message}`);
}

export async function saveScanAnalysis(scanId: string, analysis: AnalysisResult) {
  const client = requireSupabase();
  const userId = await ensureAnonymousUser(client);
  const { data, error } = await client
    .from("scans")
    .update({
      ocr_text: analysis.ocr.text,
      analysis_result: analysis,
      analysis_status: analysis.status,
      review_status: analysis.review_required ? "pending" : "not_required",
      updated_at: new Date().toISOString(),
    })
    .eq("id", scanId)
    .eq("owner_uid", userId)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(`Analysis completed, but scan details could not be saved: ${error.message}`);
  if (!data) throw new Error("Analysis completed, but the owned scan record was not found for saving.");
}

export type HumanReviewDecision =
  | "confirmed_expired"
  | "not_expired"
  | "suspected_print_tampering"
  | "unable_to_verify";

export async function saveHumanReview(
  scanId: string,
  decision: HumanReviewDecision,
  notes: string,
) {
  const client = requireSupabase();
  const userId = await ensureAnonymousUser(client);
  const { data, error } = await client
    .from("scans")
    .update({
      review_status: "completed",
      review_decision: decision,
      review_notes: notes.trim(),
      reviewed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", scanId)
    .eq("owner_uid", userId)
    .in("review_status", ["pending", "in_progress"])
    .select("id")
    .maybeSingle();
  if (error) throw new Error(`Could not save the human review: ${error.message}`);
  if (!data) throw new Error("This scan is no longer awaiting review or is not owned by this account.");
}

export async function saveSharedReportReview(
  code: string,
  decision: HumanReviewDecision,
  notes: string,
) {
  const client = requireSupabase();
  await ensureAnonymousUser(client);
  const { data, error } = await client.rpc("submit_shared_report_review", {
    requested_code: code.trim().toUpperCase(),
    requested_decision: decision,
    requested_notes: notes.trim(),
  });
  if (error) throw new Error(`Could not save the report review: ${error.message}`);
  const result = (data as {
    review_status: string;
    review_decision: HumanReviewDecision;
    review_notes: string;
  }[] | null)?.[0];
  if (!result) throw new Error("The review service did not confirm that the review was saved.");
  return {
    reviewStatus: result.review_status,
    reviewDecision: result.review_decision,
    reviewNotes: result.review_notes,
  };
}

export async function analyseScanWithBackend(
  file: File,
  panel: string,
  productReferenceId = "",
): Promise<AnalysisResult> {
  const formData = new FormData();
  formData.append("image", file);
  formData.append("panel", panel);
  formData.append("product_category", "packaged_food");
  if (productReferenceId.trim()) {
    formData.append("product_reference_id", productReferenceId.trim());
  }
  const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? `http://${window.location.hostname}:8000`;
  const response = await fetch(`${apiBaseUrl}/api/v1/scans/analyze`, {
    method: "POST",
    body: formData,
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Analysis failed (${response.status}): ${detail}`);
  }

  return response.json() as Promise<AnalysisResult>;
}

function createReportCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const randomValues = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(randomValues, (value) => alphabet[value % alphabet.length]).join("");
}

export async function publishSharedReport(file: File, panel: string, productReferenceId = "") {
  const client = requireSupabase();
  const displayName = window.localStorage.getItem("metricheck_display_name")?.trim() ?? "";
  if (displayName.length < 2) throw new Error("Enter your real name before creating a report.");
  const userId = await ensureAnonymousUser(client);
  const scanId = await createScanSession(file, panel);
  await addScanStage(scanId, "quality_check", "Checking image quality and reading the label.");
  const analysis = await analyseScanWithBackend(file, panel, productReferenceId);
  await saveScanAnalysis(scanId, analysis);
  const code = createReportCode();
  const { data, error } = await client
    .from("shared_reports")
    .insert({
      code,
      owner_uid: userId,
      scan_id: scanId,
      display_name: displayName,
      panel,
      status: analysis.status,
      quality_status: analysis.quality.status,
      quality_issues: analysis.quality.issues,
      ocr_status: analysis.ocr.status,
      ocr_preview: analysis.ocr.text.slice(0, 1000),
      ocr_text: analysis.ocr.text,
      analysis_result: analysis,
      review_status: analysis.review_required ? "pending" : "not_required",
    })
    .select("id")
    .single();
  if (error) throw new Error(`Analysis completed, but the report could not be saved: ${error.message}`);

  let stageWarning: string | null = null;
  try {
    await addScanStage(
      scanId,
      analysis.quality.status === "needs_retake" || analysis.review_required
        ? "action_needed"
        : "reconciling_evidence",
      analysis.findings[0]?.explanation ?? `Analysis status: ${analysis.status}.`,
    );
  } catch (error) {
    stageWarning = error instanceof Error ? error.message : "The scan timeline could not be updated.";
  }
  return { id: data.id as string, code, analysis, stageWarning };
}

export async function lookupSharedReport(code: string): Promise<SharedReport | null> {
  const client = requireSupabase();
  if (![6, 12].includes(code.trim().length)) return null;
  await ensureAnonymousUser(client);

  const { data, error } = await client.rpc("get_shared_report", {
    requested_code: code.trim().toUpperCase(),
  });
  if (error) throw new Error(`Could not look up the report: ${error.message}`);
  const report = (data as SharedReportRow[] | null)?.[0];
  if (!report) return null;
  return {
    id: report.id,
    code: report.code,
    panel: report.panel,
    status: report.status,
    qualityStatus: report.quality_status,
    qualityIssues: report.quality_issues,
    ocrStatus: report.ocr_status,
    ocrPreview: report.ocr_preview,
    ocrText: report.ocr_text,
    analysis: report.analysis_result,
    reviewStatus: report.review_status,
    reviewDecision: report.review_decision,
    reviewNotes: report.review_notes,
    displayName: report.display_name,
    createdAt: report.created_at,
  };
}

export function subscribeToUserScans(
  onChange: (scans: ScanRecord[]) => void,
  onError: (error: Error) => void,
) {
  if (!isSupabaseConfigured) {
    onError(new Error("Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY."));
    return () => undefined;
  }

  const client = requireSupabase();
  let cancelled = false;
  let channel: RealtimeChannel | null = null;

  async function loadScans(userId: string) {
    const fullResult = await client
      .from("scans")
      .select("id,current_panel,status,analysis_status,review_status,review_decision,review_notes,display_name,analysis_result,image_path,created_at")
      .eq("owner_uid", userId)
      .order("created_at", { ascending: false });
    let data: ScanRow[] | ScanRowWithoutReview[];
    let reviewSchemaNeedsMigration = false;
    if (fullResult.error) {
      const missingReviewColumn =
        /(?:column .*review_(?:decision|notes).*does not exist|could not find the ['"]review_(?:decision|notes)['"] column)/i
          .test(fullResult.error.message);
      if (!missingReviewColumn) {
        throw new Error(`Could not load scans: ${fullResult.error.message}`);
      }

      const legacyResult = await client
        .from("scans")
        .select("id,current_panel,status,analysis_status,display_name,analysis_result,image_path,created_at")
        .eq("owner_uid", userId)
        .order("created_at", { ascending: false });
      if (legacyResult.error) {
        throw new Error(`Could not load scans: ${legacyResult.error.message}`);
      }
      data = legacyResult.data as ScanRowWithoutReview[];
      reviewSchemaNeedsMigration = true;
    } else {
      data = fullResult.data as ScanRow[];
    }

    const scans = await Promise.all(data.map(async (scan) => {
      const { data: signedImage, error: signedUrlError } = await client.storage
        .from(STORAGE_BUCKET)
        .createSignedUrl(scan.image_path, SIGNED_URL_TTL_SECONDS);
      if (signedUrlError) throw new Error(`Could not load a scan image: ${signedUrlError.message}`);
      const analysis = scan.analysis_result;
      return {
        id: scan.id,
        panel: scan.current_panel,
        status: scan.status,
        analysisStatus: scan.analysis_status,
        reviewStatus: "review_status" in scan
          ? scan.review_status
          : analysis?.review_required ? "pending" : "not_required",
        reviewDecision: "review_decision" in scan ? scan.review_decision : null,
        reviewNotes: "review_notes" in scan ? scan.review_notes : "",
        displayName: scan.display_name,
        analysis,
        imageUrl: signedImage.signedUrl,
        createdAt: scan.created_at,
      };
    }));
    if (!cancelled) {
      onChange(scans);
      if (reviewSchemaNeedsMigration) {
        onError(new Error(
          "Scans and analysis are loaded, but this database is missing review_decision/review_notes. Apply supabase/schema.sql to enable saved human reviews.",
        ));
      }
    }
  }

  void ensureAnonymousUser(client)
    .then((userId) => {
      if (cancelled) return;
      const refreshScans = () => {
        void loadScans(userId).catch((error: unknown) => {
          onError(error instanceof Error ? error : new Error("Could not load scan sessions."));
        });
      };
      refreshScans();
      channel = client
        .channel(`scans:${userId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "scans", filter: `owner_uid=eq.${userId}` },
          refreshScans,
        )
        .subscribe((status) => {
          if (!cancelled && (status === "CHANNEL_ERROR" || status === "TIMED_OUT")) {
            onError(new Error(`Supabase live scan updates failed: ${status}.`));
          }
        });
    })
    .catch((error: unknown) => {
      onError(error instanceof Error ? error : new Error("Could not start the Supabase session."));
    });

  return () => {
    cancelled = true;
    if (channel) void client.removeChannel(channel);
  };
}
