import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve, extname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {test} from 'node:test';

const root = fileURLToPath(new URL('../',import.meta.url));
const types = {'.html':'text/html','.mjs':'text/javascript','.css':'text/css'};

test('browser rehearses the plate-swap drill under linked and gate work orders', {skip:!process.env.GLASS_PLAYWRIGHT}, async () => {
  const require = createRequire(import.meta.url);
  const {chromium} = require(process.env.GLASS_PLAYWRIGHT);
  const server = createServer(async (request,response) => {
    const requestPath = new URL(request.url,'http://127.0.0.1').pathname;
    const name = resolve(root,requestPath === '/' ? 'index.html' : '.'+requestPath);
    try {
      if (!name.startsWith(resolve(root)+sep) || !types[extname(name)]) throw new Error('Missing item');
      const bytes = await readFile(name);
      response.writeHead(200,{'content-type':types[extname(name)]});
      response.end(bytes);
    } catch {
      response.writeHead(404);
      response.end('Not found');
    }
  });
  await new Promise(ServerReady => server.listen(0,'127.0.0.1',ServerReady));
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.GLASS_CHROME,headless:true,args:['--no-sandbox']});
    const page = await browser.newPage({viewport:{width:1320,height:1000}});
    const url = `http://127.0.0.1:${server.address().port}/`;
    const errors = [];
    page.on('pageerror',error => errors.push(error.message));
    await page.goto(url);
    await page.getByLabel('Teaching bench').selectOption('first-light-drill');

    const bright = page.locator('[data-receiver="bright"]');
    const dark = page.locator('[data-receiver="dark"]');
    const moments = () => page.locator('#timeline-list .moment').all();
    const momentStates = async () => Promise.all((await moments()).map(li => li.locator('.moment-state').getAttribute('class').then(name => name.replace('moment-state ',''))));

    // Start layout: bright 256, dark cancelled by two real arrivals, all orders still demand the swap.
    assert.equal(await bright.locator('strong').innerText(),'256');
    assert.equal(await dark.getAttribute('data-state'),'cancelled');
    assert.deepEqual(await momentStates(),['cancelled']);
    assert.equal(await page.locator('.order-card').count(),3);
    assert.equal(await page.locator('.order-card.passed').count(),0);

    // One plate at a time leaks 256 regardless of the order chosen.
    await page.getByRole('button',{name:'Flip straight-arm plate',exact:true}).click();
    assert.equal(await dark.locator('strong').innerText(),'256');
    assert.equal(await dark.getAttribute('data-state'),'lit');
    assert.deepEqual(await momentStates(),['cancelled','leak']);
    const linkedCard = page.locator('.order-card',{hasText:'Linked-crank order'});
    await linkedCard.locator('.order-verdict').filter({hasText:'Fails first at step 1'}).waitFor();
    await page.getByRole('button',{name:'Undo'}).click();
    assert.deepEqual(await momentStates(),['cancelled']);
    await page.getByRole('button',{name:'Flip return-arm plate (6,2)',exact:true}).click();
    assert.equal(await dark.locator('strong').innerText(),'256');
    await page.getByRole('button',{name:'Undo'}).click();

    // The linked crank finishes the swap in one submission and passes its order.
    await page.getByRole('button',{name:'Linked crank · both plates',exact:true}).click();
    assert.equal(await bright.locator('strong').innerText(),'256');
    assert.equal(await dark.getAttribute('data-state'),'cancelled');
    assert.deepEqual(await momentStates(),['cancelled','cancelled']);
    await linkedCard.locator('.order-verdict').filter({hasText:'Passes on the current rehearsal'}).waitFor();
    const gateOrders = page.locator('.order-card',{hasText:'Main-gate'});
    assert.equal(await gateOrders.count(),2);
    await gateOrders.first().locator('.order-verdict').filter({hasText:'Fails first at step 1'}).waitFor();

    // Inspect the start again: the two static states must keep separate per-route signs.
    await page.locator('#timeline-list .moment').first().locator('button').click();
    const startRoutes = await page.locator('[data-receiver="dark"] .route').allTextContents();
    await page.locator('#timeline-list .moment').nth(1).locator('button').click();
    const endRoutes = await page.locator('[data-receiver="dark"] .route').allTextContents();
    assert.deepEqual(startRoutes,['Ray 1 · -8 · 8 steps','Ray 2 · +8 · 12 steps']);
    assert.deepEqual(endRoutes,['Ray 1 · +8 · 8 steps','Ray 2 · -8 · 12 steps']);
    await page.getByRole('button',{name:'Reset'}).click();

    // Gate rehearsal: close, flip behind the gate, reopen. Three blocked steps never look cancelled.
    await page.getByRole('button',{name:'Close / open fork gate (2,3)',exact:true}).click();
    assert.equal(await dark.getAttribute('data-state'),'blocked');
    assert.equal(await dark.locator('strong').innerText(),'0');
    assert.equal(await bright.locator('strong').innerText(),'256');
    await page.getByRole('button',{name:'Flip straight-arm plate',exact:true}).click();
    await page.getByRole('button',{name:'Flip return-arm plate (6,2)',exact:true}).click();
    assert.deepEqual(await momentStates(),['cancelled','blocked','blocked','blocked']);
    const stopText = await page.locator('#stops .route').first().textContent();
    assert.match(stopText,/Stopped by closed gate · 2,3 · \+16/);
    await page.getByRole('button',{name:'Close / open fork gate (2,3)',exact:true}).click();
    assert.equal(await dark.getAttribute('data-state'),'cancelled');
    assert.deepEqual(await momentStates(),['cancelled','blocked','blocked','blocked','cancelled']);
    const lenient = page.locator('.order-card',{hasText:'three shut steps'});
    const strict = page.locator('.order-card',{hasText:'two shut steps'});
    await lenient.locator('.order-verdict').filter({hasText:'Passes on the current rehearsal'}).waitFor();
    await strict.locator('.order-verdict').filter({hasText:'Fails first at step 3'}).waitFor();

    // Branching from an earlier review position truncates and recomputes the records.
    await page.locator('#timeline-list .moment').nth(2).locator('button').click();
    await page.getByRole('button',{name:'Branch from this step'}).click();
    assert.equal((await moments()).length,3);
    await page.getByRole('button',{name:'Linked crank · both plates',exact:true}).click();
    assert.equal((await moments()).length,4);
    assert.equal(await page.locator('#timeline-list .moment').nth(3).locator('.moment-state').getAttribute('class'),'moment-state blocked');
    // Rebuild the standard four-step gate process, then download the full rehearsal.
    await page.getByRole('button',{name:'Reset'}).click();
    for (const name of ['Close / open fork gate (2,3)','Flip straight-arm plate','Flip return-arm plate (6,2)','Close / open fork gate (2,3)']) {
      await page.getByRole('button',{name,exact:true}).click();
    }
    assert.equal((await moments()).length,5);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button',{name:'Export setup'}).click(),
    ]);
    const bytes = await readFile(await download.path());
    const payload = JSON.parse(bytes);
    assert.equal(payload.format,2);
    assert.equal(payload.steps.length,4);
    assert.deepEqual(payload.reports.map(entry => entry.order),['linked','gate-3','gate-2']);
    await page.reload();
    assert.equal((await moments()).length,5);
    await strict.locator('.order-verdict').filter({hasText:'Fails first at step 3'}).waitFor();
    if (process.env.GLASS_EVIDENCE) {
      await mkdir(process.env.GLASS_EVIDENCE,{recursive:true});
      await page.screenshot({path:resolve(process.env.GLASS_EVIDENCE,'plate-swap-gate.png'),fullPage:true});
      await writeFile(resolve(process.env.GLASS_EVIDENCE,'plate-swap-rehearsal.json'),JSON.stringify(payload,null,2)+'\n');
    }

    // Imported files round-trip the linked rehearsal too.
    await page.setViewportSize({width:400,height:900});
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth),400);
    const linkedPayload = {format:2,board:'first-light-drill',boardVersion:1,moves:[],steps:[{type:'couple'}],reports:[]};
    await page.locator('#file').setInputFiles({name:'linked.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(linkedPayload))});
    await page.getByText('Rehearsal opened.').waitFor();
    assert.equal(await dark.getAttribute('data-state'),'cancelled');
    assert.deepEqual(await momentStates(),['cancelled','cancelled']);
    const bad = {...linkedPayload,steps:[{type:'weld'}]};
    await page.locator('#file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(bad))});
    await page.getByText('Could not open this setup.').waitFor();
    assert.deepEqual(await momentStates(),['cancelled','cancelled']);
    assert.deepEqual(errors,[]);
  } finally {
    await browser?.close();
    await new Promise(ServerClosed => server.close(ServerClosed));
  }
});
