import { test, expect } from '@playwright/test';
import type { Batch } from '../web/stats';

test('phone parlay grades the same draws, revises lines and blocks inactive props', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const response = page.waitForResponse((r) => r.url().includes('/api/simulate/'));
  await page.goto('/?day=2026-12-23&game=LAL-DEN#matchup/parlay');
  const b: Batch = await (await response).json();
  const add = page.getByRole('button', { name: 'Add selection', exact: true });
  await add.click();
  const market = page.locator('#market-start');
  await market.selectOption('player');
  await page.getByRole('combobox', { name: 'Player', exact: true }).selectOption('1629029');
  await page.getByLabel('Line', { exact: true }).fill('30.5');
  await page.locator('.alt-lines button').last().click();
  await add.click();
  const result = page.locator('.ticket-result strong');
  const hits = b.teams[0].scores.filter(
    (s, i) => s > b.teams[1].scores[i] && b.teams[0].players[0].pts[i] > 31.5,
  ).length;
  await expect(result).toHaveText((100 * (hits / b.count)).toFixed(1) + '%');
  await page.getByLabel('Parlay odds').fill('+150');
  await expect(page.locator('.price-check')).toContainText('40.0%');
  await page.getByRole('button', { name: /Edit Luka/ }).click();
  await page.getByLabel('Line', { exact: true }).fill('32');
  await page.getByText('Save changes').click();
  await expect(page.getByLabel('Parlay odds')).toHaveValue('');
  await page.getByRole('button', { name: 'Edit lineups' }).click();
  await page.getByLabel(/Include Luka/).uncheck();
  await page.getByRole('dialog').getByText('Run 10,000 simulations').click();
  await expect(page.locator('.ticket')).toContainText('Excluded from lineup', { timeout: 15000 });
  await expect(result).toHaveCount(0);
  await page.getByRole('button', { name: /Remove Luka/ }).click();
  await expect(result).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
