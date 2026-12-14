'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http');
const { app, nativeImage, dialog, safeStorage } = require('electron');
const { setTimeout: sleep } = require('node:timers/promises');
const { library, slot, normalize } = require('../host/library.cjs');
module.exports = async ({ panel, pets, studio, report, lock, wake }) => {
  const panelRun = (s) => panel.webContents.executeJavaScript(s);
  const petRun = (a, s) => pets[a].webContents.executeJavaScript(s);
  const before = report();
  const wait = async (check) => {
    for (let i = 0; i < 100; i++) {
      if (await check()) return;
      await sleep(60);
    }
    throw Error('timeout ' + check);
  };
  await panelRun("document.querySelector('#studio').click()");
  await wait(() => studio.window && !studio.window.webContents.isLoadingMainFrame());
  const w = studio.window;
  const errors = [];
  w.webContents.on('console-message', (e) => {
    if (e.level === 'error') errors.push(e.message);
  });
  const run = (s) => w.webContents.executeJavaScript(s);
  const until = (code) => wait(() => run(code));
  await until("document.getElementById('target')?.textContent.includes('AHC')");
  const click = async (selector) => {
    await until('document.querySelector(' + JSON.stringify(selector) + ')?.disabled===false');
    await run('document.querySelector(' + JSON.stringify(selector) + ').click()');
    await until('!loading');
    const error = await run("$('status').classList.contains('error') && $('status').textContent");
    if (error) throw Error(error);
  };
  const choose = async (id, name, content, type) => {
    const data = content.toString('base64');
    await run(`(()=>{
      const transfer=new DataTransfer();
      const bytes=Uint8Array.from(atob('${data}'),v=>v.charCodeAt(0));
      transfer.items.add(new File([bytes],'${name}',{type:'${type}'}));
      $('${id}').files=transfer.files;
      $('${id}').dispatchEvent(new Event('change'));
    })()`);
    await until('!loading');
    const error = await run("$('status').classList.contains('error') && $('status').textContent");
    if (error) throw Error(error);
  };
  assert.equal(await run("art.candidates('**名稱：** 森森').length"), 1);
  assert.equal(
    await run(`art.candidates('{"identity":{"name":"Pilot","token":"do not share"}}').length`),
    1
  );
  assert.equal(await run(`art.candidates('open https://example.org').length`), 0);
  await choose(
    'text',
    'IDENTITY.md',
    Buffer.from('# Demo\n- **Name:** 藍璃 · 示範\nAlias: Example\nprivate: secret-note'),
    'text/markdown'
  );
  await click('#candidates button');
  assert.equal(await run("$('name').value"), '藍璃 · 示範');
  await click('#monogram');
  assert.equal(await run('frames.filter(Boolean).length'), 1);
  await click('[data-tab=motion]');
  await click('#remove');
  await click('[data-tab=identity]');
  const imgs = [];
  for (const [file, centers] of [
    ['lyria.png', [204, 560, 917, 1276]],
    ['lyria-work.png', [205, 565, 916, 1278]],
  ]) {
    const sheet = nativeImage.createFromPath(path.resolve('desktop', file));
    for (const center of centers)
      imgs.push(sheet.crop({ x: center - 158, y: 0, width: 316, height: 1086 }).toPNG());
  }
  await choose('refs', 'reference.png', imgs[0], 'image/png');
  await click('#references button');
  await run("$('top').value=1;$('top').dispatchEvent(new Event('input'));void 0");
  await click('#doCrop');
  await click('#compareBtn');
  assert.equal(await run('frames.filter(Boolean).length'), 1);
  await click('#apply');
  await wait(() => panelRun("document.querySelector('#who').textContent.includes('藍璃 · 示範')"));
  const checkVersion = async () => {
    await wait(() => petRun('ahc', "!!document.querySelector('#figure').dataset.version"));
    const p = await panelRun("document.querySelector('#portrait').dataset.version");
    assert.ok(p);
    assert.equal(await petRun('ahc', "document.querySelector('#figure').dataset.version"), p);
    assert.ok(!(await petRun('hermes', "document.querySelector('#figure').dataset.version")));
    return p;
  };
  const still = await checkVersion();
  const { binding } = before.states.ahc;
  const responses = [0, 1, 2, 3, 4, 5, 6, 7, 3];
  const calls = [];
  const svc = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString('latin1');
    calls.push({
      path: req.url,
      token: req.headers.authorization,
      hasImage: body.includes('name="image"'),
      leak: body.includes('secret-note'),
    });
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({ data: [{ b64_json: imgs[responses[calls.length - 1]].toString('base64') }] })
    );
  });
  await new Promise((yes, no) => svc.once('error', no).listen(0, '127.0.0.1', yes));
  const original = dialog.showMessageBox,
    originalSave = dialog.showSaveDialog;
  const archive = path.join(app.getPath('userData'), 'fixture.companion');
  try {
    const port = svc.address().port;
    await click('[data-tab=generate]');
    await run(
      "$('endpoint').value='http://127.0.0.1:" +
        port +
        "/v1/images/edits';$('token').value='fixture-key';$('info').value='secret-note';"
    );
    let consent = false;
    dialog.showMessageBox = async (win, options) => {
      assert.equal(win, w);
      assert.ok(options.detail.includes('127.0.0.1') && !options.detail.includes('fixture-key'));
      return { response: consent ? 1 : 0 };
    };
    await click('#draft');
    assert.equal(calls.length, 0);
    consent = true;
    await click('#draft');
    assert.equal(calls.length, 1);
    assert.equal(await run("$('fill').disabled"), true);
    await click('#approved');
    await click('#fill');
    assert.equal(calls.length, 8);
    assert.equal(await run('new Set(frames.map(f=>f.src)).size'), 8);
    await click('[data-tab=motion]');
    await click('#poses button:nth-child(4)');
    await click('[data-tab=generate]');
    await click('#redo');
    assert.equal(calls.length, 9);
    assert.ok(
      calls.every(
        (r) => r.path === '/v1/images/edits' && r.token === 'Bearer fixture-key' && r.hasImage && !r.leak
      )
    );
    await click('[data-tab=motion]');
    await run("$('play').value='working';$('replay').click()");
    await until("$('actor').dataset.frame==='4' || $('actor').dataset.frame==='5'");
    if (process.argv.includes('--capture-studio')) {
      w.showInactive();
      await sleep(550);
      fs.writeFileSync(
        '.build/studio.png',
        (await w.webContents.capturePage()).resize({ width: 960 }).toPNG()
      );
    }
    await click('#apply');
    await wait(
      async () => (await panelRun("document.querySelector('#portrait').dataset.version")) !== still
    );
    const active = await checkVersion();
    assert.notEqual(active, still);
    const db = library(app.getPath('userData'), safeStorage, nativeImage);
    const key = slot('ahc', { mode: 'demo' });
    assert.equal(db.active(key).id, active);
    assert.equal(db.active(slot('hermes', { mode: 'demo' })), null);
    await click('[data-tab=shelf]');
    await click('#undo');
    assert.equal(await checkVersion(), still);
    await click('#undo');
    assert.equal(await checkVersion(), active);
    dialog.showSaveDialog = async () => ({ filePath: archive, canceled: false });
    await run('window.confirm=()=>true;void 0');
    await click('#entries .entry:first-child button:last-child');
    const bytes = fs.readFileSync(archive);
    const json = JSON.parse(bytes);
    assert.deepEqual(Object.keys(json).sort(), ['format', 'frames', 'name']);
    assert.ok(!/secret-note|fixture-key|sessionKey|routeDigest|readToken/.test(bytes.toString()));
    const broken = structuredClone(json);
    broken.frames[0].face = [512, 0, 100];
    assert.throws(() => normalize(broken, nativeImage, true));
    broken.frames[0] = { ...json.frames[1], sha256: 'bad' };
    assert.throws(() => normalize(broken, nativeImage, true));
    await choose('pack', 'character.companion', bytes, 'application/json');
    assert.equal(await run("$('info').value"), '');
    assert.equal(await run('frames.filter(Boolean).length'), 8);
    await click('[data-tab=shelf]');
    await click('#targetBtn');
    assert.ok((await run("$('target').textContent")).includes('Hermes'));
    assert.equal(await run("$('token').value"), '');
    await click('#entries .entry:first-child button:nth-child(2)');
    await wait(
      async () =>
        (await petRun('hermes', "document.querySelector('#figure').dataset.version")) === active
    );
    assert.equal(await petRun('ahc', "document.querySelector('#figure').dataset.version"), active);
    await click('#reset');
    await click('#targetBtn');
    assert.equal(await checkVersion(), active);
    await click('#reset');
    await wait(() => panelRun("!document.querySelector('#portrait').dataset.version"));
    assert.equal(report().states.ahc.binding, binding);
    assert.deepEqual(report().mode, before.mode);
    assert.deepEqual(report().states.ahc.lines, before.states.ahc.lines);
    await click('#template');
    assert.equal(await run('frames.filter(Boolean).length'), 8);
    await click('[data-tab=motion]');
    const synthesized = await run(`(()=>{
      const c=document.createElement('canvas'); c.width=480;c.height=400;
      const g=c.getContext('2d');g.fillStyle='#ffffff';g.fillRect(0,0,480,400);
      for(let i=0;i<8;i++){
        g.fillStyle='rgb('+(20+i*20)+',50,90)';
        g.fillRect(24+i%4*120,20+Math.floor(i/4)*200,62,152);
      }
      return c.toDataURL();
    })()`);
    await click('#cut');
    await choose('sheet', 'poses.png', Buffer.from(synthesized.split(',')[1], 'base64'), 'image/png');
    assert.equal(await run('new Set(frames.map(f=>f.src)).size'), 8);
    assert.ok(
      await run(`(async()=>{
      const c=await art.decode(frames[0].src),g=c.getContext('2d');
      return g.getImageData(35,145,1,1).data[3]===0 && g.getImageData(256,871,1,1).data[3]>0;
    })()`)
    );
    await run(
      "document.querySelector('#size').value=120;$('size').dispatchEvent(new Event('input'));void 0"
    );
    assert.equal(await run('frames[0].face[2]'), 120);
    await choose('single', 'one.png', imgs[0], 'image/png');
    assert.equal(await run('frames.filter(Boolean).length'), 8);
    assert.equal(
      await run('(()=>{try{art.dimensions(new ArrayBuffer(32));return false;}catch{return true;}})()'),
      true
    );
    for (const width of [1060, 390]) {
      w.setContentSize(width, 740);
      await sleep(160);
      for (const section of ['identity', 'motion', 'generate', 'shelf']) {
        await click('[data-tab=' + section + ']');
        assert.ok(
          await run('document.documentElement.scrollWidth <= innerWidth + 1'),
          'horizontal overflow ' + section
        );
      }
    }
    assert.deepEqual(errors, []);
    await click('[data-tab=shelf]');
    await click('#entries .entry:first-child button:nth-child(2)');
    const fresh = library(app.getPath('userData'), safeStorage, nativeImage);
    const originalActive = fresh.active(key);
    assert.equal(originalActive.id, active);
    assert.equal(fresh.active(slot('hermes', { mode: 'demo' })), null);
    assert.throws(() => fresh.bind(key, 'missing'));
    assert.equal(fresh.active(key).id, active);
    for (const filename of fs.readdirSync(path.join(app.getPath('userData'), 'companions'))) {
      const raw = fs.readFileSync(path.join(app.getPath('userData'), 'companions', filename));
      assert.ok(!raw.includes('secret-note') && !raw.includes('fixture-key'));
    }
    lock();
    assert.ok(!studio.window);
    wake();
    console.log(
      'PASS Studio: identity, reference, nine local image edits, consent, cross-window versions, encrypted reopen, undo, package round trip, lock'
    );
  } finally {
    dialog.showMessageBox = original;
    dialog.showSaveDialog = originalSave;
    svc.closeAllConnections();
    svc.close();
  }
};
