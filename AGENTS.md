## Agent skills

### Issue tracker

Issues and specs live as GitHub Issues in `Domestikus/patangi-hog` via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at repo root). See `docs/agents/domain.md`.

## Wayfinder GitHub Issues Sync Rule
After creating, editing, commenting on, or closing any GitHub Issue, always run `./scripts/sync-issues.sh`, commit `docs/ISSUES_SNAPSHOT.json` and `docs/NEON_CONTEXT.md` (`chore: refresh GitHub issues snapshot`), and `git push` to `origin/main` so Gemini Web App `Import code` snapshots and `docs/NEON_CONTEXT.md` uploads always include the latest issues and repo context.
