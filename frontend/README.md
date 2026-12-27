# Frontend

The frontend will provide the food-label scan, evidence workspace, compliance
report, review queue, rule explorer, and change-impact simulator.

The current first vertical slice is a phone-first React capture screen. It
captures a selected package panel and sends it to the FastAPI backend. Until
official rules are human-verified and an OCR provider is connected, the UI
must display `needs_human_review` rather than a fabricated compliance result.

The UI must distinguish a confirmed rule failure from a source discrepancy and
from insufficient evidence.

The primary user workflow is:

1. Start a scan on a phone and select the product category.
2. Capture guided front, back, ingredients/nutrition, and side or bottom panels.
3. Receive immediate blur, glare, darkness, crop, and panel-quality feedback.
4. Retake weak images before sending them for processing.
5. Review extracted fields and their image regions.
6. Run only approved, applicable, versioned rules.
7. Inspect passed checks, confirmed failures, discrepancies, and review cases.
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
   policies, scan/profile/report tables, a limited report-code lookup
   function, and the Realtime publication entry for scans.
4. Set the two `VITE_SUPABASE_*` values and `VITE_API_BASE_URL` in Netlify,
   then trigger a new frontend deploy.
5. Keep `CORS_ALLOWED_ORIGINS` on Render set to the exact Netlify site origin.
   If the Supabase URL was previously entered with `/rest/v1`, correct the
   Netlify variable to the project URL root and redeploy; the client also
   strips a trailing `/rest/v1` for this common configuration mistake.

Images are uploaded directly to the private Supabase bucket under the
authenticated user's ID. The browser requests short-lived signed URLs only
for that owner's dashboard. The original image is separately submitted to
the Render API for image-quality checks and candidate OCR. The project does
not return an automatic legal compliance verdict.

### Phone and laptop surfaces

Open `/?mode=phone` on the phone for the focused capture workspace. After
analysis, the phone displays a six-character report code. Enter that code in
the laptop dashboard's **Phone report bridge** card. Only the generated report
summary, image-quality state, OCR status, and recommended action are shared;
the original image and private scan session remain protected.

Phone mode does not subscribe to the private `scans` collection. It creates a
report summary after analysis, and the dashboard retrieves only the limited
summary fields through the Supabase report-code function.

Phone capture requires a real name. The name is stored in the user's Supabase
`profiles` row, copied to the private scan record, and included in the shared
report summary.
Supabase anonymous authentication remains the technical account identity; the
entered name is application profile data and should not be treated as identity
verification.
