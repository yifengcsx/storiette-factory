#!/usr/bin/env bash
# 从 resources/icon-master.png 生成 macOS 应用图标（18 号票、spec §7）。
#
# 产物：
#   resources/icon.icns            — 10 个尺寸的图标包（16–1024）
#   resources/icon.png             — 1024 方形预览（Dock 开发期图标）
#   build/icon.iconset/*.png       — 中间产物，/build/ 已被 gitignore
#
# 约束：只以仓库内母版为源（不读取 .scratch/），可重复执行、幂等；
# iconset 保持方形、不预切圆角（macOS 自己加圆角遮罩，预切会双重圆角）。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MASTER="$ROOT/resources/icon-master.png"
ICONSET_DIR="$ROOT/build/icon.iconset"
ICNS="$ROOT/resources/icon.icns"
PREVIEW="$ROOT/resources/icon.png"

fail() {
  printf '错误：%s\n' "$1" >&2
  exit 1
}

[ "$(uname -s)" = "Darwin" ] || fail "生成 .icns 需要 macOS（当前系统：$(uname -s)）。"
command -v sips >/dev/null 2>&1 || fail "缺少 sips（macOS 自带图像工具）。"
command -v iconutil >/dev/null 2>&1 || fail "缺少 iconutil（macOS 自带图标打包工具）。"
[ -f "$MASTER" ] || fail "缺少母版 resources/icon-master.png（应随仓库入库）。"

master_width="$(sips -g pixelWidth "$MASTER" | awk '/pixelWidth:/ {print $2}')"
master_height="$(sips -g pixelHeight "$MASTER" | awk '/pixelHeight:/ {print $2}')"
if [ "$master_width" != "1024" ] || [ "$master_height" != "1024" ]; then
  fail "母版必须是 1024×1024 方形（当前 ${master_width}×${master_height}）。"
fi

rm -rf "$ICONSET_DIR"
mkdir -p "$ICONSET_DIR"

# 16/32 的轻微锐化是票面可选项；sips 不支持锐化，这里只缩放、不重绘。
render() { # render <边长像素> <文件名>
  sips -z "$1" "$1" "$MASTER" --out "$ICONSET_DIR/$2" >/dev/null
}

render 16 icon_16x16.png
render 32 icon_16x16@2x.png
render 32 icon_32x32.png
render 64 icon_32x32@2x.png
render 128 icon_128x128.png
render 256 icon_128x128@2x.png
render 256 icon_256x256.png
render 512 icon_256x256@2x.png
render 512 icon_512x512.png
render 1024 icon_512x512@2x.png

iconutil -c icns "$ICONSET_DIR" -o "$ICNS"
cp "$MASTER" "$PREVIEW"

[ -s "$ICNS" ] || fail "iconutil 未生成 resources/icon.icns。"
[ -s "$PREVIEW" ] || fail "未生成 resources/icon.png。"

printf '已生成：\n  %s\n  %s\n  %s（10 个条目）\n' "$ICNS" "$PREVIEW" "$ICONSET_DIR"