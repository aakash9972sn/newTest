const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const [entry,archive,oldPath,expectedSha]=process.argv.slice(2);
const landing=fs.readFileSync(entry),legacy=fs.readFileSync(archive);
const blob=crypto.createHash('sha1').update('blob '+legacy.length+'\0').update(legacy).digest('hex');
assert.equal(blob,expectedSha,'archive bytes must match original index');
const origin='https://aakash9972sn.github.io',canonical=origin+'/aakash-portfolio/test-centre/';
const prior=origin+oldPath;
const mockCanonical='<!doctype html><title>Canonical fixture</title><main>Maintained Test Centre fixture</main>';
const keys={'tclab.progress.cuet-pg-life-sciences-2025':'{"fixture":true}','tclab.best.cuet-pg-life-sciences-2025':'{"score":99}','unrelated.preferences':'keep'};
async function setup(browser,js=true){
 const ctx=await browser.newContext({javaScriptEnabled:js});
 await ctx.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin){await route.abort();return;}
  if(url.pathname===oldPath){await route.fulfill({contentType:'text/html',body:landing});return;}
  if(url.pathname==='/aakash-portfolio/test-centre/'){await route.fulfill({contentType:'text/html',body:mockCanonical});return;}
  await route.abort();
 });
 if(js)await ctx.addInitScript(({oldPath,keys})=>{if(location.pathname===oldPath)for(const [key,val] of Object.entries(keys))localStorage.setItem(key,val);},{oldPath,keys});
 return ctx;
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const ctx=await setup(browser);
  for(const [hash,expected] of [['',''],['#/t/cuet-pg-life-sciences-2025','#/t/cuet-pg-life-sciences-2025'],['#/r/cuet-pg-zoology-2022','#/r/cuet-pg-zoology-2022'],['#/t/unknown-slug',''],['#/workspace/gate/pyp',''],['#/t/ai-abc123-xyz789','#/t/ai-abc123-xyz789'],['#//evil.example/',''],['#/t/https://evil.example/',''],['#/t/%2F%2Fevil.example',''],['#https://evil.example/','']]){
   const page=await ctx.newPage();await page.goto(prior+'?next=https%3A%2F%2Fevil.example'+hash,{waitUntil:'commit'});
   await page.waitForURL(canonical+expected);
   assert.equal(page.url(),canonical+expected);
   const values=await page.evaluate(keys=>Object.fromEntries(Object.keys(keys).map(k=>[k,localStorage.getItem(k)])),keys);
   assert.deepEqual(values,keys,'existing same-origin storage unchanged');
   await page.close();
  }
  const fallback=await setup(browser,false),p=await fallback.newPage();await p.goto(prior);
  assert.equal(p.url(),prior);assert.equal(await p.getByRole('link',{name:'Continue to Test Centre'}).getAttribute('href'),canonical);
  assert.match(await p.locator('noscript').innerText(),/Use the link above/);
  await p.getByRole('link',{name:'Continue to Test Centre'}).click();await p.waitForURL(canonical);
  console.log('PASS: exact legacy Git blob, default redirect, deep test/result hashes, hostile hash/query rejected, no-JS link, same-origin browser storage preserved');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
