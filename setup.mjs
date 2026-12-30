#!/usr/bin/env node
// 装好以后做的事：install.ps1 最后运行它。快捷方式坏了、程序挪了地方，也可以单独运行：node setup.mjs
//   1. 看看本机装了哪些智能体
//   2. 在桌面和「开始菜单」里做「Vibe Learning」快捷方式（windows/make-shortcuts.mjs）
//   3. 启动本机服务，用默认浏览器打开首页
//   4. 打印几句用法
// 测试用的环境变量：VIBE_LEARNING_APP_DIR（开始菜单目录）、VIBE_LEARNING_DESKTOP（桌面目录）、VIBE_LEARNING_NO_OPEN（不打开）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { currentAgent, listAgents } from './agents.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NAME = 'Vibe Learning';
const DATA = process.env.VIBE_LEARNING_HOME || process.env.VISUAL_LEARNING_HOME || path.join(os.homedir(), '.vibe-learning');
const PORT = Number(process.env.VIBE_LEARNING_PORT || process.env.VISUAL_LEARNING_PORT) || 4178;
const DESKTOP = process.env.VIBE_LEARNING_DESKTOP || path.join(os.homedir(), 'Desktop');
const START = process.env.VIBE_LEARNING_APP_DIR || path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
const notes = [];

if (process.platform !== 'win32') {
  console.error('Vibe Learning Windows 版目前只支持 Windows。');
  process.exit(1);
}

// 1. 智能体
fs.mkdirSync(DATA, { recursive: true });
const agents = listAgents(DATA);
const ready = agents.filter((a) => a.available);
const agent = currentAgent(DATA);
if (!ready.length) {
  notes.push('还没找到 Claude Code / OpenCode / WorkBuddy / DeepSeek Harness / Codex / Qwen 的命令。登录好其中一个，或者在首页选「自定义智能体」，再回来问。');
} else {
  console.log(`找到这些智能体：${ready.map((a) => a.label).join('、')}（当前用：${agent.label}）`);
}

// 2. 快捷方式
try {
  execFileSync(process.execPath, [path.join(HERE, 'windows', 'make-shortcuts.mjs'), DESKTOP, START], {
    stdio: 'inherit', windowsHide: true,
  });
} catch (e) {
  notes.push(`快捷方式没做上：${e.message.split('\n')[0]}。可以直接在终端运行 node "${path.join(HERE, 'serve.mjs')}" 打开。`);
}

// 3. 打开
let up = false;
if (!process.env.VIBE_LEARNING_NO_OPEN) {
  try {
    const child = spawn(process.execPath, [path.join(HERE, 'serve.mjs')], { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    for (let i = 0; i < 60 && !up; i++) {
      await new Promise((r) => setTimeout(r, 250));
      try {
        const j = await (await fetch(`http://127.0.0.1:${PORT}/__vl`, { signal: AbortSignal.timeout(500) })).json();
        up = j?.app === 'vibe-learning';
      } catch { /* 还没起来 */ }
    }
  } catch { /* 下面说 */ }
  if (!up) notes.push(`首页没能自动打开。双击桌面上的「${NAME}」试试；还不行，看日志 ${path.join(DATA, 'server.log')}。`);
}

// 4. 用法
console.log(`
✓ Vibe Learning Windows 版装好了。${up ? '浏览器里已经打开了首页。' : ''}

以后怎么打开
  · 双击桌面上的「${NAME}」（开始菜单里也有）
  · 或者在终端里运行 node "${path.join(HERE, 'serve.mjs')}"

怎么用
  1. 在首页选一个智能体（${ready.map((a) => a.label).join(' / ') || '先装好一个'}），写一句想学的东西，按回车。
     AI 一边讲一边画图；有先后的事，图会分几页，点「下一步」往下翻。
  2. 哪一段没看懂，用鼠标选中它，点「问 ${agent.label}」，问答会挂在旁边。
  3. 想看看自己懂没懂：鼠标移到回答上，点右上角的复述图标，用自己的话讲一遍，AI 会把你讲的画出来，帮你改对。

要知道的
  · 用的是你自己智能体的登录和额度。学习记录只存在这台电脑上（${DATA}）。
  · AI 默认只读得到每个学习项目自己的文件夹。想让它读别的文件夹，在数据目录的 settings.json 里写 {"readAnywhere": true}（先看清风险）。
  · 更新：重新运行安装命令 install.ps1。学习记录不动。
${notes.length ? '\n还要注意\n' + notes.map((n) => '  · ' + n).join('\n') + '\n' : ''}`);
