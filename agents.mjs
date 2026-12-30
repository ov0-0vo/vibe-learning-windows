// Vibe Learning Windows：本机智能体适配层。
// 所有命令行智能体都从这一处启动：输入是一段提示词（stdin），输出边写边交出文字（onDelta），
// 查资料时报个状态（onStatus），最后给出全文。返回 { done, kill }。
//
// 内置：claude（Claude Code）、opencode（OpenCode）、
//       deepseekharness（DeepSeek Harness / dsh）、codex、qwen（Qwen Code）。
// 另可在数据目录 settings.json 里指定 agent、agentCommand、agentArgs、agentModel、agents（自定义）。

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';

const HOME = os.homedir();
const IS_WIN = process.platform === 'win32';
const READ_ANYWHERE = 'Read,Grep,Glob';

export const AGENT_IDS = ['claude', 'opencode', 'deepseekharness', 'codex', 'qwen'];
export const AGENT_LABELS = {
  claude: 'Claude',
  opencode: 'OpenCode',
  deepseekharness: 'DeepSeek Harness',
  codex: 'Codex',
  qwen: 'Qwen',
};

// ---------- 设置 ----------
export function readSettings(ROOT) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(ROOT, 'settings.json'), 'utf8'));
    return s && typeof s === 'object' ? s : {};
  } catch { return {}; }
}

export function writeSettings(ROOT, patch) {
  const s = readSettings(ROOT);
  const next = { ...s, ...patch };
  const file = path.join(ROOT, 'settings.json');
  fs.mkdirSync(ROOT, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n');
  fs.renameSync(tmp, file);
  return next;
}

// ---------- 找命令 ----------
function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}
function runnable(p) {
  if (!isFile(p)) return false;
  // Windows 上 Node 不能直接 spawn 没有扩展名的 bash 脚本或 .ps1
  return !IS_WIN || /\.(exe|cmd|bat)$/i.test(p);
}
function which(cmd) {
  if (!cmd) return '';
  let out = '';
  try {
    out = execFileSync(IS_WIN ? 'where.exe' : 'which', [cmd], {
      encoding: 'utf8', timeout: 3000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim().split(/\r?\n/).map((s) => s.trim()).find(runnable) || '';
  } catch { /* 不在 PATH 里 */ }
  return out;
}
// Windows 的 npm 全局命令是 .cmd，Node 直接 spawn .cmd 需要走 cmd.exe
function pick(bin, dirs) {
  for (const d of dirs) {
    for (const name of IS_WIN ? [`${bin}.cmd`, `${bin}.exe`, `${bin}.bat`] : [bin]) {
      const p = path.join(d, name);
      if (runnable(p)) return p;
    }
  }
  return '';
}
const NPM_GLOBAL = [path.join(HOME, 'AppData', 'Roaming', 'npm'), path.join(HOME, '.npm-global', 'bin')];

// 返回某个智能体的可执行文件；找不到返回 ''
export function locateAgent(id, env = process.env) {
  if (id === 'claude') return pick('claude', NPM_GLOBAL) || which('claude') || pick('claude', [path.join(HOME, '.local', 'bin'), path.join(HOME, '.claude', 'local')]);
  if (id === 'opencode') {
    // OpenCode V2 桌面版把命令行放在 %LOCALAPPDATA%\Programs\ai.opencode.desktop\opencode-cli.exe
    const desktopRoots = [
      process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'ai.opencode.desktop'),
      process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'ai.opencode.desktop'),
      process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'ai.opencode.desktop'),
    ].filter(Boolean);
    for (const d of desktopRoots) {
      for (const name of ['opencode-cli.exe', 'opencode.exe', 'bin\\opencode.cmd']) {
        const p = path.join(d, name);
        if (isFile(p)) return p;
      }
    }
    return pick('opencode', [path.join(HOME, '.opencode', 'bin'), ...NPM_GLOBAL]) || which('opencode')
      || pick('opencode-cli', NPM_GLOBAL) || which('opencode-cli');
  }
  if (id === 'deepseekharness') {
    return pick('dsh', [path.join(HOME, '.dsh', 'bin'), ...NPM_GLOBAL]) || which('dsh')
      || pick('deepseekharness', NPM_GLOBAL) || which('deepseekharness');
  }
  if (id === 'codex') return pick('codex', NPM_GLOBAL) || which('codex');
  if (id === 'qwen') return pick('qwen', NPM_GLOBAL) || which('qwen');
  return '';
}

export function listAgents(ROOT, env = process.env) {
  const s = readSettings(ROOT);
  const custom = s.agents && typeof s.agents === 'object' ? s.agents : {};
  const out = [];
  for (const id of AGENT_IDS) {
    const cmd = locateAgent(id, env);
    out.push({ id, label: AGENT_LABELS[id], available: !!cmd, command: cmd || '' });
  }
  for (const [id, def] of Object.entries(custom)) {
    if (!def || typeof def !== 'object' || typeof def.command !== 'string') continue;
    out.push({ id, label: def.label || id, available: isFile(def.command) || !!which(def.command), command: def.command });
  }
  return out;
}

// 当前选中的智能体：settings.agent > 环境变量 > 按 agentOrder 找第一个装了的
export function currentAgent(ROOT, env = process.env) {
  const s = readSettings(ROOT);
  const custom = s.agents && typeof s.agents === 'object' ? s.agents : {};
  const chosen = String(env.VIBE_LEARNING_AGENT || s.agent || '').trim();
  if (chosen && (AGENT_IDS.includes(chosen) || custom[chosen])) {
    const cmd = custom[chosen]?.command || locateAgent(chosen, env);
    return {
      id: chosen,
      label: custom[chosen]?.label || AGENT_LABELS[chosen] || chosen,
      command: cmd || (custom[chosen]?.command ?? ''),
      def: custom[chosen] || null,
      settings: s,
    };
  }
  const order = Array.isArray(s.agentOrder) && s.agentOrder.length ? s.agentOrder : AGENT_IDS;
  for (const id of [...order, ...AGENT_IDS.filter((x) => !order.includes(x))]) {
    const cmd = locateAgent(id, env);
    if (cmd) return { id, label: AGENT_LABELS[id] || id, command: cmd, def: null, settings: s };
  }
  // 一个都没装：仍然返回 claude，页面上给出「找不到命令」的提示
  return { id: 'claude', label: AGENT_LABELS.claude, command: 'claude', def: null, settings: s, missing: true };
}

// 当前智能体选的模型：按智能体分开记，免得从 OpenCode 换到 Claude 时把模型名串过去；
// 旧 settings.json 里的 agentModel 仍然认（没有 agentModels 对应项时兜底）
export function currentModel(ROOT, agentId) {
  const s = readSettings(ROOT);
  const id = agentId || currentAgent(ROOT).id;
  const map = s.agentModels && typeof s.agentModels === 'object' ? s.agentModels : {};
  return String(map[id] ?? s.agentModel ?? '').trim();
}

// ---------- 可选模型 ----------
const MODEL_CACHE = new Map();
const MODEL_LINE = /^[A-Za-z0-9_.@-]+(?:\/[A-Za-z0-9_.@-]+)+$/;

function capture(command, args, timeout = 8000) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnCli(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch { return resolve(''); }
    let out = '';
    const timer = setTimeout(() => killProcess(child), timeout);
    child.stdout.on('data', (b) => { out += b; if (out.length > 200000) killProcess(child); });
    child.stderr.on('data', () => {});
    child.on('error', () => { clearTimeout(timer); resolve(''); });
    child.on('close', () => { clearTimeout(timer); resolve(out); });
  });
}

// 列出某个智能体可选的模型。OpenCode 用 `opencode models`，Claude Code 用固定别名。
// 取不到就返回空列表，页面上仍可自己填模型名；缓存一分钟，点开模型按钮时可 force 刷新
export async function listModels(ROOT, agentId, force = false) {
  const s = readSettings(ROOT);
  const custom = s.agents && typeof s.agents === 'object' ? s.agents : {};
  let id = agentId || currentAgent(ROOT).id;
  let command = id === currentAgent(ROOT).id ? currentAgent(ROOT).command : '';
  if (custom[id]?.command) command = String(custom[id].command);
  else if (!command) command = locateAgent(id, process.env);
  if (!command) return [];
  const key = id + '|' + command;
  const hit = MODEL_CACHE.get(key);
  if (!force && hit && Date.now() - hit.at < 60000) return hit.models;
  let models = [];
  if (id === 'claude' || id === 'qwen') {
    models = ['opus', 'sonnet', 'haiku'];
  } else if (id === 'opencode') {
    const out = await capture(command, ['models']);
    models = [...new Set(out.split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0]).filter((l) => MODEL_LINE.test(l)))].slice(0, 300);
  }
  // 没取到就别缓存空列表，免得一次启动慢就让用户一分钟内都看不到模型
  if (models.length) MODEL_CACHE.set(key, { at: Date.now(), models });
  else MODEL_CACHE.delete(key);
  return models;
}

// ---------- Windows 启动子进程 ----------
function quoteCmd(s) {
  const v = String(s ?? '');
  return /[\s&|^<>"']/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}

function spawnCli(command, args, opts) {
  if (IS_WIN && /\.(cmd|bat)$/i.test(command)) {
    // Node 默认会把参数里的引号转成 \"，cmd.exe 不认；用 windowsVerbatimArguments + call 处理带空格的 .cmd 路径
    const line = ['call', quoteCmd(command), ...args.map(quoteCmd)].join(' ');
    return spawn('cmd.exe', ['/d', '/s', '/c', line], { ...opts, windowsVerbatimArguments: true });
  }
  return spawn(command, args, opts);
}

function spawnAgentProcess(command, args, { cwd, env }) {
  return spawnCli(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
}

function killProcess(child) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  if (IS_WIN) {
    try { spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }); } catch { /* 已经退出 */ }
  }
  try { child.kill('SIGTERM'); } catch { /* 已经退出 */ }
}

// ---------- 权限边界 ----------
// 在项目目录下写一份只给这次提问用的配置，限制智能体：能读、能搜、能上网，只能写 files/，不能运行命令
function writeOpencodeConfig(cwd, wide, sourceDirs) {
  const file = path.join(cwd, 'opencode.json');
  const rules = [
    { action: '*', resource: '*', effect: 'deny' },
    { action: 'read', resource: '*', effect: 'allow' },
    { action: 'glob', resource: '*', effect: 'allow' },
    { action: 'grep', resource: '*', effect: 'allow' },
    { action: 'webfetch', resource: '*', effect: 'allow' },
    { action: 'websearch', resource: '*', effect: 'allow' },
    { action: 'edit', resource: 'files/*', effect: 'allow' },
  ];
  if (!wide) rules.unshift({ action: 'external_directory', resource: '*', effect: 'deny' });
  else rules.unshift({ action: 'external_directory', resource: '*', effect: 'allow' });
  for (const d of sourceDirs) {
    const glob = d.replace(/\\/g, '/').replace(/\/$/, '') + '/*';
    rules.unshift({ action: 'read', resource: glob, effect: 'allow' });
  }
  const cfg = {
    '//': '由 Vibe Learning Windows 生成，仅用于本学习项目的权限边界',
    permissions: rules,
    // OpenCode v1 兼容字段
    permission: {
      read: wide ? 'allow' : 'ask',
      edit: 'ask',
      bash: 'deny',
      webfetch: 'allow',
    },
  };
  try {
    // 只有我们生成的文件才覆盖，不碰项目里原有的配置
    const old = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (old && old['//'] !== cfg['//']) return;
  } catch { /* 没有文件，写一个 */ }
  try { fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n'); } catch { /* 只读目录就算了 */ }
}

// ---------- 解析各智能体的输出 ----------
function makeParser(mode, { onDelta, onStatus, finish }) {
  let text = '';
  let finalText = '';
  let assistantText = '';
  let settled = false;
  const delta = (s) => {
    if (!s || settled) return;
    text += s;
    onDelta(s);
  };
  const reset = () => {
    if (!settled) { text = ''; assistantText = ''; onStatus('在查资料'); }
  };
  const done = (o) => { if (!settled) { settled = true; finish(o); } };
  const fail = (msg, code) => done({ error: code || 'upstream_error', message: String(msg || '').slice(0, 400), text });
  // Claude Code 的 assistant 消息把正文放在 message.content 里；
  // 有些版本不给 stream_event 增量，得从完整消息里取正文
  const messageText = (content) => Array.isArray(content)
    ? content.filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text).join('')
    : '';
  // 失败详情在 result.errors 里，result 字段常常是空的；取出来才能认出「未登录」「额度」等错误
  const resultError = (o) => {
    const errs = Array.isArray(o.errors) ? o.errors.filter(Boolean).join('; ') : (typeof o.errors === 'string' ? o.errors : '');
    return errs || (typeof o.result === 'string' && o.result ? o.result : '') || o.subtype || '';
  };

  return {
    get text() { return finalText || text; },
    get settled() { return settled; },
    cancel(o) { done(o); },
    line(raw) {
      if (settled) return;
      const clean = raw.replace(/^\ufeff/, '').replace(/\x1b\[[0-9;]*m/g, '');
      const line = clean.trim();
      if (!line) return;
      let o;
      try { o = JSON.parse(line); } catch {
        if (mode === 'plain' || mode === 'auto') delta(clean);
        return;
      }
      if (!o || typeof o !== 'object') { if (mode === 'plain') delta(clean); return; }
      if (mode === 'plain') { delta(clean); return; }
      if (mode === 'claude' || mode === 'claude-json') {
        if (o.type === 'stream_event') {
          if (o.event?.type === 'content_block_delta' && o.event.delta?.type === 'text_delta') delta(o.event.delta.text);
        } else if (o.type === 'assistant' && Array.isArray(o.message?.content)) {
          if (o.message.content.some((c) => c?.type === 'tool_use')) reset();
          else assistantText = messageText(o.message.content);
        } else if (o.type === 'result') {
          if (o.is_error || o.subtype !== 'success') {
            const msg = resultError(o);
            fail(msg, errorCode(msg));
          } else {
            // 有些版本不给 stream_event 增量，只在 assistant 里给完整正文
            const answer = typeof o.result === 'string' && o.result ? o.result : (assistantText || text);
            if (!text && answer) delta(answer);
            done({ text: answer });
          }
        } else if (o.type === 'error') {
          fail(o.error?.message || o.message || '智能体出错了');
        }
      } else if (mode === 'opencode' || mode === 'opencode-json') {
        if (o.type === 'text' && typeof o.part?.text === 'string') delta(o.part.text);
        else if (o.type === 'tool_use') reset();
        else if (o.type === 'error') fail(o.error?.message || 'OpenCode 出错了');
        else if (o.type === 'step_finish' && o.error) fail(o.error.message || 'OpenCode 出错了');
      } else if (mode === 'dsh' || mode === 'dsh-json') {
        if (o.type === 'text' && typeof o.text === 'string') delta(o.text);
        else if (o.type === 'tool_call') reset();
        else if (o.type === 'error') fail(o.message);
        else if (o.type === 'final' && typeof o.text === 'string') { finalText = o.text; done({ text: o.text }); }
      } else if (mode === 'codex' || mode === 'codex-json') {
        if (o.type === 'item.completed' && o.item?.type === 'agent_message' && typeof o.item.text === 'string') delta(o.item.text);
        else if (o.type === 'item.started' && o.item?.type === 'command_execution') onStatus('在查资料');
        else if (o.type === 'error' && o.message) fail(o.message);
      } else if (mode === 'auto') {
        // 自定义智能体：尽量认常见的几种格式
        if (o.type === 'result' && typeof o.result === 'string') done({ text: o.result });
        else if (o.type === 'text' && typeof o.part?.text === 'string') delta(o.part.text);
        else if (o.type === 'text' && typeof o.text === 'string') delta(o.text);
        else if (o.type === 'final' && typeof o.text === 'string') done({ text: o.text });
        else if (o.type === 'delta' && typeof o.text === 'string') delta(o.text);
        else if (o.type === 'error') fail(o.error?.message || o.message);
        else delta(clean);
      }
    },
    // 有些智能体一次输出一大段 JSON
    whole(raw) {
      if (settled) return;
      const s = raw.replace(/^\ufeff/, '').trim();
      if (!s) return;
      try {
        let parsed;
        try { parsed = JSON.parse(s); }
        catch { parsed = s.split(/(?<=\})(?=\{)/).map((part) => JSON.parse(part)); }
        const items = parsed.flatMap((o) => Array.isArray(o) ? o : [o]);
        let answer = '';
        for (const it of items) {
          if (it?.type === 'result') {
            if (it.is_error || (it.subtype && it.subtype !== 'success')) {
              const msg = resultError(it);
              fail(msg, errorCode(msg));
              return;
            }
            if (typeof it.result === 'string') answer = it.result;
          } else if (it?.type === 'assistant' && Array.isArray(it.message?.content)) {
            const t = messageText(it.message.content);
            if (it.message.content.some((c) => c?.type === 'tool_use')) onStatus('在查资料');
            else if (t) answer = t;
          } else if (typeof it?.text === 'string' && !answer) answer = it.text;
        }
        if (answer) { delta(answer); done({ text: answer }); }
        else if (mode === 'plain') delta(s);
      } catch {
        // 不是整块 JSON，按行已经处理过；plain 模式把原文交出去
        if (mode === 'plain') delta(s);
      }
    },
    finishOnClose(code, stderr) {
      if (settled) return;
      if (stderr.trim()) console.error(new Date().toISOString(), 'agent stderr：', stderr.trim().slice(-800));
      if (code && code !== 0 && !text) fail(stderr || `智能体退出码 ${code}`, errorCode(stderr));
      else done(text ? { text } : { error: 'upstream_error', message: stderr.trim().slice(-400) || '没有拿到回答', text });
    },
  };
}

export function errorCode(msg) {
  const s = String(msg ?? '');
  if (/not logged in|not signed in|log ?in|sign ?in|\/login|auth|credential|api key|401|未登录|登录|鉴权|token/i.test(s)) return 'session_expired';
  if (/ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|Unable to connect|fetch failed|network|socket hang up|timed? ?out|连接|超时|代理/i.test(s)) return 'network';
  if (/rate.?limit|usage limit|limit reached|overloaded|429|529|额度|上限|配额/i.test(s)) return 'rate_limited';
  if (/prompt is too long|too long|context length|太长/i.test(s)) return 'prompt_too_large';
  return 'upstream_error';
}

// ---------- 启动 ----------
// opts: { ROOT, prompt, cwd, tools: 'learn'|'research'|'none', sourceDirs, system, onDelta, onStatus }
export function startAgent(opts) {
  const { ROOT, prompt, cwd, tools, sourceDirs = [], system = '', onDelta = () => {}, onStatus = () => {} } = opts;
  const agent = currentAgent(ROOT);
  const s = agent.settings;
  const wide = tools !== 'none' && s.readAnywhere === true;
  const body = (system ? system + '\n\n' : '') + prompt;

  let command = agent.command;
  let args = [];
  let mode = 'auto';
  let inputMode = 'stdin';
  let env = { ...process.env };
  // 从 Claude Code / OpenCode 里启动时带上这些，子进程会以为自己是嵌套会话
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_CHILD_SESSION',
    'CLAUDE_CODE_SESSION_ATTENDED', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN',
    'CLAUDE_CODE_EXECPATH', 'CLAUDE_PID', 'CLAUDE_EFFORT', 'OPENCODE_SESSION_ID', 'OPENCODE_SERVER_PASSWORD']) delete env[k];

  const model = currentModel(ROOT, agent.id) || String(agent.def?.model || '').trim();
  const extra = Array.isArray(s.agentArgs) ? s.agentArgs : (Array.isArray(agent.def?.args) ? agent.def.args : []);
  const t = tools === 'none' ? null : (tools === 'research'
    ? { allow: 'WebSearch,WebFetch', toolList: 'Read,Grep,Glob,WebSearch,WebFetch' }
    : { allow: 'WebSearch,WebFetch,Edit(./files/**)', toolList: 'Read,Grep,Glob,WebSearch,WebFetch,Write,Edit' });

  if (agent.def) {
    // 自定义智能体
    command = agent.def.command;
    mode = agent.def.mode || 'auto';
    inputMode = agent.def.input || 'stdin';
    args = [...(Array.isArray(agent.def.args) ? agent.def.args : []), ...extra];
  } else if (agent.id === 'claude') {
    mode = 'claude';
    const access = t ? ['--allowedTools', wide ? READ_ANYWHERE + ',' + t.allow : t.allow,
      ...sourceDirs.flatMap((d) => ['--add-dir', d]), '--permission-mode', 'dontAsk'] : [];
    args = ['-p', '--safe-mode', '--tools', t ? t.toolList : '', ...access,
      '--strict-mcp-config', '--no-session-persistence',
      '--model', model || 'opus', '--effort', 'high',
      '--output-format', 'stream-json', '--include-partial-messages', '--verbose', ...extra];
  } else if (agent.id === 'opencode') {
    mode = 'opencode';
    writeOpencodeConfig(cwd, wide, sourceDirs);
    // 提示词走 stdin，避免 Windows 命令行长度限制和引号问题
    args = ['run', '--format', 'json', '--auto', '--archived', ...(model ? ['--model', model] : []), ...extra];
  } else if (agent.id === 'deepseekharness') {
    mode = 'dsh';
    args = ['--profile', 'headless', '--json', ...extra];
  } else if (agent.id === 'codex') {
    mode = 'codex';
    args = ['exec', '--json', '-s', 'read-only', ...(model ? ['-m', model] : []), ...extra];
  } else if (agent.id === 'qwen') {
    mode = 'claude';
    const access = t ? ['--allowedTools', wide ? READ_ANYWHERE + ',' + t.allow : t.allow,
      ...sourceDirs.flatMap((d) => ['--add-dir', d]), '--permission-mode', 'dontAsk'] : [];
    args = ['-p', '--tools', t ? t.toolList : '', ...access,
      '--no-session-persistence', '--output-format', 'stream-json', '--include-partial-messages', ...extra];
  }

  if (inputMode === 'arg') args = [...args, body];

  let child;
  try {
    child = spawnAgentProcess(command, args, { cwd, env });
  } catch (e) {
    return { done: Promise.resolve({ error: 'no_cli', message: e.message, text: '' }), kill: () => {} };
  }

  let stderr = '';
  let settled;
  const done = new Promise((r) => { settled = r; });
  const parser = makeParser(mode, { onDelta, onStatus, finish: settled });
  child.on('error', (e) => settled({ error: e.code === 'ENOENT' ? 'no_cli' : 'upstream_error', message: e.message, text: '' }));
  child.stdin.on('error', () => {});
  if (inputMode === 'stdin') child.stdin.end(body);
  else child.stdin.end();
  child.stderr.on('data', (b) => { stderr = (stderr + b).slice(-4000); });

  let stdout = '';
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      stdout += line + '\n';
      parser.line(line);
    }
  });
  child.on('close', (code) => {
    if (parser.settled) return;
    if (mode === 'codex-json') parser.whole(stdout + buf);
    if (parser.settled) return;
    if (buf.trim()) { stdout += buf; parser.line(buf); }
    parser.finishOnClose(code, stderr);
  });

  return {
    done,
    label: agent.label,
    id: agent.id,
    kill: () => {
      if (parser.settled) return;
      parser.cancel({ error: 'cancelled', text: parser.text });
      killProcess(child);
    },
  };
}
