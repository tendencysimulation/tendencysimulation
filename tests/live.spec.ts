import { expect, test } from '@playwright/test';
import type { Slate } from '../web/schedule';

const date = '2026-12-23';

test('live updates, interruption and recovery keep the existing pregame draw', async ({
  page,
  request,
}) => {
  const response = await request.get('/api/schedule?day=' + date);
  expect(response.ok()).toBeTruthy();
  const slate: Slate = await response.json();
  const game = slate.games.find((g) => g.home === 'LAL')!;
  Object.assign(slate, { refreshSeconds: 1, feedState: 'current', source: 'ESPN' });
  Object.assign(game, {
    state: 'live',
    detail: 'Q3 · 5:32',
    homeScore: 71,
    awayScore: 83,
    gameId: '123456',
  });
  let fail = false;
  let runs = 0;
  page.on('request', (r) => {
    if (r.url().includes('/api/simulate/')) runs++;
  });
  await page.route('**/api/schedule?*', (route) =>
    fail ? route.fulfill({ status: 503 }) : route.fulfill({ json: slate }),
  );
  await page.goto('/?day=' + date + '&game=LAL-DEN#matchup');
  const score = page.locator('.actual-score');
  await expect(score).toContainText('Live · Q3 · 5:32');
  await expect(score.locator('b')).toHaveText(['71', '83']);
  const pregame = page.locator('.score-pair b, .win-freq b');
  const before = await pregame.allTextContents();
  expect(before).toHaveLength(4);
  game.homeScore = 74;
  await expect(score.locator('b')).toHaveText(['74', '83']);
  fail = true;
  await expect(score).toContainText('Last score');
  await expect(page.locator('.score-source')).toContainText('Disconnected');
  await expect(score.locator('b')).toHaveText(['74', '83']);
  Object.assign(game, { state: 'final', detail: 'Final', homeScore: 110, awayScore: 132 });
  fail = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(score).toContainText('Final');
  await expect(score.locator('b')).toHaveText(['110', '132']);
  await expect(page.locator('.score-source')).not.toContainText('Disconnected');
  await expect(pregame).toHaveText(before);
  expect(runs).toBe(1);
});

test('phone schedule changes from tipoff to live and blocks a postponed game', async ({
  page,
  request,
}) => {
  const slate: Slate = await (await request.get('/api/schedule?day=' + date)).json();
  const game = slate.games.find((g) => g.home === 'LAL')!;
  Object.assign(slate, { refreshSeconds: 1, feedState: 'current' });
  Object.assign(game, { state: 'scheduled', detail: 'Scheduled', homeScore: null, awayScore: null });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.route('**/api/schedule?*', (route) => route.fulfill({ json: slate }));
  await page.goto('/?day=' + date);
  const row = page.locator('.fixture-link').filter({ hasText: 'Lakers' });
  await expect(row).toHaveAttribute('data-state', 'scheduled');
  Object.assign(game, { state: 'live', detail: 'Q4 · 11:21', homeScore: 102, awayScore: 108 });
  await expect(row).toContainText('Live · Q4 · 11:21');
  await expect(row.locator('b')).toHaveText(['108', '102']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  Object.assign(game, { state: 'postponed', detail: 'Suspended', homeScore: null, awayScore: null });
  await expect(row).toContainText('Suspended');
  await expect(row).not.toHaveAttribute('href', /.+/);
});
