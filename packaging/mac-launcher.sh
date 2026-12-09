#!/bin/bash
# 读论文.app 的启动脚本：用 App 里自带的 Node 运行服务，数据放在 ~/PaperReader
R="$(cd "$(dirname "$0")/../Resources" && pwd)"
H="${PAPER_READER_HOME:-$HOME/PaperReader}"
mkdir -p "$H/Papers" "$H/data"
LOG="$H/data/log.txt"
if [ -f "$LOG" ] && [ "$(stat -f%z "$LOG")" -gt 1000000 ]; then mv -f "$LOG" "$LOG.old"; fi
export DATA_DIR="$H/data" PAPERS_DIR="$H/Papers" PACKAGED=1 OPEN_BROWSER="${OPEN_BROWSER:-1}"
exec "$R/node" "$R/app/server.js" >> "$LOG" 2>&1
