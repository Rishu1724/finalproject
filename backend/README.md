# Backend

FastAPI validates uploaded images, measures basic image quality, runs
Tesseract OCR, and returns a structured evidence report. OCR is candidate
evidence; it is not a legal decision.

## Rule evaluation

The deterministic evaluator reads JSON files from `rules/active/`. It only
accepts rules marked `human_verified`, scoped to a product category and
captured panel, and linked to an HTTPS source on an approved government
domain. Each rule stores its field, expected requirement, evidence-matching
pattern, authority, exact provision, reviewer, and verification date.

When a matching rule is missing from OCR output, the API returns
`status: "flagged"` and `review_required: true`. This means a potential
discrepancy was detected, not a final legal violation; a reviewer must verify
the full package image. If image quality, OCR, or rule coverage is insufficient,
the API returns `needs_human_review` and does not invent a pass or failure.
The active rule catalog is currently empty until source provisions are
verified and added.

`GET /health` reports whether the Tesseract executable is available and its
version; the API can be reachable while OCR is unavailable.
`GET /api/v1/rules` lists only validated active rules.
`POST /api/v1/scans/analyze` returns the complete OCR text, quality details,
candidate fields, findings, applied rule versions, and source references.
Invalid active rule files fail explicitly rather than being silently ignored.
Common label values such as net quantity, MRP, packed date, use-by date, and
lot/batch number are exposed as unverified OCR candidate fields; they are not
compliance decisions or manufacturer-verified product facts.
Date extraction links an explicit expiry label to its nearest OCR date, even
when the label and date are split across OCR lines or the date appears first.

## Expiry-date print inspection

The existing scan endpoint also returns an `expiry_tampering` object. It uses
Tesseract OCR word boxes to localize a unique expiry-date candidate and
character boxes, then uses OpenCV/NumPy to measure per-digit normalized stroke
width, height, contrast, baseline, digit spacing, edge density, and nearby
background texture. The returned ROI heatmap and measurements are candidate
visual evidence; a font or alignment difference is not proof of alteration or
counterfeiting. Width and ink density alone do not flag dissimilar digit
shapes.

No reference is assumed. An optional product reference ID is resolved only
through `data/expiry_references/manifest.json`, where the image must be
human-verified, provenance-complete, inside the catalog directory, and match
its SHA-256 digest. Reference comparisons report date-text and measured
printing differences, but a date-text difference can be normal across batches
and requires a human check. The catalog is empty by default.

The expiry details, measurements, warning reasons, and compact heatmap are
part of the existing analysis response; the frontend persists that full JSON
in the existing Supabase scan/report records. Expiry inspection adds no
duplicate analysis endpoint or database table.

The response also includes a `product_assessment` conclusion: `expired`,
`possible_tampering`, `passed`, or `needs_human_review`, with a plain-language
reason. An expired OCR date or suspicious print is still a candidate finding,
not a confirmed product fact. The frontend stores an account-scoped summary of
previous analyzed outcomes alongside each new report.

## OCR runtime

The Python package `pytesseract` calls the Tesseract system executable.
Label OCR checks four quarter-turn orientations with original, enlarged
contrast-enhanced grayscale, and thresholded grayscale passes. It selects a
candidate using Tesseract's word confidence and recognized-word coverage, and
maps word boxes back to the original image for date analysis. This improves
coverage but cannot guarantee correct recognition; the report retains the
complete selected OCR candidate, substitutes a date only when a labeled expiry
crop resolves it, and keeps uncertain results in human review.
Local macOS setup:

```sh
brew install tesseract
```

The Render Docker image installs `tesseract-ocr` using
[`Dockerfile`](./Dockerfile). Set `TESSERACT_CMD` only when the executable is
not available on `PATH`. If OCR cannot start, the API returns
`runtime_not_installed` and keeps the scan in human review.

## Tests

Run backend tests from the repository root:

```sh
backend/.venv/bin/python -m unittest discover -s backend/tests
```

The expiry tests use synthetic images and exercise consistent printing,
thickness/baseline changes, spacing, blur/low light, ambiguous dates, and a
reference date mismatch. OCR text and reference image provenance remain
explicitly unverified where the analyzer cannot localize them.

The analyzer also recognizes a labeled `USE BY` / expiry date, interprets
day/month/year formats, and compares a day-precision date with the current
India (`Asia/Kolkata`) date. A past date is returned as `appears_expired` with the parsed value and
evaluation date, but still requires human confirmation. Dates without a clear
expiry label and month-only values are not automatically classified as
expired.

When full-image OCR cannot localize a date, the analyzer retries numeric OCR
line crops and crops labeled expiry lines across image orientations. It also
measures connected ink components around the candidate date stamp and flags
unusually large joined ink regions as possible overwriting. Incomplete
character segmentation is reported explicitly; these visual signals require
human review and do not prove alteration.
