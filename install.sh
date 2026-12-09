#!/bin/bash
# 读论文 · 一键安装（Mac）。在「终端」里运行：
#   curl -fsSL https://raw.githubusercontent.com/LinanHuang004/paper-reading-tracker/main/install.sh | bash
# 再运行一次就是更新到最新版，你的批注和论文不会丢（保存在 ~/PaperReader）。
set -e
REPO="LinanHuang004/paper-reading-tracker"
[ "$(uname)" = "Darwin" ] || { echo "这个脚本只适用于 Mac。Windows 请看 README。"; exit 1; }
if [ "$(uname -m)" = "arm64" ]; then ARCH=arm64; else ARCH=x64; fi
URL="https://github.com/$REPO/releases/latest/download/PaperReader-mac-$ARCH.zip"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

echo "📚 正在下载「读论文」…"
curl -fL# "$URL" -o "$TMP/app.zip"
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
