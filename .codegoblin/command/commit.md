---
description: commit and push this branch, the way this repo writes commits
---

Commit and push the work in progress.

- Run `git branch --show-current` first. Never commit to `main` or `dev`; if on one, stop and say so.
- Subject: `type(area): sentence`, with type one of feat, fix, test, docs, chore, ci. Say what changed for
  the person using CodeGoblin, and why, in plain words - not "improved experience".
- Body: plain sentences on what was wrong and what is different now; name the tests that cover it.
- No AI attribution lines of any kind.
- Never commit secrets, `.env` files, `auth.json` or `.claude/settings.local.json`; leave unrelated untracked
  files alone.
- If there are conflicts, do not fix them: stop and say which files.
- Push with `GH_TOKEN="$(gh auth token --user shawnisikli)" git push origin <branch>`. Never merge.

## GIT STATUS --short

!`git status --short`

## GIT DIFF --stat

!`git diff --stat`
