# 读论文 · 一键安装（Windows）。在 PowerShell 里运行：
#   irm https://raw.githubusercontent.com/LinanHuang004/paper-reading-tracker/main/install.ps1 | iex
# 国内用户（从 Gitee 下载）：
#   $env:PR_MIRROR='gitee'; irm https://gitee.com/linanhuang/paper-reading-tracker/raw/main/install.ps1 | iex
# 再运行一次就是更新到最新版，你的批注和论文不会丢（保存在 %USERPROFILE%\PaperReader）。
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$repo = 'LinanHuang004/paper-reading-tracker'
$gitee = 'linanhuang/paper-reading-tracker'
$file = 'PaperReader-windows-x64.zip'
$dest = Join-Path $env:LOCALAPPDATA 'PaperReader'
$zip  = Join-Path $env:TEMP "PaperReader-$([guid]::NewGuid()).zip"

function From-Gitee {
  Write-Host '📚 正在从 Gitee 下载「读论文」…'
  $tag = (Invoke-RestMethod "https://gitee.com/api/v5/repos/$gitee/releases/latest" -TimeoutSec 20).tag_name
  if (-not $tag) { throw '连不上 Gitee，请检查网络后再试。' }
  Invoke-WebRequest "https://gitee.com/$gitee/releases/download/$tag/$file" -OutFile $zip -UseBasicParsing
}
# 国内网络连 GitHub 经常很慢或失败：设了 PR_MIRROR=gitee 就直接用 Gitee，否则 GitHub 失败时自动换 Gitee
if ($env:PR_MIRROR -eq 'gitee') { From-Gitee }
else {
  try {
    Write-Host '📚 正在下载「读论文」…'
    Invoke-WebRequest "https://github.com/$repo/releases/latest/download/$file" -OutFile $zip -UseBasicParsing
  } catch {
    Write-Host '⚠️ GitHub 下载失败，改从 Gitee 下载…'
    From-Gitee
  }
}

# 如果正在运行，先退出旧版本
Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$dest*" } | Stop-Process -Force
Start-Sleep -Seconds 1
foreach ($d in 'app', 'runtime') { if (Test-Path "$dest\$d") { Remove-Item "$dest\$d" -Recurse -Force } }
Expand-Archive $zip -DestinationPath $env:LOCALAPPDATA -Force
Remove-Item $zip

# 桌面和开始菜单快捷方式
$ws = New-Object -ComObject WScript.Shell
foreach ($folder in [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) {
  $lnk = $ws.CreateShortcut((Join-Path $folder '读论文.lnk'))
  $lnk.TargetPath = "$dest\PaperReader.bat"
  $lnk.WorkingDirectory = $dest
  $lnk.IconLocation = "$dest\app\public\icon.ico"
  $lnk.WindowStyle = 7   # 最小化运行
  $lnk.Save()
}

Write-Host '✅ 安装好了！以后双击桌面上的「读论文」就能打开。'
Write-Host "   论文和批注保存在：$env:USERPROFILE\PaperReader"
Start-Process "$dest\PaperReader.bat" -WindowStyle Minimized
