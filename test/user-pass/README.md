# User passes

Scripts that drive CG-Next the way a person does: the terminal app in a real
PTY and the web app in headless Chromium, both against a fake model
(`fakeModel` in `harness.mjs`), in throwaway profile and project folders.

    node test/user-pass/pass-projects.mjs
    node test/user-pass/run-all.mjs      # every pass, one at a time, with a summary (--real adds pass-real)
    node test/user-pass/shots.mjs        # screenshots into output/shots

All of them took 26 minutes on 2026-12-09. Judge a pass by what it prints, not its exit code (run-all.mjs says
why); `pass-binary`, `pass-install` and `pass-update-notice` need `bun script/build.ts` first.

They are not part of `bun run test`. node-pty, playwright-core and prettier are
this repository's dev dependencies (`bun install`), and every path is found from
the checkout, so they run on any machine. The browser is Playwright's own
Chromium (`bunx playwright-core install chromium` the first time), a newer one
already in the same Playwright folder, or `CG_CHROMIUM=<path to chrome>`.

The web harness refuses to send a prompt unless the fixture model is selected.
`pass-balance-connect.mjs` is the one script that makes a real (free,
read-only) provider call.

Run them one at a time: under load a few (`pass-fav-dialog`, `pass-idle-compact`,
`pass-small`) can fail on timing alone.

## Real-model checks

The `real-*.ts` scripts and `pass-real.mjs` call a real provider and cost money,
a fraction of a cent each. They read a stored key into their own process only,
never print it, and use a throwaway profile.

    bun test/user-pass/real-image.ts [provider/model]   # is a picture really seen: by full path, and through read_file
    bun test/user-pass/real-refuseless.ts [model]       # Refuseless: effort levels, a tool round trip, usage
    bun test/user-pass/real-jobs.ts [provider/model]    # does a model start a dev server in the background unprompted
    bun test/user-pass/real-runaway.ts [provider/model] # a command far bigger than it looked: is it handed back, and what does the model do
    bun test/user-pass/real-turn-profile.ts [provider/model] [effort]   # where one simple task's time goes, step by step
    bun test/user-pass/real-effort-time.ts [provider/model] [efforts]   # the same tiny task at each reasoning effort
    bun test/user-pass/real-cache-check.ts              # prompt-cache reads
    bun test/user-pass/real-cost-check.ts [model ...]   # compares app spend readout vs provider balance to 6 decimals
    bun test/user-pass/real-everyday-tasks.ts           # everyday file/folder tasks in a sandboxed temp tree
    bun test/user-pass/real-rollback.ts                 # 0.3 <-> 0.4 shared-profile coexistence and rollback
    node test/user-pass/pass-real.mjs                   # a whole terminal turn on a real model

## A real window

A PTY shows text, not what the window looks like. `tui-window.mjs` opens the app
in Windows Terminal on a fake model and prints its TITLE and PID; `rt.ps1` types
into it and saves pictures to `output/shots`:

    node test/user-pass/tui-window.mjs 110 34
    powershell -File test/user-pass/rt.ps1 <PID> <TITLE> name "k:/model{ENTER}" "w:900" "s:model"

Stop the `tui-window.mjs` process when done; it keeps the fake model up.

## Mash buttons

Shawn's name for it: press every key and button a person presses without thinking, and check what then
holds - the text kept, what the model was sent, which conversation is on screen - not only that nothing
threw. `pass-web-mash.mjs` does the web app (typing every character, editing keys and undo, the clipboard,
/ and @ mid-sentence, Enter and Send mashed, Escape, conversations clicked fast, dialogs, pickers, the
terminal, Up for history, dropped files, a narrow window, a reload). `pass-tui-mash.mjs` does the terminal
app (every character, Alt+Enter, editing keys and Ctrl+Z, Esc and Ctrl+C on a draft, a long paste, / in a
sentence, Tab, Enter mashed, history, one Esc to stop and a double Esc that only closes a list, typing while
an answer runs, function, Alt and spare Ctrl keys, the window resized over and over, clicks and the wheel
everywhere). `pass-browser-keys.mjs [scale]` does the browser panel; run it at 1 and 1.25. They use the
Windows clipboard and put back what was on it (`keepClipboard` in `harness.mjs`), so run them while you are
not copying anything.

`pass-monkey.mjs tui|web [seed] [steps]` is the seeded monkey run: random typing, keys, pastes, safe commands,
clicks, the wheel and resizes, the same ones for the same seed (logged step by step), then checks the app is
alive, nothing broke, nothing empty was sent and a plain message still reaches the model. It cannot reach
anything real: no tools from the fake model, nothing typed starting with `!` or `/` except harmless commands,
no terminal, browser, project switcher or Settings, Claude/Codex/Cursor CLIs off the PATH, no local model files.

`pass-work-mash-web.mjs` and `pass-work-mash-tui.mjs` mash where the work happens - approvals clicked twice or
answered two ways at once, Enter pressed as one appears, letters typed while one waits, Escape, undo and redo in
a burst, planning on - and judge by the files on disk: each approved command ran once (they append to a log),
nothing refused ran, undo puts files back.

## Things that are not supposed to happen

`pass-faults.mjs [fault,...]` is the fault bot. `fake-faults.mjs` is a provider that goes wrong on cue - a
refused key, no credit, 429, 500, a gateway's HTML page, a connection dropped mid-answer, an error inside the
stream, a content filter, a refusal, an empty answer, a broken line, broken and unknown tool calls, a 300 KB
answer, thinking with no answer - and each must leave both apps saying something readable, keeping the
question, and answering the next message. It also starts both apps with the provider gone, and the web app
with no internet (every outside request to a dead proxy).

## The whole suite

Run every pass one at a time (they share the machine; under load a few fail on timing alone). On Windows the
clipboard passes need a clipboard nothing else is holding: a program that syncs the clipboard (an Android
emulator, Phone Link) was seen to block writes for seconds at a time on 2026-11-25.

## Generated media

`fake-media.mjs` stands in for the media providers (Tripo tasks, xAI video jobs, OpenAI images) and makes a
small GLB; `fake-media-preload.ts`, given to Bun with `bunArgs: MEDIA_PRELOAD`, sends every media host's
requests to it, so the real generators run and nothing reaches a provider. `pass-media-web.mjs` (a 3D model
you can turn, a video that plays, a picture; each back after a reload and told to the next model; Settings >
Video; a broken model; a narrow window; the page's security policy) and `pass-media-tui.mjs` use it.
`pass-local-servers-web.mjs` has a fake server stand in for Ollama.

## Error checks after edits

`pass-diagnostics-web.mjs` gives a throwaway project a stand-in `node_modules/typescript` that loads this repo's
copy, has the fake model write a file with a type error, and checks the write's result names it in a
`<diagnostics>` block; Settings shows the switch, and with it off the result comes back plain. Run it with `CG_BIN`
set to a built program too: the checker is the program starting itself with `__diagnostics-worker`.

## Browser panel tabs and sign-ins

`pass-browser-tabs.mjs` uses the panel as Shawn did on X: back on an older tab its page is drawn again and an
address typed there shows (checked by the picture's colour), a popup closing goes back to the page that opened it,
closing every tab leaves an empty one, a page is told the real screen in a window bigger than itself, and "Open in
a window" sends the page to a plain Chrome window and "Bring it back now" brings it back still signed in. Part 5
opens a real Chrome window for about three seconds.

## Background jobs

`pass-jobs-tui.mjs` and `pass-jobs-web.mjs` have a scripted model start a real server process in the
background, then check the running-jobs indicator, `/jobs` (output and Stop), that the process is
really gone after Stop, and (terminal) that quitting ends what is still running.

## Watching a command

`pass-watch-commands.mjs` (terminal) and `pass-watch-web.mjs` (browser) run a command that prints for a
few seconds and one that never ends. They check the running row (elapsed time, last five lines), that a
finished row opens and folds (click; Ctrl+O in the terminal, Enter in the browser), that a command
outliving its wait comes back to the model as a background job rather than being killed, and that
while a turn runs `/jobs` opens at once and two typed messages are both kept and sent in order.
In `tui-window.mjs`, "watch" and "forever" in a prompt run the same two commands in a real window.

## Unexpected errors

`pass-crash.mjs` makes the terminal app throw (F12, only with `CODEGOBLIN_DEBUG_CRASH` set: `now`,
`later` for a background failure, `draw` for one while drawing). One error is shown, logged to
`log/tui-crash.log` and survived; repeated ones, or one while drawing, end the app with the terminal
handed back and the error printed.

## Voice

`pass-voice-tui.mjs` and `pass-voice-web.mjs` run the real speech model against a spoken test
recording made with Windows' own voice, so no microphone is needed. They look for the model in
`CG_VOICE_MODEL_DIR`, CG-Next's own data folder, then DeepSeek Harness's (`~/.dsh`), and skip when
there is none. `CG_VOICE_FAKE_WAV` makes the terminal's recorder return that file instead of
recording. To try the real microphone, run `tui-window.mjs` with `CG_VOICE_MODEL_DIR` set.

## Verification layers

Alongside these E2E passes, `bun run test` runs seeded property-based tests (`test/properties.test.ts`,
override seed with `CG_PROP_SEED=<n>`) and migration/surface differential tests
(`test/differential-fork.test.ts`). See `REVIEW.md` at the repo root for diff-triggered reliability
rules and `.claude/skills/verify/SKILL.md` (also `.codegoblin/skills/verify/SKILL.md`) for the full
`/verify` checklist.
