// v0.6 纯逻辑单元验证：node tests/v060.test.js
const assert = require('assert');
const core = require('../app/core.js');

// 工具目录：国内/国外过滤 + 搜索 + 已添加标注
assert.ok(core.filterCatalog(core.TOOL_CATALOG, '', 'cn', []).every(t => t.region === 'cn'));
assert.ok(core.filterCatalog(core.TOOL_CATALOG, '', 'global', []).every(t => t.region === 'global'));
assert.strictEqual(core.filterCatalog(core.TOOL_CATALOG, 'kimi', 'all', [])[0].name, 'Kimi API');
assert.strictEqual(core.filterCatalog(core.TOOL_CATALOG, '', 'all', ['kimi']).find(t => t.id === 'kimi').added, true);
assert.strictEqual(core.filterCatalog(core.TOOL_CATALOG, '不存在的工具xyz', 'all', []).length, 0);

// 自定义工具规范化（网页补 https / CLI / 客户端 / 无名拒绝）
assert.strictEqual(core.normalizeCustomTool({ name: 'X', type: 'web', url: 'example.com' }).url, 'https://example.com');
assert.strictEqual(core.normalizeCustomTool({ name: 'Y', type: 'cli', cliCommand: 'gemini' }).type, 'cli');
assert.strictEqual(core.normalizeCustomTool({ name: 'Z', type: 'client', path: 'D:\\Apps\\z.exe' }).exeNames[0], 'z.exe');
assert.strictEqual(core.normalizeCustomTool({ name: ' ' }), null);

// 群内命名 + 主智能体排序（主最后汇总）+ @ 按群内名命中
const members = [
  { tool: 'dsh', account: '账号1', name: 'DSH / DeepSeek', displayName: '文案手', providerId: 'deepseek' },
  { tool: 'gemini', account: '账号1', name: 'Gemini', displayName: '调度员', providerId: 'gemini', isMain: true },
  { tool: 'muse', account: '账号1', name: 'Muse' }
];
assert.strictEqual(core.memberDisplayName(members[0]), '文案手');
assert.strictEqual(core.memberOriginLabel(members[0]), 'DSH / DeepSeek · 账号1');
assert.strictEqual(core.pickMainMember(members).displayName, '调度员');
const ordered = core.orderTargets(members, []);
assert.strictEqual(ordered.mainSummarizes, true);
assert.strictEqual(core.memberDisplayName(ordered.targets[ordered.targets.length - 1]), '调度员');
const mentioned = core.findMentionedMembers(members, '@文案手 写个标题');
assert.deepStrictEqual(mentioned, ['dsh::账号1']);
const onlyMain = core.orderTargets(members, core.findMentionedMembers(members, '@调度员 汇总一下'));
assert.strictEqual(onlyMain.mainSummarizes, false);
assert.strictEqual(onlyMain.targets.length, 1);

// 对话搜索
const msgs = [
  { who: '我', text: '帮我写运营周报' },
  { who: '文案手', text: '周报结构如下' },
  { who: '调度员', text: '无关内容' }
];
assert.strictEqual(core.searchMessages(msgs, '周报').length, 2);
assert.strictEqual(core.searchMessages(msgs, '文案手')[0].index, 1);
assert.strictEqual(core.searchMessages(msgs, '').length, 0);
assert.strictEqual(core.searchMessages(msgs, '不存在').length, 0);

// 语言：显式选择优先，否则按系统语言
assert.strictEqual(core.normalizeLang('en', 'zh-CN'), 'en');
assert.strictEqual(core.normalizeLang('', 'zh-CN'), 'zh');
assert.strictEqual(core.normalizeLang('', 'en-US'), 'en');
assert.strictEqual(core.t('en', 'home'), 'Home');
assert.strictEqual(core.t('zh', 'tools'), '本机');

// v0.6.4 登录页判断 + 状态聚合（判断不了不冒充已登录）
assert.strictEqual(core.detectLoginPage('https://accounts.google.com/signin/v2',''), true);
assert.strictEqual(core.detectLoginPage('https://muse.ai/login',''), true);
assert.strictEqual(core.detectLoginPage('https://gemini.google.com/app','Gemini'), false);
assert.strictEqual(core.detectLoginPage('https://chat.deepseek.com/','DeepSeek'), false);
assert.strictEqual(core.detectLoginPage('about:blank',''), false);
assert.strictEqual(core.aggregateWebState(['open','loading']), 'loading');
assert.strictEqual(core.aggregateWebState(['idle','login','open']), 'login');
assert.strictEqual(core.aggregateWebState(['error','idle']), 'error');
assert.strictEqual(core.aggregateWebState([]), 'idle');

// v0.6.4 联网搜索解析：只取 https、去重域名、过滤无关/搜索站/内网
const ddgHtml = '<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.kimi.com%2F&rut=x">Kimi AI 助手</a>'
  + '<a class="result__snippet">月之暗面 Kimi 智能助手官网</a>'
  + '<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.kimi.com%2Fchat">Kimi 重复域名</a>'
  + '<a class="result__a" href="http://insecure.example.com">Kimi http 不安全</a>'
  + '<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2F192.168.1.1%2Fadmin">Kimi 内网</a>'
  + '<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fweather">天气预报</a>';
const ddgRes = core.parseSearchResults(ddgHtml, 'duckduckgo', 'Kimi');
assert.strictEqual(ddgRes.length, 1);
assert.strictEqual(ddgRes[0].url, 'https://www.kimi.com');
assert.strictEqual(ddgRes[0].host, 'kimi.com');
const bingHtml = '<li class="b_algo"><h2><a href="https://www.doubao.com/chat">豆包 AI</a></h2><p>字节跳动豆包智能助手</p></li>';
const bingRes = core.parseSearchResults(bingHtml, 'bing', '豆包');
assert.strictEqual(bingRes.length, 1);
assert.strictEqual(bingRes[0].host, 'doubao.com');
assert.strictEqual(core.cleanSearchUrl('javascript:alert(1)'), '');
assert.strictEqual(core.cleanSearchUrl('https://localhost:3000'), '');

// v0.7.0 自动更新配置回归：publish 指向 GitHub、依赖齐全、工作流附 latest.yml/blockmap
const fs = require('fs');
const path = require('path');
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
assert.strictEqual(pkg.version, '0.8.4');
assert.ok(pkg.dependencies && pkg.dependencies['electron-updater'], '缺 electron-updater 依赖');
assert.deepStrictEqual(pkg.build.publish, [{ provider: 'github', owner: 'salis-zyj', repo: 'multi-agent-ai-workbench', releaseType: 'release' }]);
const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'build-windows.yml'), 'utf8');
assert.ok(wf.includes('dist/latest.yml') && wf.includes('dist/*.blockmap'), '工作流未上传 latest.yml/blockmap');
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
for (const id of ['btnCheckUpdate', 'btnDownloadUpdate', 'btnInstallUpdate', 'btnChangelog', 'updateDlg', 'changelogDlg', 'updateNotes', 'updateDlgNotes']) {
  assert.ok(html.includes('id="' + id + '"'), '缺更新 UI: ' + id);
}
assert.ok(html.includes("version:'0.8.4'"), '更新日志缺当前版本条目');
// v0.7.1 品牌：AgentParlor、appId 不变保更新/数据、图标配置齐全
assert.strictEqual(pkg.build.productName, 'AgentParlor');
assert.strictEqual(pkg.build.appId, 'com.saliszyj.multiagent.workbench');
assert.ok(pkg.build.win.artifactName.startsWith('AgentParlor-Setup-'));
assert.strictEqual(pkg.build.win.icon, 'build/icon.ico');
assert.strictEqual(pkg.build.nsis.installerIcon, 'build/icon.ico');
assert.strictEqual(pkg.build.nsis.uninstallerIcon, 'build/icon.ico');
assert.ok(fs.existsSync(path.join(__dirname,'..','build/icon.png')) && fs.existsSync(path.join(__dirname,'..','build/icon.ico')),'图标文件缺失');
// 图标可由文本源重建（连接器推不了二进制）：SVG 源 + 生成脚本 + predist 自动生成
assert.ok(fs.existsSync(path.join(__dirname,'..','build/icon.svg')), '缺图标 SVG 源');
assert.ok(fs.existsSync(path.join(__dirname,'..','scripts/generate-icon.js')), '缺图标生成脚本');
assert.ok(pkg.devDependencies && pkg.devDependencies.sharp, '缺 sharp 依赖');
assert.strictEqual(pkg.scripts.icon, 'node scripts/generate-icon.js');
assert.ok(pkg.scripts.predist && pkg.scripts.predist.includes('icon'), 'dist 前未自动生成图标');
const { buildIco, ICO_SIZES } = require('../scripts/generate-icon.js');
assert.deepStrictEqual(ICO_SIZES, [16,24,32,48,64,128,256]);
const fakeIco = buildIco(ICO_SIZES.map(size => ({ size, data: Buffer.from([0x89,0x50,0x4e,0x47]) })));
assert.strictEqual(fakeIco.readUInt16LE(2), 1, 'ICO 类型应为 1');
assert.strictEqual(fakeIco.readUInt16LE(4), 7, 'ICO 应含 7 档尺寸');
assert.strictEqual(fakeIco.readUInt8(6), 16, 'ICO 首档应为 16');
assert.strictEqual(fakeIco.readUInt8(6 + 6*16), 0, 'ICO 256 档应编码为 0');
// 生成产物尺寸：PNG 头宽高 512、ICO 含 7 档
const iconPng = fs.readFileSync(path.join(__dirname,'..','build/icon.png'));
assert.strictEqual(iconPng.readUInt32BE(16), 512); assert.strictEqual(iconPng.readUInt32BE(20), 512);
const iconIco = fs.readFileSync(path.join(__dirname,'..','build/icon.ico'));
assert.strictEqual(iconIco.readUInt16LE(4), 7, 'icon.ico 应含 7 档尺寸');
assert.ok(html.includes('ngMemberName'), '建群成员行未修复');

// v0.7.2 保留旧版/回退：安装前必选、备份命名、清理只动自有目录
for (const id of ['keepOldBox', 'keepOldYes', 'keepOldNo', 'backupList', 'cleanupResult']) {
  assert.ok(html.includes('id="' + id + '"'), '缺保留旧版 UI: ' + id);
}
assert.ok(html.includes('多占约 80MB') && html.includes('无法回退') && html.includes('不影响模型与会话数据与登录') && html.includes('可能与旧版不兼容'), '保留旧版风险文案不全');
const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
assert.ok(mainSrc.includes('autoInstallOnAppQuit = false'), '退出静默安装未关，会绕过保留旧版选择');
assert.ok(mainSrc.includes("typeof opts.keepOld !== 'boolean'"), '安装前未强制明确选择');
const bk = require('../src/update-backup.js');
assert.strictEqual(bk.isSafeVersion('0.7.1'), true);
assert.strictEqual(bk.isSafeVersion('../evil'), false);
assert.deepStrictEqual(bk.installerNames('0.7.1')[0], 'AgentParlor-Setup-0.7.1.exe');
assert.deepStrictEqual(bk.installerNames('0.6.6')[0], 'MultiAgentAIWorkbench-Setup-0.6.6.exe');
assert.ok(bk.releaseUrls('0.7.1')[0].startsWith('https://github.com/salis-zyj/multi-agent-ai-workbench/releases/download/v0.7.1/'));
assert.ok(bk.compareVersions('0.7.2', '0.7.1') > 0 && bk.compareVersions('0.6.6', '0.7.0') < 0);
// 备份列表/裁剪/清理：临时 userData 实测，账号数据文件不许动
const os = require('os');
const tmpUd = fs.mkdtempSync(path.join(os.tmpdir(), 'agentparlor-test-'));
fs.writeFileSync(path.join(tmpUd, 'config.json'), '{"keep":true}');
for (const v of ['0.6.4', '0.6.6', '0.7.1']) {
  const d = path.join(tmpUd, 'backups', v);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify({ version: v }));
}
assert.deepStrictEqual(bk.listBackups(tmpUd, '0.7.2').map(b => b.version), ['0.7.1', '0.6.6', '0.6.4']);
assert.deepStrictEqual(bk.pruneBackups(tmpUd, '0.7.2'), ['0.6.4'], '应只留最近2个旧版');
const fakeCache = path.join(tmpUd, 'AgentParlor-updater');
fs.mkdirSync(path.join(fakeCache, 'pending'), { recursive: true });
fs.writeFileSync(path.join(fakeCache, 'pending', 'AgentParlor-Setup-0.7.2.exe'), 'x');
fs.writeFileSync(path.join(tmpUd, 'AgentParlor-Setup-0.6.6.exe'), 'residue');
const cleaned = bk.cleanupOldVersions({ userData: tmpUd, cacheDirs: [fakeCache] });
assert.strictEqual(cleaned.removed.length, 3, '应清备份+缓存+残留安装包');
assert.ok(!fs.existsSync(path.join(tmpUd, 'backups')) && !fs.existsSync(fakeCache));
assert.strictEqual(fs.readFileSync(path.join(tmpUd, 'config.json'), 'utf8'), '{"keep":true}', '账号数据被误删');
fs.rmSync(tmpUd, { recursive: true, force: true });


// v0.7.3 Gemini 内嵌拦截 + 设置输入框焦点
assert.strictEqual(core.detectEmbeddedBlocked('https://gemini.google.com/app','Gemini','This browser is not supported'), true);
assert.strictEqual(core.detectEmbeddedBlocked('https://accounts.google.com/signin','Sign in',"Couldn't sign you in. This browser or app may not be secure."), true);
assert.strictEqual(core.detectEmbeddedBlocked('https://gemini.google.com/app','Gemini','Ask Gemini'), false);
assert.strictEqual(core.aggregateWebState(['open','blocked']), 'blocked');
assert.ok(!html.includes('Chrome/131.0.0.0'), '内嵌 UA 仍写死旧 Chrome 版本');
assert.ok(html.includes('cleanChromeUA()'), '内嵌页未统一清理 UA');
assert.ok(mainSrc.includes('process.versions.chrome'), '主进程 UA 未跟随内置 Chromium 版本');
assert.ok(mainSrc.includes('sec-ch-ua') && mainSrc.includes('configureEmbeddedSession'), '客户端提示未与 UA 同步');
assert.ok(mainSrc.includes('guest.setUserAgent(CHROME_UA)'), 'webview guest 未统一 UA');
assert.ok(html.includes('body.modal-open webview') && html.includes('pointer-events:none!important'), '弹窗打开时未暂停 webview 点击层');
assert.ok(html.includes("document.body.classList.add('modal-open')"), '弹窗未进入 modal-open 状态');
assert.ok(html.includes("inp.focus();inp.select();"), '工具密钥弹窗打开后未聚焦密钥输入框');
assert.ok(html.includes('id="vlSettings"'), 'Gemini 拦截后缺填 API 密钥兜底');


// v0.7.4 目录形态：同一工具分 API/网页/CLI/客户端，API 工具规范化保留 provider/base/model
const geminiForms = core.TOOL_CATALOG.filter(t => /^Gemini/.test(t.name)).map(t => t.type).sort();
assert.deepStrictEqual(geminiForms, ['api', 'cli', 'web'], 'Gemini 应有 API/CLI/网页三形态');
assert.ok(core.TOOL_CATALOG.some(t => t.id === 'deepseek-api' && t.type === 'api' && t.providerId === 'deepseek'));
assert.ok(core.TOOL_CATALOG.some(t => t.id === 'deepseek-web' && t.type === 'web'));
const apiTool = core.normalizeCustomTool({ name: 'My API', type: 'api', base: 'https://api.example.com/v1/', model: 'm1' });
assert.strictEqual(apiTool.type, 'api');
assert.strictEqual(apiTool.base, 'https://api.example.com/v1');
assert.strictEqual(apiTool.model, 'm1');
assert.strictEqual(apiTool.providerId, 'custom-tool-my-api');
// v0.7.4 技能库：共享/指定过滤 + 注入提示拼接
assert.ok(core.BUILTIN_SKILLS.length >= 4, '内置技能不足');
assert.ok(core.BUILTIN_SKILLS.some(sk => sk.name === '周报写作'));
const skillList = [
  { id: 's1', name: '共享技能', prompt: '共享要求', scope: 'all', agents: [] },
  { id: 's2', name: '专用技能', prompt: '专用要求', scope: 'agents', agents: ['deepseek-api'] },
  { id: 's3', name: '账号技能', prompt: '账号要求', scope: 'agents', agents: ['gemini::账号1'] },
  { name: ' ' }
];
assert.deepStrictEqual(core.skillsForAgent(skillList, ['deepseek-api', 'deepseek']).map(sk => sk.name), ['共享技能', '专用技能']);
assert.deepStrictEqual(core.skillsForAgent(skillList, ['gemini', 'gemini::账号1']).map(sk => sk.name), ['共享技能', '账号技能']);
assert.deepStrictEqual(core.skillsForAgent(skillList, ['muse']).map(sk => sk.name), ['共享技能']);
const skillPrompt = core.buildSkillPrompt(core.skillsForAgent(skillList, ['deepseek-api']));
assert.ok(skillPrompt.includes('【已挂载技能】') && skillPrompt.includes('共享要求') && skillPrompt.includes('专用要求'));
assert.strictEqual(core.buildSkillPrompt([]), '');
assert.strictEqual(core.normalizeSkill({ name: 'x', scope: 'weird' }).scope, 'all');
// v0.7.4 界面：账号一行、总览、技能模块、API 默认与老用户保留
for (const needle of ['acctRow', 'acctList', 'openOverview', 'toolsOverview', 'groupsOverview',
  'skillDlg', 'skillBar', 'renderSkillsSection', 'skillsForTool', 'btnSoloSettings',
  '__wbExistingInstall', 'LEGACY_WEB_TOOLS', "id:'deepseek-api'", "id:'gemini-cli'"]) {
  assert.ok(html.includes(needle), '缺 v0.7.4 界面逻辑: ' + needle);
}
assert.ok(html.includes("$('navTools').onclick=function(){revealSideSection('tools');openOverview('tools');};"), '工具归集未进总览');
assert.ok(html.includes("$('navGroups').onclick=function(){revealSideSection('groups');openOverview('groups');};"), '群聊归集未进总览');
assert.ok(!html.includes("{id:'muse',name:'Muse',desc:'Meta 智能体，网页版内嵌',url:'https://muse.ai'}"), '默认工具仍是网页内嵌版');


// v0.7.5 更新说明清洗：优先内置 CHANGELOG，剥 PR 标题/Full Changelog
const dirtyNotes = "v0.7.3 修复 Gemini 内嵌与设置输入框 by @salis-zyj in #17\n\nFull Changelog: v0.7.2...v0.7.4";
assert.strictEqual(core.cleanReleaseNotes(dirtyNotes, [{version:'0.7.5',notes:'正经版本说明'}], '0.7.5'), '正经版本说明');
assert.strictEqual(core.cleanReleaseNotes(dirtyNotes, [], '0.7.5'), '');
assert.strictEqual(core.cleanReleaseNotes("What's Changed\n* 修了弹窗 by @salis-zyj in #18\n* 真正的改动\nFull Changelog: x", [], '9.9.9'), '* 真正的改动');
// v0.7.5 只展示已添加 + 密钥按工具迁移/掩码
assert.deepStrictEqual(core.filterAddedTools([{id:'a'},{id:'b'}], ['b']).map(t=>t.id), ['b']);
assert.deepStrictEqual(core.filterAddedTools([{id:'a'}], []), []);
const migratedKeys = core.migrateToolKeys({deepseek:'k1',gemini:'k2',unknown:'k3'},
  [{id:'deepseek-api',type:'api',providerId:'deepseek'},{id:'gemini-api',type:'api',providerId:'gemini'}],
  {'kimi-api':'keep'});
assert.deepStrictEqual(migratedKeys, {'kimi-api':'keep','deepseek-api':'k1','gemini-api':'k2'});
assert.strictEqual(core.migrateToolKeys({deepseek:'new'},[{id:'deepseek-api',type:'api',providerId:'deepseek'}],{'deepseek-api':'old'})['deepseek-api'], 'old', '已有工具密钥不许被旧字段覆盖');
assert.ok(core.maskSecret('sk-1234567890abcd').includes('••••') && !core.maskSecret('sk-1234567890abcd').includes('1234567890'));
assert.strictEqual(core.maskSecret(''), '未填写');
// v0.7.5 界面：双样式侧边栏/设置分栏/工具密钥/删账号/只已添加
for (const needle of ['sideTabs','data-side-tab','settingsLayout','settingsNav','data-settings-pane',
  'toolKeyDlg','toolKeyInput','ctApiKey','addedToolsV1','inferAddedToolIds','deleteAccount','acctDel',
  'brandText','btnSideUpdate','migrateLegacyKeys','toolKeys','cleanReleaseNotes']) {
  assert.ok(html.includes(needle), '缺 v0.7.5 界面逻辑: ' + needle);
}
assert.ok(!html.includes('id="cfgDeepseek"') && !html.includes('id="cfgGemini"') && !html.includes('id="apiKeyList"'), '设置里仍堆 API 密钥输入');
assert.ok(html.includes('dialog input[type=radio],dialog input[type=checkbox]{width:16px'), '更新弹窗单选框仍会被撑满');
assert.ok(!html.includes("homeCard('group','new','新建群聊'"), '群聊总览仍重复新建卡');
const preloadSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.js'), 'utf8');
assert.ok(preloadSrc.includes('deleteAccountData') && mainSrc.includes("ipcMain.handle('delete-account-data'"), '删账号分区 IPC 未接通');
assert.ok(mainSrc.includes('clearStorageData') && mainSrc.includes('persist:${toolId}::${account}'), '删账号未清对应 partition');
assert.ok(html.includes('会连带删除这个模型的数据'), '删模型未提示连带删数据');

// v0.8.0 现行模型与旧默认迁移
assert.strictEqual(core.resolveModel('gemini', 'gemini-2.0-flash'), 'gemini-3.8-flash');
assert.strictEqual(core.resolveModel('gemini', '', 'gemini-2.0-flash'), 'gemini-3.8-flash');
assert.strictEqual(core.resolveModel('gemini', 'gemini-4-neon'), 'gemini-4-neon', '用户自选模型不许被覆盖');
assert.strictEqual(core.resolveModel('deepseek', 'deepseek-chat'), 'deepseek-flash');
assert.strictEqual(core.TOOL_CATALOG.find(t => t.id === 'gemini-api').model, 'gemini-3.8-flash');
assert.ok(!core.TOOL_CATALOG.some(t => t.model === 'gemini-2.0-flash'), '目录仍有已下线 Gemini 模型');
// v0.8.0 请求构造 + mock 调用链（单聊/群聊共用同一构造）
const gemReq = core.buildProviderRequest(
  { providerId: 'gemini', kind: 'gemini', key: 'test-key', model: 'gemini-2.0-flash' },
  [{ role: 'system', content: '你是助手' }, { role: 'user', content: '可以么？' }], true);
assert.strictEqual(gemReq.model, 'gemini-3.8-flash');
assert.ok(gemReq.url.includes('/models/gemini-3.8-flash:generateContent'));
assert.strictEqual(gemReq.headers['x-goog-api-key'], 'test-key');
assert.strictEqual(gemReq.body.systemInstruction.parts[0].text, '你是助手');
assert.strictEqual(gemReq.body.contents[0].parts[0].text, '可以么？');
assert.strictEqual(core.parseProviderResponse({ kind: 'gemini' },
  { candidates: [{ content: { parts: [{ text: '可以' }, { text: '，能用' }] } }] }), '可以，能用');
const oaReq = core.buildProviderRequest(
  { providerId: 'deepseek', kind: 'openai', base: 'https://api.deepseek.com/', key: 'k', model: 'deepseek-chat' },
  [{ role: 'user', content: 'hi' }], true);
assert.strictEqual(oaReq.url, 'https://api.deepseek.com/chat/completions');
assert.strictEqual(oaReq.body.model, 'deepseek-flash');
assert.strictEqual(oaReq.headers.Authorization, 'Bearer k');
assert.strictEqual(core.parseOpenAIStreamLine('data: {"choices":[{"delta":{"content":"你好"}}]}'), '你好');
assert.strictEqual(core.parseOpenAIStreamLine('data: [DONE]'), '');
assert.strictEqual(core.parseProviderResponse({ kind: 'openai' },
  { choices: [{ message: { content: '回复' } }] }), '回复');
// mock fetch：按构造出的请求发，验证模型名与回复解析整链
(async () => {
  let seen = null;
  const mockFetch = async (url, opts) => {
    seen = { url, body: JSON.parse(opts.body) };
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'mock 回复' }] } }] }) };
  };
  const resp = await mockFetch(gemReq.url, { method: gemReq.method, headers: gemReq.headers, body: JSON.stringify(gemReq.body) });
  assert.ok(seen.url.includes('gemini-3.8-flash'));
  assert.strictEqual(core.parseProviderResponse({ kind: 'gemini' }, await resp.json()), 'mock 回复');
})();
// v0.8.0 群聊 @ 路由：@谁谁答、短名命中、主智能体最后
const v8Members = [
  { tool: 'gemini-api', account: '账号1', name: 'Gemini · 主力', providerId: 'gemini-api::账号1' },
  { tool: 'deepseek-api', account: '账号1', name: 'DeepSeek · 日常', providerId: 'deepseek-api::账号1', isMain: true },
  { tool: 'muse', account: '账号1', name: 'Muse · 主账号' }
];
assert.deepStrictEqual(core.routeGroupTargets(v8Members, '@Gemini·主力 先答').targets.map(m => m.tool), ['gemini-api']);
assert.deepStrictEqual(core.routeGroupTargets(v8Members, '@Gemini 先答').targets.map(m => m.tool), ['gemini-api'], '@短名应命中');
const v8All = core.routeGroupTargets(v8Members, '都说说');
assert.strictEqual(v8All.mainSummarizes, true);
assert.strictEqual(v8All.targets[v8All.targets.length - 1].tool, 'deepseek-api', '主智能体应最后汇总');
// v0.8.0 会话列表：单聊/群聊混排、标签、预览、按时间排序
const v8Sessions = core.buildSessionList({
  solo: [{ tool: 'gemini-api', account: '账号1', title: 'Gemini · 主力', updatedAt: 200,
    messages: [{ role: 'user', text: '可以么？' }, { role: 'assistant', who: 'Gemini', text: '可以' }] }],
  groups: [{ id: 'g1', name: '副业选题群' }],
  topics: [{ id: 't1', groupId: 'g1', updatedAt: 300, messages: [{ role: 'assistant', who: 'DeepSeek', text: '先推考勤' }] }]
});
assert.strictEqual(v8Sessions[0].kind, 'group');
assert.strictEqual(v8Sessions[0].tag, '群聊');
assert.strictEqual(v8Sessions[1].tag, '对话');
assert.ok(v8Sessions[1].preview.includes('可以'));
// v0.8.0 技能导入：Markdown frontmatter / 标题 / JSON / 纯文本
const skMd = core.parseSkillImport('---\nname: 小红书标题\ndescription: 写爆款标题\n---\n# 小红书标题\n\n先给 5 个标题再说明理由。', 'x.md');
assert.strictEqual(skMd.name, '小红书标题');
assert.strictEqual(skMd.desc, '写爆款标题');
assert.ok(skMd.prompt.includes('5 个标题'));
const skJson = core.parseSkillImport('{"name":"JSON技能","description":"d","prompt":"照做"}', 's.json');
assert.strictEqual(skJson.name, 'JSON技能');
assert.strictEqual(skJson.prompt, '照做');
const skTxt = core.parseSkillImport('整理会议纪要时先列结论。', '会议纪要.txt');
assert.strictEqual(skTxt.name, '会议纪要');
assert.strictEqual(core.parseSkillImport('   ', 'x.md'), null);
// v0.8.0 界面：会话左栏/管理页/模型切换/技能导入/默认进最近会话
for (const needle of ['v8Sessions','v8NewSession','v8NewGroup','v8Search','data-v8nav',
  'openV8Manage','renderV8ModelSection','renderV8ToolSection','renderV8SkillSection',
  'v8AddModelDlg','openV8AddModel','openV8KeyDlg','v8SoloModelSel','v8GroupModelSel',
  'importSkillFromUrl','v8SkillFile','暂未添加模型','启动外部软件',
  'v8DefaultOpen','routeGroupTargets','buildSessionList',
  'parseSkillImport','gemini-3.8-flash','管理全部','+ 新建群聊']) {
  assert.ok(html.includes(needle), '缺 v0.8.0 界面逻辑: ' + needle);
}
assert.ok(html.includes("tag:'对话'") || html.includes("tag: '对话'") || core.buildSessionList({solo:[{tool:'a',account:'b',messages:[]}]} )[0].tag === '对话');
assert.ok(!html.includes("model:'gemini-2.0-flash'"), '界面默认仍是已下线 Gemini 模型');


// v0.8.1 模型实例命名 / 同 key 检测 / 群内名 @ / 会话独立
assert.strictEqual(core.nextModelInstanceName('DeepSeek', []), 'DeepSeek');
assert.strictEqual(core.nextModelInstanceName('DeepSeek', ['DeepSeek']), 'DeepSeek-01');
assert.strictEqual(core.nextModelInstanceName('DeepSeek', ['DeepSeek', 'DeepSeek-01', 'deepseek-02']), 'DeepSeek-03');
assert.strictEqual(core.nextModelInstanceName('Gemini', ['主力']), 'Gemini');
const dupHit = core.findDuplicateModelKey(
  [{ id: 'deepseek-api::账号1', label: 'DeepSeek', key: 'sk-same' },
   { id: 'gemini-api::账号1', label: 'Gemini', key: 'sk-other' }], 'sk-same', '');
assert.strictEqual(dupHit.label, 'DeepSeek');
assert.strictEqual(core.findDuplicateModelKey(
  [{ id: 'a', label: 'DeepSeek', key: 'sk-same' }], 'sk-same', 'a'), null, '改自己密钥不算重复');
assert.strictEqual(core.findDuplicateModelKey([{ id: 'a', key: 'k' }], '  ', ''), null);
// 设了群内名只认群内名，同一模型不同群可不同名
const aliasMembers = [
  { tool: 'deepseek-api', account: '账号1', name: 'DeepSeek', displayName: '写手' },
  { tool: 'deepseek-api', account: 'DeepSeek-01', name: 'DeepSeek-01', displayName: '审稿' }
];
assert.deepStrictEqual(core.findMentionedMembers(aliasMembers, '@写手 来一篇'), ['deepseek-api::账号1']);
assert.deepStrictEqual(core.findMentionedMembers(aliasMembers, '@审稿 看看'), ['deepseek-api::DeepSeek-01']);
assert.deepStrictEqual(core.findMentionedMembers(aliasMembers, '@DeepSeek 来'), [], '有群内名时不认模型名，避免串人');
// 会话列表带独立 sessionId / 别名
const v81Sessions = core.buildSessionList({
  solo: [
    { id: 's1', tool: 'deepseek-api', account: '账号1', modelId: 'deepseek-api::账号1', title: 'DeepSeek', alias: '写周报', updatedAt: 100, messages: [{ role: 'user', text: 'hi' }] },
    { id: 's2', tool: 'deepseek-api', account: '账号1', modelId: 'deepseek-api::账号1', title: 'DeepSeek · 会话2', updatedAt: 200, messages: [] }
  ],
  groups: [], topics: []
});
assert.strictEqual(v81Sessions.length, 2, '同一模型应可有多个会话');
assert.strictEqual(v81Sessions[0].sessionId, 's2');
assert.strictEqual(v81Sessions[1].title, 'DeepSeek');
assert.strictEqual(v81Sessions[1].alias, '写周报');
// mock 请求模型名：选中 gemini-4-hydrogen 就请求它，不回退旧模型
const hydroReq = core.buildProviderRequest(
  { providerId: 'gemini', kind: 'gemini', key: 'k', model: 'gemini-4-hydrogen' },
  [{ role: 'user', content: '可以么？' }], true);
assert.strictEqual(hydroReq.model, 'gemini-4-hydrogen');
assert.ok(hydroReq.url.includes('/models/gemini-4-hydrogen:generateContent'));
// v0.8.1 界面：导航简化/无常驻模型列表/设置无失效项/输入聚焦/同 key 提示
for (const needle of ['data-v8nav="local"','renderV8LocalSection','v8CreateInstance','v8DuplicateKey',
  '该密钥已存在','nextModelInstanceName','findDuplicateModelKey','soloSessionsV1','v8CreateSoloSession',
  'renameSoloSession','v8SoloModelVersionSel','v8FocusChatInput','历史消息','DeepSeek-01']) {
  assert.ok(html.includes(needle), '缺 v0.8.1 界面逻辑: ' + needle);
}
assert.ok(!html.includes('id="v8Models"'), '左栏仍常驻已添加模型列表');
assert.ok(!html.includes('data-v8nav="tools"'), '左栏导航仍有工具·单干');
assert.ok(html.includes('>本机</button>') || html.includes('data-v8nav="local">本机'), '左栏导航缺本机');
const settingsHtml = html.split('<dialog id="settings">')[1].split('<dialog id="toolKeyDlg">')[0];
assert.ok(!settingsHtml.includes('侧边栏样式') && !settingsHtml.includes('cfgSidebarStyle'), '设置仍有失效侧边栏样式');
assert.ok(html.includes('#cliInput,#groupInput{pointer-events:auto!important'), '聊天输入框未置顶可点击');
assert.ok(!html.includes('保存在该模型账号下') && !html.includes('切换模型账号'), '界面仍有账号叫法');

// v0.8.1 补修：群聊/会话行头像只展示，点击冒泡进群，不误弹换头像文件选择器
assert.ok(html.includes('function avatarEl(tool,acct,name,small,interactive)'), '头像未区分展示与可交互');
assert.ok(html.includes('if(interactive){'), '头像换图未限制为明确交互入口');
assert.ok(!html.includes("d.title='点此换头像：'+(name||tool)+(acct?' · '+acct:'');\n  d.onclick"), '群聊头像仍无条件绑定文件选择');
assert.ok(html.includes("avatarEl(s.kind==='group'?'group':s.tool"), '会话列表群聊头像入口缺失');


// v0.8.2 密钥输入守卫/空状态/对话美化/@成员/别名/垃圾桶
for (const needle of ['__v8Guard','v8EmptyGuide','还没有模型','v8MentionPicker','v8CheckMention',
  'v8PickMention','所有人','typingDots','msgCopy','whoName','trashV1','v8TrashSoloSession',
  'v8TrashGroup','v8RestoreTrash','v8PurgeTrash','renderV8TrashSection','v8CtxMenu',
  'data-v8nav="trash"','垃圾桶','双击改名','彻底删除后无法找回']) {
  assert.ok(html.includes(needle), '缺 v0.8.2 界面逻辑: ' + needle);
}
assert.ok(!html.includes('data-v8nav="settings"'), '左下角仍有重复设置入口');
assert.ok(!html.includes("v8Btn('会话改名'"), '输入框旁仍有会话改名按钮');
assert.ok(html.includes('#btnSoloSettings{display:none!important}'), '输入框旁模型密钥按钮未去掉');
assert.ok(html.includes('max-width:min(800px,92%)'), 'v0.8.3 气泡未加宽');
assert.ok(JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8')).version==='0.8.4','package 版本未升 0.8.4');
assert.ok(html.includes("APP_VERSION='0.8.4'"), 'APP_VERSION 未升 0.8.4');


// v0.8.3 权限三档
assert.strictEqual(core.normalizePermission('full'), 'full');
assert.strictEqual(core.normalizePermission(''), 'view', '权限缺省应为仅查看');
assert.strictEqual(core.normalizePermission('乱填'), 'view');
assert.strictEqual(core.canGenerateFiles('view'), false, '仅查看不应生成文件');
assert.strictEqual(core.canGenerateFiles('workspace'), true);
assert.strictEqual(core.canSaveOutside('workspace'), false, '工作区权限不应另存为到外面');
assert.strictEqual(core.canSaveOutside('full'), true);
assert.deepStrictEqual(core.PERMISSION_LEVELS.map(x => x.label), ['仅查看', '工作区内修改', '完全权限']);
// 时间戳
const now83 = new Date(2026, 11, 14, 22, 30).getTime();
assert.strictEqual(core.formatMsgTime(new Date(2026, 11, 14, 9, 5).getTime(), now83), '09:05');
assert.strictEqual(core.formatMsgTime(new Date(2026, 11, 13, 9, 5).getTime(), now83), '昨天 09:05');
assert.strictEqual(core.formatMsgTime(new Date(2026, 11, 1, 9, 5).getTime(), now83), '12月1日 09:05');
assert.strictEqual(core.formatMsgTime(new Date(2025, 11, 1, 9, 5).getTime(), now83), '2025年12月1日 09:05');
assert.strictEqual(core.formatMsgTime(0, now83), '');
// 回复附件识别：带文件名才生成，普通代码块不生成
const skillReply = '给你写好了：\n\n```md:SKILL.md\n---\nname: demo\ndescription: 演示\n---\n\n# demo\n正文\n```\n存一下就行。';
const files83 = core.extractReplyFiles(skillReply);
assert.strictEqual(files83.length, 1);
assert.strictEqual(files83[0].name, 'SKILL.md');
assert.strictEqual(files83[0].isSkill, true);
assert.ok(files83[0].content.includes('name: demo'));
assert.strictEqual(core.extractReplyFiles('```js\nconsole.log(1)\n```').length, 0, '普通代码块不应生成附件');
assert.strictEqual(core.extractReplyFiles('文件如下 **周报.md**：\n```markdown\n# 周报\n```')[0].name, '周报.md');
assert.strictEqual(core.extractReplyFiles('---\nname: solo\ndescription: 整段技能\n---\n\n# solo')[0].name, 'SKILL.md');
assert.strictEqual(core.safeFileName('../../etc/passwd'), 'passwd', '文件名应防路径穿越');
// 技能书链接校验
assert.strictEqual(core.validateSkillUrl('https://raw.githubusercontent.com/a/b/main/SKILL.md').ok, true);
assert.strictEqual(core.validateSkillUrl('http://example.com/SKILL.md').ok, false, 'http 应拒绝');
assert.strictEqual(core.validateSkillUrl('https://example.com/page.html').ok, false, '网页链接应拒绝');
assert.strictEqual(core.validateSkillUrl('https://127.0.0.1/SKILL.md').ok, false, '内网应拒绝');
assert.strictEqual(core.validateSkillUrl('不是链接').ok, false);
// 技能书标准模板导出 + 内置模板
const exported83 = core.skillToMarkdown({ name: '周报写作', desc: '整理周报', prompt: '按三段输出。' });
assert.ok(exported83.startsWith('---\nname: 周报写作\ndescription: 整理周报\n---'), '导出应带 frontmatter');
for (const sec of ['适用场景', '执行步骤', '规则与约束', '输出格式']) assert.ok(exported83.includes(sec), '导出缺 ' + sec);
assert.strictEqual(core.SKILL_TEMPLATES.length, 5, '应有 5 个技能模板');
core.SKILL_TEMPLATES.forEach(t => {
  assert.ok(t.fileName.endsWith('.md'), '模板应为 md: ' + t.fileName);
  const parsed = core.parseSkillImport(t.content, t.fileName);
  assert.ok(parsed && parsed.prompt, '模板应能被识别填充: ' + t.label);
});
assert.strictEqual(core.skillFileName({ name: '周报 写作', prompt: 'x' }), '周报-写作.md');
// v0.8.3 界面逻辑存在性
for (const needle of ['v83ComposerBox','v83PermMenu','permDefaultV1','__v83AttachFiles','v83FileCard',
  '保存到工作区','存进技能库','codeCopyBtn','复制代码','codeFoldBtn','msgTime','formatMsgTime',
  '垃圾箱','__v83PickModel','先选模型','下载技能书','上传技能书','编写技能书','validateSkillUrl',
  'SKILL_TEMPLATES','v83Unread','点此换群聊头像','data-settings-pane="permission"','全局默认权限',
  'icon.png" alt="AgentParlor"','extractReplyFiles']) {
  assert.ok(html.includes(needle), '缺 v0.8.3 界面逻辑: ' + needle);
}
assert.ok(!html.includes('网上下载（链接导入）'), '技能旧按钮名未改');
assert.ok(!html.includes("v8Btn('手动上传文件'"), '技能旧上传按钮未改');
assert.ok(html.includes('data-v8nav="trash"><span class="nic">'), '左栏导航垃圾箱缺图标');
// v0.8.3 补：左栏导航挪到新建按钮上方 + 默认首页高亮
assert.ok(!html.includes('v8BottomNav'), '左栏导航仍是底部导航类名');
const navIdx = html.indexOf('<nav class="v8MainNav">');
const newRowIdx = html.indexOf('<div class="v8NewRow">');
const searchIdx = html.indexOf('class="v8SearchWrap"');
const sessionsIdx = html.indexOf('id="v8Sessions"');
assert.ok(navIdx > 0 && navIdx < newRowIdx && newRowIdx < searchIdx && searchIdx < sessionsIdx,
  '左栏顺序应为导航 -> 新建按钮 -> 搜索 -> 会话列表');
assert.ok(html.includes('class="active" data-v8nav="home"'), '导航默认未高亮首页');
assert.ok(html.includes('function v8DefaultOpen(){\n  openHome();\n}'), '打开软件未默认进首页');
assert.ok(!html.includes('默认进最近会话；没有会话进模型管理'), '仍默认进最近会话');
// v0.8.3 补：会话混排/分开切换并记住
const layoutList = [
  { kind: 'group', title: '群A' }, { kind: 'solo', title: '对话1' },
  { kind: 'group', title: '群B' }, { kind: 'solo', title: '对话2' }
];
assert.deepStrictEqual(core.groupSessionList(layoutList, 'mixed').map(x => x.title), ['']);
assert.deepStrictEqual(core.groupSessionList(layoutList, 'mixed')[0].items.map(x => x.title),
  ['群A', '对话1', '群B', '对话2'], '混排应保持原时间序');
const splitSecs = core.groupSessionList(layoutList, 'split');
assert.deepStrictEqual(splitSecs.map(x => x.title), ['单独会话', '群聊']);
assert.deepStrictEqual(splitSecs[0].items.map(x => x.title), ['对话1', '对话2']);
assert.deepStrictEqual(splitSecs[1].items.map(x => x.title), ['群A', '群B']);
assert.deepStrictEqual(core.groupSessionList(layoutList, '未知值')[0].items.length, 4, '未知排列回退混排');
assert.deepStrictEqual(core.groupSessionList(null, 'split').map(x => x.items.length), [0, 0]);
for (const needle of ['data-v8layout="mixed"', 'data-v8layout="split"', 'v8LayoutSeg',
  'sessionLayoutV1', 'v8SyncSessionLayout', 'groupSessionList', 'v8GroupHead']) {
  assert.ok(html.includes(needle), '缺混排/分开切换: ' + needle);
}
assert.ok(!html.includes('<span>对话与群聊混排</span>'), '会话标题右侧仍是静态混排文字');
const main83 = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
assert.ok(main83.includes("save-workspace-file"), '主进程缺工作区保存');
assert.ok(main83.includes('safeFileName'), '工作区保存未清洗文件名');
const preload83 = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.js'), 'utf8');
assert.ok(preload83.includes('saveWorkspaceFile'), 'preload 缺工作区保存桥');

// v0.8.4 成员回显匹配：老账号名对到实例名候选，多实例不串人
const cand84 = [
  { tool: 'deepseek-api', account: 'DeepSeek', name: 'DeepSeek' },
  { tool: 'gemini-api', account: 'Gemini', name: 'Gemini' }
];
const saved84 = [
  { tool: 'deepseek-api', account: '账号1', name: 'DeepSeek', displayName: '小深', isMain: true, model: 'deepseek-v4-pro' }
];
const hit84 = core.matchSavedMember(saved84, cand84[0], cand84);
assert.ok(hit84 && hit84.displayName === '小深' && hit84.isMain, '老账号名成员应回显勾选/别名/主智能体');
assert.strictEqual(hit84.model, 'deepseek-v4-pro', '成员群内模型版本应保留');
assert.strictEqual(core.matchSavedMember(saved84, cand84[1], cand84), null);
const candMulti84 = cand84.concat([{ tool: 'deepseek-api', account: 'DeepSeek-01', name: 'DeepSeek-01' }]);
assert.strictEqual(core.matchSavedMember(saved84, candMulti84[0], candMulti84), null,
  '同工具多实例时老账号名不应乱对，避免串人');
assert.strictEqual(core.normalizeMember({ tool: 'x', account: 'y' }).model, '', '成员模型缺省跟随模型页');
// v0.8.4 官方模型列表请求/解析/合并
const gemModelsReq = core.buildModelsRequest({ kind: 'gemini', providerId: 'gemini', key: 'K' });
assert.ok(gemModelsReq.url.startsWith('https://generativelanguage.googleapis.com/v1beta/models'));
assert.strictEqual(gemModelsReq.headers['x-goog-api-key'], 'K');
assert.deepStrictEqual(core.parseModelsResponse({ kind: 'gemini' }, { models: [
  { name: 'models/gemini-9-flash', supportedGenerationMethods: ['generateContent'] },
  { name: 'models/text-embedding-1', supportedGenerationMethods: ['embedContent'] },
  { name: 'models/gemini-9-flash', supportedGenerationMethods: ['generateContent'] }
]}), ['gemini-9-flash'], 'Gemini 只留可生成文本的模型并去重');
const oaModelsReq = core.buildModelsRequest({ kind: 'openai', providerId: 'deepseek', base: 'https://api.deepseek.com/', key: 'K2' });
assert.strictEqual(oaModelsReq.url, 'https://api.deepseek.com/models');
assert.strictEqual(oaModelsReq.headers.Authorization, 'Bearer K2');
assert.deepStrictEqual(core.parseModelsResponse({ kind: 'openai' },
  { data: [{ id: 'deepseek-v9' }, { id: 'deepseek-v9' }, {}] }), ['deepseek-v9']);
const clModelsReq = core.buildModelsRequest({ kind: 'openai', providerId: 'claude', base: 'https://api.anthropic.com/v1', key: 'K3' });
assert.strictEqual(clModelsReq.headers['x-api-key'], 'K3');
assert.ok(clModelsReq.headers['anthropic-version'], 'Claude 模型列表需版本头');
assert.deepStrictEqual(core.mergeModelChoices(['a', 'b'], ['c', 'a'], 'b'), ['b', 'c', 'a'],
  '下拉合并：当前选中在列、官方最新优先、预设兜底');
// v0.8.4 界面逻辑存在性
for (const needle of ['permByTargetV1', 'groupMembersV1', '__v84BackupMembers', '__v84RefreshModels',
  '刷新模型列表', 'modelListsV1', '__v84OpenFilePreview', 'v84FilePanel', 'v84FileList',
  'ngMemberModel', '跟随模型页', 'modelOverride', 'matchSavedMember',
  'html[data-theme="light"] .msg.me', 'html[data-theme="light"] .v8Tag.solo',
  '#composer .v8ComposerModel', '#cliRow .v8ComposerModel',
  '.compare{display:flex;flex-direction:column']) {
  assert.ok(html.includes(needle), '缺 v0.8.4 界面逻辑: ' + needle);
}
assert.ok(!html.includes("v8Btn('✎ 改名'"), '模型卡仍有改名入口');
assert.ok(!html.includes('gridTemplateColumns'), '群聊仍并排卡片');
assert.ok(!html.includes("querySelector('#composer.v8ComposerModel')"), '成员下拉选择器仍写错会飘在框外');
const readme84 = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
assert.ok(readme84.includes('## v0.8.4'), 'README 缺 v0.8.4 小节');

console.log('v0.6 单元验证全部通过');
