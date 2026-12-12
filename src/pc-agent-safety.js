// 电脑智能体安全校验（纯函数，可单元测试）。
// 借鉴 DesktopCommanderMCP 的 allowedDirectories + blockedCommands 思路，
// 但修正其已知缺陷：模型没有任何改配置的动作，允许目录与黑名单只能由用户在界面里改。
const path = require('path');
const os = require('os');

// 展开 ~ 与 %USERPROFILE% 等环境变量，返回绝对路径。
function expandPath(p) {
  let s = String(p || '').trim();
  if (!s) return '';
  s = s.replace(/%([^%]+)%/g, (m, name) => process.env[name] || process.env[name.toUpperCase()] || m);
  if (s === '~' || s.startsWith('~/') || s.startsWith('~\\')) {
    s = path.join(os.homedir(), s.slice(1).replace(/^[/\\]/, ''));
  }
  return path.resolve(s);
}

// 路径是否在允许目录内（含目录本身）。Windows 大小写不敏感。
function isPathAllowed(target, allowedDirs) {
  const t = expandPath(target);
  if (!t) return false;
  const norm = (x) => (process.platform === 'win32' ? x.toLowerCase() : x);
  const nt = norm(t);
  return (allowedDirs || []).some((dir) => {
    const d = norm(expandPath(dir));
    return nt === d || nt.startsWith(d + path.sep);
  });
}

function isAllowedRoot(target, allowedDirs) {
  const norm = (x) => (process.platform === 'win32' ? x.toLowerCase() : x);
  const t = norm(expandPath(target));
  return (allowedDirs || []).some((dir) => norm(expandPath(dir)) === t);
}

// 明显破坏性命令黑名单（借鉴 Desktop Commander 默认 blockedCommands：
// sudo/shutdown/reboot/format/diskpart/reg/net 等）。这是护栏不是沙盒，
// 真正的边界是执行前用户确认 + 允许目录。
const DANGEROUS_PATTERNS = [
  { re: /\bformat(\.com)?\s+[a-z]:/i, why: '格式化磁盘' },
  { re: /\bdiskpart\b/i, why: '磁盘分区工具' },
  { re: /\bshutdown(\.exe)?\b/i, why: '关机/重启' },
  { re: /\b(Restart|Stop)-Computer\b/i, why: '关机/重启' },
  { re: /\bbcdedit\b/i, why: '修改启动配置' },
  { re: /\bvssadmin\b[^|;]*\bdelete\b/i, why: '删除卷影副本' },
  { re: /\bwbadmin\b[^|;]*\bdelete\b/i, why: '删除备份' },
  { re: /\bcipher(\.exe)?\s+\/w/i, why: '擦除磁盘空闲空间' },
  { re: /\breg(\.exe)?\s+(delete|add)\s+HKLM/i, why: '改系统注册表' },
  { re: /\bnet(\.exe)?\s+user\b/i, why: '改系统账号' },
  { re: /-EncodedCommand\b/i, why: '编码命令（看不清内容）' },
  { re: /\b(Invoke-Expression|iex)\b[^|;]*(https?:|DownloadString|DownloadFile)/i, why: '下载并执行远程代码' },
  // 删除系统目录 / 盘根 / 通配全删
  { re: /\b(Remove-Item|rm|rmdir|rd|del|erase)\b[^|;]*([a-z]:\\(windows|system32|program files|programdata)\b|[a-z]:\\\s*($|[|;])|[a-z]:\\\*)/i, why: '删除系统目录或盘根' },
  { re: /\b(Remove-Item)\b[^|;]*-Recurse[^|;]*\s[a-z]:\\?\s*($|[|;])/i, why: '递归删除盘根' },
  { re: /\b(takeown|icacls)\b[^|;]*([a-z]:\\windows|[a-z]:\\system32)/i, why: '改系统目录权限' },
];

function checkCommand(cmd) {
  const s = String(cmd || '');
  if (!s.trim()) return { ok: false, why: '命令为空' };
  for (const { re, why } of DANGEROUS_PATTERNS) {
    if (re.test(s)) return { ok: false, why };
  }
  return { ok: true };
}

// 按键白名单：修饰键 + 单键，返回虚拟键码数组（PowerShell keybd_event 用）。
const VK = {
  enter: 0x0d, esc: 0x1b, escape: 0x1b, tab: 0x09, space: 0x20,
  backspace: 0x08, delete: 0x2e, insert: 0x2d, home: 0x24, end: 0x23,
  pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  ctrl: 0x11, control: 0x11, alt: 0x12, shift: 0x10, win: 0x5b, meta: 0x5b,
  f1: 0x70, f2: 0x71, f3: 0x72, f4: 0x73, f5: 0x74, f6: 0x75,
  f7: 0x76, f8: 0x77, f9: 0x78, f10: 0x79, f11: 0x7a, f12: 0x7b,
};
function parseKeyCombo(combo) {
  const parts = String(combo || '').toLowerCase().split('+').map((s) => s.trim()).filter(Boolean);
  if (!parts.length || parts.length > 4) return null;
  const codes = [];
  for (const part of parts) {
    if (VK[part] !== undefined) codes.push(VK[part]);
    else if (/^[a-z0-9]$/.test(part)) codes.push(part.toUpperCase().charCodeAt(0));
    else return null;
  }
  return codes;
}

function validCoord(x, y, maxW, maxH) {
  return Number.isFinite(x) && Number.isFinite(y) &&
    x >= 0 && y >= 0 && x <= maxW && y <= maxH;
}

module.exports = { expandPath, isPathAllowed, isAllowedRoot, checkCommand, parseKeyCombo, validCoord, DANGEROUS_PATTERNS };

// ---------- 权限设置（用户可调三档，铁律底线不可调） ----------
// 类别：read 读文件 / write 写文件 / delete 删除 / command 执行命令 /
//       launch 启动软件 / screenshot 截图 / input 鼠标键盘
// 三档：auto 自动执行 / confirm 每次确认 / deny 禁止
const PERM_CATEGORIES = ['read', 'write', 'delete', 'command', 'launch', 'screenshot', 'input'];
// 视觉优先：命令执行默认禁止（用户可在权限面板改开）；文件读写默认每次确认；截图自动。
const DEFAULT_PERMS = {
  read: 'confirm', write: 'confirm', delete: 'confirm', command: 'deny',
  launch: 'confirm', screenshot: 'auto', input: 'confirm'
};
const ACTION_CATEGORY = {
  list_dir: 'read', read_file: 'read', stat: 'read',
  write_file: 'write', move_file: 'write',
  delete_file: 'delete',
  run_command: 'command',
  launch_app: 'launch',
  screenshot: 'screenshot',
  mouse_move: 'input', mouse_click: 'input', type_text: 'input', press_key: 'input', scroll: 'input',
  wait: null
};
function normalizePerms(perms) {
  const out = { ...DEFAULT_PERMS };
  for (const cat of PERM_CATEGORIES) {
    if (perms && ['auto', 'confirm', 'deny'].includes(perms[cat])) out[cat] = perms[cat];
  }
  return out;
}
// 破坏性命令识别（黑名单之外的删除/覆盖类）：即使用户把命令设为自动，也至少确认一次。
const RISKY_COMMAND_RE = /\b(Remove-Item|rm|rmdir|rd|del|erase|format|shutdown|Restart-Computer|Stop-Computer|Clear-Content|Set-Content|Out-File|Move-Item|Rename-Item|Copy-Item)\b|>\s*[^>]|>>/i;
function isRiskyCommand(cmd) { return RISKY_COMMAND_RE.test(String(cmd || '')); }

// 生效权限：删除设自动仍降为确认（铁律底线）；破坏性命令同理。
function effectivePerm(action, perms, act) {
  const cat = ACTION_CATEGORY[action];
  if (!cat) return 'auto'; // wait 等无害动作
  const perm = normalizePerms(perms)[cat];
  if (perm === 'deny') return 'deny';
  if (cat === 'delete' && perm === 'auto') return 'confirm';
  if (action === 'run_command' && perm === 'auto' && isRiskyCommand(act && act.command)) return 'confirm';
  return perm;
}

module.exports.PERM_CATEGORIES = PERM_CATEGORIES;
module.exports.DEFAULT_PERMS = DEFAULT_PERMS;
module.exports.ACTION_CATEGORY = ACTION_CATEGORY;
module.exports.normalizePerms = normalizePerms;
module.exports.isRiskyCommand = isRiskyCommand;
module.exports.effectivePerm = effectivePerm;
