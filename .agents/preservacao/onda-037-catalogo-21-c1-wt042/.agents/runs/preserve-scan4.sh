#!/usr/bin/env bash
# Varredura ONDA-035 v4: 1 worktree por invocacao. Uso: preserve-scan4.sh <wt> <outdir>
# tracked: git status -uno (sem untracked). untracked: git ls-files --others --exclude-standard
# (respeita .gitignore -> node_modules/dist nunca sao enumerados = classe C).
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
check() {
  local f="$1"
  [ -f "$WT/$f" ] || return 0
  local h
  h=$(git -C "$WT" hash-object -- "$f" 2>/dev/null) || return 0
  n=$((n+1))
  [ -z "${BLOBS[$h]:-}" ] && { m=$((m+1)); echo "$f" >> "$out"; }
}
# tracked modificados/deletados-renomeados (sem untracked)
while IFS= read -r line; do
  [ -n "$line" ] || continue
  f="${line:3}"
  f="${f##* -> }"
  check "$f"
done < <(git -C "$WT" status --porcelain -uno 2>/dev/null)
# untracked nao-ignorados
while IFS= read -r f; do
  [ -n "$f" ] || continue
  check "$f"
done < <(git -C "$WT" ls-files --others --exclude-standard 2>/dev/null)
echo "DONE $WT files=$n missing=$m"
