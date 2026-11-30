import { test, expect, Page } from '@playwright/test';

function attachRuntimeErrorTrap(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  return {
    assertZeroErrors: () => {
      expect(pageErrors, `Unexpected pageerror(s): ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `Unexpected console.error(s): ${consoleErrors.join(' | ')}`).toEqual([]);
    }
  };
}

test.describe('Rule Rehearsal & Privacy Gates (E2E)', () => {
  test('1.1 & 1.2: Consent OFF and legacy window.ai blocks all cloud requests, and EvalPage disables Run in cloud mode without consent', async ({
    page
  }) => {
    const trap = attachRuntimeErrorTrap(page);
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
    await page.selectOption('#eval-mode-select', { label: 'ONLY_ON_DEVICE (Local Gemma)' });
    await expect(page.locator('text=Cloud Consent Required')).not.toBeVisible();

    // Verify ZERO requests to firebasevertexai.googleapis.com occurred
    expect(cloudRequests).toEqual([]);
    trap.assertZeroErrors();
  });

  test('Rule Rehearsal: zero cloud calls with consent ON, discard preserves stored rules and comments', async ({
    page
  }) => {
    const trap = attachRuntimeErrorTrap(page);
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

    // Add a draft rule inside dialog using paired accessible label (#rehearsal-draft-rule-input)
    const input = dialog.getByLabel('Draft rule text');
    await expect(input).toHaveAttribute('id', 'rehearsal-draft-rule-input');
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
    trap.assertZeroErrors();
  });

  test('Rule Rehearsal: mid-run Cancel aborts cleanly and Use These Rules increments rulesVersion + shows offer banner', async ({
    page
  }) => {
    const trap = attachRuntimeErrorTrap(page);
    const cloudRequests: string[] = [];
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.includes('firebasevertexai.googleapis.com')) {
        cloudRequests.push(url);
      }
      route.continue();
    });

    await page.addInitScript(() => {
      (window as any).LanguageModel = class SlowMockLanguageModel {
        static async availability() {
          return 'readily';
        }
        static async create() {
          return new SlowMockLanguageModel();
        }
        async prompt() {
          await new Promise((r) => setTimeout(r, 140));
          return 'rule_break';
        }
        async destroy() {}
      };
    });

    await page.goto('/');

    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('mquen_local_db', 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction('comments', 'readwrite');
      const store = tx.objectStore('comments');
      const now = Date.now();
      for (const item of [
        { id: 'apply-app-1', text: 'Constructive feedback on the release', status: 'approved', humanLabel: 'ok', rulesVersion: 1, createdAt: now - 4000, attempts: 1 },
        { id: 'apply-app-2', text: 'Thanks for sharing these benchmarks', status: 'approved', humanLabel: 'ok', rulesVersion: 1, createdAt: now - 3000, attempts: 1 },
        { id: 'apply-rem-1', text: 'Join our telegram group now', status: 'removed', humanLabel: 'spam', rulesVersion: 1, createdAt: now - 2000, attempts: 1 },
        { id: 'apply-rem-2', text: 'Free crypto signals in bio', status: 'removed', humanLabel: 'spam', rulesVersion: 1, createdAt: now - 1000, attempts: 1 }
      ]) {
        store.put(item);
      }
      await new Promise<void>((resolve) => {
        tx.oncomplete = () => resolve();
      });
    });

    await page.reload();

    await page.click('button.rules-accordion-trigger');
    await page.click('button:has-text("Rehearse a Rule")');

    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('#rehearsal-modal-title')).toBeVisible();

    const draftInput = dialog.getByLabel('Draft rule text');
    await draftInput.fill('No unverified telegram links');
    await dialog.getByRole('button', { name: '+ Add Rule' }).click();
    await expect(dialog.locator('.rehearsal-rule-chip:has-text("No unverified telegram links")')).toBeVisible();

    // Start rehearsal and cancel mid-run
    await dialog.getByRole('button', { name: 'Start Rehearsal' }).click();
    const cancelBtn = dialog.getByRole('button', { name: 'Cancel' });
    await expect(cancelBtn).toBeVisible();
    await cancelBtn.click();

    await expect(cancelBtn).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Start Rehearsal' })).toBeEnabled();

    // Run to completion and apply via "Use These Rules"
    await dialog.getByRole('button', { name: 'Start Rehearsal' }).click();
    await expect(dialog.locator('.rehearsal-summary-grid')).toBeVisible({ timeout: 15000 });

    await dialog.getByRole('button', { name: 'Use These Rules' }).click();
    await expect(dialog).toHaveCount(0);

    await expect(page.locator('.rules-accordion-title')).toContainText('v2');
    await expect(page.locator('.rules-accordion-title')).toContainText('2 active');
    await expect(page.getByRole('status')).toContainText('Applied rehearsed rules (v2).');
    await expect(page.locator('.rules-offer-banner')).toContainText('Rules updated (v2):');

    const stored = await page.evaluate(() => ({
      rules: localStorage.getItem('mquen_rules'),
      version: localStorage.getItem('mquen_rules_version')
    }));
    expect(stored.version).toBe('2');
    expect(stored.rules).toContain('No unverified telegram links');
    expect(cloudRequests).toEqual([]);
    trap.assertZeroErrors();
  });

  test('Rule Rehearsal is disabled with clear reason when on-device model is unavailable', async ({
    page
  }) => {
    const trap = attachRuntimeErrorTrap(page);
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
    trap.assertZeroErrors();
  });
});
