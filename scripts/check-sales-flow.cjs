// Local smoke test: node scripts/check-sales-flow.cjs (requires Playwright Chromium).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: {width, height: 850} });
      page.setDefaultTimeout(3000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      let fail = false;
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        const path = 'site' + url.pathname;
        if (url.pathname === '/api/upload') {
          assert.equal(route.request().postDataJSON().inventory, 'sample');
          return route.fulfill({json: {datasetId: 'abc'}});
        }
        if (url.pathname === '/api/report') {
          const text = fail ? 'Pro required' : '# Summary\n| SKU | Value |\n|---|---|\n| A | 5 |';
          const rpc = JSON.stringify({result:{isError: fail, content:[{type:'text', text}]}});
          return route.fulfill({json:{plan:'free',report: fail ? rpc : `event: message\ndata: ${rpc}\n\n`}});
        }
        return url.hostname === 'local.test' && fs.existsSync(path) && fs.statSync(path).isFile() ? route.fulfill({path}) : route.abort();
      });
      await page.goto('https://local.test/calculator.html');
      await page.evaluate(() => {
        for (const [k,v] of Object.entries({'unit-cost':12,price:20,'on-hand':300,velocity:15,rate:15,fixed:3,storage:300,exit:2})) document.getElementById(k).value = v;
        document.querySelector('#calc-form').requestSubmit();
      });
      assert.match(await page.innerText('#decision'), /Exiting now yields \$120\.00/);
      assert.equal(await page.textContent('#r-breakeven'), '11.7%');
      assert.match(await page.innerText('#ladder-rows'), /4,200\.00/);
      assert.equal(await page.textContent('#r-cover'), '600.0');
      await page.goto('https://local.test/upload.html');
      await page.evaluate(() => document.querySelectorAll('.dropzone').forEach(d => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(['sample'],'a.csv'));
        d.dispatchEvent(new DragEvent('drop',{dataTransfer}));
      }));
      await page.click('#run-btn');
      await page.waitForSelector('#report-wrap');
      assert.equal(await page.locator('#report-content th').count(), 2);
      assert.equal(await page.isVisible('#pro-link'), true);
      fail = true;
      await page.click('#rerun-full');
      await page.waitForSelector('#limit-upgrade');
      assert.equal(await page.textContent('#error-msg'), 'Pro required');
      assert.deepEqual(errors, []);
      console.log(`Passed at ${width}px`);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e.message.slice(0, 500), e.stack.split('\n').find(s => s.includes('check-sales-flow'))); process.exitCode = 1; });
