const { app, BrowserWindow, ipcMain, shell, dialog, session, desktopCapturer, screen, clipboard } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const safety = require('./pc-agent-safety');
const core = require('../app/core.js');
const backup = require('./update-backup');

// 本机已安装的智能体软件（Windows）。路径可在设置里覆盖，见 config.json。
const DEFAULT_APPS = {
  workbuddy: ['WorkBuddy.exe'],
  dsh: ['DeepSeek Harness.exe', 'dsh.exe'],
  gemini: ['Gemini.exe'],
  antigravity: ['Antigravity.exe']
};

// v0.7.1 改名 AgentParlor：productName 变化会让 Electron 默认 userData 目录跟着变，
// 固定回旧目录「多智能体AI工作台」，保住登录分区/配置/窗口状态不丢（appId 同样保持不变）。
if (app.isPackaged) {
  try { app.setPath('userData', path.join(app.getPath('appData'), '多智能体AI工作台')); } catch { /* 失败则用默认目录 */ }
}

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

// 窗口状态记忆：首次/默认最大化（保留标题栏可还原，非无边框全屏）；之后恢复上次状态
function windowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}
function loadWindowState() {
  try {
    const st = JSON.parse(fs.readFileSync(windowStatePath(), 'utf8'));
    if (st && typeof st === 'object') return st;
  } catch { /* 首次启动无记录 */ }
  return null;
}
function createWindow() {
  const saved = loadWindowState();
  const bounds = saved && saved.bounds &&
    [saved.bounds.x, saved.bounds.y, saved.bounds.width, saved.bounds.height].every(Number.isFinite) &&
    saved.bounds.width >= 800 && saved.bounds.height >= 500 ? saved.bounds : null;
  const win = new BrowserWindow({
    ...(bounds || { width: 1440, height: 900 }),
    minWidth: 1024,
    minHeight: 640,
    title: 'AgentParlor · 多智能体AI工作台',
    icon: path.join(__dirname, '..', 'app', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  });
  // 无记录（首次）或上次是最大化 -> 最大化打开；上次手动还原过则按上次尺寸
  if (!saved || saved.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  let saveTimer = null;
  const saveWindowState = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        fs.mkdirSync(path.dirname(windowStatePath()), { recursive: true });
        fs.writeFileSync(windowStatePath(), JSON.stringify({
          maximized: win.isMaximized(),
          bounds: win.getNormalBounds()
        }));
      } catch { /* 状态保存失败不影响使用 */ }
    }, 300);
  };
  win.on('resize', saveWindowState);
  win.on('move', saveWindowState);
  win.on('maximize', saveWindowState);
  win.on('unmaximize', saveWindowState);
  win.on('close', () => {
    clearTimeout(saveTimer);
    try {
      fs.mkdirSync(path.dirname(windowStatePath()), { recursive: true });
      fs.writeFileSync(windowStatePath(), JSON.stringify({
        maximized: win.isMaximized(),
        bounds: win.getNormalBounds()
      }));
    } catch { /* 同上 */ }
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
    try { guest.setUserAgent(CHROME_UA); } catch { /* guest 尚未就绪时由 session UA 兜底 */ }
    guest.setWindowOpenHandler(({ url }) => {
      // Google 登录等弹窗留在同一 guest/分区，避免登录态落到默认会话或被当成新窗口拦截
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

// 内嵌页 UA 必须与 Electron 内置 Chromium 大版本一致，且不带 Electron 标识。
// 旧版写死 Chrome/131，而 Electron 33 实际为 Chrome/130，UA 与 sec-ch-ua 不一致会被
// Gemini/Google 判为不受支持的浏览器或不安全的登录环境。
const CHROME_MAJOR = String(process.versions.chrome || '130').split('.')[0];
const CHROME_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_MAJOR}.0.0.0 Safari/537.36`;
const CHROME_CLIENT_HINTS = {
  'sec-ch-ua': `"Chromium";v="${CHROME_MAJOR}", "Google Chrome";v="${CHROME_MAJOR}", "Not-A.Brand";v="99"`,
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"Windows"'
};
function configureEmbeddedSession(ses) {
  if (!ses || ses.__agentParlorUaConfigured) return;
  ses.__agentParlorUaConfigured = true;
  try { ses.setUserAgent(CHROME_UA, 'zh-CN,zh;q=0.9,en;q=0.8'); } catch { ses.setUserAgent(CHROME_UA); }
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...(details.requestHeaders || {}) };
    headers['User-Agent'] = CHROME_UA;
    for (const [name, value] of Object.entries(CHROME_CLIENT_HINTS)) headers[name] = value;
    callback({ requestHeaders: headers });
  });
}
app.userAgentFallback = CHROME_UA;
app.on('session-created', configureEmbeddedSession);

app.whenReady().then(() => {
  configureEmbeddedSession(session.defaultSession);
  createWindow();
  setTimeout(() => { checkForUpdates('auto'); }, 8000); // 启动后延迟自动检查一次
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
// v0.7.5 删除账号：只清该账号自己的 persist 分区（登录态/Cookie/缓存），不碰其他账号。
// toolId/account 严格校验，partition 名由主进程拼，界面传不进任意分区。
ipcMain.handle('delete-account-data', async (_e, req) => {
  const toolId = String((req && req.toolId) || '');
  const account = String((req && req.account) || '');
  const safe = /^[A-Za-z0-9\u4e00-\u9fa5][A-Za-z0-9\u4e00-\u9fa5 _.-]{0,79}$/;
  if (!safe.test(toolId) || !safe.test(account) || toolId.includes('..') || account.includes('..')) {
    return { ok: false, error: '账号标识不合法，已拒绝删除' };
  }
  const partition = `persist:${toolId}::${account}`;
  try {
    const ses = session.fromPartition(partition);
    configureEmbeddedSession(ses);
    const cleared = [];
    if (ses.clearStorageData) { await ses.clearStorageData(); cleared.push('storage'); }
    if (ses.clearCache) { await ses.clearCache(); cleared.push('cache'); }
    if (ses.clearAuthCache) { await ses.clearAuthCache(); cleared.push('authCache'); }
    if (ses.flushStorageData) ses.flushStorageData();
    return { ok: true, partition, cleared };
  } catch (err) {
    return { ok: false, error: '删除账号分区数据失败：' + (err && err.message ? err.message : err) };
  }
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

// 项目群：选项目文件夹 / 列目录 / 读项目内文件（路径必须在项目目录内）
ipcMain.handle('pick-directory', async () => {
  const r = await dialog.showOpenDialog({ title: '选择项目文件夹', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  return { ok: true, path: r.filePaths[0] };
});
ipcMain.handle('list-project-dir', (_e, dir) => {
  try {
    const full = path.resolve(String(dir || ''));
    const entries = fs.readdirSync(full, { withFileTypes: true })
      .filter((en) => en.name !== 'node_modules' && en.name !== '.git')
      .slice(0, 300)
      .map((en) => ({ name: en.name, type: en.isDirectory() ? 'dir' : 'file', path: path.join(full, en.name) }))
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
    return { ok: true, path: full, entries };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});
ipcMain.handle('read-project-file', (_e, root, file) => {
  try {
    const rootFull = path.resolve(String(root || ''));
    const fileFull = path.resolve(String(file || ''));
    if (fileFull !== rootFull && !fileFull.startsWith(rootFull + path.sep)) {
      return { ok: false, error: '文件不在项目文件夹内，已拒绝' };
    }
    const stat = fs.statSync(fileFull);
    if (stat.isDirectory()) return { ok: false, error: '这是文件夹' };
    if (stat.size > 512 * 1024) return { ok: false, error: '文件超过 512KB，暂不预览/不进上下文' };
    if (/\.(xlsx|xls|docx|pptx|pdf|png|jpe?g|gif|webp|zip|exe|dll|mp4|mp3)$/i.test(fileFull)) {
      return { ok: false, error: '这个格式暂不支持文本预览/进上下文' };
    }
    const buf = fs.readFileSync(fileFull);
    if (buf.includes(0)) return { ok: false, error: '二进制文件，不读内容' };
    return { ok: true, name: path.basename(fileFull), path: fileFull, content: buf.toString('utf8') };
  } catch (e) {
    return { ok: false, error: e.message };
  }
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
// 联网搜索 AI 工具官网：公开搜索源 HTML 解析（只取 https 结果，不执行远程代码）
ipcMain.handle('search-tools-web', async (_e, query) => {
  const q = String(query || '').trim().slice(0, 80);
  if (!q) return { ok: false, error: '先输入工具名字' };
  const term = q + ' AI 工具 官网';
  const sources = [
    { name: 'duckduckgo', url: 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(term) },
    { name: 'bing', url: 'https://www.bing.com/search?q=' + encodeURIComponent(term) }
  ];
  let lastError = '';
  for (const src of sources) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      let resp;
      try {
        resp = await fetch(src.url, {
          signal: ctrl.signal,
          headers: { 'User-Agent': CHROME_UA, 'Accept-Language': 'zh-CN,zh;q=0.9' }
        });
      } finally { clearTimeout(timer); }
      if (!resp.ok) { lastError = src.name + ' 返回 HTTP ' + resp.status; continue; }
      const html = (await resp.text()).slice(0, 1024 * 1024);
      const results = core.parseSearchResults(html, src.name, q);
      if (results.length) return { ok: true, source: src.name, results };
      lastError = src.name + ' 没搜到相关官网';
    } catch (e) {
      lastError = src.name + (e && e.name === 'AbortError' ? ' 请求超时' : ' 请求失败：' + (e && e.message || e));
    }
  }
  return { ok: false, error: lastError || '联网搜索失败' };
});
// 导出对话 / 附件另存为（完全权限时可存工作区外，路径由用户在弹窗里选）
ipcMain.handle('save-text-file', async (_e, name, content) => {
  const safeName = core.safeFileName(name || '未命名文件.md');
  const ext = (safeName.split('.').pop() || 'md').toLowerCase();
  const r = await dialog.showSaveDialog({
    title: '另存为', defaultPath: safeName,
    filters: [{ name: ext.toUpperCase() + ' 文件', extensions: [ext] }, { name: '所有文件', extensions: ['*'] }]
  });
  if (r.canceled || !r.filePath) return { ok: false };
  fs.writeFileSync(r.filePath, String(content || ''), 'utf8');
  return { ok: true, path: r.filePath };
});
// v0.8.3 工作区：模型生成的附件默认存到 userData/workspace（工作区内修改权限），
// 文件名只取 basename 并清洗，绝不让模型内容决定目录，防路径穿越；重名自动加序号。
function workspaceDir() {
  return path.join(app.getPath('userData'), 'workspace');
}
ipcMain.handle('save-workspace-file', async (_e, name, content) => {
  try {
    const dir = workspaceDir();
    fs.mkdirSync(dir, { recursive: true });
    let safeName = core.safeFileName(path.basename(String(name || '未命名文件.md')));
    let target = path.join(dir, safeName);
    if (fs.existsSync(target)) {
      const dot = safeName.lastIndexOf('.');
      const stem = dot > 0 ? safeName.slice(0, dot) : safeName;
      const ext = dot > 0 ? safeName.slice(dot) : '';
      let i = 1;
      while (fs.existsSync(target) && i < 1000) {
        target = path.join(dir, stem + '-' + i + ext);
        i++;
      }
      safeName = path.basename(target);
    }
    fs.writeFileSync(target, String(content || ''), 'utf8');
    return { ok: true, path: target, name: safeName, dir };
  } catch (e) {
    return { ok: false, error: '保存到工作区失败：' + (e && e.message || e) };
  }
});
ipcMain.handle('workspace-dir', async () => ({ ok: true, dir: workspaceDir() }));


// ---------- v0.6 本机版自动查找 / 通用启动 / CLI ----------
function scanForExe(exeNames, maxDepth) {
  const roots = [
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'),
    process.env.LOCALAPPDATA,
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.APPDATA
  ].filter(Boolean);
  const wanted = new Set((exeNames || []).map((x) => String(x).toLowerCase()));
  if (!wanted.size) return null;
  const queue = roots.map((r) => ({ dir: r, depth: 0 }));
  let visited = 0;
  while (queue.length && visited < 4000) {
    const { dir, depth } = queue.shift();
    visited++;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const en of entries) {
      const full = path.join(dir, en.name);
      if (en.isFile() && wanted.has(en.name.toLowerCase())) return full;
      if (en.isDirectory() && depth < (maxDepth || 3) && !/^(node_modules|cache|Cache|temp|Temp)$/i.test(en.name)) {
        queue.push({ dir: full, depth: depth + 1 });
      }
    }
  }
  return null;
}
function registryFindExe(exeNames) {
  // 查卸载注册表 DisplayIcon / InstallLocation（只读 reg query）
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    const keys = [
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
      'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
      'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
    ];
    let pending = keys.length, found = null;
    const wanted = (exeNames || []).map((x) => String(x).toLowerCase());
    keys.forEach((key) => {
      const child = spawn('reg.exe', ['query', key, '/s', '/v', 'DisplayIcon'], { windowsHide: true });
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      child.on('error', () => { if (--pending === 0) resolve(found); });
      child.on('close', () => {
        if (!found) {
          for (const line of out.split(/\r?\n/)) {
            const m = line.match(/REG_(?:EXPAND_)?SZ\s+(.+)$/i);
            if (!m) continue;
            const candidate = m[1].trim().replace(/,\d+$/, '').replace(/^"|"$/g, '');
            if (wanted.includes(path.basename(candidate).toLowerCase()) && fs.existsSync(candidate)) { found = candidate; break; }
          }
        }
        if (--pending === 0) resolve(found);
      });
    });
  });
}
ipcMain.handle('find-app', async (_e, appId, exeNames) => {
  const cfg = loadConfig();
  const configured = cfg.apps && cfg.apps[appId];
  if (configured && fs.existsSync(configured)) return { ok: true, path: configured, source: '已保存路径' };
  const names = (exeNames && exeNames.length ? exeNames : DEFAULT_APPS[appId]) || [];
  const scanned = scanForExe(names, 3);
  const found = scanned || await registryFindExe(names);
  if (!found) return { ok: false, error: '常见安装目录与注册表里都没找到，请手动选择 exe' };
  cfg.apps = cfg.apps || {}; cfg.apps[appId] = found; saveConfig(cfg);
  return { ok: true, path: found, source: scanned ? '常见安装目录' : '注册表' };
});
ipcMain.handle('launch-path', async (_e, target) => {
  const full = String(target || '').trim();
  if (!full) return { ok: false, error: '没给程序路径' };
  if (!/\.(exe|lnk|bat|cmd)$/i.test(full)) return { ok: false, error: '只启动 exe/lnk/bat/cmd' };
  if (!fs.existsSync(full)) return { ok: false, error: '程序不存在：' + full };
  spawn(full, [], { detached: true, stdio: 'ignore' }).unref();
  return { ok: true, path: full };
});
// CLI 智能体：把提示词经 stdin 发给命令行进程，收 stdout（上限 60 秒/64KB）
ipcMain.handle('run-cli', async (_e, command, prompt) => {
  const cmd = String(command || '').trim();
  if (!cmd) return { ok: false, error: '没填 CLI 命令' };
  if (/[;&|><`$]/.test(cmd)) return { ok: false, error: 'CLI 命令只填程序与固定参数，不要带管道/重定向等符号' };
  const parts = cmd.match(/"[^"]+"|\S+/g).map((x) => x.replace(/^"|"$/g, ''));
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(k)) delete env[k];
  return new Promise((resolve) => {
    let child;
    try { child = spawn(parts[0], parts.slice(1), { env, windowsHide: true, shell: process.platform === 'win32' }); }
    catch (e) { return resolve({ ok: false, error: e.message }); }
    let out = '', err = '', timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { child.kill(); } catch { /* ignore */ } }, 60000);
    child.stdout.on('data', (d) => { out += d; if (out.length > 65536) out = out.slice(0, 65536); });
    child.stderr.on('data', (d) => { err += d; if (err.length > 8192) err = err.slice(0, 8192); });
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, error: '启动 CLI 失败：' + e.message }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0 && !timedOut, output: out.trim(), error: timedOut ? 'CLI 超时（60 秒）已终止' : (err.trim() || (code === 0 ? '' : '退出码 ' + code)) });
    });
    try { child.stdin.write(String(prompt || '')); child.stdin.end(); } catch { /* ignore */ }
  });
});

// ---------- 电脑智能体（v0.5） ----------
// 工具设计借鉴 Windows-MCP（Snapshot/Screenshot/Click/Type/App/PowerShell 分工）
// 与 DesktopCommanderMCP（allowedDirectories + blockedCommands），
// 鼠标键盘不用 nut.js 原生依赖，改 PowerShell 调 user32，避免打包原生模块。
// 安全边界：允许目录与黑名单只存 config、只能用户在界面改，模型无改配置动作；
// 破坏性/最终动作由渲染层弹确认后才调到这里，主进程再做路径与命令校验（双保险）。
function allowedDirs() {
  const cfg = loadConfig();
  const dirs = (cfg.pcAgentAllowedDirs || []).filter((d) => typeof d === 'string' && d.trim());
  return dirs.length ? dirs.map((d) => safety.expandPath(d)) : [os.homedir()];
}
function saveConfig(cfg) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(cfg, null, 2));
}

function pcPerms() {
  return safety.normalizePerms(loadConfig().pcAgentPerms);
}

ipcMain.handle('pc-agent-state', () => ({
  allowedDirs: allowedDirs(),
  perms: pcPerms(),
  home: os.homedir(),
  platform: process.platform
}));
ipcMain.handle('pc-agent-set-perms', (_e, perms) => {
  const cfg = loadConfig();
  cfg.pcAgentPerms = safety.normalizePerms(perms);
  saveConfig(cfg);
  return { ok: true, perms: cfg.pcAgentPerms };
});
ipcMain.handle('pc-agent-set-dirs', (_e, dirs) => {
  const clean = [...new Set((dirs || []).map((d) => safety.expandPath(d)).filter(Boolean))];
  for (const d of clean) {
    try {
      if (!fs.statSync(d).isDirectory()) return { ok: false, error: '不是目录：' + d };
    } catch { return { ok: false, error: '目录不存在：' + d }; }
  }
  if (!clean.length) return { ok: false, error: '至少保留一个允许目录' };
  const cfg = loadConfig();
  cfg.pcAgentAllowedDirs = clean;
  saveConfig(cfg);
  return { ok: true, allowedDirs: clean };
});
ipcMain.handle('pc-agent-pick-dir', async () => {
  const r = await dialog.showOpenDialog({ title: '添加允许目录', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  const dirs = [...new Set([...allowedDirs(), r.filePaths[0]])];
  const cfg = loadConfig();
  cfg.pcAgentAllowedDirs = dirs;
  saveConfig(cfg);
  return { ok: true, allowedDirs: dirs };
});

let pcChild = null; // 正在跑的命令，停止按钮可杀
ipcMain.handle('pc-agent-stop', () => {
  if (pcChild) { try { pcChild.kill(); } catch { /* 已结束 */ } pcChild = null; }
  return { ok: true };
});

function runPowerShell(script, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => { try { child.kill(); } catch { /* ignore */ } }, timeoutMs || 15000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, error: e.message }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, output: out, error: err || (code === 0 ? '' : '退出码 ' + code) });
    });
  });
}

const USER32_PREAMBLE = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class WbInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
"@ | Out-Null
`;

const COMMON_APPS = {
  '记事本': 'notepad.exe', 'notepad': 'notepad.exe',
  '计算器': 'calc.exe', 'calc': 'calc.exe',
  '资源管理器': 'explorer.exe', 'explorer': 'explorer.exe',
  '画图': 'mspaint.exe', 'mspaint': 'mspaint.exe',
  'word': 'winword.exe', 'excel': 'excel.exe', 'powerpoint': 'powerpnt.exe', 'ppt': 'powerpnt.exe',
  'chrome': 'chrome.exe', 'edge': 'msedge.exe',
  'vscode': 'code.exe', 'vs code': 'code.exe'
};

ipcMain.handle('pc-agent-exec', async (_e, req) => {
  const act = req || {};
  const dirs = allowedDirs();
  // 权限强制校验（主进程兜底）：禁止档直接拒绝；确认档必须带渲染层确认标记；
  // 删除与破坏性命令即使用户设自动，effectivePerm 也降为确认（铁律底线）。
  const perm = safety.effectivePerm(act.action, pcPerms(), act);
  if (perm === 'deny') {
    return { ok: false, denied: true, error: '权限设置为「禁止」，已拒绝执行：' + act.action };
  }
  if (perm === 'confirm' && act._confirmed !== true) {
    return { ok: false, needConfirm: true, error: '该操作需要用户确认后才能执行：' + act.action };
  }
  const needPath = (p) => {
    const full = safety.expandPath(p);
    if (!full || !safety.isPathAllowed(full, dirs)) {
      throw new Error('路径不在允许目录内：' + (p || '(空)') + '。允许目录：' + dirs.join('；'));
    }
    return full;
  };
  try {
    switch (act.action) {
      case 'list_dir': {
        const full = needPath(act.path || dirs[0]);
        const entries = fs.readdirSync(full, { withFileTypes: true }).slice(0, 200).map((en) => {
          let size = null;
          try { if (en.isFile()) size = fs.statSync(path.join(full, en.name)).size; } catch { /* ignore */ }
          return { name: en.name, type: en.isDirectory() ? 'dir' : 'file', size };
        });
        return { ok: true, path: full, entries };
      }
      case 'stat': {
        const full = needPath(act.path);
        try {
          const st = fs.statSync(full);
          return { ok: true, path: full, exists: true, isDir: st.isDirectory(), size: st.size };
        } catch { return { ok: true, path: full, exists: false }; }
      }
      case 'read_file': {
        const full = needPath(act.path);
        const st = fs.statSync(full);
        if (st.isDirectory()) return { ok: false, error: '这是目录，用 list_dir 看' };
        if (st.size > 200 * 1024) return { ok: false, error: '文件超过 200KB，不整读；可用 run_command 分段查看' };
        const buf = fs.readFileSync(full);
        if (buf.includes(0)) return { ok: false, error: '二进制文件，不读内容' };
        return { ok: true, path: full, content: buf.toString('utf8') };
      }
      case 'write_file': {
        const full = needPath(act.path);
        const content = String(act.content ?? '');
        if (content.length > 500 * 1024) return { ok: false, error: '内容超过 500KB，拒绝写入' };
        const existed = fs.existsSync(full);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, content, 'utf8');
        return { ok: true, path: full, overwritten: existed, bytes: Buffer.byteLength(content) };
      }
      case 'move_file': {
        const src = needPath(act.from), dest = needPath(act.to);
        if (!fs.existsSync(src)) return { ok: false, error: '源不存在：' + src };
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.renameSync(src, dest);
        return { ok: true, from: src, to: dest };
      }
      case 'delete_file': {
        const full = needPath(act.path);
        if (safety.isAllowedRoot(full, dirs)) return { ok: false, error: '不能删除允许目录本身' };
        if (!fs.existsSync(full)) return { ok: false, error: '不存在：' + full };
        fs.rmSync(full, { recursive: true, force: false });
        return { ok: true, path: full };
      }
      case 'run_command': {
        const cmd = String(act.command || '');
        const check = safety.checkCommand(cmd);
        if (!check.ok) return { ok: false, error: '命令被黑名单拦截（' + check.why + '）：' + cmd };
        const cwd = act.cwd ? needPath(act.cwd) : dirs[0];
        const timeoutMs = Math.min(Math.max(Number(act.timeoutSec) || 30, 1), 120) * 1000;
        // 命令环境不带密钥类变量（借鉴 Open Interpreter 的环境隔离教训）
        const env = { ...process.env };
        for (const k of Object.keys(env)) {
          if (/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(k)) delete env[k];
        }
        const result = await new Promise((resolve) => {
          const child = spawn('powershell.exe',
            ['-NoProfile', '-NonInteractive', '-Command', cmd],
            { cwd, env, windowsHide: true });
          pcChild = child;
          let out = '', err = '', timedOut = false;
          const timer = setTimeout(() => { timedOut = true; try { child.kill(); } catch { /* ignore */ } }, timeoutMs);
          child.stdout.on('data', (d) => { out += d; if (out.length > 64000) out = out.slice(0, 64000); });
          child.stderr.on('data', (d) => { err += d; if (err.length > 64000) err = err.slice(0, 64000); });
          child.on('error', (e) => { clearTimeout(timer); pcChild = null; resolve({ ok: false, error: e.message }); });
          child.on('close', (code) => {
            clearTimeout(timer); pcChild = null;
            resolve({
              ok: code === 0 && !timedOut,
              exitCode: code,
              output: out.slice(0, 8000),
              error: (timedOut ? '超时已终止（上限 ' + timeoutMs / 1000 + ' 秒）。' : '') + err.slice(0, 2000)
            });
          });
        });
        return result;
      }
      case 'launch_app': {
        const target = String(act.target || '').trim();
        if (!target) return { ok: false, error: '没给要启动的软件' };
        const cfg = loadConfig();
        const configured = { workbuddy: cfg.apps?.workbuddy, dsh: cfg.apps?.dsh, antigravity: cfg.apps?.antigravity };
        let exe = configured[target.toLowerCase()] || COMMON_APPS[target.toLowerCase()];
        if (!exe) {
          const full = safety.expandPath(target);
          if (!/\.(exe|lnk)$/i.test(full)) return { ok: false, error: '只启动 exe/lnk 或常用软件名：' + target };
          if (!fs.existsSync(full)) return { ok: false, error: '软件不存在：' + full };
          exe = full;
        }
        spawn(exe, [], { detached: true, stdio: 'ignore' }).unref();
        return { ok: true, launched: exe };
      }
      case 'screenshot': {
        const display = screen.getPrimaryDisplay();
        const physW = Math.round(display.bounds.width * display.scaleFactor);
        const physH = Math.round(display.bounds.height * display.scaleFactor);
        const sources = await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: physW, height: physH }
        });
        const src = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
        if (!src) return { ok: false, error: '截不到屏幕' };
        let img = src.thumbnail;
        if (img.getSize().width > 1280) img = img.resize({ width: 1280 });
        const dir = path.join(app.getPath('userData'), 'pc-agent-screenshots');
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, 'shot-' + Date.now() + '.png');
        fs.writeFileSync(file, img.toPNG());
        const size = img.getSize();
        return {
          ok: true, path: file, dataUrl: img.toDataURL(),
          imageW: size.width, imageH: size.height,
          screenW: physW, screenH: physH, scaleFactor: display.scaleFactor
        };
      }
      case 'mouse_move':
      case 'mouse_click': {
        const display = screen.getPrimaryDisplay();
        const maxW = Math.round(display.bounds.width * display.scaleFactor);
        const maxH = Math.round(display.bounds.height * display.scaleFactor);
        const x = Math.round(Number(act.x)), y = Math.round(Number(act.y));
        if (!safety.validCoord(x, y, maxW, maxH)) return { ok: false, error: '坐标超出主屏范围：' + x + ',' + y };
        let script = USER32_PREAMBLE + `[WbInput]::SetCursorPos(${x}, ${y}) | Out-Null\n`;
        if (act.action === 'mouse_click') {
          const btn = { left: [0x0002, 0x0004], right: [0x0008, 0x0010], middle: [0x0020, 0x0040] }[act.button] || [0x0002, 0x0004];
          const times = act.double ? 2 : 1;
          for (let i = 0; i < times; i++) {
            script += `[WbInput]::mouse_event(${btn[0]},0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [WbInput]::mouse_event(${btn[1]},0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 120\n`;
          }
        }
        const r = await runPowerShell(script);
        return r.ok ? { ok: true, x, y } : { ok: false, error: r.error || '鼠标操作失败' };
      }
      case 'scroll': {
        const display = screen.getPrimaryDisplay();
        const maxW = Math.round(display.bounds.width * display.scaleFactor);
        const maxH = Math.round(display.bounds.height * display.scaleFactor);
        const x = Math.round(Number(act.x)), y = Math.round(Number(act.y));
        if (!safety.validCoord(x, y, maxW, maxH)) return { ok: false, error: '坐标超出主屏范围：' + x + ',' + y };
        const amount = Math.min(Math.max(Math.abs(Number(act.amount) || 3), 1), 20);
        const delta = (act.direction === 'up' ? 120 : -120) * amount;
        const script = USER32_PREAMBLE +
          `[WbInput]::SetCursorPos(${x}, ${y}) | Out-Null; [WbInput]::mouse_event(0x0800,0,0,${delta},[UIntPtr]::Zero)\n`;
        const r = await runPowerShell(script);
        return r.ok ? { ok: true, x, y, direction: act.direction || 'down', amount } : { ok: false, error: r.error || '滚动失败' };
      }
      case 'type_text': {
        const text = String(act.text ?? '');
        if (!text) return { ok: false, error: '没给要输入的文字' };
        if (text.length > 2000) return { ok: false, error: '一次输入上限 2000 字' };
        // SendKeys 打不了中文，统一剪贴板粘贴（借鉴 Windows-MCP Type 的兜底做法），粘完恢复原剪贴板文本
        const prev = clipboard.readText();
        clipboard.writeText(text);
        const script = USER32_PREAMBLE +
          `[WbInput]::keybd_event(0x11,0,0,[UIntPtr]::Zero); [WbInput]::keybd_event(0x56,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [WbInput]::keybd_event(0x56,0,2,[UIntPtr]::Zero); [WbInput]::keybd_event(0x11,0,2,[UIntPtr]::Zero)\n`;
        const r = await runPowerShell(script);
        setTimeout(() => { try { clipboard.writeText(prev); } catch { /* ignore */ } }, 500);
        return r.ok ? { ok: true, chars: text.length } : { ok: false, error: r.error || '输入失败' };
      }
      case 'press_key': {
        const codes = safety.parseKeyCombo(act.keys);
        if (!codes) return { ok: false, error: '不支持的按键组合：' + act.keys + '（用 ctrl+c / enter / alt+tab 这类写法）' };
        let script = USER32_PREAMBLE;
        for (const c of codes) script += `[WbInput]::keybd_event(${c},0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 40\n`;
        for (const c of [...codes].reverse()) script += `[WbInput]::keybd_event(${c},0,2,[UIntPtr]::Zero); Start-Sleep -Milliseconds 40\n`;
        const r = await runPowerShell(script);
        return r.ok ? { ok: true, keys: act.keys } : { ok: false, error: r.error || '按键失败' };
      }
      case 'wait': {
        const sec = Math.min(Math.max(Number(act.seconds) || 2, 0), 30);
        await new Promise((r) => setTimeout(r, sec * 1000));
        return { ok: true, waited: sec };
      }
      default:
        return { ok: false, error: '未知动作：' + act.action };
    }
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// ---------- v0.7.0 自动更新（electron-updater + GitHub Releases） ----------
// 发版资产必须含 latest.yml 与 *.blockmap（见 .github/workflows/build-windows.yml），
// 否则旧版检查不到新版。未签名包更新时 Windows 可能弹 SmartScreen，界面给手动下载兜底。
const UPDATE_FALLBACK_URL = 'https://github.com/salis-zyj/multi-agent-ai-workbench/releases/latest';
let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch { autoUpdater = null; }
function localAppDataDir() {
  if (process.env.LOCALAPPDATA) return process.env.LOCALAPPDATA;
  // appData 是 Roaming，Local 在它旁边
  return path.join(path.dirname(app.getPath('appData')), 'Local');
}
function refreshBackupState() {
  return {
    backups: backup.listBackups(app.getPath('userData'), app.getVersion()),
    cleanupResult: backup.readJson(backup.cleanupResultPath(app.getPath('userData')))
  };
}
let updateState = { status: 'idle', currentVersion: app.getVersion(), packaged: app.isPackaged, fallbackUrl: UPDATE_FALLBACK_URL, backups: [], cleanupResult: null };
// v0.7.2：上次更新时选了「不保留旧版」-> 新版首次启动清理旧版备份/更新缓存/旧安装包残留，
// 只动应用自有目录，软件本体与账号数据（登录分区/配置/密钥）不动，结果存下来给设置页显示。
(function runPendingCleanup() {
  try {
    const userData = app.getPath('userData');
    const pending = backup.readJson(backup.pendingCleanupPath(userData));
    if (pending && pending.keepOld === false && pending.fromVersion && pending.fromVersion !== app.getVersion()) {
      const r = backup.cleanupOldVersions({ userData, cacheDirs: backup.updaterCacheDirs(localAppDataDir()) });
      backup.writeJson(backup.cleanupResultPath(userData), {
        at: new Date().toISOString(),
        fromVersion: pending.fromVersion,
        toVersion: app.getVersion(),
        removed: r.removed,
        freedBytes: r.freedBytes
      });
      fs.rmSync(backup.pendingCleanupPath(userData), { force: true });
    }
    Object.assign(updateState, refreshBackupState());
  } catch { /* 清理失败不阻塞启动，设置页如实显示现有备份 */ }
})();
function sendUpdateState() {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('update-event', updateState);
  }
  return updateState;
}
function setUpdateState(patch) {
  updateState = { ...updateState, ...patch, currentVersion: app.getVersion(), packaged: app.isPackaged, fallbackUrl: UPDATE_FALLBACK_URL };
  return sendUpdateState();
}
function notesToText(notes) {
  if (!notes) return '';
  if (Array.isArray(notes)) {
    return notes.map((n) => {
      if (typeof n === 'string') return n;
      return ((n.version ? 'v' + n.version + '\n' : '') + (n.note || '')).trim();
    }).filter(Boolean).join('\n\n');
  }
  return String(notes);
}
function updateInfo(info) {
  info = info || {};
  return {
    version: info.version || '',
    releaseName: info.releaseName || '',
    releaseNotes: notesToText(info.releaseNotes).slice(0, 20000),
    releaseDate: info.releaseDate || ''
  };
}
if (autoUpdater) {
  autoUpdater.autoDownload = false; // 先给用户看更新内容，同意才下载
  autoUpdater.autoInstallOnAppQuit = false; // v0.7.2：安装前必须弹窗选是否保留旧版，退出时不许静默装掉绕过选择
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.on('checking-for-update', () => setUpdateState({ status: 'checking', error: '' }));
  autoUpdater.on('update-available', (info) => setUpdateState({ status: 'available', ...updateInfo(info), error: '' }));
  autoUpdater.on('update-not-available', (info) => setUpdateState({ status: 'not-available', ...updateInfo(info), error: '' }));
  autoUpdater.on('download-progress', (p) => setUpdateState({
    status: 'downloading',
    percent: Math.round((p && p.percent) || 0),
    transferred: (p && p.transferred) || 0,
    total: (p && p.total) || 0,
    bytesPerSecond: (p && p.bytesPerSecond) || 0
  }));
  autoUpdater.on('update-downloaded', (info) => setUpdateState({ status: 'downloaded', percent: 100, ...updateInfo(info), error: '' }));
  autoUpdater.on('error', (err) => setUpdateState({
    status: 'error',
    error: '更新失败：' + ((err && err.message) || err || '未知错误') +
      '。可点「手动下载」去 GitHub Releases 下最新安装包覆盖安装（数据不丢）。'
  }));
}
async function checkForUpdates(source) {
  if (!autoUpdater) return setUpdateState({ status: 'error', source, error: '更新组件未加载，可点「手动下载」去 GitHub Releases 下最新安装包。' });
  if (!app.isPackaged) {
    if (source === 'auto') return updateState; // 开发模式启动自动检查静默跳过
    return setUpdateState({ status: 'error', source, error: '开发模式不能自动更新，安装正式版后可用；也可手动下载最新安装包。' });
  }
  if (updateState.status === 'checking' || updateState.status === 'downloading') return updateState;
  setUpdateState({ source: source || 'manual' });
  try { await autoUpdater.checkForUpdates(); }
  catch (e) { setUpdateState({ status: 'error', error: '检查更新失败：' + ((e && e.message) || e) + '。可点「手动下载」去 GitHub Releases。' }); }
  return updateState;
}
ipcMain.handle('update-get-state', () => setUpdateState(refreshBackupState()));
ipcMain.handle('update-check', () => checkForUpdates('manual'));
ipcMain.handle('update-download', async () => {
  if (!autoUpdater || !app.isPackaged) return setUpdateState({ status: 'error', error: '当前环境不能自动下载更新，可点「手动下载」。' });
  if (updateState.status !== 'available' && updateState.status !== 'error') return updateState;
  try {
    setUpdateState({ status: 'downloading', percent: 0, error: '' });
    await autoUpdater.downloadUpdate();
  } catch (e) {
    setUpdateState({ status: 'error', error: '下载更新失败：' + ((e && e.message) || e) + '。可点「手动下载」去 GitHub Releases。' });
  }
  return updateState;
});
ipcMain.handle('update-install', async (_e, opts) => {
  if (!autoUpdater || updateState.status !== 'downloaded') {
    return { ok: false, error: '更新还没下载完' };
  }
  // 每次更新安装前必须由用户明确选择是否保留旧版，没选不许装（不静默跳过）。
  if (!opts || typeof opts.keepOld !== 'boolean') {
    return { ok: false, error: '请先选择是否保留旧版（保留可回退 / 不保留则更新后清理）' };
  }
  const userData = app.getPath('userData');
  const fromVersion = app.getVersion();
  const toVersion = updateState.version || '';
  try {
    if (opts.keepOld) {
      setUpdateState({ status: 'backing-up', percent: 0, error: '' });
      const r = await backup.backupCurrentVersion({
        userData,
        version: fromVersion,
        toVersion,
        cacheDirs: backup.updaterCacheDirs(localAppDataDir()),
        onProgress: (pct) => setUpdateState({ status: 'backing-up', percent: pct })
      });
      fs.rmSync(backup.pendingCleanupPath(userData), { force: true });
      setUpdateState({
        status: 'downloaded', percent: 100, ...refreshBackupState(),
        backupNote: r.hasInstaller
          ? '已保留旧版 v' + fromVersion + ' 安装包，更新后可在设置页回退。'
          : '已记录旧版 v' + fromVersion + '（安装包暂未下到，回退时联网下载）。'
      });
    } else {
      // 不保留：先记标记，新版首次启动时清理旧版备份/更新缓存/旧安装包残留。
      backup.writeJson(backup.pendingCleanupPath(userData), {
        keepOld: false, fromVersion, toVersion, at: new Date().toISOString()
      });
      setUpdateState({ backupNote: '已选择不保留旧版：更新完成后自动清理旧版备份与更新缓存（账号数据保留）。' });
    }
  } catch (e) {
    // 备份/标记失败不阻塞更新，但如实告诉用户
    setUpdateState({ status: 'downloaded', percent: 100, backupNote: '旧版处理失败：' + ((e && e.message) || e) + '。仍可继续安装更新。' });
  }
  autoUpdater.quitAndInstall(false, true);
  return { ok: true };
});

// 回退到保留的旧版：本地有安装包直接运行，没有先联网下载；账号数据目录不动。
ipcMain.handle('update-rollback', async (_e, version) => {
  if (!backup.isSafeVersion(version)) return { ok: false, error: '版本号异常' };
  if (version === app.getVersion()) return { ok: false, error: '这就是当前版本，不用回退' };
  try {
    setUpdateState({ status: 'rolling-back', rollbackVersion: version, percent: 0, error: '' });
    const installer = await backup.ensureRollbackInstaller({
      userData: app.getPath('userData'),
      version,
      onProgress: (pct) => setUpdateState({ status: 'rolling-back', rollbackVersion: version, percent: pct })
    });
    setUpdateState({ status: 'idle', ...refreshBackupState(), backupNote: '正在启动 v' + version + ' 安装包覆盖安装，账号数据保留。' });
    spawn(installer, [], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => app.quit(), 800); // 让出文件占用，安装器才能覆盖
    return { ok: true };
  } catch (e) {
    setUpdateState({ status: 'error', error: '回退失败：' + ((e && e.message) || e) });
    return { ok: false, error: String((e && e.message) || e) };
  }
});
