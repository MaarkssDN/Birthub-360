#!/usr/bin/env bash
# Varredura ONDA-035 v6: -z (paths crus), hash em lote. Uso: preserve-scan6.sh <wt> <outdir>
set -uo pipefail
WT="$1"; OUTDIR="$2"
mkdir -p "$OUTDIR"
name=$(echo "$WT" | sed 's#[/:]#_#g')
out="$OUTDIR/$name.missing.txt"; : > "$out"
[ -d "$WT" ] || { echo "SKIP(missing) $WT"; exit 0; }
git -C "$WT" rev-parse --git-dir >/dev/null 2>&1 || { echo "SKIP(no-git) $WT"; exit 0; }
declare -A BLOBS
while IFS= read -r h; do BLOBS["$h"]=1; done < /tmp/all_blobs.txt
TMP=$(mktemp /tmp/scan6-files.XXXXXX); HSH=$(mktemp /tmp/scan6-hash.XXXXXX)
trap 'rm -f "$TMP" "$HSH"' EXIT
# tracked: status -z -uno  (formato: "XY path\0"; rename: "XY new\0old\0")
while IFS= read -r -d '' ent; do
  st="${ent:0:2}"; f="${ent:3}"
  case "$st" in R*|C*) IFS= read -r -d '' _old;; esac
  [ -f "$WT/$f" ] && printf '%s\n' "$f" >> "$TMP"
done < <(git -C "$WT" status --porcelain -z -uno 2>/dev/null)
# untracked nao-ignorados (-z = paths crus)
git -C "$WT" ls-files -z --others --exclude-standard 2>/dev/null | tr '\0' '\n' >> "$TMP"
sort -u "$TMP" -o "$TMP"
n=$(wc -l < "$TMP")
[ "$n" -eq 0 ] && { echo "DONE $WT files=0 missing=0"; exit 0; }
( cd "$WT" && git hash-object --stdin-paths < "$TMP" > "$HSH" 2>/dev/null ) || true
nh=$(wc -l < "$HSH")
if [ "$nh" != "$n" ]; then echo "WARN hash-mismatch files=$n hashes=$nh $WT" >&2; fi
paste -d'\t' "$TMP" "$HSH" | while IFS=$'\t' read -r f h; do
  [ -n "$h" ] || continue
  [ -z "${BLOBS[$h]:-}" ] && echo "$f" >> "$out"
done
m=$(sort -u "$out" | wc -l)
echo "DONE $WT files=$n missing=$m"
