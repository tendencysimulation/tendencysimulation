import { expect, test } from '@playwright/test';

const game = '/?day=2026-12-25&game=LAL-PHI';
test('a custom lineup persists through game inspection and can be reset', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(game);
  await page.getByLabel('Simulation count').selectOption('100');
  await page.getByRole('button', { name: 'Edit lineups' }).click();
  const panel = page.getByRole('dialog');
  const luka = panel.getByLabel(/Include Luka/);
  await expect(luka).not.toBeChecked();
  await panel.getByRole('button', { name: 'Full health' }).click();
  await expect(luka).toBeChecked();
  await panel.getByText('Custom', { exact: true }).click();
  await expect(luka).toBeDisabled();
  await expect(luka).not.toBeChecked();
  await panel.getByLabel(/Include Austin Reaves/).uncheck();
  await panel.getByRole('button', { name: 'PHI' }).click();
  await expect(panel.getByLabel(/Include Joel Embiid/)).toBeDisabled();
  await panel.getByText('Run 100 simulations').click();
  const strip = page.locator('.scenario-strip');
  await expect(strip).toContainText('Luka');
  await expect(strip).toContainText('Embiid');
  await page.getByRole('link', { name: 'Inspect games' }).click();
  const dnp = page.getByText(/DNP · Custom exclusion/);
  await expect(dnp).toHaveCount(1);
  await page.reload();
  await expect(dnp).toHaveCount(1);
  await page.getByText('Use injury report').click();
  await expect(strip).toHaveCount(0);
  await expect(page.getByText(/DNP · Out · NBA report/)).toHaveCount(3);
});

test('minimum active roster and cancellation protect the original lineup', async ({ page }) => {
  await page.goto(game);
  const edit = page.getByRole('button', { name: 'Edit lineups' });
  await edit.click();
  const panel = page.getByRole('dialog');
  const active = panel.locator('input:checked');
  await expect(active.first()).toBeVisible();
  while ((await active.count()) > 5) await active.first().uncheck();
  await expect(active.first()).toBeDisabled();
  await page.keyboard.press('Escape');
  await edit.click();
  await expect(panel.getByLabel(/Include Luka/)).not.toBeChecked();
  await expect(panel.getByText('Injury report', { exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
