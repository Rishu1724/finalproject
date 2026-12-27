from __future__ import annotations

import base64
from datetime import date, datetime
import hashlib
from io import BytesIO
import json
from pathlib import Path
import re
from statistics import median
from typing import Any, Mapping, Sequence
from zoneinfo import ZoneInfo

import cv2
import numpy as np
from PIL import Image, UnidentifiedImageError

from .ocr import _rotated_box_to_source

try:
    import pytesseract
except ImportError:
    pytesseract = None

PROJECT_ROOT = Path(__file__).resolve().parents[2]
REFERENCE_DIR = PROJECT_ROOT / "data" / "expiry_references"
REFERENCE_MANIFEST = REFERENCE_DIR / "manifest.json"
MONTH_LOOKUP = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}
MONTH_NAME_PATTERN = (
    r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|"
    r"jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
)
DATE_PATTERN = re.compile(
    rf"(?<!\d)(?P<date>\d{{1,2}}\s*[./-]\s*\d{{1,2}}\s*[./-]\s*\d{{2,4}}"
    rf"|\d{{4}}\s*[./-]\s*\d{{1,2}}\s*[./-]\s*\d{{1,2}}"
    rf"|\d{{1,2}}[\s./-]+{MONTH_NAME_PATTERN}[\s./-]+\d{{2,4}}"
    rf"|{MONTH_NAME_PATTERN}[\s./-]+\d{{2,4}}"
    rf"|\d{{1,2}}\s*[./-]\s*\d{{4}})(?!\d)",
    re.IGNORECASE,
)
COMPACT_LABELLED_DATE_PATTERN = re.compile(
    r"(?<!\d)(?P<day_month>\d{4})\s*[./-]?\s*(?P<year>\d{2,4})(?!\d)"
)
EXPIRY_LABEL_PATTERN = re.compile(
    r"\b(?:exp(?:iry|iration)?|use\s*by|best\s*before|best\s*by|consume\s*before)\b",
    re.IGNORECASE,
)
STATUS_LABELS = {
    "no_suspicious_visual_inconsistency": "No suspicious visual inconsistency detected",
    "low_suspicion": "Low suspicion",
    "medium_suspicion": "Medium suspicion",
    "high_suspicion": "High suspicion",
    "image_quality_insufficient": "Image quality insufficient",
    "manual_verification_required": "Manual verification required",
}


def load_verified_reference(
    product_reference_id: str | None,
) -> tuple[Image.Image | None, dict[str, str]]:
    if not product_reference_id or not product_reference_id.strip():
        return None, {
            "status": "unavailable",
            "reason": "No product reference ID was supplied; manufacturer verification is unavailable.",
        }
    if not REFERENCE_MANIFEST.exists():
        return None, {
            "status": "unavailable",
            "reason": "The server has no curated expiry-date reference catalog.",
        }

    try:
        manifest = json.loads(REFERENCE_MANIFEST.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"Could not read the expiry reference catalog: {error}") from error
    records = manifest.get("references") if isinstance(manifest, dict) else None
    if not isinstance(records, list):
        raise ValueError("The expiry reference catalog must contain a references list.")

    matching = [
        record
        for record in records
        if isinstance(record, dict)
        and record.get("product_reference_id") == product_reference_id.strip()
        and record.get("verification_status") == "human_verified"
    ]
    if not matching:
        return None, {
            "status": "unavailable",
            "reason": "No human-verified reference exists for this product reference ID.",
        }
    if len(matching) != 1:
        raise ValueError("The product reference ID matches more than one verified reference.")

    record = matching[0]
    image_path_value = record.get("image_path")
    expected_hash = record.get("sha256")
    if (
        not isinstance(image_path_value, str)
        or not isinstance(expected_hash, str)
        or not re.fullmatch(r"[0-9a-fA-F]{64}", expected_hash)
        or any(
            not isinstance(record.get(field), str) or not record[field].strip()
            for field in ("reference_id", "verified_by", "verified_at", "source")
        )
    ):
        raise ValueError(
            "The verified reference record must include provenance, an image path, and a SHA-256 hash."
        )

    reference_root = REFERENCE_DIR.resolve()
    image_path = (reference_root / image_path_value).resolve()
    try:
        image_path.relative_to(reference_root)
    except ValueError as error:
        raise ValueError("A reference image path must remain inside the reference catalog.") from error
    try:
        image_bytes = image_path.read_bytes()
    except OSError as error:
        raise ValueError(f"Could not read the verified reference image: {error}") from error
    actual_hash = hashlib.sha256(image_bytes).hexdigest()
    if actual_hash.lower() != expected_hash.lower():
        raise ValueError("The verified reference image hash does not match its catalog record.")
    try:
        reference_image = Image.open(BytesIO(image_bytes)).convert("RGB")
    except (OSError, UnidentifiedImageError, ValueError) as error:
        raise ValueError("The verified reference image is not readable.") from error

    return reference_image, {
        "status": "verified_reference_loaded",
        "product_reference_id": product_reference_id.strip(),
        "reference_id": str(record.get("reference_id", "")),
        "source": str(record.get("source", "")),
        "verification_status": str(record.get("verification_status", "")),
        "verified_by": str(record.get("verified_by", "")),
        "verified_at": str(record.get("verified_at", "")),
        "sha256": actual_hash,
    }


def _ocr_lines(data: Mapping[str, Sequence[Any]] | None) -> list[list[dict[str, Any]]]:
    if not data or not isinstance(data.get("text"), Sequence):
        return []
    lines: dict[tuple[int, int, int, int], list[dict[str, Any]]] = {}
    fields = ("text", "left", "top", "width", "height", "conf", "page_num", "block_num", "par_num", "line_num")
    if any(not isinstance(data.get(field), Sequence) for field in fields):
        return []
    count = len(data["text"])
    if any(len(data[field]) < count for field in fields):
        return []

    for index, raw_text in enumerate(data["text"]):
        text = str(raw_text).strip()
        if not text:
            continue
        try:
            token = {
                "text": text,
                "left": int(data["left"][index]),
                "top": int(data["top"][index]),
                "width": int(data["width"][index]),
                "height": int(data["height"][index]),
                "confidence": float(data["conf"][index]),
                "key": tuple(
                    int(data[field][index])
                    for field in ("page_num", "block_num", "par_num", "line_num")
                ),
            }
        except (TypeError, ValueError, OverflowError):
            continue
        if token["width"] <= 0 or token["height"] <= 0:
            continue
        lines.setdefault(token["key"], []).append(token)

    return list(lines.values())


def _parse_date_parts(value: str) -> tuple[date | None, str | None]:
    cleaned = re.sub(r"\s+", " ", value.strip())
    month_day_match = re.fullmatch(
        rf"(?P<day>\d{{1,2}})[\s./-]+(?P<mon>{MONTH_NAME_PATTERN})[\s./-]+(?P<year>\d{{2,4}})",
        cleaned,
        re.IGNORECASE,
    )
    if month_day_match:
        day = int(month_day_match.group("day"))
        month = MONTH_LOOKUP[month_day_match.group("mon").lower()]
        year = int(month_day_match.group("year"))
        if len(month_day_match.group("year")) == 2:
            year += 2000
        if not 1900 <= year <= 2099:
            return None, None
        try:
            return date(year, month, day), None
        except ValueError:
            return None, None

    month_only_match = re.fullmatch(
        rf"(?P<mon>{MONTH_NAME_PATTERN})[\s./-]+(?P<year>\d{{2,4}})",
        cleaned,
        re.IGNORECASE,
    )
    if month_only_match:
        month = MONTH_LOOKUP[month_only_match.group("mon").lower()]
        year = int(month_only_match.group("year"))
        if len(month_only_match.group("year")) == 2:
            year += 2000
        if not 1900 <= year <= 2099:
            return None, None
        return None, f"{year:04d}-{month:02d}"

    parts = re.split(r"[./-]", cleaned)
    try:
        if len(parts) == 2:
            month, year = (int(part) for part in parts)
            if not 1 <= month <= 12:
                return None, None
            if len(parts[1]) == 2:
                year += 2000
            if not 1900 <= year <= 2099:
                return None, None
            return None, f"{year:04d}-{month:02d}"
        if len(parts) == 3:
            if len(parts[0]) == 4:
                year, month, day = (int(part) for part in parts)
            else:
                day, month, raw_year = (int(part) for part in parts)
                if len(parts[2]) == 2:
                    year = 2000 + raw_year
                elif len(parts[2]) == 4:
                    year = raw_year
                else:
                    return None, None
            if not 1900 <= year <= 2099:
                return None, None
            return date(year, month, day), None
    except (ValueError, OverflowError):
        return None, None
    return None, None


def _is_valid_date(value: str) -> bool:
    parsed_date, month_value = _parse_date_parts(value)
    return parsed_date is not None or month_value is not None


def _valid_calendar_date(year: int, month: int, day: int) -> bool:
    try:
        date(year, month, day)
        return True
    except ValueError:
        return False


def _text_span_distance(first: tuple[int, int], second: tuple[int, int]) -> int:
    return max(0, first[0] - second[1], second[0] - first[1])


def _bbox_gap_squared(first: Sequence[int], second: Sequence[int]) -> int:
    horizontal_gap = max(0, first[0] - second[2], second[0] - first[2])
    vertical_gap = max(0, first[1] - second[3], second[1] - first[3])
    return horizontal_gap * horizontal_gap + vertical_gap * vertical_gap


def _assess_expiry_date(
    date_value: str | None,
    date_context: str | None,
    evaluation_date: date | None = None,
) -> dict[str, Any]:
    evaluation_date = evaluation_date or datetime.now(ZoneInfo("Asia/Kolkata")).date()
    if date_value is None:
        return {
            "status": "not_detected",
            "appears_expired": None,
            "parsed_date": None,
            "evaluation_date": evaluation_date.isoformat(),
            "explanation": "No unique use-by/expiry date was localized; check the package manually.",
        }
    if date_context != "expiry_labelled":
        return {
            "status": "needs_label_confirmation",
            "appears_expired": None,
            "parsed_date": None,
            "evaluation_date": evaluation_date.isoformat(),
            "explanation": (
                f"OCR detected {date_value}, but nearby text does not identify it as a "
                "use-by/expiry date. Confirm the date label before deciding whether the product is expired."
            ),
        }
    parsed_date, month_value = _parse_date_parts(date_value)
    if month_value is not None:
        return {
            "status": "manual_verification_required",
            "appears_expired": None,
            "parsed_date": month_value,
            "evaluation_date": evaluation_date.isoformat(),
            "explanation": (
                f"The detected expiry value {date_value} has month-level precision. "
                "Confirm the applicable date convention on the package before deciding whether it is expired."
            ),
        }
    if parsed_date is None:
        return {
            "status": "manual_verification_required",
            "appears_expired": None,
            "parsed_date": None,
            "evaluation_date": evaluation_date.isoformat(),
            "explanation": f"The detected expiry value {date_value} could not be safely interpreted.",
        }
    if parsed_date < evaluation_date:
        return {
            "status": "appears_expired",
            "appears_expired": True,
            "parsed_date": parsed_date.isoformat(),
            "evaluation_date": evaluation_date.isoformat(),
            "explanation": (
                f"The detected use-by/expiry date {date_value} parses as "
                f"{parsed_date.isoformat()}, which is before {evaluation_date.isoformat()}. "
                "Confirm the printed date and date format against the package."
            ),
        }
    if parsed_date == evaluation_date:
        return {
            "status": "expires_today",
            "appears_expired": False,
            "parsed_date": parsed_date.isoformat(),
            "evaluation_date": evaluation_date.isoformat(),
            "explanation": (
                f"The detected use-by/expiry date {date_value} is today "
                f"({evaluation_date.isoformat()}); verify the package instructions."
            ),
        }
    return {
        "status": "not_expired",
        "appears_expired": False,
        "parsed_date": parsed_date.isoformat(),
        "evaluation_date": evaluation_date.isoformat(),
        "explanation": (
            f"The detected use-by/expiry date {date_value} parses as "
            f"{parsed_date.isoformat()}, which is not before {evaluation_date.isoformat()}."
        ),
    }


def _candidate_from_lines(
    ocr_data: Mapping[str, Sequence[Any]] | None,
) -> dict[str, Any] | None:
    candidates: list[dict[str, Any]] = []
    unpaired_label_boxes: list[list[int]] = []
    for tokens in _ocr_lines(ocr_data):
        line_parts: list[tuple[str, int, int]] = []
        line_text = ""
        for token in tokens:
            start = len(line_text)
            if line_text:
                line_text += " "
                start += 1
            line_text += token["text"]
            line_parts.append((token["text"], start, len(line_text)))

        label_matches = list(EXPIRY_LABEL_PATTERN.finditer(line_text))
        matches = [
            (
                match,
                re.sub(r"\s+", " ", match.group("date").strip())
                if re.search(r"[a-zA-Z]", match.group("date"))
                else re.sub(r"\s+", "", match.group("date")),
            )
            for match in DATE_PATTERN.finditer(line_text)
        ]
        if label_matches:
            for match in COMPACT_LABELLED_DATE_PATTERN.finditer(line_text):
                day_month = match.group("day_month")
                date_value = (
                    f"{day_month[:2]}/{day_month[2:]}/{match.group('year')}"
                )
                if _is_valid_date(date_value):
                    matches.append((match, date_value))

        line_candidates: list[tuple[dict[str, Any], tuple[int, int]]] = []
        for match, date_value in matches:
            date_start, date_end = match.span()
            if not _is_valid_date(date_value):
                continue
            matched_tokens = [
                token
                for token, (_, token_start, token_end) in zip(tokens, line_parts)
                if token_start < date_end and token_end > date_start
            ]
            if not matched_tokens:
                continue
            left = min(token["left"] for token in matched_tokens)
            top = min(token["top"] for token in matched_tokens)
            right = max(token["left"] + token["width"] for token in matched_tokens)
            bottom = max(token["top"] + token["height"] for token in matched_tokens)
            confidences = [
                token["confidence"]
                for token in matched_tokens
                if token["confidence"] >= 0
            ]
            line_candidates.append(
                (
                    {
                        "value": date_value,
                        "line_text": line_text,
                        "bbox": [left, top, right, bottom],
                        "ocr_confidence": round(sum(confidences) / len(confidences), 1)
                        if confidences
                        else None,
                        "context": "unlabelled_date_candidate",
                        "date_localization_method": "original_ocr",
                    },
                    match.span(),
                )
            )

        for label_match in label_matches:
            distances = [
                _text_span_distance(label_match.span(), date_span)
                for _, date_span in line_candidates
            ]
            if not distances:
                continue
            nearest_distance = min(distances)
            nearest_indices = [
                index for index, distance in enumerate(distances)
                if distance == nearest_distance
            ]
            if nearest_distance <= 80 and len(nearest_indices) == 1:
                line_candidates[nearest_indices[0]][0]["context"] = "expiry_labelled"

        if label_matches and not any(
            candidate["context"] == "expiry_labelled"
            for candidate, _ in line_candidates
        ):
            unpaired_label_boxes.append(
                [
                    min(token["left"] for token in tokens),
                    min(token["top"] for token in tokens),
                    max(token["left"] + token["width"] for token in tokens),
                    max(token["top"] + token["height"] for token in tokens),
                ]
            )
        candidates.extend(candidate for candidate, _ in line_candidates)

    labelled = [candidate for candidate in candidates if candidate["context"] == "expiry_labelled"]
    if not labelled and len(unpaired_label_boxes) == 1:
        unlabelled = [
            candidate
            for candidate in candidates
            if candidate["context"] == "unlabelled_date_candidate"
        ]
        distances = [
            (_bbox_gap_squared(unpaired_label_boxes[0], candidate["bbox"]), candidate)
            for candidate in unlabelled
        ]
        distances.sort(key=lambda item: item[0])
        if distances:
            nearest_distance, nearest_candidate = distances[0]
            label_box = unpaired_label_boxes[0]
            label_height = label_box[3] - label_box[1]
            date_height = nearest_candidate["bbox"][3] - nearest_candidate["bbox"][1]
            maximum_gap = max(40, 6 * max(label_height, date_height))
            second_is_ambiguous = (
                len(distances) > 1
                and distances[1][0] - nearest_distance
                < max(400, nearest_distance // 4)
            )
            if (
                nearest_distance <= maximum_gap * maximum_gap
                and not second_is_ambiguous
            ):
                nearest_candidate["context"] = "expiry_labelled"
                labelled = [nearest_candidate]

    if len(labelled) == 1:
        return labelled[0]
    if not labelled and len(candidates) == 1:
        return candidates[0]
    return None


def _has_valid_date_candidate(ocr_data: Mapping[str, Sequence[Any]] | None) -> bool:
    for tokens in _ocr_lines(ocr_data):
        line_text = " ".join(token["text"] for token in tokens)
        if any(
            _is_valid_date(
                re.sub(r"\s+", " ", match.group("date").strip())
                if re.search(r"[a-zA-Z]", match.group("date"))
                else re.sub(r"\s+", "", match.group("date"))
            )
            for match in DATE_PATTERN.finditer(line_text)
        ):
            return True
    return False


def _localized_date_candidate(
    image: Image.Image,
    ocr_data: Mapping[str, Sequence[Any]] | None,
) -> dict[str, Any] | None:
    if pytesseract is None or not ocr_data:
        return None

    numeric_lines = [
        [
            token
            for token in line
            if any(character.isdigit() for character in token["text"])
        ]
        for line in _ocr_lines(ocr_data)
    ]
    numeric_lines = [line for line in numeric_lines if line]
    numeric_lines.sort(
        key=lambda line: median(token["top"] + token["height"] / 2 for token in line)
    )
    clusters: list[list[dict[str, Any]]] = []
    for line in numeric_lines:
        center = median(token["top"] + token["height"] / 2 for token in line)
        if not clusters:
            clusters.append(line)
            continue
        previous_center = median(token["top"] + token["height"] / 2 for token in clusters[-1])
        if center - previous_center > 14:
            clusters.append(line)
        else:
            clusters[-1].extend(line)

    found: list[dict[str, Any]] = []
    for cluster in clusters:
        if len(cluster) < 2:
            continue
        center_y = median(
            token["top"] + token["height"] / 2 for token in cluster
        )
        line_height = median(token["height"] for token in cluster)
        half_height = max(20, min(32, round(line_height * 0.75)))
        horizontal_padding = max(10, round(line_height * 0.75))
        x1 = max(0, min(token["left"] for token in cluster) - horizontal_padding)
        y1 = max(0, round(center_y - half_height))
        x2 = min(
            image.width,
            max(token["left"] + token["width"] for token in cluster)
            + horizontal_padding,
        )
        y2 = min(image.height, round(center_y + half_height))
        if x2 <= x1 or y2 <= y1:
            continue

        crop = image.crop((x1, y1, x2, y2))
        crop_array = cv2.cvtColor(np.asarray(crop), cv2.COLOR_RGB2GRAY)
        enlarged = cv2.resize(
            crop_array,
            None,
            fx=2,
            fy=2,
            interpolation=cv2.INTER_CUBIC,
        )
        processed = cv2.threshold(
            cv2.GaussianBlur(enlarged, (3, 3), 0),
            0,
            255,
            cv2.THRESH_BINARY + cv2.THRESH_OTSU,
        )[1]
        for page_mode in (7, 8):
            try:
                data = pytesseract.image_to_data(
                    processed,
                    config=(
                        f"--psm {page_mode} "
                        "-c tessedit_char_whitelist=0123456789/.-"
                    ),
                    output_type=pytesseract.Output.DICT,
                    timeout=6,
                )
            except (pytesseract.TesseractNotFoundError, pytesseract.TesseractError, RuntimeError, OSError):
                return None
            candidate = _candidate_from_lines(data)
            if candidate is None:
                continue
            local_box = candidate["bbox"]
            left = max(0, round(x1 + local_box[0] / 2))
            right = min(image.width, round(x1 + local_box[2] / 2))
            typical_token_height = median(token["height"] for token in cluster)
            line_tokens = [
                token
                for token in cluster
                if token["height"] <= typical_token_height * 1.25
            ]
            if line_tokens:
                top = max(0, min(token["top"] for token in line_tokens))
                bottom = min(
                    image.height,
                    max(token["top"] + token["height"] for token in line_tokens),
                )
            else:
                top = max(0, round(y1 + local_box[1] / 2))
                bottom = min(image.height, round(y1 + local_box[3] / 2))
            candidate["bbox"] = [left, top, right, bottom]

            candidate_center = median(
                token["top"] + token["height"] / 2 for token in cluster
            )
            neighbors = [
                other
                for other in clusters
                if other is not cluster
                and len(other) >= 2
                and abs(
                    median(token["top"] + token["height"] / 2 for token in other)
                    - candidate_center
                )
                <= 35
            ]
            neighbor_cluster = min(
                neighbors,
                key=lambda other: abs(
                    median(token["top"] + token["height"] / 2 for token in other)
                    - candidate_center
                ),
            ) if neighbors else []
            stamp_tokens = [*cluster, *neighbor_cluster]
            candidate["comparison_bbox"] = [
                max(
                    0,
                    min(left, *(token["left"] for token in stamp_tokens)) - 10,
                ),
                max(0, min(token["top"] for token in stamp_tokens) - 8),
                min(
                    image.width,
                    max(
                        right,
                        *(token["left"] + token["width"] for token in stamp_tokens),
                    ) + 10,
                ),
                min(
                    image.height,
                    max(token["top"] + token["height"] for token in stamp_tokens) + 4,
                ),
            ]
            candidate["ocr_confidence"] = (
                candidate["ocr_confidence"]
                if candidate["ocr_confidence"] and candidate["ocr_confidence"] > 0
                else None
            )
            candidate["date_localization_method"] = "preprocessed_local_ocr"
            found.append(candidate)
            break

    unique = {
        (candidate["value"], tuple(candidate["bbox"])): candidate
        for candidate in found
    }
    return next(iter(unique.values())) if len(unique) == 1 else None


def _crop_expiry_label_from_ocr_data(
    image: Image.Image,
    ocr_data: Mapping[str, Sequence[Any]] | None,
) -> dict[str, Any] | None:
    if pytesseract is None or not ocr_data:
        return None
    for line in _ocr_lines(ocr_data):
        line_text = " ".join(token["text"] for token in line)
        if not EXPIRY_LABEL_PATTERN.search(line_text):
            continue
        numeric_tokens = [
            token
            for token in line
            if any(character.isdigit() for character in token["text"])
        ]
        if not numeric_tokens:
            continue
        line_left = min(token["left"] for token in line)
        line_top = min(token["top"] for token in line)
        line_right = max(token["left"] + token["width"] for token in line)
        line_bottom = max(token["top"] + token["height"] for token in line)
        line_height = max(1, line_bottom - line_top)
        padding_x = max(35, round(line_height * 1.1))
        padding_y = max(45, round(line_height * 1.4))
        crop_box = (
            max(0, line_left - padding_x),
            max(0, line_top - padding_y),
            min(image.width, line_right + padding_x),
            min(image.height, line_bottom + padding_y),
        )
        if crop_box[2] <= crop_box[0] or crop_box[3] <= crop_box[1]:
            continue
        crop = image.crop(crop_box).convert("L")
        enlarged_crop = cv2.resize(
            np.asarray(crop),
            None,
            fx=3,
            fy=3,
            interpolation=cv2.INTER_CUBIC,
        )
        try:
            local_data = pytesseract.image_to_data(
                enlarged_crop,
                config="--oem 3 --psm 6",
                output_type=pytesseract.Output.DICT,
                timeout=6,
            )
        except (pytesseract.TesseractNotFoundError, pytesseract.TesseractError, RuntimeError, OSError):
            return None
        candidate = _candidate_from_lines(local_data)
        if candidate is None or candidate["context"] != "expiry_labelled":
            continue
        date_token = max(numeric_tokens, key=lambda token: token["left"])
        candidate["bbox"] = [
            date_token["left"],
            date_token["top"],
            date_token["left"] + date_token["width"],
            date_token["top"] + date_token["height"],
        ]
        candidate["date_localization_method"] = "expiry_label_crop_ocr"
        return candidate
    return None


def _localized_expiry_label_date_candidate(
    image: Image.Image,
) -> dict[str, Any] | None:
    if pytesseract is None:
        return None

    source_width, source_height = image.size
    for rotation in (0, 90, 180, 270):
        oriented = image if rotation == 0 else image.rotate(rotation, expand=True)
        rgb = np.asarray(oriented.convert("RGB"))
        height, width = rgb.shape[:2]
        scale = min(2.0, 1600.0 / max(width, height))
        resized = cv2.resize(
            cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY),
            (max(1, round(width * scale)), max(1, round(height * scale))),
            interpolation=cv2.INTER_CUBIC if scale > 1 else cv2.INTER_AREA,
        )
        enhanced = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(resized)
        try:
            data = pytesseract.image_to_data(
                enhanced,
                config="--oem 3 --psm 6",
                output_type=pytesseract.Output.DICT,
                timeout=6,
            )
        except (pytesseract.TesseractNotFoundError, pytesseract.TesseractError, RuntimeError, OSError):
            return None

        for line in _ocr_lines(data):
            line_text = " ".join(token["text"] for token in line)
            if not EXPIRY_LABEL_PATTERN.search(line_text):
                continue
            numeric_tokens = [
                token
                for token in line
                if any(character.isdigit() for character in token["text"])
            ]
            if not numeric_tokens:
                continue

            line_left = min(token["left"] for token in line)
            line_top = min(token["top"] for token in line)
            line_right = max(token["left"] + token["width"] for token in line)
            line_bottom = max(token["top"] + token["height"] for token in line)
            line_height = max(1, round((line_bottom - line_top) / scale))
            padding_x = max(35, round(line_height * 1.1))
            padding_y = max(45, round(line_height * 1.4))
            crop_box = (
                max(0, round(line_left / scale) - padding_x),
                max(0, round(line_top / scale) - padding_y),
                min(oriented.width, round(line_right / scale) + padding_x),
                min(oriented.height, round(line_bottom / scale) + padding_y),
            )
            if crop_box[2] <= crop_box[0] or crop_box[3] <= crop_box[1]:
                continue

            crop = oriented.crop(crop_box).convert("L")
            enlarged_crop = cv2.resize(
                np.asarray(crop),
                None,
                fx=3,
                fy=3,
                interpolation=cv2.INTER_CUBIC,
            )
            try:
                local_data = pytesseract.image_to_data(
                    enlarged_crop,
                    config="--oem 3 --psm 6",
                    output_type=pytesseract.Output.DICT,
                    timeout=6,
                )
            except (pytesseract.TesseractNotFoundError, pytesseract.TesseractError, RuntimeError, OSError):
                return None
            candidate = _candidate_from_lines(local_data)
            if candidate is None or candidate["context"] != "expiry_labelled":
                continue

            date_token = max(numeric_tokens, key=lambda token: token["left"])
            oriented_box = [
                round(date_token["left"] / scale),
                round(date_token["top"] / scale),
                round((date_token["left"] + date_token["width"]) / scale),
                round((date_token["top"] + date_token["height"]) / scale),
            ]
            candidate["bbox"] = _rotated_box_to_source(
                oriented_box,
                rotation,
                (source_width, source_height),
            )
            candidate["date_localization_method"] = "expiry_label_crop_ocr"
            return candidate

    return None


def _parse_character_boxes(
    image: Image.Image,
    region_box: list[int],
    expected_date: str,
) -> list[dict[str, Any]]:
    if pytesseract is None:
        return []
    x1, y1, x2, y2 = region_box
    crop = image.crop((x1, y1, x2, y2))
    expected_digit_count = sum(character.isdigit() for character in expected_date)
    orientation_candidates = (
        (0, crop),
        (90, crop.rotate(90, expand=True)),
        (270, crop.rotate(270, expand=True)),
    )
    best_result: tuple[int, list[dict[str, Any]]] = (0, [])

    for rotation, oriented_crop in orientation_candidates:
        crop_width, crop_height = oriented_crop.size
        try:
            raw_boxes = pytesseract.image_to_boxes(
                oriented_crop,
                config="--psm 7 -c tessedit_char_whitelist=0123456789./-",
                timeout=6,
            )
        except (pytesseract.TesseractNotFoundError, pytesseract.TesseractError, RuntimeError, OSError):
            return []
        parsed: list[dict[str, Any]] = []
        for line in raw_boxes.splitlines():
            parts = line.split()
            if len(parts) < 5 or len(parts[0]) != 1:
                continue
            character = parts[0]
            if not character.isdigit() and character not in "./-":
                continue
            try:
                left, bottom, right, top = (int(value) for value in parts[1:5])
            except ValueError:
                continue
            left = max(0, min(crop_width, left))
            right = max(0, min(crop_width, right))
            top = max(0, min(crop_height, crop_height - top))
            bottom = max(0, min(crop_height, crop_height - bottom))
            if right <= left or bottom <= top:
                continue

            if rotation == 90:
                original_box = [
                    x1 + crop.width - bottom,
                    y1 + left,
                    x1 + crop.width - top,
                    y1 + right,
                ]
            elif rotation == 270:
                original_box = [
                    x1 + top,
                    y1 + crop.height - right,
                    x1 + bottom,
                    y1 + crop.height - left,
                ]
            else:
                original_box = [x1 + left, y1 + top, x1 + right, y1 + bottom]
            parsed.append({"character": character, "box": original_box})

        digits_found = sum(item["character"].isdigit() for item in parsed)
        if digits_found > best_result[0]:
            best_result = (digits_found, parsed)
        if digits_found >= expected_digit_count:
            break

    return best_result[1]


def _character_features(
    image_array: np.ndarray,
    region_box: list[int],
    char_boxes: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    x1, y1, x2, y2 = region_box
    gray = cv2.cvtColor(image_array, cv2.COLOR_RGB2GRAY)
    region_gray = gray[y1:y2, x1:x2]
    _, region_mask = cv2.threshold(
        region_gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU
    )
    features: list[dict[str, Any]] = []

    for position, character_box in enumerate(char_boxes):
        character = character_box["character"]
        if not character.isdigit():
            continue
        left, top, right, bottom = character_box["box"]
        local_left = max(x1, left - 2)
        local_top = max(y1, top - 2)
        local_right = min(x2, right + 2)
        local_bottom = min(y2, bottom + 2)
        glyph_mask = region_mask[
            local_top - y1 : local_bottom - y1,
            local_left - x1 : local_right - x1,
        ]
        if glyph_mask.size == 0 or cv2.countNonZero(glyph_mask) == 0:
            continue

        glyph_gray = gray[local_top:local_bottom, local_left:local_right]
        foreground = glyph_mask > 0
        ink_values = glyph_gray[foreground]
        grid_y, grid_x = np.ogrid[: glyph_gray.shape[0], : glyph_gray.shape[1]]
        character_left = left - local_left
        character_top = top - local_top
        character_right = right - local_left
        character_bottom = bottom - local_top
        background_mask = (
            (grid_x < character_left)
            | (grid_x >= character_right)
            | (grid_y < character_top)
            | (grid_y >= character_bottom)
        )
        if not np.any(background_mask):
            background_mask = ~foreground
        background_values = glyph_gray[background_mask]
        distance = cv2.distanceTransform(glyph_mask, cv2.DIST_L2, 5)
        stroke_width = float(2 * np.mean(distance[foreground]))
        edges = cv2.Canny(glyph_gray, 60, 150)
        feature: dict[str, Any] = {
            "character": character,
            "position": position,
            "box": character_box["box"],
            "width_px": right - left,
            "height_px": bottom - top,
            "stroke_width_px": round(stroke_width, 2),
            "stroke_width_over_height": round(stroke_width / max(1, bottom - top), 4),
            "ink_density": round(float(np.mean(foreground)), 4),
            "edge_density": round(float(np.mean(edges > 0)), 4),
            "contrast": round(
                abs(float(np.mean(background_values)) - float(np.mean(ink_values))), 2
            )
            if background_values.size
            else None,
            "background_texture_stddev": round(float(np.std(background_values)), 2)
            if background_values.size
            else None,
            "baseline_y": bottom,
        }
        features.append(feature)
    return features


def _median_feature(features: list[dict[str, Any]], key: str) -> float | None:
    values = [float(item[key]) for item in features if item.get(key) is not None]
    return float(median(values)) if values else None


def _detect_suspicious_ink_regions(
    image: Image.Image,
    region_box: list[int],
) -> list[dict[str, Any]]:
    x1, y1, x2, y2 = region_box
    gray = cv2.cvtColor(np.asarray(image.convert("RGB")), cv2.COLOR_RGB2GRAY)[
        y1:y2, x1:x2
    ]
    if gray.size == 0:
        return []
    ink_mask = cv2.threshold(
        gray,
        0,
        255,
        cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU,
    )[1]
    component_count, _, stats, _ = cv2.connectedComponentsWithStats(
        (ink_mask > 0).astype(np.uint8),
        connectivity=8,
    )
    components = [
        {
            "x": int(stats[index, cv2.CC_STAT_LEFT]),
            "y": int(stats[index, cv2.CC_STAT_TOP]),
            "width": int(stats[index, cv2.CC_STAT_WIDTH]),
            "height": int(stats[index, cv2.CC_STAT_HEIGHT]),
            "area": int(stats[index, cv2.CC_STAT_AREA]),
        }
        for index in range(1, component_count)
        if stats[index, cv2.CC_STAT_AREA] >= 12
        and stats[index, cv2.CC_STAT_WIDTH] >= 4
        and stats[index, cv2.CC_STAT_HEIGHT] >= 6
    ]
    if len(components) < 5:
        return []

    typical_height = float(median(item["height"] for item in components))
    typical_width = float(median(item["width"] for item in components))
    typical_area = float(median(item["area"] for item in components))
    if typical_height <= 0 or typical_width <= 0 or typical_area <= 0:
        return []

    suspicious_regions = []
    for component in components:
        height_ratio = component["height"] / typical_height
        width_ratio = component["width"] / typical_width
        area_ratio = component["area"] / typical_area
        if height_ratio < 1.7 or width_ratio < 1.5 or area_ratio < 2.5:
            continue
        suspicious_regions.append(
            {
                "box": [
                    x1 + component["x"],
                    y1 + component["y"],
                    x1 + component["x"] + component["width"],
                    y1 + component["y"] + component["height"],
                ],
                "reason": (
                    "A joined ink region spans more than one nearby character-height "
                    "and is substantially larger than surrounding printed components; "
                    "possible overprinting or overwriting requires human verification."
                ),
                "component_area_px": component["area"],
                "median_component_area_px": round(typical_area, 1),
                "component_height_px": component["height"],
                "median_component_height_px": round(typical_height, 1),
            }
        )
    return suspicious_regions


def _analyze_region(
    image: Image.Image,
    candidate: dict[str, Any],
) -> dict[str, Any]:
    width, height = image.size
    left, top, right, bottom = candidate["bbox"]
    padding_x = max(5, int((bottom - top) * 0.2))
    padding_y = max(5, int((bottom - top) * 0.3))
    region_box = [
        max(0, left - padding_x),
        max(0, top - padding_y),
        min(width, right + padding_x),
        min(height, bottom + padding_y),
    ]
    if region_box[2] <= region_box[0] or region_box[3] <= region_box[1]:
        return {"quality_insufficient": True, "reason": "The expiry-date region could not be cropped."}
    comparison_box = candidate.get("comparison_bbox", region_box)
    if (
        not isinstance(comparison_box, list)
        or len(comparison_box) != 4
        or comparison_box[2] <= comparison_box[0]
        or comparison_box[3] <= comparison_box[1]
    ):
        comparison_box = region_box

    image_array = np.asarray(image.convert("RGB"))
    char_boxes = _parse_character_boxes(image, region_box, candidate["value"])
    features = _character_features(image_array, region_box, char_boxes)
    suspicious_print_regions = _detect_suspicious_ink_regions(image, comparison_box)
    region_gray = cv2.cvtColor(image_array, cv2.COLOR_RGB2GRAY)[
        region_box[1] : region_box[3], region_box[0] : region_box[2]
    ]
    blur_measure = float(cv2.Laplacian(region_gray, cv2.CV_64F).var()) if region_gray.size else 0.0
    if len(features) < 4:
        return {
            "quality_insufficient": True,
            "reason": "Fewer than four expiry-date digits could be localized from OCR.",
            "region_bbox": comparison_box,
            "characters": features,
            "suspicious_print_regions": suspicious_print_regions,
            "laplacian_variance": round(blur_measure, 2),
        }
    if blur_measure < 20.0:
        return {
            "quality_insufficient": True,
            "reason": "The expiry-date region is too blurred for reliable character comparison.",
            "region_bbox": comparison_box,
            "characters": features,
            "suspicious_print_regions": suspicious_print_regions,
            "laplacian_variance": round(blur_measure, 2),
        }

    anomalies: dict[int, list[str]] = {item["position"]: [] for item in features}
    median_stroke = _median_feature(features, "stroke_width_over_height")
    median_height = _median_feature(features, "height_px")
    median_baseline = _median_feature(features, "baseline_y")
    median_contrast = _median_feature(features, "contrast")
    median_texture = _median_feature(features, "background_texture_stddev")

    if median_stroke and median_stroke > 0:
        for item in features:
            ratio = item["stroke_width_over_height"] / median_stroke
            if ratio > 1.4 or ratio < 0.65:
                anomalies[item["position"]].append(
                    f"Stroke thickness is {ratio:.2f}x the date's median normalized stroke width."
                )
    if median_height and median_height > 0:
        for item in features:
            ratio = item["height_px"] / median_height
            if ratio > 1.25 or ratio < 0.75:
                anomalies[item["position"]].append(
                    f"Character height is {ratio:.2f}x the date's median character height."
                )
    if median_baseline is not None and median_height:
        baseline_limit = max(3.0, median_height * 0.18)
        for item in features:
            offset = item["baseline_y"] - median_baseline
            if abs(offset) > baseline_limit:
                anomalies[item["position"]].append(
                    f"Character baseline differs from the median by {offset:.1f} pixels."
                )
    if median_contrast and median_contrast > 0:
        for item in features:
            contrast = item.get("contrast")
            if contrast is not None:
                ratio = contrast / median_contrast
                if ratio > 1.6 or ratio < 0.6:
                    anomalies[item["position"]].append(
                        f"Printed-text contrast is {ratio:.2f}x the date's median contrast."
                    )
    if median_texture is not None and median_texture > 1.0:
        for item in features:
            texture = item.get("background_texture_stddev")
            if texture is not None and texture > median_texture * 2.5:
                anomalies[item["position"]].append(
                    "Background texture beside this digit differs substantially from nearby digits."
                )
    for suspicious_region in suspicious_print_regions:
        reasons = [
            item
            for item in features
            if item["box"][0] < suspicious_region["box"][2]
            and item["box"][2] > suspicious_region["box"][0]
            and item["box"][1] < suspicious_region["box"][3]
            and item["box"][3] > suspicious_region["box"][1]
        ]
        for feature in reasons:
            anomalies[feature["position"]].append(suspicious_region["reason"])

    repeated_glyphs: dict[str, list[dict[str, Any]]] = {}
    for item in features:
        repeated_glyphs.setdefault(item["character"], []).append(item)
    for glyph, repeated in repeated_glyphs.items():
        if len(repeated) < 2:
            continue
        measurements = {
            "width_over_height": [
                item["width_px"] / max(1, item["height_px"]) for item in repeated
            ],
            "ink_density": [item["ink_density"] for item in repeated],
            "edge_density": [item["edge_density"] for item in repeated],
        }
        for name, values in measurements.items():
            typical = float(median(values))
            if typical <= 0:
                continue
            for item, value in zip(repeated, values):
                ratio = value / typical
                if ratio > 1.6 or ratio < 0.6:
                    anomalies[item["position"]].append(
                        f"This {glyph} differs from repeated {glyph} glyphs in {name} ({ratio:.2f}x their median)."
                    )

    for index in range(len(char_boxes) - 1):
        current = char_boxes[index]
        following = char_boxes[index + 1]
        if not current["character"].isdigit() or not following["character"].isdigit():
            continue
        gap = following["box"][0] - current["box"][2]
        heights = [
            item["height_px"]
            for item in features
            if item["position"] in (index, index + 1)
        ]
        reference_height = median(heights) if heights else median_height
        if reference_height and gap > max(5.0, reference_height * 0.35):
            feature = next((item for item in features if item["position"] == index + 1), None)
            if feature:
                anomalies[feature["position"]].append(
                    f"Gap before this digit is unusually wide ({gap:.1f} pixels)."
                )

    suspicious_characters = [
        {
            "character": item["character"],
            "position": item["position"],
            "box": item["box"],
            "reasons": anomalies[item["position"]],
        }
        for item in features
        if anomalies[item["position"]]
    ]
    anomaly_count = sum(bool(reasons) for reasons in anomalies.values())
    signal_count = sum(len(reasons) for reasons in anomalies.values())
    if any(len(reasons) >= 2 for reasons in anomalies.values()) or signal_count >= 4:
        visual_status = "high_suspicion"
    elif signal_count >= 2:
        visual_status = "medium_suspicion"
    elif signal_count == 1:
        visual_status = "low_suspicion"
    else:
        visual_status = "no_suspicious_visual_inconsistency"
    if suspicious_print_regions and visual_status == "no_suspicious_visual_inconsistency":
        visual_status = "medium_suspicion"

    gap_values = [
        char_boxes[index + 1]["box"][0] - char_boxes[index]["box"][2]
        for index in range(len(char_boxes) - 1)
        if char_boxes[index]["character"].isdigit()
        and char_boxes[index + 1]["character"].isdigit()
    ]
    spacing_status = "inconsistent" if any(
        "Gap before this digit" in reason
        for reasons in anomalies.values()
        for reason in reasons
    ) else ("consistent" if gap_values else "not_assessed")
    font_status = "inconsistent" if suspicious_print_regions or any(
        any(key in reason for key in ("Stroke thickness", "Character height", "contrast", "glyphs"))
        for reasons in anomalies.values()
        for reason in reasons
    ) else "consistent"
    alignment_status = "inconsistent" if any(
        "baseline" in reason.lower()
        for reasons in anomalies.values()
        for reason in reasons
    ) else "consistent"
    printing_status = (
        "inconsistent"
        if suspicious_characters or suspicious_print_regions
        else "no_local_inconsistency_detected"
    )

    heatmap = _make_heatmap(
        image,
        comparison_box,
        suspicious_characters,
        suspicious_print_regions,
    )
    return {
        "quality_insufficient": False,
        "region_bbox": comparison_box,
        "characters": features,
        "suspicious_characters": suspicious_characters,
        "visual_status": visual_status,
        "font_consistency": {
            "status": font_status,
            "observations": [
                "Normalized stroke width, character height, and local print contrast were measured per digit.",
                "Different digit shapes are not treated as identical; width and ink density alone do not trigger an anomaly.",
            ],
            "median_stroke_width_over_height": round(median_stroke, 4) if median_stroke is not None else None,
        },
        "alignment_consistency": {
            "status": alignment_status,
            "median_baseline_y": round(median_baseline, 1) if median_baseline is not None else None,
        },
        "character_spacing": {
            "status": spacing_status,
            "digit_to_digit_gaps_px": [round(value, 1) for value in gap_values],
        },
        "printing_consistency": {
            "status": printing_status,
            "median_contrast": round(median_contrast, 2) if median_contrast is not None else None,
            "median_background_texture_stddev": round(median_texture, 2) if median_texture is not None else None,
            "laplacian_variance": round(blur_measure, 2),
        },
        "suspicious_print_regions": suspicious_print_regions,
        "heatmap_png_base64": heatmap,
        "anomaly_count": anomaly_count,
        "signal_count": signal_count,
    }


def _make_heatmap(
    image: Image.Image,
    region_box: list[int],
    suspicious_characters: list[dict[str, Any]],
    suspicious_print_regions: list[dict[str, Any]],
) -> str:
    x1, y1, x2, y2 = region_box
    crop = np.asarray(image.convert("RGB"))[y1:y2, x1:x2].copy()
    overlay = crop.copy()
    for character in suspicious_characters:
        left, top, right, bottom = character["box"]
        cv2.rectangle(
            overlay,
            (max(0, left - x1), max(0, top - y1)),
            (min(x2 - x1 - 1, right - x1), min(y2 - y1 - 1, bottom - y1)),
            (235, 55, 45),
            thickness=-1,
        )
    for suspicious_region in suspicious_print_regions:
        left, top, right, bottom = suspicious_region["box"]
        cv2.rectangle(
            overlay,
            (max(0, left - x1), max(0, top - y1)),
            (min(x2 - x1 - 1, right - x1), min(y2 - y1 - 1, bottom - y1)),
            (235, 55, 45),
            thickness=-1,
        )
    if suspicious_characters or suspicious_print_regions:
        crop = cv2.addWeighted(overlay, 0.4, crop, 0.6, 0)
    ok, encoded = cv2.imencode(".png", cv2.cvtColor(crop, cv2.COLOR_RGB2BGR))
    if not ok:
        raise RuntimeError("Could not encode the expiry-date heatmap.")
    return base64.b64encode(encoded.tobytes()).decode("ascii")


def _reference_comparison(
    current: dict[str, Any],
    reference: dict[str, Any],
    metadata: dict[str, str] | None,
    current_date_value: str,
    reference_date_value: str,
) -> dict[str, Any]:
    if current.get("quality_insufficient") or reference.get("quality_insufficient"):
        return {
            "status": "unavailable",
            "reason": "A clear expiry-date region was not available in both images.",
            "reference": metadata,
        }

    comparisons: list[dict[str, Any]] = []
    current_font = current["font_consistency"]["median_stroke_width_over_height"]
    reference_font = reference["font_consistency"]["median_stroke_width_over_height"]
    if current_font and reference_font:
        ratio = current_font / reference_font
        comparisons.append(
            {
                "measure": "normalized_stroke_width",
                "current": current_font,
                "reference": reference_font,
                "ratio": round(ratio, 3),
                "differs": ratio > 1.4 or ratio < 0.65,
            }
        )
    current_contrast = current["printing_consistency"]["median_contrast"]
    reference_contrast = reference["printing_consistency"]["median_contrast"]
    if current_contrast and reference_contrast:
        ratio = current_contrast / reference_contrast
        comparisons.append(
            {
                "measure": "median_print_contrast",
                "current": current_contrast,
                "reference": reference_contrast,
                "ratio": round(ratio, 3),
                "differs": ratio > 1.6 or ratio < 0.6,
            }
        )
    current_gaps = current["character_spacing"]["digit_to_digit_gaps_px"]
    reference_gaps = reference["character_spacing"]["digit_to_digit_gaps_px"]
    current_height = _median_feature(current["characters"], "height_px")
    reference_height = _median_feature(reference["characters"], "height_px")
    if current_gaps and reference_gaps and current_height and reference_height:
        current_spacing = float(median(current_gaps)) / current_height
        reference_spacing = float(median(reference_gaps)) / reference_height
        ratio = current_spacing / reference_spacing if reference_spacing else 0.0
        comparisons.append(
            {
                "measure": "digit_spacing_over_height",
                "current": round(current_spacing, 4),
                "reference": round(reference_spacing, 4),
                "ratio": round(ratio, 3),
                "differs": ratio > 1.5 or ratio < 0.67,
            }
        )
    current_texture = current["printing_consistency"]["median_background_texture_stddev"]
    reference_texture = reference["printing_consistency"]["median_background_texture_stddev"]
    if current_texture is not None and reference_texture is not None and reference_texture > 1.0:
        ratio = current_texture / reference_texture
        comparisons.append(
            {
                "measure": "background_texture",
                "current": current_texture,
                "reference": reference_texture,
                "ratio": round(ratio, 3),
                "differs": ratio > 2.5 or ratio < 0.4,
            }
        )
    different_measures = [item["measure"] for item in comparisons if item["differs"]]
    date_value_differs = re.sub(r"\D", "", current_date_value) != re.sub(
        r"\D", "", reference_date_value
    )
    differences_found = bool(different_measures or date_value_differs)
    return {
        "status": "reference_differences_found" if differences_found else "no_major_printing_metric_difference",
        "reason": (
            "The expiry text or measured printing characteristics differ from the curated reference; batch and photo variation can also cause differences."
            if differences_found
            else "Measured printing characteristics and expiry text match the reference within the comparison limits; this does not authenticate the product."
        ),
        "different_measures": different_measures,
        "measurements": comparisons,
        "reference": metadata,
        "date_value_differs": date_value_differs,
        "current_expiry_date": current_date_value,
        "reference_expiry_date": reference_date_value,
        "date_value_comparison": "Date values can legitimately vary by batch; a mismatch requires human verification and is not treated as proof of tampering.",
    }


def analyze_expiry_tampering(
    image: Image.Image,
    ocr_data: Mapping[str, Sequence[Any]] | None,
    quality_issues: list[str],
    ocr_localization_error: str | None = None,
    product_reference_id: str | None = None,
    reference_image: Image.Image | None = None,
    reference_metadata: dict[str, str] | None = None,
    reference_ocr_data: Mapping[str, Sequence[Any]] | None = None,
    ocr_available: bool = True,
) -> dict[str, Any]:
    candidate = _candidate_from_lines(ocr_data)
    if ocr_available:
        if candidate is None and not _has_valid_date_candidate(ocr_data):
            candidate = _localized_date_candidate(image, ocr_data)
        if candidate is None or candidate["context"] != "expiry_labelled":
            crop_candidate = _crop_expiry_label_from_ocr_data(image, ocr_data)
            if crop_candidate is not None:
                candidate = crop_candidate
            elif len(_ocr_lines(ocr_data)) < 3:
                candidate = _localized_expiry_label_date_candidate(image) or candidate
    expiry_assessment = _assess_expiry_date(
        candidate["value"] if candidate else None,
        candidate["context"] if candidate else None,
    )
    if candidate is None:
        return {
            "status": "image_quality_insufficient" if quality_issues else "manual_verification_required",
            "status_label": STATUS_LABELS[
                "image_quality_insufficient" if quality_issues else "manual_verification_required"
            ],
            "visual_assessment": "not_assessed",
            "expiry_date_detected": None,
            "expiry_assessment": expiry_assessment,
            "date_context": None,
            "ocr_confidence": None,
            "font_consistency": {"status": "not_assessed", "observations": []},
            "alignment_consistency": {"status": "not_assessed"},
            "character_spacing": {"status": "not_assessed"},
            "printing_consistency": {"status": "not_assessed"},
            "suspicious_character": None,
            "suspicious_characters": [],
            "suspicious_print_regions": [],
            "reasons": [
                *quality_issues,
                *(
                    [f"OCR word-box localization failed: {ocr_localization_error}"]
                    if ocr_localization_error
                    else []
                ),
                "The expiry date could not be uniquely localized from OCR; verify the printed date manually.",
            ],
            "reference_comparison": {
                "status": "unavailable",
                "reason": "No comparable date region was localized.",
                "reference": reference_metadata,
            },
            "image_quality": {
                "status": "insufficient" if quality_issues else "not_assessed",
                "issues": quality_issues,
                "laplacian_variance": None,
            },
            "region_bbox": None,
            "character_measurements": [],
            "heatmap_png_base64": None,
            "manual_verification_required": True,
            "product_reference_id": product_reference_id,
        }

    if quality_issues:
        reason = "Image quality checks reported issues, so character-level tampering conclusions are withheld."
        return {
            "status": "image_quality_insufficient",
            "status_label": STATUS_LABELS["image_quality_insufficient"],
            "visual_assessment": "not_assessed",
            "expiry_date_detected": candidate["value"],
            "expiry_assessment": expiry_assessment,
            "date_context": candidate["context"],
            "ocr_confidence": candidate["ocr_confidence"],
            "font_consistency": {"status": "not_assessed", "observations": []},
            "alignment_consistency": {"status": "not_assessed"},
            "character_spacing": {"status": "not_assessed"},
            "printing_consistency": {"status": "not_assessed"},
            "suspicious_character": None,
            "suspicious_characters": [],
            "suspicious_print_regions": [],
            "reasons": [*quality_issues, reason],
            "reference_comparison": {
                "status": "unavailable",
                "reason": "Image quality prevents reliable reference comparison.",
                "reference": reference_metadata,
            },
            "image_quality": {
                "status": "insufficient",
                "issues": [*quality_issues, reason],
                "laplacian_variance": None,
            },
            "region_bbox": candidate["bbox"],
            "character_measurements": [],
            "heatmap_png_base64": None,
            "manual_verification_required": True,
            "product_reference_id": product_reference_id,
        }

    current = _analyze_region(image, candidate)
    if current.get("quality_insufficient"):
        reasons = [*quality_issues, str(current.get("reason", "The expiry-date image is insufficient."))]
        suspicious_print_regions = current.get("suspicious_print_regions", [])
        status = (
            "medium_suspicion"
            if suspicious_print_regions
            else "image_quality_insufficient"
        )
        reasons.extend(
            suspicious_region["reason"]
            for suspicious_region in suspicious_print_regions
        )
        heatmap = (
            _make_heatmap(
                image,
                current["region_bbox"],
                [],
                suspicious_print_regions,
            )
            if suspicious_print_regions
            else None
        )
        return {
            "status": status,
            "status_label": STATUS_LABELS[status],
            "visual_assessment": (
                "medium_suspicion"
                if suspicious_print_regions
                else "not_assessed"
            ),
            "expiry_date_detected": candidate["value"],
            "date_localization_method": candidate.get(
                "date_localization_method",
                "original_ocr",
            ),
            "expiry_assessment": expiry_assessment,
            "date_context": candidate["context"],
            "ocr_confidence": candidate["ocr_confidence"],
            "font_consistency": {"status": "not_assessed", "observations": []},
            "alignment_consistency": {"status": "not_assessed"},
            "character_spacing": {"status": "not_assessed"},
            "printing_consistency": {
                "status": "inconsistent"
                if suspicious_print_regions
                else "not_assessed",
            },
            "suspicious_character": None,
            "suspicious_characters": [],
            "suspicious_print_regions": suspicious_print_regions,
            "reasons": reasons,
            "reference_comparison": {
                "status": "unavailable",
                "reason": "Image quality prevents reliable reference comparison.",
                "reference": reference_metadata,
            },
            "image_quality": {
                "status": "insufficient",
                "issues": reasons,
                "laplacian_variance": current.get("laplacian_variance"),
            },
            "region_bbox": current.get("region_bbox"),
            "character_measurements": current.get("characters", []),
            "heatmap_png_base64": heatmap,
            "manual_verification_required": True,
            "product_reference_id": product_reference_id,
        }

    reference_result: dict[str, Any]
    if reference_image is not None:
        reference_candidate = _candidate_from_lines(reference_ocr_data)
        reference_ocr_error = None
        if reference_candidate is None and pytesseract is not None:
            try:
                reference_data = pytesseract.image_to_data(
                    reference_image,
                    output_type=pytesseract.Output.DICT,
                )
                reference_candidate = _candidate_from_lines(reference_data)
            except (pytesseract.TesseractNotFoundError, OSError) as error:
                reference_ocr_error = str(error)
                reference_candidate = None
            except pytesseract.TesseractError as error:
                reference_ocr_error = str(error)
                reference_candidate = None
        if reference_candidate is None:
            reference_result = {
                "quality_insufficient": True,
                "reason": (
                    f"Reference image OCR failed: {reference_ocr_error}"
                    if reference_ocr_error
                    else "The verified reference image did not yield a localizable expiry date."
                ),
            }
        else:
            reference_result = _analyze_region(reference_image, reference_candidate)
        reference_comparison = _reference_comparison(
            current,
            reference_result,
            reference_metadata,
            candidate["value"],
            reference_candidate["value"] if reference_candidate else "",
        )
    else:
        reference_comparison = {
            "status": "unavailable",
            "reason": "No human-verified same-product reference image is configured for this product.",
            "reference": reference_metadata
            or {
                "status": "unavailable",
                "reason": "Manufacturer/reference verification is unavailable.",
            },
        }

    visual_status = current["visual_status"]
    reasons = [
        reason
        for character in current["suspicious_characters"]
        for reason in character["reasons"]
    ]
    reasons.extend(
        suspicious_region["reason"]
        for suspicious_region in current["suspicious_print_regions"]
    )
    if reference_comparison["status"] == "reference_differences_found":
        reasons.append(reference_comparison["reason"])
        if (
            visual_status == "no_suspicious_visual_inconsistency"
            and reference_comparison.get("different_measures")
        ):
            visual_status = "low_suspicion"
    if expiry_assessment["status"] in {
        "appears_expired",
        "expires_today",
        "manual_verification_required",
        "needs_label_confirmation",
    }:
        reasons.append(expiry_assessment["explanation"])
    if not reasons:
        reasons.append("No measured character-level visual inconsistency crossed the reporting thresholds.")

    reference_available = reference_comparison["status"] in {
        "reference_differences_found",
        "no_major_printing_metric_difference",
    }
    if (
        reference_comparison["status"] == "reference_differences_found"
        and not reference_comparison.get("different_measures")
    ):
        status = "manual_verification_required"
    elif visual_status == "no_suspicious_visual_inconsistency" and not reference_available:
        status = "manual_verification_required"
    else:
        status = visual_status
    return {
        "status": status,
        "status_label": STATUS_LABELS[status],
        "visual_assessment": visual_status,
        "expiry_date_detected": candidate["value"],
        "expiry_assessment": expiry_assessment,
        "date_context": candidate["context"],
        "date_localization_method": candidate.get(
            "date_localization_method",
            "original_ocr",
        ),
        "ocr_confidence": candidate["ocr_confidence"],
        "font_consistency": current["font_consistency"],
        "alignment_consistency": current["alignment_consistency"],
        "character_spacing": current["character_spacing"],
        "printing_consistency": current["printing_consistency"],
        "suspicious_character": current["suspicious_characters"][0]
        if current["suspicious_characters"]
        else None,
        "suspicious_characters": current["suspicious_characters"],
        "suspicious_print_regions": current["suspicious_print_regions"],
        "reasons": reasons,
        "reference_comparison": reference_comparison,
        "image_quality": {
            "status": "acceptable_for_visual_comparison",
            "issues": quality_issues,
            "laplacian_variance": current["printing_consistency"]["laplacian_variance"],
        },
        "region_bbox": current["region_bbox"],
        "character_measurements": current["characters"],
        "heatmap_png_base64": current["heatmap_png_base64"],
        "manual_verification_required": expiry_assessment["status"]
        in {
            "appears_expired",
            "expires_today",
            "manual_verification_required",
            "needs_label_confirmation",
        }
        or status
        in {"manual_verification_required", "image_quality_insufficient"}
        or status.endswith("suspicion"),
        "misprint_detected": bool(
            visual_status in {"low_suspicion", "medium_suspicion", "high_suspicion"}
            or current["suspicious_characters"]
            or current["suspicious_print_regions"]
        ),
        "misprint_summary": (
            "Possible misprint, overprinting, or altered print detected on the expiry-date region. "
            "Verify the original package carefully."
            if (
                visual_status in {"low_suspicion", "medium_suspicion", "high_suspicion"}
                or current["suspicious_characters"]
                or current["suspicious_print_regions"]
            )
            else "No visual misprint or overwriting inconsistency crossed the reporting thresholds."
        ),
        "product_reference_id": product_reference_id,
    }
