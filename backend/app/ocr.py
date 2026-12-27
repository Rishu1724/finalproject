from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
import math
import os
import re
import time
from typing import Any

import cv2
import numpy as np
from PIL import Image

try:
    import pytesseract
except ImportError:
    pytesseract = None


@dataclass(frozen=True)
class OCRResult:
    text: str
    data: dict[str, list[Any]] | None
    status: str
    error: str | None
    word_boxes_status: str
    word_boxes_error: str | None


def _configure_tesseract() -> None:
    os.environ.setdefault("OMP_THREAD_LIMIT", "1")
    if pytesseract is None:
        return
    configured_command = os.getenv("TESSERACT_CMD")
    if configured_command:
        pytesseract.pytesseract.tesseract_cmd = configured_command


def runtime_health() -> dict[str, str]:
    if pytesseract is None:
        return {
            "ocr_runtime": "unavailable",
            "ocr_error": "The pytesseract package is not installed.",
        }

    _configure_tesseract()
    try:
        version = str(pytesseract.get_tesseract_version())
    except (pytesseract.TesseractNotFoundError, pytesseract.TesseractError, OSError):
        return {
            "ocr_runtime": "unavailable",
            "ocr_error": "The Tesseract executable could not be started.",
        }
    return {"ocr_runtime": "ready", "tesseract_version": version}


def _map_data_to_source(
    data: dict[str, list[Any]],
    scale: float,
    rotation: int,
    source_size: tuple[int, int],
) -> dict[str, list[Any]]:
    mapped = dict(data)
    if scale != 1:
        for key in ("left", "top", "width", "height"):
            if key in data:
                mapped[key] = [
                    round(float(value) / scale) if value is not None else 0
                    for value in data[key]
                ]

    if rotation == 0:
        return mapped

    left_values = list(mapped.get("left", []))
    top_values = list(mapped.get("top", []))
    width_values = list(mapped.get("width", []))
    height_values = list(mapped.get("height", []))
    count = min(len(left_values), len(top_values), len(width_values), len(height_values))
    for index in range(count):
        left = int(left_values[index])
        top = int(top_values[index])
        right = left + int(width_values[index])
        bottom = top + int(height_values[index])
        left, top, right, bottom = _rotated_box_to_source(
            [left, top, right, bottom],
            rotation,
            source_size,
        )
        left_values[index] = left
        top_values[index] = top
        width_values[index] = right - left
        height_values[index] = bottom - top

    mapped["left"] = left_values
    mapped["top"] = top_values
    mapped["width"] = width_values
    mapped["height"] = height_values
    return mapped


def _rotated_box_to_source(
    box: list[int],
    rotation: int,
    source_size: tuple[int, int],
) -> list[int]:
    left, top, right, bottom = box
    source_width, source_height = source_size
    if rotation == 90:
        return [source_width - bottom, left, source_width - top, right]
    if rotation == 180:
        return [
            source_width - right,
            source_height - bottom,
            source_width - left,
            source_height - top,
        ]
    if rotation == 270:
        return [top, source_height - right, bottom, source_height - left]
    return box


def _text_from_data(data: dict[str, list[Any]]) -> str:
    text_values = data.get("text", [])
    line_keys = ("page_num", "block_num", "par_num", "line_num")
    lines: dict[tuple[str, ...], list[str]] = {}
    for index, value in enumerate(text_values):
        word = str(value).strip()
        if not word:
            continue
        key = tuple(
            str(data.get(name, [index] * len(text_values))[index])
            for name in line_keys
        )
        lines.setdefault(key, []).append(word)
    return "\n".join(" ".join(words) for words in lines.values())


LABEL_KEYWORD_PATTERN = re.compile(
    r"\b(?:mrp|pkd|mfg|mfd|exp(?:iry)?|use\s*by|best\s*before|net\s*(?:wt|weight|qty|quantity)|fssai|lic|batch|lot|ingredients?)\b",
    re.IGNORECASE,
)


def _candidate_score(data: dict[str, list[Any]], text: str) -> float:
    if not text:
        return -1.0
    confidences: list[float] = []
    for token, value in zip(data.get("text", []), data.get("conf", [])):
        if len("".join(character for character in str(token) if character.isalnum())) < 2:
            continue
        try:
            confidence = float(value)
        except (TypeError, ValueError):
            continue
        if confidence >= 0:
            confidences.append(confidence)
    if not confidences:
        return 0.0
    base_score = (sum(confidences) / len(confidences)) * math.sqrt(len(confidences))
    keyword_hits = len(LABEL_KEYWORD_PATTERN.findall(text))
    if keyword_hits:
        base_score *= 1.0 + min(0.18, keyword_hits * 0.03)
    return base_score


def _word_stats(data: dict[str, list[Any]]) -> tuple[int, float]:
    confidences: list[float] = []
    for token, value in zip(data.get("text", []), data.get("conf", [])):
        if len("".join(character for character in str(token) if character.isalnum())) < 2:
            continue
        try:
            confidence = float(value)
        except (TypeError, ValueError):
            continue
        if confidence >= 0:
            confidences.append(confidence)
    if not confidences:
        return 0, 0.0
    return len(confidences), sum(confidences) / len(confidences)


def _is_strong_label_match(data: dict[str, list[Any]], text: str) -> bool:
    if not text:
        return False
    word_count, mean_confidence = _word_stats(data)
    if word_count < 4:
        return False
    keyword_hits = len(LABEL_KEYWORD_PATTERN.findall(text))
    return (word_count >= 5 and mean_confidence >= 68.0) or (
        keyword_hits >= 1 and mean_confidence >= 62.0
    )


def _ocr_variants(image: Image.Image) -> Iterator[tuple[Image.Image, float, str, int]]:
    for rotation in (0, 90, 180, 270):
        oriented = image if rotation == 0 else image.rotate(rotation, expand=True)
        rgb = np.asarray(oriented.convert("RGB"))
        height, width = rgb.shape[:2]
        scale = min(2.0, 1280.0 / max(width, height))
        resized_width = max(1, round(width * scale))
        resized_height = max(1, round(height * scale))
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        if float(np.median(gray)) < 95:
            gray = cv2.bitwise_not(gray)
        enlarged = cv2.resize(
            gray,
            (resized_width, resized_height),
            interpolation=cv2.INTER_CUBIC if scale > 1 else cv2.INTER_AREA,
        )
        denoised = cv2.medianBlur(enlarged, 3)
        enhanced = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8)).apply(denoised)
        thresholded = cv2.threshold(
            enhanced,
            0,
            255,
            cv2.THRESH_BINARY + cv2.THRESH_OTSU,
        )[1]
        yield (oriented.convert("RGB"), 1.0, "--oem 3 --psm 11", rotation)
        yield (Image.fromarray(enhanced), scale, "--oem 3 --psm 6", rotation)
        yield (Image.fromarray(thresholded), scale, "--oem 3 --psm 11", rotation)


def recognize_label(image: Image.Image) -> OCRResult:
    if pytesseract is None:
        return OCRResult(
            "",
            None,
            "runtime_not_installed",
            "The pytesseract package is not installed.",
            "unavailable",
            None,
        )

    _configure_tesseract()
    best: tuple[float, str, dict[str, list[Any]]] | None = None
    tesseract_errors: list[str] = []
    last_rotation = 0
    deadline = time.monotonic() + 18.0
    for variant, scale, config, rotation in _ocr_variants(image):
        if time.monotonic() >= deadline and best is not None:
            break
        if rotation != last_rotation and best is not None:
            best_words, best_conf = _word_stats(best[2])
            if best_words >= 5 and best_conf >= 55.0:
                break
        last_rotation = rotation
        try:
            raw_data = pytesseract.image_to_data(
                variant,
                config=config,
                output_type=pytesseract.Output.DICT,
                timeout=8,
            )
        except (pytesseract.TesseractNotFoundError, OSError):
            return OCRResult(
                "",
                None,
                "runtime_not_installed",
                "The Tesseract executable could not be started.",
                "unavailable",
                None,
            )
        except (pytesseract.TesseractError, RuntimeError) as error:
            tesseract_errors.append(str(error))
            continue

        mapped_data = _map_data_to_source(raw_data, scale, rotation, image.size)
        candidate_text = _text_from_data(mapped_data)
        score = _candidate_score(mapped_data, candidate_text)
        if best is None or score > best[0]:
            best = (score, candidate_text, mapped_data)
        if _is_strong_label_match(mapped_data, candidate_text):
            break

    if best is None:
        error_detail = "; ".join(tesseract_errors) or "Tesseract returned no usable OCR result."
        return OCRResult(
            "",
            None,
            "processing_error",
            error_detail,
            "failed",
            error_detail,
        )

    _, text, data = best
    return OCRResult(
        text=text,
        data=data,
        status="completed" if text else "completed_no_text",
        error=None,
        word_boxes_status="completed",
        word_boxes_error=None,
    )
