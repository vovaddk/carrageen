import { expect, test } from '@playwright/test';

test('the shader and the TypeScript version draw the same pattern', async ({ page }) => {
  await page.goto('http://localhost:5392/carrageen/e2e/harness/parity.html');
  await page.waitForFunction(() => window.parity, null, { timeout: 60_000 });
  const { parity, tiles, error } = await page.evaluate(() => window.parity);
  console.log(parity, { tiles });
  expect(error).toBe(0);
  expect(tiles).toBeGreaterThan(0.999);
  // The card counts in 32 bits, TypeScript in 64: a pixel on an edge may fall either way, any other may not.
  // Software WebGL rounds more roughly than a card, so the finest patterns have more such pixels there.
  for (const [name, { same, near }] of Object.entries(parity)) {
    expect(near, `${name}, edges allowed`).toBeGreaterThan(0.999);
    expect(same, name).toBeGreaterThan(process.env.CI ? 0.98 : 0.998);
  }
});
