import { expect, test } from '@playwright/test';

test('the statically served X card points to the square TENDENCY logo', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ javaScriptEnabled: false, userAgent: 'Twitterbot/1.0' });
  await page.goto(new URL('/?update=1', baseURL).href);
  const meta = (name: string) =>
    page.locator(`meta[name="${name}"],meta[property="${name}"]`).getAttribute('content');
  expect(await meta('twitter:card')).toBe('summary');
  expect(await meta('twitter:title')).toBe(await meta('og:title'));
  expect(await meta('twitter:description')).toBe(await meta('og:description'));
  const logo = new URL((await meta('twitter:image'))!);
  expect(logo.protocol).toBe('https:');
  expect(logo.href).toBe(await meta('og:image'));
  expect(logo.origin).toBe(new URL((await meta('og:url'))!).origin);
  const asset = await page.request.get(new URL(logo.pathname, baseURL).href);
  expect(asset.status()).toBe(200);
  expect(asset.headers()['content-type']).toContain('image/png');
  const png = await asset.body();
  expect(png.toString('ascii', 1, 4)).toBe('PNG');
  const width = png.readUInt32BE(16);
  expect(width).toBe(png.readUInt32BE(20));
  expect(width).toBe(Number(await meta('og:image:width')));
  expect(width).toBe(Number(await meta('og:image:height')));
  await page.close();
});
