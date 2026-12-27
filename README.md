# MetriCheck AI

Evidence-driven rule verification and change-impact simulation for packaged
food labels in India.

> **Important:** MetriCheck AI is a compliance-screening aid. It is not
> official certification, legal advice, or a substitute for review by a
> qualified person.

## Project rule: keep everything here

This directory is the complete project workspace. Source code, documentation,
official source documents, extracted research material, rule definitions,
tests, and evaluation metadata must stay inside this directory.

Do not create project files in the parent directory, a personal home
directory, or an external temporary location. Do not commit credentials,
private product images, personal information, or unreviewed legal
interpretations.

The root `README.md` is the project index and maintenance guide. With every
code or configuration change, update the relevant README so setup instructions,
implemented features, limitations, and deployment steps stay accurate. Add an
entry to the root `Change record` for every implementation change, including
the affected files and how it was verified. Do not describe planned work as
already implemented.

## Original idea and originality policy

The original idea remains the foundation of this project:

> **MetriCheck AI is an evidence-driven system for verifying packaged-food
> labels against applicable Indian food-labelling and Legal Metrology rules,
> showing the evidence behind every result, handling uncertainty through human
> review, and simulating the impact of rule or label changes.**

We are not replacing this idea with a generic rule editor. The User-defined
Rule Studio is the first original workflow that makes the larger idea
practical: it gives users a controlled way to create, test, approve, version,
and apply the rules that the compliance system uses.

MetriCheck AI must be designed and implemented as an original research
prototype. We will not copy another product's interface, implementation,
training data, rule files, or unsupported claims of novelty. Existing tools and
research may be studied for comparison, but their ideas must be attributed and
our implementation must be independently designed and evaluated.

The first original implementation module is the **User-defined Rule Studio**:

1. A user provides a rule or links it to an official source provision.
2. AI may propose a structured rule, applicability conditions, exceptions,
   evidence requirements, and test cases.
3. The user reviews the source mapping and edits the draft.
4. The system runs pass, fail, exception, and uncertainty test cases.
5. Only a human-approved and tested rule can be activated.
6. The compliance engine applies the activated rule to product evidence.

The complete product still includes the connected workflows described in this
README: package-image extraction, evidence linking, deterministic checking,
package-to-listing discrepancy detection, human review, and before-and-after
change-impact simulation.

## Mobile-first product workflow

The phone camera is the primary input. The current phone flow supports a
single selected panel per report; the broader panel-by-panel workflow below is
the product direction, not yet a multi-image guided session. The system should
guide the user instead of accepting one uncontrolled photograph:

1. Select the product category and start a scan.
2. Capture front, back, ingredients/nutrition, and side or bottom panels.
3. Check image dimensions and overall brightness on the backend; the expiry
   analysis also measures sharpness in the localized date region.
4. Ask for a retake when an important panel is unreadable.
5. Upload the accepted images to the backend for OCR and field extraction.
6. Show highlighted evidence and let the user confirm important fields.
7. Apply approved rules and return an evidence-linked result.

The scan session must preserve image order, panel type, capture time, quality
checks, extracted fields, and user corrections. This creates a traceable
inspection rather than an unexplained camera-to-verdict shortcut.

## How the project creates real impact

The project should be useful for sellers, manufacturers, auditors, and
consumers by answering what to do next, not only by displaying a score:

- **Adaptive Evidence Recovery Loop:** the live dashboard identifies the
  highest-value missing or unreliable evidence and asks the phone user for the
  next specific panel or retake instead of making the user guess what to scan.
- **Guided capture:** reduce false findings by directing the user to capture
  the exact panel required by a rule.
- **Risk-prioritized review:** show the most important missing or uncertain
  declarations first, with a reason and suggested retake.
- **Actionable corrections:** explain the field, rule, evidence, and correction
  needed to prepare a better label or listing.
- **Package/listing protection:** identify differences between the physical
  package and online listing before publication.
- **Change simulation:** compare an old and revised label and show resolved,
  remaining, and newly introduced issues.
- **Learning from reviewed scans:** use permissioned reviewer corrections to
  measure and improve extraction quality without allowing the model to invent
  legal rules.

The project impact must be measured using scan completion rate, retake rate,
field accuracy, false-positive rate, human-review rate, time to actionable
result, and the percentage of issues resolved after a recommended correction.

## Major original feature: Adaptive Evidence Recovery Loop

This is the main difference we are adding to the original product. Existing
scan workflows commonly process one image and return a result. MetriCheck will
keep an active evidence session:

```text
Phone capture
    -> quality check
    -> OCR/model candidates
    -> required-evidence map
    -> next-best capture instruction
    -> user retake or new panel
    -> updated finding
```

### Why we are doing this

A legal declaration may be present but hidden by glare, blur, a curved surface,
small text, or an incomplete camera angle. Treating one failed OCR attempt as a
missing declaration creates false alarms and makes the result difficult to
trust. Asking the user for every possible photo is also slow and wasteful.

The loop uses the selected product context, approved rule requirements,
current OCR confidence, image quality, and unresolved fields to request only
the next most useful piece of evidence. It is an evidence-acquisition
controller, not an AI legal decision-maker.

### What the user will see

The dashboard updates live through Supabase Realtime:

1. `Captured` — the phone uploaded a panel.
2. `Checking image quality` — blur, glare, crop, orientation, and readability
   are being evaluated.
3. `Reading label` — OCR providers are producing candidate text.
4. `Reconciling evidence` — fields and disagreements are being mapped to image
   regions.
5. `Action needed` — the dashboard requests a specific panel or retake.
6. `Ready for rules` — enough evidence exists for approved rule execution.
7. `Needs human review` or `Verified result` — the final state is explicit.

### What this is useful for

- Reduces false violations caused by poor phone photographs.
- Reduces unnecessary retakes by asking for the most valuable next image.
- Helps small manufacturers and sellers complete a scan without knowing label
  regulations in advance.
- Gives reviewers a complete timeline of what was captured and why.
- Produces a measurable research result: evidence completion, time to reliable
  result, retake efficiency, and reduction in unsupported findings.

This feature is an original design direction for this project, not a claim that
no other product has ever used adaptive capture. We will demonstrate its value
through implementation and measured comparison with a one-shot scan baseline.

Every project change must be recorded in the `Change record` section below.
Each entry must state what changed, why it changed, which files were affected,
and how it was verified. No feature is considered complete until its README
documentation and change record are updated.

## Original data policy

Use only data that is original, permissioned, officially published, or clearly
licensed for this project. Preserve the provenance of every source. Do not
silently scrape, copy, or reuse another system's dataset.

For each packaged-food example, store or document:

- Image provenance, permission, license, and collection date.
- Product category and package context.
- Annotated label regions and verified field values.
- Annotation method, annotator, verification date, and disagreements.
- Image conditions such as blur, glare, rotation, shadow, reflection, and
  resolution where applicable.
- Expected rule outcomes separately verified by a human.

Private images, personal information, credentials, and unreviewed legal
interpretations must remain local and must not be committed. If a source
cannot be legally or ethically used, do not add it to the dataset.

## What we are building

The first release supports packaged food products sold in India. It combines:

- FSSAI food-labelling requirements.
- Legal Metrology requirements for packaged commodities.
- OCR and vision-assisted label extraction.
- Field normalization with image and source evidence.
- Deterministic, versioned rule execution.
- Human review for uncertain evidence or applicability.
- Before-and-after auditing when a rule version changes.

AI may extract candidate fields, locate evidence, draft rules, and explain
verified findings. It must not invent legal requirements or make the final
compliance decision. Only approved, human-verified rules may be executed.

## Implemented features and current boundaries

This section distinguishes the running prototype from the larger product
direction. The current system is an evidence-capture and candidate-analysis
prototype; it is not yet an automated food-label compliance checker.

### Working in the current application

- **Dashboard shell:** responsive dashboard layout, sidebar navigation,
  source-readiness cards, scan metrics, latest evidence session, and a phone
  pairing/report bridge. All sidebar navigation tabs are active: Scan product,
  Compliance results, Listing comparison, Scan history, Reports, Human review,
  Rule management, and Settings.
- **Phone capture:** open `/?mode=phone` to enter a display name, choose a
  package panel, take a camera photo or select one from the device, preview it,
  and submit an analysis report.
- **Desktop capture:** the dashboard's **Scan new product** dialog accepts a
  package panel and image file, stores the evidence, calls the analysis API,
  and records scan stages.
- **Private image and scan storage:** the frontend authenticates anonymously
  with Supabase, uploads images to the private `scan-images` bucket, and saves
  owner-scoped scan/profile/event/report records in Postgres. The dashboard
  receives the current owner's scan changes through Supabase Realtime and
  displays a short-lived signed image URL for the owner's saved image.
- **Phone-to-dashboard pairing:** generate one unique 12-character code on the
  dashboard, enter it once on the phone, and the laptop receives full phone
  reports and human-review updates automatically. Each Supabase account can
  have one active laptop pairing and each phone account can belong to one
  active pairing; the phone connects as soon as the full code is entered, and
  the link persists until either device disconnects, provided both browsers
  retain their Supabase anonymous-auth identities. The
  dashboard also retains manual 6- or 12-character report lookup for older
  reports. Paired reports include the original package photo through a
  short-lived private URL, alongside:
  outcome, OCR text, candidate fields, image quality, findings, requirement vs.
  detected text, rule versions, and official source references. The original
  image remains in private Storage; only the owner and active paired laptop
  can view it. Pairing codes must be treated as credentials.
- **Plain-language scan conclusion:** every new analysis states whether the
  printed use-by date appears expired, expiry printing looks potentially
  tampered, approved checks passed, or human verification is required. An
  expired date or visual print concern is still explicitly subject to human
  confirmation and is not called product authentication. Reports and PDFs
  include counts of earlier analyzed scans in that Supabase account, the
  number with a similar outcome, and a breakdown of expired, suspected print
  concerns, passed checks, and human-review cases. Categories can overlap;
  these counts are not verified incidents.
- **Image analysis API:** FastAPI accepts JPEG, PNG, and WebP uploads up to
  12 MB, rejects invalid/empty/unreadable uploads, measures image dimensions
  and brightness, and runs three Tesseract passes over the original and
  locally enhanced image when the system runtime is installed. It selects
  using observed OCR confidence and word coverage, maps date word boxes back
  to source-image coordinates, and retains the selected full OCR text.
  Full candidate OCR text and the complete analysis JSON are persisted on
  the scan and report rows in Supabase.
- **Expiry-date print inspection:** the existing scan API locates an expiry
  date from OCR, measures character-level normalized stroke thickness,
  height, contrast, baseline, spacing, and nearby background texture, and
  returns an ROI heatmap plus reasons for any visual warning. It reports
  `manual_verification_required` when no date or verified same-product
  reference is available, and does not call visual differences proof of
  counterfeiting. The complete result and heatmap are included in the existing
  analysis JSON persisted to Supabase. A preprocessed local OCR retry can
  recover date text missed in the full-image pass, and a joined-ink detector
  flags possible overwriting across nearby printed lines while preserving
  incomplete digit segmentation as a stated limitation.
- **Use-by date check:** a clearly labeled day/month/year use-by date is
  parsed using Indian day/month/year order and compared to the current India
  date. A past date is reported as **appears expired**, with its parsed date
  and reason, and sent for human confirmation. It is not a legal certification
  or a counterfeit claim. Ambiguous, unlabelled, and month-only dates remain
  manual-review cases.
- **Working review and report flow:** the phone shows the complete report
  after creating it and can save a human review decision against the report
  code. The dashboard's Human review page loads pending owner scans and saves
  reviewer outcome/notes. Report-code lookup also supports review for scans
  created from a different phone/account session. Phone and dashboard reports
  can be downloaded as PDFs with numbered review items, source/OCR details,
  numeric print measurements, the highlighted heatmap, and reviewer fields.
  Both scan forms load the saved submitter name from the Supabase profile;
  submitting a scan updates that profile and stores the name with the scan.
  Review decisions saved from the owner queue are synchronized to linked
  shared reports by a database trigger.
- **Curated product references:** an optional product-reference ID is matched
  only against human-verified, hash-checked records in
  `data/expiry_references/manifest.json`. The catalog currently has no
  reference images, so manufacturer verification is unavailable until
  permissioned references with provenance are configured.
- **Source-backed outcomes:** the deterministic evaluator runs only
  human-verified rules in `rules/active/`. A missing required OCR match is
  `flagged` and always pending human review; a pass requires all applicable
  approved rules to match. Poor image quality, missing OCR, or no applicable
  approved rules returns `needs_human_review`, never an invented legal result.
- **Health and rule endpoints:** `GET /health` reports API availability.
  `GET /api/v1/rules` lists only validated active rules. The catalog is
  currently empty because source provisions still need human verification.

### Security and data boundaries

- Supabase anonymous authentication provides the technical owner ID. The
  display name entered in phone mode is profile data, not identity
  verification.
- Supabase Row Level Security scopes profiles, scans, events, OCR text,
  analysis JSON, report creation, and source images to the authenticated owner.
  The report-code RPC exposes the full report snapshot to a holder of its
  12-character code; do not share that code publicly.
- The Storage bucket is private. Do not make it public or put a Supabase
  service-role/secret key in frontend code, Netlify, or `.env.local`.
- The uploaded image is sent from the browser to Supabase Storage and to the
  Render API for analysis. The API currently analyzes the image in memory and
  does not persist an additional image copy.
- Do not store real customer/package photos for a demo without permission.
  Use a sample image you are allowed to share.

### Not implemented yet

- Local OCR requires the Tesseract executable; the Render Docker image installs
  it. OCR text remains candidate evidence, not confirmed product data.
- There are no active, human-verified executable compliance rules, so current
  scans remain `needs_human_review`. The evaluator/report supports `passed`
  and `flagged` outcomes only after verified rules are added.
- Multi-panel scan sessions, general-purpose blur/glare/crop detection, targeted
  adaptive retake recommendations, evidence-region highlighting, and a
  reviewer audit timeline are planned work.
- Listing comparison, report management, rule authoring/approval/versioning,
  change-impact simulation, and evaluation metrics are currently placeholder
  or research workflows, not functioning application modules.
- Supabase, Netlify, and Render projects require their own environment
  configuration and setup; a successful frontend build alone does not prove
  that image persistence is configured.

## Run locally

Use two terminal windows from the repository root.

1. Create `frontend/.env.local` from `frontend/.env.example`. Set
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the Supabase project
   URL root (do not append `/rest/v1`) and browser-safe publishable/anon key, and set
   `VITE_API_BASE_URL=http://127.0.0.1:8000`. Never use a service-role key.
2. In Supabase, enable anonymous sign-ins and run
   [`supabase/schema.sql`](supabase/schema.sql) in the SQL Editor. This creates
   the tables, owner policies, private image bucket, report-code function, and
   scan Realtime publication.
3. Start the backend:

   ```bash
   brew install tesseract
   python3 -m pip install -r backend/requirements.txt
   python3 -m uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000
   ```

4. In another terminal, start the frontend:

   ```bash
   cd frontend
   npm install
   npm run dev -- --host 127.0.0.1 --port 5173
   ```

5. Open `http://127.0.0.1:5173/` for the dashboard or
   `http://127.0.0.1:5173/?mode=phone` for phone capture. Confirm that
   `http://127.0.0.1:8000/health` returns `{"status":"ok","service":"metricheck-api"}`.

For a full demo, capture a permitted sample image in phone mode, wait for the
report code, enter the code in the dashboard, and confirm the full OCR text,
findings, and latest private scan appear. Check Supabase Storage and the
`scans`, `scan_events`, and `shared_reports` tables to verify persistence.
After changing the schema, run `supabase/schema.sql` again in Supabase so
existing projects receive the analysis columns and updated report lookup.

## Documentation rule for future changes

For every implementation or configuration change:

1. Update the relevant directory README with new behavior, setup, or
   operational details.
2. Update this root README if the feature inventory, project structure,
   architecture, supported behavior, setup, deployment, or limitations change.
3. Add a root `Change record` row describing **what** changed, **why**,
   affected files, and the actual verification performed.
4. Keep planned work clearly marked as planned. Do not claim a check passed
   unless it was run.

## Supported outcomes

| Outcome | Meaning |
| --- | --- |
| `passed` | All applicable checks have sufficient evidence and pass. |
| `flagged` | An approved applicable rule has a missing OCR match; a human must verify it against the package. |
| `needs_human_review` | Evidence, applicability, or model output is uncertain. |
| `discrepancy` | Package and listing values differ; this is not automatically a legal violation. |

## Project layout

```text
backend/                         FastAPI API and compliance services
  README.md                      Backend responsibilities and planned modules
frontend/                        React application
  README.md                      Frontend responsibilities and UX rules
legal-sources/                   Official documents and legal-source workflow
  documents/                     Original, unmodified official PDFs
  extracted-text/                Research-only text extracted from PDFs
  rule-drafts/                   Unapproved AI-assisted or manual interpretations
  rule-tests/                    Source-linked verification test cases
  source-manifest.json           Source URLs, dates, hashes, and statuses
rules/                           Approved executable rules and their tests
  active/                        Human-verified rules allowed in production
  drafts/                        Rules not yet approved for execution
  tests/                         Tests for active and draft rules
data/                            Local metadata and evaluation manifests
  images/                        Local-only evaluation images; never commit them
  expiry_references/             Human-verified expiry-print reference catalog
docs/                            Product direction and system architecture
```

Every directory has its own README where its contents need additional rules.
Placeholder `.gitkeep` files only preserve empty directory structure; they are
not application code.

## Current status

The project is at the foundation and source-verification stage:

- [x] Backend API foundation (health, rule-catalog, image-analysis endpoints)
- [x] Frontend application foundation and Supabase evidence dashboard
- [x] OCR and image-quality adapter foundation
- [ ] Field normalization and evidence model
- [x] Deterministic evaluator for explicitly approved rules
- [ ] Review and audit workflow
- [ ] Executable approved rules
- [ ] Evaluation dataset and metrics
- [ ] Exact official Legal Metrology PDF
- [ ] Human verification of the downloaded FSSAI documents

The current frontend stores private scan images, complete candidate OCR, and
analysis results in Supabase Postgres. It shows scan outcomes and pending
human-review counts and renders source-linked rule comparisons in the report.

The phone upload calls the configured FastAPI analyzer (local or Render). It
performs basic image-quality checks, Tesseract OCR, and expiry-date print
analysis when the date region can be localized. OCR and visual anomaly output
remain candidate evidence and require confirmation against the package image.

The three preserved FSSAI PDFs are present under
`legal-sources/documents/`, but all remain
`downloaded_pending_human_verification`. The missing Legal Metrology document
must be downloaded only from an official government or Gazette source. Never
use an unofficial copy or a placeholder PDF.

For the research rationale, system boundary, and evaluation measurements, see
[`docs/PROJECT_DIRECTION.md`](docs/PROJECT_DIRECTION.md). For the data flow
and component responsibilities, see
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Safe source and rule workflow

1. Download the original PDF from an eligible official authority.
2. Save the unmodified PDF under `legal-sources/documents/`.
3. Record the exact URL, authority, dates, retrieval date, and SHA-256 hash in
   `legal-sources/source-manifest.json`.
4. Extract text into `legal-sources/extracted-text/` without editing the PDF.
5. Draft interpretations in `legal-sources/rule-drafts/`.
6. Link every draft to an exact source provision.
7. Human-verify wording, applicability, exceptions, and dates.
8. Add positive, negative, exception, and uncertainty cases.
9. Move only approved, tested rules into `rules/active/`.

An AI-generated draft is never an active legal rule. A source with a pending
status must not be used by the compliance engine.

## Development conventions

- Keep backend, frontend, legal sources, rules, data, and documentation in
  their designated directories.
- Prefer small, verifiable changes and update the relevant README when a
  workflow changes.
- Keep original legal PDFs immutable.
- Keep private uploads and evaluation images local and ignored by Git.
- Preserve source IDs, rule IDs, versions, dates, and hashes once published.
- Distinguish confirmed failures, source discrepancies, and insufficient
  evidence in both the API and UI.
- Do not report accuracy or compliance results from unverified data.

## Deploying to Netlify and Render

The repository includes `netlify.toml` for the React/Vite frontend and
`render.yaml` for the FastAPI backend. Push this repository to GitHub, then
create a Netlify site and a Render web service from that repository.
The Render Blueprint uses `backend/Dockerfile`, which installs the system
Tesseract OCR runtime inside the API image.

1. In Netlify, import the repository. The build settings are read from
   `netlify.toml`; set the frontend environment variables below under
   **Site configuration → Environment variables**.
2. In Render, create a **Blueprint** from the repository and deploy the
   `metricheck-api` service from `render.yaml`.
3. Copy the deployed Render service URL (for example,
   `https://metricheck-api.onrender.com`) into Netlify as
   `VITE_API_BASE_URL`, without a trailing slash, then trigger a new deploy.
4. Add the exact Netlify site origin (for example,
   `https://your-site.netlify.app`, without a trailing slash) to the Render
   service's `CORS_ALLOWED_ORIGINS` environment variable. For a Netlify
   preview/custom domain, include each origin as a comma-separated value.
5. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your Supabase
   project in Netlify, along with `VITE_API_BASE_URL`. In Supabase, enable
   anonymous sign-ins and run [`supabase/schema.sql`](supabase/schema.sql) in
   the SQL Editor to create the private image bucket, tables, and access
   policies. Never put a Supabase service-role key in Netlify.
6. Trigger a new Netlify deploy after setting the variables. The current app
   uses Supabase for anonymous sessions, private photo storage, scan records,
   and report lookup; Render continues to analyze the uploaded image.

The Render free service may sleep while idle, so the first API request can be
delayed while it starts. Check `https://<render-service>/health` and verify
`ocr_runtime` is `ready`; the API can be healthy while Tesseract is missing.
Image analysis remains evidence-only and does not produce a legal compliance
verdict.

To enable same-product expiry-print comparisons, add permissioned reference
images and human verification metadata to
[`data/expiry_references/manifest.json`](data/expiry_references/manifest.json),
then deploy the backend with those files. Enter the matching product reference
ID in the scan form. Without a matching curated record, the report explicitly
requires manual verification.

After schema changes, rerun
[`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL Editor to add
the review columns and report-review RPC used by the new human-review screens.

## Key references

- [Architecture](docs/ARCHITECTURE.md)
- [Project direction and research contribution](docs/PROJECT_DIRECTION.md)
- [Backend plan](backend/README.md)
- [Frontend plan](frontend/README.md)
- [Official-source policy](legal-sources/README.md)
- [Source manifest](legal-sources/source-manifest.json)
- [Rule policy](rules/README.md)
- [Data policy](data/README.md)

## Change record

| Date | Change | Reason | Files | Verification |
| --- | --- | --- | --- | --- |
| 2026-12-28 | Relaxed global brightness quality limits (`< 30` dark, `> 246` glare) so well-lit white labels pass quality checks for expiry/misprint verification. | White-background packaging easily exceeded mean brightness 235 and was withheld as glare despite 96% OCR confidence. | `backend/app/main.py`, `README.md` | Backend tests (39/39) and local white-label scan check passed. |
| 2026-12-28 | Offloaded image decoding, OCR, and expiry inspection in `/api/v1/scans/analyze` to `run_in_threadpool`, and added per-call Tesseract timeouts (8s full-image, 6s expiry crop) plus an 18s overall OCR budget. | Live probing showed `/health` and CORS `OPTIONS` timing out because blocking synchronous OCR ran inside `async def analyze_scan` on Uvicorn's single event loop without timeouts. | `backend/app/main.py`, `backend/app/ocr.py`, `backend/app/expiry_tampering.py`, `README.md` | Backend tests (39/39) and `git diff --check` passed. |
| 2026-12-28 | Made OCR variant generation lazy (fixing memory overhead), capped full-image OCR scaling at 1280 px, replaced adaptive thresholding with median blur + Otsu thresholding to prevent speckle noise stalling Tesseract `--psm 11`, added early rotation exit once upright text is read, set `OMP_THREAD_LIMIT=1` in Docker/OCR config, avoided redundant 4-rotation full-image re-OCR in expiry analysis (using localized crop from existing `ocr_data` instead), compressed phone uploads to max 1280 px / 80% JPEG, and pinged `/health` on photo selection. | Real noisy phone photos previously triggered up to 16 full-image Tesseract passes (28.16s locally, stalling/timing out on Render free tier). | `backend/Dockerfile`, `backend/app/ocr.py`, `backend/app/expiry_tampering.py`, `frontend/src/lib/scanStore.ts`, `frontend/src/components/PhoneScanApp.tsx`, `README.md` | Worst-case random-noise 1600×1200 benchmark improved from 28.16s (OCR 15.14s, Expiry 13.02s) to 6.25s (OCR 5.66s, Expiry 0.58s); backend tests (39/39), frontend build, and `git diff --check` passed. |
| 2026-12-28 | Showed `Checking…` for Tesseract version while `/health` is still loading on the Rule management page and removed unwanted title-casing from API endpoint URLs in Rule management and Settings. | While `/health` was in flight (or waking up), Tesseract version prematurely displayed `Unavailable` and the API URL was title-cased. | `frontend/src/components/WorkspacePages.tsx`, `frontend/src/styles.css`, `README.md` | Frontend TypeScript/Vite production build and `git diff --check` passed. |
| --- | --- | --- | --- | --- |
| 2026-12-28 | Sped up phone and desktop scanning: added client-side image resize/JPEG compression (max 1600 px), parallelized Supabase upload and Render OCR analysis, added Render `/health` wake-up ping and 90s request timeout with step-by-step progress status, replaced expensive `bilateralFilter` with `GaussianBlur`, capped OCR scale at 1600 px, and added early exit when an orientation already produces a high-confidence label read. | High-resolution phone photos and 12–16 full bilateral-filtered Tesseract passes caused phone uploads to sit loading for a long time on Render's free CPU tier. | `backend/app/ocr.py`, `backend/app/expiry_tampering.py`, `frontend/src/lib/scanStore.ts`, `frontend/src/components/PhoneScanApp.tsx`, `frontend/src/components/ScanDialog.tsx`, `README.md` | Backend tests (39/39), frontend TypeScript/Vite production build, and `git diff --check` passed. |
| --- | --- | --- | --- | --- |
| 2026-12-28 | Upgraded OCR preprocessing (EXIF auto-orientation, dark-background polarity inversion, bilateral denoising, adaptive Gaussian thresholding, and light food-label keyword scoring), added month-name/ISO dates and FSSAI license no. extraction, added explicit `misprint_detected`/`misprint_summary` and screening `passed` outcome for clear valid future dates with no misprint, unified paired phone reports and desktop scans across the entire laptop workspace, and implemented all sidebar tabs (`Scan product`, `Compliance results`, `Listing comparison`, `Scan history`, `Reports`, `Human review`, `Rule management`, `Settings`) plus search and mobile menu drawer. | Improve OCR accuracy on real phone photos, surface clear Expired / Misprint / Passed screening verdicts, and make every sidebar tab functional with live paired phone + desktop data. | `backend/app/ocr.py`, `backend/app/label_fields.py`, `backend/app/expiry_tampering.py`, `backend/app/main.py`, `backend/tests/test_rule_evaluation.py`, `frontend/src/lib/scanStore.ts`, `frontend/src/components/ReportLinkCard.tsx`, `frontend/src/components/HumanReviewQueue.tsx`, `frontend/src/components/ExpiryTamperingReport.tsx`, `frontend/src/components/WorkspacePages.tsx`, `frontend/src/App.tsx`, `frontend/src/styles.css`, `README.md` | Backend tests (39/39), frontend TypeScript/Vite production build, and `git diff --check` passed. |
| --- | --- | --- | --- | --- |
| 2026-12-28 | Caught missing/failing Tesseract runtime inside expiry-date localization/character segmentation and skipped secondary OCR when `ocr_status` is `runtime_not_installed` (preventing HTTP 500 on scans); added a copyable `?mode=phone&pair=<code>` phone scanner link, copy buttons, accurate waiting-state text, `?pair=` auto-connect in Phone Scanner, paired-laptop banner, mobile-only switcher banner, and desktop-dialog phone hint. | On mobile, opening the root URL loaded Desktop Dashboard mode (with its own separate pairing code and unlinked scan dialog), and missing Tesseract on Render caused secondary expiry OCR to crash with HTTP 500 instead of returning a `needs_human_review` report. | `backend/app/expiry_tampering.py`, `backend/app/main.py`, `backend/tests/test_rule_evaluation.py`, `frontend/src/components/ReportLinkCard.tsx`, `frontend/src/components/PhoneScanApp.tsx`, `frontend/src/components/ScanDialog.tsx`, `frontend/src/App.tsx`, `frontend/src/styles.css`, `README.md` | Backend tests (39/39), frontend TypeScript/Vite production build, and `git diff --check` passed. Render still needs its runtime deployed as Docker (`backend/Dockerfile`) so Tesseract OCR runs in production. |
| --- | --- | --- | --- | --- |
| 2026-12-28 | Fixed the broken `scan_events` RLS policy in `supabase/schema.sql` (moving the `shared_reports.image_path` check to `shared_reports`), made pairing/history RPC migrations safely droppable/recreatable with unambiguous `return query` rows, fixed the `ReportLinkCard` pairing `useEffect` reconnect loop, hardened pairing RPC response checks and API base URL normalization, cleared empty phone pairing status text, removed a duplicate dict key in `expiry_tampering.py`, and synced FSSAI document count/README notes. | Clicking "Create permanent phone pairing" failed with `"Supabase did not confirm the permanent device pairing."` because `supabase/schema.sql` aborted at the invalid `scan_events` policy referencing `shared_reports` before updating `create_scan_pairing`, and `ReportLinkCard` re-subscribed on every `pairing` object identity change. | `supabase/schema.sql`, `frontend/src/lib/scanStore.ts`, `frontend/src/components/ReportLinkCard.tsx`, `frontend/src/components/PhoneScanApp.tsx`, `frontend/src/data/dashboardData.ts`, `backend/app/expiry_tampering.py`, `README.md` | Backend tests (38/38), frontend TypeScript/Vite production build, and `git diff --check` passed. The updated `supabase/schema.sql` still needs to be executed in the remote Supabase SQL Editor to update live RPCs and policies. |
| --- | --- | --- | --- | --- |
| 2026-12-28 | Linked expiry labels to the nearest date when OCR grouped multiple dates on one line or split the label across lines, and expanded OCR candidate extraction to tolerate punctuation and reversed date-label order. | The uploaded report contained full OCR text including a use-by date, but the analyzer left expiry and label fields blank because OCR line grouping did not preserve the expected label order. | `backend/app/expiry_tampering.py`, `backend/app/label_fields.py`, `backend/tests/test_expiry_tampering.py`, `backend/tests/test_label_fields.py`, `backend/README.md`, `README.md` | Targeted expiry and label-field regression tests and `git diff --check` passed. |
| 2026-12-28 | Downloaded and archived the official FSSAI Labelling and Display Version IX compendium, recorded its URL and SHA-256, and generated searchable extracted text. Kept all rules inactive pending verification against Gazette notifications and effective dates. | Obtain the current official source without misrepresenting an FSSAI compendium as binding law or activating unreviewed interpretations. | `legal-sources/source-manifest.json`, `legal-sources/documents/fssai-labelling-compendium-2026.pdf`, `legal-sources/documents/README.md`, `legal-sources/extracted-text/fssai-labelling-compendium-2026.txt`, `legal-sources/extracted-text/README.md`, `legal-sources/README.md`, `README.md` | Official URL downloaded successfully; SHA-256 recorded; PDF identified as 44 pages; 73,192 text characters extracted; cover commencement date (2027-07-01) recorded; no rules activated. |
| 2026-12-27 | Added original captured photos to authorized paired reports and PDF evidence, linked each report to its private Storage object with a paired-laptop-only signed URL policy, and made phone pairing connect automatically when the full permanent code is entered. | Let reviewers compare OCR text directly with the source package photo, and make the laptop's unique login code quick to reuse on the same phone without making images public. | `supabase/schema.sql`, `frontend/src/lib/scanStore.ts`, `frontend/src/lib/reportPdf.ts`, `frontend/src/components/ReportLinkCard.tsx`, `frontend/src/components/PhoneScanApp.tsx`, `frontend/src/components/ScanDialog.tsx`, `frontend/src/components/HumanReviewQueue.tsx`, `frontend/src/App.tsx`, `frontend/src/styles.css`, `frontend/README.md`, `README.md` | Frontend TypeScript check/production build and `git diff --check` passed. The Supabase image-access policy and pairing RPC changes still require applying the updated schema; cross-device photo signing was not tested against the remote database. |
| 2026-12-27 | Added plain-language expired/possible-tampering/pass/human-review conclusions, account-scoped prior-case counts in saved reports and PDFs, and a permanent unique phone-to-laptop pairing with realtime report/review sync and explicit disconnect from either device. | Make OCR results immediately understandable, show the count of earlier similar outcomes without inventing incidents, and keep each phone linked to only one laptop until unpaired. | `backend/app/main.py`, `backend/tests/test_rule_evaluation.py`, `frontend/src/App.tsx`, `frontend/src/components/PhoneScanApp.tsx`, `frontend/src/components/ReportLinkCard.tsx`, `frontend/src/components/ScanDialog.tsx`, `frontend/src/lib/scanStore.ts`, `frontend/src/lib/reportPdf.ts`, `frontend/src/styles.css`, `supabase/schema.sql`, `backend/README.md`, `frontend/README.md`, `README.md` | Frontend TypeScript/build, backend tests, Python syntax/diagnostic checks, and `git diff --check` passed. Remote Supabase SQL and cross-device pairing cannot be verified until the updated schema is applied; historical counts are per Supabase account, not global. |
| 2026-12-27 | Added three-pass locally enhanced Tesseract OCR with confidence/coverage candidate selection and source-coordinate word boxes; made report-code lookup explicit, expanded full OCR by default, surfaced OCR/API connectivity failures, and added OCR runtime readiness to health checks. | The deployed phone flow produced a report while OCR was `runtime_not_installed`, and laptop report lookup needed a clear submit action and usable success/error behavior across devices. | `backend/app/ocr.py`, `backend/app/main.py`, `backend/tests/test_ocr.py`, `backend/tests/test_rule_evaluation.py`, `frontend/src/components/ReportLinkCard.tsx`, `frontend/src/components/PhoneScanApp.tsx`, `frontend/src/components/ScanDialog.tsx`, `frontend/src/lib/scanStore.ts`, `frontend/src/styles.css`, `backend/README.md`, `frontend/README.md`, `README.md` | Frontend production build and all 25 backend tests passed. Real local Tesseract 5.5.6 recognized all text in a synthetic product label; browser lookup loaded an existing report with its 6-character code; live API CORS preflight passed. Live Render analysis returned `runtime_not_installed`, confirming its deployed service still lacks Tesseract; redeploy the Docker image from this repository to restore OCR. |
| 2026-12-27 | Load submitter names from the Supabase profile in phone and desktop scan forms, and synchronize owner-queue review updates to linked shared reports in the database. | Avoid relying only on browser-local profile state and keep review data consistent across scan and report records. | `frontend/src/lib/scanStore.ts`, `frontend/src/components/PhoneScanApp.tsx`, `frontend/src/components/ScanDialog.tsx`, `supabase/schema.sql`, `README.md` | Frontend production build and all 21 backend tests passed; browser checks confirmed both scan forms show the required saved name without profile-load warnings, and dashboard scans refresh from Supabase. No image upload or review update was performed. The schema SQL was not applied to the remote database. |
| 2026-12-27 | Added a required, visible submitter-name field to the desktop scan dialog and save the entered name before scan persistence. | The dashboard upload flow previously displayed a validation message requiring a name but gave users no field to enter one. | `frontend/src/components/ScanDialog.tsx`, `README.md` | Frontend production build passed; browser verification confirmed the visible required name input accepts text and the dialog closes normally. No image was uploaded or new database record created. |
| 2026-12-27 | Show complete saved analysis reports on the dashboard and scan history, update dashboard state immediately after a saved scan, support read-only loading from schemas without review columns, and fix the shared-report SQL function delimiter. | Keep OCR, expiry findings, source comparisons, and review context visible after scanning while remaining readable on projects with the older scan schema. | `frontend/src/App.tsx`, `frontend/src/components/ScanDialog.tsx`, `frontend/src/lib/scanStore.ts`, `supabase/schema.sql`, `README.md` | Frontend production build and all 21 backend unit tests passed; the local dashboard loaded four saved scans and four review forms without a scan-load or migration warning. No review decision was submitted and the SQL was not run against the remote Supabase project. |
| 2026-12-27 | Added labeled use-by date expiration assessment, fixed OCR word-order date localization, added rotated character-region segmentation, made phone reports show the analysis inline, and implemented owner and report-code human-review queues with persisted decisions/notes. | Correctly handle rotated package date print, explain when an OCR-detected date appears expired, and provide an actual human-review workflow rather than a static placeholder. | `backend/app/expiry_tampering.py`, `backend/app/main.py`, `backend/tests/test_expiry_tampering.py`, `backend/tests/test_rule_evaluation.py`, `frontend/src/App.tsx`, `frontend/src/lib/scanStore.ts`, `frontend/src/components/PhoneScanApp.tsx`, `frontend/src/components/ReportLinkCard.tsx`, `frontend/src/components/HumanReviewQueue.tsx`, `frontend/src/components/ReviewDecisionForm.tsx`, `frontend/src/components/ExpiryTamperingReport.tsx`, `frontend/src/components/ScanDialog.tsx`, `frontend/src/styles.css`, `supabase/schema.sql`, `README.md`, `backend/README.md`, `frontend/README.md` | All 18 backend tests, frontend production build/type-check, Python compile/dependency check, diff validation, and running local API test passed. The supplied prior photo returned OCR date `17/01/26` (`2026-01-17`), `appears_expired`, and a human-review requirement. Updated Supabase SQL must still be applied to enable persistent review actions. |
| 2026-12-27 | Added localized preprocessed OCR retry, joined-ink overprint detection and heatmap region for obstructed date stamps; added downloadable PDF reports with numbered review items, measurements, OCR findings, source references, and reviewer fields. | Detect and clearly document suspected overwriting in a low-resolution portrait package photo and make the review evidence easy to share without claiming proof of tampering. | `backend/app/expiry_tampering.py`, `backend/app/main.py`, `backend/tests/test_expiry_tampering.py`, `frontend/src/lib/scanStore.ts`, `frontend/src/components/ExpiryTamperingReport.tsx`, `frontend/src/components/ReportLinkCard.tsx`, `frontend/src/lib/reportPdf.ts`, `frontend/src/styles.css`, `frontend/package.json`, `frontend/package-lock.json`, `README.md`, `backend/README.md`, `frontend/README.md` | All 21 backend tests, Python syntax/dependency checks, frontend production build/type-check, diff validation, exact-photo API analysis, and PDF generation passed. The 3-page PDF includes review items 1-3. Exact photo returns `medium_suspicion`, OCR candidate `28-11-2026` without an identifiable expiry label, and a measured joined-ink region (1326 px² vs 217 px² nearby median; 59 px vs 23 px median height); human verification remains required. |
| 2026-12-27 | Persisted full OCR and analysis JSON, added approved-rule outcomes with flagged human-review reports and source comparisons, expanded phone/desktop reports, and installed Tesseract in the Render Docker image; report codes are now 12 characters while legacy six-character codes remain readable. | Keep extracted text and every finding in Supabase, make source-backed mismatches reviewable, and protect the expanded report data. | `backend/app/main.py`, `backend/tests/test_rule_evaluation.py`, `backend/Dockerfile`, `.dockerignore`, `render.yaml`, `frontend/src/lib/scanStore.ts`, `frontend/src/components/ScanDialog.tsx`, `frontend/src/components/ReportLinkCard.tsx`, `frontend/src/styles.css`, `supabase/schema.sql`, `README.md`, `backend/README.md`, `frontend/README.md`, `rules/README.md` | Five backend unit tests, Python syntax check, frontend production build, and synthetic-image Tesseract/API check passed. Docker image build was unavailable because the Docker daemon was not running; the Supabase schema still must be applied to the project. |
| 2026-12-27 | Aligned the dashboard scan query with the Supabase `current_panel` column. | The deployed dashboard was requesting a nonexistent `scans.panel` column and could not load stored scans. | `frontend/src/lib/scanStore.ts`, `README.md` | Frontend production build and type-check passed. |
| 2026-12-27 | Fixed Supabase client initialization when the project URL is mistakenly entered with `/rest/v1`; replaced real project values in the env example with placeholders and clarified URL setup. | Resolve anonymous sign-in URL errors without exposing project-specific configuration in the template. | `frontend/src/lib/supabase.ts`, `frontend/.env.example`, `frontend/README.md`, `README.md` | Frontend production build and URL normalization checks passed. |
| 2026-12-27 | Expanded the root README with an implementation-accurate feature inventory, security/data boundaries, local setup and demo steps, and a mandatory documentation workflow. | Make project capabilities, current limitations, and future documentation expectations clear to contributors and reviewers. | `README.md` | Documentation reviewed against frontend, backend, Supabase schema, and deployment configuration; no build required. |
| 2026-12-27 | Replaced Firebase client persistence with Supabase anonymous auth, private Storage, owner-scoped Postgres records, and report-code lookup. | Remove the app's dependency on Firebase while keeping image analysis on the Render API. | `frontend/src/lib/scanStore.ts`, `frontend/src/lib/supabase.ts`, `frontend/.env.example`, `supabase/schema.sql`, `frontend/README.md` | Frontend production build passed; run the SQL setup in Supabase before live testing. |
| 2026-12-27 | Added Netlify and Render deployment configuration, deploy instructions, and environment-based API CORS origins. | Allow the frontend and API to be deployed separately without hard-coded production domains. | `netlify.toml`, `render.yaml`, `backend/app/main.py`, `README.md` | Frontend production build and backend CORS configuration checks passed. |
| 2026-10-29 | Added real-name ownership records, Firebase Storage image persistence for phone reports, scan-to-report linkage, and stricter Firestore field rules. | Ensure every user scan has an identifiable owner, original image evidence, analysis record, and controlled database access. | `frontend/src/components/PhoneScanApp.tsx`, `frontend/src/lib/scanStore.ts`, `firestore.rules`, `storage.rules` | Frontend build and Firebase rule deployment required; anonymous auth remains the technical identity while the verified user-entered name is stored as profile data. |
| 2026-10-29 | Reworked the phone capture control into an explicit camera/gallery action with preview and fallback guidance. | Make product capture reliable across Safari and Chrome when a local HTTP network URL restricts direct camera behavior. | `frontend/src/components/PhoneScanApp.tsx`, `frontend/src/styles.css` | Frontend build required; capture now uses a real file input triggered by a visible button. |
| 2026-10-29 | Removed the private scan-session listener from phone mode so the phone surface only creates the report summary it needs. | Enforce the phone/laptop data boundary in runtime behavior, not only in the visual UI. | `frontend/src/App.tsx` | Frontend build passed; phone route no longer subscribes to the private `scans` collection. |
| 2026-10-29 | Added a dedicated phone capture workspace and a report-only bridge to the laptop dashboard using shared Firestore report records. | Keep phone UX focused on capture while allowing the laptop to receive only generated analysis, quality, and OCR summary data. | `frontend/src/components/PhoneScanApp.tsx`, `frontend/src/components/ReportLinkCard.tsx`, `frontend/src/lib/scanStore.ts`, `firestore.rules`, `frontend/src/styles.css` | Frontend build required; shared reports exclude original image URLs and private scan-session fields. |
| 2026-10-29 | Connected phone uploads to the FastAPI analyzer with image-quality checks and optional Tesseract OCR, then streamed the result as a scan stage. | Make the phone capture perform real evidence processing instead of only storing an image; preserve explicit uncertainty when OCR is unavailable or the image is weak. | `backend/app/main.py`, `backend/requirements.txt`, `frontend/src/components/ScanDialog.tsx`, `frontend/src/lib/scanStore.ts` | Frontend build and backend analyzer checks required; legal decisions remain disabled until source rules are verified. |
| 2026-10-29 | Published the complete project as its own Git repository, including Firebase deployment configuration and security rules while excluding local credentials and generated files. | Make the project portable and versioned without exposing `.env.local`, private uploads, dependencies, or build output. | `.gitignore`, repository history | Repository initialized in the project directory; final staged-file audit performed before push. |
| 2026-10-29 | Connected the dashboard to owner-scoped Firestore listeners and added live scan metrics, latest-evidence status, and Firebase error feedback. | Make the phone upload visible in the dashboard immediately while preserving the distinction between stored evidence and a legal compliance decision. | `frontend/src/App.tsx`, `frontend/src/lib/scanStore.ts`, `frontend/src/styles.css` | TypeScript/Vite production build passed; scans remain evidence-only until OCR and approved rules are connected. |
| 2026-10-29 | Added Firebase Storage/Firestore persistence, anonymous scan sessions, owner-scoped security rules, and deployment configuration. | Store phone evidence and live scan events safely while preserving the original government-rule and deterministic-engine boundary. | `frontend/src/lib/`, `frontend/.env.example`, `firebase.json`, `firestore.rules`, `storage.rules` | Frontend build passed; Firebase Auth, Firestore, and Storage must be enabled in the Firebase console before a live upload. Storage reads and writes use separate security checks. |
| 2026-10-29 | Added Firebase client integration for anonymous scan sessions, Storage image uploads, Firestore scan documents, and event stages from the phone capture dialog. | Persist real scan evidence and stream the Adaptive Evidence Recovery Loop without putting credentials in source code. | `frontend/src/lib/`, `frontend/src/components/ScanDialog.tsx`, `frontend/.env.example`, `frontend/package.json` | Frontend build pending after Firebase dependency installation; Firebase console rules/auth setup still required. |
| 2026-10-29 | Added the Adaptive Evidence Recovery Loop: live scan stages, next-best capture instructions, targeted retakes, and real-time dashboard events. | Make phone scanning useful in imperfect real-world conditions and reduce unsupported findings instead of returning a one-shot OCR verdict. | `README.md`, `docs/ARCHITECTURE.md`, `frontend/README.md`, `backend/README.md` | Documentation reviewed; feature will be validated against a one-shot scan baseline during implementation. |
| 2026-10-29 | Replaced the single capture page with a dashboard shell for scans, results, listing comparison, history, reports, human review, and rule management; added a guided phone-scan dialog and truthful government-source readiness cards. | Make the product useful as a real workflow while preserving the original evidence-first mission and avoiding fabricated compliance data. | `frontend/src/App.tsx`, `frontend/src/styles.css`, `frontend/src/components/`, `frontend/src/data/` | Frontend build pending after dashboard implementation. |
| 2026-10-29 | Added the first phone-scan vertical slice: React capture UI and FastAPI analysis endpoint that returns an explicit review state until approved OCR and government rules are available. | Start the real product without changing the original evidence-driven mission or inventing compliance results. | `frontend/`, `backend/` | Frontend build and backend health/API checks pending after dependency installation. |
| 2026-10-29 | Defined the phone camera as the primary input and added guided panel capture, image-quality checks, retake instructions, action-oriented findings, and impact metrics. | Make the system useful in real scanning conditions and distinguish it from a generic OCR website. | `README.md`, `docs/ARCHITECTURE.md`, `docs/PROJECT_DIRECTION.md`, `frontend/README.md` | Documentation reviewed; `git diff --check` passed. |
| 2026-10-29 | Preserved the original evidence-driven packaged-food compliance idea as the complete product mission; clarified that Rule Studio is the first module within it. | Prevent the original project vision from being narrowed into only a rule editor. | `README.md`, `docs/PROJECT_DIRECTION.md` | Documentation reviewed; `git diff --check` passed. |
| 2026-10-29 | Selected the User-defined Rule Studio as the first original core workflow; added originality, original-data, and mandatory change-record policies. | Make the research contribution concrete and prevent undocumented or copied implementation decisions. | `README.md` | Documentation reviewed; repository remains at the planning stage. |
| 2026-10-29 | Documented the staged multi-model architecture and deterministic Python rule-engine boundary. | Keep AI useful for extraction and drafting without allowing unsupported compliance decisions. | `docs/PROJECT_DIRECTION.md`, `docs/ARCHITECTURE.md`, `backend/README.md`, `frontend/README.md` | Documentation reviewed; `git diff --check` passed. |
| 2026-10-29 | Made the project workspace self-contained and retained official PDFs while ignoring temporary/private files. | Keep all project material in this directory and preserve source provenance. | `.gitignore`, `README.md` | Ignore policy reviewed; official legal-source hashes remain recorded in `legal-sources/source-manifest.json`. |

## Official starting points

- [FSSAI regulations](https://www.fssai.gov.in/cms/food-safety-and-standards-regulations.php)
- [Department of Consumer Affairs](https://consumeraffairs.nic.in/)
- [India Code](https://www.indiacode.nic.in/)
- [Gazette of India](https://egazette.gov.in/)
