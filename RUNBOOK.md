# Operational Runbook: MQuen Local

This runbook provides actionable procedures for volunteer moderators and administrators to resolve operational issues, service degradations, and configuration errors.

---

## 1. Incident: Firebase Cloud Quota Exhaustion (HTTP 429)

### Symptoms
- Comment cards display status `failed` with error badge `quota`.
- Console displays `RESOURCE_EXHAUSTED` or HTTP 429 errors from `firebasevertexai.googleapis.com`.
- Moderator notices cloud-bound comments accumulating in `failed` state.

### Immediate Action
1. **Switch to Local-Only Mode**: Click the **Cloud Consent** badge in the top navigation bar and select **"Revoke Cloud Consent"**. All queued items will instantly bypass the cloud and execute on-device via Gemma 4.
2. **Retry Failed Items**: Click **"Retry Failed"** in the queue actions bar to re-queue the failed items for local processing.

### Root Cause & Permanent Fix
- The free Firebase Spark plan provides up to 100 requests per minute (RPM) for Google AI Logic endpoints.
- If community volume exceeds Spark limits, configure per-user rate limits in the Google Cloud Console (`APIs & Services` $\rightarrow$ `Enabled APIs` $\rightarrow$ `Vertex AI in Firebase API` $\rightarrow$ `Quotas & System Limits`).

---

## 2. Incident: App Check Verification Failure

### Symptoms
- Cloud classification requests fail with `errorCode: 'app_check_failed'`.
- Error message: *"Firebase App Check attestation failed. Please refresh or verify domain registration."*

### Diagnostic Checklist
1. **Local Development**:
   - Ensure you are running in dev mode (`npm run dev`).
   - Configure both `VITE_RECAPTCHA_SITE_KEY` and `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN` in `.env.local` (either your registered UUID or `true` to generate one in DevTools Console — no placeholder token fallback is permitted).
   - Register the debug token in the Firebase Console under **App Check** $\rightarrow$ **Apps** $\rightarrow$ **Manage Debug Tokens**.
2. **Production Hosting**:
   - Verify `VITE_RECAPTCHA_SITE_KEY` in `.env.local` is a valid reCAPTCHA Enterprise key.
   - Verify that your production domain (e.g. `mquen-ark10e07.web.app`) is added to the **Authorized Domains** list in both Google Cloud reCAPTCHA Console and Firebase App Check.

---

## 3. Incident: On-Device Gemma 4 Model Fails to Initialize

### Symptoms
- The header status shows `Gemma: Not Initialized`.
- Clicking **"Init Local Gemma"** results in `device_unavailable` or download hangs at 0%.

### Resolution Steps
1. **Verify Chrome Version**: Ensure Google Chrome is version 158 or higher.
2. **Verify Chrome Flags**:
   - Navigate to `chrome://flags/#gemma4-for-built-in-ai` $\rightarrow$ verify set to **Enabled**.
   - Navigate to `chrome://flags/#prompt-api-for-gemini-nano` $\rightarrow$ verify set to **Enabled**.
   - Relaunch the browser.
3. **Inspect Component Downloader**:
   - Navigate to `chrome://components`.
   - Locate **Optimization Guide On Device Model**.
   - Click **Check for update**. Ensure the status shows *Up-to-date* and size > 1 GB.
4. **Hardware Storage Check**:
   - Ensure the host drive has at least **5 GB of free disk space** for model weights.

---

## 4. Incident: Network Outage / Offline Operation

### Symptoms
- Header displays red badge `● Offline`.
- Long comments or non-Latin script items enter `waiting_network` status.

### Operational Behavior
- **Zero Interruption for Local Comments**: All English comments $\le$ 1000 characters continue processing normally on the local Gemma model.
- **Automatic Resume**: When internet connectivity is restored, the queue runner automatically detects `online` event and resumes processing items held in `waiting_network`.

---

## 5. Procedure: Firebase Hosting Rollback

If a new production release exhibits unexpected bugs or crashes:

### Option A: Firebase Console (Fastest)
1. Go to the [Firebase Console](https://console.firebase.google.com/project/mquen-ark10e07/hosting/sites).
2. Click **Hosting** in the left sidebar.
3. In the **Release history** table, locate the previous working release.
4. Click the three dots menu ($\dots$) and select **Rollback**.

### Option B: Firebase CLI
```bash
# Clone the previous stable release version back to the live target
firebase hosting:clone mquen-ark10e07:<PREVIOUS_VERSION_ID> mquen-ark10e07:live
```
