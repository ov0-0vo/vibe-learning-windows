// Vibe Learning Windows：本机智能体适配层。
// 所有命令行智能体都从这一处启动：输入是一段提示词（stdin），输出边写边交出文字（onDelta），
// 查资料时报个状态（onStatus），最后给出全文。返回 { done, kill }。
//
// 内置：claude（Claude Code）、opencode（OpenCode）、workbuddy（WorkBuddy / CodeBuddy）、
//       deepseekharness（DeepSeek Harness / dsh）、codex、qwen（Qwen Code）。
// 另可在数据目录 settings.json 里指定 agent、agentCommand、agentArgs、agentModel、agents（自定义）。

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';

const HOME = os.homedir();
const IS_WIN = process.platform === 'win32';
const READ_ANYWHERE = 'Read,Grep,Glob';

export const AGENT_IDS = ['claude', 'opencode', 'workbuddy', 'deepseekharness', 'codex', 'qwen'];
export const AGENT_LABELS = {
  claude: 'Claude',
  opencode: 'OpenCode',
  workbuddy: 'WorkBuddy',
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
function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}
function unique(list) {
  return [...new Set(list.filter(Boolean).map((p) => path.resolve(p)))];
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
const PROGRAM_FILES = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);

function workbuddyRoots(env) {
  const roots = [
    env.WORKBUDDY_HOME,
    env.WORKBUDDY_CLI_PATH && path.dirname(path.dirname(path.dirname(path.dirname(path.dirname(env.WORKBUDDY_CLI_PATH))))),
    ...PROGRAM_FILES.flatMap((p) => [path.join(p, 'Programs', 'WorkBuddy'), path.join(p, 'WorkBuddy'), path.join(p, 'CodeBuddy')]),
    path.join(HOME, 'WorkBuddy'),
  ].filter(Boolean);
  // 从 Windows 注册表里找 WorkBuddy 的安装位置（卸载表里通常会写）
  if (IS_WIN) {
    for (const key of ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall', 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall']) {
      try {
        // 先用 /k 找名字里带 WorkBuddy / CodeBuddy 的卸载项，再读该项的 InstallLocation
        const found = execFileSync('reg.exe', ['query', key, '/s', '/f', 'WorkBuddy', '/k'], {
          encoding: 'utf8', timeout: 2500, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
        }).split(/\r?\n/).map((s) => s.trim()).filter((s) => /^HKEY_/.test(s));
        for (const sub of found) {
          const text = execFileSync('reg.exe', ['query', sub], {
            encoding: 'utf8', timeout: 2000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
          }).replace(/%([^%]+)%/g, (m, k) => process.env[k] ?? m);
          for (const line of text.split(/\r?\n/)) {
            const m = /^\s*(InstallLocation|DisplayIcon|UninstallString)\s+REG_(?:SZ|EXPAND_SZ)\s+(.+)$/i.exec(line);
            if (!m) continue;
            let v = m[2].trim();
            if (v.startsWith('"')) v = v.slice(1, v.indexOf('"', 1));
            else if (m[1].toLowerCase() !== 'installlocation') v = v.replace(/\s+\/.*$/, '').replace(/,\d+$/, '').trim();
            v = v.replace(/[\\/](?:WorkBuddy|CodeBuddy CN)(?:-app)?\.exe$/i, '');
            if (v) roots.push(v);
          }
        }
      } catch { /* 注册表读不到就算了 */ }
    }
  }
  return unique(roots);
}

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
  if (id === 'workbuddy') {
    const explicit = env.WORKBUDDY_CLI_PATH || env.CODEBUDDY_CLI_PATH;
    if (explicit && isFile(explicit)) return explicit;
    const seg = ['resources', 'app.asar.unpacked', 'cli', 'bin'];
    for (const root of workbuddyRoots(env)) {
      const vs = path.join(root, 'versions');
      if (isDir(vs)) {
        const vers = fs.readdirSync(vs).sort().reverse();
        for (const v of vers) {
          for (const name of ['codebuddy.cmd', 'codebuddy.exe', 'codebuddy', 'workbuddy.cmd', 'workbuddy.exe']) {
            const p = path.join(vs, v, ...seg, name);
            if (isFile(p) && !p.endsWith('.ps1')) return p;
          }
        }
      }
      for (const name of ['codebuddy.cmd', 'codebuddy.exe', 'codebuddy', 'workbuddy.cmd', 'workbuddy.exe']) {
        const p = path.join(root, ...seg, name);
        if (isFile(p) && !p.endsWith('.ps1')) return p;
      }
      // WorkBuddy Code CN（Inno Setup 安装）把 CLI 放在 <安装目录>\bin\buddycn.cmd
      // Windows 上只能直接启动 .cmd/.exe，别选没有扩展名的 bash 脚本
      const binNames = IS_WIN ? ['buddycn.cmd', 'buddycn.exe', 'codebuddy.cmd', 'codebuddy.exe'] : ['buddycn', 'codebuddy'];
      for (const name of binNames) {
        const p = path.join(root, 'bin', name);
        if (isFile(p)) return p;
      }
    }
    return pick('buddycn', NPM_GLOBAL) || which('buddycn')
      || pick('codebuddy', NPM_GLOBAL) || which('codebuddy') || pick('workbuddy', NPM_GLOBAL) || which('workbuddy');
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

// ---------- Windows 启动子进程 ----------
function quoteCmd(s) {
  const v = String(s ?? '');
  return /[\s&|^<>"']/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}

function spawnAgentProcess(command, args, { cwd, env }) {
  if (IS_WIN && /\.(cmd|bat)$/i.test(command)) {
    // Node 默认会把参数里的引号转成 \"，cmd.exe 不认；用 windowsVerbatimArguments + call 处理带空格的 .cmd 路径
    const line = ['call', quoteCmd(command), ...args.map(quoteCmd)].join(' ');
    return spawn('cmd.exe', ['/d', '/s', '/c', line], {
      cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, windowsVerbatimArguments: true,
    });
  }
  return spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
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

// WorkBuddy 独立 CLI 的登录 token：桥接登录过就直接复用，不打印、不写日志
function workbuddyEnv(env) {
  if (env.CODEBUDDY_AUTH_TOKEN) return env;
  const f = path.join(HOME, 'AppData', 'Local', 'workbuddy-subagent-bridge', 'auth.json');
  try {
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (typeof j?.accessToken === 'string' && j.accessToken) return { ...env, CODEBUDDY_AUTH_TOKEN: j.accessToken };
    if (typeof j?.token === 'string' && j.token) return { ...env, CODEBUDDY_AUTH_TOKEN: j.token };
  } catch { /* 没有，让用户自己登录 */ }
  return env;
}

// ---------- 解析各智能体的输出 ----------
function makeParser(mode, { onDelta, onStatus, finish }) {
  let text = '';
  let finalText = '';
  let settled = false;
  const delta = (s) => {
    if (!s || settled) return;
    text += s;
    onDelta(s);
  };
  const reset = () => {
    if (!settled) { text = ''; onStatus('在查资料'); }
  };
  const done = (o) => { if (!settled) { settled = true; finish(o); } };
  const fail = (msg, code) => done({ error: code || 'upstream_error', message: String(msg || '').slice(0, 400), text });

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
      if (mode === 'claude' || mode === 'claude-json' || mode === 'workbuddy') {
        if (o.type === 'stream_event') {
          if (o.event?.type === 'content_block_delta' && o.event.delta?.type === 'text_delta') delta(o.event.delta.text);
        } else if (o.type === 'assistant' && Array.isArray(o.message?.content)) {
          if (o.message.content.some((c) => c?.type === 'tool_use')) reset();
        } else if (o.type === 'result') {
          if (o.is_error || o.subtype !== 'success') fail(o.result ?? o.subtype, errorCode(o.result ?? o.subtype));
          else done({ text: typeof o.result === 'string' && o.result ? o.result : text });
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
    // 有些智能体（WorkBuddy 的 --output-format json）一次输出一大段 JSON
    whole(raw) {
      if (settled) return;
      const s = raw.replace(/^\ufeff/, '').trim();
      if (!s) return;
      try {
        const o = JSON.parse(s);
        const items = Array.isArray(o) ? o : [o];
        let answer = '';
        for (const it of items) {
          if (it?.type === 'result' && typeof it.result === 'string') answer = it.result;
          else if (it?.type === 'assistant' && Array.isArray(it.message?.content)) {
            answer = it.message.content.filter((c) => c?.type === 'text').map((c) => c.text).join('');
            if (it.message.content.some((c) => c?.type === 'tool_use')) onStatus('在查资料');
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

  const model = String(s.agentModel || agent.def?.model || '').trim();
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
  } else if (agent.id === 'workbuddy') {
    mode = 'workbuddy'; // 先按行收，结束时再按整块 JSON 兜底
    env = workbuddyEnv(env);
    if (/buddycn/i.test(path.basename(command))) {
      // WorkBuddy Code CN（VS Code 内核）：buddycn --cli -- -p --output-format stream-json
      const access = t ? [
        ...(wide ? [READ_ANYWHERE, t.allow] : t.allow).split(',').flatMap((r) => ['--allowedTools', r]),
        ...sourceDirs.flatMap((d) => ['--add-dir', d]),
        '--permission-mode', 'dontAsk',
      ] : [];
      args = ['--cli', '--', '-p', '--output-format', 'stream-json', ...access,
        ...(model ? ['--model', model] : []), ...extra];
    } else {
      const access = t ? ['--allowedTools', wide ? READ_ANYWHERE + ',' + t.allow : t.allow,
        ...sourceDirs.flatMap((d) => ['--add-dir', d]), '--permission-mode', 'dontAsk'] : [];
      args = ['-p', ...(t ? ['--tools', t.toolList] : []), ...access,
        '--no-session-persistence', '--output-format', 'json', ...(model ? ['--model', model] : []), ...extra];
    }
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
    if (buf.trim()) { stdout += buf; parser.line(buf); }
    if (mode === 'codex-json' || mode === 'workbuddy') parser.whole(stdout);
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
