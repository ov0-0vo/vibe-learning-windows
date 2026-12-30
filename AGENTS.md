# Vibe Learning Windows 版：给维护它的 AI 看

新开一个会话，先读这一页：产品是什么、怎么运转、改东西要守的规矩。在这个目录里开会话，Claude Code、OpenCode 等会自动读到它（`CLAUDE.md` 引用了它）。给人看的说明在 `README.md`；页面和回答为什么是现在这样，在 `docs/design.md`。

**本机如果有 `local/` 文件夹**（不进 git），里面是维护者自己的笔记，先读 `local/NOTES.md`，它补充、也优先于这一页。

学习者用中文，回复也用中文，用大白话，少用缩写和行话。

## 一分钟了解

这是 [Tasihi89/vibe-learning](https://github.com/Tasihi89/vibe-learning) 的 **Windows 改写版**，并扩展为支持多个本机命令行智能体。一个在自己电脑上运行的学习小产品。学习者在首页写一句想学的，AI 回答，每个回答配一张 AI 自己画的图（SVG），帮他在脑子里搭起模型；讲的是有先后的事，这张图分几页亮出来，边讲边画：每页出一个变化，讲它的话就画在图里、挨着它（`answer-spec.md`「一步步翻」）。回答里哪段没懂，选中它接着问，问答挂在旁边的备注里，备注还能展开成整页；左边的目录、顶上的地图记着一路是怎么问下来的。想检查自己懂没懂，点白框右上角的图标开一页复述，用自己的话讲，AI 把他讲的模型画出来、和正确的对比、改正；改好的图可以收进首页的「思维模型」。

```
浏览器里的页面  ⇄  serve.mjs（本机服务，127.0.0.1:4178）  ⇄  agents.mjs  ⇄  本机智能体（claude / opencode / workbuddy / dsh / codex / qwen / 自定义）
                         │
                  %USERPROFILE%\.vibe-learning\<项目>\：topic.json、data/qa/<id>.json、files/
```

- **装**：`install.ps1` 把一个 18 版以上的 Node（必要时下载私有版放到 `%USERPROFILE%\.vibe-learning\_node\`）和这个文件夹放到 `%USERPROFILE%\.claude\skills\vibe-learning\`（Claude Code 与 OpenCode 都能当 skill 用），再运行 `setup.mjs`：做桌面/开始菜单快捷方式、启动服务、打开首页。再运行一次 `install.ps1` 就是更新。
- **打开**：双击「Vibe Learning」快捷方式，或者 `node serve.mjs`，两者一样：服务没开就在后台开起来，再在浏览器里打开首页 `http://127.0.0.1:4178/`。服务一直开到关机。
- **开新项目**：首页写一句话 → `POST /api/new` 建好 `<项目>/topic.json`（带 `preparing`）→ 页面跳到 `/<项目>/?ask=<原话>`，自己开始回答这句话。同时服务在后台（`prepareTopic`）照 `topic-spec.md` 让智能体起标题、写底稿、找资料、想几个接着问的问题，写回 `topic.json`；页面发现它变了，不刷新就换上新标题。
- **提问**：`template.html` 里的 `buildPrompt()` 把材料拼成一条消息：学习者是谁、项目、资料在哪、底稿、`answer-spec.md` 全文、这一页是怎么一路长出来的、这一页最近 5 个问答、是不是在备注卡片里问的、问题本身。发到 `api/ask`，服务用 `runAgent()` 调 `agents.mjs` 的 `startAgent()`。回答是一行一个 JSON（文字块、图块），服务边收边转给页面，页面边收边画，写完存成 `data/qa/<id>.json`。
- **智能体能碰什么**：能上网查；默认只读得到这个项目的文件夹和 `sources` 里写的路径（数据目录的 `settings.json` 里 `readAnywhere: true` 时整台电脑都能读）；只能往项目的 `files/` 里写；不能运行命令。见 `agents.mjs` 里的权限配置。
- **页面自己更新**：开着的页面每两秒问一次 `api/rev`。`template.html`、`home.html`、`answer-spec.md` 改了就刷新；`topic.json` 变了就重新取项目信息。

## 智能体适配（agents.mjs）

所有对命令行智能体的调用都在 `agents.mjs` 的 `startAgent()`：输入是一段文字（提示词，走 stdin），输出要边写边交出文字（`onDelta`），查资料时报个状态（`onStatus`），最后给出全文。改这一个文件就能接新智能体：

- 内置 `claude`、`opencode`、`workbuddy`、`deepseekharness`（`dsh`）、`codex`、`qwen`。
- `locateAgent()` 负责在 Windows 上找可执行文件（PATH、npm 全局目录、`%USERPROFILE%\.opencode\bin`、WorkBuddy 安装目录与注册表、私有 Node 等）。WorkBuddy 桌面版自带的是无扩展名的 Node 脚本 `versions\<版本>\resources\app.asar.unpacked\cli\bin\codebuddy`，用 `process.execPath` 启动并设 `CODEBUDDY_FORCE_LITE_WB_BUNDLE=1`；`WORKBUDDY_HOME` / `WORKBUDDY_INSTALL_DIR` / `WORKBUDDY_CLI_PATH` 可指定位置和命令。
- `currentAgent()` 决定当前用谁：环境变量 `VIBE_LEARNING_AGENT` > `settings.json` 的 `agent` > 按 `agentOrder` 找第一个装了的。首页下拉框通过 `POST /api/agent` 改 `settings.json`。
- `currentModel()` 和 `listModels()` 管模型：`agentModels` 按智能体记模型（兼容旧的 `agentModel`），首页模型按钮走 `GET /api/models` 和 `POST /api/model`；OpenCode 用 `opencode models` 列模型，Claude Code 用 `opus`/`sonnet`/`haiku`。
- `makeParser()` 按 `mode` 解析各智能体输出：`claude-json`（stream_event / assistant / result）、`opencode-json`（text.part.text / tool_use / error）、`dsh-json`（text / tool_call / final）、`codex-json`（item.completed.agent_message）、`plain`（纯文本）。
- 权限边界：Claude / WorkBuddy / Qwen 用 `--allowedTools` + `--permission-mode dontAsk`；OpenCode 在项目目录写一份 `opencode.json` 限制 `permissions`（禁 shell、只许写 `files/*`）；Codex 用 `-s read-only`。`settings.json` 的 `readAnywhere` 放宽读的范围。
- Windows 的 `.cmd` 启动器通过 `cmd.exe /d /s /c` 启动，结束用 `taskkill /pid /t /f` 清理子进程树。

权限和画图质量要实际问几个问题看看，回答格式在 `answer-spec.md`。

## 文件

| 文件 | 用途 |
|---|---|
| `SKILL.md` | Claude Code / OpenCode 的 skill：打开、我想学 X、更新、能读整台电脑、出问题、卸载 |
| `install.ps1` | 安装和更新（Windows）：找或下载 Node、下载到 `%USERPROFILE%\.claude\skills\vibe-learning\`、运行 `setup.mjs` |
| `setup.mjs` | 装好以后做的事：检查已装智能体、做快捷方式、启动服务并打开首页，最后打印给用户的几句用法 |
| `agents.mjs` | 智能体检测、权限边界、命令行启动与流式输出解析 |
| `serve.mjs` | 本机服务，也是命令行：`node serve.mjs` 打开首页，`node serve.mjs <项目>` 打开某个项目，`stop` 关掉，`run` 前台运行。首页、开新项目（后台开题）、学习页、存取问答、提问都在这里 |
| `render.mjs` | 现场把 `topic.json` 和回答格式填进 `template.html`；首页的项目列表；检查一个项目的数据格式 |
| `template.html` | 学习页，所有项目共用，不为某个项目改它。AI 画的 SVG 在这里清理（去掉脚本和外部资源、给 id 加前缀）后放进页面 |
| `home.html` | 首页：开新项目、选智能体、学过的项目、收进来的思维模型 |
| `answer-spec.md` | 回答格式：页面上的 AI 每次都照它答 |
| `topic-spec.md` | 开题：新项目建好后，后台的智能体照它起标题、写底稿、想接着问的问题 |
| `schema.md` | 数据目录、`topic.json`、`data/qa/` 的格式 |
| `check.mjs` | `node check.mjs <项目目录>`：查数据格式，再用无头 Chrome/Edge 打开学习页，宽屏、中等窗口、大屏、手机各一次，把各项交互都点一遍 |
| `e2e.mjs` | `node e2e.mjs <服务地址> <一句话> <截图目录>`：用 Chrome 调试协议按真实时间走一遍「首页写一句话 → 跳进新项目 → 等回答写完」，会真的花一次回答的额度 |
| `windows/make-shortcuts.mjs` | `node windows/make-shortcuts.mjs [桌面] [开始菜单]`：做桌面和开始菜单的「Vibe Learning」快捷方式，以及 `windows/launch.cmd` |
| `windows/icon.svg`、`windows/icon.ico` | 快捷方式图标。改了 `icon.svg`，重新生成同图案的 `icon.ico`（或删掉 ico 让 `make-shortcuts.mjs` 自动重画） |
| `vendor/` | 页面用的开源库（marked、DOMPurify、KaTeX），服务从 `/_vendor/` 发给页面，不从 CDN 取 |
| `docs/design.md` | 设计记录 |
| `docs/learning-science.md` | 设计背后的研究证据 |
| `docs/images/` | `README.md` 里的截图 |

服务固定在 `127.0.0.1:4178`（`VIBE_LEARNING_PORT` 可改），数据目录 `%USERPROFILE%\.vibe-learning\`（`VIBE_LEARNING_HOME` 可改），见 `schema.md`。`serve.mjs`、`render.mjs`、`agents.mjs` 改过以后再运行 `node serve.mjs`，会自动重启服务；`template.html`、`home.html`、`answer-spec.md` 改了不用重启，开着的页面两秒内自己刷新。

## 改东西

- 对页面有意见，改 `template.html`；要改回答格式，改 `answer-spec.md`；改了数据结构，同时改 `schema.md`。改完对每个项目跑 `check.mjs`，有新交互就在 `check.mjs` 里加一项检查，并确认改之前的版本过不了这项检查。
- 想要的是少。加功能前先问学习者；页面上不放操作说明类的文字。`docs/design.md` 里记着试过、去掉了的东西。
- 回答格式和发给智能体的材料里，不写要不要读文件、要不要上网查，让它自己安排。
- 改了服务代码又正开着，运行 `node serve.mjs stop` 再 `node serve.mjs` 重启。页面会自己刷新，服务不会。
- 只在本地提交 git，推送前问学习者。提交说明、代码注释、文档会公开，不写学习者个人的事和他的原话。
- 定下来的设计决定，写进 `docs/design.md`，写清原因。

## 数据

- 学习者的问答和资料，不改不删，除非他要求。改数据前先看清 `data/qa/` 里有哪些文件、各是什么时候写的，他可能刚在页面上问过。
- 他对回答不满意（看不懂、太简略、太白话）：先找 `answer-spec.md` 里是哪一条让回答变成这样，改它。要重画已有的回答时，先把项目的 `data/` 和 `topic.json` 复制到数据目录下的 `_backup/<日期时间>-<项目>/`，再按新格式改写 `blocks`，问题和时间不动。
- 重画被备注引用过的回答：别的问答的 `anchor.text` 是在这个回答里选中的原文，页面靠它找位置。重画后要在新回答里挑对应的那一段，改掉 `anchor` 的 `text`、`start`、`end`，再用 `check.mjs` 确认备注还对得上。

## 测试

- 截图只看得到静态画面，滚动、溢出、图有没有画出来靠 `check.mjs`。看效果用无头 Chrome/Edge 截图：`& 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe' --headless=new --screenshot=<文件> --window-size=1500,1000 --virtual-time-budget=6000 <地址>`。
- 要测真实的提问、开题，另起一个服务，用临时的数据目录和端口（`$env:VIBE_LEARNING_HOME=<临时目录>; $env:VIBE_LEARNING_PORT=4188; node serve.mjs run`），测完删掉，别动学习者真实的数据。关这个测试服务用 `node serve.mjs stop` 加同样的环境变量，不要用 `taskkill /im node.exe`：学习者自己的服务也会被一起关掉。
- 测安装：`$env:VIBE_LEARNING_SOURCE=<本地文件夹>; $env:VIBE_LEARNING_DIR=<临时目录>\skill; $env:VIBE_LEARNING_HOME=<临时目录>\data; $env:VIBE_LEARNING_APP_DIR=<临时目录>\apps; $env:VIBE_LEARNING_DESKTOP=<临时目录>\desktop; $env:VIBE_LEARNING_NO_OPEN=1; powershell -ExecutionPolicy Bypass -File .\install.ps1`，不碰真的开始菜单、桌面和 skill。
