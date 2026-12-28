// Takes every picture in the repository from the page itself:
//   public/og.jpg, docs/desktop.jpg, docs/silk.jpg, docs/phone.jpg
// Run it with: node scripts/pictures.mjs
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({ server: { port: 5393 }, logLevel: 'error' });
await server.listen();
const site = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const jpeg = { type: 'jpeg', quality: 86 };

try {
  const og = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await og.goto(`${site}e2e/harness/og.html`);
  await og.waitForSelector('body[data-ready]');
  await og.screenshot({ path: 'public/og.jpg', ...jpeg });

  const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await desktop.goto(site);
  await desktop.getByRole('button', { name: 'Finish now' }).click();
  await desktop.evaluate(() => document.activeElement?.blur());
  await desktop.waitForTimeout(1500);
  await desktop.screenshot({ path: 'docs/desktop.jpg', ...jpeg });
  await desktop.evaluate(() => document.querySelector('#silk').scrollIntoView({ behavior: 'instant' }));
  await desktop.waitForTimeout(3000);
  await desktop.screenshot({ path: 'docs/silk.jpg', ...jpeg });

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await phone.goto(site);
  await phone.getByRole('button', { name: 'Finish now' }).tap();
  await phone.evaluate(() => {
    document.activeElement?.blur();
    scrollTo({ top: 0, behavior: 'instant' });
  });
  await phone.waitForTimeout(1500);
  await phone.screenshot({ path: 'docs/phone.jpg', ...jpeg });
} finally {
  await browser.close();
  await server.close();
}
