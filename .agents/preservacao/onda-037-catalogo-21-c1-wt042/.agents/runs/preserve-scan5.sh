#!/usr/bin/env bash
# Varredura ONDA-035 v5: hashing em lote via --stdin-paths. Uso: preserve-scan5.sh <wt> <outdir>
set -uo pipefail
WT="$1"; OUTDIR="$2"
mkdir -p "$OUTDIR"
name=$(echo "$WT" | sed 's#[/:]#_#g')
out="$OUTDIR/$name.missing.txt"; : > "$out"
[ -d "$WT" ] || { echo "SKIP(missing) $WT"; exit 0; }
git -C "$WT" rev-parse --git-dir >/dev/null 2>&1 || { echo "SKIP(no-git) $WT"; exit 0; }
declare -A BLOBS
while IFS= read -r h; do BLOBS["$h"]=1; done < /tmp/all_blobs.txt
TMP=$(mktemp /tmp/scan5-files.XXXXXX)
# tracked modificados (sem untracked)
git -C "$WT" status --porcelain -uno 2>/dev/null | while IFS= read -r line; do
  [ -n "$line" ] || continue
  f="${line:3}"; f="${f##* -> }"
  [ -f "$WT/$f" ] && printf '%s\n' "$f" >> "$TMP"
done
# untracked nao-ignorados
git -C "$WT" ls-files --others --exclude-standard 2>/dev/null >> "$TMP"
# dedup + filtra existentes
sort -u "$TMP" -o "$TMP"
n=0; m=0
# hash em lote (chunks de 2000)
: > /tmp/scan5-hashes.$$
cd "$WT" && git hash-object --stdin-paths < "$TMP" > /tmp/scan5-hashes.$$ 2>/dev/null || true
# alinha paths x hashes (mesma ordem)
paste -d' ' "$TMP" /tmp/scan5-hashes.$$ 2>/dev/null | while IFS=' ' read -r f h; do
  [ -n "$h" ] || continue
  if [ -z "${BLOBS[$h]:-}" ]; then echo "$f" >> "$out"; fi
done
n=$(wc -l < "$TMP"); m=$(sort -u "$out" | wc -l)
rm -f "$TMP" /tmp/scan5-hashes.$$
echo "DONE $WT files=$n missing=$m"
