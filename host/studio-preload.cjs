'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studio', {
  call: (type, data) => ipcRenderer.invoke('studio', type, data),
  suggest: (fn) => ipcRenderer.on('suggest-target', (_, a) => fn(a)),
  frame: (fn) => ipcRenderer.on('generated', (_, i, src) => fn(i, src)),
});
