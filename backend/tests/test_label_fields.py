from __future__ import annotations

import unittest

from backend.app.label_fields import extract_label_fields


class OCRLabelFieldTests(unittest.TestCase):
    def test_extracts_labeled_values_and_keeps_them_as_candidates(self) -> None:
        ocr_text = """BISCUITS NET WEIGHT
53 9
MRP. 2
10.00
₹0.19/g
PKD.
18/08/25
17/01/26
USE BY
8082586
LOT No.
MACHINE CODE
116 11:48"""

        fields = {
            field["name"]: field
            for field in extract_label_fields(ocr_text)
        }

        self.assertEqual(fields["Net weight / quantity (OCR)"]["value"], "53 9")
        self.assertEqual(fields["MRP (OCR)"]["value"], "10.00")
        self.assertEqual(fields["Unit price (OCR)"]["value"], "₹0.19/g")
        self.assertEqual(fields["Packed date (OCR)"]["value"], "18/08/25")
        self.assertEqual(fields["Use-by / expiry date (OCR)"]["value"], "17/01/26")
        self.assertEqual(fields["Lot / batch number (OCR)"]["value"], "8082586")
        self.assertEqual(fields["Machine code (OCR)"]["value"], "116 11:48")
        self.assertTrue(all(field["status"] == "candidate" for field in fields.values()))
        self.assertNotIn("Product name / brand", fields)

    def test_empty_ocr_does_not_invent_candidate_fields(self) -> None:
        self.assertEqual(extract_label_fields(""), [])

    def test_extracts_values_when_ocr_joins_fields_and_places_date_before_use_by(self) -> None:
        ocr_text = (
            "a 7 am ~ BISCUITS NET; WEIGHT mi 539 MRP 10.00 CL. OF %0.19/g "
            "__ ALLTAXES) 7% PKD. 18/08/25 OTHER 17/01/26 USE BY a LOT No "
            "60825386 B® 116 11:48 SS. wacuinecone"
        )

        fields = {
            field["name"]: field["value"]
            for field in extract_label_fields(ocr_text)
        }

        self.assertEqual(fields["Net weight / quantity (OCR)"], "mi 539")
        self.assertEqual(fields["MRP (OCR)"], "10.00")
        self.assertEqual(fields["Unit price (OCR)"], "0.19/g")
        self.assertEqual(fields["Packed date (OCR)"], "18/08/25")
        self.assertEqual(fields["Use-by / expiry date (OCR)"], "17/01/26")
        self.assertEqual(fields["Lot / batch number (OCR)"], "60825386")


if __name__ == "__main__":
    unittest.main()
