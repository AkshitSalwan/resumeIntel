# Evaluation

This document distinguishes implemented evaluation checks from measured model
performance. ResumeIntel has evaluation code and a held-out gold split, but
the repository does not contain a trained adapter or model-quality results.

## Data and split checks

Before training, the workflow checks the reviewed dataset files, required
counts, valid example structure, and split integrity. Splits are grouped by
company to reduce company-specific leakage:

- Training: 56 reviewed examples from Airbnb and Anthropic.
- Validation: 5 reviewed examples from OpenAI.
- Gold evaluation: 29 reviewed examples from Stripe.

The configured minimums are 50 training, 10 validation, and 20 gold examples.
The training gate is currently **blocked** because validation has only five
reviewed examples. Gold data meets its count threshold, but that is not a
model evaluation result.

The separate set of 112 AI-assisted validation pseudo-labels is not human
validation. It must not be used to claim that the human-review gate has
passed.

The workflow's `test.jsonl` contains candidate inputs used alongside gold
references during evaluation. It is not a labeled test split; the 29 reviewed
examples in `gold.jsonl` are the available held-out labels.

## Planned/implemented metrics

The evaluation utilities compare canonical skill-ID sets and provide
precision, recall, and F1-style measurements. Evidence checks validate
structured output and whether cited evidence is supported by the input text.
These checks are useful only when run on a completed model and reported with
the exact checkpoint, dataset version, split, and configuration.

No precision, recall, F1, accuracy, benchmark, or human preference result is
reported here because no trained adapter evaluation result is available.
Do not infer model quality from the existence of metric code or readiness
checks.

## Current evidence

| Evidence | Status |
| --- | --- |
| Training code and QLoRA configuration | Present |
| Human-reviewed train / validation / gold examples | Present; 56 / 5 / 29 |
| Training readiness | Blocked: fewer than 10 human-reviewed validation examples |
| Gold-set count readiness | Meets configured minimum; not yet evaluated |
| Trained adapter checkpoint | Not available in the repository |
| Reproducible model metric report | Not available |
| Independently validated future-skills forecast | Not available |

The tracked collection report also describes limited publication-date
coverage (25% of 400 unique records) and source/sample bias. Historical
aggregates must not be described as a representative forecast. The forecasting
package includes data-quality and readiness checks, not evidence of a
validated forecasting model.

## Reporting requirements for a future run

Before reporting results:

1. Record the base model and exact adapter/checkpoint identifier.
2. Record immutable dataset version, taxonomy version, review status, and
   train/validation/gold membership.
3. Confirm no split leakage and document the threshold and evaluation
   procedure chosen before inspecting gold results.
4. Report the implemented metrics with per-slice error analysis and clear
   limitations; do not substitute pseudo-labels for human-reviewed data.
5. For forecasting, use chronological splits and compare against explicit
   baselines. Do not present Qwen-generated recommendations as forecast
   outputs.
