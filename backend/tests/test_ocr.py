from __future__ import annotations

import unittest
from unittest.mock import patch

from PIL import Image

from backend.app import ocr


def recognized_words(
    words: list[str],
    confidence: str,
) -> dict[str, list[object]]:
    count = len(words)
    return {
        "text": words,
        "left": [20 + index * 30 for index in range(count)],
        "top": [10] * count,
        "width": [24] * count,
        "height": [12] * count,
        "conf": [confidence] * count,
        "page_num": [1] * count,
        "block_num": [1] * count,
        "par_num": [1] * count,
        "line_num": [1] * count,
    }


class LabelOCRTests(unittest.TestCase):
    def test_candidate_score_does_not_reward_high_confidence_punctuation(self) -> None:
        noise = recognized_words(["@", "|", "+"], "99")
        words = recognized_words(["BISCUITS", "NET", "WEIGHT"], "40")

        noise_score = ocr._candidate_score(noise, ocr._text_from_data(noise))
        words_score = ocr._candidate_score(words, ocr._text_from_data(words))

        self.assertEqual(noise_score, 0)
        self.assertGreater(words_score, noise_score)

    def test_rotated_ocr_boxes_are_mapped_back_to_source_coordinates(self) -> None:
        data = recognized_words(["17/01/26"], "90")

        mapped = ocr._map_data_to_source(data, 1, 90, (100, 80))

        self.assertEqual(mapped["left"], [78])
        self.assertEqual(mapped["top"], [20])
        self.assertEqual(mapped["width"], [12])
        self.assertEqual(mapped["height"], [24])

    def test_label_ocr_tries_rotated_images(self) -> None:
        empty = recognized_words([], "0")
        rotated_text = recognized_words(["USE", "BY", "17/01/26"], "90")
        outputs = [empty] * 3 + [rotated_text] * 3 + [empty] * 6
        image = Image.new("RGB", (100, 80), "white")
        with patch.object(ocr.pytesseract, "image_to_data", side_effect=outputs) as image_to_data:
            result = ocr.recognize_label(image)

        self.assertEqual(result.status, "completed")
        self.assertEqual(result.text, "USE BY 17/01/26")
        self.assertEqual(result.data["left"][0], 78)
        self.assertEqual(result.data["top"][0], 20)
        self.assertEqual(image_to_data.call_count, 12)

    def test_selects_high_confidence_preprocessed_text_and_maps_boxes_to_source(self) -> None:
        outputs = [
            recognized_words(["R1ce"], "30"),
            recognized_words(["Ingredients:", "Rice", "and", "salt"], "90"),
            recognized_words(["Ingredients:", "Rice", "and", "salt"], "70"),
        ] + [recognized_words([], "0")] * 9
        with patch.object(ocr.pytesseract, "image_to_data", side_effect=outputs):
            result = ocr.recognize_label(Image.new("RGB", (100, 80), "white"))

        self.assertEqual(result.status, "completed")
        self.assertEqual(result.text, "Ingredients: Rice and salt")
        self.assertEqual(result.data["left"][0], 10)
        self.assertEqual(result.data["width"][0], 12)
        self.assertEqual(result.word_boxes_status, "completed")

    def test_no_readable_text_is_explicitly_reported(self) -> None:
        empty = recognized_words([], "0")
        with patch.object(ocr.pytesseract, "image_to_data", return_value=empty):
            result = ocr.recognize_label(Image.new("RGB", (120, 80), "white"))

        self.assertEqual(result.status, "completed_no_text")
        self.assertEqual(result.text, "")
        self.assertEqual(result.word_boxes_status, "completed")

    def test_missing_tesseract_runtime_is_not_reported_as_success(self) -> None:
        with patch.object(
            ocr.pytesseract,
            "image_to_data",
            side_effect=ocr.pytesseract.TesseractNotFoundError(),
        ):
            result = ocr.recognize_label(Image.new("RGB", (120, 80), "white"))

        self.assertEqual(result.status, "runtime_not_installed")
        self.assertIsNotNone(result.error)
        self.assertEqual(result.word_boxes_status, "unavailable")


if __name__ == "__main__":
    unittest.main()
