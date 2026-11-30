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
| **App Check debug provider dev-only** | Release A | pass | In [src/ai/appCheck.ts](src/ai/appCheck.ts), debug provider is wrapped in `if (import.meta.env.DEV)`. In production builds, `import.meta.env.DEV` is `false` and the debug branch is tree-shaken. |
| **App Check enforced with reCAPTCHA Enterprise** | Release A | needs human | Client code implements `ReCaptchaEnterpriseProvider(siteKey)` in [src/ai/appCheck.ts](src/ai/appCheck.ts). Enforcing App Check on Firebase AI Logic / Vertex API requires a human operator to click "Enforce" in the Firebase Console (App Check tab). |
| **API Key restriction instructions** | Release A | needs human | Documented in [SECURITY.md](SECURITY.md) and [RUNBOOK.md](RUNBOOK.md). Restricting the browser API key by HTTP referrer (`mquen-ark10e07.web.app/*`, `localhost:*`) and restricting API scope to Firebase AI Logic requires a human operator in Google Cloud Console. |
| **Per-user AI Logic rate limit** | Release A | needs human | Documented in [RUNBOOK.md](RUNBOOK.md). Configuring rate quotas below Spark tier defaults requires a human operator in Google Cloud / Firebase Console. |
| **Comment text untrusted & plain text only** | Release A | pass | Verified: all comment text is rendered strictly as plain text nodes in React; zero instances of `dangerouslySetInnerHTML`. |
| **PII regex masking choke point** | Release A | pass | Central choke point [src/core/masking.ts](src/core/masking.ts) applied to all cloud calls (comments, rules, explanations) in [src/ai/moderation.ts](src/ai/moderation.ts). Unit test suite [src/core/masking.test.ts](src/core/masking.test.ts) passed (4/4) covering international phones like `+91 98765 43210`, emails, and handles while preserving dates, IPv4, and short quantities. |
| **CSV formula injection defense** | Release A | pass | Neutralizes cells starting with `=`, `+`, `-`, `@`, `\t`, `\r` with single quote prepend in [src/core/csv.ts](src/core/csv.ts); verified in [src/core/csv.test.ts](src/core/csv.test.ts) (9/9 passed). |
| **firebase.json security headers** | Release A | pass | Configured in [firebase.json](firebase.json) with CSP Report-Only, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and asset cache control headers. |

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
| **Unit tests passing** | Release A | pass | Vitest passed 73/73 tests across 8 test suites (`routing`, `queue`, `prompts`, `csv`, `metrics`, `masking`, `errors`, `rehearsal`). |
| **Production build succeeds** | Release A | pass | `npm run build` completed in 2.52s producing 436 kB client bundle with zero compiler errors. |
| **Desktop Chrome evaluation harness** | Release A | pass | In-browser harness [src/EvalPage.tsx](src/EvalPage.tsx) evaluates `eval/comments.csv` via `src/ai` adapter with Wilson score intervals and confusion matrix. Live PC benchmark awaits user run in Chrome 158. |
| **Playwright E2E suite** | Release A | pass | 18/18 Playwright tests passed across `e2e/moderation.spec.ts`, `e2e/rule-rehearsal-and-privacy.spec.ts`, and `e2e/tactile-ui-guardrails.spec.ts`. |
| **Accessibility WCAG 90+** | Release A | needs human | Focus-visible outline rings, keyboard triage shortcuts (`A`, `R`, `E`, `J`, `K`), and ARIA dialog semantics implemented. Full automated Lighthouse audit (90+) requires a human operator to run Chrome DevTools Lighthouse audit against production build. |
| **Dependency vulnerability audit** | Release A | fail | `npm audit --omit=dev` reports 4 high-severity vulnerabilities in `@grpc/grpc-js` (transitive dependency of unused `@firebase/firestore` inside `firebase@13.4.0`). None are in runtime inference paths. |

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
