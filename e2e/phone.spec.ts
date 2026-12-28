import { expect, test, type Page } from '@playwright/test';
import { lastOp, linkTo, recipeOf, scan, silk, SMALL } from './tools';

/** A real finger: Chrome decides itself whether it scrolls or draws. */
async function swipe(page: Page, from: [number, number], to: [number, number]) {
  const finger = await page.context().newCDPSession(page);
  const point = (x: number, y: number) => [{ x, y }];
  await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(...from) });
  for (let i = 1; i <= 8; i++) {
    await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(from[0] + ((to[0] - from[0]) * i) / 8, from[1] + ((to[1] - from[1]) * i) / 8) });
    await page.waitForTimeout(16);
  }
  await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('a tap drops colour, a swipe with the drop tool scrolls the page', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  const at = await silk(page);
  await page.touchscreen.tap(at.x, at.y);
  await expect.poll(() => recipeOf(page)?.ops.length).toBe(4);
  await swipe(page, [at.x, at.y + 60], [at.x, at.y - 160]);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(60);
  await page.waitForTimeout(500);
  expect(recipeOf(page)!.ops.length).toBe(4);
});

test('a finger pulls the comb and the page stays put', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  const at = await silk(page);
  await page.getByText('Comb', { exact: true }).tap();
  const top = await page.evaluate(() => scrollY);
  await swipe(page, [at.x, at.y - at.side * 0.2], [at.x, at.y + at.side * 0.2]);
  await expect.poll(() => recipeOf(page)?.ops.length).toBe(4);
  expect(lastOp(page)?.kind).toBe('comb');
  expect((lastOp(page) as { pull: number }).pull).toBeCloseTo(0.4, 1);
  expect(await page.evaluate(() => scrollY)).toBe(top);
});

test('the silk, the tools and the jars are all on the first screen', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  await page.waitForTimeout(300);
  for (const spot of ['#label', '#marks', '#jars', '.tools', '.top .lid']) await expect(page.locator(spot), spot).toBeInViewport({ ratio: 0.98 });
  const marks = (await page.locator('#marks').boundingBox())!;
  const label = (await page.locator('#label').boundingBox())!;
  const jars = (await page.locator('#jars').boundingBox())!;
  expect(marks.y).toBeGreaterThan(label.y + label.height - 1);
  expect(marks.y + marks.height).toBeLessThan(jars.y + 1);
});

test('the shop menu opens, leads to a section and closes', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  await page.getByRole('button', { name: 'Shop' }).tap();
  await page.getByRole('link', { name: 'Print' }).tap();
  await expect(page.locator('#shop')).toBeHidden();
  await expect(page.locator('#print-title')).toBeInViewport();
});

test('has no accessibility violations with the menu open', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(linkTo(SMALL));
  await page.getByRole('button', { name: 'Shop' }).tap();
  const { violations } = await scan(page).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
});

test('scrolling past the bath does not cut the opening pattern short', async ({ page }) => {
  // On a slow machine the swipe itself may hang longer than a finger rests, and that is a touch: try again.
  await expect(async () => {
    await page.goto('./', { waitUntil: 'domcontentloaded' });
    const at = await silk(page);
    await swipe(page, [at.x, at.y + 60], [at.x, at.y - 160]);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(60);
    await expect(page.locator('#count')).toHaveText('57 of 128 moves', { timeout: 15_000 });
    expect(recipeOf(page)).toBeNull();
  }).toPass();
});
