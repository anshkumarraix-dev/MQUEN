# Architecture Decision Records (ADRs): MQuen Local

This document logs the core architectural decisions made during the design and implementation of MQuen Local for the #BuildHybridAI 2026 hackathon.

---

## ADR 001: Strict Domain Boundary in `src/core`
- **Context**: Comment moderation business logic (routing decisions, label schemas, text normalization, prompt formatting, PII masking, metrics computation) tends to become tightly coupled to UI frameworks or specific backend SDKs.
- **Decision**: All domain logic lives in `src/core` as pure TypeScript functions. `src/core` is forbidden from importing Firebase, React, Vite, or browser APIs (like `window`, `document`, or `localStorage`).
- **Consequences**:
  - *Pros*: 100% of domain logic is unit-testable in pure Node/Vitest in milliseconds without mocks or browser harnesses.
  - *Cons*: Adapters must be written in `src/ai` and `src/store` to translate domain inputs into SDK calls.

---

## ADR 002: All AI Inference Through `firebase/ai`
- **Context**: The Chrome Built-in AI Prompt API can be called directly via `window.ai` or `ai.languageModel`. However, Firebase AI Logic provides an abstraction layer supporting unified hybrid inference (`HybridParams`).
- **Decision**: All inference calls (both on-device and cloud) must go exclusively through `firebase/ai` (`getGenerativeModel` with `mode: PREFER_ON_DEVICE`, `ONLY_ON_DEVICE`, or `ONLY_IN_CLOUD`). Direct calls to `window.ai` or `LanguageModel` are strictly banned.
- **Consequences**:
  - *Pros*: Follows official Firebase AI Logic patterns; enables transparent fallback from on-device Gemma to cloud Gemini with a single SDK interface; respects Firebase App Check attestation.
  - *Cons*: Relies on `@firebase/ai@3.1.0` hybrid support.

---

## ADR 003: Concurrency = 1 Serial Queue Execution
- **Context**: The target benchmark hardware profile is a typical consumer laptop (Windows 11, Intel Core i5-1235U, 8 GB RAM). Local Gemma 4 Prompt API on CPU takes ~8 seconds per comment and consumes significant CPU cores and RAM during inference. Fanning out parallel on-device requests locks up the browser UI thread and risks memory exhaustion.
- **Decision**: The moderation queue processes items strictly one at a time (`concurrency = 1`).
- **Consequences**:
  - *Pros*: Browser UI remains completely smooth and interactive; CPU temperatures and memory consumption stay stable; predictable processing rates.
  - *Cons*: Batch processing 100 comments takes ~13 minutes on CPU alone (mitigated by cloud routing for larger workloads).

---

## ADR 004: Native Client IndexedDB Persistence with Auto-Recovery
- **Context**: Moderators should not lose their review queue when refreshing the page, closing a tab, or navigating away. However, Release A operates on the free Spark plan without server databases or user logins.
- **Decision**: Use browser IndexedDB (`mquen_local_db`) directly. When comments are loaded on application startup, any item left in `running` status (e.g. from a page crash or browser restart) is automatically rolled back to `queued`.
- **Consequences**:
  - *Pros*: Zero cloud database costs; instant local reads and writes; resilient to abrupt browser exits; no lost human moderation decisions.
  - *Cons*: Data is local to the specific browser profile.

---

## ADR 005: Dual Structured Enum Output Enforcement
- **Context**: Generative models frequently output verbose conversational pleasantries (e.g., *"Sure, here is your label: spam"*), markdown fences, or unexpected labels, causing parsing failures.
- **Decision**: Enforce constrained enum generation on both backends at the model configuration level:
  - Cloud Gemini: `responseMimeType: 'text/x.enum'` with `responseSchema: Schema.enumString({ enum: [...] })`.
  - On-Device Gemma: `promptOptions: { responseConstraint: { type: 'string', enum: [...] } }`.
- **Consequences**:
  - *Pros*: Achieved 100% parse success rate in benchmark; zero regex heuristic guessing required; prevents prompt injection from breaking output syntax.
  - *Cons*: Requires SDK and model support for structured output schemas.

---

## ADR 006: In-Browser Desktop Chrome Evaluation Harness (`/eval`)
- **Context**: Standard AI eval scripts run as headless Node.js CLI programs. However, Chrome's Prompt API CPU backend (`#gemma4-for-built-in-ai`) is an in-browser capability and cannot run inside Node.js.
- **Decision**: Build a developer-accessible in-browser evaluation harness at `/eval` using the exact same `src/ai` adapter used by the production queue. The harness evaluates `eval/comments.csv` directly in Chrome and generates downloadable `eval/RESULTS.md` markdown reports with 95% Wilson score confidence intervals.
- **Consequences**:
  - *Pros*: Tests the actual browser runtime and Chrome Prompt API under realistic conditions; reproduces exact judge environment; eliminates divergence between test scripts and real app behavior.
  - *Cons*: Evaluator must keep the browser tab open while the benchmark runs.

---

## ADR 007: Human-in-the-Loop Authority Boundary
- **Context**: Many AI moderation tools attempt autonomous content deletion, leading to false-positive censorship and community outrage.
- **Decision**: The AI model has zero autonomous authority. It provides categorized label suggestions and on-demand explanations only. A human moderator must physically click "Approve", "Remove", or "Relabel" for every decision.
- **Consequences**:
  - *Pros*: Prevents catastrophic automated bans; ensures complete moderator oversight; aligns with responsible AI principles.
  - *Cons*: Requires human attention for final decisions.
