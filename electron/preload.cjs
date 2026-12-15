const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('screenStudio', {
  listSources: () => ipcRenderer.invoke('sources:list'),
  selectSource: (config) => ipcRenderer.invoke('capture:selectSource', config),
  startMouseTracker: (config) => ipcRenderer.invoke('tracker:start', config),
  stopMouseTracker: () => ipcRenderer.invoke('tracker:stop'),
  onMouseEvent: (cb) => {
    const handler = (_event, data) => cb(data);
    ipcRenderer.on('tracker:event', handler);
    return () => ipcRenderer.removeListener('tracker:event', handler);
  },
  saveTempRecording: (payload) => ipcRenderer.invoke('recording:saveTemp', payload),
  pickExportPath: (opts) => ipcRenderer.invoke('export:pickPath', opts),
  startExport: (config) => ipcRenderer.invoke('export:start', config),
  fastMuxExport: (payload) => ipcRenderer.invoke('export:fastMux', payload),
  sendExportFrame: (arrayBuffer) => ipcRenderer.invoke('export:frame', arrayBuffer),
  finishExport: () => ipcRenderer.invoke('export:finish'),
  cancelExport: () => ipcRenderer.invoke('export:cancel'),
  showInFolder: (filePath) => ipcRenderer.invoke('shell:showInFolder', filePath),
  openPath: (filePath) => ipcRenderer.invoke('shell:openPath', filePath),
  onShortcutToggleRecord: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('shortcut:toggleRecord', handler);
    return () => ipcRenderer.removeListener('shortcut:toggleRecord', handler);
  },
  onShortcutTogglePause: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('shortcut:togglePause', handler);
    return () => ipcRenderer.removeListener('shortcut:togglePause', handler);
  },
});
