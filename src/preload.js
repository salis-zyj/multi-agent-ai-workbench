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
  pickDirectory: () => ipcRenderer.invoke('pick-directory'),
  listProjectDir: (dir) => ipcRenderer.invoke('list-project-dir', dir),
  readProjectFile: (root, file) => ipcRenderer.invoke('read-project-file', root, file),
  findApp: (appId, exeNames) => ipcRenderer.invoke('find-app', appId, exeNames),
  launchPath: (target) => ipcRenderer.invoke('launch-path', target),
  deleteAccountData: (toolId, account) => ipcRenderer.invoke('delete-account-data', { toolId, account }),
  searchToolsWeb: (query) => ipcRenderer.invoke('search-tools-web', query),
  runCli: (command, prompt) => ipcRenderer.invoke('run-cli', command, prompt),
  saveTextFile: (name, content) => ipcRenderer.invoke('save-text-file', name, content),
  saveWorkspaceFile: (name, content) => ipcRenderer.invoke('save-workspace-file', name, content),
  workspaceDir: () => ipcRenderer.invoke('workspace-dir'),
  // 电脑智能体（v0.5）
  pcAgentState: () => ipcRenderer.invoke('pc-agent-state'),
  pcAgentSetDirs: (dirs) => ipcRenderer.invoke('pc-agent-set-dirs', dirs),
  pcAgentPickDir: () => ipcRenderer.invoke('pc-agent-pick-dir'),
  pcAgentSetPerms: (perms) => ipcRenderer.invoke('pc-agent-set-perms', perms),
  pcAgentExec: (act) => ipcRenderer.invoke('pc-agent-exec', act),
  pcAgentStop: () => ipcRenderer.invoke('pc-agent-stop'),
  // 自动更新（v0.7.0）
  updateGetState: () => ipcRenderer.invoke('update-get-state'),
  updateCheck: () => ipcRenderer.invoke('update-check'),
  updateDownload: () => ipcRenderer.invoke('update-download'),
  updateInstall: (keepOld) => ipcRenderer.invoke('update-install', { keepOld: !!keepOld }),
  updateRollback: (version) => ipcRenderer.invoke('update-rollback', version),
  onUpdateEvent: (cb) => { const fn = (_e, st) => cb(st); ipcRenderer.on('update-event', fn); return () => ipcRenderer.removeListener('update-event', fn); }
});
