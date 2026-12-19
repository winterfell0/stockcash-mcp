const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(5500);
    const requests = [];
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'local.test') return route.abort();
      if (url.pathname === '/checkout') {
        requests.push(route.request().postDataJSON());
        return route.fulfill({status: 503, json: {error: 'Please retry'}});
      }
      if (url.pathname === '/auth.js') return route.fulfill({contentType:'application/javascript', body: `
        let reads = 0;
        window.events = [];
        window.plausible = name => window.events.push(name);
        window.StockcashAuth = {ready:true,config:{WORKER_URL:location.origin},client:async()=>({
          auth:{getSession:async()=>({data:{session:{user:{id:'user',email:'demo@example.com'}}}})},
          rpc:async()=>({data:'test'}),
          from(table){return {
            select(){return this}, eq(){return this}, ilike(){return this}, order(){return this}, limit(){return this},
            async maybeSingle(){return {data:table==='profiles'?{plan:++reads>1?'pro':'free'}:null}}
          }}
        })};`});
      const path = 'site' + url.pathname;
      return fs.existsSync(path) ? route.fulfill({path}) : route.abort();
    });
    await page.goto('https://local.test/dashboard.html');
    await page.selectOption('[data-interval]', 'year');
    await page.click('[data-upgrade]');
    await page.getByText('Please retry').waitFor();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].interval, 'year');
    assert.ok(await page.isEnabled('[data-upgrade]'));
    await page.goto('https://local.test/dashboard.html?paid=1');
    await page.getByText('Checking your plan', {exact:false}).waitFor();
    assert.ok(await page.isDisabled('[data-upgrade]'));
    assert.deepEqual(await page.evaluate(()=>window.events), []);
    await page.getByText('Pro is active.', {exact:false}).waitFor();
    assert.ok(await page.isHidden('[data-upgrade]'));
    assert.deepEqual(await page.evaluate(()=>window.events), ['pro_activated']);
    console.log('Dashboard: annual, checkout retry, pending and confirmed Pro passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
