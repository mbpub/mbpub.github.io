#!/bin/bash
set -euo pipefail

git config user.name "bloguser"
git config user.email "bloguser@no-email.invalid"

CDATE="Tue, 03 Oct 2026 12:00:00 +0000"
MESSAGE="${1:-commit}"

git add -A
GIT_AUTHOR_DATE="${CDATE}" \
GIT_COMMITTER_DATE="${CDATE}" \
  git commit --date="${CDATE}" -m "${MESSAGE}"
