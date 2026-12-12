const { app, BrowserWindow, ipcMain, shell, dialog, session } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

// 本机已安装的智能体软件（Windows）。路径可在设置里覆盖，见 config.json。
const DEFAULT_APPS = {
  workbuddy: ['WorkBuddy.exe'],
  dsh: ['DeepSeek Harness.exe', 'dsh.exe'],
  gemini: ['Gemini.exe'],
  antigravity: ['Antigravity.exe']
};

function configPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    return { apps: {} };
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    title: '多智能体AI工作台',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  });
  win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  // 内嵌页（每个账号一个分区）的弹窗必须留在同一分区里打开，
  // 否则登录弹窗会落到默认会话，多账号登录态就串了。
  // 注意：<webview> 的 new-window 事件已在 Electron 22 移除，
  // 只能在主进程用 did-attach-webview 给 guest 挂 setWindowOpenHandler。
  win.webContents.on('did-attach-webview', (_event, guest) => {
    guest.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//i.test(url)) guest.loadURL(url);
      return { action: 'deny' };
    });
  });
  return win;
}

// 启动本机软件：优先用用户配置的完整路径，否则按常见安装目录查找。
ipcMain.handle('launch-app', async (_event, appId) => {
  const config = loadConfig();
  const configured = config.apps && config.apps[appId];
  const candidates = [];
  if (configured) candidates.push(configured);
  const roots = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'),
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)']
  ].filter(Boolean);
  for (const exe of DEFAULT_APPS[appId] || []) {
    for (const root of roots) candidates.push(path.join(root, exe));
  }
  const target = candidates.find((p) => {
    try { return fs.existsSync(p); } catch { return false; }
  });
  if (!target) {
    return { ok: false, error: '未找到本机软件，请在设置中指定安装路径' };
  }
  spawn(target, [], { detached: true, stdio: 'ignore' }).unref();
  return { ok: true, path: target };
});

// 让用户选择某个软件的 exe 路径并保存。
ipcMain.handle('pick-app-path', async (_event, appId) => {
  const result = await dialog.showOpenDialog({
    title: '选择软件安装路径',
    filters: [{ name: '程序', extensions: ['exe'] }],
    properties: ['openFile']
  });
  if (result.canceled || !result.filePaths[0]) return { ok: false };
  const config = loadConfig();
  config.apps = config.apps || {};
  config.apps[appId] = result.filePaths[0];
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2));
  return { ok: true, path: result.filePaths[0] };
});

const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
app.userAgentFallback = CHROME_UA;
app.on('session-created', (ses) => { ses.setUserAgent(CHROME_UA); });

app.whenReady().then(() => {
  session.defaultSession.setUserAgent(CHROME_UA);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// 配置读写（API 密钥、本机软件路径，只存本机 userData）
ipcMain.handle('get-config', () => loadConfig());
ipcMain.handle('set-config', (_e, cfg) => {
  const merged = { ...loadConfig(), ...cfg, apps: { ...(loadConfig().apps||{}), ...(cfg.apps||{}) } };
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(merged, null, 2));
  return { ok: true };
});
ipcMain.handle('open-external', (_e, url) => {
  if (!/^https?:\/\//i.test(String(url || ''))) return { ok: false, error: '只打开 http/https 链接' };
  shell.openExternal(url);
  return { ok: true };
});
// 右侧文件预览：选本地文件读文本
ipcMain.handle('open-file-preview', async () => {
  const r = await dialog.showOpenDialog({ title: '选择要预览的文件', properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  const p = r.filePaths[0];
  const stat = fs.statSync(p);
  if (stat.size > 2 * 1024 * 1024) return { ok: true, name: path.basename(p), content: '文件超过 2MB，暂不预览' };
  if (/\.(xlsx|xls|docx|pptx|pdf|png|jpe?g|gif|zip|exe|dll)$/i.test(p)) {
    return { ok: true, name: path.basename(p), content: '这个格式（Excel/Word/PDF/图片等）在桌面版暂不支持内嵌预览，先用文本、Markdown、代码、JSON、CSV 文件。' };
  }
  return { ok: true, name: path.basename(p), content: fs.readFileSync(p, 'utf8') };
});

// 附件进对话：选文本类文件，内容注入上下文（上限 200KB）
ipcMain.handle('pick-attachment', async () => {
  const r = await dialog.showOpenDialog({
    title: '选择附件（文本/Markdown/CSV/JSON/代码）',
    filters: [{ name: '文本文件', extensions: ['txt','md','markdown','csv','json','js','ts','py','java','c','cpp','html','css','xml','yml','yaml','log'] }],
    properties: ['openFile']
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  const p = r.filePaths[0];
  const stat = fs.statSync(p);
  if (stat.size > 200 * 1024) return { ok: false, error: '附件超过 200KB，请选小一点的文件或截取片段' };
  return { ok: true, name: path.basename(p), content: fs.readFileSync(p, 'utf8') };
});
// 导出对话为 Markdown
ipcMain.handle('save-text-file', async (_e, name, content) => {
  const r = await dialog.showSaveDialog({ title: '导出对话', defaultPath: name, filters: [{ name: 'Markdown', extensions: ['md'] }] });
  if (r.canceled || !r.filePath) return { ok: false };
  fs.writeFileSync(r.filePath, String(content || ''), 'utf8');
  return { ok: true, path: r.filePath };
});
