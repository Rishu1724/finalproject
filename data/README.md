# Data

Use this directory for local development metadata and evaluation manifests.

Do not commit private product images, API keys, personal information, or
unreviewed legal interpretations. Evaluation examples must have verified field
values and expected outcomes before they are used to report accuracy.

## Original dataset requirements

The project dataset must be independently collected, permissioned, officially
published, or clearly licensed for this work. For every example, keep
provenance, permission or license, collection date, product category,
annotated regions, verified field values, annotator/verification details, and
image-condition metadata.

Keep model annotations separate from human-verified legal-rule outcomes. Do not
use a copied dataset or private image without documented permission. If the
provenance is unknown, the example cannot be used for training or reported
evaluation.

Every dataset-schema or collection-policy change must be recorded in the root
`README.md`.

## Expiry-date reference images

The backend can compare a scan with a curated, human-verified image of the
same product. Put reference images under `data/expiry_references/` and add one
record to `manifest.json` with:

- `product_reference_id`: the optional ID entered in the scan form.
- `reference_id`: a stable identifier for this reference record.
- `image_path`: a relative path inside `data/expiry_references/`.
- `sha256`: the lowercase SHA-256 digest of the image file.
- `verification_status`: exactly `human_verified`.
- `verified_by`, `verified_at`, and `source`: provenance for the human
  verification.

Compute the digest with `shasum -a 256 path/to/reference-image.png` and place
the resulting 64-character hexadecimal value in `sha256`.

Only add images that are permissioned or otherwise suitable for this project.
The backend checks that the path stays inside this directory and that the
image digest matches the manifest. A catalog miss means manufacturer
verification is unavailable; it does not imply that a scan is suspicious.
