'use strict';
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  globalShortcut,
  powerMonitor,
  safeStorage,
  session,
} = require('electron');
const path = require('node:path'),
  fs = require('node:fs');
const { agents, clampRect, database, build } = require('./desk.cjs');
const { Voice } = require('./voice.cjs');
const { Demo } = require('./demo.cjs');
const testing = !app.isPackaged && process.argv.includes('--adc-test');
const profile = path.join(app.getPath('appData'), 'Agent Desktop Companion');
if (!testing) {
  fs.mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
}
if (testing) {
  process.on('uncaughtException', (e) => {
    fs.writeFileSync('.build/desktop-error.txt', String(e.stack));
    app.exit(1);
  });
  fs.mkdirSync('.build', { recursive: true });
  const dir = fs.mkdtempSync(path.join(path.resolve('.build'), 'test-'));
  app.setPath('userData', dir);
}
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  const voice = new Voice(),
    live = {},
    pets = {},
    drag = {},
    unread = {},
    muted = {},
    pass = {},
    layout = {},
    visible = {};
  let studio,
    tray,
    panel,
    store,
    selected = 'ahc',
    quiet = false,
    locked = false,
    exiting = false,
    speaking = '',
    listening = '',
    audioId = 0;
  const roles = new Map(),
    petFrames = new Map();
  const areas = () => screen.getAllDisplays().map((d) => d.workArea);
  let confirming = false;
  const config = (a) => store.get().entries?.[a] || { mode: 'demo' };
  const every = (fn) => agents.forEach(fn);
  const report = () => ({
    selected,
    states: Object.fromEntries(agents.map((a) => [a, live[a].view()])),
    mode: Object.fromEntries(agents.map((a) => [a, config(a).mode])),
    unread,
    muted,
    quiet,
    locked,
    speaking,
    listening,
  });
  function sync() {
    if (exiting) return;
    const data = report();
    for (const [wc, role] of roles) {
      if (wc.isDestroyed() || !wc.mainFrame) continue;
      if (role === 'panel') wc.send('view', data);
      else {
        const v = data.states[role],
          hide = config(role).mode !== 'demo' || locked || quiet || muted[role];
        const frame = {
          ...data,
          states: {
            [role]: {
              state: v.state,
              issue: v.issue,
              lines: hide ? [] : v.lines.slice(-1),
              controls: hide ? [] : v.controls.slice(-1),
            },
          },
        };
        const hash = JSON.stringify(frame);
        if (petFrames.get(role) !== hash) {
          petFrames.set(role, hash);
          wc.send('view', frame);
        }
      }
    }
  }
  function saveLayout() {
    const d = store.get();
    d.preferences = { layout, muted, quiet };
    store.set(d);
  }
  function updateBounds(a, rect) {
    layout[a] = clampRect(rect, areas());
    pets[a].setBounds(layout[a]);
  }
  function reposition() {
    every((a) => updateBounds(a, layout[a]));
    panel.setBounds(clampRect(panel.getBounds(), areas()));
  }
  function open(a) {
    if (locked) return;
    if (selected !== a) invalidate();
    selected = a;
    unread[a] = false;
    panel.show();
    panel.focus();
    sync();
  }
  function invalidate() {
    audioId++;
    voice.cancel();
    speaking = listening = '';
    sync();
  }
  function toggleMute() {
    quiet = !quiet;
    if (quiet) invalidate();
    saveLayout();
    sync();
    menu();
  }
  function setPass(a, value) {
    pass[a] = value;
    pets[a].setIgnoreMouseEvents(value);
    menu();
  }
  function restore() {
    every((a) => {
      setPass(a, false);
      visible[a] = true;
      pets[a].showInactive();
    });
    reposition();
    menu();
  }
  function options(a) {
    return [
      { label: '開啟工作面板', click: () => open(a) },
      {
        label: '顯示角色',
        type: 'checkbox',
        checked: visible[a],
        click: () => {
          visible[a] = !visible[a];
          if (visible[a]) pets[a].showInactive();
          else pets[a].hide();
          menu();
        },
      },
      { label: '滑鼠穿透', type: 'checkbox', checked: !!pass[a], click: () => setPass(a, !pass[a]) },
      {
        label: '靜音與隱藏氣泡',
        type: 'checkbox',
        checked: !!muted[a],
        click: () => {
          muted[a] = !muted[a];
          if (muted[a] && speaking === a) invalidate();
          saveLayout();
          menu();
          sync();
        },
      },
      {
        label: '置頂',
        type: 'checkbox',
        checked: pets[a].isAlwaysOnTop(),
        click: () => {
          pets[a].setAlwaysOnTop(!pets[a].isAlwaysOnTop());
          menu();
        },
      },
      {
        label: '角色大小',
        submenu: [0.85, 1, 1.25, 1.5].map((s) => ({
          label: Math.round(s * 100) + '%',
          click: () => {
            updateBounds(a, { ...layout[a], width: Math.round(204 * s), height: Math.round(266 * s) });
            saveLayout();
          },
        })),
      },
    ];
  }
  function menu() {
    const m = Menu.buildFromTemplate([
      { label: 'AHC', submenu: options('ahc') },
      { label: 'Hermes', submenu: options('hermes') },
      { type: 'separator' },
      { label: '復原兩個角色', click: restore },
      { label: '勿擾', type: 'checkbox', checked: quiet, click: toggleMute },
      { label: '結束伴桌', click: () => app.quit() },
    ]);
    tray.setContextMenu(m);
    return m;
  }
  function make(role, opts) {
    const w = new BrowserWindow({
      show: false,
      backgroundColor: '#00000000',
      ...opts,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
        devTools: false,
        spellcheck: false,
      },
    });
    roles.set(w.webContents, role);
    if (testing)
      w.webContents.on('console-message', (details) => {
        if (details.level === 'error')
          fs.appendFileSync('.build/window-errors.log', role + ' ' + details.message + '\\n');
      });
    w.webContents.on('did-finish-load', () => {
      petFrames.delete(role);
      if (studio) (role === 'panel' ? agents : [role]).forEach((a) => studio.push(w.webContents, a));
      sync();
    });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.on('close', (e) => {
      if (!exiting) {
        e.preventDefault();
        w.hide();
        if (role === 'panel') invalidate();
        else {
          visible[role] = false;
          menu();
        }
      }
    });
    return w;
  }
  const notify = (a, kind) => {
    if (!panel?.isVisible() || selected !== a) unread[a] = true;
  };
  async function refresh(a, force = false) {
    const s = live[a];
    if (s.busy || locked || exiting) return;
    const pending = s.refresh(force);
    sync();
    await pending;
    sync();
  }
  async function ipc(e, type, data) {
    const role = roles.get(e.sender);
    if (!role || e.senderFrame !== e.sender.mainFrame || locked) return false;
    if (type === 'ready') {
      petFrames.delete(role);
      sync();
      return true;
    }
    if (role !== 'panel') {
      const w = pets[role];
      if (type === 'open') open(role);
      if (type === 'menu') Menu.buildFromTemplate(options(role)).popup({ window: w });
      if (type === 'begin') drag[role] = w.getBounds();
      if (type === 'move' && drag[role] && Number.isFinite(data.x) && Number.isFinite(data.y)) {
        const b = drag[role];
        updateBounds(role, { ...b, x: b.x + data.x, y: b.y + data.y });
      }
      if (type === 'end') {
        delete drag[role];
        saveLayout();
      }
      return true;
    }
    if (type === 'select' && agents.includes(data)) {
      invalidate();
      open(data);
    }
    if (type === 'studio') return studio.open(selected);
    if (type === 'hide') {
      panel.hide();
      invalidate();
    }
    if (type === 'quiet') toggleMute();
    if (type === 'retry' && agents.includes(data)) await refresh(data, true);
    if (type === 'config' && agents.includes(data)) {
      const { readToken, operatorToken, write, ...publicFields } = config(data);
      return publicFields;
    }
    if (type === 'configure') {
      const { agent: a, cfg } = data;
      if (!agents.includes(a) || live[a].busy || live[a].record.pending || a !== selected) return false;
      if (config(a).mode !== 'demo' && live[a].view().active) return false;
      const entry = cfg.mode === 'demo' ? { mode: 'demo' } : cfg;
      const next = build(a, entry, store, notify);
      const db = store.get();
      db.entries = { ...db.entries, [a]: entry };
      store.set(db);
      invalidate();
      live[a].close();
      live[a] = next;
      studio.refresh(a);
      sync();
      await refresh(a, true);
      return true;
    }
    if (type === 'act') {
      const s = live[selected];
      if (data.binding !== s.binding) return false;
      if (config(selected).mode === 'remote') {
        const a = selected,
          v = s.view();
        if (
          confirming ||
          s.busy ||
          !panel.isVisible() ||
          !v.capabilities.includes(data.action) ||
          data.revision !== v.revision ||
          (['approve', 'deny', 'clarify'].includes(data.action)
            ? !v.controls.some((c) => c.id === data.id && c.key === data.key)
            : data.id !== v.id)
        )
          return false;
        confirming = true;
        const tag = audioId;
        try {
          const { response } = await require('electron').dialog.showMessageBox(panel, {
            type: 'question',
            buttons: ['取消', '確定送出'],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
            title: '伴桌 · 確認操作',
            message:
              (a === 'ahc' ? 'AHC' : 'Hermes') +
              ' · ' +
              v.label +
              '\n' +
              data.action +
              ' 會變更遠端工作，可能產生費用。確定繼續？',
            detail: typeof data.text === 'string' ? data.text : '',
          });
          if (
            response !== 1 ||
            locked ||
            exiting ||
            !panel.isVisible() ||
            tag !== audioId ||
            selected !== a ||
            live[a] !== s
          )
            return false;
        } finally {
          confirming = false;
        }
      }
      const ok = await s.act(data);
      sync();
      return ok;
    }
    if (type === 'cancel') invalidate();
    if (type === 'release' && data === selected) voice.release();
    if ((type === 'speak' || type === 'listen') && data === selected) {
      invalidate();
      const tag = audioId;
      try {
        if (type === 'listen') {
          if (!panel.isVisible()) return '';
          const text = await voice.listen(() => {
            if (tag === audioId) {
              listening = data;
              sync();
            }
          });
          return tag === audioId ? text : '';
        }
        const line = live[data].view().lines.findLast((x) => x.kind === 'done' || x.kind === 'working');
        if (!line || quiet || muted[data]) return false;
        speaking = data;
        sync();
        await voice.speak(line.text.slice(0, 4000));
        return true;
      } finally {
        if (tag === audioId) {
          speaking = listening = '';
          sync();
        }
      }
    }
    return true;
  }
  app.on('second-instance', () => {
    if (panel) open(selected);
  });
  app.on('before-quit', () => {
    exiting = true;
    studio?.close();
    voice.cancel();
    globalShortcut.unregisterAll();
    every((a) => live[a]?.close());
    tray?.destroy();
  });
  app
    .whenReady()
    .then(async () => {
      session.defaultSession.setPermissionRequestHandler((w, p, cb) => cb(false));
      session.defaultSession.setPermissionCheckHandler(() => false);
      Menu.setApplicationMenu(null);
      const userData = app.getPath('userData');
      store = database(userData, safeStorage);
      studio = require('./studio.cjs')({
        userData,
        config,
        testing,
        locked: () => locked || exiting,
        notify: (a, push) => {
          for (const [wc, role] of roles)
            if (!wc.isDestroyed() && (role === 'panel' || role === a)) push(wc, a);
          sync();
        },
      });
      every((a) => studio.read(a));
      const prefs = store.get().preferences || {};
      quiet = !!prefs.quiet;
      const area = screen.getPrimaryDisplay().workArea;
      panel = make('panel', {
        width: 460,
        height: Math.min(740, area.height),
        minWidth: 360,
        minHeight: 500,
        frame: false,
        title: '伴桌 · Agent Desktop Companion',
      });
      every((a, i) => {
        muted[a] = !!prefs.muted?.[a];
        visible[a] = true;
        live[a] = build(a, config(a), store, notify);
        layout[a] = clampRect(
          prefs.layout?.[a] || {
            x: area.x + area.width - 440 + 214 * i,
            y: area.y + area.height - 284,
            width: 204,
            height: 266,
          },
          areas()
        );
        pets[a] = make(a, {
          ...layout[a],
          transparent: true,
          alwaysOnTop: true,
          skipTaskbar: true,
          resizable: false,
          frame: false,
          hasShadow: false,
          title: '伴桌 · ' + a,
        });
      });
      ipcMain.handle('adc', async (...args) => {
        try {
          return await ipc(...args);
        } catch {
          return false;
        }
      });
      tray = new Tray(await app.getFileIcon(process.execPath, { size: 'small' }));
      tray.setToolTip('伴桌 · 雙擊開啟工作面板');
      menu();
      tray.on('double-click', () => open(selected));
      if (!testing) globalShortcut.register('CommandOrControl+Alt+Shift+Space', restore);
      const html = path.join(__dirname, '../desktop/index.html');
      await Promise.all([
        panel.loadFile(html),
        ...agents.map((a) => pets[a].loadFile(html, { query: { pet: a } })),
      ]);
      if (!testing) every((a) => pets[a].showInactive());
      if (!testing) open(selected);
      const lock = () => {
        locked = true;
        studio.close();
        panel.hide();
        invalidate();
      };
      const wake = () => {
        locked = false;
        reposition();
        every((a) => refresh(a, true));
        sync();
      };
      powerMonitor.on('lock-screen', lock);
      powerMonitor.on('unlock-screen', wake);
      powerMonitor.on('suspend', () => {
        studio.close();
        panel.hide();
        invalidate();
      });
      powerMonitor.on('resume', () => {
        if (!locked) wake();
      });
      for (const key of ['display-added', 'display-removed', 'display-metrics-changed'])
        screen.on(key, reposition);
      const init = Promise.all(agents.map((a) => refresh(a, true)));
      if (testing) await init;
      sync();
      const timer = setInterval(
        () =>
          every((a) => {
            const s = live[a];
            if (s.adapter instanceof Demo && s.online && !s.adapter.at) return;
            if (!s.adapter.at && s.online && !s.view().active && Date.now() - s.last < 6000) return;
            refresh(a);
          }),
        850
      );
      timer.unref();
      if (testing) {
        const api = { panel, pets, lock, wake, sync, report };
        setTimeout(() => app.exit(1), 45000).unref();
        if (process.argv.includes('--studio-test'))
          await require('../tests/studio.cjs')({ ...api, studio });
        else await require('../tests/desktop.cjs')(api);
        app.quit();
      }
    })
    .catch((e) => {
      if (testing) fs.writeFileSync('.build/desktop-error.txt', String(e.stack));
      else
        require('electron').dialog.showErrorBox(
          '伴桌啟動失敗',
          '請先確認 Windows 可開啟此使用者的加密設定、桌面環境及必要檔案。未重設任何連線。'
        );
      app.exit(1);
    });
}
