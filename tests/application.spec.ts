import { expect, test } from '@playwright/test';
import type { Batch } from '../web/stats';

const slate = '/?day=2026-12-23';
const lakers = slate + '&game=LAL-DEN';
test('December roster is shared by player profiles and game results', async ({ page }) => {
  await page.goto(lakers + '#players');
  const roster = page.locator('.roster');
  await expect(roster.getByRole('link')).toHaveCount(18);
  await expect(roster).toContainText('Walker Kessler');
  await expect(roster).toContainText('Matisse Thybulle');
  await expect(roster).not.toContainText('LeBron James');
  await expect(roster).not.toContainText('Rui Hachimura');
  await roster.getByText('Arthur Kaluma').click();
  await expect(page.locator('.profile')).toContainText('Two-way');
  await expect(page.locator('.profile')).toContainText('No recorded appearances');
  await expect(page.getByRole('button', { name: 'Export player graphic' })).toBeDisabled();
  await page.getByRole('link', { name: 'Simulation', exact: true }).click();
  await expect(page.locator('.profile')).toContainText('Reserve estimate');
  await expect(page.locator('.profile')).toContainText('Included');
  await page.getByRole('button', { name: 'DEN', exact: true }).click();
  await expect(roster).toContainText('Rui Hachimura');
  await page.getByRole('link', { name: 'Results', exact: true }).click();
  await expect(page.locator('tbody').first()).toContainText('Arthur Kaluma');
  await expect(page.locator('tbody').last()).toContainText('Rui Hachimura');
  await expect(page.locator('tbody tr').filter({ hasText: 'Arthur Kaluma' })).not.toContainText('DNP');
  await page.getByLabel('Game number').fill('10000');
  await page.getByLabel('Game number').press('Enter');
  await expect(page.locator('.final .mono')).toContainText('10,000');
  await expect(page.locator('tbody tr').filter({ hasText: 'Arthur Kaluma' })).not.toContainText('DNP');
});

test('season filters use true box scores and follow traded players across teams', async ({ page }) => {
  await page.goto(lakers + '#players');
  await expect(page.locator('.profile h1')).toHaveText('Luka Dončić');
  await expect(page.locator('.profile-source')).toContainText('Dec 22, 2026');
  await expect(page.locator('.profile-source')).toContainText('ESPN via SportsDataverse');
  await page.getByRole('button', { name: 'Last 5', exact: true }).click();
  await expect(page.locator('tbody td:nth-child(4)')).toHaveText(['39', '42', '42', '27', '45']);
  await expect(page.locator('.profile .split b').first()).toHaveText('39.0');
  await expect(page.locator('.stat-list > div')).toHaveText([
    'FG%46.6%',
    '3P%38.7%',
    'FT%79.2%',
    'USG%42.2%',
  ]);
  await page.getByRole('button', { name: 'Season', exact: true }).click();
  await expect(page.locator('tbody tr')).toHaveCount(24);
  await expect(page.locator('.profile .split b').first()).toHaveText('36.5');
  await page.getByRole('button', { name: 'vs DEN' }).click();
  await expect(page.getByText(/No appearances against DEN/)).toBeVisible();
  await page.getByRole('button', { name: 'DEN', exact: true }).click();
  await page.locator('.roster').getByText('Rui Hachimura').click();
  await expect(page.getByRole('button', { name: 'vs LAL' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('tbody td:first-child')).toHaveText([
    /12\/19 DEN .*LAL/,
    /10\/23 LAC .*LAL/,
  ]);
  await expect(page.locator('tbody td:nth-child(4)')).toHaveText(['9', '16']);
  await expect(page.locator('.profile')).toContainText('Small sample of 2 appearances');
});

test('the report controls every draw, matchup and profile mean, and threshold population', async ({
  page,
}) => {
  const response = page.waitForResponse((r) => r.url().includes('/api/simulate/10000/42?'));
  await page.goto(lakers + '#players/1629029/projection');
  const batch: Batch = await (await response).json();
  const luka = batch.teams[0].players[0];
  const played = luka.pts.filter((_, i) => luka.min[i] > 0);
  expect(played.length).toBeGreaterThan(0);
  expect(played.length).toEqual(10000);
  const kaluma = batch.teams[0].players.at(-1)!;
  expect(kaluma.min.every((m) => m > 0)).toBe(true);
  const mean = (values: number[]) => (values.reduce((s, v) => s + v, 0) / values.length).toFixed(1);
  const above = (values: number[]) =>
    (100 * (values.filter((v) => v > 20.5).length / values.length)).toFixed(1) + '%';
  const firstMean = page.locator('.profile .split b').first();
  const rate = page.locator('.threshold .split b').last();
  await expect(firstMean).toHaveText(mean(luka.pts));
  await page.getByLabel('Threshold', { exact: true }).fill('20.5');
  await expect(rate).toHaveText(above(luka.pts));
  await expect(page.locator('.context')).toContainText('Played in 10,000 of 10,000 simulations');
  await expect(page.locator('.context-strip strong')).toHaveText(['36.5', '34.3', '—']);
  await page.getByText('How the projection compares').click();
  await expect(page.locator('.context tbody tr').last().locator('td').last()).toHaveText(mean(played));
  await page.getByRole('link', { name: 'Matchup', exact: true }).click();
  await expect(page.locator('.projections tbody tr').first().locator('td').nth(2)).toHaveText(
    mean(played),
  );
  await page.locator('summary').filter({ hasText: 'Availability' }).click();
  await page.locator('.rotation').getByText('Cam Whitmore').click();
  await expect(page.locator('.profile')).toContainText('Listed Out');
  await expect(page.locator('.profile .plot')).toHaveCount(0);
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
    const ot = Number((await page.locator('.final .mono').textContent())?.match(/(\d+)OT/)?.[1] ?? 0);
    const scores = await page.locator('.final-score b').allTextContents();
    const rotations = await page.locator('.results tbody').evaluateAll((bodies) =>
      bodies.map((body) =>
        Array.from(body.querySelectorAll('tr'))
          .filter((row) => !row.textContent?.includes('DNP'))
          .map((row) => ({
            minutes: Number(row.cells[1].textContent),
            points: Number(row.cells[2].textContent),
          })),
      ),
    );
    expect(rotations).toHaveLength(2);
    for (const [i, active] of rotations.entries()) {
      expect(active.length).toBeGreaterThanOrEqual(5);
      expect(active.length).toBeLessThanOrEqual(18);
      expect(active.every((p) => p.minutes > 0 && p.minutes <= 48 + 5 * ot)).toBe(true);
      expect(active.reduce((sum, p) => sum + p.minutes, 0)).toBe(240 + 25 * ot);
      expect(active.reduce((sum, p) => sum + p.points, 0)).toBe(Number(scores[i]));
    }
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
  await expect(page.getByText(/No appearances against BOS/)).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(0);
  await page.getByRole('button', { name: 'Season', exact: true }).click();
  await expect(page.locator('tbody tr')).toHaveCount(27);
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
