import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.woff2':'font/woff2','.webp':'image/webp','.jpg':'image/jpeg'};
const server = createServer(async (req,res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const target = resolve(root, '.' + (path === '/' ? '/index.html' : decodeURIComponent(path)));
  if (!target.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try { const body = await readFile(target); res.writeHead(200, {'Content-Type': types[extname(target)] || 'application/octet-stream'}).end(body); }
  catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const site = 'http://127.0.0.1:' + server.address().port + '/';
const browser = await chromium.launch({headless:true});
const assertNoOverflow = async page => {
  const sizes = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert.ok(sizes[0] <= sizes[1] + 1, `Overflow: ${sizes.join(' > ')}`);
};
const assertBurst = async (page, control) => {
  await control.scrollIntoViewIfNeeded();
  const before = await page.locator('.crystal-burst').count();
  await control.click();
  await page.locator('.crystal-burst').first().waitFor({state:'attached',timeout:1500});
  assert.ok(await page.locator('.crystal-burst').count() >= before);
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.crystal-burst').count(),0);
};
try {
  for (const width of [320,390,1280]) {
    const page = await browser.newPage({viewport:{width,height:900}});
    try {
      // All nonlocal traffic is blocked. No provider/inventory/sign-in/payment requests.
      await page.route('**/*', route => route.request().url().startsWith(site) ? route.continue() : route.abort());
      await page.goto(site,{waitUntil:'domcontentloaded'});

      await page.locator('#test-grid .card').first().waitFor();
      await assertNoOverflow(page);
      await assertBurst(page,page.locator('button[data-jump-to="test-library"]'));
      assert.equal(await page.locator('#test-library').evaluate(el => el === document.activeElement),true);
      const filter = page.locator('#exam-tabs button').nth(1);
      await filter.click();
      assert.equal(await filter.getAttribute('aria-pressed'),'true');
      await page.locator('#search').fill('zzzz-no-matching-test-xyz');
      await page.locator('#home-empty').waitFor();
      await page.locator('#search').fill('');
      await page.locator('#test-grid .card').first().waitFor();
      await page.waitForTimeout(400);
      await assertNoOverflow(page);
      const reducedMotionControl = page.locator('button[data-jump-to="test-library"]');
      await page.evaluate(() => scrollTo(0,0));
      await page.waitForTimeout(500);

      await page.screenshot({path:`standalone-preview-${width}.png`});
      // Verify composed event delegation inside an existing open shadow dialog,
      // without sending a chat prompt or calling the AI provider.
      await page.locator('aakash-assistant .launcher').click();
      await page.locator('aakash-assistant dialog[open]').waitFor();
      await page.waitForTimeout(400);
      await page.locator('aakash-assistant .clear').click();
      await page.locator('aakash-assistant .crystal-burst').waitFor({state:'attached'});
      await page.waitForTimeout(400);
      await page.locator('aakash-assistant .close').click();
      await page.locator('aakash-assistant dialog[open]').waitFor({state:'hidden'});
      await page.waitForTimeout(400);
      // Reduced motion suppresses decorative bursts, preserving native click.
      await page.emulateMedia({reducedMotion:'reduce'});
      await reducedMotionControl.click();
      assert.equal(await page.locator('.crystal-burst').count(),0);
      console.log(`PASS ${width}px: no horizontal overflow, interactive flow, crystal feedback, reduced motion`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
