#!/usr/bin/env bash
set -euo pipefail

mkdir -p docs
FIELDS="number,title,state,labels,assignees,parent,subIssues,blockedBy,blocking,body,comments"
if ! gh issue list --state all --limit 100 --json "$FIELDS" > docs/ISSUES_SNAPSHOT.json 2>/dev/null; then
  gh issue list --state all --limit 100 --json "number,title,state,labels,assignees,body,comments" > docs/ISSUES_SNAPSHOT.json
fi
