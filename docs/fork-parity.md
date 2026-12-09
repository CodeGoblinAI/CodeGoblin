# Parity with CodeGoblin 0.3 (the fork)

CG-Next replaces the public CodeGoblin only when every test passes and it does what the fork does at least as
well (Shawn, 2026-11-25). Found by comparing the fork's source (`C:\Users\shawn\code\CodeGoblin`:
`core/src/command/catalog.ts`, `codegoblin/src/cli/cmd/*`, `codegoblin/src/tool/*`) with CG-Next, and
narrowed by Shawn on 2026-11-26: not everything the fork had is wanted.

## Decided

- **Models**: not the fork's whole catalogue. Every model the CodeGoblin X account announced, plus the popular
  current ones. Done 2026-11-26 (see below); the rest of models.dev is still a /connect away for any provider.
- **Commands stay light**: the fork's ~30 command-line subcommands are not being copied. CG-Next keeps
  `codegoblin`, `web`, `run`, `upgrade`, `--version`, `--help`; anything else is reached inside the app.
- **Plugins**: the fork's `/plugins` marketplace was never fully built, so there is nothing to carry over.
- **Memory tool**: added 2026-11-26, can be switched off and managed in Settings > Memory.
- **Error checks after edits** (the fork's LSP diagnostics): added 2026-11-27. After write_file, edit_file or
  apply_patch the model is told the errors in the changed files, from the project's own TypeScript (in a helper
  process) or a language server already installed (pyright/basedpyright/ty, gopls, rust-analyzer, clangd).
  Nothing is downloaded, by Shawn's choice; the fork fetched servers from npm. Settings > Error checks. The fork's
  model-facing `lsp` tool (definition, hover, references) was not ported.
- Desktop app, VS Code extension, GitHub Action, Nix: dropped for now (agreed 2026-11-15).

## Models the CodeGoblin account announced

Taken from the catalogue PRs its posts linked (CodeGoblinAI/CodeGoblin #50-#139). All are offered:

| Provider | Models | How CG-Next has them |
|---|---|---|
| Anthropic | Claude Fable 5.2 and 5.1, Opus 5.5 and 5, Sonnet 5.5 | Claude sign-in (Claude CLI), OpenRouter, Experiential Labs |
| OpenAI | GPT-6.2 Astra and Sol, GPT-6.1 Terra and Sol, GPT-6 Sol, Luna and Astra | built in |
| Google | Gemini 4 Carbon and Hydrogen (+ Neon, Argon, 3.8 Flash, 3.5 Flash and Flash Lite) | built in, since 2026-11-26 |
| xAI | Grok 4.5 (+ 4.6, 4.7) | built in, since 2026-11-26 |
| Moonshot | Kimi K3.1 Pro and Highspeed, K3, K2.7 | built in |
| Meta | Muse Spark 1.1-1.3, Muse Ember | built in (live list), OpenRouter |
| Others | MiniMax M3.1 Flash, Qwen3.8 Max/27B/Flash Next, DeepSeek V4.1 Flash, GLM 5.2, Refuseless, Experiential Labs | built in or catalogue |

Pictures and video: Nano Banana, Nano Banana 2, 2.1 and Pro, Gemini Omni 1.2 Flash video, Grok Imagine
(pictures and video), GPT Image 1 and 1 Mini, Qwen Image Pro and Edit, Tripo 3D, ElevenLabs and Google voices.

## Still open

| Gap | Why it matters | Recommendation |
|---|---|---|
| `/variants`, `/warp`, `/org` | `/variants` is `/effort`; `/warp` moved a conversation to another worktree; `/org` was for console accounts | Done 2026-12-09: `/variants` is `/effort`, `/warp` is `/worktree`; `/org` left |
| Conversation share links | The fork uploaded to OpenCode's share server | Done 2026-12-09: `/share` makes a secret gist under the user's own GitHub login (shown before uploading), `/unshare` deletes it; terminal and web |
| Plan enter/exit tools | The fork's model could switch plan mode itself | CG-Next's plan mode is the person's switch; leave |

## The fork's checks and bots (looked for 2026-11-26)

The fork's own repository kept typecheck, test, native-test, Nix and Storybook workflows; the bots people remember
were OpenCode's, deleted when it was forked (in its history: `review.yml`, `guidelines-check.yml`,
`docs-update.yml`, `duplicate-issues.yml`, `triage.yml`, `pr-title.yml`, `pr-standards.yml`, stale/close and
recap jobs, `opencode.yml` - the `/oc` GitHub agent). They ran OpenCode itself with OpenCode's keys.

| What | Now in CG-Next |
|---|---|
| Typecheck, tests, build, install check on three systems | `test.yml` |
| Known vulnerabilities in dependencies | `bun audit --audit-level=high` in `test.yml` (2026-11-26) |
| Developer prompt commands (`/rmslop`, `/spellcheck`, `/learn`, `/commit`, dependency report) | `.codegoblin/command/` in this repository, for working on CG-Next; not shipped |
| The "shouldn't happen" cases: no internet, provider errors, filters and refusals, broken streams | `pass-faults.mjs` (the fault bot) |
| Mashing keys and clicks, and a seeded monkey | `pass-web-mash`, `pass-tui-mash`, `pass-work-mash-*`, `pass-monkey` |
| An AI review of a pull request on `/review` | `review.yml` (2026-12-09): comment `/review` on a pull request; `codegoblin run` reads the diff piped to it and a cheap model's review is posted back. Needs the `REVIEW_API_KEY` secret, and works once on main |
| PR title and standards checks, duplicate-issue and triage bots, stale jobs | Not needed until the public repository has outside contributors |

## Where CG-Next already goes further

Video generation, the 3D viewer, media kept in conversations, the llama.cpp engine installer, Ollama and LM
Studio, Gemini and Grok on the same key as their pictures, the browser panel the model drives, background
jobs, voice input, `/boost` subagents, the Refuseless and Experiential Labs catalogues, the spend brake, and
the mash and monkey passes.
