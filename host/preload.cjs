const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('adc', {
  view: (fn) => ipcRenderer.on('view', (_, v) => fn(v)),
  call: (type, data) => ipcRenderer.invoke('adc', type, data),
});
