#!/bin/bash
# 把一个已经在 GitHub 发布的版本同步到 Gitee 镜像（国内用户从这里下载）：
#   ./scripts/publish-gitee.sh v1.6.1
# 需要：git remote「gitee」，钥匙串里存好的 Gitee 私人令牌（projects 权限），dist/ 里是这个版本的安装包。
set -e
cd "$(dirname "$0")/.."
TAG="${1:?用法: $0 <tag>，比如 v1.6.1}"
GITEE="linanhuang/paper-reading-tracker"
API="https://gitee.com/api/v5/repos/$GITEE"
TOKEN=$(printf "protocol=https\nhost=gitee.com\nusername=linanhuang\n\n" | git credential-osxkeychain get | sed -n 's/^password=//p')
[ -n "$TOKEN" ] || { echo "钥匙串里没有 Gitee 令牌"; exit 1; }

GIT_TERMINAL_PROMPT=0 git push -q gitee main
GIT_TERMINAL_PROMPT=0 git push -q gitee "$TAG"

BODY=$(gh release view "$TAG" --json body -q .body 2>/dev/null || echo "$TAG")
RID=$(curl -s -m 30 -X POST "$API/releases" --form-string "access_token=$TOKEN" --form-string "tag_name=$TAG" \
  --form-string "name=读论文 $TAG" --form-string "body=$BODY" --form-string "target_commitish=main" |
  python3 -c "import sys,json; print(json.load(sys.stdin).get('id',''))")
[ -n "$RID" ] || { echo "在 Gitee 创建版本失败"; exit 1; }
echo "Gitee release $TAG created ($RID)"
for f in dist/*.zip; do
  curl -s -m 1800 -X POST "$API/releases/$RID/attach_files" --form-string "access_token=$TOKEN" -F "file=@$f" |
    python3 -c "import sys,json; d=json.load(sys.stdin); print('uploaded', d.get('name'), d.get('size'))"
done
echo "done: https://gitee.com/$GITEE/releases/tag/$TAG"
