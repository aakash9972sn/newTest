import { chromium } from 'playwright';
import assert from 'node:assert/strict';

// Check the real deployment. Never supply credentials or write Firestore data.
const site = 'https://aakash9972sn.github.io/newTest/';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const status = page.locator('.account-panel [role="status"]');
try {
  await page.goto(site, { waitUntil:'domcontentloaded', timeout:30000 });
  await page.locator('.account-launcher').click({timeout:20000});
  const login = page.locator('.account-login');
  await page.waitForFunction(() => {
    const button = document.querySelector('.account-login');
    return button && !button.disabled;
  }, null, {timeout:25000});
  assert.match(await login.innerText(), /Continue with Google/, await status.innerText());

  // A blank popup or Firebase helper window is not evidence of authorization.
  const google = page.waitForEvent('popup', {timeout:15000}).then(async popup => {
    await popup.waitForURL(url => url.origin === 'https://accounts.google.com',
      {timeout:20000,waitUntil:'domcontentloaded'});
    return 'google';
  });
  const failure = status.filter({hasText:/auth\/|permission-denied|popup was blocked/i})
    .waitFor({state:'visible',timeout:25000}).then(()=>'error');
  const outcome = Promise.any([google,failure]);
  await login.click();
  assert.equal(await outcome,'google', await status.innerText());
  console.log('PASS deployed Firebase popup reached Google. Credentials and Firestore were not tested.');
} catch (error) {
  console.error('Deployed Firebase sign-in diagnostic:', await status.textContent({timeout:1500}).catch(()=>'No status'));
  throw error;
} finally {
  await page.screenshot({path:'auth-diagnostic.png',fullPage:true}).catch(()=>{});
  await browser.close();
}
