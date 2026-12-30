# Vibe Learning Windows 版：安装，或者更新到最新。
#
#   irm https://raw.githubusercontent.com/ov0-0vo/vibe-learning-windows/main/install.ps1 | iex
#   或者：powershell -ExecutionPolicy Bypass -File .\install.ps1
#
# 做的事：
#   1. 找一个 18 版以上的 Node；没有就下载官方便携版放到 %USERPROFILE%\.vibe-learning\_node\，不动系统
#   2. 把程序放到 %USERPROFILE%\.claude\skills\vibe-learning\（Claude Code 和 OpenCode 都能把它当 skill 用）
#   3. 运行 setup.mjs：在桌面和开始菜单做快捷方式、启动本机服务、打开首页
# 学习记录在 %USERPROFILE%\.vibe-learning\，更新时不动。
#
# 测试用的环境变量（平时不用）：VIBE_LEARNING_SOURCE（从本地文件夹装，不下载）、VIBE_LEARNING_DIR（装到哪）、
# VIBE_LEARNING_HOME（数据目录）、VIBE_LEARNING_APP_DIR、VIBE_LEARNING_DESKTOP、VIBE_LEARNING_NO_OPEN、VIBE_LEARNING_NODE_DOWNLOAD
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Step($msg) { Write-Host "`n▶ $msg" }
function Fail($msg) { Write-Host "`n✗ 没装好：$msg" -ForegroundColor Red; exit 1 }

$Repo = if ($env:VIBE_LEARNING_REPO) { $env:VIBE_LEARNING_REPO } else { 'ov0-0vo/vibe-learning-windows' }
$Branch = if ($env:VIBE_LEARNING_BRANCH) { $env:VIBE_LEARNING_BRANCH } else { 'main' }
$Dir = if ($env:VIBE_LEARNING_DIR) { [IO.Path]::GetFullPath($env:VIBE_LEARNING_DIR) } else { Join-Path $HOME '.claude\skills\vibe-learning' }
$Data = if ($env:VIBE_LEARNING_HOME) { [IO.Path]::GetFullPath($env:VIBE_LEARNING_HOME) } else { Join-Path $HOME '.vibe-learning' }
$NodeMajor = 22

if ($IsLinux -or $IsMacOS) { Fail '这个安装脚本是给 Windows 用的。' }

function Copy-App($from, $to) {
  New-Item -ItemType Directory -Force -Path $to | Out-Null
  Get-ChildItem -LiteralPath $from -Force | Where-Object { $_.Name -notin @('.git', 'local', '_node', '.DS_Store') } | ForEach-Object {
    $dest = Join-Path $to $_.Name
    if ($_.PSIsContainer) {
      if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Recurse -Force }
      Copy-Item -LiteralPath $_.FullName -Destination $dest -Recurse -Force
    } else {
      Copy-Item -LiteralPath $_.FullName -Destination $dest -Force
    }
  }
}

# ---------- 1. Node ----------
Step '检查 Node'
function Get-NodeExe($p) {
  if (-not $p -or -not (Test-Path -LiteralPath $p)) { return $null }
  try {
    $v = & $p -p 'parseInt(process.versions.node)' 2>$null
    if ([int]$v -ge 18) { return (Resolve-Path -LiteralPath $p).Path }
  } catch { # 不合适
  }
  return $null
}

$Node = $null
if (-not $env:VIBE_LEARNING_NODE_DOWNLOAD) {
  # 安装目录里自带的优先，再找 PATH 上的
  $Node = Get-NodeExe (Join-Path $Data '_node\node.exe')
  if (-not $Node) {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) { $Node = Get-NodeExe $cmd.Source }
  }
}
if (-not $Node) {
  $Arch = if ([IntPtr]::Size -eq 8) { 'x64' } else { 'x86' }
  $Tmp = Join-Path ([IO.Path]::GetTempPath()) ('vl-node-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $Tmp | Out-Null
  $got = ''
  foreach ($base in @("https://nodejs.org/dist/latest-v$NodeMajor.x", "https://npmmirror.com/mirrors/node/latest-v$NodeMajor.x")) {
    try {
      Write-Host "  没有合适的 Node，从 $($base.Split('/')[2]) 下载一份（只给 Vibe Learning 用）"
      $sums = (Invoke-WebRequest -Uri "$base/SHASUMS256.txt" -UseBasicParsing -TimeoutSec 60).Content
      $line = ($sums -split "`n" | Where-Object { $_ -match "win-$Arch\.zip\s*$" } | Select-Object -First 1).Trim()
      if (-not $line) { continue }
      $parts = $line -split '\s+'
      $want = $parts[0]
      $file = $parts[1]
      Invoke-WebRequest -Uri "$base/$file" -OutFile (Join-Path $Tmp $file) -UseBasicParsing -TimeoutSec 600
      $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $Tmp $file)).Hash.ToLowerInvariant()
      if ($actual -ne $want.ToLowerInvariant()) { Write-Host '  校验码对不上，换一个源'; continue }
      $got = Join-Path $Tmp $file
      break
    } catch { Write-Host "  这个源没下成：$($_.Exception.Message)" }
  }
  if (-not $got) { Fail 'Node 下载失败，看看网络。也可以自己装好 Node 18 以上再运行一次。' }
  $NodeDir = Join-Path $Data '_node'
  if (Test-Path -LiteralPath $NodeDir) { Remove-Item -LiteralPath $NodeDir -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $NodeDir | Out-Null
  $extract = Join-Path $Tmp 'extract'
  Expand-Archive -LiteralPath $got -DestinationPath $extract -Force
  $inner = Get-ChildItem -LiteralPath $extract -Directory | Select-Object -First 1
  Get-ChildItem -LiteralPath $inner.FullName -Force | Copy-Item -Destination $NodeDir -Recurse -Force
  Remove-Item -LiteralPath $Tmp -Recurse -Force -ErrorAction SilentlyContinue
  $Node = Get-NodeExe (Join-Path $NodeDir 'node.exe')
  if (-not $Node) { Fail "Node 装上了却运行不了：$NodeDir" }
}
Write-Host "  用这个：$Node（$( & $Node -v )）"

# ---------- 2. 程序 ----------
Step '下载 Vibe Learning Windows 版'
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Dir) | Out-Null
if ((Test-Path -LiteralPath $Dir) -and -not (Test-Path -LiteralPath (Join-Path $Dir 'serve.mjs'))) {
  Fail "$Dir 已经有别的东西了（不是 Vibe Learning）。挪走它再运行一次。"
}
if ($env:VIBE_LEARNING_SOURCE) {
  Copy-App $env:VIBE_LEARNING_SOURCE $Dir
  Write-Host "  从 $($env:VIBE_LEARNING_SOURCE) 复制好了"
} elseif ((Test-Path -LiteralPath (Join-Path $Dir '.git')) -and (Get-Command git -ErrorAction SilentlyContinue)) {
  try { & git -C $Dir pull --ff-only --quiet } catch { Fail "$Dir 里的文件改过，没法自动更新。用 git 自己合并一下，或者删掉这个文件夹再装。" }
  Write-Host '  更新好了'
} else {
  $Tmp = Join-Path ([IO.Path]::GetTempPath()) ('vl-src-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $Tmp | Out-Null
  try {
    $zip = Join-Path $Tmp 'src.zip'
    Invoke-WebRequest -Uri "https://codeload.github.com/$Repo/zip/refs/heads/$Branch" -OutFile $zip -UseBasicParsing -TimeoutSec 600
    Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $Tmp 'unzip') -Force
    $src = Get-ChildItem -LiteralPath (Join-Path $Tmp 'unzip') -Directory | Select-Object -First 1
    if (-not (Test-Path -LiteralPath (Join-Path $src.FullName 'serve.mjs'))) { Fail '下载下来的东西不对。' }
    Copy-App $src.FullName $Dir
    Write-Host '  下载好了'
  } catch {
    Fail "下载失败，看看网络（上 GitHub 要开代理的话，先打开代理）。$($_.Exception.Message)"
  } finally {
    Remove-Item -LiteralPath $Tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

# ---------- 3. 快捷方式、打开 ----------
Step '做快捷方式，打开首页'
$env:VIBE_LEARNING_NODE_BIN = $Node
& $Node (Join-Path $Dir 'setup.mjs')
