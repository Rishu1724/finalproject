import asyncio
import unittest
from dataclasses import asdict
from io import BytesIO
from unittest.mock import patch

from fastapi import UploadFile
from PIL import Image

from backend.app import main
from backend.app.main import ApprovedRule, evaluate_approved_rules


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
            main.pytesseract,
            "image_to_string",
            return_value="Rice, salt",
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
            main.pytesseract,
            "image_to_string",
            return_value="OTHER USE BY 17/01/26",
        ), patch.object(
            main.pytesseract,
            "image_to_data",
            return_value=word_boxes,
        ):
            response = asyncio.run(
                main.analyze_scan(upload, "Back panel", "packaged_food", None)
            )

        self.assertEqual(response["expiry_tampering"]["expiry_date_detected"], "17/01/26")
        self.assertEqual(response["expiry_tampering"]["expiry_assessment"]["status"], "appears_expired")
        self.assertEqual(response["status"], "needs_human_review")
        self.assertTrue(response["review_required"])
        self.assertTrue(
            any(finding["kind"] == "expiry_date" for finding in response["findings"])
        )


if __name__ == "__main__":
    unittest.main()
