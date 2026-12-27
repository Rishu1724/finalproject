# Frontend

The frontend will provide the food-label scan, evidence workspace, compliance
report, review queue, rule explorer, and change-impact simulator.

The current first vertical slice is a phone-first React capture screen. It
captures a selected package panel and sends it to the FastAPI backend for
quality checks and Tesseract OCR. Until applicable official rules are
human-verified, the UI displays `needs_human_review` rather than a fabricated
compliance result.

The UI must distinguish a potential flagged rule mismatch from a confirmed
legal violation and from insufficient evidence.

The primary user workflow is:

1. Start a scan on a phone and select the product category.
2. Capture guided front, back, ingredients/nutrition, and side or bottom panels.
3. Receive immediate blur, glare, darkness, crop, and panel-quality feedback.
4. Retake weak images before sending them for processing.
5. Review extracted fields and their image regions.
6. Run only approved, applicable, versioned rules.
7. Inspect passed checks, flagged candidates, discrepancies, and review cases.
8. Correct uncertain evidence or request a clearer image.
9. Compare an original label with a revised label.

Rule Studio must show that AI-generated rules are drafts until a human
approves the source, applicability, exceptions, dates, and test cases.

The interface should prioritize actions over a generic compliance score. Each
uncertain or failed result must show the relevant evidence, rule, reason,
recommended next action, and whether a retake or human review is required.

The dashboard's distinctive interaction is the Adaptive Evidence Recovery
Loop. It should stream the current scan stage and timeline, then show one
specific next action such as “Retake the back panel without glare” or “Capture
a close-up of the net-quantity area.” It should not ask for every panel again
when one targeted capture would resolve the uncertainty.

With Supabase, the dashboard subscribes to owner-scoped scan updates so phone
uploads and quality-check stages appear without a manual refresh.

The dashboard subscribes to the authenticated owner's `scans` rows and
renders the latest session and evidence-stage counts in real time.

### Supabase setup

1. Create a Supabase project and copy its **Project URL** and **publishable
   key** (or legacy `anon` key) into `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY`. These are browser-safe keys; never use the
   service-role key in frontend configuration. `VITE_SUPABASE_URL` must be
   the project URL root, such as `https://your-project.supabase.co`, without
   `/rest/v1` or other API paths.
2. In **Authentication → Sign-in / Providers**, enable anonymous sign-ins.
3. Run [`../supabase/schema.sql`](../supabase/schema.sql) in the Supabase SQL
   Editor. It creates the private `scan-images` bucket, owner-scoped RLS
   policies, scan/profile/report tables, a report-code lookup function, and
   the Realtime publication entry for scans.
4. Set the two `VITE_SUPABASE_*` values and `VITE_API_BASE_URL` in Netlify,
   then trigger a new frontend deploy.
5. Keep `CORS_ALLOWED_ORIGINS` on Render set to the exact Netlify site origin.
   If the Supabase URL was previously entered with `/rest/v1`, correct the
   Netlify variable to the project URL root and redeploy; the client also
   strips a trailing `/rest/v1` for this common configuration mistake.

Images are uploaded directly to the private Supabase bucket under the
authenticated user's ID. The browser requests short-lived signed URLs only
for that owner's dashboard. The original image is separately submitted to
the API for image-quality checks and candidate OCR. The full OCR text,
structured candidate fields, analysis result, findings, rule versions, and
source references are saved to the owner's scan row and copied into the
report snapshot in Postgres.

### Phone and laptop surfaces

Open `/?mode=phone` on the phone for the focused capture workspace. On the
laptop dashboard's **Phone report bridge** card, create one unique permanent
pairing code. Enter all 12 characters on the phone; it connects automatically.
Each later phone report appears on the laptop automatically, including the
original captured package photo, full OCR text, findings, and saved review
updates. The same laptop and phone remain linked until either device
disconnects; a phone and laptop account can each have only one active pairing.
The laptop also retains a manual report-code lookup for older scans. Paired
reports show pass,
potentially flagged, or human-review status; each finding's detected OCR text, expected
requirement, explanation, rule version, authority, exact provision, and
official source link; the original captured image; and the complete OCR text.
The photo stays in private Storage and the paired laptop receives only a
short-lived signed URL while the pairing is active. Individual report-code
lookup grants access to text/findings, not the original photo.

Phone mode does not subscribe to the private `scans` collection. It creates a
report snapshot after analysis; a pairing links that snapshot to the laptop's
permanent connection and streams changes through Supabase Realtime. Each pair
is tied to both devices' persistent Supabase anonymous-auth user IDs and can
only be claimed by one phone. Clearing browser data or changing the Supabase
identity loses that device's link; the pairing is permanent while those
identities remain and until disconnected. Pairing, revocation, and report
access are checked by database RPCs and row-level security. Apply the updated
`supabase/schema.sql` before using pairing: it adds the pairing table,
one-to-one constraints, report linkage, RPCs, access policies, and Realtime
publication, a report-to-image link, and private storage access for the paired
laptop. The schema also adds the scan-history summary RPC used to store
previous case counts in each new report. History counts include only analyzed
scans under the scanning device's Supabase account; outcome categories may
overlap. If that RPC is not installed yet, scans still save and the report
states why historical counts are unavailable. The same schema adds review
fields and the report-code review RPC.
Existing report-code lookup still accepts legacy 6-character and current
12-character codes.

Each analysis shows a plain-language conclusion (appears expired, possible
expiry-print tampering, approved checks passed, or human review required), the
OCR date candidate, and reasons. Expiry and possible print alteration remain
human-confirmation findings; a visual anomaly alone is not proof of tampering.
The report displays the original photo alongside the OCR candidate text, and
the PDF embeds the photo as supporting evidence when available. The report
and PDF show the number of earlier scans with the same outcome and the prior
expired, suspicious-print, passed, and human-review counts.

Phone capture requires a real name. The name is stored in the user's Supabase
`profiles` row, copied to the private scan record, and included in the report.
Supabase anonymous authentication remains the technical account identity; the
entered name is application profile data and should not be treated as identity
verification.

### OCR and compliance status

On macOS install the Tesseract executable with `brew install tesseract`; the
Render Docker image installs it automatically. Confirm `ocr_runtime: "ready"`
at the Render service's `/health` endpoint after deploying; API health alone
does not prove OCR is installed. OCR runs on original and locally enhanced
image variants, and the selected complete OCR text is stored as candidate
evidence. Only rules in `rules/active/` with human verification and official
source references can run. A detected potential failure is `flagged` and
remains pending human review. With the current empty active-rule catalog,
scans remain `needs_human_review`.

### Expiry-date analysis

Both phone and desktop scans can include an optional product reference ID.
When the backend has a matching curated reference image, the report compares
date text and measured print characteristics. Otherwise it explains that
manufacturer verification is unavailable. The report shows the detected date,
font/stroke, alignment, spacing, print consistency, reasons, suspicious
character, heatmap, and per-character measurements. All fields are part of
the existing analysis JSON saved to Supabase; visual anomalies remain
candidate evidence and do not establish counterfeiting.

The result page also offers **Download detailed PDF report**. The PDF includes
numbered review items, the OCR candidate and its localization method, print
measurements, heatmap, rule findings and source links, OCR text, and reviewer
decision/notes fields. When OCR cannot segment every digit, the report lists
that limitation rather than inferring an individual replacement digit.

A labeled day/month/year `USE BY` date is compared with the current India
(`Asia/Kolkata`) date.
If it is in the past, the report says it **appears expired** and keeps it in
human review; month-only dates and dates without a clear expiry label are not
automatically classified. The phone report itself now displays the analysis
and can submit a review outcome. The dashboard's **Human review** page shows
owner scans awaiting review, and a report-code lookup can record a review for
a phone scan created on another device.
