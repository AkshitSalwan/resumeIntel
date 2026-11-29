# Inference

ResumeIntel has two related but distinct inference paths: an optional
Qwen-compatible recommendation provider used by the Next.js application, and
a FastAPI prototype in a Kaggle notebook. The notebook prototype is not a
persistent deployment, and it does not imply that the QLoRA experiment has
produced a trained adapter.

## Kaggle FastAPI prototype

The tracked notebook
[`kaggle_qwen3_resumeintel.ipynb`](../skill-intelligence/kaggle_qwen3_resumeintel.ipynb)
contains a FastAPI service exposing:

- `GET /health` for service readiness.
- `POST /v1/chat/completions` using an OpenAI-compatible request/response
  shape.

The service assumes a model and tokenizer have already been loaded in the
Kaggle GPU session. It does not provide durable model hosting, automatic
checkpoint deployment, or a permanent URL. An HTTPS tunnel or gateway is
needed for external application access. Live Kaggle connectivity and
end-to-end requests have not been verified as part of this documentation
work.

See [`docs/qwen-inference-setup.md`](../../docs/qwen-inference-setup.md) for
the existing setup details. Store bearer tokens and Kaggle credentials in
secret stores; never put them in the notebook, source control, or client-side
environment.

## Application integration

The Next.js recommendations API is
[`app/api/future-skills/recommendations/route.ts`](../../app/api/future-skills/recommendations/route.ts).
It invokes the server-side provider in
[`lib/future-skills/qwen-provider.ts`](../../lib/future-skills/qwen-provider.ts)
when configured. The route builds bounded structured inputs from the
authenticated user's profile and evidence-supported candidates rather than
sending the full resume or job description. It validates returned candidate
IDs and response shape before returning or persisting recommendations.

The provider uses a server-only HTTPS endpoint and bearer credential. If
configuration is absent or the service is unavailable, the route returns an
explicit unavailable/error state instead of manufacturing model results.
Normal resume parsing, evidence matching, ATS scoring, and skill-gap
calculations do not depend on Qwen availability.

```mermaid
sequenceDiagram
    actor User
    participant App as Authenticated Next.js UI
    participant API as Recommendations API
    participant Provider as Server-side Qwen provider
    participant Model as Optional OpenAI-compatible endpoint
    User->>App: Request learning recommendations
    App->>API: Authenticated request
    API->>API: Build bounded evidence-supported candidates
    API->>Provider: Structured prompt and candidate IDs
    Provider->>Model: HTTPS request with server-only bearer token
    Model-->>Provider: Model response
    Provider-->>API: Parsed response
    API->>API: Validate IDs and response shape
    API-->>App: Recommendations or explicit unavailable state
```

## Model and claims

The application recommendation provider is not proof that the QLoRA
skill-extraction experiment is trained or deployed. The notebook currently
uses a model loaded into its session; no adapter checkpoint is available in
the repository. Recommendations are learning suggestions, not verified
skills, historical observations, or future-demand forecasts.

## Operational checklist

- Configure only an HTTPS endpoint and a server-side credential.
- Never expose the bearer token through `NEXT_PUBLIC_*` variables, client
  components, logs, or error messages.
- Keep candidate IDs and output validation in the application API.
- Treat provider timeouts, missing configuration, and invalid model output as
  explicit unavailable/error states.
- Do not claim production availability until the hosting, authentication,
  monitoring, and end-to-end behavior have been verified.
