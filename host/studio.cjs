'use strict';
const { BrowserWindow, dialog, safeStorage, nativeImage, ipcMain } = require('electron');
const path = require('node:path'),
  fs = require('node:fs');
const { library, slot, check } = require('./library.cjs');
const { plan, generate } = require('./illustrate.cjs');

module.exports = function createStudio({ userData, config, locked, notify, testing }) {
  let db;
  try {
    db = library(userData, safeStorage, nativeImage);
  } catch {
    // A damaged appearance index must never prevent access to agent conversations.
    db = null;
  }
  let win, target, job;
  const looks = {};
  function read(a) {
    try {
      looks[a] = db.active(slot(a, config(a)));
    } catch {
      looks[a] = null;
    }
  }
  const push = (wc, a) => wc.send('appearance', a, looks[a]);
  function refresh(a) {
    read(a);
    notify(a, push);
  }
  function close() {
    job?.abort();
    if (win && !win.isDestroyed()) win.destroy();
    win = null;
  }
  function aim(a) {
    const c = config(a);
    target = {
      agent: a,
      key: slot(a, c),
      label:
        (a === 'ahc' ? 'AHC' : 'Hermes') +
        ' · ' +
        (c.mode === 'demo' ? '離線示範' : c.profile + ' / ' + c.task),
    };
  }
  function open(a) {
    if (locked()) return false;
    if (!db) {
      dialog.showErrorBox(
        '角色庫暫時無法開啟',
        '請確認目前的 Windows 使用者和角色庫檔案。資料保持原狀，連線仍可照常使用。'
      );
      return false;
    }
    if (win) {
      if (!job && target.agent !== a) win.webContents.send('suggest-target', a);
      win.show();
      win.focus();
      return true;
    }
    aim(a);
    const w = new BrowserWindow({
      show: false,
      width: 1060,
      height: 820,
      minWidth: 360,
      minHeight: 480,
      backgroundColor: '#f4f3ec',
      title: '伴桌 · 桌伴創作室',
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'studio-preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false,
        devTools: false,
      },
    });
    win = w;
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.once('closed', () => {
      if (win === w) {
        job?.abort();
        win = null;
      }
    });
    w.once('ready-to-show', () => {
      if (!testing && w === win && !locked()) w.show();
    });
    w.loadFile(path.join(__dirname, '../desktop/studio.html'));
    return true;
  }
  async function handle(e, type, data) {
    const w = win;
    const valid = () =>
      w &&
      w === win &&
      !w.isDestroyed() &&
      !locked() &&
      e.sender === w.webContents &&
      e.senderFrame === e.sender.mainFrame;
    check(valid());
    const { agent, key, label } = target;
    const context = () => ({ agent, label, ...db.list(key), available: !!looks[agent] });
    if (type === 'init') return context();
    if (type === 'stop') {
      job?.abort();
      return true;
    }
    check(!job, '請先完成或停止目前的生成。');
    if (type === 'target') {
      check(['ahc', 'hermes'].includes(data));
      aim(data);
      return { agent: data, label: target.label, ...db.list(target.key), available: !!looks[data] };
    }
    if (type === 'save') return { id: db.save(data), ...context() };
    if (type === 'read') return db.get(data);
    if (type === 'import') return db.import(data);
    if (type === 'bind' || type === 'undo') {
      check(key === slot(agent, config(agent)), '連線已變更，請重新開啟創作室。');
      looks[agent] = type === 'bind' ? db.bind(key, data) : db.undo(key);
      notify(agent, push);
      return context();
    }
    if (type === 'export') {
      const pack = db.get(data).pack;
      const { filePath, canceled } = await dialog.showSaveDialog(w, {
        title: '匯出名稱與動作圖像（未加密）',
        defaultPath: 'character.companion',
        filters: [{ name: 'Companion', extensions: ['companion'] }],
      });
      if (canceled || !valid()) return false;
      check(filePath.toLowerCase().endsWith('.companion'));
      fs.writeFileSync(filePath, JSON.stringify(pack), { flag: 'wx' });
      return true;
    }
    if (type === 'generate') {
      const request = plan(data, nativeImage);
      const controller = new AbortController();
      job = controller;
      try {
        return await generate(request, {
          codec: nativeImage,
          signal: controller.signal,
          confirm: async (detail) => {
            const { response } = await dialog.showMessageBox(w, {
              type: 'question',
              title: '確認生圖範圍',
              message: '將參考圖片和畫面描述傳給這個服務？',
              detail,
              buttons: ['取消', '同意並開始'],
              defaultId: 0,
              cancelId: 0,
              noLink: true,
            });
            return valid() && response === 1;
          },
          receive: (i, src) => {
            if (valid()) w.webContents.send('generated', i, src);
          },
        });
      } catch (err) {
        if (controller.signal.aborted) return { cancelled: true };
        throw Error(
          (/^圖片服務回覆 HTTP \d+$/.test(err.message) ? err.message : '生成中斷或回傳內容無效') +
            '。已保留收到的畫格。請先查核用量，程式不會自動重送。'
        );
      } finally {
        job = null;
      }
    }
    throw Error('未知操作。');
  }
  ipcMain.handle('studio', async (...args) => {
    try {
      return { value: await handle(...args) };
    } catch (e) {
      return {
        error: /^[一-鿿]/.test(e.message)
          ? e.message
          : e.code === 'EEXIST'
            ? '檔名已存在，請另存新檔。'
            : '無法完成，請檢查檔案、服務與設定。',
      };
    }
  });
  return {
    open,
    close,
    push,
    refresh,
    read,
    get window() {
      return win;
    },
  };
};
