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
  }
  await until(() => run("document.querySelector('#send').dataset.action==='start'"));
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
