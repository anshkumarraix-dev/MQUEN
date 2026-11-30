# Privacy Architecture & Data Policy: MQuen Local

**MQuen Local** is designed with a strict, defense-in-depth privacy model centered around local-first inference, explicit user consent, and data minimization.

---

## 1. Release A Scope: Strictly Synthetic Data

> [!IMPORTANT]
> **Release A is intended strictly for evaluation, testing, and hackathon benchmarking using synthetic, anonymized, or public sample text.**  
> Real user personal data, private messages, customer emails, or sensitive information must NOT be processed in Release A.

---

## 2. On-Device Processing (Zero Data Exfiltration)

For eligible comments (English script, under 1000 characters) routed to the local model:
- **Local Model Execution**: Inference runs 100% on the user's local machine via Chrome's Prompt API CPU backend (`#gemma4-for-built-in-ai`).
- **No Network Transmission**: Neither the comment text, the token embeddings, nor the classification results leave the user's browser.
- **Offline Capability**: On-device processing functions seamlessly with no active internet connection.

---

## 3. Cloud AI Consent Model

Cloud inference via Firebase AI Logic (`gemini-3.5-flash-lite`) is disabled by default and requires explicit moderator opt-in.

### 3.1 Consent Criteria
To enable cloud processing, the user must explicitly confirm all three conditions in the Cloud AI Consent Modal:
1. **Google Free-Tier Terms**: You acknowledge that free-tier API content sent to Google Cloud may be used to train models and may be read by human reviewers.
2. **Synthetic / Non-Personal Text Only**: You confirm that you are evaluating synthetic or public non-personal test data only.
3. **Geographic Restrictions**: You confirm that you are **not** located in the European Economic Area (EEA), the United Kingdom, or Switzerland (where free-tier model training on user inputs may conflict with GDPR/UK GDPR requirements).

### 3.2 Instant Revocation
- Cloud consent is **off by default** on every new session and managed via a synchronous `ConsentManager` (`src/core/consent.ts`) shared across the queue, on-demand actions, and evaluation runner.
- Revoking consent synchronously flips the live consent flag, aborts tracked in-flight cloud `AbortController` requests, halts queued/waiting cloud tasks (moving them to manual review), and discards any late `in_cloud` responses before persistence.
- **Limitation**: Revocation prevents future requests and discards unpersisted responses, but cannot erase payloads that were already transmitted to an external cloud endpoint before revocation occurred.

---

## 4. PII Masking Choke Point

Before any payload (comment text, custom moderator rules, or explanation requests) is dispatched to Firebase AI Logic, it must pass through the fail-closed centralized masking choke point in `src/core/masking.ts` (`maskCloudPayload`).

### Masking Rules & Documented Limitations
- **Email Addresses**: Replaced with `[EMAIL]` (e.g. `user@example.com` $\rightarrow$ `[EMAIL]`).
- **User Handles**: Replaced with `[@USER]` (e.g. `@moderator_user` $\rightarrow$ `[@USER]`).
- **Phone Numbers**: Replaced with `[PHONE]` across single-line Indian (`+91`, `0`-prefixed) and international formats (8–15 digits with `+`/`00` prefix, 10–15 digits otherwise), while preserving IPv4 addresses, ISO dates/timestamps, UUIDs, and version/build numbers.
- **Credentials & URLs**: URL userinfo (`https://user:pass@host` $\rightarrow$ `https://[CREDENTIAL]@host`), Bearer/API tokens (`[TOKEN]`), and explicit `password=/secret=/otp=` fields (`[SECRET]`).
- **Street Addresses**: Conservative street-suffix patterns replaced with `[ADDRESS]`.
- **Regex Limitations**: Regex-based masking is defense-in-depth and cannot guarantee 100% recall across free-form names, obfuscated text, or unstructured context (hence Release A's synthetic-data-only policy). If masking throws, inference fails closed.

---

## 5. Local Client Storage (IndexedDB)

- All comment queues, moderator labels, custom rules, and performance metrics are persisted exclusively in the client's local browser via **IndexedDB** (`mquen_local_db`).
- There is **no backend database, no Firestore, and no server session**.
- Clearing browser storage or clicking "Clear Queue" completely purges all data from the device.

---

## 6. Pre-Conditions for Release B (Real Personal Data)

Before MQuen Local can be deployed to handle real community comments or production forum data, the following blockers must be addressed:
1. **Paid Enterprise API Terms**: Upgrade to a paid Gemini API tier with zero-data-retention agreements (disabling Google human review and model training).
2. **Advanced ML PII Redaction**: Implement context-aware Named Entity Recognition (NER) for names, locations, and addresses beyond basic regex patterns.
3. **Formal Regulatory Compliance**: Perform a comprehensive privacy impact assessment under the Digital Personal Data Protection (DPDP) Act 2023 (India) and GDPR (EU).
4. **User Authentication & Role-Based Access Control**: Require authenticated moderator accounts and session audit trails.
5. **Data Deletion Protocols**: Provide automated data purge mechanisms and GDPR data subject request workflows.
