# Data Pipeline

This document describes the job-posting and skill-label data paths in
ResumeIntel. The pipeline supports historical observations and an experimental
skill-extraction training workflow; it does not itself produce a validated
future-skills forecast.

## Job-posting collection

The collectors support Greenhouse, Ashby, and Lever adapters. A registry
specifies the configured boards and their source identifiers. Collection
normalizes source records into the shared job-posting format, validates
required fields, records provenance, and deduplicates postings.

The checked-in snapshot and its quality report are under
[`data/job-postings/`](../../data/job-postings/). The report describes 400
unique postings from four companies and two ATS sources. It records reliable
source publication dates for 25% of the records. The remaining records may
have source update or collection timestamps, but those timestamps are not
treated as publication dates.

Public accessibility is not a license to redistribute or use data for model
training. The [collection report](../../data/job-postings/reports/collection_quality.json)
also notes source and sample bias; verify source terms and the
[configured board registry](../skill-intelligence/collection/registry.json)
before reuse.

## Normalization and taxonomy

1. Parse source fields into a normalized posting record while retaining source
   identifiers and timestamps.
2. Reject invalid or incomplete records and remove duplicates.
3. Normalize skill mentions with the shared canonical taxonomy and explicit
   aliases.
4. Preserve source publication date separately from source update time and
   collection time.
5. Keep provenance so derived counts can be traced to source records.

The canonical taxonomy and normalization logic are in
[`ml/skill-intelligence/`](../skill-intelligence/). Historical analysis uses
the same canonical skill identifiers where its input data supports them.

## Historical demand aggregation

Only records with a reliable publication date are eligible for time-based
aggregation. A posting contributes at most once to a given skill in a period.
The aggregation does not fill missing months or treat collection volume as
market demand. The date-range and eligible-source limitations should be shown
alongside any chart built from the output.

The current checked-in collection snapshot's 25% publication-date coverage is
too sparse to justify broad or representative claims about the entire market.
No role or category slices should be reported unless that dimension exists in
the source records and the aggregation explicitly supports it.

## Skill-extraction examples and splits

The skill-intelligence workflow derives candidate examples from
job-description text and canonical taxonomy matches. These candidates are
weakly labeled, not ground truth. Human reviewers accept, correct, or reject
examples before the supervised fine-tuning datasets are prepared.

The current reviewed split keeps companies separate:

| Split | Human-reviewed examples | Company group |
| --- | ---: | --- |
| Train | 56 | Airbnb and Anthropic |
| Validation | 5 | OpenAI |
| Gold evaluation | 29 | Stripe |

The training readiness gate checks minimum counts and split integrity. The
current validation set is below the configured minimum of 10, so training
does not pass the gate. There are also 112 AI-assisted validation
pseudo-labels; they are not human review and do not satisfy that requirement.
The workflow also refers to `test.jsonl` as candidate input for evaluation;
those candidate records are not the 29 labeled gold examples and must not be
described as an independently labeled test set.

For the exact input paths, annotation format, and commands, see
[`ml/skill-intelligence/README.md`](../skill-intelligence/README.md) and
[`docs/MODEL_TRAINING.md`](./MODEL_TRAINING.md).

## Storage and reproducibility

- The repository includes a bounded, checked-in posting snapshot and
  human-reviewed examples needed to inspect the workflow.
- Generated collection runs and local working datasets under the
  skill-intelligence data area are not a promise of versioned, reproducible
  input.
- Do not commit credentials, private source data, generated artifacts, model
  weights, or checkpoints. Use approved external storage for large or
  sensitive assets and record immutable references and provenance when
  appropriate.
- Record configuration, source snapshot, taxonomy version, split membership,
  and review status when generating new datasets or results.
