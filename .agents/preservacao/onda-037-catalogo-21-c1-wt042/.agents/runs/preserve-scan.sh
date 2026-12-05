#!/usr/bin/env bash
# Triagem ONDA-035: para cada worktree, lista arquivos cujo CONTEUDO nao existe em nenhum commit.
# Uso: bash preserve-scan.sh <lista-de-paths> <cache.tsv> <dir-saida>
LIST="$1"; CACHE="$2"; OUTDIR="$3"; MAIN="D:/Github/Birthub-360"
mkdir -p "$OUTDIR"
while IFS= read -r wt; do
  [ -d "$wt/.git" ] || [ -f "$wt/.git" ] || { echo "SKIP(no-git) $wt"; continue; }
  name=$(echo "$wt" | sed 's#[/:]#_#g')
  out="$OUTDIR/$name.missing.txt"
  : > "$out"
  total=0; missing=0
  git -C "$wt" status --porcelain -uall 2>/dev/null | sed 's/^...//' | while IFS= read -r f; do
    [ -f "$wt/$f" ] || continue
    h=$(git -C "$wt" hash-object "$wt/$f" 2>/dev/null) || continue
    total=$((total+1))
    if grep -q "^$h	" "$CACHE" 2>/dev/null; then
      grep "^$h	" "$CACHE" | grep -q FOUND && continue
      echo "$f" >> "$out"; continue
    fi
    if git -C "$MAIN" log --all --find-object="$h" --format=%H -1 2>/dev/null | grep -q .; then
      echo -e "$h\tFOUND" >> "$CACHE"
    else
      echo -e "$h\tMISSING" >> "$CACHE"; echo "$f" >> "$out"
    fi
  done
  echo "DONE $wt -> $(wc -l < "$out") missing"
done < "$LIST"
