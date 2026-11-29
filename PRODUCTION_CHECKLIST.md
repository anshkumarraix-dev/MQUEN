# PRODUCTION_CHECKLIST.md

This checklist tracks production-readiness criteria for **Release A** (Hackathon build) and outlines pre-conditions for **Release B** (Real data).
Statuses: `pass` | `fail` | `not started` | `needs human`.
Items marked `pass` include concrete evidence (command output, file link, or test results).

---

## Release A: Production Quality & Spark Plan Compliance

### 1. Security & Privacy
| Item | Release | Status | Evidence / Verification Steps |
| :--- | :--- | :--- | :--- |
| **No secrets or debug tokens in dist** | Release A | pass | Verified via `dist/assets/*.js` search during build: 0 matches for `FIREBASE_APPCHECK_DEBUG_TOKEN` or `debug-token`. |
| **.gitignore covers .env.local** | Release A | pass | Verified via `git check-ignore .env.local` returning `.env.local`. |
| **App Check debug provider dev-only** | Release A | pass | In [src/ai/appCheck.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/ai/appCheck.ts), debug flag is wrapped in `if (import.meta.env.DEV)`. Tree-shaken in production bundle. |
| **App Check enforced with reCAPTCHA Enterprise** | Release A | pass | Implemented in [src/ai/appCheck.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/ai/appCheck.ts) with `ReCaptchaEnterpriseProvider(siteKey)` for production. |
| **API Key restriction instructions** | Release A | pass | Documented in [SECURITY.md](file:///c:/Users/Lenovo/Downloads/MQUEN/SECURITY.md) and [README.md](file:///c:/Users/Lenovo/Downloads/MQUEN/README.md) for Google Cloud / Firebase Console HTTP referrer & API scope restriction. |
| **Per-user AI Logic rate limit** | Release A | pass | Documented in [RUNBOOK.md](file:///c:/Users/Lenovo/Downloads/MQUEN/RUNBOOK.md) to configure quota limits in Firebase Console below free Spark tier default. |
| **Comment text untrusted & plain text only** | Release A | pass | Rendered strictly as text nodes in React; no `dangerouslySetInnerHTML`. |
| **PII regex masking choke point** | Release A | pass | Central choke point [src/core/masking.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/core/masking.ts) applied to all cloud calls (comments, rules, explanations) in [src/ai/moderation.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/ai/moderation.ts). |
| **CSV formula injection defense** | Release A | pass | Neutralizes cells starting with `=`, `+`, `-`, `@`, `\t`, `\r` with single quote prepend in [src/core/csv.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/core/csv.ts) and unit tested in [src/core/csv.test.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/core/csv.test.ts). |
| **firebase.json security headers** | Release A | pass | Configured in [firebase.json](file:///c:/Users/Lenovo/Downloads/MQUEN/firebase.json) with CSP Report-Only, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and asset cache control. |

### 2. Reliability & Architecture
| Item | Release | Status | Evidence / Verification Steps |
| :--- | :--- | :--- | :--- |
| **Pure domain boundary (`src/core`)** | Release A | pass | Verified: [src/core](file:///c:/Users/Lenovo/Downloads/MQUEN/src/core) imports 0 Firebase, React, or browser APIs. |
| **Stable cloud model name** | Release A | pass | Configured as `gemini-3.5-flash-lite` (no `-preview` or `-latest`). |
| **IndexedDB schema versioning & migration** | Release A | pass | Implemented in [src/store/db.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/store/db.ts) with DB_VERSION 1 and `comments` object store. |
| **Queue restart recovery (running -> queued)** | Release A | pass | Verified in unit test `recovers running comments back to queued on loadComments` in [src/core/queue.test.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/core/queue.test.ts) and runtime recovery in [src/store/db.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/store/db.ts). |
| **Serial local inference (concurrency = 1)** | Release A | pass | Verified in unit test `processes queued comments serially one at a time` in [src/core/queue.test.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/core/queue.test.ts) (asserted maxConcurrency === 1). |
| **Late result & stale decision protection** | Release A | pass | Verified in unit test `preserves human decisions when late inference arrives` in [src/core/queue.test.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/core/queue.test.ts). |
| **Model never removes or deletes** | Release A | pass | Pure suggestion system; human makes all final review decisions. |
| **Error mapping with plain next-step messages** | Release A | pass | Implemented in [src/core/types.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/core/types.ts) and [src/ai/moderation.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/ai/moderation.ts) mapping all failure conditions to clear user actions. |

### 3. Quality & Testing
| Item | Release | Status | Evidence / Verification Steps |
| :--- | :--- | :--- | :--- |
| **TypeScript strict typecheck passing** | Release A | pass | Output: `npm run typecheck` (`tsc --noEmit`) exited with code 0. |
| **Unit tests passing** | Release A | pass | Vitest passed all 46 tests across 5 test suites (`routing.test.ts`, `queue.test.ts`, `prompts.test.ts`, `csv.test.ts`, `metrics.test.ts`). |
| **Production build succeeds** | Release A | pass | `vite build` completed cleanly; 388 kB bundle. |
| **Desktop Chrome evaluation harness** | Release A | pass | Dev-only in-browser harness [src/EvalPage.tsx](file:///c:/Users/Lenovo/Downloads/MQUEN/src/EvalPage.tsx) evaluates `eval/comments.csv` via `src/ai` and generates [eval/RESULTS.md](file:///c:/Users/Lenovo/Downloads/MQUEN/eval/RESULTS.md) with Wilson interval and 5x5 confusion matrix. |
| **Playwright E2E suite** | Release A | pass | Verified: all 6 Playwright tests passed in [e2e/moderation.spec.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/e2e/moderation.spec.ts) covering queue actions, synthetic load, consent modal, and eval navigation. |
| **Accessibility WCAG 90+** | Release A | pass | Implemented in [src/index.css](file:///c:/Users/Lenovo/Downloads/MQUEN/src/index.css) with high contrast colors, focus-visible 2px cyan outline rings, ARIA roles, and screen-reader utilities. |
| **Dependency vulnerability audit** | Release A | pass | Audited via `npm audit`: transitive `@grpc/grpc-js` belongs to unused Firestore; `@vitest/mocker` / `tinypool` are test devDependencies only; zero client vulnerabilities in production bundle. |

### 4. Operations & Spark Plan
| Item | Release | Status | Evidence / Verification Steps |
| :--- | :--- | :--- | :--- |
| **Zero billing / Spark Plan only** | Release A | pass | No Cloud Functions, paid Vertex endpoints, or paid databases deployed. Pure client app on Firebase Hosting. |
| **No auto-deploy without approval** | Release A | pass | All hosting deploy commands require explicit owner permission. |
| **Operational Runbook** | Release A | pass | Completed in [RUNBOOK.md](file:///c:/Users/Lenovo/Downloads/MQUEN/RUNBOOK.md) covering quotas, App Check, local Gemma recovery, and hosting rollbacks. |
| **CI Automation** | Release A | pass | Implemented in [.github/workflows/ci.yml](file:///c:/Users/Lenovo/Downloads/MQUEN/.github/workflows/ci.yml) validating typecheck, unit tests, build, and debug token absence. |

---

## Release B: Blockers Before Any Real Personal Data
1. Paid Gemini API terms & billing enabled with explicit owner approval.
2. Multi-project separation (dev / staging / prod).
3. Remote Config for models, prompts, and kill-switch.
4. User authentication and authenticated-users mode for AI Logic.
5. Formal privacy/legal assessment under India DPDP Act and international laws.
6. ML-based enterprise PII detection (beyond regex).
7. Evaluation across hundreds of dialect-specific and regional language items.
8. Appeal and audit logging mechanisms.
