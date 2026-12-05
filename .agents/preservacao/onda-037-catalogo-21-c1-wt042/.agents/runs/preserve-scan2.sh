#!/usr/bin/env bash
# Triagem ONDA-035 v2: membership em /tmp/all_blobs.txt (todos os blobs alcancaveis por refs).
LIST="$1"; OUTDIR="$2"; MAIN="D:/Github/Birthub-360"
mkdir -p "$OUTDIR"
declare -A BLOBS
while IFS= read -r h; do BLOBS["$h"]=1; done < /tmp/all_blobs.txt
echo "blobset=${#BLOBS[@]}"
while IFS= read -r wt; do
  [ -d "$wt" ] || { echo "SKIP(missing) $wt"; continue; }
  git -C "$wt" rev-parse --git-dir >/dev/null 2>&1 || { echo "SKIP(no-git) $wt"; continue; }
  name=$(echo "$wt" | sed 's#[/:]#_#g')
  out="$OUTDIR/$name.missing.txt"; : > "$out"
  n=0; m=0
  while IFS= read -r line; do
    f="${line:3}"
    [ -f "$wt/$f" ] || continue
    h=$(git -C "$wt" hash-object -- "$f" 2>/dev/null) || continue
    n=$((n+1))
    [ -z "${BLOBS[$h]:-}" ] && { m=$((m+1)); echo "$f" >> "$out"; }
  done < <(git -C "$wt" status --porcelain -uall 2>/dev/null)
  echo "DONE $wt files=$n missing=$m"
done < "$LIST"
