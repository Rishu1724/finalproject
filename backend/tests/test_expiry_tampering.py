from __future__ import annotations

import base64
from datetime import date
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from PIL import Image, ImageDraw, ImageFilter

from backend.app import expiry_tampering


def ocr_data(date_text: str = "07-02-2027") -> dict[str, list[object]]:
    return {
        "text": ["EXP:", date_text],
        "left": [110, 200],
        "top": [100, 100],
        "width": [70, 220],
        "height": [40, 40],
        "conf": ["91", "94"],
        "page_num": [1, 1],
        "block_num": [1, 1],
        "par_num": [1, 1],
        "line_num": [1, 1],
    }


def synthetic_label(
    date_text: str = "07-02-2027",
    print_stroke: int = 4,
    final_stroke: int = 4,
    final_baseline_shift: int = 0,
    spacing_shift: int = 0,
    blur: bool = False,
    low_light: bool = False,
) -> tuple[Image.Image, list[dict[str, object]]]:
    image = Image.new("RGB", (640, 240), (245, 245, 245) if not low_light else (20, 20, 20))
    draw = ImageDraw.Draw(image)
    characters = list(date_text)
    x_positions = [200, 224, 248, 260, 284, 308, 320, 344, 368, 392]
    boxes: list[dict[str, object]] = []
    digit_segments = {
        "0": ("a", "b", "c", "d", "e", "f"),
        "1": ("b", "c"),
        "2": ("a", "b", "g", "e", "d"),
        "3": ("a", "b", "g", "c", "d"),
        "4": ("f", "g", "b", "c"),
        "5": ("a", "f", "g", "c", "d"),
        "6": ("a", "f", "g", "e", "c", "d"),
        "7": ("a", "b", "c"),
        "8": ("a", "b", "c", "d", "e", "f", "g"),
        "9": ("a", "b", "c", "d", "f", "g"),
    }
    ink = (15, 15, 15) if not low_light else (90, 90, 90)

    for character_index, character in enumerate(characters):
        x = x_positions[character_index] + (spacing_shift if character_index == 8 else 0)
        if character == "-":
            draw.line((x, 117, x + 7, 117), fill=ink, width=4)
            boxes.append({"character": character, "box": [x, 115, x + 8, 120]})
            continue
        y = 100 + (final_baseline_shift if character_index == len(characters) - 1 else 0)
        width, height = 18, 36
        stroke = final_stroke if character_index == len(characters) - 1 else print_stroke
        segments = {
            "a": (x + 3, y + 2, x + width - 3, y + 2),
            "b": (x + width - 3, y + 2, x + width - 3, y + height // 2),
            "c": (x + width - 3, y + height // 2, x + width - 3, y + height - 2),
            "d": (x + 3, y + height - 2, x + width - 3, y + height - 2),
            "e": (x + 3, y + height // 2, x + 3, y + height - 2),
            "f": (x + 3, y + 2, x + 3, y + height // 2),
            "g": (x + 3, y + height // 2, x + width - 3, y + height // 2),
        }
        for segment in digit_segments[character]:
            draw.line(segments[segment], fill=ink, width=stroke)
        boxes.append({"character": character, "box": [x, y, x + width, y + height]})

    if blur:
        image = image.filter(ImageFilter.GaussianBlur(radius=3))
    return image, boxes


class ExpiryTamperingTests(unittest.TestCase):
    def analyze(
        self,
        image: Image.Image,
        boxes: list[dict[str, object]],
        data: dict[str, list[object]] | None = None,
        quality_issues: list[str] | None = None,
        **kwargs: object,
    ) -> dict[str, object]:
        with patch.object(expiry_tampering, "_parse_character_boxes", return_value=boxes):
            return expiry_tampering.analyze_expiry_tampering(
                image=image,
                ocr_data=data or ocr_data(),
                quality_issues=quality_issues or [],
                **kwargs,
            )

    def test_consistent_genuine_print_reports_measured_characters_and_heatmap(self) -> None:
        image, boxes = synthetic_label()
        result = self.analyze(image, boxes)

        self.assertEqual(result["visual_assessment"], "no_suspicious_visual_inconsistency")
        self.assertEqual(result["status"], "manual_verification_required")
        self.assertTrue(result["manual_verification_required"])
        self.assertEqual(result["expiry_date_detected"], "07-02-2027")
        self.assertEqual(len(result["character_measurements"]), 8)
        self.assertTrue(base64.b64decode(result["heatmap_png_base64"]))
        self.assertEqual(result["reference_comparison"]["status"], "unavailable")

    def test_uniformly_different_print_style_is_not_flagged_as_a_single_digit_change(self) -> None:
        image, boxes = synthetic_label(print_stroke=6)
        result = self.analyze(image, boxes)

        self.assertEqual(result["visual_assessment"], "no_suspicious_visual_inconsistency")
        self.assertEqual(result["font_consistency"]["status"], "consistent")

    def test_thick_and_misaligned_final_digit_is_high_suspicion(self) -> None:
        image, boxes = synthetic_label(final_stroke=10, final_baseline_shift=13)
        result = self.analyze(image, boxes)

        self.assertEqual(result["visual_assessment"], "high_suspicion")
        self.assertEqual(result["status"], "high_suspicion")
        self.assertEqual(result["suspicious_character"]["character"], "7")
        self.assertGreaterEqual(len(result["suspicious_character"]["reasons"]), 2)

    def test_unusual_spacing_is_reported_without_comparing_digit_shapes(self) -> None:
        image, boxes = synthetic_label(spacing_shift=15)
        result = self.analyze(image, boxes)

        self.assertEqual(result["character_spacing"]["status"], "inconsistent")
        self.assertTrue(any("Gap before this digit" in reason for reason in result["reasons"]))

    def test_reference_date_difference_requires_review_but_is_not_visual_proof(self) -> None:
        current_image, current_boxes = synthetic_label("07-02-2028")
        reference_image, reference_boxes = synthetic_label("07-02-2027")
        with patch.object(
            expiry_tampering,
            "_parse_character_boxes",
            side_effect=[current_boxes, reference_boxes],
        ):
            result = expiry_tampering.analyze_expiry_tampering(
                image=current_image,
                ocr_data=ocr_data("07-02-2028"),
                quality_issues=[],
                product_reference_id="TEST-001",
                reference_image=reference_image,
                reference_metadata={
                    "status": "verified_reference_loaded",
                    "reference_id": "REF-1",
                },
                reference_ocr_data=ocr_data("07-02-2027"),
            )

        self.assertEqual(result["status"], "manual_verification_required")
        self.assertEqual(result["visual_assessment"], "no_suspicious_visual_inconsistency")
        self.assertTrue(result["reference_comparison"]["date_value_differs"])
        self.assertIn("batch", result["reference_comparison"]["date_value_comparison"])

    def test_blurred_or_low_light_input_is_not_given_a_tampering_verdict(self) -> None:
        blurred_image, boxes = synthetic_label(blur=True)
        blurred_result = self.analyze(blurred_image, boxes)
        low_light_image, low_light_boxes = synthetic_label(low_light=True)
        low_light_result = self.analyze(
            low_light_image,
            low_light_boxes,
            quality_issues=["Retake the panel with more light."],
        )

        self.assertEqual(blurred_result["status"], "image_quality_insufficient")
        self.assertEqual(low_light_result["status"], "image_quality_insufficient")
        self.assertEqual(blurred_result["visual_assessment"], "not_assessed")
        self.assertEqual(low_light_result["visual_assessment"], "not_assessed")

    def test_missing_or_ambiguous_date_requires_manual_verification(self) -> None:
        image, _ = synthetic_label()
        result = expiry_tampering.analyze_expiry_tampering(
            image=image,
            ocr_data=ocr_data("07-02-2027") | {
                "text": ["EXP:", "07-02-2027", "Expiry:", "01-01-2026"],
                "left": [110, 200, 110, 200],
                "top": [100, 100, 160, 160],
                "width": [70, 220, 70, 220],
                "height": [40, 40, 40, 40],
                "conf": ["91", "94", "90", "93"],
                "page_num": [1, 1, 1, 1],
                "block_num": [1, 1, 1, 1],
                "par_num": [1, 1, 1, 1],
                "line_num": [1, 1, 2, 2],
            },
            quality_issues=[],
        )

        self.assertEqual(result["status"], "manual_verification_required")
        self.assertIsNone(result["expiry_date_detected"])

    def test_date_split_across_ocr_tokens_is_localized(self) -> None:
        image, boxes = synthetic_label()
        split_data = {
            "text": ["EXP:", "07", "-", "02", "-", "2027"],
            "left": [110, 200, 224, 260, 308, 320],
            "top": [100, 100, 100, 100, 100, 100],
            "width": [70, 18, 8, 18, 8, 90],
            "height": [40, 40, 5, 40, 5, 40],
            "conf": ["91", "94", "90", "93", "90", "94"],
            "page_num": [1] * 6,
            "block_num": [1] * 6,
            "par_num": [1] * 6,
            "line_num": [1] * 6,
        }
        result = self.analyze(image, boxes, data=split_data)

        self.assertEqual(result["expiry_date_detected"], "07-02-2027")
        self.assertEqual(result["date_context"], "expiry_labelled")

    def test_compact_ocr_date_after_expiry_label_is_normalized(self) -> None:
        candidate = expiry_tampering._candidate_from_lines(ocr_data("1701/26"))

        self.assertIsNotNone(candidate)
        self.assertEqual(candidate["value"], "17/01/26")
        self.assertEqual(candidate["context"], "expiry_labelled")

    def test_expiry_label_crop_recovers_a_date_from_rotated_ocr_line(self) -> None:
        image = Image.new("RGB", (640, 240), "white")
        source_data = {
            "text": ["USE", "BY", "17101126"],
            "left": [20, 60, 120],
            "top": [30, 30, 30],
            "width": [30, 25, 80],
            "height": [15, 15, 15],
            "conf": ["90", "90", "70"],
            "page_num": [1, 1, 1],
            "block_num": [1, 1, 1],
            "par_num": [1, 1, 1],
            "line_num": [1, 1, 1],
        }
        with patch.object(
            expiry_tampering.pytesseract,
            "image_to_data",
            side_effect=[source_data, ocr_data("17/01/26")],
        ):
            candidate = expiry_tampering._localized_expiry_label_date_candidate(image)

        self.assertIsNotNone(candidate)
        self.assertEqual(candidate["value"], "17/01/26")
        self.assertEqual(candidate["context"], "expiry_labelled")
        self.assertEqual(candidate["date_localization_method"], "expiry_label_crop_ocr")

    def test_invalid_date_candidate_is_not_reported_as_an_expiry_date(self) -> None:
        image, _ = synthetic_label()
        result = expiry_tampering.analyze_expiry_tampering(
            image=image,
            ocr_data=ocr_data("39-19-2027"),
            quality_issues=[],
        )

        self.assertEqual(result["status"], "manual_verification_required")
        self.assertIsNone(result["expiry_date_detected"])

    def test_use_by_date_with_ocr_word_order_is_detected_and_compared_to_today(self) -> None:
        data = {
            "text": ["OTHER", "USE", "BY", "17/01/26"],
            "left": [441, 415, 414, 423],
            "top": [230, 367, 436, 658],
            "width": [50, 40, 25, 44],
            "height": [20, 20, 20, 165],
            "conf": ["5", "12", "10", "4"],
            "page_num": [1] * 4,
            "block_num": [1] * 4,
            "par_num": [1] * 4,
            "line_num": [3] * 4,
        }
        candidate = expiry_tampering._candidate_from_lines(data)
        assessment = expiry_tampering._assess_expiry_date(
            candidate["value"],
            candidate["context"],
            date(2026, 12, 27),
        )

        self.assertEqual(candidate["value"], "17/01/26")
        self.assertEqual(candidate["context"], "expiry_labelled")
        self.assertEqual(assessment["status"], "appears_expired")
        self.assertEqual(assessment["parsed_date"], "2026-01-17")
        self.assertTrue(assessment["appears_expired"])

    def test_expiry_label_selects_nearest_date_when_multiple_dates_share_a_line(self) -> None:
        data = {
            "text": ["PKD.", "18/08/25", "OTHER", "17/01/26", "USE", "BY"],
            "left": [10, 55, 150, 210, 290, 330],
            "top": [20] * 6,
            "width": [35, 80, 45, 80, 35, 25],
            "height": [20] * 6,
            "conf": ["90"] * 6,
            "page_num": [1] * 6,
            "block_num": [1] * 6,
            "par_num": [1] * 6,
            "line_num": [1] * 6,
        }

        candidate = expiry_tampering._candidate_from_lines(data)

        self.assertIsNotNone(candidate)
        self.assertEqual(candidate["value"], "17/01/26")
        self.assertEqual(candidate["context"], "expiry_labelled")

    def test_expiry_label_on_adjacent_ocr_line_links_to_nearest_date(self) -> None:
        data = {
            "text": ["18/08/25", "17/01/26", "USE", "BY"],
            "left": [20, 20, 20, 55],
            "top": [20, 55, 85, 85],
            "width": [80, 80, 30, 25],
            "height": [18] * 4,
            "conf": ["90"] * 4,
            "page_num": [1] * 4,
            "block_num": [1] * 4,
            "par_num": [1] * 4,
            "line_num": [1, 2, 3, 3],
        }

        candidate = expiry_tampering._candidate_from_lines(data)

        self.assertIsNotNone(candidate)
        self.assertEqual(candidate["value"], "17/01/26")
        self.assertEqual(candidate["context"], "expiry_labelled")

    def test_preprocessed_local_ocr_recovers_a_date_missed_by_full_image_ocr(self) -> None:
        image = Image.new("RGB", (640, 800), "white")
        source_data = {
            "text": ["28", "i1-202", "27", "797729"],
            "left": [99, 167, 102, 148],
            "top": [626, 613, 651, 645],
            "width": [61, 127, 62, 127],
            "height": [24, 55, 23, 28],
            "conf": ["0", "10", "3", "2"],
            "page_num": [1] * 4,
            "block_num": [1] * 4,
            "par_num": [1] * 4,
            "line_num": [1, 1, 2, 3],
        }
        recognized_date = {
            "text": ["28/11/2026"],
            "left": [28],
            "top": [0],
            "width": [447],
            "height": [82],
            "conf": ["48"],
            "page_num": [1],
            "block_num": [1],
            "par_num": [1],
            "line_num": [1],
        }
        no_recognized_date = {
            "text": [""],
            "left": [0],
            "top": [0],
            "width": [0],
            "height": [0],
            "conf": ["-1"],
            "page_num": [1],
            "block_num": [1],
            "par_num": [1],
            "line_num": [1],
        }
        with patch.object(
            expiry_tampering.pytesseract,
            "image_to_data",
            side_effect=[recognized_date, *([no_recognized_date] * 5)],
        ):
            candidate = expiry_tampering._localized_date_candidate(image, source_data)

        self.assertIsNotNone(candidate)
        self.assertEqual(candidate["value"], "28/11/2026")
        self.assertEqual(candidate["date_localization_method"], "preprocessed_local_ocr")
        self.assertLessEqual(candidate["comparison_bbox"][0], 90)
        self.assertLessEqual(candidate["comparison_bbox"][1], 610)
        self.assertGreaterEqual(candidate["comparison_bbox"][2], 310)
        self.assertGreaterEqual(candidate["comparison_bbox"][3], 675)

    def test_large_joined_ink_component_is_reported_as_possible_overprinting(self) -> None:
        image = Image.new("RGB", (240, 90), "white")
        draw = ImageDraw.Draw(image)
        for baseline in (18, 48):
            for index in range(8):
                left = 20 + index * 25
                draw.rectangle((left, baseline, left + 8, baseline + 21), fill="black")
        draw.line((125, 25, 158, 64), fill="black", width=7)

        regions = expiry_tampering._detect_suspicious_ink_regions(
            image,
            [10, 10, 230, 82],
        )

        self.assertEqual(len(regions), 1)
        self.assertIn("possible overprinting", regions[0]["reason"])
        self.assertGreater(regions[0]["component_area_px"], regions[0]["median_component_area_px"] * 2.5)

    def test_two_clean_printed_date_lines_do_not_create_an_overprint_warning(self) -> None:
        image = Image.new("RGB", (240, 90), "white")
        draw = ImageDraw.Draw(image)
        for baseline in (18, 48):
            for index in range(8):
                left = 20 + index * 25
                draw.rectangle((left, baseline, left + 8, baseline + 21), fill="black")

        regions = expiry_tampering._detect_suspicious_ink_regions(
            image,
            [10, 10, 230, 82],
        )

        self.assertEqual(regions, [])

    def test_month_year_date_requires_manual_interpretation(self) -> None:
        assessment = expiry_tampering._assess_expiry_date(
            "01/2026",
            "expiry_labelled",
            date(2026, 12, 27),
        )

        self.assertEqual(assessment["status"], "manual_verification_required")
        self.assertIsNone(assessment["appears_expired"])
        self.assertIn("month-level precision", assessment["explanation"])

    def test_reference_catalog_requires_human_verification_and_matching_hash(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            reference_root = Path(temporary_directory)
            image_path = reference_root / "sample.png"
            image = Image.new("RGB", (20, 20), "white")
            image.save(image_path, format="PNG")
            image_hash = hashlib.sha256(image_path.read_bytes()).hexdigest()
            manifest_path = reference_root / "manifest.json"
            manifest_path.write_text(
                json.dumps(
                    {
                        "references": [
                            {
                                "product_reference_id": "TEST-001",
                                "reference_id": "REF-1",
                                "image_path": "sample.png",
                                "sha256": image_hash,
                                "verification_status": "human_verified",
                                "verified_by": "Food-label reviewer",
                                "verified_at": "2026-12-27",
                                "source": "Permissioned sample",
                            }
                        ]
                    }
                ),
                encoding="utf-8",
            )
            with patch.object(expiry_tampering, "REFERENCE_DIR", reference_root), patch.object(
                expiry_tampering,
                "REFERENCE_MANIFEST",
                manifest_path,
            ):
                loaded, metadata = expiry_tampering.load_verified_reference("TEST-001")
                self.assertEqual(loaded.size, (20, 20))
                self.assertEqual(metadata["status"], "verified_reference_loaded")

                manifest_path.write_text(
                    manifest_path.read_text(encoding="utf-8").replace(image_hash, "0" * 64),
                    encoding="utf-8",
                )
                with self.assertRaisesRegex(ValueError, "hash does not match"):
                    expiry_tampering.load_verified_reference("TEST-001")


if __name__ == "__main__":
    unittest.main()
