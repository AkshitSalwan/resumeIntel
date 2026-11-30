# ResumeIntel

## AI-powered Resume Intelligence and Future Skills Recommendation Platform

[![Next.js](https://img.shields.io/badge/Next.js-16.4.6-black?logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7.3-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Auth%20%26%20Postgres-3FCF8E?logo=supabase&logoColor=white)](https://supabase.com/)

ResumeIntel combines a Next.js, TypeScript, and Supabase application with
deterministic resume parsing, evidence-based skill-gap analysis, historical
job-market data engineering, and an optional Qwen-powered learning
recommendation integration.

The Next.js app targets Node.js 22.x. PDF extraction initializes PDF.js with
the `@napi-rs/canvas` DOMMatrix implementation before importing PDF.js; deploy
the resume route with the matching Linux native canvas package available.

- Parse PDF and DOCX resumes and identify supported skills with deterministic,
  inspectable rules.
- Compare resume evidence with job requirements and surface matched, partial,
  uncertain, and missing evidence.
- Collect and normalize real public job postings for historical skill-demand
  analysis.
- Generate constrained skill-learning recommendations through a server-side
  Qwen3-4B-Instruct-2507-compatible endpoint when one is configured.
- Experiment with QLoRA supervised fine-tuning and a separate Kaggle GPU
  inference prototype.

> **Implementation status:** Resume analysis is deterministic; it does not use
> Qwen to calculate resume scores. Qwen recommendations are an optional
> endpoint integration, not a permanently hosted service. QLoRA training is
> currently blocked by the human-reviewed validation-data threshold. No
> validated future-skills forecast is available.

> ResumeIntel is a decision-support tool. Its score is not a hiring probability,
> employer ATS score, or substitute for human review.

## Machine Learning & AI Architecture

ResumeIntel keeps three different things separate: historical market
observations, Qwen-generated learning recommendations, and statistical
forecasting. Recommendations are not forecasts, and neither should be
presented as verified skill proficiency.

### Data pipeline

- The collector supports Greenhouse, Ashby, and Lever adapters. The checked-in
  collection snapshot contains 400 unique postings from four companies and two
  ATS sources. The collection report records reliable publication dates for
  25% of these postings; source-update and collection timestamps are not
  substituted for publication dates. See the [collection quality report](./data/job-postings/reports/collection_quality.json)
  and [configured source registry](./ml/skill-intelligence/collection/registry.json).
- Job descriptions are validated, normalized, deduplicated, and mapped to the
  shared canonical skill taxonomy. Historical demand counts each
  posting/skill pair once and preserves missing time periods.
- Weak dictionary-derived skill labels are separated from human-reviewed
  examples. The QLoRA workflow keeps train, validation, and held-out gold
  evaluation files distinct and checks for company leakage.
- The collected data is company- and ATS-biased. Public availability does not
  establish redistribution or model-training rights; see the collection
  report and source registry before reuse.

### Model development

- **Base model:** `Qwen/Qwen3-4B-Instruct-2507`.
- **Experiment:** supervised fine-tuning for structured skill extraction using
  Transformers `Trainer`, PEFT/LoRA, and bitsandbytes 4-bit NF4 double
  quantization.
- **Configuration:** LoRA rank 16, alpha 32, dropout 0.05; max sequence length
  1024 (512 low-memory path), batch size 1, gradient accumulation 8 (4 for
  low-memory hardware), and two configured epochs.
- **Reviewed examples:** 56 training, 5 validation, and 29 held-out gold
  examples. The gate requires at least 50/10/20 respectively, so training is
  blocked by the five-example validation set. The 112 AI-assisted validation
  pseudo-labels are separate and do not count as human review.
- **Evaluation status:** metric code and a gold-evaluation workflow exist, but
  the repository has no trained adapter checkpoint or model-quality results.

### Inference architecture

The optional recommendations path is separate from the QLoRA training
experiment. A tracked Kaggle notebook contains a FastAPI prototype with
`/health` and OpenAI-compatible `/v1/chat/completions` endpoints. It reuses a
model already loaded in a Kaggle GPU session; the notebook is not a persistent
deployment and the live endpoint has not been verified here.

The authenticated Next.js API sends a bounded, structured profile and
evidence-supported candidate list to an HTTPS endpoint using a server-only
bearer key. It validates and filters model output before saving it. When the
provider is not configured or unavailable, the API reports that state rather
than inventing recommendations.

```mermaid
flowchart LR
    ATS[Public ATS boards] --> COLLECT[Collect, validate, normalize]
    COLLECT --> SNAPSHOT[Versioned posting snapshot]
    SNAPSHOT --> TAXONOMY[Canonical skill taxonomy]
    TAXONOMY --> HISTORY[Historical demand observations]
    TAXONOMY --> LABELS[Weak skill-extraction candidates]
    LABELS --> REVIEW[Human review and split checks]
    REVIEW --> GATE{Training gate}
    GATE -->|Ready only| TRAIN[QLoRA SFT experiment]
    GATE -->|Current: 5 of 10 validation examples| WAIT[No adapter trained]
    REVIEW --> GOLD[Held-out gold set: 29]
    GOLD --> EVAL[Final evaluation workflow]
    EVAL --> NORESULT[No model metrics currently available]
    KAGGLE[Kaggle GPU with preloaded Qwen base model] --> FASTAPI[FastAPI notebook prototype]
    FASTAPI --> HTTPS[Temporary HTTPS gateway]
    HTTPS --> NEXT[Authenticated Next.js recommendations API]
    NEXT --> RECS[Validated skill-learning recommendations]
```

| Output | What it represents | What it does not represent |
| --- | --- | --- |
| Historical observations | Counts derived from dated job-posting records | A forecast, complete labor-market coverage, or causal trend |
| Qwen recommendations | Optional learning suggestions constrained by application evidence and candidate IDs | Verified skills, market demand, or predicted future demand |
| Forecasting | Readiness checks and experimental time-series code | A validated production forecast; no forecast is currently emitted |

Explore the implementation and operating limits in the
[ML/AI project guide](./ml/README.md), [data pipeline](./ml/docs/DATA_PIPELINE.md),
[training](./ml/docs/MODEL_TRAINING.md), [evaluation](./ml/docs/EVALUATION.md),
and [inference](./ml/docs/INFERENCE.md) documentation.

## Product walkthrough

![ResumeIntel research workflow](public/resumeintel-workflow.gif)

The workflow is:

1. Authenticate securely.
2. Upload a PDF or DOCX resume.
3. Extract and validate resume text on the server.
4. Compare resume evidence with job requirements.
5. Inspect the score, evidence, uncertainty, and recommendations.
6. Run reproducible counterfactual, robustness, or baseline research.
7. Save manuscript revisions without overwriting prior versions.

The bundled animation is a lightweight workflow illustration. It is not a browser recording; use the local app for a live product demonstration.

## Dashboard, authentication, and themes

The authenticated workspace at `/` shows saved analyses, resumes, recent research, and the latest persisted evidence. A saved report keeps its job-description match score visible and provides expandable job-description, requirement-evidence, and proficiency details. Skill Coverage summarizes the status counts from the latest saved analysis, shows a compact set of requirement rows, and makes any remaining rows expandable. These views present persisted results; they do not recalculate or change the analysis.

Use `/auth/signup` to create an account and `/auth/signin` to sign in. Signup and sign-in errors are presented with user-friendly guidance, and successful signups without a session prompt the user to confirm their email. Supabase remains responsible for authentication and confirmation.

The theme control offers **Light**, **Dark**, and **System** modes. The selected preference is saved in browser storage, while System follows the operating-system color preference. Theme styling changes presentation only and does not affect scores, evidence, or recommendations.

## Why the approach is research-oriented

ResumeIntel treats matching as an evidence-analysis problem rather than a binary keyword lookup.

| Research concern | ResumeIntel approach |
| --- | --- |
| Reproducibility | Deterministic analysis engine and persisted JSON results |
| Explainability | Evidence excerpts, sections, methods, and score contributions |
| Uncertainty | Separate `partial`, `uncertain`, and `missing` states |
| Robustness | Counterfactual and qualification-preserving experiments |
| Baselines | Keyword baseline for comparison with contextual matching |
| Auditability | Authenticated ownership, append-only revisions, and timestamps |

## System architecture

```mermaid
flowchart LR
    U[User] --> UI[Next.js App Router UI]
    UI --> AUTH[Supabase Auth SSR session]
    UI --> API[Next.js server API routes]
    API --> ENGINE[Deterministic analysis engine]
    API --> DB[(Supabase PostgreSQL)]
    API --> STORAGE[(Private Supabase Storage)]
    API --> TLS[Strict PostgreSQL TLS]
    ENGINE --> RESULTS[Evidence and score JSON]
    RESULTS --> DB
    DB --> UI
```

## Analysis pipeline

```mermaid
flowchart TD
    A[PDF or DOCX upload] --> B[Signature, MIME, size validation]
    B --> C[Server-side text extraction]
    C --> D[Normalize resume and job text]
    D --> E[Extract supported requirements]
    E --> F[Find complete-term evidence]
    F --> G{Evidence context}
    G -->|Contextual implementation| H[Matched]
    G -->|Skills list or short mention| I[Partial]
    G -->|No evidence| J[Missing]
    G -->|Unsupported requirement| K[Uncertain]
    H --> L[Weighted score and explanation]
    I --> L
    J --> L
    K --> L
    L --> M[Persist complete result]
```

## Research workspace

```mermaid
flowchart LR
    INPUT[Resume text + job description] --> BASE[Deterministic analysis]
    INPUT --> KEY[Keyword baseline]
    INPUT --> CF[Counterfactual transformation]
    INPUT --> ROB[Robustness transformation]
    BASE --> COMP[Compare metrics]
    KEY --> COMP
    CF --> COMP
    ROB --> COMP
    COMP --> STORE[(Persisted research run)]
    STORE --> MANUSCRIPT[Append-only manuscript revisions]
```

Supported experiment types:

- **Counterfactual:** measure how a controlled evidence change affects the result.
- **Robustness:** test whether conclusions survive meaning-preserving transformations.
- **Baseline:** compare contextual evidence matching with keyword-only matching.

Useful research metrics include requirement coverage, score delta, missing-evidence count, uncertainty count, qualification preservation, and reproducibility across repeated runs.

## Evidence states and scoring

| State | Meaning | Credit |
| --- | --- | ---: |
| `matched` | Contextual resume evidence supports the requirement | `1.00` |
| `partial` | Term is present, but context is limited | `0.55` |
| `uncertain` | Requirement cannot be mapped reliably | `0.35` |
| `missing` | No recognizable evidence was found | `0.00` |

Required requirements have weight `5`; preferred requirements have weight `3`.

```text
score = sum(requirement_weight × state_credit)
        / sum(requirement_weight) × 100
```

The score is an evidence-coverage metric, not a prediction of candidate success.

## PDF and DOCX extraction

Resume uploads are limited to 10 MiB and validated before extraction. PDF files are parsed server-side with `pdfjs-dist`; the Next.js resume API traces the matching PDF.js worker into the production output. DOCX files are parsed server-side with `mammoth`. Both formats support multi-page or multi-paragraph text extraction while keeping the existing deterministic analysis pipeline unchanged.

Scanned/image-only PDFs are not OCR-processed. If a PDF has no selectable text, the upload reports that OCR is unsupported instead of saving an empty resume as a successful extraction. Corrupt, encrypted, empty, and unsupported files return upload errors.

## Technology

- **Frontend:** Next.js App Router, React, TypeScript
- **Authentication:** Supabase Auth with server-side session verification
- **Database:** Supabase PostgreSQL with Row Level Security
- **Storage:** Private Supabase Storage bucket
- **Parsing:** `pdfjs-dist` and `mammoth`
- **Research:** Deterministic TypeScript analysis and experiment modules
- **ML/AI:** Python collection and historical analysis, Qwen-compatible
  recommendation integration, and experimental QLoRA skill extraction
- **Validation:** Vitest, ESLint, TypeScript, Next.js production build
- **Deployment:** Vercel

## Security model

- User ownership is derived from the verified server-side Supabase session.
- Browser-supplied owner IDs are never trusted.
- Public browser variables are limited to the Supabase URL and publishable key.
- Secret keys, database credentials, and CA certificates remain server-only.
- RLS policies scope database records to `auth.uid()`.
- Resume objects use owner-prefixed private Storage paths.
- PostgreSQL TLS keeps certificate and hostname verification enabled.
- Failed upload-to-analysis workflows use owner- and workflow-token-scoped cleanup.

## Future Skills Intelligence

The authenticated Future Skills pages are `/dashboard/future-skills/history`, `/dashboard/future-skills/forecast`, and `/dashboard/future-skills/recommendations`. Historical pages read the repository's precomputed reports through `/api/future-skills`. They display observed monthly demand only when present and disclose date coverage, missing periods, and source limitations. The checked-in aggregate has no role or skill-category dimensions, so role/category breakdowns are not inferred or shown as data.

Resume comparisons use the existing deterministic skill taxonomy. A resume mention is not proficiency verification; development priorities appear only for exact missing/partial requirements from that user's latest saved analysis. Qwen-generated learning recommendations are separate from statistical forecasts and must not be interpreted as predicted market demand.

No validated statistical forecast is currently emitted. The checked-in
[forecasting EDA report](./ml/forecasting/data/exports/phase-2b-eda.json) marks
its dataset unavailable and overall readiness as not ready. Separately, the
checked-in collection snapshot reports reliable publication dates for 25% of
its 400 postings. `FUTURE_SKILLS_MODEL_ENABLED` defaults to `false`; enabling
it alone does not bypass readiness, forecast evaluation, horizon validation,
or provider availability. The web request path reads precomputed files and
owner-scoped PostgreSQL records; it does not invoke Python, run training, or
launch model commands. See the Future Skills page's coverage/methodology notes
for current data boundaries.

## Local development

### Requirements

- Node.js compatible with the tested project toolchain
- pnpm `12.3.4`
- A Supabase project with the schema applied

### Setup

```bash
pnpm install
cp .env.example .env.local
```

Set the required local values in `.env.local`:

```text
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
DATABASE_URL=
SUPABASE_DB_CA_CERT=
```

Use `DATABASE_CA_CERT_PATH` only when a trusted CA file is mounted at a deployment-specific path. Never disable TLS verification.

Apply the reviewed SQL scripts in the intended Supabase environment:

```text
supabase/schema.sql
supabase/phase1-audit.sql
supabase/phase2-functional-remediation.sql
```

Start the application:

```bash
pnpm dev
```

Open `http://localhost:3000`.

## Validation

```bash
pnpm test
pnpm lint
pnpm exec tsc --noEmit
pnpm build
pnpm db:verify
git diff --check
```

The live two-user audit is intentionally separate from production configuration:

```bash
pnpm security:integration
```

Use only a dedicated non-production `.env.audit.local`. Test credentials must never be configured in Vercel Production.

## Deployment checklist

Configure these Vercel Production variables:

```text
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
DATABASE_URL
SUPABASE_DB_CA_CERT
```

Before deploying:

- confirm `workflow_token` and its partial index exist in the target database
- confirm RLS and private Storage policies are enabled
- configure Supabase Auth site and redirect URLs for the Vercel domain
- remove all `SUPABASE_TEST_USER_*` variables from Production
- run the test, lint, and build checks
- perform a non-destructive authenticated smoke test

## Project structure

```text
.
├── app/                         # Next.js routes, pages, and global styles
│   ├── api/                     # Authenticated analysis, resume, research, and skills APIs
│   ├── auth/                    # Sign-in and sign-up pages
│   ├── dashboard/               # Forecast and Future Skills pages
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx                 # Protected workspace dashboard
├── components/                  # Shared auth, research, skills, and theme UI
│   ├── auth-form.tsx
│   ├── future-skill-forecast.tsx
│   ├── future-skill-recommendations.tsx
│   ├── research-workspace.tsx
│   ├── skill-coverage.tsx
│   ├── sign-out-button.tsx
│   └── theme-switcher.tsx
├── data/job-postings/           # Checked-in collection and normalized posting data
├── docs/                        # Architecture, forecasting, and Qwen setup guides
├── lib/
│   ├── forecast/                # Forecast readiness and validation
│   ├── future-skills/           # Historical data, personalization, and Qwen provider
│   ├── supabase/                # Browser and server Supabase clients
│   ├── analysis.ts              # Requirement matching and scoring
│   ├── auth.ts                  # Server-side authenticated user lookup
│   ├── auth-validation.ts
│   ├── db.ts                    # Strict-TLS PostgreSQL pool
│   ├── research.ts              # Reproducible research experiments
│   └── resume-extraction.ts     # PDF/DOCX extraction and validation
├── ml/
│   ├── README.md                # ML/AI overview and current status
│   ├── docs/                    # Data, training, evaluation, and inference guides
│   ├── forecasting/             # Historical posting pipeline, EDA, and model readiness
│   └── skill-intelligence/      # Qwen experiments, collection, training, and evaluation
├── public/                      # Static assets and product artwork
├── scripts/                     # Database verification and security audit tools
├── supabase/                    # Database schema and policy/remediation SQL
├── tests/                       # Vitest tests for app and API behavior
├── .env.example
├── eslint.config.mjs
├── next.config.mjs
├── package.json
├── pnpm-lock.yaml
├── postcss.config.mjs
├── proxy.ts                     # Protected-route session checks
├── tsconfig.json
└── vitest.config.mts
```

Supporting submission materials are kept in `copyright_submission/` and `submission/`. Generated files, local environment files, and dependency directories are intentionally omitted.

## Future research directions

- Compare deterministic evidence matching with expert annotations.
- Measure score stability under semantically equivalent rewrites.
- Evaluate calibration between confidence labels and expert judgments.
- Detect keyword stuffing and shallow skill-list inflation.
- Study fairness across alternate wording and resume structures.
- Measure human reviewer time saved by evidence-linked explanations.

## License

No license has been selected for this repository yet.
