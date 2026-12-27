# Executable food-label rules

This directory will contain only rules that have been converted from an
official source, reviewed by a human, and covered by tests.

Draft rules must remain separate from active rules. A rule is not active merely
because an AI model extracted it from a document.

Each active rule must include:

- Stable rule ID and version.
- Food-product scope and applicability conditions.
- Check type and machine-readable configuration.
- Official source document and provision.
- Publication and effective dates.
- Verification status and reviewer record.
- Positive, negative, exception, and uncertainty test cases.

## Rule Studio workflow

The first implementation milestone is the User-defined Rule Studio. A rule
draft must move through these states:

```text
user/source input
      -> AI-assisted draft (optional)
      -> human editing and source verification
      -> executable test cases
      -> test results reviewed
      -> approved active rule
```

AI may suggest a structure, but it must not silently activate a rule, invent a
source provision, or replace human approval. Test fixtures must be original,
permissioned, or derived from official source examples with their provenance
recorded.

Every rule change must also be recorded in the root `README.md`.

## Active rule file format

Place one JSON object per file in `rules/active/`. Required fields:

```json
{
  "rule_id": "stable-rule-id",
  "version": "1",
  "title": "Short rule name",
  "field": "label field",
  "product_category": "packaged_food",
  "panels": ["Back panel"],
  "evidence_pattern": "reviewed regular expression",
  "requirement": "Plain-language requirement verified from the source",
  "authority": "Official issuing authority",
  "source_title": "Exact regulation or Gazette title",
  "provision": "Exact clause or paragraph reference",
  "source_url": "https://official-government-domain/document.pdf",
  "verification_status": "human_verified",
  "reviewer": "Reviewer record",
  "verified_at": "YYYY-MM-DD"
}
```

The API validates the source domain, required source metadata, applicability,
and evidence pattern before using a rule. A missing OCR match is a potential
failure: it is reported as `flagged` and requires human review. It is not a
final legal finding because OCR can miss visible text or the declaration can
appear on another package panel. Do not add rules until the exact current
source provision, dates, exceptions, and test cases have been checked by a
human reviewer.

There are currently no active rule JSON files. Until that changes, reports
must show `needs_human_review` and explain that no applicable approved rules
were run.
