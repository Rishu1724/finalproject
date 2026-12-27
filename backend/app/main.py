from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from io import BytesIO
import json
import os
from pathlib import Path
import re
from typing import Optional
from urllib.parse import urlparse
from uuid import uuid4

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, ImageOps, ImageStat, UnidentifiedImageError
from starlette.concurrency import run_in_threadpool

from .expiry_tampering import analyze_expiry_tampering, load_verified_reference
from .label_fields import extract_label_fields
from .ocr import recognize_label, runtime_health

try:
    import pytesseract
except ImportError:
    pytesseract = None

TESSERACT_ERRORS = (
    (pytesseract.TesseractError,) if pytesseract is not None else ()
)

PROJECT_ROOT = Path(__file__).resolve().parents[2]
MANIFEST_PATH = PROJECT_ROOT / "legal-sources" / "source-manifest.json"
ACTIVE_RULES_DIR = PROJECT_ROOT / "rules" / "active"
ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}
MAX_UPLOAD_BYTES = 12 * 1024 * 1024
OFFICIAL_SOURCE_DOMAINS = {
    "fssai.gov.in",
    "consumeraffairs.nic.in",
    "indiacode.nic.in",
    "egazette.gov.in",
}
AUTHORITY_DOMAINS = {
    "Food Safety and Standards Authority of India": {"fssai.gov.in"},
    "Department of Consumer Affairs, Government of India": {"consumeraffairs.nic.in"},
    "Government of India": {"indiacode.nic.in", "egazette.gov.in"},
}
DEPLOYED_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.getenv("CORS_ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]


@dataclass(frozen=True)
class ApprovedRule:
    rule_id: str
    version: str
    title: str
    field: str
    product_category: str
    panels: tuple[str, ...]
    evidence_pattern: str
    requirement: str
    authority: str
    source_title: str
    provision: str
    source_url: str
    reviewer: str
    verified_at: str

    @classmethod
    def from_dict(cls, value: object) -> ApprovedRule:
        if not isinstance(value, dict):
            raise ValueError("A rule file must contain one JSON object.")

        required_text = (
            "rule_id",
            "version",
            "title",
            "field",
            "product_category",
            "evidence_pattern",
            "requirement",
            "authority",
            "source_title",
            "provision",
            "source_url",
            "verification_status",
            "reviewer",
            "verified_at",
        )
        if any(not isinstance(value.get(key), str) or not value[key].strip() for key in required_text):
            raise ValueError("A rule is missing a required non-empty text field.")
        if value["verification_status"] != "human_verified":
            raise ValueError("Only human-verified rules may be placed in rules/active.")

        raw_panels = value.get("panels")
        if (
            not isinstance(raw_panels, list)
            or not raw_panels
            or any(not isinstance(panel, str) or not panel.strip() for panel in raw_panels)
        ):
            raise ValueError("A rule must define one or more applicable panels.")

        source_url = value["source_url"].strip()
        parsed_url = urlparse(source_url)
        hostname = (parsed_url.hostname or "").lower()
        if parsed_url.scheme != "https" or not any(
            hostname == domain or hostname.endswith(f".{domain}")
            for domain in OFFICIAL_SOURCE_DOMAINS
        ):
            raise ValueError("A rule source URL must use an approved official government domain.")
        authority_domains = AUTHORITY_DOMAINS.get(value["authority"].strip(), set())
        if not any(
            hostname == domain or hostname.endswith(f".{domain}")
            for domain in authority_domains
        ):
            raise ValueError("The rule authority must match the official source domain.")

        try:
            re.compile(value["evidence_pattern"], re.IGNORECASE)
        except re.error as error:
            raise ValueError(f"Invalid evidence pattern: {error}") from error

        return cls(
            rule_id=value["rule_id"].strip(),
            version=value["version"].strip(),
            title=value["title"].strip(),
            field=value["field"].strip(),
            product_category=value["product_category"].strip(),
            panels=tuple(panel.strip() for panel in raw_panels),
            evidence_pattern=value["evidence_pattern"],
            requirement=value["requirement"].strip(),
            authority=value["authority"].strip(),
            source_title=value["source_title"].strip(),
            provision=value["provision"].strip(),
            source_url=source_url,
            reviewer=value["reviewer"].strip(),
            verified_at=value["verified_at"].strip(),
        )


app = FastAPI(
    title="MetriCheck AI API",
    version="0.1.0",
    description="Evidence-first packaged-food label inspection API.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        *DEPLOYED_ORIGINS,
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    allow_origin_regex=(
        r"http://(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|"
        r"192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+):5173"
    ),
)


def load_active_rules() -> list[ApprovedRule]:
    rules: list[ApprovedRule] = []
    for rule_path in sorted(ACTIVE_RULES_DIR.glob("*.json")):
        try:
            raw_rule = json.loads(rule_path.read_text(encoding="utf-8"))
            rules.append(ApprovedRule.from_dict(raw_rule))
        except (OSError, json.JSONDecodeError, TypeError, ValueError) as error:
            raise RuntimeError(f"Could not load active rule {rule_path.name}: {error}") from error
    return rules


def load_source_references() -> list[dict[str, str | None]]:
    try:
        manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise RuntimeError(f"Could not read legal source manifest: {error}") from error

    references: list[dict[str, str | None]] = []
    for source in manifest.get("sources", []):
        references.append(
            {
                "authority": source.get("authority"),
                "title": source.get("title"),
                "status": source.get("status"),
                "source_url": source.get("official_url"),
            }
        )
    for document in manifest.get("documents", []):
        references.append(
            {
                "authority": document.get("authority"),
                "title": document.get("document_title"),
                "status": document.get("verification_status"),
                "source_url": document.get("official_url"),
            }
        )
    return references


def evaluate_approved_rules(
    ocr_text: str,
    panel: str,
    product_category: str,
    rules: list[ApprovedRule],
) -> dict[str, object]:
    applicable_rules = [
        rule
        for rule in rules
        if rule.product_category == product_category and panel in rule.panels
    ]
    if not applicable_rules:
        if not rules:
            title = "No verified regulatory rules are active"
            explanation = (
                "The active rule catalog is empty, so no FSSAI or Legal Metrology "
                "compliance checks ran. OCR and expiry findings are reported separately."
            )
        else:
            title = "No approved rule applies to this panel"
            explanation = (
                "No human-verified source-linked rule covers this product category "
                "and panel, so no compliance pass or failure can be determined."
            )
        return {
            "status": "needs_human_review",
            "review_required": True,
            "fields": [],
            "findings": [
                {
                    "kind": "rule_coverage",
                    "status": "needs_human_review",
                    "title": title,
                    "field": None,
                    "observed_text": None,
                    "requirement": None,
                    "explanation": explanation,
                    "rule_id": None,
                    "version": None,
                    "authority": None,
                    "source_title": None,
                    "provision": None,
                    "source_url": None,
                }
            ],
            "rules_applied": [],
        }

    fields: list[dict[str, object]] = []
    findings: list[dict[str, object]] = []
    rules_applied: list[dict[str, str]] = []
    has_failure = False

    for rule in applicable_rules:
        match = re.search(rule.evidence_pattern, ocr_text, re.IGNORECASE)
        if match:
            status = "passed"
            observed_text = match.group(0).strip()
            explanation = "Required candidate text was detected; confirm it against the package image."
            fields.append(
                {
                    "name": rule.field,
                    "value": observed_text,
                    "status": "candidate",
                    "rule_id": rule.rule_id,
                }
            )
        else:
            status = "flagged"
            observed_text = None
            has_failure = True
            explanation = (
                "The required text was not detected in this panel's OCR output. "
                "OCR can miss visible text, so a reviewer must verify the full package."
            )

        finding = {
            "kind": "rule_check",
            "status": status,
            "title": rule.title,
            "field": rule.field,
            "observed_text": observed_text,
            "requirement": rule.requirement,
            "explanation": explanation,
            "rule_id": rule.rule_id,
            "version": rule.version,
            "authority": rule.authority,
            "source_title": rule.source_title,
            "provision": rule.provision,
            "source_url": rule.source_url,
        }
        findings.append(finding)
        rules_applied.append(
            {
                "rule_id": rule.rule_id,
                "version": rule.version,
                "title": rule.title,
                "status": status,
                "authority": rule.authority,
                "source_title": rule.source_title,
                "provision": rule.provision,
                "source_url": rule.source_url,
            }
        )

    return {
        "status": "flagged" if has_failure else "passed",
        "review_required": has_failure,
        "fields": fields,
        "findings": findings,
        "rules_applied": rules_applied,
    }


def build_product_assessment(
    status: str,
    review_required: bool,
    expiry_tampering: dict[str, object],
    findings: list[dict[str, object]],
    ocr_status: str = "completed",
    quality_issues: list[str] | None = None,
    rules_applied_count: int = 0,
) -> dict[str, str]:
    expiry_assessment = expiry_tampering.get("expiry_assessment")
    expiry_status = (
        expiry_assessment.get("status")
        if isinstance(expiry_assessment, dict)
        else None
    )
    visual_status = expiry_tampering.get("visual_assessment")
    misprint_flag = bool(expiry_tampering.get("misprint_detected")) or visual_status in {
        "low_suspicion",
        "medium_suspicion",
        "high_suspicion",
    }
    if expiry_status == "appears_expired":
        explanation = (
            expiry_assessment.get("explanation")
            if isinstance(expiry_assessment, dict)
            else ""
        )
        if misprint_flag:
            explanation = (
                f"{explanation} A possible misprint or print inconsistency was also detected "
                "in the date region; confirm both against the original package."
            )
        return {
            "status": "expired",
            "label": "Expired — printed use-by date has passed",
            "explanation": str(explanation),
        }
    if misprint_flag:
        reasons = expiry_tampering.get("reasons")
        return {
            "status": "possible_tampering",
            "label": "Misprint / possible tampering detected — verify package",
            "explanation": (
                " ".join(str(reason) for reason in reasons)
                if isinstance(reasons, list) and reasons
                else "Visual print inconsistencies suggest a misprint or possible overwriting on the expiry date."
            ),
        }
    if status == "passed" and not review_required:
        return {
            "status": "passed",
            "label": "Passed — approved checks passed",
            "explanation": (
                "Applicable approved rule checks passed and no expiry-date warning "
                "or misprint signal was detected. This is not product authentication."
            ),
        }
    if (
        status != "flagged"
        and ocr_status == "completed"
        and not (quality_issues or [])
        and expiry_status == "not_expired"
        and visual_status == "no_suspicious_visual_inconsistency"
    ):
        detected_date = expiry_tampering.get("expiry_date_detected") or "the detected date"
        extra_note = (
            " Approved regulatory rule checks are not yet active, so confirm other mandatory declarations manually."
            if rules_applied_count == 0
            else ""
        )
        return {
            "status": "passed",
            "label": "Passed screening — valid date & no misprint detected",
            "explanation": (
                f"The detected use-by/expiry date ({detected_date}) is valid and in the future, "
                f"and no visual misprint or overwriting crossed the thresholds.{extra_note}"
            ),
        }
    if status == "flagged":
        flagged_findings = [
            str(finding.get("explanation", ""))
            for finding in findings
            if finding.get("status") == "flagged"
        ]
        return {
            "status": "needs_human_review",
            "label": "Potential issue detected — human review required",
            "explanation": " ".join(flagged_findings)
            or "A potential rule discrepancy needs a human to verify it against the package.",
        }
    return {
        "status": "needs_human_review",
        "label": "Unable to verify automatically — human review required",
        "explanation": (
            "OCR, image quality, expiry-date context, or approved-rule coverage is "
            "insufficient for a reliable pass or failure."
        ),
    }


def _include_localized_expiry_in_ocr_text(
    ocr_text: str,
    expiry_tampering: dict[str, object],
) -> str:
    if (
        expiry_tampering.get("date_localization_method") != "expiry_label_crop_ocr"
        or expiry_tampering.get("date_context") != "expiry_labelled"
        or not isinstance(expiry_tampering.get("expiry_date_detected"), str)
    ):
        return ocr_text

    expiry_date = str(expiry_tampering["expiry_date_detected"])
    lines = ocr_text.splitlines()
    label_pattern = re.compile(
        r"\b(?:exp(?:iry|iration)?|use\s*by|best\s*before|best\s*by|consume\s*before)\b",
        re.IGNORECASE,
    )
    inline_pattern = re.compile(
        r"(\b(?:exp(?:iry|iration)?|use\s*by|best\s*before|best\s*by|consume\s*before)\b\s*[:=]?\s*)[\d./-]+",
        re.IGNORECASE,
    )
    for index, line in enumerate(lines):
        if not label_pattern.search(line):
            continue
        inline_match = inline_pattern.search(line)
        if inline_match:
            lines[index] = inline_pattern.sub(
                rf"\g<1>{expiry_date}",
                line,
                count=1,
            )
            return "\n".join(lines)
        for date_index in range(index + 1, min(len(lines), index + 4)):
            if re.fullmatch(r"[\d\s./:-]+", lines[date_index].strip()) and re.search(
                r"\d",
                lines[date_index],
            ):
                lines[date_index] = expiry_date
                return "\n".join(lines)
        lines.insert(index + 1, expiry_date)
        return "\n".join(lines)

    return ocr_text


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "metricheck-api", **runtime_health()}


@app.get("/api/v1/rules")
def list_rules() -> dict[str, object]:
    rules = load_active_rules()
    return {
        "rules": [asdict(rule) for rule in rules],
        "message": (
            "No executable rules are active until an official source and "
            "human verification record are complete."
            if not rules
            else None
        ),
    }


def _process_scan_sync(
    content: bytes,
    filename: str | None,
    content_type: str | None,
    panel: str,
    product_category: str,
    product_reference_id: str | None,
) -> dict[str, object]:
    try:
        opened = Image.open(BytesIO(content))
        image_data = ImageOps.exif_transpose(opened).convert("RGB")
    except (OSError, UnidentifiedImageError, ValueError) as error:
        raise HTTPException(status_code=400, detail="The uploaded file is not a readable image.") from error

    width, height = image_data.size
    brightness = ImageStat.Stat(image_data.convert("L")).mean[0]
    quality_issues: list[str] = []
    if max(width, height) < 720:
        quality_issues.append("Capture a closer image so label text is larger.")
    if brightness < 30:
        quality_issues.append("Retake the panel with more light.")
    elif brightness > 246:
        quality_issues.append("Reduce glare or direct reflection.")

    ocr_result = recognize_label(image_data)
    ocr_text = ocr_result.text
    ocr_status = ocr_result.status
    ocr_error = ocr_result.error
    ocr_data = ocr_result.data
    ocr_word_boxes_status = ocr_result.word_boxes_status
    ocr_word_boxes_error = ocr_result.word_boxes_error

    try:
        reference_image, reference_metadata = load_verified_reference(product_reference_id)
    except ValueError as error:
        raise HTTPException(status_code=500, detail=str(error)) from error

    try:
        expiry_tampering = analyze_expiry_tampering(
            image=image_data,
            ocr_data=ocr_data,
            quality_issues=quality_issues,
            ocr_localization_error=ocr_error or ocr_word_boxes_error,
            product_reference_id=product_reference_id.strip() if product_reference_id else None,
            reference_image=reference_image,
            reference_metadata=reference_metadata,
            ocr_available=(ocr_status != "runtime_not_installed"),
        )
    except TESSERACT_ERRORS + (OSError,) as error:
        raise HTTPException(
            status_code=500,
            detail=f"Tesseract character segmentation failed during expiry analysis: {error}",
        ) from error
    ocr_text = _include_localized_expiry_in_ocr_text(ocr_text, expiry_tampering)
    for issue in expiry_tampering["image_quality"]["issues"]:
        if issue not in quality_issues:
            quality_issues.append(issue)

    rules = load_active_rules()
    if quality_issues:
        evaluation: dict[str, object] = {
            "status": "needs_human_review",
            "review_required": True,
            "fields": [],
            "findings": [
                {
                    "kind": "image_quality",
                    "status": "needs_human_review",
                    "title": "Clearer image required before rule checks",
                    "field": None,
                    "observed_text": None,
                    "requirement": None,
                    "explanation": issue,
                    "rule_id": None,
                    "version": None,
                    "authority": None,
                    "source_title": None,
                    "provision": None,
                    "source_url": None,
                }
                for issue in quality_issues
            ],
            "rules_applied": [],
        }
    elif ocr_status != "completed":
        evaluation = {
            "status": "needs_human_review",
            "review_required": True,
            "fields": [],
            "findings": [
                {
                    "kind": "ocr",
                    "status": "needs_human_review",
                    "title": "OCR text is not available for rule checks",
                    "field": None,
                    "observed_text": None,
                    "requirement": None,
                    "explanation": (
                        "The OCR runtime did not return readable text. "
                        f"OCR status: {ocr_status}. No compliance checks were run."
                    ),
                    "rule_id": None,
                    "version": None,
                    "authority": None,
                    "source_title": None,
                    "provision": None,
                    "source_url": None,
                }
            ],
            "rules_applied": [],
        }
    else:
        evaluation = evaluate_approved_rules(ocr_text, panel, product_category, rules)

    findings = list(evaluation["findings"])
    expiry_date_value = expiry_tampering.get("expiry_date_detected")
    ocr_candidate_fields = extract_label_fields(
        ocr_text,
        expiry_date_value if isinstance(expiry_date_value, str) else None,
    )
    fields = [*evaluation["fields"], *ocr_candidate_fields]
    if expiry_tampering["status"] != "no_suspicious_visual_inconsistency":
        findings.append(
            {
                "kind": "expiry_tampering",
                "status": "needs_human_review",
                "title": "Expiry-date print consistency",
                "field": "expiry_date",
                "observed_text": expiry_tampering["expiry_date_detected"],
                "requirement": None,
                "explanation": " ".join(expiry_tampering["reasons"]),
                "rule_id": None,
                "version": None,
                "authority": None,
                "source_title": None,
                "provision": None,
                "source_url": None,
            }
        )
    expiry_assessment = expiry_tampering["expiry_assessment"]
    if expiry_assessment["status"] == "appears_expired":
        findings.append(
            {
                "kind": "expiry_date",
                "status": "needs_human_review",
                "title": "Printed use-by date appears expired",
                "field": "expiry_date",
                "observed_text": expiry_tampering["expiry_date_detected"],
                "requirement": None,
                "explanation": expiry_assessment["explanation"],
                "rule_id": None,
                "version": None,
                "authority": None,
                "source_title": None,
                "provision": None,
                "source_url": None,
            }
        )
    review_required = bool(evaluation["review_required"]) or bool(
        expiry_tampering["manual_verification_required"]
    )
    overall_status = evaluation["status"]
    if expiry_tampering["manual_verification_required"] and overall_status != "flagged":
        overall_status = "needs_human_review"
    product_assessment = build_product_assessment(
        overall_status,
        review_required,
        expiry_tampering,
        findings,
        ocr_status=ocr_status,
        quality_issues=quality_issues,
        rules_applied_count=len(evaluation["rules_applied"]),
    )

    return {
        "scan_id": f"scan_{uuid4().hex[:12]}",
        "captured_at": datetime.now(timezone.utc).isoformat(),
        "panel": panel,
        "product_category": product_category,
        "image": {
            "filename": filename or "package-image",
            "content_type": content_type,
            "bytes": len(content),
        },
        "status": overall_status,
        "review_required": review_required,
        "product_assessment": product_assessment,
        "quality": {
            "width": width,
            "height": height,
            "brightness": round(brightness, 1),
            "issues": quality_issues,
            "status": "needs_retake" if quality_issues else "acceptable_candidate",
        },
        "ocr": {
            "status": ocr_status,
            "text": ocr_text,
            "error": ocr_error,
            "word_boxes_status": ocr_word_boxes_status,
            "word_boxes_error": ocr_word_boxes_error,
            "message": "OCR text is candidate evidence and requires confirmation.",
        },
        "expiry_tampering": expiry_tampering,
        "fields": fields,
        "findings": findings,
        "rules_applied": evaluation["rules_applied"],
        "source_references": load_source_references(),
        "source_manifest": str(MANIFEST_PATH.relative_to(PROJECT_ROOT)),
    }


@app.post("/api/v1/scans/analyze")
async def analyze_scan(
    image: UploadFile = File(...),
    panel: str = Form(...),
    product_category: str = Form(...),
    product_reference_id: Optional[str] = Form(default=None),
) -> dict[str, object]:
    if image.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=415,
            detail="Upload a JPEG, PNG, or WebP package image.",
        )

    content = await image.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image must be 12 MB or smaller.")
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded image is empty.")
    if product_reference_id is not None and len(product_reference_id.strip()) > 120:
        raise HTTPException(status_code=400, detail="Product reference ID must be 120 characters or fewer.")

    return await run_in_threadpool(
        _process_scan_sync,
        content,
        image.filename,
        image.content_type,
        panel,
        product_category,
        product_reference_id,
    )
