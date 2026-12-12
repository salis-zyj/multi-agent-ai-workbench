// v0.6 纯逻辑：浏览器与 Node 测试共用（无 DOM 依赖）
(function (root) {
  'use strict';
  var TOOL_CATALOG = [
    // 国内
    { id:'deepseek-web', region:'cn', name:'DeepSeek', desc:'深度求索，网页版内嵌', type:'web', url:'https://chat.deepseek.com', providerId:'deepseek' },
    { id:'kimi', region:'cn', name:'Kimi', desc:'月之暗面长文本，网页版内嵌', type:'web', url:'https://www.kimi.com' },
    { id:'qwen', region:'cn', name:'通义千问', desc:'阿里云智能体，网页版内嵌', type:'web', url:'https://www.qianwen.com' },
    { id:'doubao', region:'cn', name:'豆包', desc:'字节跳动智能体，网页版内嵌', type:'web', url:'https://www.doubao.com/chat' },
    { id:'zhipu', region:'cn', name:'智谱清言', desc:'智谱 AI，网页版内嵌', type:'web', url:'https://chatglm.cn' },
    { id:'workbuddy-cat', region:'cn', name:'WorkBuddy', desc:'腾讯智能体，客户端启动', type:'client', exeNames:['WorkBuddy.exe'] },
    { id:'dsh-cat', region:'cn', name:'DSH', desc:'DeepSeek Harness，客户端启动', type:'client', exeNames:['DeepSeek Harness.exe','dsh.exe'] },
    // 国外
    { id:'muse-cat', region:'global', name:'Muse', desc:'Meta 智能体，网页版内嵌', type:'web', url:'https://muse.ai' },
    { id:'gemini-cat', region:'global', name:'Gemini', desc:'谷歌智能体，网页版内嵌', type:'web', url:'https://gemini.google.com/app', providerId:'gemini' },
    { id:'chatgpt', region:'global', name:'ChatGPT', desc:'OpenAI，网页版内嵌', type:'web', url:'https://chatgpt.com' },
    { id:'claude', region:'global', name:'Claude', desc:'Anthropic，网页版内嵌', type:'web', url:'https://claude.ai' },
    { id:'grok', region:'global', name:'Grok', desc:'xAI，网页版内嵌', type:'web', url:'https://grok.com' },
    { id:'antigravity-cat', region:'global', name:'Antigravity', desc:'谷歌开发智能体，客户端启动', type:'client', exeNames:['Antigravity.exe'] },
    { id:'gemini-cli', region:'global', name:'Gemini CLI', desc:'谷歌命令行智能体，进聊天/群聊', type:'cli', cliCommand:'gemini' }
  ];
  function filterCatalog(catalog, query, region, addedIds) {
    var q = String(query || '').trim().toLowerCase();
    return (catalog || []).filter(function (t) {
      if (region && region !== 'all' && t.region !== region) return false;
      if (!q) return true;
      return (t.name + ' ' + t.desc + ' ' + t.type).toLowerCase().indexOf(q) >= 0;
    }).map(function (t) {
      var copy = Object.assign({}, t);
      copy.added = !!(addedIds && addedIds.indexOf(t.id) >= 0);
      return copy;
    });
  }
  function normalizeCustomTool(raw) {
    raw = raw || {};
    var name = String(raw.name || '').trim();
    if (!name) return null;
    var type = ['web','cli','client'].indexOf(raw.type) >= 0 ? raw.type : 'web';
    var id = String(raw.id || ('custom-tool-' + name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g,'-'))).replace(/^-+|-+$/g,'');
    var url = String(raw.url || '').trim();
    if (type === 'web' && url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
    return {
      id: id || ('custom-tool-' + Date.now()), name: name,
      desc: String(raw.desc || (type === 'web' ? '自定义网页工具' : type === 'cli' ? '自定义 CLI 工具' : '自定义客户端工具')),
      type: type, url: type === 'web' ? url : '',
      cliCommand: type === 'cli' ? String(raw.cliCommand || raw.path || '').trim() : '',
      path: type === 'client' ? String(raw.path || '').trim() : '',
      exeNames: Array.isArray(raw.exeNames) ? raw.exeNames : (raw.path ? [String(raw.path).split(/[\\/]/).pop()] : []),
      icon: String(raw.icon || name.slice(0,1)).slice(0,2),
      color: /^#[0-9a-f]{6}$/i.test(raw.color || '') ? raw.color : '#0369a1',
      custom: true, local: type !== 'web', localOnly: type === 'client'
    };
  }
  function memberKey(m) { return (m.tool || '') + '::' + (m.account || ''); }
  function normalizeMember(m) {
    m = m || {};
    return {
      tool: m.tool || '', account: m.account || '', name: m.name || m.tool || '',
      displayName: String(m.displayName || '').trim(),
      providerId: m.providerId || null, isMain: !!m.isMain
    };
  }
  function memberDisplayName(m) {
    m = normalizeMember(m);
    return m.displayName || m.name || m.tool;
  }
  function memberOriginLabel(m) {
    m = normalizeMember(m);
    return (m.name || m.tool) + (m.account ? ' · ' + m.account : '');
  }
  function pickMainMember(members) {
    var list = (members || []).map(normalizeMember);
    return list.find(function (m) { return m.isMain; }) || list[0] || null;
  }
  function orderTargets(members, mentionedKeys) {
    var list = (members || []).map(normalizeMember);
    var picked = mentionedKeys && mentionedKeys.length
      ? list.filter(function (m) { return mentionedKeys.indexOf(memberKey(m)) >= 0; })
      : list.slice();
    var main = pickMainMember(picked);
    if (!main || picked.length < 2) return { targets: picked, main: main, mainSummarizes: false };
    // 主智能体最后牵头汇总，其余先答
    var rest = picked.filter(function (m) { return memberKey(m) !== memberKey(main); });
    return { targets: rest.concat([main]), main: main, mainSummarizes: true };
  }
  function findMentionedMembers(members, text) {
    var raw = String(text || '');
    return (members || []).map(normalizeMember).filter(function (m) {
      var names = [memberDisplayName(m), m.name, m.tool].filter(Boolean);
      return names.some(function (n) {
        return new RegExp('@\\s*' + n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'), 'i').test(raw);
      });
    }).map(memberKey);
  }
  function searchMessages(messages, query) {
    var q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    var hits = [];
    (messages || []).forEach(function (m, idx) {
      var hay = ((m.who || '') + '\n' + (m.text || '')).toLowerCase();
      var pos = hay.indexOf(q);
      if (pos >= 0) hits.push({ index: idx, who: m.who || '', snippet: String(m.text || '').slice(Math.max(0,pos-20), pos + q.length + 40) });
    });
    return hits;
  }
  var I18N = {
    zh: { home:'首页', homeSub:'总览 · 点卡直达', tools:'工具 · 单干', toolsSub:'智能体与账号', groups:'群聊 · 协作', groupsSub:'多智能体协作',
      addTool:'+ 添加工具', newGroup:'+ 新建群聊', settings:'设置', search:'搜索工具、账号、群、话题… Ctrl+K',
      homeTitle:'首页', homeDesc:'工具、群聊、功能都在这里，点卡直达', addedTools:'已添加工具', collabGroups:'协作群聊', features:'可用功能',
      open:'打开', launch:'启动', enter:'进入', pick:'挑选', view:'查看', language:'界面语言', pinned:'钉到顶栏的功能',
      convSearch:'搜索本群对话…', mainAgent:'主智能体', groupNameIn:'群内名', localAccess:'本机版接入说明' },
    en: { home:'Home', homeSub:'Overview · click a card', tools:'Tools · Solo', toolsSub:'Agents & accounts', groups:'Groups · Collaborate', groupsSub:'Multi-agent collaboration',
      addTool:'+ Add tool', newGroup:'+ New group', settings:'Settings', search:'Search tools, accounts, groups, topics… Ctrl+K',
      homeTitle:'Home', homeDesc:'Tools, groups and features, one click away', addedTools:'Tools added', collabGroups:'Groups', features:'Features',
      open:'Open', launch:'Launch', enter:'Enter', pick:'Pick', view:'View', language:'Interface language', pinned:'Pin to top bar',
      convSearch:'Search this conversation…', mainAgent:'Main agent', groupNameIn:'Name in group', localAccess:'Local app access' }
  };
  function normalizeLang(lang, systemLang) {
    if (lang === 'zh' || lang === 'en') return lang;
    return /^zh/i.test(String(systemLang || '')) ? 'zh' : 'en';
  }
  function t(lang, key) {
    var dict = I18N[normalizeLang(lang)] || I18N.zh;
    return dict[key] || I18N.zh[key] || key;
  }
  var api = { TOOL_CATALOG:TOOL_CATALOG, filterCatalog:filterCatalog, normalizeCustomTool:normalizeCustomTool,
    normalizeMember:normalizeMember, memberKey:memberKey, memberDisplayName:memberDisplayName,
    memberOriginLabel:memberOriginLabel, pickMainMember:pickMainMember, orderTargets:orderTargets,
    findMentionedMembers:findMentionedMembers, searchMessages:searchMessages,
    I18N:I18N, normalizeLang:normalizeLang, t:t };
  root.WBCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
