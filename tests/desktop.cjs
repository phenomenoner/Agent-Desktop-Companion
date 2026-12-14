'use strict';
const assert = require('node:assert/strict');
const { setTimeout: sleep } = require('node:timers/promises');
const path = require('node:path');
const fs = require('node:fs');

module.exports = async ({ panel, pets, report, sync, lock, wake }) => {
  const run = (code) => panel.webContents.executeJavaScript(code);
  const until = async (check) => {
    for (let i = 0; i < 100; i++) {
      if (await check()) return;
      await sleep(100);
    }
    throw new Error('Timed out waiting for ' + check);
  };
  const click = (selector) => run('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const send = (text) =>
    run(
      "document.querySelector('#draft').value=" +
        JSON.stringify(text) +
        ";document.querySelector('#send').click()"
    );
  const state = (a) => report().states[a].state;
  assert.deepEqual(report().mode, { ahc: 'demo', hermes: 'demo' });
  sync();
  for (const [id, win] of Object.entries(pets)) {
    await until(() =>
      win.webContents.executeJavaScript(
        "document.querySelectorAll('#figure svg image').length===2 && document.querySelector('#tag').textContent.includes('示範')"
      )
    );
    assert.equal(state(id), 'idle');
    const service = id === 'ahc' ? 'AHC' : 'Hermes';
    const alias = id === 'ahc' ? '藍璃' : '何曦';
    const tag = () => win.webContents.executeJavaScript("document.querySelector('#tag').textContent");
    assert.ok((await tag()).startsWith(service + ' · ' + alias));
    // Exercise the renderer with a synthetic remote frame. Both adapters stay offline.
    const frame = report();
    frame.selected = id;
    frame.mode[id] = 'remote';
    frame.states[id].label = 'sample-profile';
    win.webContents.send('view', frame);
    panel.webContents.send('view', frame);
    await until(async () => (await tag()) === service + ' · 待命');
    assert.equal(await run("document.querySelector('#who').textContent"), service + '  ·  sample-profile');
    win.webContents.send('view', report());
    sync();
    await until(async () => (await tag()).includes(alias));
  }
  await until(() => run("document.querySelector('#send').dataset.action==='start'"));
  assert.ok(await run("document.querySelector('#who').textContent.startsWith('AHC · 藍璃')"));
  await send('幫我檢查測試結果');
  await until(() => run("!!document.querySelector('#decisions .primary')"));
  assert.equal(state('ahc'), 'waiting');
  assert.equal(state('hermes'), 'idle');
  if (process.argv.includes('--capture-demo')) {
    panel.showInactive();
    await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    await sleep(250);
    const capture = await panel.webContents.capturePage();
    fs.writeFileSync(path.resolve('.build', 'demo.png'), capture.toPNG());
  }
  await click('#decisions .primary');
  await click('#back');
  assert.equal(state('ahc'), 'waiting');
  await click('#decisions .primary');
  await click('#yes');
  await until(() => state('ahc') === 'done');
  await click('#hermes');
  await until(() =>
    run(
      "document.querySelector('#who').textContent.includes('何曦') && document.querySelector('#send').dataset.action==='start'"
    )
  );
  await send('整理筆記');
  await until(() => run("document.querySelector('#send').dataset.action==='clarify'"));
  await send('待辦事項');
  await until(() => state('hermes') === 'done');
  assert.equal(state('ahc'), 'done');
  lock();
  assert.equal(panel.isVisible(), false);
  wake();
  assert.equal(report().locked, false);
  console.log('PASS • Both desktop characters, approval, cancellation, clarification and lock');
};
