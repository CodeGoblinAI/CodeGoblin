# Parity with CodeGoblin 0.3 (the fork)

CG-Next replaces the public CodeGoblin only when every test passes and it does everything the fork does at
least as well (Shawn, 2026-11-25). This is what is still missing, found by comparing the fork's source
(`C:\Users\shawn\code\CodeGoblin`, `core/src/command/catalog.ts`, `codegoblin/src/cli/cmd/*`,
`codegoblin/src/tool/*`) with CG-Next on 2026-11-25. Earlier rounds closed the in-app gaps found by using the
fork (see the brain skill's history); this round lists what remains.

## Commands inside the app

Every fork command exists except these, which answer "not wired yet" (`PENDING_COMMANDS` in
`src/core/commands.ts`):

| Command | What it did in the fork | Recommendation |
|---|---|---|
| `/plugins` (`/market`) | Browse and install MCP servers, skills and plugins from a catalogue | Build: people used it to add tools |
| `/variants` | "Choose a model-specific variant" (a model's reasoning variants) | Point it at `/effort`, which is that choice in CG-Next |
| `/org` | Switch organisation on a console account | Only for console accounts; low |
| `/warp` | Switch workspace; experimental, behind `CODEGOBLIN_EXPERIMENTAL_WORKSPACES` | Covered by `/project`, `/worktree` and `/branch`; make it an alias |
| `/widget`, `/widget-settings` | The native desktop status widget | Dropped with the desktop app for now |

## Command-line subcommands

CG-Next has `codegoblin`, `web`, `run`, `upgrade`, `--version`, `--help`. The fork also had:

| Fork subcommand | What it does | Recommendation |
|---|---|---|
| `models [provider]` | List models | Build (small) |
| `providers` (login / list / logout) | Manage keys from a shell | Build (small; same store as `/connect`) |
| `session` (list / delete), `export [id]`, `import <file>` | Conversations as JSON | Build (small; `/export` and `/import` exist in the app) |
| `stats` | Token use and cost | Build (small; `/usage` exists) |
| `image`, `audio`, `model3d` | Generate from a shell | Build, with `video` (small; `runMedia` exists) |
| `runtime <command>` | Local llama.cpp runtime | Build as `local` (small; `/local` exists) |
| `memory list` | Stored memories | Build (small) |
| `mcp` (add / list / remove) | MCP servers from a shell | Build (medium) |
| `open [target]` | Open the latest output | Build (small) |
| `acp` | Agent Client Protocol server (Zed and other editors) | Build (medium-large): editor users depend on it |
| `serve` | Headless HTTP server for the SDK and the desktop app | Decide: only needed for those clients |
| `pr <number>` | Check out a GitHub PR and start on it | Build (medium) |
| `agent create` | Write a new agent file | Build (small) |
| `github` | GitHub agent / Action | Dropped for now (agreed) |
| `uninstall` | Remove CodeGoblin and its files | Build carefully (recycle bin on Windows, says what goes) |
| `status`, `db`, `plug`, `account`, `generate` | Fork internals: sidecar status, its SQLite shell, plugin install, console login, SDK generation | Not applicable, or follows `/plugins` |

## What the model can use

CG-Next has every fork tool (read, write, edit, patch, glob, grep, list, shell, web fetch and search, todo,
skill, question, task, repo clone/overview) except:

| Fork tool | What it does | Recommendation |
|---|---|---|
| `lsp` (+ diagnostics after each edit) | Language servers report errors to the model as it edits | Build: the biggest quality gap for code work |
| `memory` | The model saves something to memory itself | Build (small; `/memory` exists for people) |
| `plan-enter` / `plan-exit` | The model switches plan mode | Decide: CG-Next's plan mode is the person's switch |

## Elsewhere

- Conversation share links (`share/`): not in CG-Next. Decide whether wanted.
- Desktop app, VS Code extension, GitHub Action, Nix: dropped for now (agreed 2026-11-15).

## Where CG-Next already goes further

Video generation, the 3D viewer, media kept in conversations, the llama.cpp engine installer, Ollama and LM
Studio, the browser panel the model drives, background jobs, voice input, `/boost` subagents, Refuseless and
Experiential Labs catalogues, the spend brake, and the mash and monkey passes.
