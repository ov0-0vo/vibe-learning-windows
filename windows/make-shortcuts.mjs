#!/usr/bin/env node
// 在 Windows 上做「Vibe Learning」的桌面快捷方式和开始菜单快捷方式。
// 用法：node windows/make-shortcuts.mjs [桌面目录] [开始菜单目录]
// 快捷方式指向 windows/launch.cmd（会启动本机服务并打开浏览器），图标用 windows/icon.ico。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const NAME = 'Vibe Learning';
const DESKTOP = process.argv[2] ? path.resolve(process.argv[2]) : path.join(os.homedir(), 'Desktop');
const START = process.argv[3] ? path.resolve(process.argv[3]) : path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');

if (process.platform !== 'win32') {
  console.error('只能在 Windows 上用。');
  process.exit(1);
}

const CMD = path.join(HERE, 'launch.cmd');
const ICO = path.join(HERE, 'icon.ico');

// 给没有系统 Node 的电脑兜一条路：用安装时下载的私有 Node
fs.writeFileSync(CMD, [
  '@echo off',
  'cd /d "%~dp0.."',
  'if not defined VIBE_LEARNING_NODE_BIN if exist "%USERPROFILE%\\.vibe-learning\\_node\\node.exe" set "PATH=%USERPROFILE%\\.vibe-learning\\_node;%PATH%"',
  'node "%~dp0..\\serve.mjs" %*',
  '',
].join('\r\n'));

// 没有 ico 就按 windows/icon.svg 的图形画一个多尺寸 ico
if (!fs.existsSync(ICO)) makeIcon();

const ps = `
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
function Make-Link($path, $target, $cmdArgs, $work, $icon, $desc) {
  $lnk = $shell.CreateShortcut($path)
  $lnk.TargetPath = $target
  $lnk.Arguments = $cmdArgs
  $lnk.WorkingDirectory = $work
  $lnk.IconLocation = $icon
  $lnk.Description = $desc
  $lnk.WindowStyle = 7
  $lnk.Save()
}
New-Item -ItemType Directory -Force -Path ${psStr(DESKTOP)} | Out-Null
New-Item -ItemType Directory -Force -Path ${psStr(START)} | Out-Null
$target = "$env:SystemRoot\\System32\\cmd.exe"
$cmdArgs = '/d /c ""' + ${psStr(CMD)} + '""'
Make-Link ${psStr(path.join(DESKTOP, NAME + '.lnk'))} $target $cmdArgs ${psStr(ROOT)} ${psStr(ICO)} '问一句，AI 边讲边画一张图讲给你听'
Make-Link ${psStr(path.join(START, NAME + '.lnk'))} $target $cmdArgs ${psStr(ROOT)} ${psStr(ICO)} '问一句，AI 边讲边画一张图讲给你听'
Write-Output 'OK'
`;
const tmp = path.join(os.tmpdir(), `vl-shortcut-${process.pid}.ps1`);
fs.writeFileSync(tmp, ps, 'utf8');
try {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tmp], {
    encoding: 'utf8', windowsHide: true, timeout: 30000,
  });
  if (!out.includes('OK')) throw new Error(out);
} finally {
  try { fs.unlinkSync(tmp); } catch { /* 忽略 */ }
}
console.log(`桌面快捷方式：${path.join(DESKTOP, NAME + '.lnk')}`);
console.log(`开始菜单：${path.join(START, NAME + '.lnk')}`);

function psStr(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

function makeIcon() {
  const art = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap 256,256
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.Clear([System.Drawing.Color]::Transparent)
$blue = [System.Drawing.Color]::FromArgb(255,46,68,198)
$white = [System.Drawing.Color]::White
$yellow = [System.Drawing.Color]::FromArgb(255,255,224,122)
$brushBlue = New-Object System.Drawing.SolidBrush $blue
$brushWhite = New-Object System.Drawing.SolidBrush $white
$brushYellow = New-Object System.Drawing.SolidBrush $yellow
$penBlue = New-Object System.Drawing.Pen $blue, 6
function Fill-Round($g, $brush, $x, $y, $w, $h, $r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $p.AddArc($x, $y, $r*2, $r*2, 180, 90)
  $p.AddArc($x+$w-$r*2, $y, $r*2, $r*2, 270, 90)
  $p.AddArc($x+$w-$r*2, $y+$h-$r*2, $r*2, $r*2, 0, 90)
  $p.AddArc($x, $y+$h-$r*2, $r*2, $r*2, 90, 90)
  $p.CloseFigure()
  $g.FillPath($brush, $p)
  $p.Dispose()
}
Fill-Round $g $brushBlue 25 25 206 206 46
Fill-Round $g $brushWhite 65 62 126 100 20
$pts = @((New-Object System.Drawing.Point(105,162)),(New-Object System.Drawing.Point(146,162)),(New-Object System.Drawing.Point(132,142)))
$g.FillPolygon($brushWhite, $pts)
$g.DrawLine($penBlue, 95, 105, 160, 98)
$g.DrawLine($penBlue, 95, 105, 128, 140)
$g.DrawLine($penBlue, 160, 98, 128, 140)
$g.FillEllipse($brushBlue, 83, 93, 24, 24)
$g.FillEllipse($brushBlue, 148, 86, 24, 24)
$g.FillEllipse($brushYellow, 114, 126, 28, 28)
$g.Dispose()
$ico = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
$fs = [System.IO.File]::Create(${psStr(ICO)})
$ico.Save($fs)
$fs.Close()
$ico.Dispose()
$bmp.Dispose()
`;
  const ps1 = path.join(os.tmpdir(), `vl-icon-${process.pid}.ps1`);
  fs.writeFileSync(ps1, art, 'utf8');
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], {
      windowsHide: true, timeout: 30000, stdio: 'ignore',
    });
  } finally {
    try { fs.unlinkSync(ps1); } catch { /* 忽略 */ }
  }
}
