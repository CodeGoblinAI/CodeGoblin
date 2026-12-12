# Anonymous usage counter

CodeGoblin sends one message a day from each of the terminal app and the web app, so the people building it can
tell whether anyone uses it. npm's download counts cannot: every platform's package gets about the same number as
the main one, which is mirrors and scanners, not people.

**What is sent** (`src/core/usage-stats.ts`, `usagePayload`): the version, the OS (windows, macos, linux), the
processor type (x64, arm64), terminal or web, and a random id made on the first start. Nothing else: never prompts,
answers, code, file names, paths, keys, the model or the provider.

**When**: never on the first start, which shows what is sent and how to turn it off. After that, at most once a day
per app. Never from a source checkout (a version ending in `-dev`).

**Turning it off**: Settings > Anonymous usage stats, `DO_NOT_TRACK=1`, or `CODEGOBLIN_DISABLE_TELEMETRY=1`.
`/status` says whether it is on.

**What is kept** (`schema.sql`): those fields and the day (UTC). The worker (`worker.js`) reads nothing else from the
request and stores no IP address. Once a day it also saves the public npm download counts and the GitHub repository
numbers, which npm and GitHub only show for 30 and 14 days.
