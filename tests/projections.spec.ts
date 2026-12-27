import { expect, test } from '@playwright/test';
import type { Batch, Matchup } from '../web/stats';

const matchup = '/?day=2026-12-23&game=LAL-DEN#matchup';

test('the phone slider reaches every column while names and headers stay in place', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(matchup);
  const panel = page.locator('.projection-panel');
  const scroll = panel.locator('.projection-scroll');
  const slider = panel.getByRole('slider', { name: 'Visible statistics' });
  await expect(panel.locator('tbody tr')).toHaveCount(18);
  await page.evaluate(() => document.fonts.ready);
  await scroll.scrollIntoViewIfNeeded();
  const corner = panel.locator('thead th').first();
  const offset = () =>
    corner.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const view = el.closest('.projection-scroll')!.getBoundingClientRect();
      return [Math.round(box.left - view.left), Math.round(box.top - view.top)];
    });
  const start = await offset();
  await panel.getByRole('button', { name: 'Next statistics' }).click();
  await expect.poll(() => scroll.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await panel.getByRole('button', { name: 'Previous statistics' }).click();
  await expect.poll(() => scroll.evaluate((el) => el.scrollLeft)).toBeLessThan(2);
  await slider.press('End');
  await expect
    .poll(() => scroll.evaluate((el) => el.scrollWidth - el.clientWidth - el.scrollLeft))
    .toBeLessThan(2);
  await scroll.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect.poll(offset).toEqual(start);
  await expect(panel.locator('tbody tr').last().locator('td').first()).toBeInViewport();
  await expect(panel.locator('thead th').last()).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await slider.press('Home');
  await expect.poll(() => scroll.evaluate((el) => el.scrollLeft)).toBeLessThan(2);
});

test('sorting, sample changes and injury exclusions work in the same table', async ({ page }) => {
  await page.goto(matchup);
  const panel = page.locator('.projection-panel');
  const rows = panel.locator('tbody tr');
  const rebounds = panel.locator('thead th').nth(3);
  let previous: string | null = null;
  for (const action of ['Enter', 'Space']) {
    await rebounds.getByRole('button').press(action);
    await expect(rebounds).toHaveAttribute('aria-sort', /^(ascending|descending)$/);
    const direction = await rebounds.getAttribute('aria-sort');
    expect(direction).not.toBe(previous);
    previous = direction;
    const values = (await rows.locator('td:nth-child(4)').allTextContents()).map(Number);
    const sign = direction === 'ascending' ? 1 : -1;
    expect(values).toEqual([...values].sort((a, b) => sign * (a - b)));
  }
  const sample = panel.getByLabel('Projection sample');
  const luka = rows.filter({ hasText: 'Luka Dončić' }).locator('td');
  await sample.selectOption('5');
  await expect(luka.nth(1)).toHaveText('5');
  await expect(luka.nth(2)).toHaveText('39.0');
  await sample.selectOption('season');
  await expect(luka.nth(1)).toHaveText('24');
  await expect(luka.nth(2)).toHaveText('36.5');
  await sample.selectOption('vs');
  await expect(luka.nth(2)).toHaveText('—');
  await sample.selectOption('simulation');
  await panel.getByRole('button', { name: 'DEN', exact: true }).click();
  const out = rows.filter({ hasText: 'Cam Whitmore' });
  await expect(out).toContainText(/out/i);
  await expect(out.locator('td').nth(2)).toHaveText('—');
});

test('comparison rates use paired games in the loaded batch without a rerun', async ({ page }) => {
  let runs = 0;
  page.on('request', (r) => {
    if (r.url().includes('/api/simulate/')) runs++;
  });
  const roster = page.waitForResponse((r) => r.url().includes('/api/matchup?'));
  const simulation = page.waitForResponse((r) => r.url().includes('/api/simulate/10000/42?'));
  await page.goto(matchup);
  const match: Matchup = await (await roster).json();
  const batch: Batch = await (await simulation).json();
  const assists = (team: number, id: string) =>
    batch.teams[team].players[match.teams[team].players.findIndex((p) => p.id === id)].ast;
  const left = assists(0, '1630559');
  const right = assists(1, '203999');
  const counts = [0, 0, 0];
  left.forEach((n, i) => counts[1 + Math.sign(right[i] - n)]++);
  const panel = page.locator('.projection-panel');
  await panel.getByLabel('Projection sample').selectOption('10');
  await panel.getByLabel('Projection sample').selectOption('simulation');
  await panel.getByRole('button', { name: 'Compare players' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('First player').selectOption('1630559');
  await dialog.getByLabel('Second player').selectOption('203999');
  await dialog.getByLabel('Comparison statistic').selectOption('ast');
  await expect(dialog.locator('.duel-rates b')).toHaveText(
    counts.map((n) => (100 * (n / batch.count)).toFixed(1) + '%'),
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(runs).toBe(1);
  await expect(page).toHaveURL(/#matchup$/);
});
