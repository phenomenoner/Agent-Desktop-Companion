const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('adc', {
  appearance: (fn) => ipcRenderer.on('appearance', (_, agent, pack) => fn(agent, pack)),
  view: (fn) => ipcRenderer.on('view', (_, v) => fn(v)),
  call: (type, data) => ipcRenderer.invoke('adc', type, data),
});
