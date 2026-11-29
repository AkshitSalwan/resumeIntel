# ResumeIntel ML & AI

This directory contains ResumeIntel's historical job-market analysis and
experimental skill-intelligence work. The web application's resume scoring and
evidence assessment remain deterministic; the optional Qwen integration
produces recommendations, not resume scores or labor-market forecasts.

## Current status

| Workstream | Repository status |
| --- | --- |
| Historical job-market observations | Implemented from collected postings with reliable publication dates. The checked-in snapshot has 400 unique postings; 25% have a reliable publication date. |
| Qwen recommendations | Optional server-side OpenAI-compatible provider is integrated. A separate Kaggle notebook contains a FastAPI prototype; persistent hosting and live availability are not verified. |
| QLoRA skill-extraction experiment | Training code and gates exist. Current human-reviewed data has 56 train, 5 validation, and 29 gold examples; training is blocked because validation requires at least 10. |
| Fine-tuned model | No adapter checkpoint or model evaluation results are checked in. |
| Future-skills forecasting | No validated forecast is available. Historical charts are observations, not predictions. |

The 112 AI-assisted validation pseudo-labels are tracked separately and do not
count as human-reviewed validation examples.

## Repository map

```text
ml/
├── forecasting/             # Historical data checks and forecasting readiness experiments
├── skill-intelligence/
│   ├── artifacts/            # Output root; checkpoints and weights are not committed
│   ├── collection/          # ATS board registry and collection adapters
│   ├── config/              # Training and recommendation configuration
│   ├── data/                 # Local/generated collection data
│   ├── future_skills/       # Human review, annotations, and split preparation
│   ├── scripts/             # Collection, training, evaluation, and export commands
│   ├── src/
│   │   ├── evaluation/
│   │   ├── inference/
│   │   ├── training/
│   │   ├── contracts.py
│   │   ├── data.py          # Dataset loading and preparation
│   │   ├── service.py
│   │   └── taxonomy.py      # Canonical skill mapping
│   ├── kaggle_qwen3_resumeintel.ipynb  # FastAPI inference prototype
│   └── tests/
└── docs/
    ├── DATA_PIPELINE.md
    ├── MODEL_TRAINING.md
    ├── EVALUATION.md
    └── INFERENCE.md

data/job-postings/           # Checked-in normalized source snapshot and quality report
```

The high-level `ml/` layout describes real project areas without duplicating
datasets or moving existing implementation files. `ml/forecasting` contains
historical analysis tooling; `ml/skill-intelligence` contains the separate
skill-extraction experiment and recommendation-related assets. Data
preparation currently lives in `src/data.py` and validation code rather than a
separate `preprocessing/` package. The Kaggle notebook is at the
skill-intelligence project root; no extra `notebooks/` directory is created
just to match a template.

## Getting started

### Historical data and readiness checks

The Python project is separate from the Next.js application. Use an isolated
Python 3.11+ environment and install only the dependencies needed for the
task:

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r ml/forecasting/requirements.txt
python -m pytest
```

Forecasting data checks and readiness commands are documented in
[ml/forecasting/README.md](./forecasting/README.md). The checked-in posting
snapshot is under [`data/job-postings/`](../data/job-postings/).

### Skill-intelligence and QLoRA

Training requires a supported GPU runtime and the optional GPU dependencies
documented in
[`ml/skill-intelligence/README.md`](./skill-intelligence/README.md). Review
[`docs/MODEL_TRAINING.md`](./docs/MODEL_TRAINING.md) and
[`docs/EVALUATION.md`](./docs/EVALUATION.md) before attempting training. With
the current checked-in reviewed-example counts, the training readiness check
is expected to block training.

The Qwen FastAPI prototype is in
[`ml/skill-intelligence/kaggle_qwen3_resumeintel.ipynb`](./skill-intelligence/kaggle_qwen3_resumeintel.ipynb).
Application integration and its availability limits are described in
[`docs/INFERENCE.md`](./docs/INFERENCE.md) and
[`docs/qwen-inference-setup.md`](../docs/qwen-inference-setup.md).

## Documentation

- [Data collection, normalization, and splits](./docs/DATA_PIPELINE.md)
- [Qwen model and QLoRA training setup](./docs/MODEL_TRAINING.md)
- [Evaluation methodology and current evidence](./docs/EVALUATION.md)
- [Kaggle/FastAPI prototype and application integration](./docs/INFERENCE.md)

## Data and artifact handling

The checked-in `data/job-postings/` files are a limited research snapshot, not
a comprehensive or representative labor-market dataset. The collection
quality report explicitly cautions that public accessibility does not
establish redistribution rights. Verify source terms before reuse.

Human-reviewed annotation examples and configuration needed to understand the
experiment are versioned. Generated collection output, private datasets,
credentials, model weights, and checkpoints should remain outside Git unless
they are intentionally published through an approved data or model storage
mechanism. Never commit Kaggle credentials, API keys, or endpoint bearer
tokens.

## Interpretation

- **Historical observations** summarize postings with reliable source
  publication dates. Sparse dates and source coverage limit interpretation.
- **Qwen recommendations** are optional model-generated suggestions returned
  through the application after validation. They are not confirmed market
  demand or proof of a user's skill.
- **Forecasts** require separate temporal validation and reproducible results.
  ResumeIntel currently has no validated production forecasting model.
