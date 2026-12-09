#!/bin/bash
# 读论文 · 一键安装（Mac）。在「终端」里运行：
#   curl -fsSL https://raw.githubusercontent.com/LinanHuang004/paper-reading-tracker/main/install.sh | bash
# 国内用户（从 Gitee 下载）：
#   curl -fsSL https://gitee.com/linanhuang/paper-reading-tracker/raw/main/install.sh | PR_MIRROR=gitee bash
# 再运行一次就是更新到最新版，你的批注和论文不会丢（保存在 ~/PaperReader）。
set -e
REPO="LinanHuang004/paper-reading-tracker"
[ "$(uname)" = "Darwin" ] || { echo "这个脚本只适用于 Mac。Windows 请看 README。"; exit 1; }
if [ "$(uname -m)" = "arm64" ]; then ARCH=arm64; else ARCH=x64; fi
GITEE="linanhuang/paper-reading-tracker"
FILE="PaperReader-mac-$ARCH.zip"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

from_gitee() {
  echo "📚 正在从 Gitee 下载「读论文」…"
  TAG=$(curl -fsSL -m 20 "https://gitee.com/api/v5/repos/$GITEE/releases/latest" | sed -n 's/.*"tag_name":"\([^"]*\)".*/\1/p')
  [ -n "$TAG" ] || { echo "❌ 连不上 Gitee，请检查网络后再试。"; exit 1; }
  curl -fL# "https://gitee.com/$GITEE/releases/download/$TAG/$FILE" -o "$TMP/app.zip"
}
from_github() {
  echo "📚 正在下载「读论文」…"
  curl -fL# --connect-timeout 10 --speed-limit 20000 --speed-time 20 "https://github.com/$REPO/releases/latest/download/$FILE" -o "$TMP/app.zip"
}
# 国内网络连 GitHub 经常很慢或失败：指定了 PR_MIRROR=gitee 就直接用 Gitee，否则 GitHub 失败时自动换 Gitee
if [ "$PR_MIRROR" = "gitee" ]; then from_gitee
elif ! from_github; then echo "⚠️ GitHub 下载失败，改从 Gitee 下载…"; from_gitee; fi
ditto -x -k "$TMP/app.zip" "$TMP"

# 如果正在运行，先退出旧版本
pkill -f "读论文.app/Contents/Resources/node" 2>/dev/null || true
sleep 1

DEST="$HOME/Applications"; mkdir -p "$DEST"
rm -rf "$DEST/读论文.app"
mv "$TMP/读论文.app" "$DEST/"
# 桌面上放一个替身，方便双击打开
ln -sfn "$DEST/读论文.app" "$HOME/Desktop/读论文"

echo "✅ 安装好了！以后双击桌面上的「读论文」就能打开。"
echo "   论文和批注保存在：$HOME/PaperReader"
open "$DEST/读论文.app"
