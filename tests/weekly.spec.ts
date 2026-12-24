import { expect, test } from '@playwright/test';
import type { Batch } from '../web/stats';

const day = '/?day=2026-12-23';

test('the week lists all eight dates, tipoffs and off-days without running a model to browse', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  const simulations: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/simulate/')) simulations.push(r.url());
  });
  await page.goto(day);
  await expect(page.locator('.week-strip a span')).toHaveText(
    [15, 0, 5, 8, 12, 4, 9, 6].map((n) => n + ' games'),
  );
  await page.getByRole('button', { name: 'Full week' }).click();
  const fixtures = page.locator('.fixture-link');
  await expect(fixtures).toHaveCount(59);
  const hrefs = await fixtures.evaluateAll((items) => items.map((el) => el.getAttribute('href')));
  expect(new Set(hrefs).size).toBe(59);
  await expect(page.locator('.week-games section')).toHaveCount(8);
  await expect(page.locator('.week-games section').nth(1)).toContainText('No NBA games scheduled.');
  await expect(fixtures.last()).toContainText('10:00 PM ET');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole('link', { name: /Wednesday, Dec 30, 6 games/ }).click();
  await expect(page.locator('.week-strip [aria-current]')).toContainText('30');
  await expect(page.locator('.week-strip a').first()).toContainText('23');
  await expect(fixtures).toHaveCount(6);
  expect(simulations).toEqual([]);
  await fixtures.last().click();
  await expect(page.locator('.legend span')).toHaveText(['GSW', 'HOU']);
  await expect(page.locator('.hero .date')).toContainText('Dec 30, 2026');
  expect(simulations).toHaveLength(1);
  expect(simulations[0]).not.toContain('stream=true');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('previous engine seeds stay isolated and current season runs replay', async ({ page }) => {
  await page.addInitScript(() => {
    for (const version of ['demo-3', 'demo-4']) {
      localStorage.setItem(
        'tendency.' + version + '.2026-12-23LAL-DEN',
        JSON.stringify([{ count: 100, seed: 88 }]),
      );
    }
  });
  await page.goto(day + '&game=LAL-DEN#simulations');
  await expect(page.locator('.fixture .subtitle')).toHaveText('10,000 games / Seed 42');
  await expect(page.locator('.recent')).toHaveCount(1);
  const original = await page.locator('.fixture dd').allTextContents();
  await page.getByLabel('Simulation count').selectOption('100');
  await page.getByLabel('Random seed', { exact: true }).fill('88');
  await page.locator('.run').click();
  await expect(page.locator('.fixture .subtitle')).toHaveText('100 games / Seed 88');
  await expect(page.locator('.recent')).toHaveCount(2);
  await page.getByRole('button', { name: 'Replay' }).click();
  await expect(page.locator('.fixture .subtitle')).toHaveText('10,000 games / Seed 42');
  await expect(page.locator('.fixture dd')).toHaveText(original);
});

test.describe('animated simulation', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('10,000-game running frequencies, scores and players match the same seeded games in under ten seconds', async ({
    page,
    request,
  }) => {
    await page.goto(day + '&game=LAL-DEN#simulations');
    await page.getByLabel('Random seed', { exact: true }).fill('98765');
    await page.evaluate(() => {
      const frames: { n: number; percentages: string[]; scores: string[]; stats: string[] }[] = [];
      Object.assign(window, { framesSeen: frames });
      const observer = new MutationObserver(() => {
        const dialog = document.querySelector('dialog.tally');
        if (!dialog) return;
        const n = Number(dialog.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'));
        if (n === frames.at(-1)?.n) return;
        const values = (q: string) => Array.from(dialog.querySelectorAll(q), (el) => el.textContent!);
        frames.push({
          n,
          percentages: values('.win-freq b'),
          scores: values('.score-pair b'),
          stats: values('tbody tr:first-child td:not(:first-child)'),
        });
      });
      observer.observe(document.body, { attributes: true, childList: true, subtree: true });
    });
    const start = Date.now();
    await page.locator('.run').click();
    await expect(page.getByRole('progressbar')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Export graphic', includeHidden: true }),
    ).toBeDisabled();
    await expect(page.locator('.fixture .subtitle')).toHaveText('10,000 games / Seed 98765', {
      timeout: 9500,
    });
    expect(Date.now() - start).toBeLessThan(10000);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const frames = (await page.evaluate(() => (window as any).framesSeen)) as {
      n: number;
      percentages: string[];
      scores: string[];
      stats: string[];
    }[];
    expect(frames.length).toBeGreaterThan(4);
    expect(new Set(frames.map((f) => f.percentages[0])).size).toBeGreaterThan(1);
    expect(new Set(frames.map((f) => f.stats.join(','))).size).toBeGreaterThan(1);
    const ref: Batch = await (await request.get('/api/simulate/10000/98765?home=LAL&away=DEN')).json();
    let last = 0;
    for (const { n, percentages, scores, stats } of frames) {
      expect(n).toBeGreaterThan(last);
      expect(n % 250).toBe(0);
      last = n;
      const wins = ref.teams[0].scores.slice(0, n).filter((s, i) => s > ref.teams[1].scores[i]).length;
      const avg = (a: number[]) => (a.slice(0, n).reduce((s, v) => s + v, 0) / n).toFixed(1);
      expect(percentages[0]).toBe((100 * (wins / n)).toFixed(1) + '%');
      expect(parseFloat(percentages[0]) + parseFloat(percentages[1])).toBeCloseTo(100);
      expect(scores).toEqual(ref.teams.map((t) => avg(t.scores)));
      expect(stats).toEqual(
        ref.teams.flatMap((t) => {
          const p = t.players[0];
          return [avg(p.pts), avg(p.reb), avg(p.ast)];
        }),
      );
    }
    await page.getByRole('link', { name: 'Inspect games' }).click();
    await page.getByLabel('Game number').fill('10000');
    await page.getByLabel('Game number').press('Enter');
    await expect(page.locator('.final-score b')).toHaveText(
      ref.teams.map((t) => String(t.scores[9999])),
    );
  });

  test('mobile future game animates and skipping preserves its results after refresh', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(day);
    await page.getByRole('button', { name: 'Full week' }).click();
    await page.locator('.fixture-link').last().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('table')).toHaveCount(2);
    expect(
      await dialog.evaluate((d) => d.clientWidth === d.scrollWidth && d.clientHeight === d.scrollHeight),
    ).toBe(true);
    await dialog.getByRole('button', { name: 'Skip animation' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.batch-bar')).toContainText('10,000 simulations');
    const saved = await page.locator('.batch-bar .mono').innerText();
    await page.reload();
    await expect(page.locator('.batch-bar .mono')).toHaveText(saved, { useInnerText: true });
    await expect(dialog).toHaveCount(0);
  });

  test('featured and matchup runs animate small samples and support Escape', async ({ page }) => {
    await page.goto(day);
    for (const count of ['100', '1000']) {
      await page.getByLabel('Simulation count').selectOption(count);
      await page.locator('.run').click();
      await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuemax', count);
      if (count === '1000') await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.locator('.batch-bar')).toContainText(
        Number(count).toLocaleString('en-US') + ' simulations',
      );
    }
  });
});
