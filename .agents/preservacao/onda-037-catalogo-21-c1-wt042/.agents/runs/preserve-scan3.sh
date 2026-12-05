#!/usr/bin/env bash
# Varredura ONDA-035 v3: 1 worktree por invocacao. Uso: preserve-scan3.sh <wt> <outdir>
# Exclui dirs regeneraveis do status (node_modules, dist, build, etc) — classe C.
set -uo pipefail
WT="$1"; OUTDIR="$2"
mkdir -p "$OUTDIR"
name=$(echo "$WT" | sed 's#[/:]#_#g')
out="$OUTDIR/$name.missing.txt"; : > "$out"
[ -d "$WT" ] || { echo "SKIP(missing) $WT"; exit 0; }
git -C "$WT" rev-parse --git-dir >/dev/null 2>&1 || { echo "SKIP(no-git) $WT"; exit 0; }
declare -A BLOBS
while IFS= read -r h; do BLOBS["$h"]=1; done < /tmp/all_blobs.txt
n=0; m=0
while IFS= read -r -d '' ent; do
  st="${ent:0:2}"; f="${ent:3}"
  f="${f#\"}"; f="${f%\"}"
  [ -f "$WT/$f" ] || continue
  h=$(git -C "$WT" hash-object -- "$f" 2>/dev/null) || continue
  n=$((n+1))
  [ -z "${BLOBS[$h]:-}" ] && { m=$((m+1)); echo "$f" >> "$out"; }
done < <(git -C "$WT" status --porcelain -z -uall -- . \
  ':(exclude,glob)**/node_modules/**' ':(exclude,glob)node_modules/**' \
  ':(exclude,glob)**/dist/**' ':(exclude,glob)**/.next/**' \
  ':(exclude,glob)**/coverage/**' ':(exclude,glob)**/.turbo/**' \
  ':(exclude,glob)**/build/**' ':(exclude,glob)**/.cache/**' \
  ':(exclude,glob)**/*.tsbuildinfo' 2>/dev/null)
echo "DONE $WT files=$n missing=$m"
