#!/bin/bash
# 双击即可本地预览（macOS）
# 也可以指定端口：./serve.command 9000

cd "$(dirname "$0")" || exit 1

PORT="${1:-8000}"
URL="http://localhost:${PORT}"

echo ""
echo "  小灶 · 我的菜谱"
echo "  预览地址：${URL}"
echo "  按 Ctrl+C 停止"
echo ""

( sleep 1; open "${URL}" ) &

exec python3 -m http.server "${PORT}"
