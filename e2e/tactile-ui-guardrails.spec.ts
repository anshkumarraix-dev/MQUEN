import { test, expect, Page, Locator } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

interface SeedComment {
  id: string;
  text: string;
  status: 'queued' | 'waiting_network' | 'running' | 'needs_review' | 'approved' | 'removed' | 'failed';
  route?: 'prefer_device' | 'only_device' | 'only_cloud' | 'wait' | 'manual';
  routeReason?: string;
  modelLabel?: 'ok' | 'spam' | 'insult' | 'rule_break' | 'unsure' | 'invalid';
  humanLabel?: 'ok' | 'spam' | 'insult' | 'rule_break' | 'unsure';
  source?: 'on_device' | 'in_cloud';
  latencyMs?: number;
  attempts: number;
  explanation?: string;
  errorCode?: string;
  rulesVersion: number;
  createdAt: number;
}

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

async function seedIndexedDbComments(page: Page, comments: SeedComment[]): Promise<void> {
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
        tx.onerror = () => reject(tx.error || new Error('Failed to seed IndexedDB'));
      };
      req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
    });
  }, comments);
}

function parseCsvMatrix(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let insideQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const char = csvText[i];
    const nextChar = csvText[i + 1];

    if (char === '"') {
      if (insideQuotes && nextChar === '"') {
        currentField += '"';
        i++;
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (char === ',' && !insideQuotes) {
      currentRow.push(currentField);
      currentField = '';
    } else if ((char === '\r' || char === '\n') && !insideQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i++;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += char;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

function listTsFilesRecursive(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listTsFilesRecursive(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

async function assertModalLifecycle(
  page: Page,
  trigger: Locator,
  titleId: string,
  closeMethod: 'escape' | 'backdrop'
) {
  await trigger.focus();
  await trigger.click();

  const dialog = page.locator('[role="dialog"][aria-modal="true"]');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(`#${titleId}`)).toBeVisible();

  // Wait for AccessibleModal's requestAnimationFrame initial focus
  await expect
    .poll(async () => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))))
    .toBe(true);

  // Tab and Shift+Tab keep focus trapped inside dialog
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

  if (closeMethod === 'escape') {
    await page.keyboard.press('Escape');
  } else {
    await page.mouse.click(4, 4);
  }

  await expect(dialog).toHaveCount(0);
  if (closeMethod === 'escape') {
    // Escape restores focus to the trigger button
    await expect(trigger).toBeFocused();
  }
}

test.describe('MQuen Local R1/R2/R3 Tactile UI & Guardrails E2E', () => {
  // =========================================================================
  // 1. R1 Competitive Audit Deliverables & PNG Integrity (Tier 1 + Tier 2)
  // =========================================================================
  test('R1: competitive audit covers 6 platforms, gated views, matrix, and 12 valid PNG screenshots', () => {
    const auditPath = path.join(REPO_ROOT, 'docs', 'competitive-audit.md');
    const screenshotsDir = path.join(REPO_ROOT, 'docs', 'screenshots');

    expect(fs.existsSync(auditPath)).toBe(true);
    expect(fs.existsSync(screenshotsDir)).toBe(true);

    const auditContent = fs.readFileSync(auditPath, 'utf8');
    expect(auditContent.length).toBeGreaterThan(2000);

    // All 6 platforms documented
    const requiredPlatforms = [
      'Google Perspective API',
      'OpenAI Moderation API',
      'Azure AI Content Safety',
      'Bodyguard.ai',
      'Besedo / Implio',
      'Discourse AI'
    ];
    for (const platform of requiredPlatforms) {
      expect(auditContent).toContain(platform);
    }

    // Gated/retired views and comparison matrix documented
    expect(auditContent).toMatch(/Gated \/ Retired Views|Gated Views|Gated \/ Bot-Protected Views/);
    expect(auditContent).toContain('Feature & UI/UX Comparison Matrix vs. MQuen Local');

    // Extract all markdown image links to screenshots/*.png
    const linkMatches = Array.from(auditContent.matchAll(/!\[[^\]]*\]\((screenshots\/[^)]+\.png)\)/g)).map(
      (m) => m[1]
    );
    const uniqueLinks = Array.from(new Set(linkMatches));
    expect(uniqueLinks).toHaveLength(12);

    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const relLink of uniqueLinks) {
      const resolved = path.join(REPO_ROOT, 'docs', relLink);
      expect(fs.existsSync(resolved), `Broken screenshot link: ${relLink}`).toBe(true);

      const stat = fs.statSync(resolved);
      expect(stat.size, `Screenshot too small: ${relLink}`).toBeGreaterThan(10 * 1024);

      const buf = fs.readFileSync(resolved);
      expect(buf.subarray(0, 8).equals(pngMagic), `Invalid PNG header: ${relLink}`).toBe(true);
    }

    // Every PNG file on disk under docs/screenshots/ is referenced in competitive-audit.md
    const diskPngs = fs
      .readdirSync(screenshotsDir)
      .filter((f) => f.endsWith('.png'))
      .map((f) => `screenshots/${f}`);
    expect(diskPngs.sort()).toEqual([...uniqueLinks].sort());
  });

  // =========================================================================
  // 2. R3 Static Repository Guardrails (Tier 2)
  // =========================================================================
  test('R3: src/core has zero external/DOM imports and src has zero unsafe DOM or mockMode', () => {
    const coreDir = path.join(REPO_ROOT, 'src', 'core');
    const srcDir = path.join(REPO_ROOT, 'src');

    const coreFiles = listTsFilesRecursive(coreDir).filter((f) => !f.endsWith('.test.ts'));
    expect(coreFiles.length).toBeGreaterThanOrEqual(8);

    for (const file of coreFiles) {
      const content = fs.readFileSync(file, 'utf8');
      const importLines = content.match(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"]/gm) || [];
      for (const imp of importLines) {
        expect(imp, `Disallowed import in ${file}`).not.toMatch(/['"](firebase|react|vite)/);
        expect(imp, `Non-relative import in src/core: ${file}`).toMatch(/from\s+['"]\.\//);
      }
      expect(content, `Browser global window. in ${file}`).not.toMatch(/\bwindow\./);
      expect(content, `Browser global document. in ${file}`).not.toMatch(/\bdocument\./);
      expect(content, `Browser global navigator. in ${file}`).not.toMatch(/\bnavigator\./);
      expect(content, `DOM/Storage API in ${file}`).not.toMatch(/\b(localStorage|indexedDB)\b/);
    }

    const allSrcFiles = listTsFilesRecursive(srcDir).filter((f) => !f.endsWith('.test.ts'));
    for (const file of allSrcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `dangerouslySetInnerHTML found in ${file}`).not.toContain('dangerouslySetInnerHTML');
      expect(content, `innerHTML found in ${file}`).not.toMatch(/\binnerHTML\b/);
      expect(content, `mockMode found in ${file}`).not.toMatch(/\bmockMode\b/);
    }
  });

  // =========================================================================
  // 3. R3 XSS Plain-Text Rendering & Human-Only Final Decision (Tier 2 + Tier 4)
  // =========================================================================
  test('R3: untrusted XSS payloads render strictly as plain text and model never approves/removes autonomously', async ({
    page
  }) => {
    test.slow();
    const trap = attachRuntimeErrorTrap(page);
    await page.addInitScript(() => {
      (window as unknown as { __xss?: number }).__xss = undefined;
    });
    await page.goto('/');

    const xssPayload1 = '<img src=x onerror="window.__xss=1">';
    const xssPayload2 = '<script>window.__xss=2</script>';

    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    await page.getByLabel('Comments (one per line):').fill(`${xssPayload1}\n${xssPayload2}`);
    await page.getByRole('button', { name: 'Add to Queue' }).click();

    await expect(page.getByRole('status')).toContainText(/(Added|Accepted) 2 comment\(s\)/);

    const bodyNodes = page.locator('.comment-body-text');
    await expect(bodyNodes).toHaveCount(2);
    await expect(bodyNodes.filter({ hasText: xssPayload1 })).toHaveCount(1);
    await expect(bodyNodes.filter({ hasText: xssPayload2 })).toHaveCount(1);
    await expect(page.locator('.comment-body-text img, .comment-body-text script')).toHaveCount(0);

    const xssFlag = await page.evaluate(() => (window as unknown as { __xss?: number }).__xss);
    expect(xssFlag).toBeUndefined();

    // Human-only final decision invariant: add 1 Devanagari + load 20 synthetic samples
    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    await page.getByLabel('Comments (one per line):').fill('यह एक परीक्षण टिप्पणी है');
    await page.getByRole('button', { name: 'Add to Queue' }).click();
    await page.getByRole('button', { name: '+ Load 20 Synthetic Samples' }).click();

    await expect(page.getByRole('button', { name: /All \(23\)/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Needs Review \(1\)/ })).toBeVisible({ timeout: 20000 });

    // Wait for queue processing to finish (Queued: 0 and Running: 0)
    await expect(page.getByText('Moderation Queue (23)')).toBeVisible();
    await expect(page.locator('.quick-stats-row')).toContainText('Queued: 0', { timeout: 70000 });
    await expect(page.locator('.quick-stats-row')).toContainText('Running: 0', { timeout: 70000 });

    await expect(page.getByRole('button', { name: 'Approved (0)' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Removed (0)' })).toBeVisible();

    trap.assertZeroErrors();
  });

  // =========================================================================
  // 4. R3 CSV Formula Sanitization on Export, Headers & Empty Guard (Tier 2 + Tier 4)
  // =========================================================================
  test('R3: empty Export CSV warns cleanly; populated export preserves 13 headers, human triage, and escapes = + - @ tab', async ({
    page
  }) => {
    const trap = attachRuntimeErrorTrap(page);
    await page.goto('/');

    // Empty-queue Export CSV warning toast and no download triggered
    let emptyDownloadTriggered = false;
    page.once('download', () => {
      emptyDownloadTriggered = true;
    });
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const emptyToast = page.getByRole('status');
    await expect(emptyToast).toContainText('Queue is empty. Nothing to export.');
    expect(emptyDownloadTriggered).toBe(false);
    await emptyToast.getByRole('button', { name: 'Dismiss notification' }).click();

    // Paste 4 formula-injection payloads via UI modal, plus seed \tmal via IndexedDB
    // (because textarea/CSV import trims leading whitespace per csv.ts/App.tsx)
    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    await page
      .getByLabel('Comments (one per line):')
      .fill('=CMD()\n+1\n-2\n@SUM(1,2)');
    await page.getByRole('button', { name: 'Add to Queue' }).click();
    await expect(page.getByText('Moderation Queue (4)')).toBeVisible();

    await seedIndexedDbComments(page, [
      {
        id: 'formula-tab-1',
        text: '\tmal',
        status: 'needs_review',
        route: 'manual',
        routeReason: 'Seeded formula tab test',
        modelLabel: 'ok',
        attempts: 0,
        rulesVersion: 1,
        createdAt: Date.now() + 1000
      }
    ]);
    await page.reload();
    await expect(page.getByText('Moderation Queue (5)')).toBeVisible();
    await expect(page.locator('.quick-stats-row')).toContainText('Queued: 0', { timeout: 20000 });
    await expect(page.locator('.quick-stats-row')).toContainText('Running: 0', { timeout: 20000 });

    // Perform human Approve, Remove, and Relabel on items
    const cardEq = page.locator('.comment-card', { hasText: '=CMD()' });
    await cardEq.getByRole('button', { name: '✓ Approve' }).click();
    await expect(cardEq).toContainText('✓ APPROVED');

    const cardPlus = page.locator('.comment-card', { hasText: '+1' });
    await cardPlus.getByRole('button', { name: /Remove/ }).click();
    await expect(cardPlus).toContainText('✕ REMOVED');

    const cardMinus = page.locator('.comment-card', { hasText: '-2' });
    await cardMinus.getByLabel('Relabel:').selectOption('spam');
    await expect(cardMinus.getByLabel('Relabel:')).toHaveValue('spam');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('mquen_moderation_export.csv');

    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const csvRaw = fs.readFileSync(downloadPath!, 'utf8');

    const matrix = parseCsvMatrix(csvRaw);
    expect(matrix[0]).toEqual([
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
    expect(matrix).toHaveLength(6);

    const byText = new Map(matrix.slice(1).map((row) => [row[1], row]));
    expect(byText.get("'=CMD()")?.[2]).toBe('approved');
    expect(byText.get("'+1")?.[2]).toBe('removed');
    expect(byText.get("'-2")?.[6]).toBe('spam');
    expect(byText.get("'-2")?.[11]).toBe('1');
    expect(byText.has("'@SUM(1,2)")).toBe(true);
    expect(byText.has("'\tmal")).toBe(true);

    trap.assertZeroErrors();
  });

  // =========================================================================
  // 5. R3 Offline/Online, Cloud Consent Persistence, Corrupt Rules & Stuck Running Recovery (Tier 3)
  // =========================================================================
  test('R3: Offline/Online switching, Cloud Consent persistence, corrupt mquen_rules resilience, and stuck running recovery', async ({
    page,
    context
  }) => {
    const trap = attachRuntimeErrorTrap(page);
    await page.goto('/');

    // Grant Cloud Consent -> active in session, and Section 1.8 resets to Off on reload
    await page.getByRole('button', { name: /Cloud Consent: Off/ }).click();
    await page.getByRole('button', { name: 'I Agree & Enable Cloud' }).click();
    await expect(page.getByRole('status')).toContainText('Cloud consent enabled');
    await expect(page.getByRole('button', { name: /Cloud Consent: Granted/ })).toBeVisible();

    // Revoke Cloud Consent in-session
    await page.getByRole('button', { name: /Cloud Consent: Granted/ }).click();
    await page.getByRole('button', { name: 'Revoke Cloud Consent' }).click();
    await expect(page.getByRole('button', { name: /Cloud Consent: Off/ })).toBeVisible();

    // Grant again, then verify reload resets Cloud Consent to Off by default (Section 1.8)
    await page.getByRole('button', { name: /Cloud Consent: Off/ }).click();
    await page.getByRole('button', { name: 'I Agree & Enable Cloud' }).click();
    await expect(page.getByRole('button', { name: /Cloud Consent: Granted/ })).toBeVisible();

    await seedIndexedDbComments(page, [
      {
        id: 'offline-check-1',
        text: 'ऑनलाइन परीक्षण टिप्पणी',
        status: 'needs_review',
        route: 'manual',
        attempts: 0,
        rulesVersion: 1,
        createdAt: Date.now()
      }
    ]);
    await page.reload();
    await expect(page.getByRole('button', { name: /Cloud Consent: Off/ })).toBeVisible();

    const checkCloudBtn = page.getByRole('button', { name: 'Check in Cloud' }).first();
    await expect(checkCloudBtn).toBeEnabled();

    await context.setOffline(true);
    await expect(page.locator('.status-pill--offline')).toContainText('Offline');
    await expect(page.locator('.gate-guidance-strip')).toContainText('Browser is offline.');
    await expect(checkCloudBtn).toBeDisabled();

    await context.setOffline(false);
    await expect(page.locator('.status-pill--online')).toContainText('Online');
    await expect(checkCloudBtn).toBeEnabled();

    // Corrupted mquen_rules JSON resilience + stuck 'running' IndexedDB recovery
    await page.evaluate(() => {
      localStorage.setItem('mquen_rules', '{broken-json');
    });
    await seedIndexedDbComments(page, [
      {
        id: 'stuck-running-1',
        text: 'यह अटका हुआ कमेंट है',
        status: 'running',
        route: 'manual',
        attempts: 1,
        rulesVersion: 1,
        createdAt: Date.now() + 500
      }
    ]);

    await page.reload();

    // Corrupted mquen_rules recovers cleanly to 0 active rules without error
    await expect(page.getByRole('button', { name: /Community Rules \(v1\): 0 active/ })).toBeVisible();

    // Stuck 'running' record recovered via getAllComments() -> queued -> needs_review (0 running)
    await expect(page.locator('.quick-stats-row')).toContainText('Running: 0');
    await expect(page.getByRole('button', { name: 'Needs Review (2)' })).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.status-badge--running')).toHaveCount(0);

    // Additional malformed mquen_rules localStorage shapes recover cleanly
    await page.evaluate(() => {
      localStorage.setItem('mquen_rules', '{"not":"an-array"}');
    });
    await page.reload();
    await expect(page.getByRole('button', { name: /Community Rules.*0 active/ })).toBeVisible();

    await page.evaluate(() => {
      localStorage.setItem('mquen_rules', '[123, null, "valid rule"]');
    });
    await page.reload();
    const validRuleBtn = page.getByRole('button', { name: /Community Rules.*1 active/ });
    await expect(validRuleBtn).toBeVisible();
    await validRuleBtn.click();
    await expect(page.locator('#community-rules-panel')).toContainText('valid rule');

    trap.assertZeroErrors();
  });

  // =========================================================================
  // 6. R2 TactileButton Pointer, Keyboard & Reduced-Motion Physics (Tier 1 + Tier 2)
  // =========================================================================
  test('R2: TactileButton spawns ripples on pointerdown/Enter/Space, blocks disabled/right-click, and obeys prefers-reduced-motion', async ({
    page
  }) => {
    const trap = attachRuntimeErrorTrap(page);
    await page.goto('/');

    // Load 1 comment so we also have a disabled button after approval
    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    await page.getByLabel('Comments (one per line):').fill('यह स्पर्श परीक्षण टिप्पणी है');
    await page.getByRole('button', { name: 'Add to Queue' }).click();

    const pauseBtn = page.locator('.action-toolbar button').nth(3);
    await expect(pauseBtn).toContainText('Pause Queue');

    // Pointerdown ripple + cleanup
    const box = await pauseBtn.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down({ button: 'left' });
    const pointerRipple = pauseBtn.locator('.tactile-ripple[data-ripple="true"]');
    await expect(pointerRipple).toHaveCount(1);
    await expect(pointerRipple).toHaveAttribute('aria-hidden', 'true');
    await page.mouse.up({ button: 'left' });
    await expect(pauseBtn.locator('.tactile-ripple[data-ripple="true"]')).toHaveCount(0, { timeout: 2000 });

    // Right-click must NOT spawn ripple
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2, { button: 'right' });
    await expect(pauseBtn.locator('.tactile-ripple[data-ripple="true"]')).toHaveCount(0);

    // Keyboard Space & Enter spawn ripple + data-pressed="true" and clean up
    await pauseBtn.focus();
    await page.keyboard.down(' ');
    await expect(pauseBtn).toHaveAttribute('data-pressed', 'true');
    await expect(pauseBtn.locator('.tactile-ripple[data-ripple="true"]')).toHaveCount(1);
    await page.keyboard.up(' ');
    await expect(pauseBtn.locator('.tactile-ripple[data-ripple="true"]')).toHaveCount(0, { timeout: 2000 });

    await pauseBtn.focus();
    await page.keyboard.down('Enter');
    await expect(pauseBtn).toHaveAttribute('data-pressed', 'true');
    await expect(pauseBtn.locator('.tactile-ripple[data-ripple="true"]')).toHaveCount(1);
    await page.keyboard.up('Enter');
    await expect(pauseBtn.locator('.tactile-ripple[data-ripple="true"]')).toHaveCount(0, { timeout: 2000 });

    // Disabled button must NOT spawn ripple
    const approveBtn = page.getByRole('button', { name: '✓ Approve' }).first();
    await approveBtn.click();
    await expect(approveBtn).toBeDisabled();
    await approveBtn.dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse' });
    await expect(approveBtn.locator('.tactile-ripple[data-ripple="true"]')).toHaveCount(0);

    // Reduced-motion mode: 0 ripples, animationName === 'none', transitionDuration === '0s', transform === 'none'
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await pauseBtn.focus();
    await page.keyboard.down(' ');
    await expect(pauseBtn.locator('.tactile-ripple[data-ripple="true"]')).toHaveCount(0);
    const reducedStyles = await pauseBtn.evaluate((el) => {
      const cs = window.getComputedStyle(el);
      return {
        animationName: cs.animationName,
        transitionDuration: cs.transitionDuration,
        transform: cs.transform
      };
    });
    expect(reducedStyles.animationName).toBe('none');
    expect(reducedStyles.transitionDuration).toBe('0s');
    expect(reducedStyles.transform).toBe('none');
    await page.keyboard.up(' ');

    await pauseBtn.dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse' });
    await expect(pauseBtn.locator('.tactile-ripple[data-ripple="true"]')).toHaveCount(0);

    trap.assertZeroErrors();
  });

  // =========================================================================
  // 7. R2 Queue Filters, Search, Relabel, Batch Triage & Keyboard Triage (Tier 1-4)
  // =========================================================================
  test('R2: filter chips, search + Reset Filters, Relabel persistence, Batch Triage Bar, and keyboard shortcuts + guards', async ({
    page
  }) => {
    const trap = attachRuntimeErrorTrap(page);
    await page.goto('/');

    const now = Date.now();
    await seedIndexedDbComments(page, [
      {
        id: 'seed-flagged',
        text: 'Buy crypto signals fast!!!',
        status: 'needs_review',
        route: 'prefer_device',
        modelLabel: 'spam',
        source: 'on_device',
        latencyMs: 120,
        attempts: 1,
        rulesVersion: 1,
        createdAt: now + 40
      },
      {
        id: 'seed-needs-review',
        text: 'यह एक सामान्य हिंदी टिप्पणी है',
        status: 'needs_review',
        route: 'manual',
        routeReason: 'Requires manual review',
        attempts: 0,
        rulesVersion: 1,
        createdAt: now + 30
      },
      {
        id: 'seed-approved',
        text: 'Helpful constructive feedback',
        status: 'approved',
        modelLabel: 'ok',
        humanLabel: 'ok',
        attempts: 1,
        rulesVersion: 1,
        createdAt: now + 20
      },
      {
        id: 'seed-removed',
        text: 'Rude personal attack sample',
        status: 'removed',
        modelLabel: 'insult',
        humanLabel: 'insult',
        attempts: 1,
        rulesVersion: 1,
        createdAt: now + 10
      }
    ]);
    await page.reload();

    // Filter chips & aria-pressed states
    const allChip = page.getByRole('button', { name: 'All (4)' });
    const needsChip = page.getByRole('button', { name: 'Needs Review (2)' });
    const flaggedChip = page.getByRole('button', { name: 'Flagged (1)' });
    const approvedChip = page.getByRole('button', { name: 'Approved (1)' });
    const removedChip = page.getByRole('button', { name: 'Removed (1)' });

    await expect(allChip).toHaveAttribute('aria-pressed', 'true');
    await flaggedChip.click();
    await expect(flaggedChip).toHaveAttribute('aria-pressed', 'true');
    await expect(allChip).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByText('Moderation Queue (1)')).toBeVisible();

    await needsChip.click();
    await expect(page.getByText('Moderation Queue (2)')).toBeVisible();
    await approvedChip.click();
    await expect(page.getByText('Moderation Queue (1)')).toBeVisible();
    await removedChip.click();
    await expect(page.getByText('Moderation Queue (1)')).toBeVisible();

    await allChip.click();
    await expect(page.getByText('Moderation Queue (4)')).toBeVisible();

    // Search + filtered-to-zero empty state + Reset Filters
    const searchInput = page.getByLabel('Search comments');
    await searchInput.fill('crypto');
    await expect(page.getByText('Moderation Queue (1)')).toBeVisible();
    await expect(page.getByText('Filtered from 4 total items')).toBeVisible();

    await searchInput.fill('zzzz-nonexistent-query');
    await expect(page.getByText('No comments match the current filter or search query.')).toBeVisible();
    await page.getByRole('button', { name: 'Reset Filters' }).click();
    await expect(page.getByText('Moderation Queue (4)')).toBeVisible();
    await expect(searchInput).toHaveValue('');

    // Relabel persistence across reload without finalizing status
    const flaggedCard = page.locator('.comment-card', { hasText: 'Buy crypto signals fast!!!' });
    await flaggedCard.getByLabel('Relabel:').selectOption('rule_break');
    await expect(flaggedCard.getByText('✓ APPROVED')).toHaveCount(0);
    await expect(flaggedCard.getByText('✕ REMOVED')).toHaveCount(0);
    await expect
      .poll(async () => {
        return page.evaluate(async () => {
          return await new Promise<string | undefined>((resolve) => {
            const req = indexedDB.open('mquen_local_db', 1);
            req.onsuccess = () => {
              const db = req.result;
              const tx = db.transaction('comments', 'readonly');
              const getReq = tx.objectStore('comments').get('seed-flagged');
              getReq.onsuccess = () => {
                db.close();
                resolve(getReq.result?.humanLabel);
              };
            };
          });
        });
      })
      .toBe('rule_break');
    await page.reload();
    await expect(
      page.locator('.comment-card', { hasText: 'Buy crypto signals fast!!!' }).getByLabel('Relabel:')
    ).toHaveValue('rule_break');

    // Batch Triage Bar hidden when 0 selected
    await expect(page.locator('.batch-triage-bar')).toHaveCount(0);

    // Check 2 cards -> Clear Selection
    await page.locator('#select-seed-flagged').check();
    await page.locator('#select-seed-needs-review').check();
    const batchBar = page.getByRole('region', { name: 'Batch Triage Actions' });
    await expect(batchBar).toBeVisible();
    await expect(batchBar).toContainText('2 comments selected');
    await batchBar.getByRole('button', { name: 'Clear Selection' }).click();
    await expect(batchBar).toHaveCount(0);

    // Batch Approve & Batch Remove
    await page.locator('#select-seed-needs-review').check();
    await batchBar.getByRole('button', { name: 'Approve Selected' }).click();
    await expect(page.getByRole('status')).toContainText('Approved 1 selected comment(s).');
    await expect(page.getByRole('button', { name: 'Approved (2)' })).toBeVisible();

    await page.locator('#select-seed-flagged').check();
    await batchBar.getByRole('button', { name: 'Remove Selected (in this app only)' }).click();
    await expect(page.getByRole('status')).toContainText('Removed 1 selected comment(s) in this app only.');
    await expect(page.getByRole('button', { name: 'Removed (2)' })).toBeVisible();

    // Seed two unreviewed cards for clean Keyboard Triage + Guard testing
    await seedIndexedDbComments(page, [
      {
        id: 'kbd-item-1',
        text: 'Keyboard triage target one',
        status: 'needs_review',
        modelLabel: 'spam',
        attempts: 1,
        rulesVersion: 1,
        createdAt: now + 200
      },
      {
        id: 'kbd-item-2',
        text: 'Keyboard triage target two',
        status: 'needs_review',
        modelLabel: 'insult',
        attempts: 1,
        rulesVersion: 1,
        createdAt: now + 150
      }
    ]);
    await page.reload();

    // Editable element guards: input, checkbox, select
    await searchInput.focus();
    await page.keyboard.press('j');
    await page.keyboard.press('?');
    await expect(page.locator('[data-focused="true"]')).toHaveCount(0);
    await expect(page.locator('#shortcuts-title')).toHaveCount(0);
    await searchInput.fill('');

    await page.locator('#select-kbd-item-1').focus();
    await page.keyboard.press('j');
    await page.keyboard.press('?');
    await expect(page.locator('[data-focused="true"]')).toHaveCount(0);
    await expect(page.locator('#shortcuts-title')).toHaveCount(0);

    await page.locator('#relabel-kbd-item-1').focus();
    await page.keyboard.press('j');
    await page.keyboard.press('?');
    await expect(page.locator('[data-focused="true"]')).toHaveCount(0);
    await expect(page.locator('#shortcuts-title')).toHaveCount(0);

    // Blur editable control -> '?' opens shortcuts modal; modal guard blocks 'j'
    await page.locator('h1').click();
    await page.keyboard.press('?');
    await expect(page.locator('#shortcuts-title')).toBeVisible();
    await page.keyboard.press('j');
    await expect(page.locator('[data-focused="true"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#shortcuts-title')).toHaveCount(0);

    // j / k navigation + e (explain -> error toast without console.error) + a + r
    await page.keyboard.press('j');
    await expect(page.locator('.comment-card[data-focused="true"]')).toContainText('Keyboard triage target one');
    await page.keyboard.press('j');
    await expect(page.locator('.comment-card[data-focused="true"]')).toContainText('Keyboard triage target two');
    await page.keyboard.press('k');
    await expect(page.locator('.comment-card[data-focused="true"]')).toContainText('Keyboard triage target one');

    await page.keyboard.press('e');
    const firstFocusedCard = page.locator('.comment-card[data-focused="true"]');
    await expect(firstFocusedCard.locator('.comment-explanation-box')).toContainText('Reason:', {
      timeout: 15000
    });
    await expect(firstFocusedCard.getByRole('button', { name: 'Explain' })).toBeEnabled();

    await page.keyboard.press('a');
    await expect(page.locator('.comment-card', { hasText: 'Keyboard triage target one' })).toContainText(
      '✓ APPROVED'
    );

    // Move focus to target two and remove with 'r'
    const focusedCard = page.locator('.comment-card[data-focused="true"]');
    for (let step = 0; step < 6; step++) {
      await page.keyboard.press('j');
      const txt = await focusedCard.innerText();
      if (txt.includes('Keyboard triage target two')) break;
    }
    await expect(focusedCard).toContainText('Keyboard triage target two');
    await page.keyboard.press('r');
    await expect(page.locator('.comment-card', { hasText: 'Keyboard triage target two' })).toContainText(
      '✕ REMOVED'
    );

    trap.assertZeroErrors();
  });

  // =========================================================================
  // 8. R2 Rules Accordion, All 4 AccessibleModals, File Upload Edges & Toasts (Tier 1-3)
  // =========================================================================
  test('R2: Community Rules accordion caps & Re-run Unreviewed, all 4 AccessibleModals, invalid uploads, and Clear All', async ({
    page
  }) => {
    const trap = attachRuntimeErrorTrap(page);
    await page.goto('/');

    // Rules accordion starts collapsed with disabled hidden controls
    const accordionTrigger = page.locator('.rules-accordion-trigger');
    const accordionPanel = page.locator('#community-rules-panel');
    await expect(accordionTrigger).toHaveAttribute('aria-expanded', 'false');
    await expect(accordionPanel).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('#new-rule-input')).toBeDisabled();
    await expect(page.locator('#community-rules-panel button', { hasText: '+ Add Rule' })).toBeDisabled();

    // Expand accordion -> controls enabled
    await accordionTrigger.click();
    await expect(accordionTrigger).toHaveAttribute('aria-expanded', 'true');
    await expect(accordionPanel).toHaveAttribute('aria-hidden', 'false');
    await expect(page.locator('#new-rule-input')).toBeEnabled();

    // 160-char cap check & Enter key submission
    const longRule = 'R'.repeat(180);
    await page.locator('#new-rule-input').fill(longRule);
    await expect(page.locator('#new-rule-input')).toHaveValue('R'.repeat(160));
    await page.keyboard.press('Enter');

    // Offer banner appears on rule update -> Dismiss works
    const offerBanner = page.locator('.rules-offer-banner');
    await expect(offerBanner).toBeVisible();
    await offerBanner.getByRole('button', { name: 'Dismiss' }).click();
    await expect(offerBanner).toHaveCount(0);

    // Add up to 5 rules -> input & + Add Rule disappear at max 5
    for (let i = 3; i <= 5; i++) {
      await page.locator('#new-rule-input').fill(`Custom Rule ${i}`);
      await page.getByRole('button', { name: '+ Add Rule' }).click();
    }
    await expect(page.getByRole('button', { name: /5 active \(max 5\)/ })).toBeVisible();
    await expect(page.locator('#new-rule-input')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '+ Add Rule' })).toHaveCount(0);

    // Delete 1 rule -> input & + Add Rule return; test Re-run Unreviewed preserves finalized items
    await seedIndexedDbComments(page, [
      {
        id: 'rerun-approved',
        text: 'Already approved comment',
        status: 'approved',
        humanLabel: 'ok',
        attempts: 1,
        rulesVersion: 1,
        createdAt: Date.now() + 20
      },
      {
        id: 'rerun-unreviewed',
        text: 'Unreviewed comment',
        status: 'failed',
        errorCode: 'device_unavailable',
        attempts: 1,
        rulesVersion: 1,
        createdAt: Date.now() + 10
      }
    ]);
    await page.reload();
    await page.getByRole('button', { name: 'Pause Queue' }).click();
    await page.locator('.rules-accordion-trigger').click();
    await page.locator('.tactile-btn--rule-remove').first().click();

    await expect(page.locator('#new-rule-input')).toBeVisible();
    await expect(page.getByRole('button', { name: '+ Add Rule' })).toBeVisible();
    await expect(page.locator('.rules-offer-banner')).toBeVisible();
    await page.getByRole('button', { name: 'Re-run Unreviewed' }).click();
    await expect(page.locator('.rules-offer-banner')).toHaveCount(0);

    // Approved item stayed approved; unreviewed item became queued
    await expect(page.locator('.comment-card', { hasText: 'Already approved comment' })).toContainText(
      '✓ APPROVED'
    );
    await expect(page.locator('.comment-card', { hasText: 'Unreviewed comment' })).toContainText('Queued');

    // Add/Import modal blank-textarea guard + invalid & valid .txt/.csv uploads
    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    const addDialog = page.getByRole('dialog');
    await expect(addDialog.getByRole('button', { name: 'Add to Queue' })).toBeDisabled();
    await addDialog.locator('#paste-comments-textarea').fill('   ');
    await expect(addDialog.getByRole('button', { name: 'Add to Queue' })).toBeDisabled();
    await addDialog.locator('#paste-comments-textarea').fill('');

    const fileInput = page.locator('#import-comments-file');

    await fileInput.setInputFiles({
      name: 'empty.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('   \n  ', 'utf8')
    });
    await expect(page.getByRole('status')).toContainText(/(No valid comments found in file\.|Accepted 0 comment\(s\)\.)/);

    await fileInput.setInputFiles({
      name: 'header-only.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('id,text,expected,split\n', 'utf8')
    });
    await expect(page.getByRole('status')).toContainText(/(No valid comments found in file\.|Accepted 0 comment\(s\)\.)/);

    await fileInput.setInputFiles({
      name: 'missing-text-col.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('id,other\n1,hello', 'utf8')
    });
    await expect(page.getByRole('status')).toContainText(/(No valid comments found in file\.|Accepted 0 comment\(s\)\.)/);

    // Valid .txt upload closes dialog and adds 2 items
    await fileInput.setInputFiles({
      name: 'comments.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Plain text line one\n\nPlain text line two\n', 'utf8')
    });
    await expect(addDialog).toBeHidden();
    await expect(page.getByText('Moderation Queue (4)')).toBeVisible();

    // Valid .csv upload with quoted comma closes dialog and adds 1 item
    await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
    await page.locator('#import-comments-file').setInputFiles({
      name: 'comments.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('id,text,expected,split\nc1,"Hello, quoted world",ok,test\n', 'utf8')
    });
    await expect(addDialog).toBeHidden();
    await expect(page.getByText('Moderation Queue (5)')).toBeVisible();
    await expect(page.locator('.comment-body-text', { hasText: 'Hello, quoted world' })).toBeVisible();
    await page.getByRole('status').getByRole('button', { name: 'Dismiss notification' }).click();

    // Test AccessibleModal focus trap, Escape, backdrop & restoration across ALL 4 modals
    await assertModalLifecycle(
      page,
      page.getByRole('button', { name: '+ Add / Import Comments' }),
      'add-comments-title',
      'escape'
    );
    await assertModalLifecycle(
      page,
      page.getByRole('button', { name: /Cloud Consent:/ }),
      'consent-title',
      'backdrop'
    );
    await assertModalLifecycle(
      page,
      page.getByRole('button', { name: 'Keyboard shortcuts' }),
      'shortcuts-title',
      'escape'
    );
    await assertModalLifecycle(
      page,
      page.getByRole('button', { name: 'Clear All' }),
      'clear-confirm-title',
      'escape'
    );

    // Clear All cancel vs confirm
    await page.getByRole('button', { name: 'Clear All' }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Moderation Queue (5)')).toBeVisible();

    await page.getByRole('button', { name: 'Clear All' }).click();
    await page.getByRole('button', { name: 'Confirm Clear All' }).click();
    await expect(page.getByText('Moderation Queue (0)')).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Cleared all comments from local IndexedDB.');

    trap.assertZeroErrors();
  });

  // =========================================================================
  // 9. R2 /eval Navigation, Progressbar, Metrics & Clipboard Branches (Tier 1 + Tier 4)
  // =========================================================================
  test('R2: /eval paired labels, benchmark progressbar, summary metrics, and clipboard success/denied toasts', async ({
    page,
    context
  }) => {
    test.slow();
    const trap = attachRuntimeErrorTrap(page);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');

    await page.getByRole('button', { name: 'Eval Benchmark (/eval)' }).click();
    await expect(page.locator('#eval-page-title')).toHaveText('In-Browser Evaluation Benchmark (/eval)');

    // Zero literal $ LaTeX markers
    const bodyText = await page.locator('main').innerText();
    expect(bodyText).not.toContain('$');

    // Paired label controls
    const splitSelect = page.getByLabel('Dataset Split:');
    const modeSelect = page.getByLabel('Inference Mode:');
    await expect(splitSelect).toBeVisible();
    await expect(modeSelect).toBeVisible();

    await splitSelect.selectOption('tune');
    await modeSelect.selectOption('only_on_device');

    await page.getByRole('button', { name: 'Run Benchmark' }).click();

    const evalProgress = page.getByRole('progressbar', { name: 'Evaluation benchmark progress' });
    await expect(evalProgress).toBeVisible();
    await expect(evalProgress).toHaveAttribute('aria-valuemin', '0');
    await expect(evalProgress).toHaveAttribute('aria-valuemax', '100');

    await expect(page.getByRole('status')).toContainText('Benchmark finished for 30 comments.', {
      timeout: 75000
    });
    const summaryGrid = page.locator('.eval-summary-grid');
    await expect(summaryGrid.getByText('Accuracy (95% Wilson)')).toBeVisible();
    await expect(summaryGrid.getByText('Median Latency')).toBeVisible();
    await expect(summaryGrid.getByText('Local Share')).toBeVisible();
    await expect(summaryGrid.getByText('Harmless Wrongly Flagged')).toBeVisible();
    await expect(page.locator('.eval-preview-pre')).toContainText('# MQuen Local');

    // Clipboard success branch
    await page.getByRole('button', { name: 'Copy Markdown to Clipboard' }).click();
    await expect(page.getByRole('status')).toContainText('RESULTS.md copied to clipboard.');
    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toContain('# MQuen Local');

    // Clipboard denied branch
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: () => Promise.reject(new Error('Clipboard write blocked'))
        }
      });
    });
    await page.getByRole('button', { name: 'Copy Markdown to Clipboard' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Copy failed:' })).toBeVisible();

    // Scoped Back to Queue (strict-mode safe with 2 Back buttons on /eval)
    await page.locator('main').getByRole('button', { name: '← Back to Queue' }).click();
    await expect(page.locator('h1')).toHaveText('MQuen Local');

    trap.assertZeroErrors();
  });

  // =========================================================================
  // 10. R2 /antislop Landmarks, Skip Link, Tap Targets >=44px & Responsive Reflow (Tier 1 + Tier 2)
  // =========================================================================
  test('R2: /antislop landmarks, skip-link, paired labels, >=44px tap targets, and zero horizontal overflow at 1440x900 and 375x812', async ({
    page
  }) => {
    const trap = attachRuntimeErrorTrap(page);

    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 375, height: 812 }
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/');

      // Landmarks, lang, single h1, progressbar
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.locator('header')).toHaveCount(1);
      await expect(page.locator('main#main-content')).toHaveCount(1);
      await expect(page.locator('h1')).toHaveCount(1);

      const queueProgress = page.getByRole('progressbar', { name: 'Moderation queue progress' });
      await expect(queueProgress).toHaveAttribute('aria-valuemin', '0');
      await expect(queueProgress).toHaveAttribute('aria-valuemax', '100');

      // Skip-link keyboard activation moves focus to #main-content and reveals skip link in viewport
      await page.keyboard.press('Tab');
      const skipLink = page.locator('a.skip-link');
      await expect(skipLink).toBeFocused();
      const skipBox = await skipLink.boundingBox();
      expect(skipBox).not.toBeNull();
      expect(skipBox!.y).toBeGreaterThanOrEqual(0);
      await page.keyboard.press('Enter');
      await expect(page.locator('#main-content')).toBeFocused();

      // Zero horizontal overflow on Queue view
      const queueOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(queueOverflow, `Horizontal overflow on / at ${viewport.width}x${viewport.height}`).toBe(false);

      // Seed 1 card so card checkboxes, relabel, and action buttons are measured
      await seedIndexedDbComments(page, [
        {
          id: 'layout-card-1',
          text: 'SuperLongUnbrokenTokenWithoutSpacesToTestWordWrappingBehavior1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ',
          status: 'needs_review',
          attempts: 0,
          rulesVersion: 1,
          createdAt: Date.now()
        }
      ]);
      await page.reload();

      const overflowWithCard = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflowWithCard, `Overflow with long token at ${viewport.width}x${viewport.height}`).toBe(false);

      // Tap targets >= 44px height on tactile buttons, filter chips, selects, search input, and card checkbox label
      const heights = await page.evaluate(() => {
        const selectors = [
          '.tactile-btn',
          '.filter-chip',
          '.card-select-label',
          'select',
          '#queue-search'
        ];
        const bad: Array<{ selector: string; text: string; height: number }> = [];
        for (const sel of selectors) {
          for (const el of document.querySelectorAll(sel)) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            if (rect.height < 44) {
              bad.push({
                selector: sel,
                text: (el.textContent || '').trim().slice(0, 30),
                height: rect.height
              });
            }
          }
        }
        return bad;
      });
      expect(heights, `Tap target(s) < 44px at ${viewport.width}x${viewport.height}`).toEqual([]);

      // Check #import-comments-file height >= 44px inside Add modal (wait for 180ms panel entrance animation)
      await page.getByRole('button', { name: '+ Add / Import Comments' }).click();
      await expect
        .poll(async () => (await page.locator('#import-comments-file').boundingBox())?.height ?? 0)
        .toBeGreaterThanOrEqual(44);
      await page.keyboard.press('Escape');

      // Navigate to /eval and verify single h1, zero overflow, and >= 44px interactive controls
      await page.getByRole('button', { name: 'Eval Benchmark (/eval)' }).click();
      await expect(page.locator('h1')).toHaveCount(1);
      const evalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(evalOverflow, `Horizontal overflow on /eval at ${viewport.width}x${viewport.height}`).toBe(false);
      const evalHeights = await page.evaluate(() => {
        const bad: Array<{ selector: string; text: string; height: number }> = [];
        for (const sel of ['.tactile-btn', 'select']) {
          for (const el of document.querySelectorAll(sel)) {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) continue;
            if (rect.height < 44) {
              bad.push({
                selector: sel,
                text: (el.textContent || '').trim().slice(0, 30),
                height: rect.height
              });
            }
          }
        }
        return bad;
      });
      expect(evalHeights, `/eval tap target(s) < 44px at ${viewport.width}x${viewport.height}`).toEqual([]);
    }

    trap.assertZeroErrors();
  });
});
