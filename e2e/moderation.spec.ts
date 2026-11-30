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

test.describe('MQuen Local Moderation Flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('loads home page and shows synthetic data warning', async ({ page }) => {
    const trap = attachRuntimeErrorTrap(page);
    await expect(page.locator('h1')).toContainText('MQuen Local');

    const guardrailBtn = page.getByRole('button', { name: 'Synthetic Data Guardrail' });
    await expect(guardrailBtn).toBeVisible();
    await guardrailBtn.click();
    await expect(guardrailBtn).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText('Synthetic Comments Only')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByText('Synthetic Comments Only')).toHaveCount(0);
    await expect(guardrailBtn).toBeFocused();
    trap.assertZeroErrors();
  });

  test('loads 20 synthetic samples and updates queue counts', async ({ page }) => {
    const trap = attachRuntimeErrorTrap(page);
    const loadButton = page
      .locator('#main-content')
      .getByRole('button', { name: '+ Load 20 Synthetic Samples' });
    await expect(loadButton).toBeVisible();
    await loadButton.click();

    // Verify queue displays 20 comments
    await expect(page.locator('text=Moderation Queue (20)')).toBeVisible();

    // Verify card actions are accessible
    const firstCard = page.locator('button:has-text("✓ Approve")').first();
    await expect(firstCard).toBeVisible();
    trap.assertZeroErrors();
  });

  test('moderator can approve and remove comments with in-app-only disclaimer', async ({ page }) => {
    const trap = attachRuntimeErrorTrap(page);
    await page
      .getByRole('banner')
      .getByRole('button', { name: '+ Load 20 Synthetic Samples' })
      .click();

    // Approve first comment
    const approveBtn = page.locator('button:has-text("✓ Approve")').first();
    await approveBtn.click();
    await expect(page.locator('text=✓ APPROVED').first()).toBeVisible();

    // Remove second comment
    const removeBtn = page.locator('button:has-text("✕ Remove")').first();
    await expect(removeBtn).toContainText('(in this app only)');
    await removeBtn.click();
    await expect(page.locator('text=✕ REMOVED').first()).toBeVisible();
    trap.assertZeroErrors();
  });

  test('toggles pause and resume queue', async ({ page }) => {
    const trap = attachRuntimeErrorTrap(page);
    const pauseBtn = page.locator('button:has-text("Pause Queue")');
    await expect(pauseBtn).toBeVisible();
    await pauseBtn.click();

    await expect(page.locator('button:has-text("Resume Queue")')).toBeVisible();
    await page.locator('button:has-text("Resume Queue")').click();
    await expect(page.locator('button:has-text("Pause Queue")')).toBeVisible();
    trap.assertZeroErrors();
  });

  test('opens and closes cloud consent modal', async ({ page }) => {
    const trap = attachRuntimeErrorTrap(page);
    const consentPill = page.locator('text=Cloud Consent: Off');
    await expect(consentPill).toBeVisible();
    await consentPill.click();

    await expect(page.locator('#consent-title')).toContainText('Cloud AI Consent & Terms');
    await expect(page.locator('text=EEA, UK, or Switzerland')).toBeVisible();

    // Close modal
    await page.locator('button:has-text("Close")').click();
    await expect(page.locator('#consent-title')).not.toBeVisible();
    trap.assertZeroErrors();
  });

  test('navigates to in-browser evaluation benchmark (/eval)', async ({ page }) => {
    const trap = attachRuntimeErrorTrap(page);
    const evalBtn = page.locator('button:has-text("Eval Benchmark (/eval)")');
    await expect(evalBtn).toBeVisible();
    await evalBtn.click();

    await expect(page.locator('h1', { hasText: 'In-Browser Evaluation Benchmark' })).toBeVisible();
    await expect(page.locator('text=Dataset Split:')).toBeVisible();

    // Navigate back to queue
    await page.locator('button:has-text("← Back to Queue")').first().click();
    await expect(page.locator('h1', { hasText: 'MQuen Local' })).toBeVisible();
    trap.assertZeroErrors();
  });
});
