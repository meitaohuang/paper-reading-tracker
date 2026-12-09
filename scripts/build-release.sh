#!/bin/bash
# 打包一键安装版（需要在 Mac 上运行）：
#   dist/PaperReader-mac-arm64.zip   dist/PaperReader-mac-x64.zip   dist/PaperReader-windows-x64.zip
# 每个包里都自带 Node.js，用户不需要另外安装任何东西。
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
VERSION=$(node -p "require('./package.json').version")
NODE_VER="${NODE_VER:-$(curl -fsSL https://nodejs.org/dist/index.json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).find(v=>v.version.startsWith("v22.")).version))')}"
OUT="$ROOT/dist"; WORK="$OUT/.work"; CACHE="$OUT/.cache"
rm -rf "$WORK" "$OUT"/*.zip; mkdir -p "$WORK" "$CACHE"
echo "▶ 读论文 v$VERSION，Node $NODE_VER"

# ---- 1. 下载 Node 并校验
curl -fsSL "https://nodejs.org/dist/$NODE_VER/SHASUMS256.txt" -o "$CACHE/SHASUMS256-$NODE_VER.txt"
fetch() {
  local f="$1"
  [ -f "$CACHE/$f" ] || curl -fL# "https://nodejs.org/dist/$NODE_VER/$f" -o "$CACHE/$f"
  (cd "$CACHE" && grep " $f\$" "SHASUMS256-$NODE_VER.txt" | shasum -a 256 -c - >/dev/null) || { echo "校验失败: $f"; rm -f "$CACHE/$f"; exit 1; }
}
fetch "node-$NODE_VER-darwin-arm64.tar.gz"
fetch "node-$NODE_VER-darwin-x64.tar.gz"
fetch "node-$NODE_VER-win-x64.zip"

# ---- 2. 准备程序本身（只装运行需要的依赖，删掉用不到的 pdfjs 文件）
APP="$WORK/app"; mkdir -p "$APP"
cp -R server.js online.js vocab-sync.js package.json package-lock.json LICENSE public "$APP/"
(cd "$APP" && npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund --loglevel=error)
P="$APP/node_modules/pdfjs-dist"
rm -rf "$P/build" "$P/web" "$P/types" "$P/image_decoders" "$P/legacy/web" "$P/legacy/image_decoders" "$APP/node_modules/@napi-rs"
find "$P" -name '*.map' -delete
# Windows 快捷方式用的图标
python3 - "$APP/public/icon.png" "$APP/public/icon.ico" <<'PY'
import struct, sys
png = open(sys.argv[1], 'rb').read()
open(sys.argv[2], 'wb').write(struct.pack('<HHH', 0, 1, 1) + struct.pack('<BBBBHHII', 0, 0, 0, 0, 1, 32, len(png), 22) + png)
PY

# ---- 3. Mac：读论文.app
ICONSET="$WORK/AppIcon.iconset"; mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s public/icon.png --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  d=$((s*2)); [ $d -le 512 ] && sips -z $d $d public/icon.png --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$WORK/AppIcon.icns"
for arch in arm64 x64; do
  B="$WORK/mac-$arch/读论文.app/Contents"
  mkdir -p "$B/MacOS" "$B/Resources"
  sed "s/__VERSION__/$VERSION/g" packaging/Info.plist > "$B/Info.plist"
  cp packaging/mac-launcher.sh "$B/MacOS/PaperReader"; chmod +x "$B/MacOS/PaperReader"
  cp "$WORK/AppIcon.icns" "$B/Resources/"
  tar -xzf "$CACHE/node-$NODE_VER-darwin-$arch.tar.gz" -C "$WORK" "node-$NODE_VER-darwin-$arch/bin/node"
  mv "$WORK/node-$NODE_VER-darwin-$arch/bin/node" "$B/Resources/node"
  cp -R "$APP" "$B/Resources/app"
  (cd "$WORK/mac-$arch" && ditto -c -k --keepParent "读论文.app" "$OUT/PaperReader-mac-$arch.zip")
done

# ---- 4. Windows：PaperReader 文件夹（文件名全用英文，避免解压后乱码）
W="$WORK/win/PaperReader"; mkdir -p "$W/runtime"
unzip -q -j "$CACHE/node-$NODE_VER-win-x64.zip" "node-$NODE_VER-win-x64/node.exe" -d "$W/runtime"
cp -R "$APP" "$W/app"
sed 's/$/\r/' packaging/PaperReader.bat > "$W/PaperReader.bat"
(cd "$WORK/win" && zip -qr "$OUT/PaperReader-windows-x64.zip" PaperReader)

rm -rf "$WORK"
ls -lh "$OUT"/*.zip
