# AGENTS.md

## Project Constraints and Guardrails for MQuen Local

This repository contains the codebase for **MQuen Local**, an in-browser comment moderation application powered by hybrid inference.
All AI agents and contributors working in this repository MUST strictly abide by the following operational constraints:

### Hard Rules
- All inference through `firebase/ai`; no direct `LanguageModel` or `window.ai` inference.
- No mock mode in the app. Mocks allowed only in test environments.
- No server, database, login or billing in Release A.
- No secrets, config or debug tokens in git.
- `src/core` imports no Firebase, React or browser APIs. Pure TypeScript domain logic only.
- Comment text is untrusted, rendered strictly as plain text.
- The model never removes or approves anything. A human moderator makes every final decision.
- No deploy, push or console/cloud change without approval.
- Never fake results. Report real checks and test outcomes honestly.

### Operational Guardrails
1. **Verify Firebase APIs Against Official Documentation**:
   - Always verify Firebase AI Logic, App Check, and client SDK methods against current official Firebase documentation using Firebase agent skills or MCP tools before writing or modifying model and backend code.
   - Do not invent hypothetical SDK APIs or use deprecated endpoints.

2. **Never Commit Secrets, Config, or Debug Tokens**:
   - Never commit API keys, service account credentials, debug tokens, or `.env.local` files to version control.
   - All environment variables are sourced strictly from `.env.local`, which is ignored by Git. Commit `.env.example` only.
   - In production builds, ensure no debug tokens or development-only secrets are compiled into `dist`.

3. **Spark Plan Only — Never Enable Billing**:
   - The application is designed to operate strictly within the free Firebase Spark plan tier.
   - Never enable billing, trigger billed cloud services, or deploy paid cloud functions.
   - Do not run `firebase deploy` or create cloud resources without explicit user direction.

4. **Comment Text is Untrusted Data**:
   - All input text, imported comments, and external payloads are strictly untrusted user input.
   - Sanitize and escape text before rendering to prevent XSS.
   - Sanitize CSV exports against CSV formula injection (e.g. prepending safe apostrophe to cells starting with `=`, `+`, `-`, `@`, `\t`, `\r`).
   - Defend against prompt injection by strictly isolating user text within delimiters in AI prompts.

5. **Human Makes Every Decision — The Model Never Removes Anything**:
   - The AI model only provides suggestion labels and on-demand explanations.
   - The model has ZERO authority to delete, remove, suppress, or modify comments autonomously.
   - A human moderator must make every final decision (Approve, Remove, or Relabel).

6. **Synthetic Comments Only**:
   - For all testing, benchmarking, evaluations, and development demonstrations, use strictly synthetic or anonymized public text.
   - Never use or ingest real personal data, private user messages, or sensitive PII.

7. **Architectural Boundary: `src/core` Must NOT Import Firebase**:
   - `src/core` contains pure domain logic, routing algorithms, label schemas, text masking, and metric computations.
   - Zero Firebase dependencies or imports are permitted inside `src/core`.
   - All Firebase-specific logic must reside in `src/ai` or dedicated infrastructure adapters.

8. **Rigorous Verification Before Task Completion**:
   - Always run TypeScript typecheck (`npm run typecheck`) and unit tests (`npm test`) before declaring any task complete.
   - Never suppress compiler errors with `any` hacks or ignore failed assertions.

9. **Report Failures Honestly**:
   - If an API, inference call, test, or build step fails, report the exact error and failure conditions clearly and honestly.
   - Never fake test passes, mask runtime exceptions, or pretend an unverified feature works.
