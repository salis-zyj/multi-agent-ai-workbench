// v0.6 纯逻辑单元验证：node tests/v060.test.js
const assert = require('assert');
const core = require('../app/core.js');

// 工具目录：国内/国外过滤 + 搜索 + 已添加标注
assert.ok(core.filterCatalog(core.TOOL_CATALOG, '', 'cn', []).every(t => t.region === 'cn'));
assert.ok(core.filterCatalog(core.TOOL_CATALOG, '', 'global', []).every(t => t.region === 'global'));
assert.strictEqual(core.filterCatalog(core.TOOL_CATALOG, 'kimi', 'all', [])[0].name, 'Kimi');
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
assert.strictEqual(core.t('zh', 'tools'), '工具 · 单干');

console.log('v0.6 单元验证全部通过');
