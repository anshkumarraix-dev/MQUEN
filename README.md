# MQuen Local: In-Browser Hybrid Comment Moderation

[![CI](https://github.com/anshkumarraix-dev/MQUEN/actions/workflows/ci.yml/badge.svg)](https://github.com/anshkumarraix-dev/MQUEN/actions)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Firebase](https://img.shields.io/badge/Firebase-AI%20Logic-orange.svg)](https://firebase.google.com/docs/ai-logic)
[![Built-in AI](https://img.shields.io/badge/Chrome-Built--in%20AI%20(Gemma%204)-4285F4.svg)](https://developer.chrome.com/docs/ai/built-in)

> **#BuildHybridAI 2026 Hackathon Project (Web / Chrome Track)**  
> **Live Web Demo**: [https://mquen-ark10e07.web.app](https://mquen-ark10e07.web.app)  
> MQuen Local is an in-browser hybrid comment moderation queue. It evaluates short English-script comments directly on-device using Chrome's built-in **Gemma 4** model via the Prompt API CPU backend, routes complex or non-Latin text to Google's cloud **Gemini 3.5 Flash Lite** model via **Firebase AI Logic**, and guarantees that **a human moderator makes 100% of final moderation decisions**.

---

## 1. Problem & Solution

Volunteer moderators of small web communities, independent creator spaces, and open forums face constant friction:
1. **Manual Fatigue**: Reviewing hundreds of low-quality spam messages and insults by hand causes burnout.
2. **Cost & Infrastructure Barriers**: Traditional cloud moderation APIs incur high per-token billing, complex server architectures, and cold starts.
3. **Privacy Concerns**: Sending every community message to third-party cloud servers can leak private identifiers.

**MQuen Local solves this with a privacy-first, zero-cost architecture:**
- **Local-First On-Device AI**: Free, instant, private classification for eligible comments using Chrome's built-in Gemma 4 on the user's CPU.
- **Selective Cloud Fallback**: Uses Firebase AI Logic (`gemini-3.5-flash-lite`) under the free Firebase Spark plan tier only when eligible comments need disambiguation or non-Latin text requires deeper semantic analysis.
- **Strict Privacy Controls**: Cloud consent is strictly opt-in and revocable at any time. PII regex masking scrubs emails, international phone numbers, and handles before anything leaves the browser.
- **Human In The Loop**: The model **never deletes or approves content autonomously**. It only provides categorized label suggestions and on-demand concise explanations.

---

## 2. Hybrid Architecture

```mermaid
flowchart TD
    subgraph Browser["Client Browser (Desktop Chrome 158+)"]
        UI["Moderation Queue UI (React + Vite)"]
        IDB[("IndexedDB (mquen_local_db)")]
        Core["Pure Domain Layer (src/core)"]
        AI["AI Adapter (src/ai)"]
        
        UI <--> IDB
        UI <--> Core
        Core --> AI
    end

    subgraph Decision["Pure Routing Matrix (5 Rows)"]
        R1["Devanagari or >1000 chars & Consented?"]
        R2["Devanagari or >1000 chars & No Consent?"]
        R3["Eligible & Consented?"]
        R4["Eligible & No Consent?"]
        R5["Invalid / Unsure On-Device?"]
    end

    subgraph Inference["Inference Backends (firebase/ai)"]
        DeviceModel["Local Gemma 4 (CPU Prompt API)\nMode: PREFER_ON_DEVICE / ONLY_ON_DEVICE\nLatency: ~8s"]
        CloudModel["Cloud Gemini 3.5 Flash Lite\nMode: ONLY_IN_CLOUD\nSpark Tier"]
    end

    Core --> Decision
    Decision -->|Row 1| CloudModel
    Decision -->|Row 2| WaitManual["Wait if offline / Manual Review"]
    Decision -->|Row 3| DeviceModel
    Decision -->|Row 4| DeviceModel
    DeviceModel -->|Row 5: Fallback if Allowed| CloudModel

    DeviceModel --> Suggestion["Suggestion Label (ok, spam, insult, rule_break, unsure)"]
    CloudModel --> Suggestion
    Suggestion --> Human["Human Moderator (Approve / Remove / Relabel)"]
```

### Architectural Boundaries
- `src/core`: Zero Firebase, React, or browser imports. Pure TypeScript containing routing logic, PII masking, system prompts, error mappings, formula injection sanitization, queue algorithms, rule rehearsal, and Wilson score metrics.
- `src/ai`: The single adapter interacting with `firebase/ai`. Integrates Firebase AI Logic, App Check, and model parameter configuration with strict consent guarding.
- `src/store`: Native IndexedDB persistent store with automatic restart recovery (`running` $\rightarrow$ `queued`).
- `src/components` & `src/App.tsx`: Tactile React interface with accessible dialogs (`RuleRehearsalModal`, `AddCommentsModal`, `CloudConsentModal`), queue filters, ink ripples, and keyboard triage shortcuts (`A` / `R` / `E` / `J` / `K`).

### Rule Rehearsal (Simulate Before Enforcing)
Inspired by research on community rule moderation sandboxes (e.g., ModSandbox, EDICT), MQuen Local provides **Rule Rehearsal**:
- **Zero Cloud Leak**: Rehearsal simulates draft rules against past moderation decisions strictly on-device using local Gemma 4 (`only_device` mode with consent explicitly locked to `false`). Zero text ever leaves the machine.
- **Empirical Impact Assessment**: Calculates predicted approvals, predicted removals, and flagged violations against the moderator's actual historical decisions (`approved` vs. `removed`).
- **Moderator Agency**: Prevents unintended over-moderation and community friction before draft rules are published. Tested on an Intel Core i5-1235U with 8 GB RAM on Windows 11 with Chrome 158+ Prompt API flags.

### Firebase App Check Disclosure
Firebase App Check (via reCAPTCHA Enterprise) initializes with the Firebase App to protect backend resources. The reCAPTCHA script contacts Google servers for browser attestation on page load even when Cloud Consent is toggled OFF. **Crucially, zero comment text, moderation payloads, or user inputs are ever sent during App Check attestation.** All comment classification and explanation requests strictly enforce the user's explicit Cloud Consent switch before initiating any network request to Google Cloud endpoints.

---

## 3. Step-by-Step Judge Testing Instructions

### Hardware Profile Tested
- **OS**: Windows 11 / Linux / macOS
- **CPU**: Intel Core i5-1235U (10 cores) or equivalent
- **RAM**: 8 GB RAM (runs with concurrency = 1 serial queue runner without freezing UI)
- **Browser**: Google Chrome 158+ with Prompt API flags enabled

### Step 3.1: Enable Chrome Built-in AI Flags
1. Open Google Chrome (v158 or later).
2. Navigate to `chrome://flags/#gemma4-for-built-in-ai`.
3. Set the flag to **Enabled**.
4. Navigate to `chrome://flags/#prompt-api-for-gemini-nano`.
5. Set to **Enabled**.
6. Relaunch Chrome.

### Step 3.2: Clone & Launch Application
```bash
# Clone the repository
git clone https://github.com/anshkumarraix-dev/MQUEN.git
cd MQUEN

# Install dependencies
npm install

# Setup environment variables
cp .env.example .env.local
# Edit .env.local and fill in your Firebase project credentials.
#
# VITE_FIREBASE_APPCHECK_DEBUG_TOKEN is optional (local dev only).
# Leave it empty for production. If you need App Check to pass locally
# without a reCAPTCHA interaction, register a debug token in Firebase Console
# (App Check → Apps → Manage debug tokens) and paste it here.
# Never commit a real value to source control.

# Launch development server
npm run dev
```
Open [http://localhost:5173](http://localhost:5173) in your Chrome browser.

### Step 3.3: Interactive Moderation Walkthrough
1. **Load Test Dataset**: Click **"+ Load 20 Synthetic Samples"** in the top action bar. The queue immediately populates with 20 mild synthetic test comments spanning all 5 moderation categories.
2. **Add or Import Comments**: Click **"+ Add / Import Comments"** to paste custom text lines or upload a `.txt` or `.csv` file.
3. **Serial Processing**: Notice the queue executes serially (1 at a time). An active progress bar displays queue progress ({completed}/{total}, percentage) and estimated time remaining (ETA).
4. **Review Suggestions**: Comments receive suggested labels (`ok`, `spam`, `insult`, `rule_break`, `unsure`) along with latency and inference source tags (`on_device` or `in_cloud`).
5. **Actionable Error Details**: If a cloud call fails or a browser lacks local model support, cards display the exact error code, reason, and actionable next steps.
6. **On-Demand Explanation**: Click **"💬 Explain"** on any processed comment to generate an on-demand, under-25-word rationale. Explanations persist across human decisions.
7. **Human Decisions**: Click **"✓ Approve"**, **"✕ Remove"**, or choose a new category from the dropdown to relabel.
8. **Cloud Consent**: Click the **"Cloud Consent"** indicator in the header to review and toggle cloud consent (requires agreeing to Google free-tier review, synthetic data only, and non-EEA location).
9. **Export CSV**: Click **"📥 Export CSV"** to generate an injection-safe CSV file containing all comments, routes, model suggestions, and human decisions.

### Step 3.4: In-Browser Evaluation Benchmark (`/eval`)
1. Click **"🔬 Eval Benchmark (/eval)"** in the top header (or navigate directly to [http://localhost:5173/eval](http://localhost:5173/eval)).
2. Select **Dataset Split**: `Test Split (Held-out Benchmark: 30 comments)` or `All (60 comments)`.
3. Select **Inference Mode**: `PREFER_ON_DEVICE (Hybrid Gemma + Cloud)`.
4. Click **"▶ Run Benchmark"**.
5. Once complete, click **"📥 Download RESULTS.md"** to download the live evaluation report with precision, recall, confusion matrix, and 95% Wilson score confidence intervals.

---

## 4. Firebase AI Logic Integration Details

All AI inference is conducted strictly via the official `@firebase/ai` SDK (`firebase@13.4.0` / `@firebase/ai@3.1.0`).

### Exact Code File Map
| File | Responsibility |
| :--- | :--- |
| [src/ai/config.ts](src/ai/config.ts) | Reads environment variables from `.env.local` and validates Firebase credentials. |
| [src/ai/appCheck.ts](src/ai/appCheck.ts) | Manages App Check with `ReCaptchaEnterpriseProvider` for production. |
| [src/ai/moderation.ts](src/ai/moderation.ts) | Instantiates `getAI(app, { backend: new GoogleAIBackend() })` and configures `getGenerativeModel(ai, HybridParams)` with strict JSON enum schemas and consent guarding. |

### Dual Enum Schema Enforcement
To guarantee zero parsing errors and prevent prompt injection from producing unparseable output:
- **Cloud Model (`gemini-3.5-flash-lite`)**:
  ```ts
  inCloudParams: {
    model: 'gemini-3.5-flash-lite',
    systemInstruction: buildSystemPrompt(rules),
    generationConfig: {
      responseMimeType: 'text/x.enum',
      responseSchema: Schema.enumString({
        enum: ['ok', 'spam', 'insult', 'rule_break', 'unsure']
      })
    }
  }
  ```
- **On-Device Model (Chrome Gemma 4)**:
  ```ts
  onDeviceParams: {
    createOptions: {
      expectedInputs: [{ type: 'text', languages: ['en'] }],
      expectedOutputs: [{ type: 'text', languages: ['en'] }]
    },
    promptOptions: {
      responseConstraint: {
        type: 'string',
        enum: ['ok', 'spam', 'insult', 'rule_break', 'unsure']
      }
    }
  }
  ```

---

## 5. Benchmark Protocol & Evaluation Harness

The evaluation suite includes **60 synthetic comments** in [eval/comments.csv](eval/comments.csv):
- **30 Calibration Tune Comments**: Used for prompt tuning and rule calibration.
- **30 Held-Out Test Comments**: Fixed evaluation benchmark covering all 5 classes under 4 active community rules.

Because on-device Chrome Built-in AI execution depends on local browser capabilities, benchmark results are generated live via the in-browser harness at `/eval`. Full protocol details are documented in [eval/RESULTS.md](eval/RESULTS.md).

---

## 6. Disclosures & Hackathon Scope

### AI Assistance Disclosure
In accordance with contest submission rules, this project utilized AI development assistance:
- **Google Antigravity IDE**: AI-assisted development workspace used for orchestration and execution.
- **Google Gemini 3.8 Flash**: Primary model used for code implementation, test writing, refactoring, and lint/typecheck resolution.
- **Anthropic Claude (Opus & Sonnet)**: Secondary models consulted for architectural planning, security threat modeling, edge case analysis, and adversarial review.

### What Was Built During the Contest
The entire application was designed, engineered, and verified during the #BuildHybridAI 2026 hackathon:
- The pure domain moderation and routing engine (`src/core`).
- The Firebase AI Logic hybrid integration adapter (`src/ai`).
- The single-worker serial queue runner with IndexedDB persistence and recovery (`src/store`).
- The in-browser Chrome evaluation harness and metrics calculation engine (`/eval`).
- All unit, integration, and Playwright end-to-end test suites.

### Installed Agent Skills Disclosure
The `.agents/` directory contains 93 reference skill documents (from the Firebase and Antigravity ecosystems) used by AI coding agents to reference official Firebase SDK patterns and execute the project's in-browser evaluation benchmark (`.agents/skills/modqueue-eval`). These are documentation and agent instruction assets, not runtime application code.

---

## 7. Hard Rules & Operational Guardrails

This project strictly adheres to the governance rules defined in [AGENTS.md](AGENTS.md):
1. **All inference through `firebase/ai`**: No direct calls to `window.ai` or `LanguageModel`.
2. **Untrusted Data Isolation**: All comment text is rendered strictly as plain text (zero `dangerouslySetInnerHTML`).
3. **No Autonomous Actions**: The model never removes or approves content. A human moderator clicks every action.
4. **Spark Plan Only**: Operates strictly within the free Firebase Spark plan tier. No paid Cloud Functions, no paid databases, and no billing requirements.
5. **Zero Secrets in Git**: `.env.local` is git-ignored; no API keys, service accounts, or debug tokens exist in repository history or compiled assets (`dist`).
6. **Synthetic Data Only**: All benchmarks, unit tests, and demonstrations utilize strictly synthetic comments.

---

## 8. Verification & Test Suite

Verify all system invariants locally:
```bash
# 1. Strict TypeScript typechecking
npm run typecheck

# 2. Comprehensive unit test suite
npm test

# 3. Playwright E2E browser tests
npx playwright test

# 4. Production build & bundle size check
npm run build
```

---

## 9. Submission Deliverables
- **Documentation**: [README.md](README.md), [PRIVACY.md](PRIVACY.md), [SECURITY.md](SECURITY.md), [DECISIONS.md](DECISIONS.md), [RUNBOOK.md](RUNBOOK.md).
- **Verification Records**: [PRODUCTION_CHECKLIST.md](PRODUCTION_CHECKLIST.md).
- **Benchmark Artifacts**: [eval/comments.csv](eval/comments.csv), [eval/rules.txt](eval/rules.txt), [eval/RESULTS.md](eval/RESULTS.md).
- **Video Walkthrough**: [video_script.md](video_script.md) (<3 minutes).
- **License**: Apache-2.0 ([LICENSE](LICENSE)).
