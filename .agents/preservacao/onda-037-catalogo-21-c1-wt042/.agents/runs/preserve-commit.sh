#!/usr/bin/env bash
# Commit plumbing-based: preserva arquivos de uma worktree numa branch nova SEM checkout.
# Uso: preserve-commit.sh <worktree> <base_sha> <branch> <file_list> <msg>
set -euo pipefail
WT="$1"; BASE="$2"; BRANCH="$3"; LIST="$4"; MSG="$5"
MAIN="D:/Github/Birthub-360"
IDX=$(mktemp /tmp/preserve-idx.XXXXXX)
export GIT_INDEX_FILE="$IDX"
trap 'rm -f "$IDX"' EXIT
cd "$MAIN"
git read-tree "$BASE"
n=0
while IFS= read -r f; do
  [ -n "$f" ] || continue
  [ -f "$WT/$f" ] || { echo "SKIP missing-on-disk $f"; continue; }
  blob=$(git -C "$WT" hash-object -w -- "$f")
  git update-index --add --cacheinfo "100644,$blob,$f"
  n=$((n+1))
done < "$LIST"
TREE=$(git write-tree)
COMMIT=$(git commit-tree "$TREE" -p "$BASE" -m "$MSG")
git update-ref "refs/heads/$BRANCH" "$COMMIT"
echo "COMMIT $COMMIT branch=$BRANCH files=$n"
