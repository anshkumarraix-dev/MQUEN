import { test, expect } from '@playwright/test';

test.describe('Rule Rehearsal & Privacy Gates (E2E)', () => {
  test('1.1 & 1.2: Consent OFF and legacy window.ai blocks all cloud requests, and EvalPage disables Run in cloud mode without consent', async ({
    page
  }) => {
    const cloudRequests: string[] = [];
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.includes('firebasevertexai.googleapis.com')) {
        cloudRequests.push(url);
      }
      route.continue();
    });

    // Inject legacy window.ai without window.LanguageModel
    await page.addInitScript(() => {
      delete (window as any).LanguageModel;
      (window as any).ai = { languageModel: {} };
    });

    await page.goto('/');

    // 1.1 Verify on-device model status shows Unavailable
    await expect(page.locator('.status-pill--gemma-unsupported')).toBeVisible();

    // Verify Cloud Consent is OFF by default on load
    await expect(page.locator('button:has-text("Cloud Consent: Off (Local Only)")')).toBeVisible();

    // 1.2 Navigate to Eval Benchmark view
    await page.click('button:has-text("Eval Benchmark (/eval)")');
    await expect(page.locator('#eval-mode-select')).toBeVisible();

    // Select ONLY_IN_CLOUD mode while consent is OFF
    await page.selectOption('#eval-mode-select', { label: 'ONLY_IN_CLOUD (Cloud Gemini)' });

    // Run button MUST be disabled with warning banner visible
    const runBtn = page.locator('button:has-text("Run Benchmark")');
    await expect(runBtn).toBeDisabled();
    await expect(page.locator('text=Cloud Consent Required')).toBeVisible();

    // Switch to ONLY_ON_DEVICE mode -> Warning disappears
    await page.selectOption('#eval-mode-select', { label: 'ONLY_ON_DEVICE (Local CPU Gemma)' });
    await expect(page.locator('text=Cloud Consent Required')).not.toBeVisible();

    // Verify ZERO requests to firebasevertexai.googleapis.com occurred
    expect(cloudRequests).toEqual([]);
  });

  test('Rule Rehearsal: zero cloud calls with consent ON, discard preserves stored rules and comments', async ({
    page
  }) => {
    const cloudRequests: string[] = [];
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.includes('firebasevertexai.googleapis.com')) {
        cloudRequests.push(url);
      }
      route.continue();
    });

    // Provide mock LanguageModel for on-device Prompt API
    await page.addInitScript(() => {
      (window as any).LanguageModel = class MockLanguageModel {
        static async availability() {
          return 'readily';
        }
        static async create() {
          return new MockLanguageModel();
        }
        async prompt() {
          return 'rule_break';
        }
        async destroy() {}
      };
    });

    await page.goto('/');

    // Grant Cloud Consent for the session
    await page.click('button:has-text("Cloud Consent: Off (Local Only)")');
    await page.click('button:has-text("I Agree & Enable Cloud")');
    await expect(page.locator('button:has-text("Cloud Consent: Granted")')).toBeVisible();

    // Seed 2 approved and 2 removed comments into IndexedDB
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('mquen_local_db', 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction('comments', 'readwrite');
      const store = tx.objectStore('comments');
      const now = Date.now();
      const seedData = [
        { id: 'seed-app-1', text: 'Great contribution to the community', status: 'approved', humanLabel: 'ok', rulesVersion: 1, createdAt: now - 4000, attempts: 1 },
        { id: 'seed-app-2', text: 'Helpful analysis, thanks for sharing', status: 'approved', humanLabel: 'ok', rulesVersion: 1, createdAt: now - 3000, attempts: 1 },
        { id: 'seed-rem-1', text: 'Buy cheap crypto at http://scam.example', status: 'removed', humanLabel: 'spam', rulesVersion: 1, createdAt: now - 2000, attempts: 1 },
        { id: 'seed-rem-2', text: 'Join our telegram channel t.me/fake', status: 'removed', humanLabel: 'spam', rulesVersion: 1, createdAt: now - 1000, attempts: 1 }
      ];
      for (const item of seedData) {
        store.put(item);
      }
      await new Promise<void>((resolve) => {
        tx.oncomplete = () => resolve();
      });
    });

    // Reload page to populate queue from IndexedDB
    await page.reload();

    // Open Community Rules accordion
    await page.click('button.rules-accordion-trigger');
    await expect(page.locator('#community-rules-panel')).toHaveClass(/is-open/);

    // Click "Rehearse a Rule" button
    const rehearseBtn = page.locator('button:has-text("Rehearse a Rule")');
    await expect(rehearseBtn).toBeVisible();
    await rehearseBtn.click();

    // Verify Rehearsal modal opens
    const modal = page.locator('#rehearsal-modal-title');
    await expect(modal).toBeVisible();

    const dialog = page.locator('div[role="dialog"]');

    // Verify disclaimer is visible
    await expect(dialog.locator('.rehearsal-disclaimer')).toContainText('Evidence from');

    // Add a draft rule inside dialog
    const input = dialog.locator('input[placeholder*="Draft rule text"]');
    await input.fill('No telegram channel invitations');
    await dialog.locator('button:has-text("+ Add Rule")').click();

    // Verify draft rule chip added
    await expect(dialog.locator('.rehearsal-rule-chip:has-text("No telegram channel invitations")')).toBeVisible();

    // Click "Start Rehearsal" inside dialog
    const startBtn = dialog.locator('button:has-text("Start Rehearsal")');
    await expect(startBtn).toBeEnabled();
    await startBtn.click();

    // Wait for rehearsal completion
    await expect(dialog.locator('.rehearsal-summary-grid')).toBeVisible({ timeout: 15000 });

    // Verify zero cloud requests were made during rehearsal despite Cloud Consent being ON!
    expect(cloudRequests).toEqual([]);

    // Click "Discard" to close without applying
    await dialog.locator('button:has-text("Discard")').click();
    await expect(modal).not.toBeVisible();

    // Verify stored rules version is still v1 (unchanged)
    await expect(page.locator('.rules-accordion-title')).toContainText('v1');
  });

  test('Rule Rehearsal is disabled with clear reason when on-device model is unavailable', async ({
    page
  }) => {
    // Delete window.LanguageModel completely
    await page.addInitScript(() => {
      delete (window as any).LanguageModel;
      delete (window as any).ai;
    });

    await page.goto('/');

    // Open Community Rules
    await page.click('button.rules-accordion-trigger');
    await page.click('button:has-text("Rehearse a Rule")');

    // Verify modal is open and shows disabled alert
    await expect(page.locator('#rehearsal-modal-title')).toBeVisible();
    await expect(page.locator('.rehearsal-disabled-alert')).toContainText('On-device model is not supported');
    await expect(page.locator('button:has-text("Start Rehearsal")')).toHaveCount(0);
  });
});
