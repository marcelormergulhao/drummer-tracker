#!/usr/bin/env bash
set -euo pipefail

# Publishes a generated static directory to root or a subdirectory (e.g. pr/14) on gh-pages.
# Usage:
#   publish-gh-pages.sh deploy <source_dir> [target_subdir]
#   publish-gh-pages.sh remove <target_subdir>

MODE="${1:-}"
ARG1="${2:-}"
ARG2="${3:-}"

if [[ "$MODE" != "deploy" && "$MODE" != "remove" ]]; then
  echo "Usage: $0 deploy <source_dir> [target_subdir] | remove <target_subdir>" >&2
  exit 1
fi

WORKTREE="$(mktemp -d)"
cleanup() {
  git worktree remove --force "$WORKTREE" 2>/dev/null || true
  rm -rf "$WORKTREE"
}
trap cleanup EXIT

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

if git ls-remote --exit-code --heads origin gh-pages >/dev/null 2>&1; then
  git fetch origin gh-pages:refs/remotes/origin/gh-pages
  git worktree add -B gh-pages "$WORKTREE" origin/gh-pages
else
  git worktree add --orphan -b gh-pages "$WORKTREE"
fi

if [[ "$MODE" == "deploy" ]]; then
  SRC_DIR="$(cd "$ARG1" && pwd)"
  SUBDIR="$ARG2"
  if [[ -z "$SUBDIR" ]]; then
    # Update root files while preserving pr/ previews
    find "$WORKTREE" -mindepth 1 -maxdepth 1 ! -name '.git' ! -name 'pr' -exec rm -rf {} +
    cp -R "$SRC_DIR"/. "$WORKTREE"/
    COMMIT_MSG="docs(arch): update main architecture site"
  else
    TARGET="$WORKTREE/$SUBDIR"
    rm -rf "$TARGET"
    mkdir -p "$TARGET"
    cp -R "$SRC_DIR"/. "$TARGET"/
    touch "$WORKTREE/.nojekyll"
    COMMIT_MSG="docs(arch): update preview for $SUBDIR"
  fi
else
  SUBDIR="$ARG1"
  if [[ -z "$SUBDIR" || ! -d "$WORKTREE/$SUBDIR" ]]; then
    echo "Nothing to remove for $SUBDIR"
    exit 0
  fi
  rm -rf "$WORKTREE/$SUBDIR"
  COMMIT_MSG="docs(arch): clean up preview for $SUBDIR"
fi

pushd "$WORKTREE" >/dev/null
git add -A
if git diff --cached --quiet; then
  echo "No gh-pages changes to publish."
  exit 0
fi
git commit -m "$COMMIT_MSG"
git push origin gh-pages
popd >/dev/null
