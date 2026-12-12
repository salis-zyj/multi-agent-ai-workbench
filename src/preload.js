const { contextBridge, ipcRenderer } = require('electron');

// 桌面版桥：界面通过 window.workbench 调用本机能力。
contextBridge.exposeInMainWorld('workbench', {
  isDesktop: true,
  launchApp: (appId) => ipcRenderer.invoke('launch-app', appId),
  pickAppPath: (appId) => ipcRenderer.invoke('pick-app-path', appId),
  getConfig: () => ipcRenderer.invoke('get-config'),
  setConfig: (cfg) => ipcRenderer.invoke('set-config', cfg),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openFilePreview: () => ipcRenderer.invoke('open-file-preview'),
  pickAttachment: () => ipcRenderer.invoke('pick-attachment'),
  saveTextFile: (name, content) => ipcRenderer.invoke('save-text-file', name, content)
});
