#!/usr/bin/env bash
set -euo pipefail
shopt -s nullglob

mkdir -p docs
FIELDS="number,title,state,labels,assignees,parent,subIssues,blockedBy,blocking,body,comments"
if ! gh issue list --state all --limit 100 --json "$FIELDS" > docs/ISSUES_SNAPSHOT.json 2>/dev/null; then
  gh issue list --state all --limit 100 --json "number,title,state,labels,assignees,body,comments" > docs/ISSUES_SNAPSHOT.json
fi

{
  echo "# Repo & Wayfinder Context Bundle"
  echo ""
  echo "## Tracked File Tree"
  echo '````text'
  git ls-files
  echo '````'

  for f in README.md GLOSSARY.md SPEC.md docs/ARCHITECTURE_AND_WORKFLOW.md docs/adr/*.md; do
    if [ -f "$f" ]; then
      echo ""
      echo "## File: $f"
      echo '````markdown'
      cat "$f"
      echo ""
      echo '````'
    fi
  done

  echo ""
  echo "## File: docs/ISSUES_SNAPSHOT.json"
  echo '````json'
  cat docs/ISSUES_SNAPSHOT.json
  echo ""
  echo '````'
} > docs/NEON_CONTEXT.md
