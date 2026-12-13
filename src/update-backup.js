// v0.7.2 更新保留旧版/回退：旧版安装包备份、回退、更新后清理的纯逻辑与文件操作。
// 只动应用自有目录：userData/backups、userData 下的更新标记文件、
// electron-updater 缓存目录（*-updater）。账号数据（登录分区/配置/密钥）一律不碰。
const fs = require('fs');
const path = require('path');
const https = require('https');

const REPO = 'salis-zyj/multi-agent-ai-workbench';
const MAX_KEEP_BACKUPS = 2; // 保留最近 1-2 个旧版
const MAX_INSTALLER_BYTES = 400 * 1024 * 1024;

function isSafeVersion(v) {
  return /^\d+\.\d+\.\d+$/.test(String(v || ''));
}
function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}
// 各版本安装包文件名：v0.7.1 起 AgentParlor-Setup，之前 MultiAgentAIWorkbench-Setup。
// 两个名字都试，顺序按版本新旧排。
function installerNames(version) {
  const agent = `AgentParlor-Setup-${version}.exe`;
  const legacy = `MultiAgentAIWorkbench-Setup-${version}.exe`;
  return compareVersions(version, '0.7.1') >= 0 ? [agent, legacy] : [legacy, agent];
}
function releaseUrls(version) {
  return installerNames(version).map(
    (name) => `https://github.com/${REPO}/releases/download/v${version}/${name}`
  );
}
function backupsDir(userData) {
  return path.join(userData, 'backups');
}
function backupDir(userData, version) {
  return path.join(backupsDir(userData), version);
}
function pendingCleanupPath(userData) {
  return path.join(userData, 'update-pending-cleanup.json');
}
function cleanupResultPath(userData) {
  return path.join(userData, 'update-cleanup-result.json');
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}
function dirSize(dir) {
  let total = 0;
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      try { total += e.isDirectory() ? dirSize(p) : fs.statSync(p).size; } catch { /* 跳过 */ }
    }
  } catch { /* 目录不存在 */ }
  return total;
}
function looksLikeInstaller(file) {
  try {
    const st = fs.statSync(file);
    if (st.size < 1024 * 1024) return false;
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(2);
    fs.readSync(fd, buf, 0, 2, 0);
    fs.closeSync(fd);
    return buf[0] === 0x4d && buf[1] === 0x5a; // MZ 头
  } catch { return false; }
}

// 列出可回退的旧版备份（新到旧）。只认 backups/<版本号>/meta.json，
// 安装包在不在以实际文件为准，不信 meta 里写的。
function listBackups(userData, currentVersion) {
  const root = backupsDir(userData);
  let names = [];
  try { names = fs.readdirSync(root); } catch { return []; }
  const out = [];
  for (const name of names) {
    if (!isSafeVersion(name)) continue;
    const dir = path.join(root, name);
    const meta = readJson(path.join(dir, 'meta.json')) || {};
    let installer = '';
    for (const n of installerNames(name)) {
      const p = path.join(dir, n);
      if (looksLikeInstaller(p)) { installer = p; break; }
    }
    out.push({
      version: name,
      hasInstaller: !!installer,
      installerName: installer ? path.basename(installer) : '',
      size: installer ? fs.statSync(installer).size : 0,
      createdAt: meta.createdAt || '',
      fromVersion: meta.fromVersion || '',
      toVersion: meta.toVersion || '',
      downloadUrl: releaseUrls(name)[0],
      isCurrent: name === currentVersion
    });
  }
  return out.sort((a, b) => compareVersions(b.version, a.version));
}

// 只留最近 MAX_KEEP_BACKUPS 个，其余删掉。返回删掉的版本号。
function pruneBackups(userData, currentVersion) {
  const all = listBackups(userData, currentVersion);
  const removed = [];
  for (const b of all.slice(MAX_KEEP_BACKUPS)) {
    try {
      fs.rmSync(backupDir(userData, b.version), { recursive: true, force: true });
      removed.push(b.version);
    } catch { /* 删不掉不阻塞更新 */ }
  }
  return removed;
}

// electron-updater 缓存目录候选（Windows：%LOCALAPPDATA%\<name>-updater）。
function updaterCacheDirs(localAppData) {
  if (!localAppData) return [];
  return ['AgentParlor-updater', 'multi-agent-ai-workbench-updater', '多智能体AI工作台-updater']
    .map((n) => path.join(localAppData, n));
}
// 在更新缓存里找某个版本的现成安装包（浅层递归，防深遍历）。
function findCachedInstaller(cacheDirs, version) {
  const wanted = new Set(installerNames(version));
  const walk = (dir, depth) => {
    if (depth > 3) return '';
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return ''; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isFile() && wanted.has(e.name) && looksLikeInstaller(p)) return p;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        const hit = walk(path.join(dir, e.name), depth + 1);
        if (hit) return hit;
      }
    }
    return '';
  };
  for (const dir of cacheDirs || []) {
    const hit = walk(dir, 0);
    if (hit) return hit;
  }
  return '';
}

// 从 GitHub Release 下载安装包（跟随重定向，只允许 https）。
// onProgress(percent) 可选。失败抛错，半成品文件清掉。
function downloadInstaller(url, dest, onProgress, redirectsLeft) {
  const left = redirectsLeft == null ? 5 : redirectsLeft;
  return new Promise((resolve, reject) => {
    if (!/^https:\/\//i.test(url)) return reject(new Error('只允许 https 下载'));
    const req = https.get(url, { headers: { 'User-Agent': 'AgentParlor-Updater' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (left <= 0) return reject(new Error('重定向次数过多'));
        return resolve(downloadInstaller(res.headers.location, dest, onProgress, left - 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error('下载失败 HTTP ' + res.statusCode));
      }
      const total = Number(res.headers['content-length']) || 0;
      if (total > MAX_INSTALLER_BYTES) {
        res.resume();
        return reject(new Error('安装包异常过大，已中止'));
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const tmp = dest + '.part';
      const out = fs.createWriteStream(tmp);
      let got = 0;
      res.on('data', (chunk) => {
        got += chunk.length;
        if (got > MAX_INSTALLER_BYTES) {
          req.destroy(new Error('安装包异常过大，已中止'));
          return;
        }
        if (onProgress && total) onProgress(Math.min(99, Math.round((got / total) * 100)));
      });
      res.pipe(out);
      out.on('finish', () => {
        out.close(() => {
          try {
            if (!looksLikeInstaller(tmp)) throw new Error('下载到的不是有效安装包');
            fs.renameSync(tmp, dest);
            resolve(dest);
          } catch (e) {
            try { fs.rmSync(tmp, { force: true }); } catch { /* 忽略 */ }
            reject(e);
          }
        });
      });
      out.on('error', reject);
    });
    req.setTimeout(120000, () => req.destroy(new Error('下载超时')));
    req.on('error', (e) => {
      try { fs.rmSync(dest + '.part', { force: true }); } catch { /* 忽略 */ }
      reject(e);
    });
  });
}

// 备份当前（旧）版本：先找本地更新缓存里的现成包，没有就去 GitHub Release 下；
// 都拿不到也不阻塞更新——记下版本与下载链接，回退时再联网下载。
async function backupCurrentVersion(opts) {
  const { userData, version, toVersion, cacheDirs, onProgress } = opts;
  if (!isSafeVersion(version)) throw new Error('版本号异常：' + version);
  const dir = backupDir(userData, version);
  fs.mkdirSync(dir, { recursive: true });
  const meta = {
    version,
    fromVersion: version,
    toVersion: toVersion || '',
    createdAt: new Date().toISOString(),
    downloadUrls: releaseUrls(version),
    hasInstaller: false,
    source: ''
  };
  const existing = listBackups(userData, version).find((b) => b.version === version && b.hasInstaller);
  if (existing) {
    meta.hasInstaller = true;
    meta.source = 'existing';
    meta.installerName = existing.installerName;
  } else {
    const cached = findCachedInstaller(cacheDirs, version);
    if (cached) {
      const dest = path.join(dir, path.basename(cached));
      fs.copyFileSync(cached, dest);
      meta.hasInstaller = looksLikeInstaller(dest);
      meta.source = meta.hasInstaller ? 'cache' : '';
      meta.installerName = path.basename(dest);
    }
    if (!meta.hasInstaller) {
      for (const url of releaseUrls(version)) {
        const dest = path.join(dir, path.basename(new URL(url).pathname));
        try {
          await downloadInstaller(url, dest, onProgress);
          meta.hasInstaller = true;
          meta.source = 'download';
          meta.installerName = path.basename(dest);
          break;
        } catch { /* 换下一个文件名再试，都失败就只记链接 */ }
      }
    }
  }
  writeJson(path.join(dir, 'meta.json'), meta);
  const pruned = pruneBackups(userData, version);
  return { ...meta, pruned };
}

// 回退前确保旧安装包在本地：有就直接给路径，没有就联网下载到备份目录。
async function ensureRollbackInstaller(opts) {
  const { userData, version, onProgress } = opts;
  if (!isSafeVersion(version)) throw new Error('版本号异常：' + version);
  const dir = backupDir(userData, version);
  for (const n of installerNames(version)) {
    const p = path.join(dir, n);
    if (looksLikeInstaller(p)) return p;
  }
  fs.mkdirSync(dir, { recursive: true });
  let lastErr = null;
  for (const url of releaseUrls(version)) {
    const dest = path.join(dir, path.basename(new URL(url).pathname));
    try {
      await downloadInstaller(url, dest, onProgress);
      const meta = readJson(path.join(dir, 'meta.json')) || { version, createdAt: new Date().toISOString() };
      meta.hasInstaller = true;
      meta.source = 'download';
      meta.installerName = path.basename(dest);
      meta.downloadUrls = releaseUrls(version);
      writeJson(path.join(dir, 'meta.json'), meta);
      return dest;
    } catch (e) { lastErr = e; }
  }
  throw new Error('旧版安装包下载失败：' + ((lastErr && lastErr.message) || lastErr || '未知错误') +
    '。可手动去 GitHub Releases 下 v' + version + ' 覆盖安装（账号数据不丢）。');
}

// 不保留旧版：更新完成后清理旧版备份、更新缓存、旧安装包残留。
// 只删应用自有目录，软件本体与账号数据（登录分区/配置/密钥）不动。
function cleanupOldVersions(opts) {
  const { userData, cacheDirs } = opts;
  const removed = [];
  let freedBytes = 0;
  const targets = [
    { label: '旧版备份', dir: backupsDir(userData) },
    ...(cacheDirs || []).map((dir) => ({ label: '更新缓存', dir }))
  ];
  for (const t of targets) {
    try {
      if (!fs.existsSync(t.dir)) continue;
      freedBytes += dirSize(t.dir);
      fs.rmSync(t.dir, { recursive: true, force: true });
      removed.push(t.label + '：' + t.dir);
    } catch { /* 占用删不掉就如实少报，不假装清完 */ }
  }
  // userData 根目录下的旧安装包残留（只删 AgentParlor/MultiAgent 的 Setup exe 与 blockmap）
  try {
    for (const name of fs.readdirSync(userData)) {
      if (/^(AgentParlor|MultiAgentAIWorkbench)-Setup-.*\.(exe|blockmap)$/i.test(name)) {
        const p = path.join(userData, name);
        try {
          freedBytes += fs.statSync(p).size;
          fs.rmSync(p, { force: true });
          removed.push('旧安装包残留：' + p);
        } catch { /* 忽略 */ }
      }
    }
  } catch { /* userData 读不了就跳过 */ }
  return { removed, freedBytes };
}

module.exports = {
  MAX_KEEP_BACKUPS,
  isSafeVersion,
  compareVersions,
  installerNames,
  releaseUrls,
  backupsDir,
  backupDir,
  pendingCleanupPath,
  cleanupResultPath,
  readJson,
  writeJson,
  listBackups,
  pruneBackups,
  updaterCacheDirs,
  findCachedInstaller,
  downloadInstaller,
  backupCurrentVersion,
  ensureRollbackInstaller,
  cleanupOldVersions
};
