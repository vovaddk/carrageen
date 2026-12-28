import { expect, test } from '@playwright/test';
import { countDraws, lastOp, linkTo, recipeOf, silk, SMALL, still } from './tools';

test.beforeEach(({ page }) => countDraws(page));

test('makes a pattern by itself, and the visitor can step in at any moment', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Marble your own silk scarf');
  const at = await silk(page);
  // A busy machine may need several tries to click before the performance is over.
  await expect(async () => {
    await page.goto('./', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Finish now' })).toBeVisible();
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => recipeOf(page)?.ops.length).toBeLessThan(57);
  }).toPass();
  await expect(page.getByRole('button', { name: 'Finish now' })).toBeHidden();
  await expect.poll(() => lastOp(page)?.kind).toBe('drop');
  const made = recipeOf(page)!.ops.length;
  expect(made).toBeGreaterThan(1);
  expect(made).toBeLessThan(57);
  await page.waitForTimeout(500);
  expect(recipeOf(page)!.ops.length).toBe(made);
});

test('the performance can be finished at once', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Finish now' }).click();
  await expect(page.locator('#count')).toHaveText('57 of 128 moves');
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeFocused();
});

test('a drop lands under the pointer and grows while it is held', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  const at = await silk(page);
  await page.locator('#jars').getByText('Saffron', { exact: true }).click();
  await page.mouse.click(at.x + at.side * 0.25, at.y - at.side * 0.125);
  await expect.poll(() => recipeOf(page)?.ops.length).toBe(4);
  const quick = lastOp(page) as { x: number; y: number; radius: number; ink: number };
  expect(quick).toMatchObject({ kind: 'drop', ink: 4 });
  expect(quick.x).toBeCloseTo(0.25, 2);
  expect(quick.y).toBeCloseTo(-0.125, 2);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  await expect.poll(() => recipeOf(page)?.ops.length).toBe(5);
  expect((lastOp(page) as { radius: number }).radius).toBeGreaterThan(quick.radius * 1.4);
});

test('a drag pulls the comb along the hand', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  const at = await silk(page);
  await page.getByText('Comb', { exact: true }).click();
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x, at.y + at.side * 0.1, { steps: 4 });
  await page.mouse.move(at.x, at.y + at.side * 0.3, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => recipeOf(page)?.ops.length).toBe(4);
  expect(lastOp(page)?.kind).toBe('comb');
  const comb = lastOp(page) as { pull: number; angle: number };
  expect(comb.pull).toBeCloseTo(0.3, 2);
  expect(comb.angle).toBeCloseTo(Math.PI / 2, 2);
});

test('two taps do the same as a drag', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  const at = await silk(page);
  await page.getByText('Stylus', { exact: true }).click();
  await page.mouse.click(at.x - at.side * 0.2, at.y);
  await page.waitForTimeout(450);
  expect(recipeOf(page)!.ops.length).toBe(3);
  await page.mouse.click(at.x + at.side * 0.2, at.y);
  await expect.poll(() => lastOp(page)?.kind).toBe('line');
  expect((lastOp(page) as { pull: number }).pull).toBeCloseTo(0.4, 2);
});

test('undo brings back exactly the same pixels, redo and start over too', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  await page.getByRole('button', { name: 'Close' }).click();
  // Only the paint is compared, not the focus ring or the cursor above it.
  await page.addStyleTag({ content: '#tray { outline: none !important; box-shadow: none !important } #tray > :not(#water) { visibility: hidden !important }' });
  const tray = page.locator('#tray');
  const at = await silk(page);
  const picture = async () => {
    await page.mouse.move(2, 2);
    await still(page);
    return tray.screenshot();
  };
  const before = await picture();
  await page.mouse.click(at.x, at.y);
  const after = await picture();
  expect(after.equals(before)).toBe(false);
  await page.keyboard.press('Control+z');
  expect((await picture()).equals(before)).toBe(true);
  await page.keyboard.press('Control+Shift+z');
  expect((await picture()).equals(after)).toBe(true);
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(page.locator('#count')).toHaveText('0 of 128 moves');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect((await picture()).equals(after)).toBe(true);
});

test('works from the keyboard alone', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  await page.locator('#tray').focus();
  await expect(page.locator('#cursor')).toHaveCSS('opacity', '1');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Space');
  await expect.poll(() => recipeOf(page)?.ops.length).toBe(4);
  expect((lastOp(page) as { x: number }).x).toBeCloseTo(0.05, 2);
  expect((lastOp(page) as { y: number }).y).toBeCloseTo(0.01, 2);
  await expect(page.locator('#announcer')).toContainText('Kermes drop, in the centre. Step 4 of 128.');

  await page.getByRole('radio', { name: 'Stylus' }).focus();
  await page.keyboard.press('Space');
  await page.locator('#tray').focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Escape');
  await expect(page.locator('#announcer')).toContainText('cancelled');
  await page.keyboard.press('Space');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect.poll(() => lastOp(page)?.kind).toBe('line');
  expect((lastOp(page) as { pull: number }).pull).toBeCloseTo(0.2, 2);
});

test('another shelf changes the inks and the page, not the strokes', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  await page.locator('#wall b').getByText('Smalt').click();
  await expect.poll(() => recipeOf(page)?.shelf).toBe(2);
  expect(recipeOf(page)!.ops).toEqual(SMALL.ops);
  await expect(page.locator('#silk')).toHaveCSS('background-color', 'rgb(255, 90, 54)');
  await expect(page.locator('#jars')).toContainText('Azurite');
});

test('a ready recipe replaces the pattern and undo returns it in one step', async ({ page }) => {
  // Without the performance: on a slow machine it can end before "Finish now" is pressed.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(linkTo(SMALL));
  await page.locator('#ready').getByRole('button', { name: 'Gelgit' }).click();
  await expect.poll(() => recipeOf(page)?.ops.length).toBe(87);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => recipeOf(page)?.ops).toEqual(SMALL.ops);
});

test('a full bath says so and keeps the pattern', async ({ page }) => {
  await page.goto(linkTo({ shelf: 0, ops: Array.from({ length: 128 }, () => SMALL.ops[0]!) }));
  await page.locator('#tray').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#notice')).toContainText('it is full');
  await expect(page.locator('#count')).toHaveText('128 of 128 moves');
  await expect(page.locator('#announcer')).toContainText('it is full');
});

test('comes back after the graphics card drops it', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  await page.getByRole('button', { name: 'Close' }).click();
  await still(page);
  const before = await page.locator('#tray').screenshot();
  await page.evaluate(async () => {
    const lose = document.querySelector<HTMLCanvasElement>('#water')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    lose.loseContext();
    await new Promise((r) => setTimeout(r, 200));
    lose.restoreContext();
    await new Promise((r) => setTimeout(r, 200));
  });
  await still(page);
  expect((await page.locator('#tray').screenshot()).equals(before)).toBe(true);
  const at = await silk(page);
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => recipeOf(page)?.ops.length).toBe(4);
});

test('draws nothing when there is nothing to draw', async ({ page }) => {
  const draws = () => page.evaluate(() => (window as unknown as { draws: number }).draws);
  await page.goto('./');
  await page.getByRole('button', { name: 'Finish now' }).click();
  await still(page);
  const idle = await draws();
  await page.waitForTimeout(600);
  expect(await draws()).toBe(idle);
  // Leave the bath in the middle of a performance, a pattern in the middle of its steps, and the cloth in a breeze.
  await page.locator('#ready').getByRole('button', { name: 'Stone' }).click();
  await page.locator('.sheet--gelgit').getByText('Drops', { exact: true }).click();
  await page.locator('.sheet--gelgit').getByText('Rake back', { exact: true }).click();
  await page.locator('#cloth').evaluate((e) => e.scrollIntoView({ behavior: 'instant' }));
  const windy = await draws();
  await expect.poll(draws).toBeGreaterThan(windy + 5);
  await page.locator('#questions').evaluate((e) => e.scrollIntoView({ behavior: 'instant' }));
  await still(page);
  const away = await draws();
  await page.waitForTimeout(800);
  expect(await draws()).toBe(away);
});

test('stepping into a ready recipe keeps the pattern that was there before', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  const at = await silk(page);
  await expect(async () => {
    await page.locator('#ready').getByRole('button', { name: 'Gelgit' }).click();
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => recipeOf(page)?.ops.length).toBeLessThan(87);
  }).toPass();
  await page.locator('#tray').press('Control+z');
  // Back through the cut recipe, move by move, and then to the visitor's own pattern.
  await expect(async () => {
    await page.keyboard.press('Control+z');
    expect(await page.locator('#count').textContent()).toBe('0 of 128 moves');
  }).toPass({ intervals: [0] });
  await page.keyboard.press('Control+z');
  await expect.poll(() => recipeOf(page)?.ops.slice(0, 3)).toEqual(SMALL.ops);
});

test('a link opens in its own colours at once', async ({ page }) => {
  await page.goto(linkTo({ ...SMALL, shelf: 2 }));
  await page.addStyleTag({ content: '#tray > :not(#water) { visibility: hidden !important }' });
  await still(page);
  const at = await silk(page);
  // One pixel on the untouched bath and one in the middle of the pattern.
  const pixel = async (x: number, y: number) => {
    const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
    return page.evaluate(async (bytes) => {
      const ctx = new OffscreenCanvas(1, 1).getContext('2d')!;
      ctx.drawImage(await createImageBitmap(new Blob([new Uint8Array(bytes)])), 0, 0);
      return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
    }, [...png]);
  };
  expect(await pixel(at.x - at.side * 0.47, at.y + at.side * 0.47)).toEqual([33, 64, 196]);
  expect(await pixel(at.x + at.side * 0.1, at.y + at.side * 0.05)).toEqual([127, 198, 255]);
});
