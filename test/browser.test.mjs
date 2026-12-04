import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve, extname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {test} from 'node:test';

const root = fileURLToPath(new URL('../',import.meta.url));
const types = {'.html':'text/html','.mjs':'text/javascript','.css':'text/css'};

test('browser solves both benches and persists the actual setup', {skip:!process.env.GLASS_PLAYWRIGHT}, async () => {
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
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.GLASS_CHROME,headless:true,args:['--no-sandbox']});
    const page = await browser.newPage({viewport:{width:1320,height:900}});
    const url = `http://127.0.0.1:${server.address().port}/`;
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(url);
    const bright = page.locator('[data-receiver="bright"]');
    const dark = page.locator('[data-receiver="dark"]');
    const status = async () => page.locator('#verdict').innerText();
    const solve = async () => {
      await page.getByRole('button',{name:'Return mirror',exact:true}).click();
      await page.getByRole('button',{name:'Lamp mirror',exact:true}).click();
      await page.getByRole('button',{name:'Phase plate',exact:true}).click();
    };
    assert.equal(await status(),'Both receivers are required');
    assert.equal(await bright.getAttribute('data-state'),'unfed');
    await solve();
    assert.equal(await status(),'Both receivers passed');
    assert.equal(await bright.locator('strong').innerText(),'256');
    assert.equal(await dark.getAttribute('data-state'),'cancelled');
    const darkRoutes = await dark.getByRole('button').allTextContents();
    assert.deepEqual(darkRoutes,['Ray 1 · -8 · 8 steps','Ray 2 · +8 · 12 steps']);
    await dark.getByRole('button',{name:/Ray 1/}).click();
    assert.equal(await dark.getByRole('button',{name:/Ray 1/}).getAttribute('aria-pressed'),'true');
    await page.getByRole('button',{name:'Show all rays'}).click();
    const output = process.env.GLASS_EVIDENCE;
    if (output) {
      await mkdir(output,{recursive:true});
      await page.screenshot({path:resolve(output,'first-light-solved.png'),fullPage:true});
    }
    const [download] = await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Export setup'}).click()]);
    const bytes = await readFile(await download.path());
    assert.equal(JSON.parse(bytes).moves.length,3);
    if (output) await writeFile(resolve(output,'first-light-setup.json'),bytes);
    await page.reload();
    assert.equal(await status(),'Both receivers passed');
    await page.getByRole('button',{name:'Undo'}).click();
    assert.equal(await dark.locator('strong').innerText(),'256');
    const corrupt = {...JSON.parse(bytes),moves:[{id:'phase',action:'phase'},{id:'unknown',action:'rotate'}]};
    await page.locator('#file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(corrupt))});
    await page.getByText('Could not open this setup.').waitFor();
    assert.equal(await dark.locator('strong').innerText(),'256');
    await page.locator('#file').setInputFiles({name:'first.json',mimeType:'application/json',buffer:bytes});
    await page.getByText('Setup opened.').waitFor();
    assert.equal(await status(),'Both receivers passed');
    await page.getByLabel('Teaching bench').selectOption('lower-deck');
    assert.equal(await bright.getAttribute('data-state'),'unfed');
    await solve();
    assert.equal(await status(),'Both receivers passed');
    await page.setViewportSize({width:400,height:850});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),400);
    if (output) {
      await page.screenshot({path:resolve(output,'lower-deck-mobile.png'),fullPage:true});
      await writeFile(resolve(output,'browser-observation.json'),JSON.stringify({boards:['first-light','lower-deck'],darkRoutes,brightIntensity:256,darkIntensity:0,reload:true,undoChangesReceiver:true,rejectInvalidImport:true,importRestores:true,mobileWidth:400,errors},null,2)+'\n');
    }
    assert.deepEqual(errors,[]);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});
