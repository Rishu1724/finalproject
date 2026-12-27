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

export interface ScanRecord {
  readonly id: string;
  readonly panel: string;
  readonly status: ScanStage;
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
  readonly displayName: string;
  readonly createdAt?: string;
}

interface AnalysisResult {
  quality: { status: string; issues: string[] };
  ocr: { status: string; text: string };
}

interface ScanRow {
  id: string;
  current_panel: string;
  status: ScanStage;
  image_path: string;
  created_at: string;
}

interface SharedReportRow {
  id: string;
  code: string;
  panel: string;
  status: string;
  quality_status: string;
  quality_issues: string[];
  ocr_status: string;
  ocr_preview: string;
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

export async function analyseScanWithBackend(file: File, panel: string): Promise<AnalysisResult> {
  const formData = new FormData();
  formData.append("image", file);
  formData.append("panel", panel);
  formData.append("product_category", "packaged_food");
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
  const randomValues = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(randomValues, (value) => alphabet[value % alphabet.length]).join("");
}

export async function publishSharedReport(file: File, panel: string) {
  const client = requireSupabase();
  const displayName = window.localStorage.getItem("metricheck_display_name")?.trim() ?? "";
  if (displayName.length < 2) throw new Error("Enter your real name before creating a report.");
  const userId = await ensureAnonymousUser(client);
  const scanId = await createScanSession(file, panel);
  await addScanStage(scanId, "quality_check", "Checking image quality and reading the label.");
  const analysis = await analyseScanWithBackend(file, panel);
  const code = createReportCode();
  const { data, error } = await client
    .from("shared_reports")
    .insert({
      code,
      owner_uid: userId,
      scan_id: scanId,
      display_name: displayName,
      panel,
      status: analysis.quality.status === "needs_retake" ? "action_needed" : "needs_human_review",
      quality_status: analysis.quality.status,
      quality_issues: analysis.quality.issues,
      ocr_status: analysis.ocr.status,
      ocr_preview: analysis.ocr.text.slice(0, 1000),
    })
    .select("id")
    .single();
  if (error) throw new Error(`Analysis completed, but the report could not be saved: ${error.message}`);

  await addScanStage(
    scanId,
    analysis.quality.status === "needs_retake" ? "action_needed" : "reading_label",
    analysis.quality.issues[0] ?? `OCR status: ${analysis.ocr.status}. Text requires confirmation.`,
  );
  return { id: data.id as string, code };
}

export async function lookupSharedReport(code: string): Promise<SharedReport | null> {
  const client = requireSupabase();
  if (code.trim().length !== 6) return null;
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
    const { data, error } = await client
      .from("scans")
      .select("id,current_panel,status,image_path,created_at")
      .eq("owner_uid", userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(`Could not load scans: ${error.message}`);

    const scans = await Promise.all((data as ScanRow[]).map(async (scan) => {
      const { data: signedImage, error: signedUrlError } = await client.storage
        .from(STORAGE_BUCKET)
        .createSignedUrl(scan.image_path, SIGNED_URL_TTL_SECONDS);
      if (signedUrlError) throw new Error(`Could not load a scan image: ${signedUrlError.message}`);
      return {
        id: scan.id,
        panel: scan.current_panel,
        status: scan.status,
        imageUrl: signedImage.signedUrl,
        createdAt: scan.created_at,
      };
    }));
    if (!cancelled) onChange(scans);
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
