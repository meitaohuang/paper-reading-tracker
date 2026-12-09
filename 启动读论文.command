#!/bin/zsh
# 双击这个文件就能启动「读论文」。关掉这个终端窗口 = 关闭服务。
cd "$(dirname "$0")"
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && source "$NVM_DIR/nvm.sh"
if [ ! -d node_modules ]; then npm install; fi
(sleep 1.5 && open "http://localhost:8787") &
npm start
