import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { SHELVES } from '../src/core/shelves';
import { countDraws, linkTo, recipeOf, scan, silk, SMALL } from './tools';

test('a copied link opens the same pattern', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(linkTo(SMALL));
  const at = await silk(page);
  await page.mouse.click(at.x, at.y);
  await page.locator('.steps').getByRole('button', { name: 'Copy link' }).click();
  await expect(page.locator('.steps')).toContainText('Copied');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const other = await context.newPage();
  await other.goto(link);
  await expect(other.locator('#count')).toHaveText('4 of 128 moves');
  expect(recipeOf(other)).toEqual(recipeOf(page));
});

test('a damaged link opens a working page and says what happened', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const bad of ['?p=EAzz', '?p=', `${linkTo(SMALL)}x`, '?p=%3Cscript%3E']) {
    await page.goto(`./${bad}`);
    await expect(page.locator('#notice')).toContainText('cannot be rebuilt');
  }
  await page.getByRole('button', { name: 'Finish now' }).click();
  await expect(page.locator('#count')).toHaveText('57 of 128 moves');
  expect(errors).toEqual([]);
});

test('the last pattern can be brought back', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  const at = await silk(page);
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => recipeOf(page)?.ops.length).toBe(4);
  await page.goto('./');
  await page.getByRole('button', { name: 'Bring it back' }).click();
  await expect(page.locator('#count')).toHaveText('4 of 128 moves');
});

test('checks the order form, counts the price and says it is a demo', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(linkTo(SMALL));
  const form = page.locator('#form');
  await expect(form).toContainText('This is a demo.');
  await form.getByRole('button', { name: 'Place demo order' }).click();
  await expect(page.getByLabel('Name')).toBeFocused();
  await expect(page.getByLabel('Name')).toHaveAccessibleDescription(/Enter your name/);
  await expect(form.getByText('Enter an email address')).toBeVisible();
  await page.getByLabel('Name').fill('Ada Marbler');
  await page.getByLabel('Email').fill('ada@example');
  await form.getByRole('button', { name: 'Place demo order' }).click();
  await expect(page.getByLabel('Email')).toBeFocused();
  await expect(form.getByText('Enter your name')).toBeHidden();
  await page.getByLabel('Email').fill('ada@example.com');

  await form.getByText('Long scarf', { exact: true }).click();
  await form.getByText('Knotted fringe').click();
  await page.getByLabel('How many').selectOption('2');
  await expect(page.locator('#bill')).toContainText('£401.45');
  await form.getByText('Pocket square', { exact: true }).click();
  await expect(form.getByText('Knotted fringe')).toBeHidden();
  await page.getByLabel('Deliver to').selectOption('europe');
  await expect(page.locator('#bill div').last()).toHaveText('Total£102.80');
  await expect(page.locator('.top [data-total]')).toHaveText('£88.80');

  await form.getByRole('button', { name: 'Place demo order' }).click();
  await expect(page.locator('#done')).toBeFocused();
  await expect(page.locator('#done')).toContainText('2 × pocket square');
  await expect(page.locator('#done')).toContainText('Nothing was sent');
  // The receipt stays as ordered when the page changes.
  await page.locator('#silk').getByText('Long scarf').click();
  await expect(page.locator('#done-bill')).toContainText('£102.80');
  await expect(page.locator('#done-bill')).not.toContainText('Long scarf');
});

test('saves a picture of the right size, and a print file can be cancelled', async ({ page }) => {
  await page.goto(linkTo(SMALL));
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save picture' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^carrageen-\w{6}-picture\.png$/);
  const bytes = await readFile(await file.path());
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([2048, 2048]);
  await page.getByRole('button', { name: 'Save print file' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('#save-note')).toHaveText('Cancelled, nothing was saved.');
  await expect(page.getByRole('button', { name: 'Save print file' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Save print file' })).toBeEnabled();
});

test('the cloth can be shaken, changed and stilled', async ({ page }) => {
  await countDraws(page);
  await page.goto(linkTo(SMALL));
  const cloth = page.locator('#cloth');
  await cloth.scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Breeze' }).click();
  await expect(cloth).toHaveAttribute('data-still', 'true', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Shake it' }).click();
  await expect(cloth).toHaveAttribute('data-still', 'false');
  await page.locator('#silk').getByText('Long scarf').click();
  await expect(page.locator('[data-order-size]')).toHaveText('Order this long scarf');
});

test('without WebGL the whole order still works', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext as (type: string, ...rest: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return type.startsWith('webgl') ? null : original.call(this, type, ...rest);
    } as never;
  });
  await page.goto(linkTo(SMALL));
  await expect(page.locator('html')).toHaveAttribute('data-painter', 'software');
  const at = await silk(page);
  const colour = () => page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('#water')!;
    const m = document.querySelector('#marks')!.getBoundingClientRect();
    const t = c.getBoundingClientRect();
    const k = c.width / t.width;
    return [...c.getContext('2d')!.getImageData((m.x + m.width / 2 - t.x) * k, (m.y + m.height / 2 - t.y) * k, 1, 1).data].slice(0, 3);
  });
  await page.locator('#jars').getByText('Saffron', { exact: true }).click();
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => recipeOf(page)?.ops.length).toBe(4);
  await expect.poll(colour).toEqual([255, 138, 31]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(colour).not.toEqual([255, 138, 31]);
  await expect(page.locator('#silk')).toContainText('laid flat');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save picture' }).click();
  await download;
});

test('respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await expect(page.locator('#count')).toHaveText('57 of 128 moves');
  await expect(page.getByRole('button', { name: 'Finish now' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Breeze' })).toHaveAttribute('aria-pressed', 'false');
});

test('has no accessibility violations, and every shelf keeps its text readable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(linkTo(SMALL));
  const names = (r: { violations: { id: string; nodes: { target: unknown }[] }[] }) => r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`);
  expect(names(await scan(page).analyze())).toEqual([]);
  await page.locator('#form button[type=submit]').click();
  for (const shelf of SHELVES) {
    await page.locator('#wall b').getByText(shelf.name, { exact: true }).click();
    expect(names(await scan(page).withRules(['color-contrast']).analyze()), shelf.name).toEqual([]);
  }
});

for (const width of [320, 390, 600, 768, 901, 1024, 1181, 1440]) {
  test(`no sideways scrolling at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(linkTo(SMALL));
    await page.evaluate(() => document.fonts.ready);
    // Nothing may be wider than the screen, clipped parts excepted: the combed edges and the canvases bleed on purpose.
    const wide = await page.evaluate(() => {
      const out: string[] = [];
      if (document.documentElement.scrollWidth > innerWidth) out.push('page');
      for (const e of document.querySelectorAll('main *, header *, footer *')) {
        if (e.closest('.edge, #tray, .unseen, .jar, [hidden]')) continue;
        const b = e.getBoundingClientRect();
        if (b.width > 1 && (b.right > innerWidth + 1 || b.left < -1)) out.push(`${e.tagName}.${e.className} ${Math.round(b.left)}..${Math.round(b.right)}`);
      }
      return out;
    });
    expect(wide).toEqual([]);
  });
}
