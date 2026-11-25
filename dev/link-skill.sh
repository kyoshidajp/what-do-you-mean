#!/usr/bin/env bash
# 開発中のスキルを ~/.claude/skills/what-do-you-mean にシンボリックリンクする。
# リポジトリを編集すると、そのまま Claude Code の /what-do-you-mean に反映される。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${HOME}/.claude/skills/what-do-you-mean"
mkdir -p "${HOME}/.claude/skills"
if [ -e "$DEST" ] && [ ! -L "$DEST" ]; then
  mv "$DEST" "${DEST}.bak.$(date +%Y%m%d%H%M%S)"
  echo "既存のインストールを退避しました: ${DEST}.bak.*"
fi
ln -sfn "$ROOT/skill/what-do-you-mean" "$DEST"
echo "リンクしました: $DEST -> $ROOT/skill/what-do-you-mean"
