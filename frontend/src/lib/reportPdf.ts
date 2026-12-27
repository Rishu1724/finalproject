import { jsPDF } from "jspdf";
import type { AnalysisResult } from "./scanStore";

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN = 16;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;

function normalize(value: string | null | undefined) {
  return value?.replaceAll("_", " ").trim() || "Not available";
}

function formatDate(value: string | null | undefined) {
  if (!value) return "Not available";
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? value : parsed.toLocaleString();
}

export function createAnalysisPdf(analysis: AnalysisResult) {
  const pdf = new jsPDF({ format: "a4", unit: "mm" });
  pdf.setProperties({
    title: `MetriCheck review report ${analysis.scan_id}`,
    subject: "Food package label and expiry-print review",
    creator: "MetriCheck AI",
  });

  let y = 18;

  function ensureSpace(height: number) {
    if (y + height > PAGE_HEIGHT - 18) {
      pdf.addPage();
      y = 18;
    }
  }

  function paragraph(
    text: string,
    options: { readonly bold?: boolean; readonly color?: [number, number, number]; readonly size?: number } = {},
  ) {
    pdf.setFont("helvetica", options.bold ? "bold" : "normal");
    pdf.setFontSize(options.size ?? 9);
    pdf.setTextColor(...(options.color ?? [45, 52, 61]));
    const lines = pdf.splitTextToSize(text || "Not available", CONTENT_WIDTH);
    const height = lines.length * 4.5 + 2;
    ensureSpace(height);
    pdf.text(lines, MARGIN, y);
    y += height;
  }

  function section(number: string, title: string) {
    ensureSpace(13);
    y += 2;
    pdf.setFillColor(237, 243, 255);
    pdf.roundedRect(MARGIN, y - 4.5, CONTENT_WIDTH, 9, 2, 2, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10);
    pdf.setTextColor(31, 66, 120);
    pdf.text(`${number}. ${title}`, MARGIN + 3, y + 1);
    y += 10;
  }

  function keyValue(label: string, value: string) {
    paragraph(`${label}: ${value}`, { size: 9 });
  }

  paragraph("METRICHECK AI", { bold: true, color: [31, 66, 120], size: 11 });
  paragraph("PACKAGE PRINT AND EXPIRY REVIEW REPORT", { bold: true, size: 15 });
  paragraph(`Analysis status: ${normalize(analysis.expiry_tampering?.status_label ?? analysis.status)}`, {
    bold: true,
    color: analysis.review_required ? [156, 74, 14] : [30, 112, 73],
    size: 11,
  });
  paragraph(
    analysis.review_required
      ? "HUMAN REVIEW REQUIRED - automated image analysis is evidence for review, not proof of counterfeiting."
      : "Automated review summary - this report does not authenticate the product.",
    { bold: true, color: [156, 74, 14] },
  );
  paragraph(`Generated: ${new Date().toLocaleString()}`, { size: 8 });

  section("1", "Scan and image details");
  keyValue("Scan ID", analysis.scan_id);
  keyValue("Captured", formatDate(analysis.captured_at));
  keyValue("Panel", analysis.panel);
  keyValue("Product category", analysis.product_category);
  keyValue("Image file", analysis.image.filename);
  keyValue("Image dimensions", `${analysis.quality.width} x ${analysis.quality.height}px`);

  section("2", "Automated findings");
  if (analysis.findings.length === 0) {
    paragraph("No rule findings were returned.");
  }
  analysis.findings.forEach((finding, index) => {
    paragraph(`Finding ${index + 1}: ${finding.title} - ${normalize(finding.status)}`, { bold: true });
    if (finding.observed_text) keyValue("Observed text", finding.observed_text);
    if (finding.requirement) keyValue("Requirement", finding.requirement);
    paragraph(finding.explanation);
    if (finding.authority || finding.source_title || finding.provision) {
      paragraph(
        `Source: ${[finding.authority, finding.source_title, finding.provision].filter(Boolean).join(" | ")}`,
        { size: 8 },
      );
    }
    if (finding.source_url) paragraph(finding.source_url, { size: 8, color: [31, 66, 120] });
  });
  if (analysis.source_references.length) {
    paragraph("Available official source catalogue:", { bold: true });
    analysis.source_references.forEach((source, index) => {
      paragraph(
        `Source ${index + 1}: ${[source.authority, source.title, normalize(source.status)].filter(Boolean).join(" | ")}`,
        { size: 8 },
      );
      if (source.source_url) paragraph(source.source_url, { size: 8, color: [31, 66, 120] });
    });
  }

  const expiry = analysis.expiry_tampering;
  section("3", "Expiry date and OCR interpretation");
  keyValue("Date candidate", expiry?.expiry_date_detected ?? "No date localized");
  keyValue("Localization method", normalize(expiry?.date_localization_method));
  keyValue("Date context", normalize(expiry?.date_context));
  keyValue("Date assessment", normalize(expiry?.expiry_assessment?.status));
  if (expiry?.expiry_assessment) {
    keyValue("Parsed date", expiry.expiry_assessment.parsed_date ?? "Not safely parsed");
    keyValue("Evaluation date", expiry.expiry_assessment.evaluation_date);
    paragraph(expiry.expiry_assessment.explanation);
  }

  section("4", "Numbered human-review checklist");
  const regions = expiry?.suspicious_print_regions ?? [];
  if (regions.length === 0) {
    paragraph("Review item 1: Inspect the printed date area on the original package and record whether any overwrite is visible.");
    paragraph("Review item 2: Verify which printed date is the use-by/expiry date; OCR did not independently identify its label.");
  } else {
    regions.forEach((region, index) => {
      paragraph(`Review item ${index + 1}: Possible overwriting / joined ink in the highlighted print region.`, {
        bold: true,
        color: [156, 74, 14],
      });
      paragraph(region.reason);
      keyValue("Marked image coordinates", region.box.join(", "));
      if (region.component_area_px !== undefined && region.median_component_area_px !== undefined) {
        keyValue(
          "Ink-component area",
          `${region.component_area_px}px2; nearby median ${region.median_component_area_px}px2`,
        );
      }
      if (region.component_height_px !== undefined && region.median_component_height_px !== undefined) {
        keyValue(
          "Ink-component height",
          `${region.component_height_px}px; nearby median ${region.median_component_height_px}px`,
        );
      }
    });
    paragraph(`Review item ${regions.length + 1}: Confirm whether ${expiry?.expiry_date_detected ?? "the OCR date"} is the expiry/use-by date from its printed label.`);
    paragraph(`Review item ${regions.length + 2}: Compare the original package and lot/batch details, then select a reviewer outcome and add notes.`);
  }
  if (expiry?.reasons.length) {
    paragraph("Automated observations:", { bold: true });
    expiry.reasons.forEach((reason, index) => paragraph(`${index + 1}. ${reason}`, { size: 8 }));
  }

  section("5", "Printing style and character measurements");
  keyValue("Visual assessment", normalize(expiry?.visual_assessment));
  keyValue("Font consistency", normalize(expiry?.font_consistency.status));
  keyValue("Alignment consistency", normalize(expiry?.alignment_consistency.status));
  keyValue("Character spacing", normalize(expiry?.character_spacing.status));
  keyValue("Printing consistency", normalize(expiry?.printing_consistency.status));
  keyValue(
    "Digit segmentation",
    `${expiry?.character_measurements.length ?? 0} of ${expiry?.expiry_date_detected?.replace(/\D/g, "").length ?? 0} date digits measured`,
  );
  if (expiry?.font_consistency.observations) {
    expiry.font_consistency.observations.forEach((observation) => paragraph(observation, { size: 8 }));
  }
  if (expiry?.character_measurements.length) {
    ensureSpace(10 + expiry.character_measurements.length * 6);
    const columns = [
      { label: "Pos", width: 12 },
      { label: "Digit", width: 16 },
      { label: "Height px", width: 24 },
      { label: "Stroke/H", width: 25 },
      { label: "Ink density", width: 25 },
      { label: "Contrast", width: 25 },
      { label: "Texture SD", width: 26 },
    ];
    let x = MARGIN;
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7);
    pdf.setFillColor(240, 242, 246);
    pdf.rect(MARGIN, y - 3.5, CONTENT_WIDTH, 6, "F");
    columns.forEach((column) => {
      pdf.text(column.label, x + 1, y);
      x += column.width;
    });
    y += 5;
    pdf.setFont("helvetica", "normal");
    expiry.character_measurements.forEach((measurement) => {
      ensureSpace(6);
      const values = [
        String(measurement.position + 1),
        measurement.character,
        String(measurement.height_px),
        String(measurement.stroke_width_over_height),
        String(measurement.ink_density),
        measurement.contrast === null ? "n/a" : String(measurement.contrast),
        measurement.background_texture_stddev === null
          ? "n/a"
          : String(measurement.background_texture_stddev),
      ];
      let columnX = MARGIN;
      values.forEach((value, index) => {
        pdf.text(value, columnX + 1, y);
        columnX += columns[index].width;
      });
      y += 5;
    });
  }

  section("6", "Highlighted image evidence");
  if (expiry?.heatmap_png_base64) {
    const imageData = `data:image/png;base64,${expiry.heatmap_png_base64}`;
    const imageProperties = pdf.getImageProperties(imageData);
    const imageHeight = Math.min(
      76,
      CONTENT_WIDTH * imageProperties.height / imageProperties.width,
    );
    ensureSpace(imageHeight + 8);
    pdf.addImage(
      imageData,
      "PNG",
      MARGIN,
      y,
      CONTENT_WIDTH,
      imageHeight,
      undefined,
      "FAST",
    );
    y += imageHeight + 3;
    paragraph("Red highlight marks a measured pixel inconsistency; it is not proof that a person altered the package.", { size: 8 });
  } else {
    paragraph("No heatmap was produced because the date area could not be reliably localized.");
  }

  section("7", "OCR text captured from the image");
  paragraph(analysis.ocr.text || "No text was returned by the OCR engine.", { size: 8 });
  keyValue("OCR processing", normalize(analysis.ocr.status));
  keyValue("Word-box localization", normalize(analysis.ocr.word_boxes_status));

  section("8", "Reference comparison and reviewer record");
  keyValue("Manufacturer reference", normalize(expiry?.reference_comparison.status));
  paragraph(
    expiry?.reference_comparison.reason
      ?? "Manufacturer verification is unavailable unless a verified same-product reference is configured.",
  );
  keyValue("Reviewer name", "________________________________________");
  keyValue("Review date", "________________________________________");
  paragraph("[ ] Confirmed print concern   [ ] No visible print concern   [ ] Unable to verify");
  paragraph("Reviewer notes: ___________________________________________________________");
  paragraph("____________________________________________________________________________");

  for (let page = 1; page <= pdf.getNumberOfPages(); page += 1) {
    pdf.setPage(page);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(120, 126, 135);
    pdf.text("MetriCheck AI - evidence summary for human review; not a counterfeit determination.", MARGIN, PAGE_HEIGHT - 8);
    pdf.text(`${page} / ${pdf.getNumberOfPages()}`, PAGE_WIDTH - MARGIN, PAGE_HEIGHT - 8, { align: "right" });
  }

  return pdf;
}

export function downloadAnalysisPdf(analysis: AnalysisResult) {
  const pdf = createAnalysisPdf(analysis);
  const safeId = analysis.scan_id.replace(/[^a-zA-Z0-9_-]/g, "_");
  pdf.save(`metricheck-review-${safeId}.pdf`);
}
