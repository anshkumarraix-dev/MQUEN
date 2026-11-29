import { test, expect } from '@playwright/test';

test.describe('MQuen Local Moderation Flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('loads home page and shows synthetic data warning', async ({ page }) => {
    await expect(page.locator('h1')).toContainText('MQuen Local');
    await expect(page.locator('text=Synthetic Comments Only')).toBeVisible();
  });

  test('loads 20 synthetic samples and updates queue counts', async ({ page }) => {
    const loadButton = page.locator('button:has-text("+ Load 20 Synthetic Samples")');
    await expect(loadButton).toBeVisible();
    await loadButton.click();

    // Verify queue displays 20 comments
    await expect(page.locator('text=Moderation Queue (20)')).toBeVisible();

    // Verify card actions are accessible
    const firstCard = page.locator('button:has-text("✓ Approve")').first();
    await expect(firstCard).toBeVisible();
  });

  test('moderator can approve and remove comments with in-app-only disclaimer', async ({ page }) => {
    await page.locator('button:has-text("+ Load 20 Synthetic Samples")').click();

    // Approve first comment
    const approveBtn = page.locator('button:has-text("✓ Approve")').first();
    await approveBtn.click();
    await expect(page.locator('text=✓ APPROVED').first()).toBeVisible();

    // Remove second comment
    const removeBtn = page.locator('button:has-text("✕ Remove")').first();
    await expect(removeBtn).toContainText('(in this app only)');
    await removeBtn.click();
    await expect(page.locator('text=✕ REMOVED').first()).toBeVisible();
  });

  test('toggles pause and resume queue', async ({ page }) => {
    const pauseBtn = page.locator('button:has-text("Pause Queue")');
    await expect(pauseBtn).toBeVisible();
    await pauseBtn.click();

    await expect(page.locator('button:has-text("Resume Queue")')).toBeVisible();
    await page.locator('button:has-text("Resume Queue")').click();
    await expect(page.locator('button:has-text("Pause Queue")')).toBeVisible();
  });

  test('opens and closes cloud consent modal', async ({ page }) => {
    const consentPill = page.locator('text=Cloud Consent: Off');
    await expect(consentPill).toBeVisible();
    await consentPill.click();

    await expect(page.locator('#consent-title')).toContainText('Cloud AI Consent & Terms');
    await expect(page.locator('text=EEA, UK, or Switzerland')).toBeVisible();

    // Close modal
    await page.locator('button:has-text("Close")').click();
    await expect(page.locator('#consent-title')).not.toBeVisible();
  });

  test('navigates to in-browser evaluation benchmark (/eval)', async ({ page }) => {
    const evalBtn = page.locator('button:has-text("Eval Benchmark (/eval)")');
    await expect(evalBtn).toBeVisible();
    await evalBtn.click();

    await expect(page.locator('h1', { hasText: 'In-Browser Evaluation Benchmark' })).toBeVisible();
    await expect(page.locator('text=Dataset Split:')).toBeVisible();

    // Navigate back to queue
    await page.locator('button:has-text("← Back to Queue")').first().click();
    await expect(page.locator('h1', { hasText: 'MQuen Local' })).toBeVisible();
  });
});
