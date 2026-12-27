import asyncio
import unittest
from dataclasses import asdict
from io import BytesIO
from unittest.mock import patch

from fastapi import UploadFile
from PIL import Image

from backend.app import main
from backend.app.main import ApprovedRule, build_product_assessment, evaluate_approved_rules
from backend.app.ocr import OCRResult


class ApprovedRuleEvaluationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.rule = ApprovedRule(
            rule_id="FSSAI-TEST-001",
            version="1",
            title="Ingredients declaration",
            field="ingredients",
            product_category="packaged_food",
            panels=("Back panel",),
            evidence_pattern=r"ingredients\s*:",
            requirement="An ingredients declaration must be visible.",
            authority="Food Safety and Standards Authority of India",
            source_title="Food Safety and Standards (Labelling and Display) Regulations",
            provision="Example provision",
            source_url="https://www.fssai.gov.in/",
            reviewer="Human reviewer",
            verified_at="2026-12-27",
        )

    def test_matching_rule_passes_and_keeps_its_source_reference(self) -> None:
        result = evaluate_approved_rules(
            "Ingredients: rice, salt",
            "Back panel",
            "packaged_food",
            [self.rule],
        )

        self.assertEqual(result["status"], "passed")
        self.assertFalse(result["review_required"])
        self.assertEqual(result["fields"][0]["value"], "Ingredients:")
        self.assertEqual(result["findings"][0]["source_url"], self.rule.source_url)

    def test_missing_required_text_is_flagged_for_human_review(self) -> None:
        result = evaluate_approved_rules(
            "Rice, salt",
            "Back panel",
            "packaged_food",
            [self.rule],
        )

        self.assertEqual(result["status"], "flagged")
        self.assertTrue(result["review_required"])
        self.assertIsNone(result["findings"][0]["observed_text"])
        self.assertIn("reviewer must verify", result["findings"][0]["explanation"])

    def test_no_applicable_rule_never_becomes_a_legal_failure(self) -> None:
        result = evaluate_approved_rules(
            "Ingredients: rice, salt",
            "Front panel",
            "packaged_food",
            [self.rule],
        )

        self.assertEqual(result["status"], "needs_human_review")
        self.assertTrue(result["review_required"])
        self.assertEqual(result["rules_applied"], [])

    def test_empty_rule_catalog_explains_that_regulatory_checks_did_not_run(self) -> None:
        result = evaluate_approved_rules(
            "Ingredients: rice, salt",
            "Back panel",
            "packaged_food",
            [],
        )

        self.assertEqual(result["status"], "needs_human_review")
        self.assertEqual(
            result["findings"][0]["title"],
            "No verified regulatory rules are active",
        )
        self.assertIn("no FSSAI or Legal Metrology compliance checks ran", result["findings"][0]["explanation"])
        self.assertEqual(result["rules_applied"], [])

    def test_product_assessment_distinguishes_expired_suspicious_passed_and_review(self) -> None:
        expiry_report = {
            "expiry_assessment": {
                "status": "appears_expired",
                "explanation": "The date is in the past.",
            },
            "visual_assessment": "no_suspicious_visual_inconsistency",
        }
        expired = build_product_assessment(
            "needs_human_review",
            True,
            expiry_report,
            [],
        )
        self.assertEqual(expired["status"], "expired")
        self.assertIn("past", expired["explanation"])

        suspicious = build_product_assessment(
            "needs_human_review",
            True,
            {
                "expiry_assessment": {"status": "not_expired"},
                "visual_assessment": "medium_suspicion",
                "reasons": ["One printed character differs from its neighbors."],
            },
            [],
        )
        self.assertEqual(suspicious["status"], "possible_tampering")
        self.assertIn("character differs", suspicious["explanation"])

        passed = build_product_assessment(
            "passed",
            False,
            {"expiry_assessment": {"status": "not_expired"}},
            [],
        )
        self.assertEqual(passed["status"], "passed")

        review = build_product_assessment(
            "needs_human_review",
            True,
            {"expiry_assessment": {"status": "manual_verification_required"}},
            [],
        )
        self.assertEqual(review["status"], "needs_human_review")

        screening_passed = build_product_assessment(
            "needs_human_review",
            True,
            {
                "expiry_date_detected": "15/08/2029",
                "expiry_assessment": {"status": "not_expired"},
                "visual_assessment": "no_suspicious_visual_inconsistency",
                "misprint_detected": False,
            },
            [],
            ocr_status="completed",
            quality_issues=[],
            rules_applied_count=0,
        )
        self.assertEqual(screening_passed["status"], "passed")
        self.assertIn("valid date", screening_passed["label"].lower())

        misprint = build_product_assessment(
            "needs_human_review",
            True,
            {
                "expiry_assessment": {"status": "not_expired"},
                "visual_assessment": "no_suspicious_visual_inconsistency",
                "misprint_detected": True,
                "reasons": ["Joined ink region spans two character lines."],
            },
            [],
        )
        self.assertEqual(misprint["status"], "possible_tampering")
        self.assertIn("misprint", misprint["label"].lower())

    def test_localized_expiry_date_corrects_the_ocr_transcript(self) -> None:
        transcript = "PKD.\n18/08/25\nUSE BY\n17101126\nLOT No.\n8082586"
        expiry_report = {
            "date_localization_method": "expiry_label_crop_ocr",
            "date_context": "expiry_labelled",
            "expiry_date_detected": "17/01/26",
        }

        corrected = main._include_localized_expiry_in_ocr_text(transcript, expiry_report)

        self.assertEqual(
            corrected,
            "PKD.\n18/08/25\nUSE BY\n17/01/26\nLOT No.\n8082586",
        )

    def test_rule_must_be_human_verified_and_use_an_official_source(self) -> None:
        rule_data = asdict(self.rule)
        rule_data["panels"] = list(self.rule.panels)
        rule_data["verification_status"] = "draft"
        with self.assertRaisesRegex(ValueError, "human-verified"):
            ApprovedRule.from_dict(rule_data)

        rule_data["verification_status"] = "human_verified"
        rule_data["source_url"] = "https://example.com/rule.pdf"
        with self.assertRaisesRegex(ValueError, "official government domain"):
            ApprovedRule.from_dict(rule_data)

        rule_data["source_url"] = self.rule.source_url
        rule_data["authority"] = "Department of Consumer Affairs, Government of India"
        with self.assertRaisesRegex(ValueError, "authority must match"):
            ApprovedRule.from_dict(rule_data)

    def test_analysis_endpoint_returns_flagged_report_when_approved_rule_fails(self) -> None:
        image_buffer = BytesIO()
        Image.new("RGB", (1200, 900), (220, 220, 220)).save(image_buffer, format="PNG")
        image_buffer.seek(0)
        upload = UploadFile(
            filename="synthetic-label.png",
            file=image_buffer,
            headers={"content-type": "image/png"},
        )

        with patch.object(main, "load_active_rules", return_value=[self.rule]), patch.object(
            main,
            "recognize_label",
            return_value=OCRResult(
                "Rice, salt",
                {
                    "text": ["Rice,", "salt"],
                    "left": [10, 70],
                    "top": [10, 10],
                    "width": [50, 40],
                    "height": [20, 20],
                    "conf": ["90", "90"],
                    "page_num": [1, 1],
                    "block_num": [1, 1],
                    "par_num": [1, 1],
                    "line_num": [1, 1],
                },
                "completed",
                None,
                "completed",
                None,
            ),
        ):
            result = main.analyze_scan(upload, "Back panel", "packaged_food", None)
            response = asyncio.run(result)

        self.assertEqual(response["status"], "flagged")
        self.assertTrue(response["review_required"])
        self.assertEqual(response["findings"][0]["provision"], self.rule.provision)
        self.assertEqual(response["ocr"]["text"], "Rice, salt")
        self.assertEqual(
            response["expiry_tampering"]["status"],
            "manual_verification_required",
        )

    def test_expired_use_by_date_is_reported_for_human_review(self) -> None:
        image_buffer = BytesIO()
        Image.new("RGB", (1200, 900), (220, 220, 220)).save(image_buffer, format="PNG")
        image_buffer.seek(0)
        upload = UploadFile(
            filename="expiry-label.png",
            file=image_buffer,
            headers={"content-type": "image/png"},
        )
        word_boxes = {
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
        with patch.object(main, "load_active_rules", return_value=[]), patch.object(
            main,
            "recognize_label",
            return_value=OCRResult(
                "OTHER USE BY 17/01/26",
                word_boxes,
                "completed",
                None,
                "completed",
                None,
            ),
        ):
            response = asyncio.run(
                main.analyze_scan(upload, "Back panel", "packaged_food", None)
            )

        self.assertEqual(response["expiry_tampering"]["expiry_date_detected"], "17/01/26")
        self.assertEqual(response["expiry_tampering"]["expiry_assessment"]["status"], "appears_expired")
        self.assertEqual(response["status"], "needs_human_review")
        self.assertTrue(response["review_required"])
        self.assertEqual(response["product_assessment"]["status"], "expired")
        self.assertIn(
            "Use-by / expiry date (OCR)",
            [field["name"] for field in response["fields"]],
        )
        self.assertTrue(
            any(finding["kind"] == "expiry_date" for finding in response["findings"])
        )

    def test_missing_tesseract_returns_review_report_instead_of_500(self) -> None:
        image_buffer = BytesIO()
        Image.new("RGB", (1200, 900), (220, 220, 220)).save(image_buffer, format="PNG")
        image_buffer.seek(0)
        upload = UploadFile(
            filename="label.png",
            file=image_buffer,
            headers={"content-type": "image/png"},
        )

        with patch.object(main, "load_active_rules", return_value=[]), patch.object(
            main,
            "recognize_label",
            return_value=OCRResult(
                "",
                None,
                "runtime_not_installed",
                "The Tesseract executable could not be started.",
                "unavailable",
                None,
            ),
        ), patch(
            "backend.app.expiry_tampering.pytesseract.image_to_data",
            side_effect=OSError("tesseract is not installed"),
        ):
            response = asyncio.run(
                main.analyze_scan(upload, "Front panel", "packaged_food", None)
            )

        self.assertEqual(response["status"], "needs_human_review")
        self.assertTrue(response["review_required"])
        self.assertEqual(response["ocr"]["status"], "runtime_not_installed")
        self.assertEqual(
            response["expiry_tampering"]["status"],
            "manual_verification_required",
        )

    def test_health_reports_when_tesseract_is_unavailable(self) -> None:
        with patch.object(
            main,
            "runtime_health",
            return_value={
                "ocr_runtime": "unavailable",
                "ocr_error": "The Tesseract executable could not be started.",
            },
        ):
            response = main.health()

        self.assertEqual(response["status"], "ok")
        self.assertEqual(response["ocr_runtime"], "unavailable")
        self.assertIn("Tesseract", response["ocr_error"])


if __name__ == "__main__":
    unittest.main()
