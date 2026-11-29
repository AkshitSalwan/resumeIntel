# Model Training

ResumeIntel contains an experimental QLoRA supervised fine-tuning pipeline for
structured skill extraction from job descriptions. This experiment is
separate from the optional Qwen recommendation endpoint used by the web
application. Do not describe the current application as using a fine-tuned
adapter: no trained adapter is available in the repository.

## Base model and objective

- **Base model:** `Qwen/Qwen3-4B-Instruct-2507`.
- **Objective:** produce structured skill-extraction output grounded in a job
  description and the canonical taxonomy.
- **Training implementation:** Hugging Face Transformers `Trainer`, PEFT
  LoRA, and bitsandbytes. The training code does not use TRL APIs.
- **Data:** reviewed train and validation examples; a separate held-out gold
  set is reserved for final evaluation. Candidate dictionary matches are not
  ground truth until reviewed.

See the actual settings in
[`config/training.json`](../skill-intelligence/config/training.json) and
[`config/future_skills.json`](../skill-intelligence/config/future_skills.json).

## QLoRA configuration

| Setting | Configured value |
| --- | --- |
| Quantization | 4-bit NF4 with double quantization |
| LoRA rank / alpha / dropout | 16 / 32 / 0.05 |
| Target modules | Attention projections and MLP projections |
| Maximum sequence length | 1024 tokens; low-memory path uses 512 |
| Per-device batch size | 1 |
| Gradient accumulation | 8; low-memory path uses 4 |
| Epochs | 2 |
| Learning rate | `1e-4` |
| Seed | 42 |

The implementation enables gradient checkpointing and selects the available
supported precision for the runtime. These are experiment settings, not
evidence that a training run completed successfully.

## Reviewed split and readiness gate

The current reviewed files contain 56 training examples, 5 validation
examples, and 29 separate gold examples. The configured minimum counts are 50
training, 10 validation, and 20 gold. The company groups are train (Airbnb and
Anthropic), validation (OpenAI), and gold (Stripe), avoiding company overlap
between these splits.

`gold.jsonl` is the held-out labeled evaluation set. The separate
`test.jsonl` used by the workflow supplies candidate inputs and is not a
replacement for labeled gold/test examples.

The readiness check currently reports **training blocked** because there are
only 5 human-reviewed validation examples. An additional 112 AI-assisted
validation pseudo-labels are explicitly not human-reviewed and do not count
toward this gate. Gold-set readiness does not mean a model is trained or that
evaluation metrics exist.

## Running the workflow

Use the isolated environment and GPU setup described in
[`ml/skill-intelligence/README.md`](../skill-intelligence/README.md). First
review and complete any required annotations. Then run the non-training gate
from the skill-intelligence project:

```bash
cd ml/skill-intelligence
python scripts/train_model.py --check-only
```

With the current reviewed data, this command should block training. Do not
proceed to a training run until the gate reports readiness and the human
reviewed validation set meets the configured minimum. After that, follow the
project's training commands and preserve the generated run metadata alongside
the resulting adapter.

## Artifacts and security

Model checkpoints and generated outputs are not checked into Git. Store them
only in an approved, access-controlled location and record a stable reference
and configuration when sharing results. Never commit API keys, Kaggle
credentials, access tokens, or private datasets.

See [`docs/EVALUATION.md`](./EVALUATION.md) for what can and cannot currently
be concluded from this experiment.
