# PRODUCTION_CHECKLIST.md

This checklist tracks production-readiness criteria for **Release A** (Hackathon build) and outlines pre-conditions for **Release B** (Real data).
Statuses: `pass` | `fail` | `not started` | `needs human`.
Items marked `pass` include concrete evidence (command output, file link, or test results produced during verification).

---

## Release A: Production Quality & Spark Plan Compliance

### 1. Security & Privacy
| Item | Release | Status | Evidence / Verification Steps |
| :--- | :--- | :--- | :--- |
| **No secrets or debug tokens in dist** | Release A | pass | Verified in `dist/assets/*.js`. Client bundle contains public Firebase web configuration identifiers (`apiKey`, `appId`, `projectId`) required for browser SDK initialization per Firebase docs; zero service account keys, admin secrets, or development debug tokens are compiled into `dist`. |
| **.gitignore covers .env.local** | Release A | pass | Verified via `git check-ignore .env.local` returning `.env.local`. |
| **App Check debug provider dev-only** | Release A | pass | In [src/ai/appCheck.ts](src/ai/appCheck.ts), `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN` handling is strictly gated behind `import.meta.env.DEV` and uses `ReCaptchaEnterpriseProvider` with zero placeholder tokens; production builds compile debug handling out (`dist/assets/*.js` verified). |
| **App Check enforced with reCAPTCHA Enterprise** | Release A | needs human | Client code implements `ReCaptchaEnterpriseProvider(siteKey)` in [src/ai/appCheck.ts](src/ai/appCheck.ts). Enforcing App Check on Firebase AI Logic / Vertex API requires a human operator to click "Enforce" in the Firebase Console (App Check tab). |
| **API Key restriction instructions** | Release A | needs human | Documented in [SECURITY.md](SECURITY.md) and [RUNBOOK.md](RUNBOOK.md). Restricting the browser API key by HTTP referrer (`mquen-ark10e07.web.app/*`, `localhost:*`) and restricting API scope to Firebase AI Logic requires a human operator in Google Cloud Console. |
| **Per-user AI Logic rate limit** | Release A | needs human | Documented in [RUNBOOK.md](RUNBOOK.md). Configuring rate quotas below Spark tier defaults requires a human operator in Google Cloud / Firebase Console. |
| **Comment text untrusted & plain text only** | Release A | pass | Verified: all comment text is rendered strictly as plain text nodes in React; zero instances of `dangerouslySetInnerHTML`. |
| **PII regex masking choke point** | Release A | pass | Fail-closed central choke point [src/core/masking.ts](src/core/masking.ts) applied to all cloud payloads (`comments`, `rules`, `explanations`). Note: regex masking is defense-in-depth with documented free-text limits. |
| **CSV formula injection defense** | Release A | pass | Neutralizes cells starting (even after leading spaces) with `=`, `+`, `-`, `@`, `\t`, `\r` in [src/core/csv.ts](src/core/csv.ts); verified in [src/core/csv.test.ts](src/core/csv.test.ts) (10/10 passed). |
| **firebase.json security headers** | Release A | pass | Configured in [firebase.json](firebase.json) with enforcing `Content-Security-Policy` (no `'unsafe-eval'`), `Strict-Transport-Security`, `Cross-Origin-Opener-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, and `Permissions-Policy`. |

### 2. Reliability & Architecture
| Item | Release | Status | Evidence / Verification Steps |
| :--- | :--- | :--- | :--- |
| **Pure domain boundary (`src/core`)** | Release A | pass | Verified: [src/core](src/core) imports 0 Firebase, React, or browser DOM APIs. Contains pure TypeScript logic only. |
| **Stable cloud model name** | Release A | pass | Configured as `gemini-3.5-flash-lite` (no `-preview` or unstable alias) in [src/ai/moderation.ts](src/ai/moderation.ts). |
| **IndexedDB schema versioning & migration** | Release A | pass | Implemented in [src/store/db.ts](src/store/db.ts) with versioned `mquen_local_db` and automatic upgrade handling. |
| **Queue restart recovery (running -> queued)** | Release A | pass | Verified in unit test `recovers running comments back to queued on loadComments` in [src/core/queue.test.ts](src/core/queue.test.ts). |
| **Serial local inference (concurrency = 1)** | Release A | pass | Verified in unit test `processes queued comments serially one at a time` in [src/core/queue.test.ts](src/core/queue.test.ts) asserting maxConcurrency === 1. |
| **Late result & stale decision protection** | Release A | pass | Verified in unit tests: `mergeCommentFields` preserves human decisions when late inference returns, and explanations never overwrite moderation status in [src/core/queue.test.ts](src/core/queue.test.ts). |
| **Model never removes or deletes** | Release A | pass | Model outputs suggested labels only. A human moderator makes 100% of final moderation decisions (Approve, Remove, or Relabel). |
| **Error mapping with plain next-step messages** | Release A | pass | Verified in [src/core/errors.test.ts](src/core/errors.test.ts) (7/7 passed). Maps error conditions (`app_check_failed`, `cloud_config`, `cloud_unavailable`, `device_unavailable`, `context_overflow`, `quota`, `offline`, `timeout`, `invalid_output`, `unknown`) to plain human messages and actionable next steps. |
| **Rule Rehearsal on-device isolation** | Release A | pass | Verified in [src/core/rehearsal.test.ts](src/core/rehearsal.test.ts) (8/8 passed) and [e2e/rule-rehearsal-and-privacy.spec.ts](e2e/rule-rehearsal-and-privacy.spec.ts). Replays draft rules against local approved/removed decisions on-device with cloud consent forced to `false`. |

### 3. Quality & Testing
| Item | Release | Status | Evidence / Verification Steps |
| :--- | :--- | :--- | :--- |
| **TypeScript strict typecheck passing** | Release A | pass | Output: `npm run typecheck` (`tsc --noEmit`) exited with code 0 (0 errors). |
| **Unit tests passing** | Release A | pass | Vitest passed 96/96 tests across 10 test suites (`routing`, `queue`, `prompts`, `csv`, `metrics`, `masking`, `errors`, `rehearsal`, `storage`, `ai/moderation`). |
| **Production build succeeds** | Release A | pass | `npm run build` (`tsc && vite build`) exited 0 producing production client assets in `dist/`. |
| **Desktop Chrome evaluation harness** | Release A | pass | In-browser harness [src/EvalPage.tsx](src/EvalPage.tsx) evaluates 90-item split-isolated `eval/comments.csv` with per-source (`on_device` vs `in_cloud`) breakdown and Wilson score intervals. Live PC benchmark awaits Chrome 158+ execution. |
| **Playwright E2E suite** | Release A | needs human | Static guardrail `R3: src/core has zero...` passes (`1/1`); full headless browser tests require Playwright Chromium (`npx playwright install chromium`) in CI/operator environment. |
| **Accessibility WCAG 90+** | Release A | needs human | Focus-visible outline rings, keyboard triage shortcuts (`A`, `R`, `E`, `J`, `K`), and ARIA dialog semantics implemented. Full automated Lighthouse audit (90+) requires a human operator to run Chrome DevTools Lighthouse audit against production build. |
| **Dependency vulnerability audit** | Release A | pass | `npm audit` reports 0 vulnerabilities across 270 packages after upgrading `vite` (`6.4.6`), `vitest` (`5.1.2`), and adding `@grpc/grpc-js` (`>=1.14.0` -> `1.14.7`) override. |

### 4. Operations & Spark Plan
| Item | Release | Status | Evidence / Verification Steps |
| :--- | :--- | :--- | :--- |
| **Zero billing / Spark Plan only** | Release A | pass | No Cloud Functions, paid Vertex endpoints, or paid databases deployed. Pure client SPA on Firebase Hosting. |
| **No auto-deploy without approval** | Release A | pass | Deploys require explicit human invocation (`firebase deploy --only hosting`). |
| **Operational Runbook** | Release A | pass | Documented in [RUNBOOK.md](RUNBOOK.md) covering quotas, App Check, local Gemma recovery, and hosting rollbacks. |
| **CI Automation** | Release A | pass | Implemented in [.github/workflows/ci.yml](.github/workflows/ci.yml) validating typecheck, unit tests, and production build checks. |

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
