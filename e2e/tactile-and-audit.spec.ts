import { test, expect, Page, Locator } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';

interface SeedComment {
  id: string;
  text: string;
  status: 'queued' | 'running' | 'needs_review' | 'approved' | 'removed' | 'failed' | 'waiting_network';
  route?: 'prefer_device' | 'only_device' | 'only_cloud' | 'manual';
  routeReason?: string;
  modelLabel?: 'ok' | 'spam' | 'insult' | 'rule_break' | 'unsure' | 'invalid';
  humanLabel?: 'ok' | 'spam' | 'insult' | 'rule_break' | 'unsure';
  source?: 'on_device' | 'in_cloud';
  latencyMs?: number;
  attempts: number;
  explanation?: string;
  rulesVersion: number;
  createdAt: number;
}

function attachRuntimeErrorTrap(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  return errors;
}

async function seedIndexedDbComments(page: Page, records: SeedComment[]): Promise<void> {
  await page.evaluate(async (items) => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('mquen_local_db', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('comments')) {
          const store = db.createObjectStore('comments', { keyPath: 'id' });
          store.createIndex('status', 'status', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('comments', 'readwrite');
        const store = tx.objectStore('comments');
        for (const item of items) {
          store.put(item);
        }
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  }, records);
}

async function waitForQueueIdle(page: Page, timeoutMs = 20000): Promise<void> {
  const statsRow = page.locator('.quick-stats-row');
  await expect(statsRow).toContainText('Queued: 0', { timeout: timeoutMs });
  await expect(statsRow).toContainText('Running: 0', { timeout: timeoutMs });
}

async function pasteCommentsViaModal(page: Page, lines: string[]): Promise<void> {
  await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.locator('#paste-comments-textarea').fill(lines.join('\n'));
  await dialog.getByRole('button', { name: 'Add to Queue' }).click();
  await expect(dialog).toBeHidden();
}

function parseCsvRows(csvContent: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let insideQuotes = false;

  for (let i = 0; i < csvContent.length; i++) {
    const ch = csvContent[i];
    const next = csvContent[i + 1];
    if (ch === '"') {
      if (insideQuotes && next === '"') {
        currentField += '"';
        i++;
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (ch === ',' && !insideQuotes) {
      currentRow.push(currentField);
      currentField = '';
    } else if ((ch === '\r' || ch === '\n') && !insideQuotes) {
      if (ch === '\r' && next === '\n') i++;
      currentRow.push(currentField);
      currentField = '';
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
    } else {
      currentField += ch;
    }
  }
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }
  return rows;
}

async function assertMinInteractiveHeight(locator: Locator, minPx = 44): Promise<void> {
  const count = await locator.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const el = locator.nth(i);
    if (!(await el.isVisible())) continue;
    const box = await el.boundingBox();
    expect(box, `Element #${i} should have a layout bounding box`).not.toBeNull();
    expect(box!.height, `Interactive control #${i} height ${box!.height}px < ${minPx}px`).toBeGreaterThanOrEqual(minPx);
  }
}

test.describe('MQuen Local — Opaque-Box E2E Suite (Tiers 1–4)', () => {
  let runtimeErrors: string[] = [];

  test.beforeEach(async ({ page }) => {
    runtimeErrors = attachRuntimeErrorTrap(page);
    await page.goto('/');
  });

  test.afterEach(async () => {
    expect(runtimeErrors, `Unexpected runtime/console errors: ${runtimeErrors.join('; ')}`).toEqual([]);
  });

  // =========================================================================
  // TIER 1: Feature Coverage (Core Happy Paths)
  // =========================================================================

  test('T1.1 landmarks, skip link keyboard focus, and progressbar semantics', async ({ page }) => {
    await expect(page.locator('html[lang="en"]')).toHaveCount(1);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.locator('main#main-content')).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Moderation queue progress' })).toHaveAttribute('aria-valuemin', '0');

    const skipLink = page.locator('a.skip-link');
    await page.keyboard.press('Tab');
    await expect(skipLink).toBeFocused();
    const box = await skipLink.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(0);

    await page.keyboard.press('Enter');
    const activeId = await page.evaluate(() => document.activeElement?.id);
    expect(activeId).toBe('main-content');
  });

  test('T1.2 TactileButton pointer ink-ripple, keyboard Space/Enter ripple & spring press', async ({ page }) => {
    const loadBtn = page.getByRole('button', { name: '+ Load 20 Synthetic Samples' });
    const loadBox = await loadBtn.boundingBox();
    expect(loadBox).not.toBeNull();

    await page.mouse.move(loadBox!.x + loadBox!.width / 2, loadBox!.y + loadBox!.height / 2);
    await page.mouse.down();
    const ripple = loadBtn.locator('span.tactile-ripple[data-ripple="true"]');
    await expect(ripple).toHaveCount(1);
    await expect(ripple).toHaveAttribute('aria-hidden', 'true');
    await page.mouse.up();
    await expect(ripple).toHaveCount(0);
    await expect(page.getByText('Moderation Queue (20)')).toBeVisible();

    const pauseBtn = page.getByRole('button', { name: 'Pause Queue' });
    await pauseBtn.focus();
    await page.keyboard.down(' ');
    await expect(pauseBtn).toHaveAttribute('data-pressed', 'true');
    await expect(pauseBtn.locator('span.tactile-ripple[data-ripple="true"]')).toHaveCount(1);
    await page.keyboard.up(' ');

    const resumeBtn = page.getByRole('button', { name: 'Resume Queue' });
    await expect(resumeBtn).toBeVisible();
    await resumeBtn.focus();
    await page.keyboard.press('Enter');
    await expect(pauseBtn).toBeVisible();
  });

  test('T1.3 queue filter chips, aria-pressed counts, and #queue-search filtering', async ({ page }) => {
    const now = Date.now();
    await seedIndexedDbComments(page, [
      {
        id: 'seed-flagged-1',
        text: 'Claim free crypto airdrop now!!',
        status: 'needs_review',
        route: 'only_device',
        modelLabel: 'spam',
        source: 'on_device',
        latencyMs: 120,
        attempts: 1,
        rulesVersion: 1,
        createdAt: now - 2000
      },
      {
        id: 'seed-ok-1',
        text: 'Great explanation of React hooks.',
        status: 'needs_review',
        route: 'only_device',
        modelLabel: 'ok',
        source: 'on_device',
        latencyMs: 95,
        attempts: 1,
        rulesVersion: 1,
        createdAt: now - 1000
      }
    ]);
    await page.reload();

    // Add Devanagari comment via UI modal -> deterministically routes to Needs Review when consent is off
    await pasteCommentsViaModal(page, ['नमस्ते दुनिया यह एक परीक्षण है']);
    await waitForQueueIdle(page);

    const filterGroup = page.getByRole('group', { name: 'Filter comments by status' });
    const allChip = filterGroup.getByRole('button', { name: /^All/ });
    const needsReviewChip = filterGroup.getByRole('button', { name: /^Needs Review/ });
    const flaggedChip = filterGroup.getByRole('button', { name: /^Flagged/ });
    const approvedChip = filterGroup.getByRole('button', { name: /^Approved/ });
    const removedChip = filterGroup.getByRole('button', { name: /^Removed/ });

    await expect(allChip).toContainText('(3)');
    await expect(allChip).toHaveAttribute('aria-pressed', 'true');
    await expect(needsReviewChip).toContainText('(3)');
    await expect(flaggedChip).toContainText('(1)');
    await expect(approvedChip).toContainText('(0)');
    await expect(removedChip).toContainText('(0)');

    await flaggedChip.click();
    await expect(flaggedChip).toHaveAttribute('aria-pressed', 'true');
    await expect(allChip).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByText('Moderation Queue (1)')).toBeVisible();
    await expect(page.locator('.comment-body-text')).toHaveText('Claim free crypto airdrop now!!');

    // Approve the flagged item -> moves from Flagged(1) to Approved(1)
    await page.locator('.comment-card').first().getByRole('button', { name: /Approve/ }).click();
    await expect(flaggedChip).toContainText('(0)');
    await expect(approvedChip).toContainText('(1)');

    await allChip.click();
    await expect(page.getByText('Moderation Queue (3)')).toBeVisible();

    const searchInput = page.getByLabel('Search comments');
    await searchInput.fill('नमस्ते');
    await expect(page.getByText('Moderation Queue (1)')).toBeVisible();
    await expect(page.getByText('Filtered from 3 total items')).toBeVisible();
    await expect(page.locator('.comment-body-text')).toContainText('नमस्ते दुनिया');
  });

  test('T1.4 human-only Approve, Remove, Relabel, Explain, and contextual Batch Triage Actions', async ({ page }) => {
    const batchBar = page.getByRole('region', { name: 'Batch Triage Actions' });
    await expect(batchBar).toHaveCount(0);

    await pasteCommentsViaModal(page, [
      'First synthetic review item',
      'Second synthetic review item',
      'Third synthetic review item'
    ]);
    await waitForQueueIdle(page);

    // Card 1: Relabel updates humanLabel without finalizing status; Approve finalizes; Explain renders Reason:
    const card1 = page.locator('.comment-card', { hasText: 'First synthetic review item' });
    const relabelSelect = card1.getByLabel('Relabel:');
    await relabelSelect.selectOption('spam');
    await expect(relabelSelect).toHaveValue('spam');
    await expect(card1.getByText('✓ APPROVED')).toHaveCount(0);
    await expect(card1.getByText('✕ REMOVED')).toHaveCount(0);

    await card1.getByRole('button', { name: /Approve/ }).click();
    await expect(card1.getByText('✓ APPROVED')).toBeVisible();
    await expect(card1.getByRole('button', { name: /Approve/ })).toBeDisabled();

    await card1.getByRole('button', { name: 'Explain' }).click();
    await expect(card1.locator('.comment-explanation-box')).toContainText('Reason:');

    // Batch selection on remaining 2 cards (anchored by text so sorting doesn't shift targets)
    const card2 = page.locator('.comment-card', { hasText: 'Second synthetic review item' });
    const card3 = page.locator('.comment-card', { hasText: 'Third synthetic review item' });

    await card2.locator('.card-select-checkbox').check();
    await card3.locator('.card-select-checkbox').check();
    await expect(batchBar).toBeVisible();
    await expect(batchBar).toContainText('2 comments selected');

    await batchBar.getByRole('button', { name: 'Clear Selection' }).click();
    await expect(batchBar).toHaveCount(0);

    await card2.locator('.card-select-checkbox').check();
    await batchBar.getByRole('button', { name: 'Approve Selected' }).click();
    await expect(batchBar).toHaveCount(0);
    await expect(page.getByRole('status')).toContainText('Approved 1 selected comment(s).');
    await expect(card2.getByText('✓ APPROVED')).toBeVisible();

    await card3.locator('.card-select-checkbox').check();
    await batchBar.getByRole('button', { name: /Remove Selected \(in this app only\)/ }).click();
    await expect(batchBar).toHaveCount(0);
    await expect(page.getByRole('status')).toContainText('Removed 1 selected comment(s) in this app only.');
    await expect(card3.getByText('✕ REMOVED')).toBeVisible();
  });

  test('T1.5 Community Rules accordion toggle/add/delete and all 4 AccessibleModals', async ({ page }) => {
    const rulesTrigger = page.getByRole('button', { name: /Community Rules/ });
    const rulesPanel = page.locator('#community-rules-panel');
    await expect(rulesTrigger).toHaveAttribute('aria-expanded', 'false');
    await expect(rulesPanel).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('#new-rule-input')).toBeDisabled();

    await rulesTrigger.click();
    await expect(rulesTrigger).toHaveAttribute('aria-expanded', 'true');
    await expect(rulesPanel).toHaveAttribute('aria-hidden', 'false');
    await expect(page.locator('#new-rule-input')).toBeEnabled();
    await expect(rulesPanel).toContainText('No cryptocurrency, forex or get-rich-quick promotions');

    await page.locator('#new-rule-input').fill('No deceptive affiliate spam');
    await page.getByRole('button', { name: '+ Add Rule' }).click();
    await expect(rulesTrigger).toContainText('v2');
    await expect(rulesTrigger).toContainText('2 active (max 5)');
    await expect(page.locator('.rules-offer-banner')).toBeVisible();

    await page.getByRole('button', { name: /Delete rule 2/ }).click();
    await expect(rulesTrigger).toContainText('v3');
    await expect(rulesTrigger).toContainText('1 active (max 5)');

    // Modal 1: Add or Import Comments
    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    let dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog).toHaveAttribute('aria-labelledby', 'add-comments-title');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    // Modal 2: Cloud AI Consent & Terms
    await page.getByRole('button', { name: /Cloud Consent:/ }).click();
    dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog).toHaveAttribute('aria-labelledby', 'consent-title');
    await dialog.getByRole('button', { name: 'Dismiss dialog' }).click();
    await expect(dialog).toBeHidden();

    // Modal 3: Clear All Comments?
    await page.getByRole('button', { name: 'Clear All' }).click();
    dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog).toHaveAttribute('aria-labelledby', 'clear-confirm-title');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    // Modal 4: Keyboard Triage Shortcuts
    await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
    dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog).toHaveAttribute('aria-labelledby', 'shortcuts-title');
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
  });

  test('T1.6 EvalPage navigation, paired labels, progressbar, and scoped Back to Queue', async ({ page }) => {
    test.slow();
    await page.getByRole('button', { name: 'Eval Benchmark (/eval)' }).click();
    const evalSection = page.locator('section[aria-labelledby="eval-page-title"]');
    await expect(evalSection.locator('h1#eval-page-title')).toHaveText('In-Browser Evaluation Benchmark (/eval)');

    const splitSelect = page.getByLabel('Dataset Split:');
    const modeSelect = page.getByLabel('Inference Mode:');
    await splitSelect.selectOption('tune');
    await modeSelect.selectOption('only_on_device');

    await page.getByRole('button', { name: 'Run Benchmark' }).click();
    const evalProgress = page.getByRole('progressbar', { name: 'Evaluation benchmark progress' });
    await expect(evalProgress).toBeVisible();
    await expect(evalProgress).toHaveAttribute('aria-valuemin', '0');
    await expect(evalProgress).toHaveAttribute('aria-valuemax', '100');

    await expect(page.getByRole('status')).toContainText('Benchmark finished for 30 comments.', { timeout: 60000 });
    const summaryCards = evalSection.locator('.eval-stat-card');
    await expect(summaryCards).toHaveCount(4);
    await expect(evalSection.locator('.eval-preview-pre')).toBeVisible();

    await evalSection.getByRole('button', { name: '← Back to Queue' }).click();
    await expect(page.locator('h1.app-title')).toHaveText('MQuen Local');
  });

  test('T1.7 competitive audit report covers 6 platforms, gated views, comparison & valid >10KB PNGs', async () => {
    const repoRoot = process.cwd();
    const auditPath = path.join(repoRoot, 'docs', 'competitive-audit.md');
    const screenshotsDir = path.join(repoRoot, 'docs', 'screenshots');

    expect(fs.existsSync(auditPath)).toBe(true);
    const md = fs.readFileSync(auditPath, 'utf-8');

    for (const platform of [
      'Perspective API',
      'OpenAI Moderation',
      'Azure AI Content Safety',
      'Bodyguard.ai',
      'Besedo / Implio',
      'Discourse AI'
    ]) {
      expect(md).toContain(platform);
    }

    expect(md).toMatch(/Gated|Login Gate|Retired Views/i);
    expect(md).toContain('MQuen Local');

    const expectedScreenshots = [
      '01-perspective-landing.png',
      '01b-perspective-attributes.png',
      '02-openai-moderation-guide.png',
      '03-azure-content-safety-product.png',
      '03b-azure-content-safety-studio.png',
      '04-bodyguard-home.png',
      '04b-bodyguard-dashboard.png',
      '04c-bodyguard-docs.png',
      '05-besedo-home.png',
      '05b-besedo-implio-api.png',
      '06-discourse-ai.png',
      '06b-discourse-meta-review-ux.png'
    ];

    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const filename of expectedScreenshots) {
      const fullPath = path.join(screenshotsDir, filename);
      expect(fs.existsSync(fullPath), `Missing screenshot: ${filename}`).toBe(true);
      const stat = fs.statSync(fullPath);
      expect(stat.size, `Screenshot too small: ${filename}`).toBeGreaterThan(10_000);
      const header = fs.readFileSync(fullPath).subarray(0, 8);
      expect(header.equals(pngMagic), `Invalid PNG magic header: ${filename}`).toBe(true);
      expect(md).toContain(`screenshots/${filename}`);
    }

    const linkMatches = [...md.matchAll(/!\[[^\]]*\]\((screenshots\/[^)]+)\)/g)];
    expect(linkMatches.length).toBeGreaterThanOrEqual(12);
    for (const match of linkMatches) {
      const resolved = path.join(repoRoot, 'docs', match[1]);
      expect(fs.existsSync(resolved), `Broken screenshot link: ${match[1]}`).toBe(true);
    }
  });

  // =========================================================================
  // TIER 2: Boundary, Corner Cases, Security & Accessibility
  // =========================================================================

  test('T2.1 filtered-to-zero empty state and Reset Filters recovery', async ({ page }) => {
    await page.getByRole('button', { name: '+ Load 20 Synthetic Samples' }).click();
    await expect(page.getByText('Moderation Queue (20)')).toBeVisible();

    const searchInput = page.getByLabel('Search comments');
    await searchInput.fill('zzz-nonexistent-query-xyz');
    await expect(page.getByText('No comments match the current filter or search query.')).toBeVisible();

    await page.getByRole('button', { name: 'Reset Filters' }).click();
    await expect(page.getByText('Moderation Queue (20)')).toBeVisible();
    await expect(searchInput).toHaveValue('');
  });

  test('T2.2 keyboard triage (j/k/a/r/e/?) guarded inside input/select and open modals', async ({ page }) => {
    await pasteCommentsViaModal(page, [
      'Keyboard target alpha',
      'Keyboard target beta',
      'Keyboard target gamma'
    ]);
    await waitForQueueIdle(page);

    // Guard 1: inside search input
    const searchInput = page.getByLabel('Search comments');
    await searchInput.click();
    await page.keyboard.press('j');
    await page.keyboard.press('?');
    await expect(page.locator('#shortcuts-title')).toHaveCount(0);
    await expect(page.locator('.comment-card[data-focused="true"]')).toHaveCount(0);

    // Guard 2: inside Relabel <select>
    const firstSelect = page.locator('.comment-card').first().getByLabel('Relabel:');
    await firstSelect.focus();
    await page.keyboard.press('a');
    await page.keyboard.press('?');
    await expect(page.locator('#shortcuts-title')).toHaveCount(0);
    await expect(page.locator('.comment-card').first().getByText('✓ APPROVED')).toHaveCount(0);

    // Blur editable field, open Shortcuts modal with ?, verify j is guarded while modal open
    await firstSelect.evaluate((el) => (el as HTMLElement).blur());
    await page.keyboard.press('?');
    await expect(page.locator('#shortcuts-title')).toBeVisible();
    await page.keyboard.press('j');
    await expect(page.locator('.comment-card[data-focused="true"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#shortcuts-title')).toHaveCount(0);

    // Active keyboard triage: j -> card 1, j -> card 2, k -> card 1
    const cards = page.locator('.comment-card');
    await page.keyboard.press('j');
    await expect(cards.nth(0)).toHaveAttribute('data-focused', 'true');
    await page.keyboard.press('j');
    await expect(cards.nth(1)).toHaveAttribute('data-focused', 'true');
    await page.keyboard.press('k');
    await expect(cards.nth(0)).toHaveAttribute('data-focused', 'true');

    // Approve card 0 with a
    const card0Text = await cards.nth(0).locator('.comment-body-text').innerText();
    await page.keyboard.press('a');
    await expect(page.locator('.comment-card', { hasText: card0Text })).toContainText('✓ APPROVED');

    // Focus top unreviewed card and remove with r
    await page.keyboard.press('j');
    const focusedTextForRemove = await page.locator('.comment-card[data-focused="true"] .comment-body-text').innerText();
    await page.keyboard.press('r');
    await expect(page.locator('.comment-card', { hasText: focusedTextForRemove })).toContainText('✕ REMOVED');

    // Focus remaining unreviewed card and trigger Explain with e
    await page.keyboard.press('j');
    await page.keyboard.press('e');
    await expect(page.locator('.comment-card[data-focused="true"] .comment-explanation-box')).toContainText('Reason:');
  });

  test('T2.3 AccessibleModal Escape, backdrop click, Tab/Shift+Tab focus trap & focus restoration', async ({ page }) => {
    const consentBtn = page.getByRole('button', { name: /Cloud Consent:/ });
    await consentBtn.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await expect.poll(async () => {
      return page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')));
    }).toBe(true);

    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')));
      expect(inside).toBe(true);
    }
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Shift+Tab');
      const inside = await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')));
      expect(inside).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(consentBtn).toBeFocused();

    // Backdrop click dismissal & disabled Add to Queue when blank
    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Add to Queue' })).toBeDisabled();
    await dialog.locator('#paste-comments-textarea').fill('   ');
    await expect(dialog.getByRole('button', { name: 'Add to Queue' })).toBeDisabled();
    await page.mouse.click(5, 5);
    await expect(dialog).toBeHidden();
  });

  test('T2.4 corrupted mquen_rules localStorage payloads recover cleanly', async ({ page }) => {
    const cases: Array<{ raw: string; expectedActive: string; expectedText?: string }> = [
      { raw: '{bad-json', expectedActive: '0 active' },
      { raw: '{"not":"an-array"}', expectedActive: '0 active' },
      { raw: '[123, null, "valid rule"]', expectedActive: '1 active', expectedText: 'valid rule' }
    ];

    for (const c of cases) {
      await page.addInitScript((val) => {
        localStorage.setItem('mquen_rules', val);
      }, c.raw);
      await page.goto('/');
      const rulesBtn = page.getByRole('button', { name: /Community Rules/ });
      await expect(rulesBtn).toContainText(c.expectedActive);
      if (c.expectedText) {
        await rulesBtn.click();
        await expect(page.locator('#community-rules-panel')).toContainText(c.expectedText);
      }
    }
  });

  test('T2.5 prefers-reduced-motion: reduce suppresses ripples, transitions, and press transforms', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');

    const loadBtn = page.getByRole('button', { name: '+ Load 20 Synthetic Samples' });
    const box = await loadBtn.boundingBox();
    expect(box).not.toBeNull();

    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await expect(loadBtn.locator('span.tactile-ripple[data-ripple="true"]')).toHaveCount(0);

    const styleWhilePressed = await loadBtn.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { transitionDuration: cs.transitionDuration, transform: cs.transform };
    });
    expect(styleWhilePressed.transitionDuration).toBe('0s');
    expect(styleWhilePressed.transform).toBe('none');
    await page.mouse.up();

    const pauseBtn = page.getByRole('button', { name: 'Pause Queue' });
    await pauseBtn.focus();
    await page.keyboard.down(' ');
    await expect(pauseBtn.locator('span.tactile-ripple[data-ripple="true"]')).toHaveCount(0);
    const kbTransform = await pauseBtn.evaluate((el) => getComputedStyle(el).transform);
    expect(kbTransform).toBe('none');
    await page.keyboard.up(' ');
  });

  test('T2.6 mobile 375x812 zero horizontal overflow and >= 44px touch targets on / and /eval', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await pasteCommentsViaModal(page, ['नमस्ते मोबाइल परीक्षण 1', 'नमस्ते मोबाइल परीक्षण 2']);
    await waitForQueueIdle(page);

    await page.locator('.card-select-checkbox').first().check();
    await expect(page.getByRole('region', { name: 'Batch Triage Actions' })).toBeVisible();

    const overflowHome = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflowHome).toBe(false);

    await assertMinInteractiveHeight(
      page.locator('button:visible, select:visible, input:not([type="checkbox"]):visible, .filter-chip:visible, .card-select-label:visible')
    );

    // Check Add/Import modal including file input #import-comments-file
    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await assertMinInteractiveHeight(page.locator('[role="dialog"] button:visible, [role="dialog"] input:visible, [role="dialog"] textarea:visible'));
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

    // Check /eval on mobile 375x812
    await page.getByRole('button', { name: 'Eval Benchmark (/eval)' }).click();
    await expect(page.locator('#eval-page-title')).toBeVisible();
    const overflowEval = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflowEval).toBe(false);
    await assertMinInteractiveHeight(page.locator('button:visible, select:visible'));
  });

  test('T2.7 XSS injection payloads render strictly as plain text without script execution', async ({ page }) => {
    const imgPayload = '<img src=x onerror="window.__mquenXss=1">';
    const scriptPayload = '<script>window.__mquenXss=2</script>';

    await pasteCommentsViaModal(page, [imgPayload, scriptPayload]);

    const xssGlobal = await page.evaluate(() => (window as unknown as { __mquenXss?: number }).__mquenXss);
    expect(xssGlobal).toBeUndefined();

    const bodies = page.locator('.comment-body-text');
    await expect(bodies).toHaveCount(2);
    await expect(page.locator('.comment-body-text', { hasText: imgPayload })).toBeVisible();
    await expect(page.locator('.comment-body-text', { hasText: scriptPayload })).toBeVisible();
    await expect(page.locator('.comment-body-text img, .comment-body-text script')).toHaveCount(0);
  });

  test('T2.8 file upload (.txt/.csv/invalid), empty Export CSV guard & max 5 rules / 160-char cap', async ({ page }) => {
    let downloadTriggered = false;
    page.once('download', () => {
      downloadTriggered = true;
    });
    await page.getByRole('button', { name: 'Export CSV' }).click();
    await expect(page.getByRole('status')).toContainText('Queue is empty. Nothing to export.');
    expect(downloadTriggered).toBe(false);

    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    const fileInput = page.locator('#import-comments-file');

    await fileInput.setInputFiles({
      name: 'invalid.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('id,text,expected,split\n', 'utf-8')
    });
    await expect(page.getByRole('status')).toContainText('No valid comments found in file.');
    await expect(page.getByRole('dialog')).toBeVisible();

    await fileInput.setInputFiles({
      name: 'comments.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Plain text line one\n\nPlain text line two\n', 'utf-8')
    });
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByText('Moderation Queue (2)')).toBeVisible();

    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    await page.locator('#import-comments-file').setInputFiles({
      name: 'comments.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('id,text,expected,split\nc1,"Hello, quoted world",ok,test\n', 'utf-8')
    });
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByText('Moderation Queue (3)')).toBeVisible();
    await expect(page.locator('.comment-body-text', { hasText: 'Hello, quoted world' })).toBeVisible();

    const rulesBtn = page.getByRole('button', { name: /Community Rules/ });
    await rulesBtn.click();
    const ruleInput = page.locator('#new-rule-input');
    const longRule = 'R'.repeat(175);
    await ruleInput.fill(longRule);
    const actualVal = await ruleInput.inputValue();
    expect(actualVal.length).toBe(160);
    await page.keyboard.press('Enter');
    await expect(rulesBtn).toContainText('2 active (max 5)');

    for (let i = 3; i <= 5; i++) {
      await ruleInput.fill(`Custom rule ${i}`);
      await page.getByRole('button', { name: '+ Add Rule' }).click();
    }
    await expect(rulesBtn).toContainText('5 active (max 5)');
    await expect(page.locator('#new-rule-input')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '+ Add Rule' })).toHaveCount(0);

    await page.getByRole('button', { name: /Delete rule 5/ }).click();
    await expect(rulesBtn).toContainText('4 active (max 5)');
    await expect(page.locator('#new-rule-input')).toHaveCount(1);
  });

  // =========================================================================
  // TIER 3: Cross-Feature Combinations
  // =========================================================================

  test('T3.1 queue lifecycle: samples, keyboard/batch triage, pause/resume, rule Re-run Unreviewed, Clear All', async ({ page }) => {
    test.slow();
    await page.getByRole('button', { name: '+ Load 20 Synthetic Samples' }).click();
    await expect(page.getByText('Moderation Queue (20)')).toBeVisible();
    await waitForQueueIdle(page, 60000);

    // Approve 1 item via keyboard triage, Remove 1 via batch bar
    await page.keyboard.press('j');
    await page.keyboard.press('a');
    await page.locator('.card-select-checkbox').first().check();
    await page.getByRole('button', { name: /Remove Selected \(in this app only\)/ }).click();

    const filterGroup = page.getByRole('group', { name: 'Filter comments by status' });
    await expect(filterGroup.getByRole('button', { name: /^Approved/ })).toContainText('(1)');
    await expect(filterGroup.getByRole('button', { name: /^Removed/ })).toContainText('(1)');

    // Pause and Resume
    await page.getByRole('button', { name: 'Pause Queue' }).click();
    await expect(page.getByRole('button', { name: 'Resume Queue' })).toBeVisible();
    await page.getByRole('button', { name: 'Resume Queue' }).click();

    // Add rule -> Re-run Unreviewed preserves finalized Approved(1) / Removed(1) & updates unreviewed rulesVersion
    await page.getByRole('button', { name: /Community Rules/ }).click();
    await page.locator('#new-rule-input').fill('No fake giveaways');
    await page.getByRole('button', { name: '+ Add Rule' }).click();
    await expect(page.locator('.rules-offer-banner')).toBeVisible();
    await page.getByRole('button', { name: 'Re-run Unreviewed' }).click();
    await expect(page.locator('.rules-offer-banner')).toHaveCount(0);
    await waitForQueueIdle(page, 60000);

    await expect(filterGroup.getByRole('button', { name: /^Approved/ })).toContainText('(1)');
    await expect(filterGroup.getByRole('button', { name: /^Removed/ })).toContainText('(1)');
    await expect(page.locator('.comment-card', { hasText: '(Rules: v2)' }).first()).toBeVisible();

    // Clear All cancel vs confirm
    await page.getByRole('button', { name: 'Clear All' }).click();
    await expect(page.getByRole('dialog')).toContainText('all 20 queued and reviewed');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Moderation Queue (20)')).toBeVisible();

    await page.getByRole('button', { name: 'Clear All' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm Clear All' }).click();
    await expect(page.getByText('Moderation Queue (0)')).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Cleared all comments from local IndexedDB.');
  });

  test('T3.2 offline/online state, Cloud Consent grant/revoke persistence & stuck running IndexedDB recovery', async ({ page, context }) => {
    await seedIndexedDbComments(page, [
      {
        id: 'stuck-running-1',
        text: 'नमस्ते यह अटका हुआ कमेंट है',
        status: 'running',
        attempts: 1,
        rulesVersion: 1,
        createdAt: Date.now()
      }
    ]);
    await page.reload();
    await waitForQueueIdle(page);

    const card = page.locator('.comment-card').first();
    await expect(card).toContainText('Needs Review');

    // Cloud Consent OFF: clicking Check in Cloud opens Consent dialog
    await card.getByRole('button', { name: 'Check in Cloud' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('#consent-title')).toHaveText('Cloud AI Consent & Terms');
    await dialog.getByRole('button', { name: 'I Agree & Enable Cloud' }).click();
    await expect(page.getByRole('button', { name: /Cloud Consent: Granted/ })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('button', { name: /Cloud Consent: Granted/ })).toBeVisible();

    // Browser Offline/Online toggle
    await context.setOffline(true);
    await expect(page.locator('.status-pill', { hasText: 'Offline' })).toBeVisible();
    await expect(page.locator('.gate-guidance-strip')).toContainText('Browser is offline.');
    await expect(page.locator('.comment-card').first().getByRole('button', { name: 'Check in Cloud' })).toBeDisabled();

    await context.setOffline(false);
    await expect(page.locator('.status-pill', { hasText: 'Online' })).toBeVisible();
    await expect(page.locator('.comment-card').first().getByRole('button', { name: 'Check in Cloud' })).toBeEnabled();

    // Revoke Cloud Consent
    await page.getByRole('button', { name: /Cloud Consent: Granted/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Revoke Cloud Consent' }).click();
    await expect(page.getByRole('button', { name: /Cloud Consent: Off/ })).toBeVisible();
  });

  // =========================================================================
  // TIER 4: Real-World Moderator Workload Scenarios
  // =========================================================================

  test('T4.1 full moderator session: custom rule, CSV import, triage & formula-sanitized Export CSV', async ({ page }) => {
    // Seed 1 leading-tab payload (CSV import trims leading whitespace per csv.ts:137)
    await seedIndexedDbComments(page, [
      {
        id: 'm6-tab-seed',
        text: '\t=1+1',
        status: 'needs_review',
        route: 'manual',
        modelLabel: 'spam',
        attempts: 1,
        rulesVersion: 2,
        createdAt: Date.now() - 5000
      }
    ]);
    await page.reload();

    // 1. Add custom rule (v2)
    await page.getByRole('button', { name: /Community Rules/ }).click();
    await page.locator('#new-rule-input').fill('No phishing links');
    await page.getByRole('button', { name: '+ Add Rule' }).click();

    // 2. Import synthetic CSV including formula-injection payloads
    const csvPayload = [
      'id,text,expected,split',
      'm1,"Clean helpful comment",ok,test',
      'm2,"=CMD|\'/C calc\'!A0",spam,test',
      'm3,"+SUM(1,2)",spam,test',
      'm4,"-100",insult,test',
      'm5,"@HYPERLINK(""http://evil"")",rule_break,test'
    ].join('\n');

    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    await page.locator('#import-comments-file').setInputFiles({
      name: 'moderator_batch.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csvPayload, 'utf-8')
    });
    await waitForQueueIdle(page);
    await expect(page.getByText('Moderation Queue (6)')).toBeVisible();

    // 3. Individual human review: Approve m1, Relabel + Remove m4, Explain m2
    const m1Card = page.locator('.comment-card', { hasText: 'Clean helpful comment' });
    await m1Card.getByRole('button', { name: /Approve/ }).click();

    const m4Card = page.locator('.comment-card', { hasText: '-100' });
    await m4Card.getByLabel('Relabel:').selectOption('insult');
    await m4Card.getByRole('button', { name: /Remove/ }).click();

    const m2Card = page.locator('.comment-card', { hasText: "=CMD|'/C calc'!A0" });
    await m2Card.getByRole('button', { name: 'Explain' }).click();
    await expect(m2Card.locator('.comment-explanation-box')).toContainText('Reason:');

    // 4. Batch approve m3 via selection bar
    const m3Card = page.locator('.comment-card', { hasText: '+SUM(1,2)' });
    await m3Card.locator('.card-select-checkbox').check();
    await page.getByRole('region', { name: 'Batch Triage Actions' }).getByRole('button', { name: 'Approve Selected' }).click();

    // 5. Export CSV & inspect download artifact
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('mquen_moderation_export.csv');

    const downloadedPath = await download.path();
    expect(downloadedPath).not.toBeNull();
    const csvContent = fs.readFileSync(downloadedPath!, 'utf-8');
    const parsedRows = parseCsvRows(csvContent);

    expect(parsedRows[0]).toEqual([
      'id',
      'text',
      'status',
      'route',
      'routeReason',
      'modelLabel',
      'humanLabel',
      'source',
      'latencyMs',
      'attempts',
      'explanation',
      'rulesVersion',
      'createdAt'
    ]);
    expect(parsedRows.length).toBe(7);

    const dataByText = new Map(parsedRows.slice(1).map((r) => [r[1], r]));
    expect(dataByText.get('Clean helpful comment')![2]).toBe('approved');
    expect(dataByText.get('Clean helpful comment')![11]).toBe('2');

    expect(dataByText.has("'=CMD|'/C calc'!A0")).toBe(true);
    expect(dataByText.has("'+SUM(1,2)")).toBe(true);
    expect(dataByText.get("'+SUM(1,2)")![2]).toBe('approved');
    expect(dataByText.has("'-100")).toBe(true);
    expect(dataByText.get("'-100")![2]).toBe('removed');
    expect(dataByText.get("'-100")![6]).toBe('insult');
    expect(dataByText.has('\'@HYPERLINK("http://evil")')).toBe(true);
    expect(dataByText.has("'\t=1+1")).toBe(true);
  });

  test('T4.2 EvalPage benchmark run & clipboard copy success toast branch', async ({ page, context }) => {
    test.slow();
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'Eval Benchmark (/eval)' }).click();
    await page.getByLabel('Dataset Split:').selectOption('tune');
    await page.getByLabel('Inference Mode:').selectOption('only_on_device');
    await page.getByRole('button', { name: 'Run Benchmark' }).click();

    await expect(page.getByRole('status')).toContainText('Benchmark finished for 30 comments.', { timeout: 60000 });
    await page.getByRole('button', { name: 'Copy Markdown to Clipboard' }).click();
    await expect(page.getByRole('status')).toContainText('RESULTS.md copied to clipboard.');

    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toContain('# MQuen Local');
  });

  test('T4.2b EvalPage clipboard rejection surfaces role="alert" error toast', async ({ page }) => {
    test.slow();
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async () => {
            throw new Error('Permission denied in test');
          }
        }
      });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Eval Benchmark (/eval)' }).click();
    await page.getByLabel('Dataset Split:').selectOption('tune');
    await page.getByLabel('Inference Mode:').selectOption('only_on_device');
    await page.getByRole('button', { name: 'Run Benchmark' }).click();

    await expect(page.getByRole('status')).toContainText('Benchmark finished for 30 comments.', { timeout: 60000 });
    await page.getByRole('button', { name: 'Copy Markdown to Clipboard' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Copy failed: Permission denied in test' })).toBeVisible();
  });
});
