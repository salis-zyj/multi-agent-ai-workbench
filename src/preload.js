const { contextBridge, ipcRenderer } = require('electron');

// 桌面版桥：网页界面通过 window.workbench 调用本机能力。
// 网页 Demo 里没有这个对象时，界面会降级为提示，不报错。
contextBridge.exposeInMainWorld('workbench', {
  isDesktop: true,
  launchApp: (appId) => ipcRenderer.invoke('launch-app', appId),
  pickAppPath: (appId) => ipcRenderer.invoke('pick-app-path', appId)
});
