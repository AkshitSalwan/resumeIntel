# Kaggle Qwen inference for ResumeIntel

ResumeIntel's existing recommendations API calls a server-side OpenAI-compatible
`POST /v1/chat/completions` endpoint. The Kaggle notebook at
[`ml/skill-intelligence/kaggle_qwen3_resumeintel.ipynb`](../ml/skill-intelligence/kaggle_qwen3_resumeintel.ipynb)
reuses an already-loaded `Qwen/Qwen3-4B-Instruct-2507` model and tokenizer;
it does not download weights, train, or replace the deterministic resume
analyzer. The notebook is an integration aid, not a persistent hosting
service. Kaggle sessions can stop, GPU memory can be reclaimed, and any
session-scoped endpoint URL can change.

## 1. Prepare the existing Kaggle notebook

1. Open the Kaggle notebook where the model and tokenizer are already loaded.
   Add/copy the notebook's cells after the model-loading cell, or bind the
   existing objects to `model` and `tokenizer` in the binding cell. Do not run
   another model download/load cell.
2. Verify the two T4 GPUs and the model's `hf_device_map` in **GPU
   verification**. **Model loading** only binds the existing objects.
3. Add a Kaggle Secret named `QWEN_INFERENCE_API_KEY` containing a fresh,
   high-entropy endpoint bearer token. Do not put it in notebook source,
   outputs, printed logs, or a Kaggle dataset.
4. Run the server cell. The server binds to loopback and serializes GPU
   generation; its health route reports readiness without revealing the key.
5. Test `/health` and `/v1/chat/completions` from the notebook. The
   **ResumeIntel integration test** uses additional Kaggle Secrets; its
   instructions are in that section.

The notebook assumes the model is already loaded in the active Kaggle kernel.
An imported copy opened in a fresh kernel cannot inherit another notebook's
Python objects; bind the model that is already available in that kernel rather
than downloading weights again.

## 2. Securely expose a temporary Kaggle endpoint

Kaggle does not provide a stable public application endpoint for a notebook
server. ResumeIntel requires an HTTPS URL ending in
`/v1/chat/completions`. If the Kaggle runtime cannot be reached directly, use a
temporary, authenticated tunnel or a private gateway you control:

- Keep Uvicorn bound to `127.0.0.1`; expose it only through the tunnel/gateway.
- Require the random bearer token at the FastAPI endpoint. Use HTTPS between
  ResumeIntel and the gateway, and configure an additional access policy or
  allowlist where your tunnel supports it.
- Put the bearer token in Kaggle Secrets and in the ResumeIntel server's secret
  manager. Never print it or commit it. Do not run an unauthenticated public
  tunnel.
- Use the tunnel's current URL only as a runtime configuration value. Do not
  hardcode it in this repository. Expect it to stop working when the Kaggle
  session ends or the tunnel is recreated.

An ephemeral tunnel and Kaggle GPU session are for testing, not production
hosting. For production, deploy the same checkpoint behind a managed,
authenticated HTTPS inference service with availability, scaling, and
monitoring guarantees.

## 3. Configure ResumeIntel

Set these **server-only** environment variables in the deployment hosting the
Next.js application:

```dotenv
QWEN_INFERENCE_ENDPOINT_URL=https://<current-secure-host>/v1/chat/completions
QWEN_INFERENCE_API_KEY=<same-random-bearer-token>
RESUMEINTEL_QWEN_MODEL_ID=Qwen/Qwen3-4B-Instruct-2507
```

Do not use a `NEXT_PUBLIC_` prefix, put the key in frontend code, or expose it
in Kaggle output. The endpoint must be HTTPS. `RESUMEINTEL_QWEN_MODEL_ID`
defaults to the exact model ID above; keep it set explicitly for this
integration.

Apply [`supabase/phase3-qwen-recommendations.sql`](../supabase/phase3-qwen-recommendations.sql)
through the project's normal migration review before using saved
recommendations or learning-list actions. Do not apply it to production without
that review.

In the ResumeIntel workspace, create a new analysis with both a **selected
target career role** and a job description. The deterministic analyzer remains
the source of extracted skill mentions, requirement statuses, evidence, and
proficiency estimates. Then open **Future Skills Intelligence → Recommendations**.

## 4. Personalized input, validation, and evidence boundaries

The authenticated API reads only the signed-in user's selected resume, latest
saved analysis, and that resume's learning-list items. It sends the selected
role; canonical skill mentions; skill-specific, bounded evidence excerpts;
deterministic proficiency estimates clearly labeled as estimates; partial or
missing role requirements; learning-list exclusions; and candidate skills
linked by the app's relationship map to target-role requirements. The complete
resume and complete job description are not sent. Skill evidence excerpts can
still contain personal details; the server removes common email, URL, and phone
patterns and limits their length. Use only a provider you trust with this
data.

Qwen may return only supplied candidate IDs. The server drops IDs outside the
supported candidate set, skills already detected or on the learning list,
duplicate/near-duplicate names, and candidates without deterministic links to
the selected role and existing skills. Model output is schema-validated before
it is persisted. The API attaches evidence only from ResumeIntel records:
analysis evidence and the dated posting report, with source-record identifiers.
Model-generated prose is labeled reasoning, never evidence. Historical
evidence is displayed only when the source report has sufficient counts;
otherwise the UI says the historical evidence is insufficient. Recommendations
are not forecasts, and no market counts or citations are accepted from Qwen.

Saved results are scoped by authenticated owner, resume, analysis, model, and
input fingerprint. Unchanged inputs can return the saved result; regeneration
calls the configured provider. Learning-list status is saved per owner and
resume. The current three-generation-per-minute limit is in-memory per
application instance; multi-instance deployments need a shared edge limiter.

## 5. Verification and limits

Automated repository tests exercise provider request construction, strict JSON
validation, candidate/learning-list filtering, timeout and unavailable
responses, owner-scoped reads, and persistence calls using mocks. They do not
verify that a Kaggle tunnel is reachable, that the loaded Kaggle model is
running, that the live model produces useful recommendations, that two real
profiles receive different recommendations, or that a live database retains
the result after a browser refresh. Run the notebook's live checks and test
with distinct, authorized test profiles before calling the integration
connected or production-ready.

The model being loaded in the user's Kaggle notebook is user-reported; this
repository and the current development runtime cannot inspect that Kaggle
session. Set provider status to verified only after ResumeIntel completes a
real inference request and successfully validates and saves its response.
Forecasting remains gated and unchanged.
