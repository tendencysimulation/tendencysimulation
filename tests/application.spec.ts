import { expect, test } from '@playwright/test';

const slate = '/?day=2026-12-23';
test('December roster is shared by player profiles and game results', async ({ page }) => {
  await page.goto(slate + '&game=LAL-DEN#players');
  const roster = page.locator('.roster');
  await expect(roster.getByRole('link')).toHaveCount(18);
  await expect(roster).toContainText('Walker Kessler');
  await expect(roster).toContainText('Matisse Thybulle');
  await expect(roster).not.toContainText('LeBron James');
  await expect(roster).not.toContainText('Rui Hachimura');
  await roster.getByText('Arthur Kaluma').click();
  await expect(page.locator('.profile')).toContainText('Two-way');
  await page.getByRole('button', { name: 'DEN', exact: true }).click();
  await expect(roster).toContainText('Rui Hachimura');
  await page.getByRole('link', { name: 'Results', exact: true }).click();
  await expect(page.locator('tbody').first()).toContainText('Arthur Kaluma');
  await expect(page.locator('tbody').last()).toContainText('Rui Hachimura');
  await expect(page.locator('tbody tr').filter({ hasText: 'DNP' })).toHaveCount(16);
});
test('all 15 games including teams outside LA open their own simulation', async ({ page }) => {
  test.setTimeout(100_000);
  await page.goto(slate);
  const links = page.locator('.fixture-link');
  await expect(links).toHaveCount(15);
  await expect(links.filter({ hasText: 'Nuggets' })).toContainText('10:00 PM ET');
  const urls = await links.evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
  const seen = new Set<string>();
  for (const url of urls) {
    const codes = new URL(url).searchParams.get('game')!.split('-');
    codes.forEach((c) => seen.add(c));
    await page.goto(url);
    await expect(page.locator('.legend span')).toHaveText(codes);
    await expect(page.locator('.win-freq b')).toHaveCount(2);
    await page.getByRole('link', { name: 'Results', exact: true }).click();
    await expect(page.locator('.final-score span').first()).toContainText(codes[0]);
    await expect(page.locator('.final-score span').last()).toContainText(codes[1]);
    const rows = page.locator('tbody tr');
    expect(await rows.count()).toBeGreaterThanOrEqual(34);
    await expect(rows.filter({ hasNotText: 'DNP' })).toHaveCount(20);
  }
  expect(seen.size).toBe(30);
});

test('mobile selection, simulation size, reproducibility and individual box score', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(slate);
  await page.locator('.fixture-link').filter({ hasText: 'Celtics' }).click();
  await expect(page.locator('.legend span')).toHaveText(['BOS', 'POR']);
  await page.getByRole('link', { name: 'Simulations', exact: true }).click();
  for (const n of [100, 1000, 10000]) {
    await page.getByLabel('Simulation count').selectOption(String(n));
    await page.getByLabel('Random seed', { exact: true }).fill('123');
    await page.getByRole('button', { name: 'Run simulation' }).click();
    await expect(page.locator('.fixture .subtitle')).toHaveText(
      n.toLocaleString('en-US') + ' games / Seed 123',
    );
  }
  await page.getByRole('link', { name: 'Inspect games' }).click();
  await page.getByLabel('Game number').fill('10000');
  await page.getByLabel('Game number').press('Enter');
  await expect(page.locator('.final .mono')).toContainText('10,000');
  await expect(page.getByLabel('Next game')).toBeDisabled();
  const scores = await page.locator('.final-score b').allTextContents();
  expect(await page.locator('tfoot td:nth-child(3)').allTextContents()).toEqual(scores);
  await page.getByRole('button', { name: 'Find overtime' }).click();
  await expect(page.locator('.final .mono')).toContainText('OT');
  const ot = Number((await page.locator('.final .mono').innerText()).match(/(\d+)OT/)![1]);
  await expect(page.locator('tfoot td:nth-child(2)')).toHaveText([
    String(240 + 25 * ot),
    String(240 + 25 * ot),
  ]);
  await page.reload();
  await page.getByLabel('Game number').fill('10000');
  await page.getByLabel('Game number').press('Enter');
  await expect(page.locator('.final-score b')).toHaveText(scores);
  await page.getByRole('link', { name: 'Players', exact: true }).click();
  await page.getByRole('button', { name: 'POR', exact: true }).click();
  await page.getByRole('button', { name: 'vs BOS' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(3);
  await page.getByRole('link', { name: 'Simulation', exact: true }).click();
  await page.getByLabel('Statistic', { exact: true }).selectOption('ast');
  await page.getByLabel('Threshold', { exact: true }).fill('5');
  await expect(page.locator('.threshold')).toContainText('Above 5');
  await page.getByRole('button', { name: 'Methodology' }).click();
  await expect(page.getByRole('dialog')).toContainText('calibration');
  await page.keyboard.press('Escape');
});

test('layout stays within the viewport throughout the product', async ({ page }) => {
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(slate);
    await expect(page.locator('.fixture-link')).toHaveCount(15);
    await page.evaluate(() => document.fonts.ready);
    for (const tab of ['schedule', 'matchup', 'players', 'simulations', 'results']) {
      await page.locator('nav a').filter({ hasText: tab }).click();
      await expect(page.locator('nav [aria-current]')).toHaveText(tab[0].toUpperCase() + tab.slice(1));
      expect(await page.evaluate(() => document.documentElement.scrollWidth), tab + ' ' + width).toBe(
        width,
      );
      await expect(page.locator('img')).toHaveCount(0);
    }
  }
});
test('off-day has a useful empty state', async ({ page }) => {
  await page.goto('/?day=2026-12-24');
  await expect(page.getByText('No NBA games scheduled.')).toBeVisible();
  await page.getByLabel('Next day').click();
  await expect(page.locator('.fixture-link')).toHaveCount(5);
});
