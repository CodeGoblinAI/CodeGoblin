---
description: report dependency updates (patch and minor only) and known vulnerabilities - changes nothing
---

Read @package.json. For every dependency, report the newest patch or minor version (never a major), with a
line on what changed and a link to its changelog or release notes. Then run `bun audit` and report every
known vulnerability: the package, the severity, the advisory, and whether a non-major update fixes it.

Do not change package.json or bun.lock. Write the report to `deps-report.md` and summarise it in three lines:
what is safe to update now, what needs care, and anything vulnerable.
