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
- Consent can be revoked with a single click at any time via the header status badge.
- Revoking consent immediately halts all queued cloud processing tasks and falls back to local-only routing or manual review.

---

## 4. PII Masking Choke Point

Before any payload (comment text, custom moderator rules, or explanation requests) is dispatched to Firebase AI Logic, it must pass through the centralized masking choke point in `src/core/masking.ts`.

### Masking Rules
- **Email Addresses**: Replaced with `[EMAIL]` (e.g. `user@example.com` $\rightarrow$ `[EMAIL]`).
- **Phone Numbers**: Replaced with `[PHONE]` across standard international, dashed, spaced, and parenthesized formats.
- **User Handles**: Replaced with `[HANDLE]` (e.g. `@moderator_user` $\rightarrow$ `[HANDLE]`).

```typescript
// Centralized Choke Point in src/core/masking.ts
export function maskCloudPayload(text: string): string {
  let masked = text.replace(EMAIL_REGEX, '[EMAIL]');
  masked = masked.replace(PHONE_REGEX, '[PHONE]');
  masked = masked.replace(HANDLE_REGEX, '[HANDLE]');
  return masked;
}
```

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
