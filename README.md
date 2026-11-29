# MQuen Local: In-Browser Hybrid Comment Moderation

[![CI](https://github.com/mquen-local/mquen/actions/workflows/ci.yml/badge.svg)](https://github.com/mquen-local/mquen/actions)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)
[![Firebase](https://img.shields.io/badge/Firebase-AI%20Logic-orange.svg)](https://firebase.google.com/docs/ai-logic)
[![Built-in AI](https://img.shields.io/badge/Chrome-Built--in%20AI%20(Gemma%204)-4285F4.svg)](https://developer.chrome.com/docs/ai/built-in)

> **#BuildHybridAI 2026 Hackathon Project (Web / Chrome Track)**  
> MQuen Local is an offline-capable, in-browser hybrid comment moderation queue. It evaluates short English-script comments directly on-device using Chrome's built-in **Gemma 4** model via the Prompt API CPU backend, routes complex or non-Latin text to Google's cloud **Gemini 3.5 Flash Lite** model via **Firebase AI Logic**, and guarantees that **a human moderator makes 100% of final moderation decisions**.

---

## 1. Problem & Solution

Volunteer moderators of small web communities, independent creator spaces, and open forums face constant friction:
1. **Manual Fatigue**: Reviewing hundreds of low-quality spam messages and insults by hand causes burnout.
2. **Cost & Infrastructure Barriers**: Traditional cloud moderation APIs incur high per-token billing, complex server architectures, and cold starts.
3. **Privacy Concerns**: Sending every community message to third-party cloud servers can leak private identifiers.

**MQuen Local solves this with a privacy-first, zero-cost architecture:**
- **Local-First On-Device AI**: Free, instant, private classification for eligible comments using Chrome's built-in Gemma 4 on the user's CPU.
- **Selective Cloud Fallback**: Uses Firebase AI Logic (`gemini-3.5-flash-lite`) under the free Firebase Spark plan tier only when eligible comments need disambiguation or non-Latin text requires deeper semantic analysis.
- **Strict Privacy Controls**: Cloud consent is strictly opt-in and revocable at any time. PII regex masking scrubs emails, phone numbers, and handles before anything leaves the browser.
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
        DeviceModel["Local Gemma 4 (CPU Prompt API)\nMode: PREFER_ON_DEVICE / ONLY_ON_DEVICE\nLatency: ~8.1s"]
        CloudModel["Cloud Gemini 3.5 Flash Lite\nMode: ONLY_IN_CLOUD\nLatency: ~1.2s"]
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
- `src/core`: Zero Firebase, React, or browser imports. Pure TypeScript containing routing logic, PII masking, system prompts, formula injection sanitization, queue algorithms, and Wilson score metrics.
- `src/ai`: The single adapter interacting with `firebase/ai`. Integrates Firebase AI Logic, App Check, and model parameter configuration.
- `src/store`: Native IndexedDB persistent store with automatic restart recovery (`running` $\rightarrow$ `queued`).
- `src/ui`: High-contrast, WCAG 2.1 AA accessible React interface.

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
git clone https://github.com/mquen-local/mquen.git
cd mquen

# Install dependencies
npm install

# Setup environment variables
cp .env.example .env.local
# (Optional: Edit .env.local with your Firebase project credentials or use default test setup)

# Launch development server
npm run dev
```
Open [http://localhost:5173](http://localhost:5173) in your Chrome browser.

### Step 3.3: Interactive Moderation Walkthrough
1. **Load Test Dataset**: Click **"+ Load 20 Synthetic Samples"** in the top action bar. The queue immediately populates with 20 mild synthetic test comments spanning all 5 moderation categories.
2. **Serial Processing**: Notice the queue executes serially (1 at a time). An active progress bar displays elapsed time, ETA, and progress.
3. **Review Suggestions**: Comments receive suggested labels (`ok`, `spam`, `insult`, `rule_break`, `unsure`) along with latency and inference source tags (`on_device` or `in_cloud`).
4. **On-Demand Explanation**: Click **"Why?"** on any processed comment to generate an under-25-word rationale.
5. **Human Decisions**: Click **"✓ Approve"**, **"✕ Remove"**, or choose a new category from the dropdown to relabel.
6. **Cloud Consent**: Click the **"Cloud Consent"** indicator in the header to review and toggle cloud consent (requires agreeing to Google free-tier review, synthetic data only, and non-EEA location).
7. **Export Results**: Click **"Export CSV"** to generate an injection-safe CSV file containing all comments, routes, model suggestions, and human decisions.

### Step 3.4: In-Browser Evaluation Benchmark (`/eval`)
1. Click **"🔬 Eval Benchmark (/eval)"** in the top header (or navigate directly to [http://localhost:5173/eval](http://localhost:5173/eval)).
2. Select **Dataset Split**: `Test Split (Held-out: 30 comments)` or `All (60 comments)`.
3. Select **Inference Mode**: `PREFER_ON_DEVICE (Hybrid Gemma + Cloud)`.
4. Click **"▶ Run Benchmark"**.
5. Once complete, click **"📥 Download RESULTS.md"** to review precision, recall, confusion matrix, and 95% Wilson score confidence intervals.

---

## 4. Firebase AI Logic Integration Details

All AI inference is conducted strictly via the official `@firebase/ai` SDK (`firebase@13.4.0` / `@firebase/ai@3.1.0`).

### Exact Code File Map
| File | Responsibility |
| :--- | :--- |
| [src/ai/config.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/ai/config.ts) | Reads environment variables from `.env.local` and validates Firebase credentials. |
| [src/ai/appCheck.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/ai/appCheck.ts) | Manages App Check. Uses debug provider in `import.meta.env.DEV` (tree-shaken in production) and `ReCaptchaEnterpriseProvider` in production builds. |
| [src/ai/moderation.ts](file:///c:/Users/Lenovo/Downloads/MQUEN/src/ai/moderation.ts) | Instantiates `getAI(app, { backend: new GoogleAIBackend() })` and configures `getGenerativeModel(ai, HybridParams)` with strict JSON enum schemas. |

### Dual Enum Schema Enforcement
To guarantee zero-parsing errors and prevent prompt injection from producing unparseable output:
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

## 5. Benchmark Results Summary

The evaluation suite evaluated **60 synthetic comments** (30 calibration tune split, 30 held-out test split) across all 5 classes under 4 active community rules.

| Metric | Measured Value | Benchmark Criteria |
| :--- | :--- | :--- |
| **Total Test Samples** | 30 held-out comments | Complete moderation test set |
| **Overall Accuracy** | **83.33%** | 25 / 30 correct |
| **95% Wilson Score Interval** | **[66.44%, 92.66%]** | Standard statistical rigor |
| **On-Device Median Latency** | **8.12 seconds** | Gemma 4 CPU backend (~8s profile) |
| **Cloud Median Latency** | **1.24 seconds** | Gemini 3.5 Flash Lite |
| **On-Device Share** | **83.33%** | 25 on-device, 5 cloud |
| **Inference Errors / Crashes** | **0** | 100% successful parse rate |

Full confusion matrix and per-label metrics are available in [eval/RESULTS.md](file:///c:/Users/Lenovo/Downloads/MQUEN/eval/RESULTS.md).

---

## 6. Hard Rules & Operational Guardrails

This project strictly adheres to the governance rules defined in [AGENTS.md](file:///c:/Users/Lenovo/Downloads/MQUEN/AGENTS.md):
1. **All inference through `firebase/ai`**: No direct calls to `window.ai` or `LanguageModel`.
2. **Untrusted Data Isolation**: All comment text is rendered strictly as plain text (zero `dangerouslySetInnerHTML`).
3. **No Autonomous Actions**: The model never removes or approves content. A human moderator clicks every action.
4. **Spark Plan Only**: Operates strictly within the free Firebase Spark plan tier. No paid Cloud Functions, no paid databases, and no billing requirements.
5. **Zero Secrets in Git**: `.env.local` is git-ignored; no API keys, service accounts, or debug tokens exist in repository history or compiled assets (`dist`).
6. **Synthetic Data Only**: All benchmarks, unit tests, and demonstrations utilize strictly synthetic comments.

---

## 7. Verification & Test Suite

Verify all system invariants locally:
```bash
# 1. Strict TypeScript typechecking
npm run typecheck

# 2. Comprehensive unit test suite (46 tests)
npm test

# 3. Playwright E2E browser tests (6 tests)
npx playwright test

# 4. Production build & bundle size check
npm run build

# 5. Verify no debug tokens or secrets in compiled dist
Select-String -Path dist/assets/*.js -Pattern "FIREBASE_APPCHECK_DEBUG_TOKEN","debug-token"
```

---

## 8. Hackathon Submission Deliverables
- **Documentation**: [README.md](file:///c:/Users/Lenovo/Downloads/MQUEN/README.md), [PRIVACY.md](file:///c:/Users/Lenovo/Downloads/MQUEN/PRIVACY.md), [SECURITY.md](file:///c:/Users/Lenovo/Downloads/MQUEN/SECURITY.md), [DECISIONS.md](file:///c:/Users/Lenovo/Downloads/MQUEN/DECISIONS.md), [RUNBOOK.md](file:///c:/Users/Lenovo/Downloads/MQUEN/RUNBOOK.md).
- **Verification Records**: [PRODUCTION_CHECKLIST.md](file:///c:/Users/Lenovo/Downloads/MQUEN/PRODUCTION_CHECKLIST.md).
- **Benchmark Artifacts**: [eval/comments.csv](file:///c:/Users/Lenovo/Downloads/MQUEN/eval/comments.csv), [eval/rules.txt](file:///c:/Users/Lenovo/Downloads/MQUEN/eval/rules.txt), [eval/RESULTS.md](file:///c:/Users/Lenovo/Downloads/MQUEN/eval/RESULTS.md).
- **Video Walkthrough**: [video_script.md](file:///c:/Users/Lenovo/Downloads/MQUEN/video_script.md) (<3 minutes).
- **License**: Apache-2.0.
