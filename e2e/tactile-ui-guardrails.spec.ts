import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(process.cwd());
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function trackRuntimeErrors(page: Page): () => void {
  const errors: string[] = [];

  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });

  return () => {
    expect(errors, `Unexpected runtime/console errors:\n${errors.join('\n')}`).toEqual([]);
  };
}

async function seedIndexedDbComments(
  page: Page,
  records: Array<Record<string, unknown>>
): Promise<void> {
  await page.evaluate(async (items) => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('mquen_local_db', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('comments')) {
          const store = db.createObjectStore('comments', { keyPath: 'id' });
          store.createIndex('status', 'status', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('comments', 'readwrite');
        const store = tx.objectStore('comments');
        for (const item of items) {
          store.put(item);
        }
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error || new Error('IndexedDB seed transaction failed'));
      };
      req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
    });
  }, records);
}

function collectFilesRecursive(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

test.describe('F1: R1 Competitive Audit Deliverables & PNG Integrity', () => {
  test('verifies docs/competitive-audit.md and all 6 platform PNG screenshots', () => {
    const auditPath = path.join(REPO_ROOT, 'docs', 'competitive-audit.md');
    const screenshotsDir = path.join(REPO_ROOT, 'docs', 'screenshots');

    expect(fs.existsSync(auditPath)).toBe(true);
    const auditMd = fs.readFileSync(auditPath, 'utf8');
    expect(auditMd.trim().length).toBeGreaterThan(500);

    // Must document all 6 required platforms, gated/retired views, and MQuen Local comparison
    const requiredPlatforms = [
      'Perspective API',
      'OpenAI Moderation',
      'Azure AI Content Safety',
      'Bodyguard.ai',
      'Besedo / Implio',
      'Discourse AI'
    ];
    for (const platform of requiredPlatforms) {
      expect(auditMd).toContain(platform);
    }
    expect(auditMd).toMatch(/Gated|Retired/i);
    expect(auditMd).toContain('MQuen Local');

    // Extract all markdown screenshot references (screenshots/<name>.png)
    const linkMatches = Array.from(
      auditMd.matchAll(/!\[[^\]]*\]\((screenshots\/[^)\s]+\.png)\)/g),
      (m) => m[1]
    );
    const uniqueRefs = Array.from(new Set(linkMatches));
    expect(uniqueRefs.length).toBeGreaterThanOrEqual(6);

    for (const relPath of uniqueRefs) {
      const fileName = relPath.replace(/^screenshots\//, '');
      const absPath = path.join(screenshotsDir, fileName);
      expect(fs.existsSync(absPath), `Missing referenced screenshot: ${absPath}`).toBe(true);
      const buf = fs.readFileSync(absPath);
      expect(buf.byteLength, `Empty screenshot: ${absPath}`).toBeGreaterThan(0);
      expect(
        buf.subarray(0, 8).equals(PNG_MAGIC),
        `Invalid PNG magic header in ${absPath}`
      ).toBe(true);
    }

    // Verify every PNG under docs/screenshots/ is referenced in competitive-audit.md
    const diskPngs = fs
      .readdirSync(screenshotsDir)
      .filter((name) => name.toLowerCase().endsWith('.png'));
    expect(diskPngs.length).toBeGreaterThanOrEqual(6);
    for (const png of diskPngs) {
      expect(uniqueRefs).toContain(`screenshots/${png}`);
    }
  });
});

test.describe('F2: Tactile Ink-Ripple & Spring-Press (TactileButton)', () => {
  test('spawns and cleans up .tactile-ripple on pointerdown and ignores disabled & right-click', async ({
    page
  }) => {
    const assertNoErrors = trackRuntimeErrors(page);
    await page.goto('/');

    const pauseBtn = page.getByRole('button', { name: 'Pause Queue' });
    await expect(pauseBtn).toBeVisible();

    const box = await pauseBtn.boundingBox();
    expect(box).not.toBeNull();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;

    // Left pointerdown spawns ripple; mouseup + animation cleans it up
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: 'left' });
    await expect(pauseBtn.locator('.tactile-ripple[data-ripple="true"]')).toHaveCount(1);
    await page.mouse.up({ button: 'left' });
    await expect(pauseBtn.locator('.tactile-ripple')).toHaveCount(0);

    // Right-click must NOT spawn ripples
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: 'right' });
    await page.mouse.up({ button: 'right' });
    await expect(pauseBtn.locator('.tactile-ripple')).toHaveCount(0);

    // Disabled TactileButton must NOT spawn ripples
    await page.getByRole('button', { name: '+ Load 20 Synthetic Samples' }).click();
    const firstApprove = page.getByRole('button', { name: '✓ Approve' }).first();
    await firstApprove.click();
    const disabledApprove = page.locator('button:disabled:has-text("✓ Approve")').first();
    await expect(disabledApprove).toBeDisabled();

    await disabledApprove.dispatchEvent('pointerdown', { button: 0, bubbles: true });
    await expect(disabledApprove.locator('.tactile-ripple')).toHaveCount(0);

    assertNoErrors();
  });

  test('spawns .tactile-ripple and data-pressed="true" on Space and Enter, then cleans up', async ({
    page
  }) => {
    const assertNoErrors = trackRuntimeErrors(page);
    await page.goto('/');

    const toggleBtn = page.getByRole('button', { name: /Pause Queue|Resume Queue/ });
    await toggleBtn.focus();
    await expect(toggleBtn).toBeFocused();

    // Space keydown -> data-pressed="true" + ripple; keyup -> cleanup
    await page.keyboard.down(' ');
    await expect(toggleBtn).toHaveAttribute('data-pressed', 'true');
    await expect(toggleBtn.locator('.tactile-ripple[data-ripple="true"]')).toHaveCount(1);
    await page.keyboard.up(' ');
    await expect(page.getByRole('button', { name: 'Resume Queue' })).toBeVisible();
    await expect(toggleBtn.locator('.tactile-ripple')).toHaveCount(0);

    // Enter keydown -> data-pressed="true" + ripple; keyup -> cleanup
    await page.keyboard.down('Enter');
    await expect(toggleBtn).toHaveAttribute('data-pressed', 'true');
    await expect(toggleBtn.locator('.tactile-ripple[data-ripple="true"]')).toHaveCount(1);
    await page.keyboard.up('Enter');
    await expect(page.getByRole('button', { name: 'Pause Queue' })).toBeVisible();
    await expect(toggleBtn.locator('.tactile-ripple')).toHaveCount(0);

    assertNoErrors();
  });

  test('respects prefers-reduced-motion: reduce with 0 ripples and disabled CSS motion', async ({
    page
  }) => {
    const assertNoErrors = trackRuntimeErrors(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');

    const reducedMatches = await page.evaluate(
      () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
    expect(reducedMatches).toBe(true);

    const pauseBtn = page.getByRole('button', { name: 'Pause Queue' });
    const box = await pauseBtn.boundingBox();
    expect(box).not.toBeNull();

    // Pointerdown under reduced motion spawns 0 ripples
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down({ button: 'left' });
    await expect(pauseBtn.locator('.tactile-ripple')).toHaveCount(0);
    await page.mouse.up({ button: 'left' });

    // Computed CSS animationName & transitionDuration are disabled
    const styles = await pauseBtn.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        animationName: cs.animationName,
        transitionDuration: cs.transitionDuration
      };
    });
    expect(styles.animationName).toBe('none');
    expect(styles.transitionDuration).toBe('0s');

    // Keyboard Enter under reduced motion spawns 0 ripples and transform remains none
    await pauseBtn.focus();
    await page.keyboard.down('Enter');
    await expect(pauseBtn.locator('.tactile-ripple')).toHaveCount(0);
    const pressedTransform = await pauseBtn.evaluate((el) => getComputedStyle(el).transform);
    expect(pressedTransform).toBe('none');
    await page.keyboard.up('Enter');

    assertNoErrors();
  });
});

test.describe('F3: Interactive Queue Triage & Human-Only Decisions', () => {
  test('filter chips, search, Reset Filters, and human-only non-auto-decision invariant', async ({
    page
  }) => {
    const assertNoErrors = trackRuntimeErrors(page);
    await page.goto('/');

    // Load 20 synthetic samples
    await page.getByRole('button', { name: '+ Load 20 Synthetic Samples' }).click();
    await expect(page.getByRole('heading', { name: 'Moderation Queue (20)' })).toBeVisible();

    // Add 1 Devanagari comment via Add / Import Comments modal (routes to manual -> needs_review)
    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    await page.locator('#paste-comments-textarea').fill('नमस्ते दुनिया');
    await page.getByRole('button', { name: 'Add to Queue' }).click();

    // Wait for queue processing to settle and verify Needs Review (1)
    const needsReviewChip = page.getByRole('button', { name: /Needs Review \(1\)/ });
    await expect(needsReviewChip).toBeVisible();
    await expect(page.getByRole('button', { name: 'All (21)' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    // Human-only guardrail: model NEVER autonomously approves or removes
    await expect(page.getByRole('button', { name: 'Approved (0)' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Removed (0)' })).toBeVisible();

    // Filter chip: Needs Review (1)
    await needsReviewChip.click();
    await expect(needsReviewChip).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'Moderation Queue (1)' })).toBeVisible();
    await expect(page.locator('.comment-body-text', { hasText: 'नमस्ते दुनिया' })).toBeVisible();

    // Filter chip: Flagged (0) -> filtered empty state + Reset Filters
    const flaggedChip = page.getByRole('button', { name: 'Flagged (0)' });
    await flaggedChip.click();
    await expect(flaggedChip).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.getByText('No comments match the current filter or search query.')
    ).toBeVisible();
    await page.getByRole('button', { name: 'Reset Filters' }).click();
    await expect(page.getByRole('button', { name: 'All (21)' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(page.getByRole('heading', { name: 'Moderation Queue (21)' })).toBeVisible();

    // Search filter + no-match Reset Filters
    const searchBox = page.getByRole('searchbox', { name: 'Search comments' });
    await searchBox.fill('नमस्ते');
    await expect(page.getByRole('heading', { name: 'Moderation Queue (1)' })).toBeVisible();

    await searchBox.fill('__no_such_comment_match__');
    await expect(
      page.getByText('No comments match the current filter or search query.')
    ).toBeVisible();
    await page.getByRole('button', { name: 'Reset Filters' }).click();
    await expect(searchBox).toHaveValue('');
    await expect(page.getByRole('heading', { name: 'Moderation Queue (21)' })).toBeVisible();

    assertNoErrors();
  });

  test('Relabel persists across reload and Batch Triage Bar requires explicit human action', async ({
    page
  }) => {
    const assertNoErrors = trackRuntimeErrors(page);
    await page.goto('/');

    await page.getByRole('button', { name: '+ Load 20 Synthetic Samples' }).click();
    await expect(page.getByRole('heading', { name: 'Moderation Queue (20)' })).toBeVisible();

    // Batch Triage Bar is absent when 0 cards are checked
    await expect(page.locator('.batch-triage-bar')).toHaveCount(0);

    // Relabel first card and verify status remains non-approved/non-removed and persists via IndexedDB
    const firstCard = page.locator('.comment-card').first();
    const firstRelabel = firstCard.getByLabel('Relabel:');
    const firstSelectId = await firstRelabel.getAttribute('id');
    expect(firstSelectId).toBeTruthy();

    await firstRelabel.selectOption('spam');
    await expect(firstRelabel).toHaveValue('spam');
    await expect(page.getByRole('button', { name: 'Approved (0)' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Removed (0)' })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Moderation Queue (20)' })).toBeVisible();
    await expect(page.locator(`#${firstSelectId}`)).toHaveValue('spam');

    // Batch Triage Bar mounts when cards are checked
    const checkboxes = page.locator('.card-select-checkbox');
    await checkboxes.nth(0).check();
    await checkboxes.nth(1).check();

    const batchBar = page.locator('.batch-triage-bar');
    await expect(batchBar).toBeVisible();
    await expect(batchBar).toContainText('2 comments selected');
    await expect(batchBar.getByRole('button', { name: 'Approve Selected' })).toBeVisible();
    await expect(
      batchBar.getByRole('button', { name: 'Remove Selected (in this app only)' })
    ).toBeVisible();
    await expect(batchBar.getByRole('button', { name: 'Clear Selection' })).toBeVisible();

    // Clear Selection unmounts bar without changing decisions
    await batchBar.getByRole('button', { name: 'Clear Selection' }).click();
    await expect(batchBar).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Approved (0)' })).toBeVisible();

    // Batch Approve
    await checkboxes.nth(0).check();
    await checkboxes.nth(1).check();
    await batchBar.getByRole('button', { name: 'Approve Selected' }).click();
    await expect(page.getByRole('status')).toContainText('Approved 2 selected comment(s).');
    await expect(page.getByRole('button', { name: 'Approved (2)' })).toBeVisible();
    await expect(batchBar).toHaveCount(0);

    // Batch Remove (in this app only)
    await checkboxes.nth(0).check();
    await batchBar.getByRole('button', { name: 'Remove Selected (in this app only)' }).click();
    await expect(page.getByRole('status')).toContainText(
      'Removed 1 selected comment(s) in this app only.'
    );
    await expect(page.getByRole('button', { name: 'Removed (1)' })).toBeVisible();

    assertNoErrors();
  });

  test('keyboard triage (j/k/a/r/?) enforces input, select, and modal focus guards', async ({
    page
  }) => {
    const assertNoErrors = trackRuntimeErrors(page);
    await page.goto('/');

    await page.getByRole('button', { name: '+ Load 20 Synthetic Samples' }).click();
    await expect(page.getByRole('heading', { name: 'Moderation Queue (20)' })).toBeVisible();

    // Guard 1: Search input blocks j/k/a/r/?
    const searchBox = page.getByRole('searchbox', { name: 'Search comments' });
    await searchBox.focus();
    await page.keyboard.press('j');
    await page.keyboard.press('a');
    await page.keyboard.press('r');
    await page.keyboard.press('?');
    await expect(page.locator('#shortcuts-title')).toHaveCount(0);
    await expect(page.locator('.comment-card--focused[data-focused="true"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Approved (0)' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Removed (0)' })).toBeVisible();
    await searchBox.fill('');
    await searchBox.blur();

    // Guard 2: Relabel <select> blocks j/a/r/?
    const firstRelabel = page.locator('.comment-card').first().getByLabel('Relabel:');
    await firstRelabel.focus();
    await page.keyboard.press('j');
    await page.keyboard.press('a');
    await page.keyboard.press('r');
    await page.keyboard.press('?');
    await expect(page.locator('#shortcuts-title')).toHaveCount(0);
    await expect(page.locator('.comment-card--focused[data-focused="true"]')).toHaveCount(0);
    await firstRelabel.blur();

    // Guard 3: Open modal blocks shortcuts
    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    await expect(page.locator('#add-comments-title')).toBeVisible();
    await page.keyboard.press('j');
    await page.keyboard.press('a');
    await page.keyboard.press('r');
    await page.keyboard.press('?');
    await expect(page.locator('#shortcuts-title')).toHaveCount(0);
    await expect(page.locator('.comment-card--focused[data-focused="true"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#add-comments-title')).toHaveCount(0);

    // Move focus to non-editable body/container
    await page.locator('#main-content').focus();

    // '?' opens Keyboard Shortcuts modal, Escape closes it
    await page.keyboard.press('?');
    await expect(page.locator('#shortcuts-title')).toContainText('Keyboard Triage Shortcuts');
    await page.keyboard.press('Escape');
    await expect(page.locator('#shortcuts-title')).toHaveCount(0);

    // 'j' / 'k' navigate focused card; 'a' approves; 'r' removes
    const cards = page.locator('.comment-card');
    await page.keyboard.press('j');
    await expect(cards.nth(0)).toHaveClass(/comment-card--focused/);
    await expect(cards.nth(0)).toHaveAttribute('data-focused', 'true');

    await page.keyboard.press('j');
    await expect(cards.nth(1)).toHaveAttribute('data-focused', 'true');
    await expect(cards.nth(0)).not.toHaveAttribute('data-focused', 'true');

    await page.keyboard.press('k');
    await expect(cards.nth(0)).toHaveAttribute('data-focused', 'true');

    // Approve focused card with 'a'
    await page.keyboard.press('a');
    await expect(page.getByRole('button', { name: 'Approved (1)' })).toBeVisible();
    await expect(page.getByText('✓ APPROVED').first()).toBeVisible();

    // Focus next card and remove with 'r'
    await page.keyboard.press('j');
    await page.keyboard.press('r');
    await expect(page.getByRole('button', { name: 'Removed (1)' })).toBeVisible();
    await expect(page.getByText('✕ REMOVED').first()).toBeVisible();

    assertNoErrors();
  });

  test('Tier 3: recovers stuck running IndexedDB items, filters Flagged, explains, and handles Offline mode', async ({
    page,
    context
  }) => {
    const assertNoErrors = trackRuntimeErrors(page);
    await page.goto('/');

    const now = Date.now();
    await seedIndexedDbComments(page, [
      {
        id: 'seed-running-1',
        text: 'Recovered previously running comment',
        status: 'running',
        attempts: 0,
        rulesVersion: 1,
        createdAt: now
      },
      {
        id: 'seed-flagged-1',
        text: 'Buy cheap crypto signals now at guaranteed profit!',
        status: 'needs_review',
        route: 'only_device',
        routeReason: 'Local classification flagged spam',
        modelLabel: 'spam',
        source: 'on_device',
        latencyMs: 42,
        attempts: 1,
        rulesVersion: 1,
        createdAt: now - 10
      }
    ]);

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Moderation Queue (2)' })).toBeVisible();

    // Stuck 'running' item is automatically recovered (never stays stuck in 'Running...')
    await expect(page.locator('.status-badge--running')).toHaveCount(0);

    // Flagged (1) filter chip surfaces the spam-labeled item
    const flaggedChip = page.getByRole('button', { name: 'Flagged (1)' });
    await expect(flaggedChip).toBeVisible();
    await flaggedChip.click();
    await expect(flaggedChip).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: 'Moderation Queue (1)' })).toBeVisible();

    // On-demand Explain renders cleanly with local fallback notice (0 runtime errors)
    await page.getByRole('button', { name: 'Explain' }).click();
    await expect(page.locator('.comment-explanation-box')).toContainText('Reason:');

    // Offline state disables Check in Cloud and updates header + gate guidance
    await context.setOffline(true);
    await expect(page.locator('.status-pill--offline')).toContainText('Offline');
    await expect(page.locator('.gate-guidance-strip')).toContainText('Browser is offline.');
    await expect(page.getByRole('button', { name: 'Check in Cloud' })).toBeDisabled();
    await context.setOffline(false);
    await expect(page.locator('.status-pill--online')).toContainText('Online');

    assertNoErrors();
  });
});

test.describe('F4: Purposeful Motion, Modals, Accordion & Toasts', () => {
  test('Community Rules accordion toggles, adds/deletes rules, caps at 5, and recovers from corrupt JSON', async ({
    page
  }) => {
    const assertNoErrors = trackRuntimeErrors(page);
    await page.goto('/');

    const trigger = page.locator('button.rules-accordion-trigger');
    const panel = page.locator('#community-rules-panel');
    const ruleInput = page.locator('#new-rule-input');

    // Starts collapsed with disabled inputs
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(panel).toHaveAttribute('aria-hidden', 'true');
    await expect(ruleInput).toBeDisabled();

    // Click expands accordion and enables input
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(panel).toHaveAttribute('aria-hidden', 'false');
    await expect(ruleInput).toBeEnabled();

    // Add custom rule -> rulesVersion increments + Re-run Unreviewed offer banner appears
    await ruleInput.fill('No unsolicited Telegram or Discord invite links');
    await page.getByRole('button', { name: '+ Add Rule' }).click();

    await expect(trigger).toContainText('Community Rules (v2): 2 active (max 5)');
    const offerBanner = page.locator('.rules-offer-banner');
    await expect(offerBanner).toBeVisible();
    await expect(offerBanner).toContainText('Rules updated (v2)');

    // Clicking Re-run Unreviewed dismisses banner
    await offerBanner.getByRole('button', { name: 'Re-run Unreviewed' }).click();
    await expect(offerBanner).toHaveCount(0);

    // Add up to 5 rules -> input hides at max 5
    for (let i = 3; i <= 5; i++) {
      await ruleInput.fill(`Custom moderation rule #${i}`);
      await page.getByRole('button', { name: '+ Add Rule' }).click();
    }
    await expect(trigger).toContainText('5 active (max 5)');
    await expect(ruleInput).toHaveCount(0);

    // Delete 1 rule -> re-enables input and shows offer banner -> Dismiss works
    await page.getByRole('button', { name: 'Delete Rule' }).first().click();
    await expect(trigger).toContainText('4 active (max 5)');
    await expect(ruleInput).toBeVisible();
    await offerBanner.getByRole('button', { name: 'Dismiss' }).click();
    await expect(offerBanner).toHaveCount(0);

    // Corrupted mquen_rules localStorage JSON recovers gracefully without errors
    await page.evaluate(() => {
      localStorage.setItem('mquen_rules', '{corrupted-json');
    });
    await page.reload();
    await expect(page.locator('button.rules-accordion-trigger')).toContainText('0 active (max 5)');

    assertNoErrors();
  });

  test('AccessibleModal focus trap, Escape close, and focus restoration across all 4 modals + ToastBanner', async ({
    page
  }) => {
    const assertNoErrors = trackRuntimeErrors(page);
    await page.goto('/');

    // 1. Add / Import Comments Modal: Enter open, focus inside, Shift+Tab / Tab trap, Escape + focus restore
    const addBtn = page.getByRole('button', { name: '+ Add / Import Comments' });
    await addBtn.focus();
    await page.keyboard.press('Enter');

    const addDialog = page.getByRole('dialog');
    await expect(addDialog).toBeVisible();
    await expect(addDialog).toHaveAttribute('aria-modal', 'true');
    await expect(addDialog).toHaveAttribute('aria-labelledby', 'add-comments-title');

    const dismissDialogBtn = addDialog.getByRole('button', { name: 'Dismiss dialog' });
    const cancelBtn = addDialog.getByRole('button', { name: 'Cancel' });
    await expect(dismissDialogBtn).toBeFocused();

    // Shift+Tab from first focusable wraps to last enabled focusable (Cancel)
    await page.keyboard.press('Shift+Tab');
    await expect(cancelBtn).toBeFocused();

    // Tab from last enabled focusable wraps back to Dismiss dialog
    await page.keyboard.press('Tab');
    await expect(dismissDialogBtn).toBeFocused();

    // Escape closes and restores focus to trigger button
    await page.keyboard.press('Escape');
    await expect(addDialog).toHaveCount(0);
    await expect(addBtn).toBeFocused();

    // 2. Cloud Consent Modal: Grant, toast dismiss, reload persistence, Revoke
    const consentBtn = page.getByRole('button', { name: /Cloud Consent: Off/ });
    await consentBtn.click();
    const consentDialog = page.getByRole('dialog');
    await expect(consentDialog).toHaveAttribute('aria-labelledby', 'consent-title');
    await consentDialog.getByRole('button', { name: 'I Agree & Enable Cloud' }).click();

    await expect(consentDialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Cloud Consent: Granted/ })).toBeVisible();
    const statusToast = page.getByRole('status');
    await expect(statusToast).toContainText('Cloud consent enabled for fallback classification.');
    await statusToast.getByRole('button', { name: 'Dismiss notification' }).click();
    await expect(statusToast).toHaveCount(0);

    // Consent persists across reload, then revoke cleanly
    await page.reload();
    const grantedBtn = page.getByRole('button', { name: /Cloud Consent: Granted/ });
    await expect(grantedBtn).toBeVisible();
    await grantedBtn.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Revoke Cloud Consent' }).click();
    await expect(page.getByRole('button', { name: /Cloud Consent: Off/ })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Cloud consent revoked.');

    // 3. Clear All Confirmation Modal: Cancel preserves queue, Confirm Clear All clears queue + toast
    await page.getByRole('button', { name: '+ Load 20 Synthetic Samples' }).click();
    await expect(page.getByRole('heading', { name: 'Moderation Queue (20)' })).toBeVisible();

    const clearBtn = page.getByRole('button', { name: 'Clear All' });
    await clearBtn.click();
    const clearDialog = page.getByRole('dialog');
    await expect(clearDialog).toHaveAttribute('aria-labelledby', 'clear-confirm-title');
    await clearDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('heading', { name: 'Moderation Queue (20)' })).toBeVisible();

    await clearBtn.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm Clear All' }).click();
    await expect(page.getByRole('heading', { name: 'Moderation Queue (0)' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText(
      'Cleared all comments from local IndexedDB.'
    );

    // 4. Keyboard Shortcuts Modal via header button + Escape focus restoration
    const shortcutsBtn = page.getByRole('button', { name: 'Keyboard shortcuts' });
    await shortcutsBtn.focus();
    await page.keyboard.press('Enter');
    const shortcutsDialog = page.getByRole('dialog');
    await expect(shortcutsDialog).toHaveAttribute('aria-labelledby', 'shortcuts-title');
    await page.keyboard.press('Escape');
    await expect(shortcutsDialog).toHaveCount(0);
    await expect(shortcutsBtn).toBeFocused();

    assertNoErrors();
  });
});

test.describe('F5: Accessibility, Tap Targets, Responsive Reflow & /eval Benchmark', () => {
  test('verifies landmarks, skip link, progressbar, >=44px tap targets, and 0 overflow at 1440x900 & 375x812', async ({
    page
  }) => {
    const assertNoErrors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // Document language, landmarks, single H1, skip link
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('header.app-header')).toHaveCount(1);
    await expect(page.locator('main#main-content')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toContainText('MQuen Local');

    const skipLink = page.locator('a.skip-link[href="#main-content"]');
    await expect(skipLink).toHaveText('Skip to main content');
    await skipLink.focus();
    await expect(skipLink).toBeFocused();
    await page.keyboard.press('Enter');
    const activeId = await page.evaluate(() => document.activeElement?.id);
    expect(activeId).toBe('main-content');

    // Progressbar ARIA contract
    const progressBar = page.getByRole('progressbar', { name: 'Moderation queue progress' });
    await expect(progressBar).toHaveAttribute('aria-valuemin', '0');
    await expect(progressBar).toHaveAttribute('aria-valuemax', '100');
    const valNow = Number(await progressBar.getAttribute('aria-valuenow'));
    expect(valNow).toBeGreaterThanOrEqual(0);
    expect(valNow).toBeLessThanOrEqual(100);

    // #import-comments-file tap target >= 44px inside Add modal
    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    const fileInputBox = await page.locator('#import-comments-file').boundingBox();
    expect(fileInputBox).not.toBeNull();
    expect(fileInputBox!.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');

    // Load 20 samples and check desktop + mobile overflow and >=44px touch targets
    await page.getByRole('button', { name: '+ Load 20 Synthetic Samples' }).click();
    await expect(page.getByRole('heading', { name: 'Moderation Queue (20)' })).toBeVisible();

    for (const vp of [
      { width: 1440, height: 900 },
      { width: 375, height: 812 }
    ]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
      }));
      expect(
        overflow.scrollWidth,
        `Horizontal overflow in Queue view at ${vp.width}x${vp.height}`
      ).toBeLessThanOrEqual(overflow.innerWidth);
    }

    // Verify >=44px tap targets on mobile 375x812
    const targetSelectors = [
      '.action-toolbar .tactile-btn',
      '.filter-chip',
      '.card-select-label',
      '.comment-actions__buttons .tactile-btn'
    ];
    for (const sel of targetSelectors) {
      const box = await page.locator(sel).first().boundingBox();
      expect(box, `Missing boundingBox for ${sel}`).not.toBeNull();
      expect(box!.height, `Height < 44px for ${sel}`).toBeGreaterThanOrEqual(44);
    }

    // Navigate to /eval, check single H1, paired labels, zero literal LaTeX '$', and zero overflow
    await page.getByRole('button', { name: 'Eval Benchmark (/eval)' }).click();
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1#eval-page-title')).toContainText(
      'In-Browser Evaluation Benchmark (/eval)'
    );
    await expect(page.getByLabel('Dataset Split:')).toHaveAttribute('id', 'eval-split-select');
    await expect(page.getByLabel('Inference Mode:')).toHaveAttribute('id', 'eval-mode-select');

    const evalMainText = await page.locator('main#main-content').innerText();
    expect(evalMainText).not.toMatch(/\$\\(?:ge|le)|\\ge\b|\\le\b/);

    for (const vp of [
      { width: 375, height: 812 },
      { width: 1440, height: 900 }
    ]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
      }));
      expect(
        overflow.scrollWidth,
        `Horizontal overflow in /eval view at ${vp.width}x${vp.height}`
      ).toBeLessThanOrEqual(overflow.innerWidth);
    }

    await page.getByRole('button', { name: '← Back to Queue' }).first().click();
    await expect(page.locator('h1')).toContainText('MQuen Local');

    assertNoErrors();
  });

  test('Tier 4: runs /eval benchmark on tune split (ONLY_ON_DEVICE) and exercises clipboard copy status & error toasts', async ({
    page,
    context
  }) => {
    const assertNoErrors = trackRuntimeErrors(page);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    await page.getByRole('button', { name: 'Eval Benchmark (/eval)' }).click();
    await page.getByLabel('Dataset Split:').selectOption('tune');
    await page.getByLabel('Inference Mode:').selectOption('only_on_device');

    await page.getByRole('button', { name: 'Run Benchmark' }).click();

    await expect(page.getByRole('status')).toContainText('Benchmark finished for 30 comments.');
    await expect(page.getByText('Accuracy (95% Wilson)')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Generated RESULTS.md Preview' })).toBeVisible();
    await expect(page.locator('.eval-preview-pre')).toContainText('# MQuen Local');

    // Copy success -> role="status"
    const copyBtn = page.getByRole('button', { name: 'Copy Markdown to Clipboard' });
    await copyBtn.click();
    await expect(page.getByRole('status')).toContainText('RESULTS.md copied to clipboard.');

    // Copy rejection -> role="alert"
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: () => Promise.reject(new Error('Clipboard write denied by policy'))
        }
      });
    });
    await copyBtn.click();
    await expect(page.getByRole('alert').filter({ hasText: 'Copy failed:' })).toBeVisible();

    assertNoErrors();
  });
});

test.describe('F6: Security & AGENTS.md Guardrails', () => {
  test('static R3 scan confirms pure src/core and zero unsafe DOM/mock/secret patterns in src/', () => {
    const coreDir = path.join(REPO_ROOT, 'src', 'core');
    const coreFiles = fs
      .readdirSync(coreDir)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
    expect(coreFiles.length).toBeGreaterThan(0);

    const forbiddenCoreImport = /from\s+['"](?:firebase|react|vite)[^'"]*['"]/;
    const forbiddenCoreBrowserApi = /\b(?:window|document|navigator|indexedDB|localStorage)\s*\./;
    for (const file of coreFiles) {
      const content = fs.readFileSync(path.join(coreDir, file), 'utf8');
      expect(content, `Forbidden external import in src/core/${file}`).not.toMatch(
        forbiddenCoreImport
      );
      expect(content, `Forbidden browser global access in src/core/${file}`).not.toMatch(
        forbiddenCoreBrowserApi
      );
    }

    const srcFiles = collectFilesRecursive(path.join(REPO_ROOT, 'src')).filter((f) =>
      /\.(ts|tsx)$/.test(f)
    );
    for (const filePath of srcFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content, `Forbidden dangerouslySetInnerHTML in ${filePath}`).not.toContain(
        'dangerouslySetInnerHTML'
      );
      expect(content, `Forbidden innerHTML in ${filePath}`).not.toContain('innerHTML');
      expect(content, `Forbidden mockMode in ${filePath}`).not.toContain('mockMode');
      expect(content, `Potential hardcoded API key in ${filePath}`).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
    }
  });

  test('renders XSS payloads strictly as plain text and sanitizes CSV export against formula injection', async ({
    page
  }) => {
    const assertNoErrors = trackRuntimeErrors(page);
    await page.addInitScript(() => {
      (window as unknown as { __xss?: number }).__xss = undefined;
    });
    await page.goto('/');

    // Empty-queue Export CSV guard
    await page.getByRole('button', { name: 'Export CSV' }).click();
    await expect(page.getByRole('status')).toContainText('Queue is empty. Nothing to export.');

    // Invalid/empty CSV file upload shows warning toast
    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    await page.locator('#import-comments-file').setInputFiles({
      name: 'empty.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('id,text\n', 'utf8')
    });
    await expect(page.getByRole('status')).toContainText('No valid comments found in file.');

    // Paste XSS + CSV formula-injection payloads
    const xssPayload = '<img src=x onerror=window.__xss=1><script>window.__xss=2</script>';
    const formulaPayloads = [
      xssPayload,
      '=CMD("calc")',
      '+1234',
      '-2+3',
      '@SUM(1,2)'
    ];
    await page.locator('#paste-comments-textarea').fill(formulaPayloads.join('\n'));
    await page.getByRole('button', { name: 'Add to Queue' }).click();

    await expect(page.getByRole('heading', { name: 'Moderation Queue (5)' })).toBeVisible();

    // Literal XSS text visible; 0 child <img> or <script>; window.__xss remains undefined
    const xssCardText = page.locator('.comment-body-text', { hasText: xssPayload });
    await expect(xssCardText).toBeVisible();
    await expect(page.locator('.comment-body-text img, .comment-body-text script')).toHaveCount(0);
    const xssValue = await page.evaluate(() => (window as unknown as { __xss?: number }).__xss);
    expect(xssValue).toBeUndefined();

    // Export CSV and verify 13 exact headers + formula-injection apostrophe prefixing
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('mquen_moderation_export.csv');

    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.from(chunk));
    }
    const csvOut = Buffer.concat(chunks).toString('utf8');
    const lines = csvOut.trim().split('\n');
    expect(lines[0]).toBe(
      'id,text,status,route,routeReason,modelLabel,humanLabel,source,latencyMs,attempts,explanation,rulesVersion,createdAt'
    );
    expect(csvOut).toContain(`"'=CMD(""calc"")"`);
    expect(csvOut).toContain(`"'+1234"`);
    expect(csvOut).toContain(`"'-2+3"`);
    expect(csvOut).toContain(`"'@SUM(1,2)"`);

    assertNoErrors();
  });
});
