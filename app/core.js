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

  // ---- v0.6.4 内嵌页状态：登录页判断 + 多账号状态聚合（纯逻辑） ----
  // 只能靠 URL/标题判断，判断不了就返回 false，绝不冒充已登录
  function detectLoginPage(url, title) {
    var u = String(url || '').trim().toLowerCase();
    var ti = String(title || '').trim().toLowerCase();
    if (!u || u === 'about:blank') return false;
    var host = '', path = u;
    try { var parsed = new URL(u); host = parsed.hostname; path = parsed.pathname + parsed.search; } catch (e) { /* 非法 URL 只看字符串 */ }
    if (host === 'accounts.google.com' || host === 'auth.openai.com' ||
        host.indexOf('login.') === 0 || host.indexOf('auth.') === 0 ||
        host.indexOf('passport.') === 0 || host.indexOf('sso.') === 0) return true;
    if (/\/(login|signin|sign-in|sign_in|auth|oauth2?|passport|sso)(\/|$|\?)/.test(path)) return true;
    if (/servicelogin|account\/login|user\/login/.test(path)) return true;
    if (/^(sign in|log in|登录|登陆)/.test(ti)) return true;
    return false;
  }
  // 工具级状态聚合：加载中 > 待登录 > 页面已打开 > 加载失败 > 未打开
  function aggregateWebState(states) {
    var list = (states || []).filter(Boolean);
    var order = ['loading', 'blocked', 'login', 'open', 'error'];
    for (var i = 0; i < order.length; i++) {
      if (list.indexOf(order[i]) >= 0) return order[i];
    }
    return 'idle';
  }
  // Gemini/Google 内嵌拦截页识别：页面能加载但明确说浏览器/App 不受支持或登录不安全
  function detectEmbeddedBlocked(url, title, text) {
    var hay = (String(url || '') + '\n' + String(title || '') + '\n' + String(text || '')).toLowerCase();
    if (!/(google\.com|gemini\.google\.com)/.test(hay)) return false;
    return /(browser|app).{0,40}(not supported|isn't supported|isnt supported|unsupported)/.test(hay) ||
      /this browser or app may not be secure/.test(hay) ||
      /couldn'?t sign you in/.test(hay) ||
      /(浏览器|应用).{0,20}(不受支持|不支持|不安全)/.test(hay) ||
      /无法登录|登录不安全/.test(hay);
  }
  // ---- v0.6.4 联网搜索工具：解析公开搜索源 HTML（纯逻辑，只取 https） ----
  function decodeEntities(s) {
    return String(s || '')
      .replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(+d); })
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ');
  }
  function stripTags(s) {
    return decodeEntities(String(s || '').replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ').trim();
  }
  var SEARCH_BLOCK_HOSTS = ['duckduckgo.com','bing.com','baidu.com','google.com','google.com.hk',
    'wikipedia.org','youtube.com','facebook.com','twitter.com','x.com','instagram.com'];
  function isPrivateHost(host) {
    host = String(host || '').toLowerCase();
    return host === 'localhost' || /\.local$/.test(host) ||
      /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.)/.test(host) ||
      host === '::1' || host.indexOf(':') >= 0;
  }
  function cleanSearchUrl(raw) {
    var u = decodeEntities(String(raw || '').trim());
    try {
      var parsed = new URL(u, 'https://html.duckduckgo.com');
      var uddg = parsed.searchParams.get('uddg');
      if (uddg) u = uddg;
      else if (parsed.hostname.indexOf('bing.com') >= 0 && parsed.searchParams.get('u')) {
        var enc = parsed.searchParams.get('u').replace(/^a1/, '');
        try { u = (typeof Buffer !== 'undefined' ? Buffer.from(enc, 'base64').toString('utf8') : atob(enc)); } catch (e) { /* 保持原样后被过滤 */ }
      }
    } catch (e) { return ''; }
    if (!/^https:\/\//i.test(u)) return '';
    try {
      var p2 = new URL(u);
      var host = p2.hostname.toLowerCase();
      if (!host || host.indexOf('.') < 0 || isPrivateHost(host)) return '';
      if (SEARCH_BLOCK_HOSTS.some(function (h) { return host === h || host.endsWith('.' + h); })) return '';
      return p2.origin + (p2.pathname === '/' ? '' : p2.pathname.replace(/\/$/, ''));
    } catch (e) { return ''; }
  }
  function parseSearchResults(html, source, query) {
    var text = String(html || '');
    var q = String(query || '').trim().toLowerCase();
    var raw = [];
    var m;
    if (source === 'bing') {
      text.split(/<li class="b_algo"/i).slice(1, 31).forEach(function (chunk) {
        var link = chunk.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        if (!link) return;
        var cap = chunk.match(/<div class="b_caption"[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i) ||
                  chunk.match(/<p class="b_lineclamp[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
        raw.push({ url: link[1], name: stripTags(link[2]), desc: stripTags(cap ? cap[1] : '') });
      });
    } else {
      var reD = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>)?/gi;
      while ((m = reD.exec(text)) && raw.length < 30) raw.push({ url: m[1], name: stripTags(m[2]), desc: stripTags(m[3] || '') });
      if (!raw.length) { // DDG lite 兜底
        var reL = /<a[^>]+class='result-link'[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        while ((m = reL.exec(text)) && raw.length < 30) raw.push({ url: m[1], name: stripTags(m[2]), desc: '' });
      }
    }
    var seen = {}, out = [];
    raw.forEach(function (r) {
      var url = cleanSearchUrl(r.url);
      if (!url || !r.name) return;
      var host = new URL(url).hostname.replace(/^www\./, '');
      if (seen[host]) return;
      var hay = (r.name + ' ' + host + ' ' + r.desc).toLowerCase();
      var score = 0;
      if (q && hay.indexOf(q) >= 0) score += 3;
      q.split(/\s+/).forEach(function (w) { if (w.length > 1 && hay.indexOf(w) >= 0) score += 1; });
      if (/(ai|智能|agent|chat|助手|大模型)/i.test(hay)) score += 1;
      if (score <= 0) return; // 与搜索词无关的过滤掉
      seen[host] = 1;
      out.push({ name: r.name.slice(0, 80), url: url, host: host, desc: r.desc.slice(0, 160), score: score });
    });
    return out.sort(function (a, b) { return b.score - a.score; }).slice(0, 8)
      .map(function (r) { return { name: r.name, url: r.url, host: r.host, desc: r.desc }; });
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
    findMentionedMembers:findMentionedMembers, searchMessages:searchMessages, detectLoginPage:detectLoginPage, detectEmbeddedBlocked:detectEmbeddedBlocked, aggregateWebState:aggregateWebState,
    parseSearchResults:parseSearchResults, cleanSearchUrl:cleanSearchUrl,
    I18N:I18N, normalizeLang:normalizeLang, t:t };
  root.WBCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
