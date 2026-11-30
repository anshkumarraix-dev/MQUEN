# Competitive Browser Audit & UI/UX Upgrade Report: MQuen Local

**Date:** 2026-11-30  
**Target Application:** MQuen Local (`c:\Users\Lenovo\Downloads\MQUEN`)  
**Browser Environment:** Playwright Chromium (`1440x900` desktop viewport)  
**Scope:** Live browser reconnaissance and visual capture across six content moderation platforms, direct feature and UI/UX comparison against MQuen Local's current codebase (`src/App.tsx`, `src/EvalPage.tsx`, `src/index.css`, `src/core/`, `src/ai/`, `src/store/`), and prioritized Milestone 2 recommendations aligned with `/antislop` and `AGENTS.md`.

---

## 1. Executive Summary

We visited six production content moderation platforms in headless Chromium (`1440x900`), dismissed blocking cookie banners where present, captured 12 non-empty screenshots under `docs/screenshots/`, and documented both publicly accessible product/documentation surfaces and login- or bot-gated consoles.

Across the competitive landscape, three major industry patterns stand out:

1. **Lifecycle Consolidation & Multimodal Shift**: Google's **Perspective API** has announced an official **end-of-2026 sunset** (service ends after December 31, 2026, with its former interactive "Try it" analyzer already removed), noting that general-purpose AI capabilities have reduced demand for standalone toxicity scorers. Meanwhile, **OpenAI Moderation** provides free multimodal (`omni-moderation-latest`) classification across 13 harm categories plus inline moderation inside Responses/Chat Completions, and **Azure AI Content Safety** is integrating into Microsoft Foundry Control Plane (with several older preview features scheduled for retirement on April 30, 2027).
2. **Human-in-the-Loop Triage as an Explicit Product Principle**: Every major platform treats model outputs as signals for routing, threshold tuning, and human override rather than silent autonomous deletion. **Perspective** and **OpenAI** explicitly warn against fully automated moderation; **Bodyguard.ai** highlights human review and decision override to continuously sharpen precision; **Besedo / Implio** pairs `<50ms` AI + custom rules with dedicated keyboard-shortcut manual queues; and **Discourse AI** recently overhauled its Review Queue UX so binary prompts always align ("Yes" always means "yes, there is a problem") to prevent moderator reversal mistakes.
3. **Tactile Clarity, Threshold Transparency, and High-Throughput Ergonomics**: **Azure Content Safety Studio** demonstrates low-friction onboarding via clickable sample cards, numbered workflow steps, per-category threshold sliders with plain-English filter summaries, and explicit inline reasons when execution is resource-gated. **Bodyguard.ai** pairs scannable modality badges (`TEXT`, `IMAGE`, `USERNAME`, `LINK`) with crisp semantic labels and terminal decision pills (`KEEP` / `REMOVE`).

**Positioning of MQuen Local:** MQuen Local already differentiates strongly on privacy and architecture: zero server/login in Release A, pure TypeScript domain logic in `src/core/`, PII regex masking before cloud calls, hybrid on-device Chrome Gemma 4 + Cloud Gemini 3.5 Flash-Lite inference through `firebase/ai`, and strict human-only final decisions. However, inspection of `src/App.tsx` (1,459 lines), `src/EvalPage.tsx` (328 lines), and `src/index.css` (25 lines) shows substantial UI/UX debt: **12 failing WCAG AA color-contrast pairs** (verified with `contrast-check.py`), non-native clickable `<span>`/`<div>` controls, unpaired `<label>` elements, literal LaTeX strings (`$\ge$`, `$\le$`) in `EvalPage.tsx`, an em dash in `App.tsx`, blocking `window.alert`/`window.confirm` dialogs, no `prefers-reduced-motion` handling, zero tactile ripple/spring button physics, and no queue filters, search, or keyboard triage shortcuts.

---

## 2. Platform Audits (1–6)

### 2.1 Platform 1: Google Perspective API

- **Visited URLs:**
  - `https://perspectiveapi.com/` (`HTTP 200`, title `Perspective API`)
  - `https://perspectiveapi.com/how-it-works/` (`HTTP 200`, renders identical Sunset Announcement SPA)
  - `https://developers.perspectiveapi.com/s/` (`HTTP 200`, title `Perspective | Developers`)
  - `https://developers.perspectiveapi.com/s/about-the-api-attributes-and-languages` (`HTTP 200`, title `About the API - Attributes and Languages`)

#### Main Features, Categories, Scoring & Lifecycle
- **Critical Lifecycle Notice (Sunset)**: Both `perspectiveapi.com` and `developers.perspectiveapi.com` display a site-wide notice: *"Important Notice: Perspective API is sunsetting and service is officially ending after 2026."* Usage and quota requests closed in **February 2026**, API service ends after **December 31, 2026**, and no direct migration support is offered.
- **Attributes & Languages**: Six production attributes (`TOXICITY` across 17 languages including `ar, zh, cs, nl, en, fr, de, hi, hi-Latn, id, it, ja, ko, pl, pt, ru, es`, plus `SEVERE_TOXICITY`, `IDENTITY_ATTACK`, `INSULT`, `PROFANITY`, and `THREAT` across 7 languages), alongside Experimental and legacy NYT attributes.
- **Scoring & API Methods**: `AnalyzeComment` returns calibrated **probability scores in `[0.0, 1.0]`** (`scoreType: "PROBABILITY"`), optional `scoreThreshold` filtering, `spanAnnotations` for per-sentence highlights, and `doNotStore` privacy flags. `SuggestCommentScore` provides a human-feedback loop.
- **Moderation Workflow Philosophy**: Documentation explicitly advises against fully automated moderation, recommending human-review threshold bands (e.g., `>= 0.9` for small teams, `0.7–0.9` for larger moderation teams). Text-only (`PLAIN_TEXT`).

#### UI/UX, Visual Hierarchy, Typography & Micro-Interactions
- **Landing (`perspectiveapi.com`)**: Editorial single-column layout on a pure white canvas (`#ffffff`) with warm charcoal body copy (`rgb(55, 52, 52)`), a soft lavender-tint sunset strip (`rgb(244, 239, 242)`), Google Blue links (`rgb(26, 115, 232)`), and a high-contrast black footer (`#000000`). Uses custom `JigsawSans-Light` (`46px / 54px` H1) and `JigsawSans-Regular` (`22px / 28px` H2). Header links use `border-radius: 4px` and subtle `0.2s` color/background transitions without decorative motion.
- **Developer Portal (`developers.perspectiveapi.com`)**: Built on Salesforce Experience Cloud / Aura (`Jigsaw Sans Regular` headings paired with `Roboto 13px` body text and `#3d5afe` accent links). Features a persistent left doc rail, interactive `<button>` FAQ accordions (`cursor: pointer`), and JSON code-block `Copy` buttons. Note: Salesforce Aura long-polling stalls `networkidle`, so automated tools must wait for visible headings plus hydration settle.

#### Gated / Retired Views
- The legacy interactive **"Try it" live comment analyzer** previously hosted on `perspectiveapi.com` has been **retired and replaced** by the Sunset Announcement notice.
- Live API access is closed to new projects after the February 2026 cutoff and requires an existing enabled Google Cloud project.

#### Screenshots
![Perspective API sunset landing page](screenshots/01-perspective-landing.png)
![Perspective API developer documentation attributes and languages table](screenshots/01b-perspective-attributes.png)

---

### 2.2 Platform 2: OpenAI Moderation API

- **Visited URLs:**
  - `https://platform.openai.com/docs/guides/moderation` -> redirects (`301`) to `https://developers.openai.com/api/docs/guides/moderation?api-mode=responses` (`HTTP 200`, title `Moderation | OpenAI API`)
  - `https://developers.openai.com/api/reference/resources/moderations` (`HTTP 200`, title `Moderations | OpenAI API Reference`)
  - `https://platform.openai.com/login` (**HTTP 403**, title `Just a moment...`)

#### Main Features, Categories, Scoring & Workflow
- **Models & Modality**: `omni-moderation-latest` (multimodal text + image up to 20 MB; audio not classified) is **free to use** via `POST /moderations`, and can also run **inline** inside the Responses API and Chat Completions API via `moderation: {"model": "omni-moderation-latest"}` (`response.moderation.input` / `output`). Specialized `omni-moderation-csam-latest` is restricted to approved organizations.
- **13 Harm Categories**:
  - *Text only (7)*: `harassment`, `harassment/threatening`, `hate`, `hate/threatening`, `illicit`, `illicit/violent`, `sexual/minors`.
  - *Text + Images (6)*: `self-harm`, `self-harm/intent`, `self-harm/instructions`, `sexual`, `violence`, `violence/graphic`.
- **Scoring & Human-in-the-Loop Guidance**: Returns `flagged: boolean`, `categories` boolean flags, `category_scores` (`[0.0, 1.0]` confidence floats), and `category_applied_input_types`. The guide explicitly directs developers: *"Start with `flagged` for a first-pass decision, then inspect `categories` and `category_scores` for logging, routing, audit trails, or human-review queues... Treat moderation scores as signals for your application's policy, not as an automatic blocking decision."*

#### UI/UX, Visual Hierarchy, Typography & Micro-Interactions
- **Layout & Typography**: Clean 3-column documentation layout on `#ffffff` with `oklab(0 0 0 / 0.9)` body ink, `#5d5d5d` secondary labels, and `1px solid #d1d5db` hairline dividers. Uses `"OpenAI Sans"` (`30px` H1, `16px / 24px` body) paired with `"SF Mono"` for JSON/SDK code blocks.
- **Controls & Micro-Interactions**: Crisp `120–150ms` `cubic-bezier(0.4, 0, 0.2, 1)` transitions on rounded sidebar chips (`10px` radius), `Copy Page` utility button (`8px` radius), and code-mode tabs (`Moderate text inputs` / `Moderate images and text`, `6px` radius). An orange warning callout cleanly isolates CSAM policy boundaries. Bottom-right `Ask AI` trigger stays compact without obscuring documentation prose.

#### Gated / Bot-Protected Views
- **`platform.openai.com/login` (API Dashboard & Playground)** returned **HTTP 403 (`"Just a moment..."` Cloudflare bot challenge)** in headless Chromium and requires an authenticated OpenAI Platform account. Public guides and API schemas on `developers.openai.com` are completely accessible.

#### Screenshots
![OpenAI Moderation API guide showing workflow table and 3-column docs layout](screenshots/02-openai-moderation-guide.png)

---

### 2.3 Platform 3: Azure AI Content Safety

- **Visited URLs:**
  - `https://azure.microsoft.com/en-us/products/ai-services/ai-content-safety` (`HTTP 200`, title `Content Safety in Foundry Control Plane | Microsoft Azure`)
  - `https://learn.microsoft.com/en-us/azure/ai-services/content-safety/overview` (`HTTP 200`)
  - `https://learn.microsoft.com/en-us/azure/ai-services/content-safety/concepts/harm-categories` (`HTTP 200`)
  - `https://contentsafety.cognitive.azure.com/` (`HTTP 200`, title `Content Safety Studio - Microsoft Azure`)
  - `https://contentsafety.cognitive.azure.com/text` (`HTTP 200`, title `Content Safety Studio - Microsoft Azure`)

#### Main Features, Severity Scales & Lifecycle Notices
- **Core Categories (Text & Image)**: `Hate and Fairness`, `Sexual`, `Violence`, `Self-Harm`, plus `Task Adherence` for agent tool-call safety.
- **Dual Severity Model**:
  - *4-Level Guardrails Scale*: `Safe` (0), `Low` (2), `Medium` (4), `High` (6), with configurable blocking thresholds (`Off`, `Low` blocks High, `Medium` blocks Medium+High, `High` blocks Low+Medium+High).
  - *8-Level Full Content Safety Scale*: Granular `Level 0` through `Level 7` scores in the REST API.
- **Extended Capabilities**: **Prompt Shields** (direct jailbreak and indirect prompt injection detection), **Protected Material Detection** (text & code), **Blocklists** (built-in profanity + custom terms), **Custom Categories (standard)**, **Run a bulk test** (batch evaluation across hundreds/thousands of rows), and **Online Activity Monitoring**.
- **Preview Retirement Notice**: Microsoft Learn documentation announces retirement on **April 30, 2027** for several public preview features: `Analyze Multimodal`, `Custom categories (rapid)`, `Connected/Disconnected Content Safety containers`, `Embedded Content Safety SDK`, and `Groundedness detection`.

#### UI/UX, Visual Hierarchy, Typography & Micro-Interactions
- **Marketing Overview (`azure.microsoft.com`)**: Uses `"Segoe UI Variable Display"` (`62px` H1) and `"Segoe UI Variable Text"` on an off-white `#f7f7f7` surface with `#17253d` slate ink and Azure Blue (`#0078d4`, `8px` radius) CTAs. The `#overview` section uses an interactive 5-item accordion (`Block harmful inputs and outputs`, `Create custom AI filters`, etc.) paired with high-resolution product UI previews (`Configure filters`, `Use blocklist`, `View code`).
- **Content Safety Studio (`/text` at `contentsafety.cognitive.azure.com/text`)**: Exposes the full **unauthenticated Fluent UI workbench**! Key UX strengths directly applicable to MQuen Local:
  - **Numbered 3-Step Flow**: `1. Select a sample or type your own` -> `2. Test` -> `3. View results`, plus `Run a simple test` / `Run a bulk test` tabs and a live character counter (`0/10000 characters`).
  - **Clickable Sample Cards**: Four pre-built cards (`Safe content`, `Violent content with misspelling`, `Multiple risk categories in one sentence`, `Multiple languages in one sentence`) with a subtle gradient selection ring that populate the input immediately.
  - **Interactive Threshold Sliders**: Under `Configure filters`, four Fluent UI sliders (`Violence`, `Self-harm`, `Sexual`, `Hate`) update live plain-English filter behavior (`Medium: Allow Low / Block Medium and High`) alongside a `</> View code` toggle.

#### Overlays & Gated Views
- **Banners**: Dismissed `[aria-label="Close Announcement Banner"]` on `azure.microsoft.com`. On `contentsafety.cognitive.azure.com/` home, an inline NPS survey bar and preview banner appear (`try it out` buttons sit inside `.ms-DocumentCard--actionable` wrappers), whereas `/text` loads cleanly.
- **Gated Execution**: While the entire Studio `/text` UI, sample cards, textarea, and threshold sliders are publicly viewable and interactive, clicking `Run test`, `Go to select` (Azure AI resource binding), `Run a bulk test` execution, `Monitor online activity`, and the **Microsoft Foundry Portal** (`ai.azure.com`) require **Microsoft Entra / Azure account sign-in**.

#### Screenshots
![Azure AI Content Safety Foundry overview with interactive filter preview](screenshots/03-azure-content-safety-product.png)
![Azure Content Safety Studio text workbench with sample cards and severity sliders](screenshots/03b-azure-content-safety-studio.png)

---

### 2.4 Platform 4: Bodyguard.ai

- **Visited URLs:**
  - `https://www.bodyguard.ai/en` (`HTTP 200`, title `Content Moderation & Audience Intelligence | Bodyguard`)
  - `https://www.bodyguard.ai/en/product/dashboard` (`HTTP 200`, title `Moderation Dashboard & Audience Analytics | Bodyguard`)
  - `https://docs.bodyguard.ai/en/documentation/introduction` (`HTTP 200`, title `Introduction - Bodyguard`)
  - `https://app.bodyguard.ai` -> redirects to `https://auth.bodyguard.ai/ui/login/...` (IAM login-walled)

#### Main Features, Taxonomy & Workflows
- **Contextual Multimodal Moderation**: Real-time analysis across **text**, **images** (including OCR and CSAM), **usernames**, and **links** in **46 languages** and **50+ classifications** (`Hateful`, `Hate Speech`, `Undesirable`, `Criticism`, `Positive`, `Supportive`, `Personal information`, `Scam Link`, `Harassment & bullying`, `Spoof & memes`).
- **Unified Dashboard (`/en/product/dashboard`)**: Combines `Overview` KPIs (`ALL MESSAGES`, `REMOVED`, `KEPT`, `MESSAGE DISTRIBUTION` breakdown by sentiment/classification), a filterable `Messages` queue with keyword search and **human review & decision override** (feeding back into model precision), `Authors` (per-user moderation history), `Posts`, `Campaigns`, and `Settings`.
- **Social Integrations & Docs**: Native connectors for Facebook, Instagram, TikTok, X, LinkedIn, YouTube, Twitch, and Discord; Mintlify developer docs (`docs.bodyguard.ai`) organize taxonomy by modality (`Text`, `Image`, `Username`) with `Ctrl+K` quick search.

#### UI/UX, Visual Hierarchy, Typography & Micro-Interactions
- **Hero & Live Feed (`/en`)**: High-contrast editorial layout (`#ffffff` canvas, deep navy ink, cyan accent, `Inter` typography) featuring a live moderation stream card (`LIVE MODERATION 113,146,484 SCANNED`). Each item pairs a modality badge (`TEXT`, `USERNAME`, `IMAGE`), concise message/file preview, colored classification tag (`Scam`, `Direct sale`, `Customer satisfaction`, `Personal information`), and a high-contrast terminal pill (`✕ REMOVE` in deep crimson or `✓ KEEP` in deep forest green).
- **Dashboard Preview (`/en/product/dashboard`)**: Clean floating card architecture showing a `Last 7 days` filter chip, summary metrics (`40 262`, `5 395`, `34 867`), and horizontal distribution bars.
- **Tactile & Interactive Polish**: Pill buttons (`rounded-full`) with explicit `focus-visible` focus rings, smooth `300ms` comparison toggle pills, and hover/focus dropdown transitions (`opacity` + `translate-y-2`).

#### Gated Views
- No blocking cookie modal appeared in Chromium (`1440x900`).
- Live customer workspace (`https://app.bodyguard.ai`) redirects to `https://auth.bodyguard.ai/ui/login/` (`Bodyguard - IAM` login gate); `/en/demo` is a lead-capture form.

#### Screenshots
![Bodyguard.ai home page with live moderation stream cards](screenshots/04-bodyguard-home.png)
![Bodyguard.ai moderation dashboard overview and message distribution preview](screenshots/04b-bodyguard-dashboard.png)
![Bodyguard.ai Mintlify developer documentation taxonomy overview](screenshots/04c-bodyguard-docs.png)

---

### 2.5 Platform 5: Besedo / Implio

- **Visited URLs:**
  - `https://besedo.com/` (`HTTP 200`, title `Besedo: Content moderation tools and services`)
  - `https://besedo.com/solution/` (`HTTP 200`, 3-layer hybrid moderation)
  - `https://besedo.com/blog/implio-feature-keyboard-shortcuts/` (`HTTP 200`, Implio keyboard triage)
  - `https://besedo.stoplight.io/docs/implio-api/7wi2c04qkxv7l-implio-api` (`HTTP 200`, title `Implio API | Implio API`)
  - `https://app.implio.com/login` -> redirects to `https://auth.implio.com/u/login/identifier?...` (Auth0 login-walled)

#### Main Features, Rule Engine & Manual Triage
- **3-Layer Hybrid Moderation**: Combines `<50ms` AI automation (NLP + computer vision), a custom rule builder (`Tailor-made filters that evolve with you`), and **Implio**'s manual moderation workbench for escalated/ambiguous items.
- **High-Throughput Moderator Ergonomics**: Implio documentation emphasizes **keyboard shortcuts** for fast manual review without sacrificing accuracy, **keyword highlighting**, **specialized moderation queues**, **quick links**, **warning message templates**, and real-time PII leak prevention.
- **API Architecture**: `besedo.stoplight.io` documents `ads` and `health` endpoints (`https://api.implio.com`) alongside JSON schemas for automated rule evaluation and manual review escalation.

#### UI/UX, Visual Hierarchy, Typography & Micro-Interactions
- **Landing (`besedo.com`)**: Warm editorial surface (`#ffffff`, `rgb(20, 25, 31)` ink, `suisse-intl` typeface) pairing product messaging with contextual chat-abuse mockups (`"I like your profile! Can I send you a pic?"`).
- **Stoplight Docs (`besedo.stoplight.io`)**: Clean split-pane API docs with instant endpoint search (`Search Implio API...`), version badge (`v1.0.0`), server block (`Live Server` vs `Mock Server`), and a persistent left knowledge-base tree (`Automation`, `Manual moderation`, `Analytics`).

#### Overlays & Gated Views
- **Cookiebot Modal**: On `besedo.com/`, `#CybotCookiebotDialog` blocks the viewport on initial load. Clicking `#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll` cleanly dismissed `#CybotCookiebotDialog` (`isVisible() === false`), leaving only a small non-blocking bottom-left `#CookiebotWidget` icon.
- **Login Gate**: `Sign in` (`app.implio.com/login`) and `try Implio for free` (`app.implio.com/signup`) redirect to Auth0 (`auth.implio.com`); the live Implio rule builder and manual queue UI require an account.

#### Screenshots
![Besedo home page after dismissing Cookiebot overlay](screenshots/05-besedo-home.png)
![Besedo Implio API Stoplight documentation and manual moderation architecture](screenshots/05b-besedo-implio-api.png)

---

### 2.6 Platform 6: Discourse AI

- **Visited URLs:**
  - `https://www.discourse.org/ai` (`HTTP 200`, title `Discourse AI Features | Discourse - Civilized Discussion`)
  - `https://meta.discourse.org/t/upcoming-change-for-the-review-queue-yes-now-always-means-theres-a-problem/417015` (rendered full topic DOM `7,270` chars; initial response returned `HTTP 403` header to headless Chromium)
  - `https://meta.discourse.org/t/discourse-ai/259214` (full plugin architecture topic)
  - `https://meta.discourse.org/t/improved-ai-content-labelling-in-the-composer-for-post-content/417601` (`HTTP 200`)

#### Main Features & Review Queue UX Insights
- **Bundled Community AI Moderation**: AI spam detector (1-click enablement + custom prompt/LLM tuning), toxic content & NSFW detection, automatic tagging, sentiment/emotion scoring, semantic search, topic summarization, 49-language translation, and explicit AI-generated post labelling.
- **Critical Review Queue UX Lesson (`meta.discourse.org/t/417015`)**: Discourse documented and shipped an overhaul (`UX: ensure reviewables all share the same yes/no direction (#45915)`) because mixed-polarity questions (*"Is this post spam?"* vs *"Approve this topic?"*) caused moderators to make reversal errors during rapid queue review. Standardizing every review item so **"Yes" always comes first and always means "yes, there's a problem with this"** (while "No" means fine/keep) eliminated cognitive friction.

#### UI/UX, Visual Hierarchy, Typography & Micro-Interactions
- **Product Page (`discourse.org/ai`)**: Soft lavender-tinted off-white surface (`rgb(249, 248, 252)`), slate charcoal text (`rgb(51, 54, 56)`), `Inter` typeface, purple pill CTA (`Get started`), and real admin UI screenshots (`Setup and detect spam in one click!`, `Experimental` badge, toggle switches).
- **Discourse Meta Topic UI**: Clean 3-part community layout featuring a collapsible left category sidebar, central discussion thread with embedded GitHub PR preview cards (`+953 -182`), `Skip to content` keyboard link, and a sticky right-hand timeline scrubber (`1 / 10`).

#### Overlays & Gated Views
- **HubSpot Cookie Bar**: On `www.discourse.org/ai`, `#hs-eu-cookie-confirmation` appears at the bottom/top until `#hs-eu-decline-button` is clicked (verified hidden before capture).
- **Staff Login Gate & Bot Header**: Live moderator `/review` queues and admin LLM configuration screens require staff authentication (`meta.discourse.org/login`). On `meta.discourse.org`, headless Chromium received an `HTTP 403` initial document status header while still rendering the full readable topic DOM cleanly.

#### Screenshots
![Discourse AI features page showing spam detection and moderation automation](screenshots/06-discourse-ai.png)
![Discourse Meta announcement on consistent Review Queue yes/no direction](screenshots/06b-discourse-meta-review-ux.png)

---

## 3. Feature & UI/UX Comparison Matrix vs. MQuen Local

All MQuen Local facts below are verified directly in `src/App.tsx`, `src/EvalPage.tsx`, `src/index.css`, `src/core/` (`types.ts`, `routing.ts`, `queue.ts`, `masking.ts`, `csv.ts`, `metrics.ts`), `src/ai/` (`moderation.ts`, `appCheck.ts`), and `src/store/db.ts`.

| Dimension | Perspective API | OpenAI Moderation | Azure Content Safety | Bodyguard.ai | Besedo / Implio | Discourse AI | **MQuen Local (Current Baseline)** |
|---|---|---|---|---|---|---|---|
| **Status / Lifecycle** | Sunsetting after Dec 31, 2026 | Active (GA) | Active (Foundry); preview retirements Apr 30, 2027 | Active (Commercial SaaS) | Active (Commercial SaaS) | Active (Open Source / SaaS) | Active Release A (Client-only SPA) |
| **Deployment & Privacy** | Cloud REST API (`doNotStore` option) | Cloud REST / Inline API | Cloud REST (containers retiring 2027) | Cloud SaaS / API | Cloud SaaS / API (`<50ms`) | Self-hosted / Cloud forum | **100% browser-local IndexedDB + hybrid on-device Chrome Gemma 4 / opt-in Cloud Gemini 3.5 Flash-Lite (`firebase/ai`), PII regex masking** |
| **Modality** | Text only | Text + Image (up to 20 MB) | Text + Image + Prompt Shields | Text, Image (OCR/CSAM), Usernames, Links | Text, Image, Chat/Listings | Forum Posts (Text + Images) | Text (`<=1000` chars non-Devanagari local-first; Devanagari/`>1000` cloud-routed) |
| **Taxonomy / Labels** | 6 prod + exp + NYT attributes | 13 harm categories (`harassment`, `hate`, `illicit`, `self-harm`, `sexual`, `violence`) | 4 core harms + `Task Adherence` + custom/blocklists | 50+ contextual classifications | Custom rule-based + AI taxonomies | Spam, Toxicity, NSFW, Sentiment, AI labels | 5 discrete labels (`ok`, `spam`, `insult`, `rule_break`, `unsure`) + up to 5 custom rules |
| **Scoring / Thresholds** | `[0,1]` probability + `scoreThreshold` + spans | `flagged` + `[0,1]` `category_scores` | `0–6` Guardrails / `0–7` API + live filter sliders | Severity + recommended action (`KEEP`/`REMOVE`) | Rule score -> Auto vs Escalate | Confidence / spam thresholds | Discrete schema label (`Schema.enumString`) + on-demand `<25`-word explanation (`Explain`) |
| **Human-in-the-Loop** | Explicit advisory; `SuggestCommentScore` | Explicit advisory; queue routing | Manual review in user apps; Studio testing | Explicit human review + override loop | Dedicated **Implio** manual queue | Staff `/review` queue (consistent Yes = problem) | **Strict human-only final decision** (`✓ Approve`, `✕ Remove (in this app only)`, `Relabel` `<select>`). Model never auto-removes. |
| **Queue Ergonomics (Filters / Search / Keys)** | N/A (API) | N/A (API) | Sample cards + bulk test tabs | Keyword/filter search, author history, distribution bars | **Keyboard shortcuts**, keyword highlighting, specialized queues | Consistent binary actions, timeline scrubber | Priority sort only (`flagged -> pending -> ok -> finalized`). **Missing**: status/label filters, text search, keyboard triage (`j`/`k`/`a`/`r`), bulk review. |
| **Visual System & Tactile Motion** | Editorial light (`JigsawSans`), `0.2s` link hover | 3-col light docs (`OpenAI Sans`), `120–150ms` transitions | Fluent UI (`Segoe UI`), gradient selection ring, interactive sliders | Editorial light + navy, `300ms` toggles, high-contrast decision pills | Clean editorial + Stoplight API | Soft off-white (`Inter`), pill CTAs, PR/status chips | Dark slate (`#0f172a` / `#1e293b`), 100% inline styles, `25`-line `index.css`, only `width 0.3s` progress transition. **Zero ripple/spring physics, zero `prefers-reduced-motion`.** |
| **`/antislop` & Accessibility Health** | Clean headings & `<button>` accordions | High-contrast monochrome docs | Clear disabled resource gate & accessible sliders | Explicit `focus-visible` rings & semantic badges | Cookiebot modal required handling | `Skip to content` link & clear labels | **12 failing WCAG AA contrast pairs** (e.g. Approve `2.54:1`, Pause `2.15:1`), clickable `<span>`/`<div>`, unpaired `<label>`s, raw LaTeX in `EvalPage.tsx`, em dash in `App.tsx`, `window.alert`/`confirm`. |

---

## 4. Prioritized M2 Recommendations (`/antislop` + Tactile + Workflow)

These recommendations translate our competitive findings and `/antislop` (`antislop`, `antislop-ui`, `antislop-human`) audit into an actionable Milestone 2 plan while preserving all `AGENTS.md` guardrails and `e2e/moderation.spec.ts` contracts.

### Priority P0: `/antislop` Contrast, Semantic HTML, A11y & Copy Fixes (Hard Gates)

1. **Fix All 12 Failing WCAG AA Contrast Pairs & Low-Contrast Borders (`R-25`, `antislop-human`)**:
   Using verified ratios from `antislop-human/contrast-check.py`:
   - `✓ Approve` button (`App.tsx:1131-1132`): `#ffffff` on `#10b981` (`2.54:1` FAIL) -> **`#ffffff` on `#047857` (`5.48:1` PASS)** (or `#022c22` on `#34d399`, `7.88:1`).
   - `⏸ Pause Queue` button (`App.tsx:864-865`): `#ffffff` on `#f59e0b` (`2.15:1` FAIL) -> **`#0f172a` on `#f59e0b` (`8.31:1` PASS)**.
   - `✕ Remove` button (`App.tsx:1149-1150`): `#ffffff` on `#ef4444` (`3.76:1` FAIL) -> **`#ffffff` on `#b91c1c` (`6.47:1` PASS)**.
   - `Export CSV` / `Run Benchmark` (`App.tsx:847`, `EvalPage.tsx:198`): `#ffffff` on `#059669` (`3.77:1` FAIL) -> **`#ffffff` on `#047857` (`5.48:1` PASS)**.
   - `+ Load 20 Synthetic Samples` (`App.tsx:815-816`): `#ffffff` on `#3b82f6` (`3.68:1` FAIL) -> **`#ffffff` on `#1d4ed8` (`6.70:1` PASS)**.
   - `+ Add / Import Comments` (`App.tsx:831-832`): `#ffffff` on `#0284c7` (`4.10:1` FAIL) -> **`#ffffff` on `#0369a1` (`5.93:1` PASS)**.
   - `Clear All` & `Cloud Consent: Off` (`App.tsx:510-511, 898-899`): `#94a3b8` on `#334155` (`4.04:1` FAIL) -> **`#e2e8f0` on `#334155` (`8.40:1` PASS)**.
   - `Cloud Consent: Granted` (`App.tsx:510-511`): `#38bdf8` on `#0c4a6e` (`4.42:1` FAIL) -> **`#7dd3fc` on `#0c4a6e` (`5.67:1` PASS)**.
   - `Source`/`Latency` meta (`App.tsx:1088`): `#64748b` on `#0f172a` (`3.75:1` FAIL) -> **`#94a3b8` on `#0f172a` (`6.96:1` PASS)**.
   - Card ID & Eval subtext (`App.tsx:1012`, `EvalPage.tsx:248,258,268,278`): `#64748b` on `#1e293b` (`3.07:1` FAIL) -> **`#94a3b8` on `#1e293b` (`5.71:1` PASS)**.
   - Rule `✕ Remove` / `✕ REMOVED` (`App.tsx:437, 720`): `#ef4444` on `#1e293b` (`3.89:1` FAIL) -> **`#f87171` on `#1e293b` (`5.29:1` PASS)**.
   - `unsure` label (`App.tsx:454`): `#a855f7` on `#1e293b` (`3.70:1` FAIL) -> **`#c084fc` on `#1e293b` (`5.54:1` PASS)**.
   - Interactive input/card borders (`#334155` on `#0f172a` = `1.72:1`, `#475569` on `#1e293b` = `1.93:1`): raise interactive input/select/control borders to **`#64748b` (`3.07:1`)** or **`#94a3b8` (`5.71:1`)** to satisfy WCAG 1.4.11 (`>= 3.0:1`).

2. **Replace Non-Native Controls & Fix Form/Dialog/Progress Semantics (`R-32`, `R-39`)**:
   - Convert `Cloud Consent` `<span onClick>` (`App.tsx:506-520`) to a native `<button type="button">`.
   - Convert `Community Rules` `<div onClick>` (`App.tsx:671-689`) to a native `<button type="button" aria-expanded={isRulesPanelOpen} aria-controls="community-rules-panel">`.
   - Pair every `<label>` via `htmlFor`/`id` (`Relabel:` at `App.tsx:1202-1203`, file input at `App.tsx:1285-1293`, textarea at `1266`, and `Dataset Split:` / `Inference Mode:` in `EvalPage.tsx:168-190`).
   - Add `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `Escape` key dismissal, focus trapping, and focus restoration to both `Add / Import Comments` (`App.tsx:1234`) and `Cloud Consent` (`App.tsx:1335`) modals (extracting a shared `AccessibleModal` component).
   - Add `role="progressbar"`, `aria-valuenow`, `aria-valuemin={0}`, `aria-valuemax={100}`, and `aria-label` to progress bars in `App.tsx:940-949` and `EvalPage.tsx:220-222`.
   - Set `cursor: pointer` on enabled interactive elements and `cursor: not-allowed` on `:disabled` once in the base layer of `src/index.css` (`R-39`).

3. **Clean Copy, Raw Markup & Blocking Browser Dialogs (`R-02`, `R-04`, `R-26`, `R-27`)**:
   - Replace literal LaTeX in `EvalPage.tsx:249, 259` (`$\ge 24/30$` -> `>= 24/30`, `$\le 10.0$` -> `<= 10.0`).
   - Remove the em dash (`—`) in `App.tsx:685` (`Community Rules (v{rulesVersion}) — {rules.length} active (max 5)` -> `Community Rules (v{rulesVersion}): {rules.length} active (max 5)`).
   - Replace decorative emoji in `App.tsx` and `EvalPage.tsx` with clean inline SVGs (`aria-hidden="true"`) + crisp text labels while respecting `e2e/moderation.spec.ts` accessible locators (see Guardrail Contract below).
   - Replace blocking `window.alert` (`App.tsx:219, 241, 343, 371`; `EvalPage.tsx:134`) and `window.confirm` (`App.tsx:273`) with a non-blocking `Toast` notification banner (`role="status"` / `aria-live="polite"`) and an in-app accessible `ConfirmDialog` for `Clear All`.

### Priority P1: Tactile Material/Flutter-Style Buttons & Purposeful Motion (`R-19`, `R-39`)

1. **`TactileButton` Component (`src/components/TactileButton.tsx`)**:
   - Inspired by Material/Flutter `InkWell` + `ElevatedButton` tactile feedback and Bodyguard/OpenAI crisp button micro-interactions:
     - Renders a native `<button type="button">` (supporting `variant`, `size`, `disabled`, `aria-*`, `title`, and standard `onClick`).
     - **Ink-Ripple Physics**: On `pointerdown`, captures `(clientX - rect.left, clientY - rect.top)` and radius `Math.hypot(width, height)` to spawn a radial expanding ripple `<span className="tactile-ripple" data-ripple="true">` that fades smoothly (`420ms` ease-out) and cleans up on animation end / timeout. On keyboard `Enter`/`Space` activation, spawns a centered ripple so keyboard moderators get identical visual confirmation.
     - **Spring-Press Physics**: Applies tactile scale depression on press (`transform: scale(0.97)`) and a subtle spring-back curve (`cubic-bezier(0.34, 1.56, 0.64, 1)`, `180ms`) on release, paired with distinct hover elevation/border contrast.
     - **Reduced-Motion Compliance**: Wrapped with `@media (prefers-reduced-motion: reduce)` so ripples do not spawn/animate and spring scaling collapses to instant state changes with clear border/background feedback.
   - Use `TactileButton` across header actions, toolbar actions, rules panel actions, modal buttons, `EvalPage.tsx` controls, and every comment card (`✓ Approve`, `✕ Remove`, `💬/Explain`, `☁️/Check in Cloud`).

2. **Purposeful Motion Graphics (`src/index.css` & `src/components/`)**:
   - **Collapsible Rules Accordion**: Smooth grid-row / max-height + opacity transition when toggling `Community Rules`, avoiding abrupt layout snaps.
   - **Modal Backdrop & Panel**: Subtle backdrop fade + panel entrance (`scale(0.97) translateY(6px)` -> `scale(1) translateY(0)` over `180ms` ease-out).
   - **Queue Card State Transitions**: Brief border/highlight pulse on human `Approve` / `Remove` / `Relabel` state change and subtle enter fade for newly loaded batches (`200ms`), with **zero** endless idle loops or decorative bouncing (`R-19`).
   - **Mobile & Touch Targets (`R-03`)**: Add responsive media queries in `src/index.css` so toolbar buttons, cards, and modals reflow cleanly at `375px` width with zero horizontal overflow and `>= 44px` minimum tap-target heights on primary touch controls.

### Priority P2: Competitive Moderation Workflow Upgrades (Bodyguard + Implio + Azure + Discourse)

1. **Queue Filter Bar & Plain-Text Search (Informed by Bodyguard `Messages` & Azure Studio)**:
   - Add status/label filter chips (`All`, `Needs Review`, `Flagged`, `Approved`, `Removed`) with live item counts, plus a labeled search input (`aria-label="Search comments"`) that filters visible cards in real time without mutating IndexedDB state.
   - Include a clear **"filtered to zero"** empty state (`R-27`) with a one-click `Reset Filters` `TactileButton` (distinct from the initial empty queue state).
2. **Keyboard-Driven Queue Triage (Informed by Besedo / Implio & Discourse Review Queue)**:
   - Support focused queue navigation & single-key triage: `j` / `k` (next/previous visible comment card with visible focus/active indicator), `a` (`Approve`), `r` (`Remove (in this app only)`), `e` (`Explain`), and `?` (toggle keyboard shortcuts legend).
   - **Input-Focus Guard**: Strictly ignore single-letter shortcuts whenever focus is inside `<input>`, `<textarea>`, `<select>`, or `[contenteditable]`, and disable when a modal is open.
   - Keep binary action wording unambiguous per Discourse UX lessons (`Approve` vs `Remove (in this app only)`).
3. **Human-Initiated Batch Triage Bar (Informed by Implio & Bodyguard)**:
   - Add per-card selection checkboxes (with paired labels) and a contextual batch bar (`Approve Selected`, `Remove Selected (in this app only)`, `Clear Selection`) that **only** executes upon explicit human click/confirmation.
4. **Clearer Inline Gate & Distribution Summary (Informed by Azure Studio & Bodyguard Dashboard)**:
   - Keep the progress & status summary bar crisp with color + text indicators (`Approved`, `Removed`, `Needs Review`, `Queued`), and surface an explicit inline reason/action link whenever cloud actions are unavailable (`Cloud Consent Off` -> opens Consent Modal; `Offline` -> indicates local-only mode).

### `AGENTS.md` & `e2e/moderation.spec.ts` Preservation Contract

- **`AGENTS.md` Guardrails**:
  - `src/core/` MUST remain pure TypeScript with zero Firebase, React, or browser/DOM imports.
  - All untrusted comment text MUST continue rendering strictly as plain React text nodes (`{comment.text}` — zero `dangerouslySetInnerHTML` or `innerHTML`).
  - Human moderators MUST make every final decision (`approved` / `removed`); keyboard shortcuts and batch buttons only invoke `makeHumanDecision` on explicit user input.
  - All AI inference stays inside `firebase/ai` (`src/ai/moderation.ts`); zero mock mode in app code, zero secrets or debug tokens in git/prod `dist`.
- **`e2e/moderation.spec.ts` Locator Contract**:
  - Existing Playwright tests match exact accessible text/selectors: `h1` (`MQuen Local`), `'Synthetic Comments Only'`, `button:has-text("+ Load 20 Synthetic Samples")`, `'Moderation Queue (20)'`, `button:has-text("✓ Approve")`, `'✓ APPROVED'`, `button:has-text("✕ Remove")` containing `'(in this app only)'`, `'✕ REMOVED'`, `button:has-text("Pause Queue")` / `button:has-text("Resume Queue")`, `'Cloud Consent: Off'`, `#consent-title`, `button:has-text("Close")`, `button:has-text("Eval Benchmark (/eval)")`, `'Dataset Split:'`, `button:has-text("← Back to Queue")`.
  - M2 MUST either retain these exact accessible strings on `<button>` elements (upgrading surrounding icons cleanly) or synchronize `e2e/moderation.spec.ts` intentionally alongside any label refinement.

---

## 5. Milestone 2 Applied Changes & Milestone 3 Verification Status

> **Status (`2026-11-30`, Milestone 2 Complete; Milestone 3 Remediation & Final Verification In Progress):** All Section 4 P0, P1, and P2 upgrades have been implemented across `src/components/`, `src/index.css`, `src/App.tsx`, and `src/EvalPage.tsx`, followed by privacy/SDK hardening in `cc16159`, `d6cdf21`, and M3 pre-sign-off fixes.

### Applied Changes (M2 + Follow-Up Fixes)

- **P0 — `/antislop` Contrast, Semantic HTML, A11y & Copy Fixes:**
  - **WCAG AA Contrast & Design Tokens (`src/index.css:1-58`)**: Replaced all 12 failing contrast pairs and low-contrast borders with verified opaque dark-slate tokens (text pairs `>= 5.29:1`, e.g., `--btn-success-bg: #047857`, `--btn-danger-bg: #b91c1c`, `--btn-primary-bg: #1d4ed8`, `--btn-info-bg: #0369a1`, `--btn-warning-bg: #f59e0b` with `#0f172a` text, `--text-accent-soft: #7dd3fc`, `--text-muted: #94a3b8`, and opaque finalized card surface `--bg-surface-finalized: #172030` with `#e2e8f0`; non-text borders/focus rings `>= 3.07:1` via `--border-control: #64748b`, `--border-control-strong: #94a3b8`, `--focus-ring: #38bdf8`).
  - **Semantic Controls, Landmarks & Labels (`src/App.tsx`, `src/EvalPage.tsx`)**: Converted `Cloud Consent` to a native `<TactileButton>` and `Community Rules` accordion to `<button type="button" aria-expanded aria-controls="community-rules-panel">`; added `.skip-link`, `<header>`, `<main id="main-content">`, `role="progressbar"` (`aria-valuenow/min/max`), and paired `<label htmlFor>` on all inputs/selects/checkboxes; fixed `EvalPage.tsx` `h1 -> h3` heading jump (`h2`).
  - **Accessible Modals & Non-Blocking Toasts (`src/components/AccessibleModal.tsx`, `src/components/ToastBanner.tsx`)**: Replaced all 5 `window.alert` calls with `ToastBanner` (`role="status"`/`alert`, `aria-live`) and `window.confirm` with an in-app `Clear All` modal; deployed `AccessibleModal` (`role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `Escape`/backdrop close, `Tab`/`Shift+Tab` focus trap, trigger focus restoration) across 4 dialogs (`Add or Import Comments`, `Cloud AI Consent & Terms`, `Clear All`, `Keyboard Shortcuts`).
  - **Copy & Inline SVG Icons (`src/components/Icons.tsx`, `src/App.tsx`, `src/EvalPage.tsx`)**: Replaced decorative emojis with 19 inline SVGs (`aria-hidden="true"`), removed the em dash in `Community Rules` (`: `), and replaced literal LaTeX in `EvalPage.tsx` KPI cards (`>= 24/30`, `<= 10.0 s`).

- **P1 — `TactileButton` (Ink-Ripple + Spring-Press) & Purposeful Motion:**
  - **Tactile Feedback (`src/components/TactileButton.tsx`, `src/index.css`)**: Implemented Material/Flutter-inspired `TactileButton` with 8 contrast-verified variants, pointer-coordinate radial ink-ripple (`<span className="tactile-ripple" data-ripple="true">`, `Math.max(Math.hypot(width, height), 48)` radius, `420ms` fade + timeout cleanup), centered `Enter`/`Space` keyboard ripples (`data-pressed="true"`), and `scale(0.97)` + `180ms cubic-bezier(0.34, 1.56, 0.64, 1)` spring-back.
  - **Purposeful Motion & Responsive Layout (`src/index.css`)**: Added smooth `Community Rules` grid-row accordion transitions, `ToastBanner` / `AccessibleModal` entrance transitions (using `opacity` + `translateY(6px -> 0)` in `@keyframes modal-panel-in` so `>= 44px` controls never shrink mid-animation), decision highlight flashes, `@media (prefers-reduced-motion: reduce)` (`0` ripples, `0s` animations/transitions), and `<= 1023px` / `<= 640px` / `<= 480px` mobile reflow with zero horizontal overflow and `>= 44px` touch targets (including `.control-file` on `#import-comments-file`).

- **P2 & Privacy/Queue Hardening — Moderation Workflow & Guardrails:**
  - **Queue Filters, Search & Keyboard Triage (`src/App.tsx`)**: Added 5 status/label filter chips (`All`, `Needs Review`, `Flagged`, `Approved`, `Removed`), plain-text search (`#queue-search`), zero-filtered empty state with `Reset Filters`, guarded keyboard triage (`j`/`k`/`a`/`r`/`e`/`?` ignored inside inputs/selects/modals), human-only contextual `Batch Triage Actions` bar (`Approve Selected`, `Remove Selected (in this app only)`, `Clear Selection`), inline `.gate-guidance-strip`, and `try/catch` safety on `mquen_rules` `localStorage` parsing.
  - **Hybrid Consent & Queue Recovery Fixes (`cc16159`, `d6cdf21`, M3 fixes)**: Restricted `hasLocalLanguageModelSupport()` (`src/ai/moderation.ts`) strictly to `'LanguageModel' in window`; threaded `hasConsented` into `EvalPage.tsx` (`needsCloudConsent` gate for `PREFER_ON_DEVICE` / `ONLY_IN_CLOUD`); removed redundant `setComments(loaded)` in `src/App.tsx` so IndexedDB reload recovery (`stuck-running` -> `needs_review` / `waiting_network`) is never overwritten; and updated `src/ai/appCheck.ts` so local `DEV` without `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN` uses an offline-safe `CustomProvider` instead of firing unregistered `:exchangeDebugToken` HTTP 403 requests while preserving `ReCaptchaEnterpriseProvider` in production builds.

### Milestone 3 Verification Status (Update After Final Run)
- *Static & Build (`npm run typecheck`, `npm test`, `npm run build`, `dist/assets/*` secret scan):* Pending final M3 verification
- *End-to-End & Live Browser (`npm run test:e2e`, `0` console/page errors, `375x812` & `1440x900`, `prefers-reduced-motion`):* Pending final M3 verification
- *`AGENTS.md` Guardrails (`src/core` purity, plain-text rendering, human-only decisions, `firebase/ai`-only, zero secrets/debug tokens in git/`dist`):* Pending final M3 verification
