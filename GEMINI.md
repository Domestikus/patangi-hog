## Wayfinder GitHub Issues Sync Rule
After creating, editing, commenting on, or closing any GitHub Issue, always run `./scripts/sync-issues.sh`, commit `docs/ISSUES_SNAPSHOT.json` (`chore: refresh GitHub issues snapshot`), and `git push` to `origin/main` so Gemini Web App `Import code` snapshots always include the latest issues.
