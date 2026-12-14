'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
fs.mkdirSync('.build', { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.resolve('.build', 'preview-')));
app
  .whenReady()
  .then(async () => {
    const w = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true, backgroundThrottling: false },
    });
    const run = (src) => w.webContents.executeJavaScript(src);
    for (const lang of ['zh-Hant', 'en']) {
      await w.loadFile(path.resolve('preview', 'index.html'), { query: { lang } });
      assert.equal(await run('document.documentElement.lang'), lang);
      assert.deepEqual(await run("Array.from(document.querySelectorAll('article h2'), e => e.textContent)"), [
        'AHC', 'Hermes',
      ]);
      const prefix = lang === 'en' ? 'Demo' : '示範角色';
      assert.deepEqual(await run("Array.from(document.querySelectorAll('article small'), e => e.textContent)"), [
        prefix + ' · 藍璃', prefix + ' · 何曦',
      ]);
      assert.equal(await run('document.querySelectorAll("nav button").length'), 7);
      await run(`Promise.all([...document.querySelectorAll('svg image')].map(el=>{
      const img=new Image(); img.src=el.href.baseVal; return img.decode();
    }))`);
      for (const state of ['idle', 'thinking', 'working', 'listening', 'speaking', 'done', 'offline']) {
        await run(`document.querySelector('[data-state="${state}"]').click()`);
        assert.equal(
          await run("document.querySelectorAll('article .full svg image[visibility=visible]').length"),
          2
        );
        assert.equal(
          await run("document.querySelector('nav [aria-pressed=true]').dataset.state"),
          state
        );
      }
      await run('document.querySelector("#zoom").click()');
      assert.equal(await run('document.querySelectorAll(".closeup .cel").length'), 2);
    }
    console.log('PASS • Local preview in two languages, seven poses and close-ups');
    app.quit();
  })
  .catch((err) => {
    console.error(err);
    app.exit(1);
  });
