# Vibe Learning（Windows 版）

> **本仓库是 [Tasihi89/vibe-learning](https://github.com/Tasihi89/vibe-learning) 的 Windows 改写版**，原项目只支持 Mac + Claude Code。这里把它改成 Windows 原生安装与运行，并扩展为支持多个本机命令行智能体。回答格式、画图规则、数据格式和设计思路沿用原项目，协议同为 [MIT](LICENSE)。

想学什么，写一句话。AI 回答你的时候，会一边讲一边把背后的道理画成一张图：有哪几样东西、它们怎么连、背后是哪条规律。看懂了图，你就能自己往下推。

它在你自己的 Windows 电脑上运行，用你自己的智能体登录和额度。

![首页：写一句想学的](docs/images/home.png)

![一步步翻的图：每页出一个变化，讲它的话就画在旁边](docs/images/step.png)

![翻到最后，整张图连起来](docs/images/answer.png)

## 能做什么

- **每个回答一张 AI 自己画的图**。图上写真名字（术语），每个跟一句大白话。讲的是有先后的事，图会一页一页翻：每页出一个变化，讲它的那句话就画在旁边，像老师在白板上边讲边画。
- **哪段没看懂，选中它接着问**。问答挂在旁边的备注里，备注还能展开成一整页，里面再选中再问。
- **记着你一路是怎么问下来的**。左边的目录、顶上的地图，重点的页可以标颜色。
- **复述**：想看看自己是不是真懂了，用自己的话讲一遍。AI 把你讲的画出来，和正确的对比，改掉想错的地方。改好的图可以收进首页的「思维模型」。
- **都在你自己的电脑上**：学习记录存在本机，提问用的是你自己智能体的登录和额度。

## 支持的智能体

首页标题下面可以直接切换本机已装好的智能体，下一次提问起生效：

| 智能体 | 命令 | 说明 |
|---|---|---|
| Claude Code | `claude` | 原项目默认，Opus + high |
| OpenCode | `opencode` | `opencode run --format json`，使用项目级权限配置限制工具 |
| WorkBuddy | 安装目录里的 CLI 脚本（如 `C:\software\WorkBuddy\versions\<版本>\resources\app.asar.unpacked\cli\bin\codebuddy`，用本机 Node 启动，不在 PATH 里） | `-p --output-format stream-json`，登录状态沿用 WorkBuddy 自己的配置 |
| DeepSeek Harness | `dsh`（或 `deepseekharness`） | `dsh --profile headless --json` |
| Codex | `codex` | `codex exec --json -s read-only` |
| Qwen Code | `qwen` | 与 Claude Code 兼容的流式 JSON |
| 自定义 | 在 `settings.json` 里配置 | 支持 `plain`、`claude-json`、`opencode-json`、`dsh-json`、`codex-json`、`auto` 等输出模式 |

自动选择顺序是 `claude → opencode → workbuddy → deepseekharness → codex → qwen`（也可以设 `VIBE_LEARNING_AGENT` 或 `settings.json` 的 `agent`、`agentOrder`）。要接别的命令行智能体，在 `%USERPROFILE%\.vibe-learning\settings.json` 里加：

```json
{
  "agent": "my-agent",
  "agents": {
    "my-agent": {
      "label": "我的智能体",
      "command": "C:\\path\\to\\my-agent.exe",
      "args": ["run", "--json"],
      "mode": "auto"
    }
  }
}
```

首页标题下面除了选智能体，旁边还可以点「默认模型」自选模型：OpenCode 会列出 `opencode models` 查到的模型，也能自己填模型名；选的模型按智能体分别记在 `settings.json` 的 `agentModels` 里，换回别的智能体不会串。也可以直接写 `agentModel`（对所有智能体生效）、`agentArgs`、`readAnywhere`。详情见 [AGENTS.md](AGENTS.md)。

## 安装（Windows 10 / 11）

需要装好并登录上面任意一个智能体，以及 PowerShell 5.1 或更高版本。没有 Node 18+ 也没关系，安装脚本会下载一份私有的放到 `%USERPROFILE%\.vibe-learning\_node\`，不动系统环境。

**方法一（推荐）**：打开 PowerShell，粘贴这一行，按回车：

```powershell
irm https://raw.githubusercontent.com/ov0-0vo/vibe-learning-windows/main/install.ps1 | iex
```

**方法二**：把仓库下载下来，在文件夹里运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

**给智能体看：帮用户安装时照这个做**

1. 运行 `irm https://raw.githubusercontent.com/ov0-0vo/vibe-learning-windows/main/install.ps1 | iex`（或在仓库目录运行 `powershell -ExecutionPolicy Bypass -File .\install.ps1`）。它会找一个 18 版以上的 Node、把程序放到 `%USERPROFILE%\.claude\skills\vibe-learning\`（同时是一个 Claude Code / OpenCode skill，打 `/vibe-learning` 就能用）、在桌面和开始菜单做快捷方式、启动本机服务并打开首页。不需要管理员密码。
2. 中途出错照报错处理；多半是网络，上 GitHub 或 nodejs.org 要开代理的话，请用户打开代理再运行一次。
3. 跑完，把最后「装好了」那一段原样转告用户。

## 怎么用

- **打开**：双击桌面上的「Vibe Learning」（开始菜单里也有），或者在终端运行 `node "%USERPROFILE%\.claude\skills\vibe-learning\serve.mjs"`；在 Claude Code / OpenCode 里也可以打 `/vibe-learning`。
- **学**：在首页选好智能体，写一句想学的东西，按回车。有先后的事，图会分几页，点「下一步」往下翻。
- **追问**：哪一段没看懂，用鼠标选中它，点「问 \<智能体\>」。
- **复述**：鼠标移到回答上，点右上角的复述图标，用自己的话讲一遍。

## 要知道的

- **花的是你所选智能体的额度**。每个回答一般要一两分钟，比平时聊天花得多。
- **学习记录**存在 `%USERPROFILE%\.vibe-learning\`，只在这台电脑上。
- **AI 能碰什么**：能上网查资料；默认只读得到每个学习项目自己的文件夹；只能往项目的 `files/` 里存东西；不能运行命令。想让它读你电脑上别的文件，在 `%USERPROFILE%\.vibe-learning\settings.json` 里写 `{"readAnywhere": true}`（会读到整台电脑的文件，网页里若有恶意内容可能被诱导读取私密文件，请先想清楚风险）。
- 页面和回答都是中文；目前只支持 Windows。

## 更新和卸载

- **更新**：重新运行一次上面的安装命令。学习记录不动。
- **卸载**：运行 `node "%USERPROFILE%\.claude\skills\vibe-learning\serve.mjs" stop`，再删掉桌面和开始菜单里的「Vibe Learning」快捷方式，以及 `%USERPROFILE%\.claude\skills\vibe-learning\` 这个文件夹。学习记录在 `%USERPROFILE%\.vibe-learning\`，要不要删由你决定。

## 它是怎么运转的

```
浏览器里的页面  ⇄  serve.mjs（本机的小服务，127.0.0.1:4178）  ⇄  agents.mjs  ⇄  你选的本机智能体
                          │
                   %USERPROFILE%\.vibe-learning\<项目>\：问答、资料
```

页面把问题和这一页的来龙去脉发给本机的小服务，小服务调用你电脑上的智能体，回答边写边传回页面，页面边收边画。回答的格式和画图的规矩在 `answer-spec.md`，设计为什么是现在这样在 `docs/design.md`，改它之前先读 `AGENTS.md`。

## 测试

```powershell
node check.mjs "%USERPROFILE%\.vibe-learning\<项目>"
```

`check.mjs` 会用无头 Chrome / Edge 把页面和各项交互检查一遍（找不到浏览器时设 `CHROME` 环境变量）。`npm run check` 等同于此。

## 致谢与协议

- 原项目：[Tasihi89/vibe-learning](https://github.com/Tasihi89/vibe-learning)，MIT 协议，页面与回答格式均来自原项目。
- 本改写版：[MIT](LICENSE)。页面用到的开源库（marked、DOMPurify、KaTeX）和它们的协议见 [`vendor/`](vendor/README.md)。
