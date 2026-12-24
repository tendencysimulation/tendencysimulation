import { readFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';

const fixture = '/?day=2026-12-23&game=LAL-DEN';
const credit = 'Data via SportsDataverse (CC BY 4.0)';

// Keep share tests isolated from the machine's real clipboard.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(text: string) {
          document.documentElement.dataset.copiedPost = text;
        },
      },
    });
  });
});

async function checkCopy(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Export graphic' });
  await dialog.getByRole('button', { name: 'Copy X post' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Post copied');
  const post = await page.locator('html').getAttribute('data-copied-post');
  expect(post).toContain('TENDENCY');
  expect(post).toContain(credit);
  expect(post!.length).toBeLessThanOrEqual(280);
  await dialog.getByText('Suggested post').click();
  await expect(dialog.getByRole('paragraph')).toHaveText(post!);
  return post;
}

async function checkPNG(page: Page, type: string, width: number, height: number) {
  const dialog = page.getByRole('dialog', { name: 'Export graphic' });
  await dialog.getByLabel('Image size').selectOption({ label: width + ' × ' + height });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  expect(file.suggestedFilename()).toBe('tendency-' + type + '-' + width + 'x' + height + '.png');
  const png = await readFile(await file.path());
  // Check the exported file's PNG signature and IHDR, independent of preview CSS.
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(png.subarray(12, 16).toString()).toBe('IHDR');
  expect(png.readUInt32BE(16)).toBe(width);
  expect(png.readUInt32BE(20)).toBe(height);
  expect(png.length).toBeGreaterThan(20_000);
}

test('matchup exports all three PNG sizes and copies the displayed simulation result', async ({
  page,
}) => {
  await page.goto(fixture + '#matchup');
  await expect(page.getByRole('link', { name: 'Tendency home' })).toHaveText('TENDENCY');
  const winRate = await page.locator('.win-freq b').first().innerText();
  await expect(page.locator('img')).toHaveCount(0);
  await page.getByRole('button', { name: 'Export graphic', exact: true }).click();
  const post = await checkCopy(page);
  expect(post).toMatch(/(Lakers|LAL) vs (Nuggets|DEN)/);
  expect(post).toContain('Dec 23, 2026');
  expect(post).toContain(winRate);
  expect(post).toContain('10,000 simulations');
  for (const [width, height] of [
    [1600, 900],
    [1200, 1200],
    [1080, 1350],
  ]) {
    await checkPNG(page, 'matchup', width, height);
  }
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('profile history exports the selected sample, player and metric', async ({ page }) => {
  await page.goto(fixture + '#players');
  await page.getByRole('button', { name: 'Last 5', exact: true }).click();
  await page.getByLabel('Statistic', { exact: true }).selectOption({ label: 'Assists' });
  const player = await page.getByRole('heading', { level: 1 }).innerText();
  await expect(page.locator('img')).toHaveCount(0);
  const assists = await page.getByRole('table').locator('tbody tr td:nth-child(6)').allTextContents();
  expect(assists).toEqual(['7', '11', '4', '8', '11']);
  const mean = assists.reduce((total, n) => total + Number(n), 0) / assists.length;
  await page.getByRole('button', { name: 'Export player graphic' }).click();
  const post = await checkCopy(page);
  expect(post).toContain(player);
  expect(post).toContain('Assists · Last 5');
  expect(post).toContain('Mean AST · ' + mean.toFixed(1));
  expect(post).toContain('5 games');
  expect(post).toContain('Through Dec 22, 2026');
  expect(post).not.toContain('simulations');
  await checkPNG(page, 'history', 1200, 1200);
});

test('clipboard denial leaves the selected player projection available for manual copying', async ({
  page,
}) => {
  await page.goto(fixture + '#matchup');
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw new DOMException('Denied', 'NotAllowedError');
    };
  });
  await page.getByRole('button', { name: 'Export graphic', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Graphic', { exact: true }).selectOption({ index: 1 });
  await dialog.getByRole('button', { name: 'Copy X post' }).click();
  await expect(dialog.getByRole('status')).toContainText('Select and copy');
  const post = dialog.getByRole('paragraph');
  await expect(post).toBeVisible();
  await expect(post).toContainText('Mean points');
  await expect(post).toContainText(credit);
  await checkPNG(page, 'projection', 1080, 1350);
});
