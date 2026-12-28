import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { decode, encode } from '../src/core/codec';
import { snap, type Op, type Recipe } from '../src/core/ops';

export const SMALL: Recipe = {
  shelf: 0,
  ops: [
    snap({ kind: 'drop', x: 0, y: 0, radius: 0.3, ink: 2 }),
    snap({ kind: 'drop', x: 0.1, y: 0.05, radius: 0.18, ink: 3 }),
    snap({ kind: 'comb', x: 0, y: 0, angle: 0, pull: 0.2, spacing: 0.12, width: 0.03, wave: 0, wavelength: 1 }),
  ],
};
export const linkTo = (recipe: Recipe): string => `?p=${encode(recipe)}`;

/** The recipe the page has put in its address. */
export function recipeOf(page: Page): Recipe | null {
  const text = new URL(page.url()).searchParams.get('p');
  const decoded = text === null ? null : decode(text);
  return decoded?.ok ? decoded.recipe : null;
}
export const lastOp = (page: Page): Op | undefined => recipeOf(page)?.ops.at(-1);

/** Where the middle of the silk is on screen, and how many pixels its side takes. */
export const silk = (page: Page) => page.locator('#marks').evaluate((m) => {
  const b = m.getBoundingClientRect();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, side: b.width };
});

/** Wait until the bath has finished polishing the picture and nothing else on the page draws. */
export async function still(page: Page): Promise<void> {
  await page.evaluate(() => Object.assign(window, { quiet: 0 }));
  await page.waitForFunction(() => {
    const w = window as unknown as { draws: number; seen?: number; quiet?: number };
    const done = document.querySelector<HTMLElement>('#tray')!.dataset.still !== 'false' || scrollY > innerHeight * 2;
    w.quiet = done && w.draws === w.seen ? (w.quiet ?? 0) + 1 : 0;
    w.seen = w.draws;
    return w.quiet > 8;
  }, null, { polling: 60 });
}

/** Count every WebGL draw call the page makes. */
export async function countDraws(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { draws: number };
    w.draws = 0;
    for (const name of ['drawArrays', 'drawElements'] as const) {
      const original = WebGL2RenderingContext.prototype[name] as (...args: unknown[]) => void;
      WebGL2RenderingContext.prototype[name] = function (this: WebGL2RenderingContext, ...args: unknown[]) {
        w.draws++;
        original.apply(this, args);
      } as never;
    }
  });
}

/** axe brings its own, newer types of the same page, so the compiler sees two different pages here. */
export const scan = (page: Page): AxeBuilder => new AxeBuilder({ page: page as never });
