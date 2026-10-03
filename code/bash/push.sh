#!/bin/bash
set -e

git remote set-head origin --auto >/dev/null 2>&1 || true
branch="$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||')"

if [ -z "$branch" ]; then
  echo "Could not determine origin default branch." >&2
  exit 1
fi

git push -u origin "$branch"
