// v0.6 纯逻辑：浏览器与 Node 测试共用（无 DOM 依赖）
(function (root) {
  'use strict';
  var TOOL_CATALOG = [
    // 国内：同一工具分 API / 网页 / 客户端形态，默认优先 API/CLI，网页版添加时选
    { id:'deepseek-api', region:'cn', name:'DeepSeek API', desc:'填 API 密钥即可用，单聊/群聊自动回复', type:'api', providerId:'deepseek', kind:'openai', base:'https://api.deepseek.com', model:'deepseek-flash' },
    { id:'deepseek-web', region:'cn', name:'DeepSeek 网页版', desc:'深度求索，网页版内嵌', type:'web', url:'https://chat.deepseek.com', providerId:'deepseek' },
    { id:'kimi-api', region:'cn', name:'Kimi API', desc:'月之暗面 API，填密钥进单聊/群聊', type:'api', providerId:'kimi', kind:'openai', base:'https://api.moonshot.cn/v1', model:'kimi-k3.1-pro' },
    { id:'kimi', region:'cn', name:'Kimi 网页版', desc:'月之暗面长文本，网页版内嵌', type:'web', url:'https://www.kimi.com' },
    { id:'qwen-api', region:'cn', name:'通义千问 API', desc:'阿里云百炼 API，填密钥进单聊/群聊', type:'api', providerId:'qwen', kind:'openai', base:'https://dashscope.aliyuncs.com/compatible-mode/v1', model:'qwen3.8-flash' },
    { id:'qwen', region:'cn', name:'通义千问 网页版', desc:'阿里云智能体，网页版内嵌', type:'web', url:'https://www.qianwen.com' },
    { id:'doubao', region:'cn', name:'豆包 网页版', desc:'字节跳动智能体，网页版内嵌', type:'web', url:'https://www.doubao.com/chat' },
    { id:'zhipu-api', region:'cn', name:'智谱清言 API', desc:'智谱 API，填密钥进单聊/群聊', type:'api', providerId:'zhipu', kind:'openai', base:'https://open.bigmodel.cn/api/paas/v4', model:'glm-5.3-flash' },
    { id:'zhipu', region:'cn', name:'智谱清言 网页版', desc:'智谱 AI，网页版内嵌', type:'web', url:'https://chatglm.cn' },
    { id:'workbuddy-cat', region:'cn', name:'WorkBuddy 客户端', desc:'腾讯智能体，客户端启动', type:'client', exeNames:['WorkBuddy.exe'] },
    { id:'dsh-cat', region:'cn', name:'DSH 客户端', desc:'DeepSeek Harness，客户端启动', type:'client', exeNames:['DeepSeek Harness.exe','dsh.exe'] },
    // 国外
    { id:'gemini-api', region:'global', name:'Gemini API', desc:'谷歌 API，填密钥进单聊/群聊自动回复', type:'api', providerId:'gemini', kind:'gemini', model:'gemini-3.8-flash' },
    { id:'gemini-cli', region:'global', name:'Gemini CLI', desc:'谷歌命令行智能体，进聊天/群聊', type:'cli', cliCommand:'gemini' },
    { id:'gemini-cat', region:'global', name:'Gemini 网页版', desc:'谷歌智能体，网页版内嵌', type:'web', url:'https://gemini.google.com/app', providerId:'gemini' },
    { id:'chatgpt-api', region:'global', name:'ChatGPT API', desc:'OpenAI API，填密钥进单聊/群聊', type:'api', providerId:'chatgpt', kind:'openai', base:'https://api.openai.com/v1', model:'gpt-6-luna' },
    { id:'chatgpt', region:'global', name:'ChatGPT 网页版', desc:'OpenAI，网页版内嵌', type:'web', url:'https://chatgpt.com' },
    { id:'claude-api', region:'global', name:'Claude API', desc:'Anthropic API，填密钥进单聊/群聊', type:'api', providerId:'claude', kind:'openai', base:'https://api.anthropic.com/v1', model:'claude-sonnet-5-5' },
    { id:'claude', region:'global', name:'Claude 网页版', desc:'Anthropic，网页版内嵌', type:'web', url:'https://claude.ai' },
    { id:'grok-api', region:'global', name:'Grok API', desc:'xAI API，填密钥进单聊/群聊', type:'api', providerId:'grok', kind:'openai', base:'https://api.x.ai/v1', model:'grok-4.3' },
    { id:'grok', region:'global', name:'Grok 网页版', desc:'xAI，网页版内嵌', type:'web', url:'https://grok.com' },
    { id:'muse-cat', region:'global', name:'Muse 网页版', desc:'Meta 智能体，网页版内嵌（无公开 API）', type:'web', url:'https://muse.ai' },
    { id:'antigravity-cat', region:'global', name:'Antigravity 客户端', desc:'谷歌开发智能体，客户端启动', type:'client', exeNames:['Antigravity.exe'] }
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
    var type = ['web','cli','client','api'].indexOf(raw.type) >= 0 ? raw.type : 'web';
    var id = String(raw.id || ('custom-tool-' + name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g,'-'))).replace(/^-+|-+$/g,'');
    var url = String(raw.url || '').trim();
    if (type === 'web' && url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
    return {
      id: id || ('custom-tool-' + Date.now()), name: name,
      desc: String(raw.desc || (type === 'web' ? '自定义网页工具' : type === 'cli' ? '自定义 CLI 工具' : type === 'api' ? 'API 工具，填密钥进单聊/群聊' : '自定义客户端工具')),
      type: type, url: type === 'web' ? url : '',
      cliCommand: type === 'cli' ? String(raw.cliCommand || raw.path || '').trim() : '',
      path: type === 'client' ? String(raw.path || '').trim() : '',
      exeNames: Array.isArray(raw.exeNames) ? raw.exeNames : (raw.path ? [String(raw.path).split(/[\\/]/).pop()] : []),
      icon: String(raw.icon || name.slice(0,1)).slice(0,2),
      color: /^#[0-9a-f]{6}$/i.test(raw.color || '') ? raw.color : '#0369a1',
      providerId: raw.providerId || (type === 'api' ? id : null),
      kind: raw.kind || (type === 'api' ? 'openai' : undefined),
      base: type === 'api' ? String(raw.base || '').replace(/\/$/, '') : '',
      model: type === 'api' ? String(raw.model || '') : '',
      custom: true, local: type === 'cli' || type === 'client', localOnly: type === 'client'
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
      // 设了群内名就只认群内名，避免同一模型在不同群里 @ 串人；没设才认模型名/短名
      var names = m.displayName ? [m.displayName] : [m.name, m.tool].filter(Boolean);
      names.slice().forEach(function(n){String(n).split(/[·/]/).forEach(function(part){part=part.trim();if(part&&names.indexOf(part)<0)names.push(part);});});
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

  // ---- v0.7.4 技能库：全部共享或指定智能体，调用时注入系统提示 ----
  var BUILTIN_SKILLS = [
    { id:'skill-weekly', name:'周报写作', desc:'把流水账整理成领导爱看的周报', scope:'all', agents:[], builtin:true,
      prompt:'写周报时按「本周成果（带数据）/ 下周计划 / 风险与需要的支持」三段输出，成果写结果不写过程，数字优先，没有数据就标注待补充，不要编造。' },
    { id:'skill-code-review', name:'代码审查', desc:'先找 bug 与边界，再谈风格', scope:'all', agents:[], builtin:true,
      prompt:'审查代码时先列正确性问题（bug、边界、并发、异常处理），再列安全与性能问题，最后才是风格建议；每条给出文件位置、影响和改法，没有把握的标注不确定。' },
    { id:'skill-brainstorm', name:'头脑风暴', desc:'先发散后收敛，给方案对比', scope:'all', agents:[], builtin:true,
      prompt:'头脑风暴时先问清目标与约束，再给 2-3 个方案对比（做法、成本、风险、适用场景），最后给推荐和下一步；不要一上来就写代码或拍板。' },
    { id:'skill-file-organize', name:'文件整理', desc:'分类、命名、去重有章法', scope:'all', agents:[], builtin:true,
      prompt:'整理文件时先按类型/项目/日期分类，命名用「日期-主题-版本」，重复文件先列清单确认再删，重要文件不直接删除、先移回收站或备份。' }
  ];
  function normalizeSkill(raw) {
    raw = raw || {};
    var name = String(raw.name || '').trim();
    if (!name) return null;
    var agents = Array.isArray(raw.agents) ? raw.agents.map(String).filter(Boolean) : [];
    return {
      id: String(raw.id || ('skill-' + Date.now())),
      name: name,
      desc: String(raw.desc || '').trim(),
      prompt: String(raw.prompt || '').trim(),
      scope: raw.scope === 'agents' ? 'agents' : 'all',
      agents: agents,
      builtin: !!raw.builtin
    };
  }
  // agentKeys: 该智能体的标识集合（工具 id / providerId / 工具::账号），任一命中即算指定
  function skillsForAgent(skills, agentKeys) {
    var keys = (Array.isArray(agentKeys) ? agentKeys : [agentKeys]).filter(Boolean).map(String);
    return (skills || []).map(normalizeSkill).filter(Boolean).filter(function (sk) {
      if (sk.scope === 'all') return true;
      return sk.agents.some(function (a) { return keys.indexOf(String(a)) >= 0; });
    });
  }
  function buildSkillPrompt(skills) {
    var list = (skills || []).map(normalizeSkill).filter(function (sk) { return sk && sk.prompt; });
    if (!list.length) return '';
    return '\n\n【已挂载技能】回答时遵循下面技能的要求：\n' +
      list.map(function (sk) { return '## ' + sk.name + '\n' + sk.prompt; }).join('\n\n');
  }
  // ---- v0.7.5 更新说明清洗：优先内置 CHANGELOG，不显示 PR 标题/Full Changelog ----
  function cleanReleaseNotes(text, changelog, version) {
    var hit = (changelog || []).find(function (c) { return c && c.version === version; });
    if (hit && hit.notes) return String(hit.notes).trim();
    var lines = String(text || '').replace(/<[^>]+>/g, '').replace(/\r\n/g, '\n').split('\n');
    var kept = lines.filter(function (line) {
      var t = line.trim();
      if (!t) return true;
      if (/^full changelog\s*:/i.test(t)) return false;
      if (/^what'?s changed$/i.test(t)) return false;
      if (/\bby\s+@\S+\s+in\s+#\d+\s*$/i.test(t)) return false;
      if (/^\*\s+.*\bby\s+@\S+\s+in\s+#\d+/i.test(t)) return false;
      if (/^#\d+\s*$/.test(t)) return false;
      return true;
    });
    return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  // ---- v0.7.5 已添加工具 / 密钥按工具迁移（纯逻辑） ----
  function filterAddedTools(tools, addedIds) {
    var ids = Array.isArray(addedIds) ? addedIds.map(String) : [];
    return (tools || []).filter(function (t) { return t && ids.indexOf(String(t.id)) >= 0; });
  }
  function migrateToolKeys(apiKeys, toolDefs, existingToolKeys) {
    var out = Object.assign({}, existingToolKeys || {});
    var defs = toolDefs || [];
    Object.keys(apiKeys || {}).forEach(function (pid) {
      var key = String(apiKeys[pid] || '').trim();
      if (!key) return;
      var tool = defs.find(function (t) { return t && t.type === 'api' && (t.providerId || t.id) === pid; });
      if (tool && !out[tool.id]) out[tool.id] = key;
    });
    return out;
  }
  function maskSecret(key) {
    var k = String(key || '');
    if (!k) return '未填写';
    if (k.length <= 8) return '••••••••';
    return k.slice(0, 3) + '••••••••' + k.slice(-4);
  }

  // ---- v0.8.0 现行模型 / 请求构造 / 会话列表 / 技能导入（纯逻辑） ----
  var MODEL_PRESETS = {
    deepseek:{defaultModel:'deepseek-flash',choices:['deepseek-flash','deepseek-v4-pro'],legacy:{'deepseek-chat':'deepseek-flash','deepseek-reasoner':'deepseek-v4-pro','deepseek-v4-flash':'deepseek-flash'}},
    gemini:{defaultModel:'gemini-3.8-flash',choices:['gemini-3.8-flash','gemini-4-hydrogen','gemini-4-neon','gemini-3.5-flash-lite'],legacy:{'gemini-2.0-flash':'gemini-3.8-flash','gemini-2.5-flash':'gemini-3.8-flash','gemini-1.5-flash':'gemini-3.8-flash'}},
    kimi:{defaultModel:'kimi-k3.1-pro',choices:['kimi-k3.1-pro','kimi-k3','kimi-k2.7-code'],legacy:{'moonshot-v1-8k':'kimi-k3.1-pro','moonshot-v1-32k':'kimi-k3.1-pro','moonshot-v1-128k':'kimi-k3.1-pro'}},
    qwen:{defaultModel:'qwen3.8-flash',choices:['qwen3.8-flash','qwen4-max','qwen3.8-max'],legacy:{'qwen-plus':'qwen3.8-flash','qwen-turbo':'qwen3.8-flash','qwen-max':'qwen4-max'}},
    zhipu:{defaultModel:'glm-5.3-flash',choices:['glm-5.3-flash','glm-5.3','glm-5.4'],legacy:{'glm-4-flash':'glm-5.3-flash','glm-4':'glm-5.3','glm-4-plus':'glm-5.3'}},
    chatgpt:{defaultModel:'gpt-6-luna',choices:['gpt-6-luna','gpt-5.6-luna','gpt-6.1-sol'],legacy:{'gpt-4o-mini':'gpt-6-luna','gpt-4o':'gpt-6.1-sol','gpt-4.1-mini':'gpt-6-luna'}},
    claude:{defaultModel:'claude-sonnet-5-5',choices:['claude-sonnet-5-5','claude-sonnet-5','claude-haiku-5-5'],legacy:{'claude-sonnet-4-5':'claude-sonnet-5-5','claude-3-5-sonnet-latest':'claude-sonnet-5-5'}},
    grok:{defaultModel:'grok-4.3',choices:['grok-4.3','grok-4.7'],legacy:{'grok-3-mini':'grok-4.3','grok-3':'grok-4.3','grok-2-latest':'grok-4.3'}}
  };
  function modelPreset(providerId){ return MODEL_PRESETS[String(providerId||'')] || null; }
  function resolveModel(providerId, stored, fallback){
    var preset=modelPreset(providerId);
    var model=String(stored||'').trim();
    if(preset&&model&&preset.legacy[model]) return preset.legacy[model];
    if(model) return model;
    var fb=String(fallback||'').trim();
    if(preset&&fb&&preset.legacy[fb]) return preset.legacy[fb];
    return fb || (preset?preset.defaultModel:'');
  }
  function providerInstanceId(toolId,account){ return String(toolId||'')+'::'+String(account||'账号1'); }
  function buildProviderRequest(p,messages,stream){
    p=p||{}; messages=Array.isArray(messages)?messages:[];
    var model=resolveModel(p.providerId,p.model);
    if(p.kind==='gemini'){
      var sys=messages.find(function(m){return m.role==='system';});
      var contents=messages.filter(function(m){return m.role!=='system';}).map(function(m){
        var parts=[{text:String(m.content||'')}];
        if(m.image){var mm=String(m.image).match(/^data:([^;]+);base64,(.*)$/);if(mm)parts.push({inlineData:{mimeType:mm[1],data:mm[2]}});}
        return {role:m.role==='assistant'?'model':'user',parts:parts};
      });
      var body={contents:contents};
      if(sys)body.systemInstruction={parts:[{text:String(sys.content||'')} ]};
      return {url:'https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',
        method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':p.key||''},body:body,model:model};
    }
    var base=String(p.base||'').replace(/\/$/,'');
    var msgs=messages.map(function(m){
      if(m.image)return {role:m.role,content:[{type:'text',text:String(m.content||'')},{type:'image_url',image_url:{url:m.image}}]};
      return {role:m.role,content:String(m.content||'')};
    });
    return {url:base+'/chat/completions',method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+(p.key||'')},
      body:{model:model,messages:msgs,stream:stream!==false},model:model};
  }
  function parseOpenAIStreamLine(line){
    var s=String(line||'').trim();
    if(s.indexOf('data:')!==0)return '';
    var data=s.slice(5).trim();
    if(!data||data==='[DONE]')return '';
    try{var j=JSON.parse(data);var c=j.choices&&j.choices[0];
      return (c&&c.delta&&c.delta.content)||(c&&c.message&&c.message.content)||'';}catch(e){return '';}
  }
  function parseProviderResponse(p,json){
    json=json||{};
    if(p&&p.kind==='gemini'){
      var cand=json.candidates&&json.candidates[0];
      var parts=cand&&cand.content&&cand.content.parts||[];
      return parts.map(function(x){return x.text||'';}).join('');
    }
    var c=json.choices&&json.choices[0];
    return (c&&c.message&&c.message.content)||(c&&c.delta&&c.delta.content)||json.output_text||'';
  }
  function routeGroupTargets(members,text){
    var mentioned=findMentionedMembers(members||[],text||'');
    var ordered=orderTargets(members||[],mentioned);
    return {mentionedKeys:mentioned,targets:ordered.targets,main:ordered.main,mainSummarizes:ordered.mainSummarizes};
  }
  function sessionPreview(messages){
    var list=Array.isArray(messages)?messages:[];
    for(var i=list.length-1;i>=0;i--){
      var m=list[i]||{}; var text=String(m.text||'').replace(/\s+/g,' ').trim();
      if(text)return ((m.who&&m.role!=='user')?(m.who+'：'):'')+text.slice(0,60);
    }
    return '还没有消息，点开开始聊';
  }
  function buildSessionList(input){
    input=input||{};
    var out=[];
    (input.solo||[]).forEach(function(s){
      out.push({id:s.id?('solo:'+s.id):('solo:'+s.tool+'::'+s.account),kind:'solo',tag:'对话',
        sessionId:s.id||'',tool:s.tool,account:s.account,modelId:s.modelId||((s.tool||'')+'::'+(s.account||'')),
        title:s.title||s.alias||s.account,alias:s.alias||'',preview:sessionPreview(s.messages),
        updatedAt:Number(s.updatedAt||0),messageCount:(s.messages||[]).length});
    });
    (input.groups||[]).forEach(function(g){
      var topics=(input.topics||[]).filter(function(t){return t.groupId===g.id;});
      var topic=topics.slice().sort(function(a,b){return Number(b.updatedAt||0)-Number(a.updatedAt||0);})[0]||null;
      out.push({id:'group:'+g.id,kind:'group',tag:'群聊',groupId:g.id,topicId:topic?topic.id:'',
        title:g.name,preview:topic?sessionPreview(topic.messages):'还没有消息，点开开始聊',
        updatedAt:Number(topic&&topic.updatedAt||g.updatedAt||0),messageCount:topic?(topic.messages||[]).length:0});
    });
    return out.sort(function(a,b){return b.updatedAt-a.updatedAt;});
  }
  function parseSkillImport(text,sourceName){
    var raw=String(text||'').trim();
    if(!raw)return null;
    var fallback=String(sourceName||'导入技能').replace(/\.(md|markdown|txt|json)$/i,'').split(/[\\/]/).pop().trim()||'导入技能';
    try{
      var j=JSON.parse(raw);
      if(j&&typeof j==='object'){
        var item=Array.isArray(j)?j[0]:(j.skill||j);
        if(item&&typeof item==='object'){
          return normalizeSkill({name:item.name||item.title||fallback,desc:item.desc||item.description||'',
            prompt:item.prompt||item.content||item.instructions||item.body||'',scope:item.scope,agents:item.agents});
        }
      }
    }catch(e){/* 不是 JSON，按 Markdown/纯文本 */}
    var name=fallback,desc='',body=raw;
    var fm=raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
    if(fm){
      body=fm[2].trim();
      fm[1].split('\n').forEach(function(line){
        var m=line.match(/^\s*(name|title|description|desc)\s*:\s*(.+?)\s*$/i);
        if(!m)return;
        var val=m[2].replace(/^['"]|['"]$/g,'');
        if(/^(name|title)$/i.test(m[1]))name=val; else desc=val;
      });
    }
    var h=body.match(/^#\s+(.+?)\s*\n+([\s\S]*)$/);
    if(h){ if(name===fallback)name=h[1].trim(); body=h[2].trim(); }
    if(!desc){
      var first=body.split(/\n\s*\n/)[0].replace(/^>\s*/,'').trim();
      if(first&&first.length<=80&&body.length>first.length)desc=first;
    }
    return normalizeSkill({name:name,desc:desc,prompt:body,scope:'all',agents:[]});
  }
  // ---- v0.8.1 模型实例：一个 key 一个模型，同类新增自动编号 ----
  function nextModelInstanceName(baseName, existingNames) {
    var base = String(baseName || '模型').trim() || '模型';
    var used = {};
    (existingNames || []).forEach(function (n) { used[String(n || '').trim().toLowerCase()] = 1; });
    if (!used[base.toLowerCase()]) return base;
    for (var i = 1; i < 1000; i++) {
      var candidate = base + '-' + String(i).padStart(2, '0');
      if (!used[candidate.toLowerCase()]) return candidate;
    }
    return base + '-' + Date.now();
  }
  function findDuplicateModelKey(instances, key, excludeId) {
    var wanted = String(key || '').trim();
    if (!wanted) return null;
    return (instances || []).find(function (x) {
      return x && String(x.id || '') !== String(excludeId || '') &&
        String(x.key || '').trim() === wanted;
    }) || null;
  }
  var I18N = {
    zh: { home:'首页', homeSub:'总览 · 点卡直达', tools:'本机', toolsSub:'本机软件启动', groups:'群聊 · 协作', groupsSub:'多智能体协作',
      addTool:'+ 添加工具', newGroup:'+ 新建群聊', settings:'设置', search:'搜索模型、本机、群、话题… Ctrl+K',
      homeTitle:'首页', homeDesc:'工具、群聊、功能都在这里，点卡直达', addedTools:'已添加工具', collabGroups:'协作群聊', features:'可用功能',
      open:'打开', launch:'启动', enter:'进入', pick:'挑选', view:'查看', language:'界面语言', pinned:'钉到顶栏的功能',
      convSearch:'搜索本群对话…', mainAgent:'主智能体', groupNameIn:'群内名', localAccess:'本机版接入说明' },
    en: { home:'Home', homeSub:'Overview · click a card', tools:'Local', toolsSub:'Launch local apps', groups:'Groups · Collaborate', groupsSub:'Multi-agent collaboration',
      addTool:'+ Add tool', newGroup:'+ New group', settings:'Settings', search:'Search models, local apps, groups, topics… Ctrl+K',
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
    cleanReleaseNotes:cleanReleaseNotes, filterAddedTools:filterAddedTools, migrateToolKeys:migrateToolKeys, maskSecret:maskSecret,
    BUILTIN_SKILLS:BUILTIN_SKILLS, normalizeSkill:normalizeSkill, skillsForAgent:skillsForAgent, buildSkillPrompt:buildSkillPrompt,
    MODEL_PRESETS:MODEL_PRESETS, modelPreset:modelPreset, resolveModel:resolveModel, providerInstanceId:providerInstanceId,
    buildProviderRequest:buildProviderRequest, parseOpenAIStreamLine:parseOpenAIStreamLine, parseProviderResponse:parseProviderResponse,
    routeGroupTargets:routeGroupTargets, buildSessionList:buildSessionList, parseSkillImport:parseSkillImport,
    nextModelInstanceName:nextModelInstanceName, findDuplicateModelKey:findDuplicateModelKey,
    I18N:I18N, normalizeLang:normalizeLang, t:t };
  root.WBCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
