import { expect, test } from '@playwright/test';

const pageUrl = '/?day=2026-12-23&game=LAL-DEN';
test('previous meeting, forecast comparison and chronological game audit', async ({ page }) => {
  await page.goto(pageUrl + '#matchup');
  await expect(page.locator('.prior')).toContainText('1 meeting');
  await expect(page.locator('.prior tr').last().locator('td')).toHaveText([/Dec 19/, '114', '106']);
  await expect(page.locator('.prior tbody tr').nth(1).locator('td').last()).toHaveText('113.1');
  await page.getByRole('link', { name: 'View model backtest' }).click();
  await expect(page.locator('.audit-numbers b')).toHaveText(['8.67', '10.97', '11.03', '84.7%']);
  const rows = page.locator('button.audit-row');
  await expect(rows).toHaveCount(95);
  await page.getByRole('button', { name: 'When playing' }).click();
  await expect(page.locator('.audit-grid').last()).toContainText('2,036 actual appearances');
  await page.getByLabel('Filter backtest by team').selectOption('LAL');
  await expect(rows.filter({ hasNotText: 'LAL' })).toHaveCount(0);
  await rows.first().click();
  const modal = page.getByRole('dialog');
  await expect(modal).toContainText('Luka Dončić');
  await modal.getByRole('button', { name: 'AST' }).click();
  await expect(modal.getByRole('button', { name: 'AST' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Export graphic' }).click();
  await expect(page.getByRole('dialog').locator('canvas')).toHaveAccessibleName(/95 backtested games/);
  await page.keyboard.press('Escape');
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});
test('no use of the December snapshot for earlier dates', async ({ page }) => {
  await page.goto('/?day=2026-12-19#matchup');
  await expect(page.getByText(/Forecasts start December 23/)).toBeVisible();
  await expect(page.locator('.run')).toHaveCount(0);
});

test('off-day recap reconciles the pregame simulation with the final and later slates update', async ({
  page,
}) => {
  await page.goto('/?day=2026-12-24');
  await page.getByRole('link', { name: 'Compare all 15 games' }).click();
  await expect(page.locator('.recap .audit-numbers b')).toHaveText([
    '7 / 15',
    '12.01',
    '11.97',
    '73.3%',
  ]);
  await expect(page.locator('button.audit-row')).toHaveCount(15);
  await page.locator('button.audit-row').filter({ hasText: 'LAL' }).click();
  const modal = page.getByRole('dialog');
  await expect(modal).toContainText('Final 110 – 132');
  const luka = modal.locator('tbody tr').filter({ hasText: 'Dončić' });
  await expect(luka.locator('td')).toHaveText([/Luka/, '32.9', '24', '8.9']);
  await modal.getByRole('button', { name: 'MIN' }).click();
  await expect(luka.locator('td')).toHaveText([/Luka/, '34.7', '24', '10.7']);
  await page.keyboard.press('Escape');
  await page.goto('/?day=2026-12-25#players/1629029');
  await expect(page.locator('.profile-source').first()).toContainText('Dec 23, 2026');
  await expect(page.locator('tbody tr')).toHaveCount(25);
  await expect(page.locator('.profile .split b').first()).toHaveText('36.0');
});
