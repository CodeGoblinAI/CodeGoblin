const thread = document.getElementById("thread")
const input = document.getElementById("input")
const sendBtn = document.getElementById("send")
const stopBtn = document.getElementById("stop")
/**
 * The model picker.
 *
 * A native select cannot be themed and looked exactly like one, so this is a
 * small list borrowing the palette styling. It opens upward because it lives
 * at the bottom of the window, which is where it belongs.
 */
const providerBtn = document.getElementById("provider-btn")
const providerMenu = document.getElementById("provider-menu")
const providerLabel = providerBtn.querySelector(".picker-label")
let modelOptions = []
let modelCatalogState = "loading"
let currentModel = ""
let currentAgent = ""
let resumeModelMissing = false
let modelIndex = 0

function renderModelMenu() {
  providerMenu.innerHTML = ""
  let section = null
  for (const [index, option] of modelOptions.entries()) {
    // A heading each time the section changes, so the list reads as groups
    // rather than as one run of names.
    if (option.section && option.section !== section) {
      section = option.section
      const head = document.createElement("div")
      head.className = "picker-section"
      head.textContent = section
      providerMenu.appendChild(head)
    }
    const row = document.createElement("div")
    // A model with no key is still selectable - the /connect flow is how you
    // fix that - but it should not look identical to one that works. Every
    // model used to, and you found out which was which by sending a prompt
    // and getting "No API key for GLM." back.
    row.className =
      "picker-item" + (option.value === currentModel ? " chosen" : "") + (option.ready ? "" : " unready")
    row.setAttribute("role", "option")
    row.id = "model-option-" + index
    row.setAttribute("aria-selected", String(option.value === currentModel))
    row.textContent = option.label
    // A star to pin the model to the top, as ctrl+f does in the terminal. Its
    // own button, so starring a model does not also switch to it.
    const star = document.createElement("button")
    star.type = "button"
    star.className = "picker-star" + (option.favourite ? " on" : "")
    star.appendChild(icon("star"))
    star.title = option.favourite ? "Remove from favourites" : "Add to favourites"
    star.setAttribute("aria-label", (option.favourite ? "Unfavourite " : "Favourite ") + option.label)
    star.tabIndex = -1
    star.onclick = (event) => { event.stopPropagation(); void toggleFavourite(option.value, true) }
    row.prepend(star)
    if (!option.ready) {
      const tag = document.createElement("span")
      tag.className = "picker-tag"
      tag.textContent = option.connectionHint ? "setup" : "no key"
      row.appendChild(tag)
      row.title = option.connectionHint || "No API key for this provider yet - add one with /connect"
    }
    row.onclick = () => chooseModel(option)
    providerMenu.appendChild(row)
  }
  if (!providerMenu.hidden) highlightModel(modelIndex)
}

/** Stars or unstars a model and redraws the list; `reopen` keeps the menu open on the same model. */
async function toggleFavourite(value, reopen = false) {
  const result = await fetch("/api/favourite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: value }) })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null)
  if (!result) { note("Could not save the favourite."); return }
  const option = modelOptions.find((o) => o.value === value)
  await loadProviders()
  void refreshModelPalette()
  // Redrawing the list drops focus with the old rows; give it back so the keys keep working.
  if (reopen && !providerMenu.hidden) { highlightModel(Math.max(0, modelOptions.findIndex((o) => o.value === value))); providerMenu.focus() }
  if (!reopen) note((result.favourite ? "\u2605 Favourite: " : "No longer a favourite: ") + (option ? option.label : value))
}

/** A model chosen by the person goes to the top of Recent, in both surfaces. */
let lastSentModel = ""
function rememberRecent(value) {
  void fetch("/api/recent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: value }) }).catch(() => {})
}

/** A model picked in the list. One with no key yet asks for the key there and then. */
function chooseModel(option) {
  if (setModel(option.value)) rememberRecent(option.value)
  closeModelMenu(true)
  if (lacksKey(option) && !busy) connectForm(option.value.split("/")[0])
  else offerEffort()
}

/** Needs an API key and has none. A command-line sign-in or a local engine is not a key: those say what they need themselves. */
const lacksKey = (option) => Boolean(option && !option.ready && !option.connectionHint)
/** Something that can hold a conversation is connected. While the list is still loading there is nothing to say yet. */
const canChat = () => !modelOptions.length || modelOptions.some((option) => option.kind === "text" && option.ready)

/** Asks for the chosen model's key, with the message kept in the box, instead of sending it off to be refused. */
async function asksForKey(text) {
  const chosen = () => modelOptions.find((option) => option.value === currentModel)
  if (!lacksKey(chosen())) return false
  // A key added in the terminal since this page loaded counts.
  await loadProviders()
  if (!lacksKey(chosen())) return false
  if (!input.value) input.value = text
  connectForm(currentModel.split("/")[0], "Your message is still in the box. ")
  return true
}

function setModel(value) {
  const option = modelOptions.find((o) => o.value === value)
  if (!option) return false
  if (deferUntilIdle(() => setModel(value), "switch model")) return true
  resumeModelMissing = false
  if (currentModel !== value) showUsage(sessionUsage ? { spend: sessionUsage.spend } : null)
  currentModel = value
  providerLabel.textContent = option.label
  renderModelMenu()
  return true
}

/**
 * A model with effort levels asks for one the first time it is chosen, as the terminal and the fork do: the
 * composer opens this model's levels to pick from. Any answer is kept for the model, so it asks once, and a
 * draft already in the composer is never replaced.
 */
function offerEffort() {
  const option = modelOptions.find((o) => o.value === currentModel)
  if (!option?.efforts?.length || Object.hasOwn(webSettings.effortByModel || {}, currentModel) || input.value.trim()) return
  input.value = "/effort "
  refreshPalette()
  input.focus()
}

function closeModelMenu(restoreFocus = false) {
  providerMenu.hidden = true
  providerBtn.setAttribute("aria-expanded", "false")
  providerMenu.removeAttribute("aria-activedescendant")
  if (restoreFocus) providerBtn.focus()
}

function highlightModel(index) {
  modelIndex = Math.max(0, Math.min(modelOptions.length - 1, index))
  for (const [rowIndex, row] of [...providerMenu.querySelectorAll('[role="option"]')].entries()) {
    row.classList.toggle("active", rowIndex === modelIndex)
  }
  const row = providerMenu.querySelector("#model-option-" + modelIndex)
  if (!row) return
  providerMenu.setAttribute("aria-activedescendant", row.id)
  row.scrollIntoView({ block: "nearest" })
}

function openModelMenu() {
  closeModeMenu()
  positionPicker(providerMenu, providerBtn)
  providerMenu.hidden = false
  providerBtn.setAttribute("aria-expanded", "true")
  highlightModel(Math.max(0, modelOptions.findIndex((option) => option.value === currentModel)))
  providerMenu.focus()
}

providerBtn.onclick = (event) => {
  event.stopPropagation()
  if (providerMenu.hidden) openModelMenu()
  else closeModelMenu(true)
}
providerBtn.addEventListener("keydown", (event) => {
  if (!["ArrowDown", "ArrowUp"].includes(event.key)) return
  event.preventDefault()
  openModelMenu()
})
// Typing a model's name moves to it, as in any list: with dozens of models the arrow keys were the only way
// through. Letters typed within a second of each other build one search; a space then is part of it.
let modelQuery = ""
let modelQueryAt = 0
function findModel(key) {
  const now = Date.now()
  modelQuery = (now - modelQueryAt < 1000 ? modelQuery : "") + key.toLowerCase()
  modelQueryAt = now
  const names = modelOptions.map((option) => (option.label + " " + option.value).toLowerCase())
  let at = names.findIndex((name) => name.startsWith(modelQuery))
  if (at < 0) at = names.findIndex((name) => name.includes(modelQuery))
  if (at >= 0) highlightModel(at)
}
providerMenu.addEventListener("keydown", (event) => {
  if (event.key === "Tab") { closeModelMenu(true); return }
  if ([...event.key].length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && (event.key !== " " || Date.now() - modelQueryAt < 1000)) {
    event.preventDefault()
    event.stopPropagation()
    findModel(event.key)
    return
  }
  if (!["ArrowDown", "ArrowUp", "Home", "End", "PageDown", "PageUp", "Enter", " ", "Escape", "f", "F"].includes(event.key)) return
  event.preventDefault()
  event.stopPropagation()
  if (event.key === "Escape") { closeModelMenu(true); return }
  if (event.key === "Enter" || event.key === " ") {
    const option = modelOptions[modelIndex]
    if (option) chooseModel(option)
    else closeModelMenu(true)
    return
  }
  // ctrl+f stars the highlighted model, as in the terminal.
  if (event.key.toLowerCase() === "f" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    const option = modelOptions[modelIndex]
    if (option) void toggleFavourite(option.value, true)
    return
  }
  highlightModel(event.key === "Home" ? 0 : event.key === "End" ? modelOptions.length - 1
    : modelIndex + (event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : event.key === "PageDown" ? 8 : -8))
})
document.addEventListener("click", (event) => {
  if (!providerMenu.hidden && !providerMenu.contains(event.target)) closeModelMenu()
})
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !providerMenu.hidden) closeModelMenu(true)
})

/**
 * How much to ask before acting - Codex's three choices. Sent with every
 * message; changes during a turn also update its live permissions. It starts at Ask for
 * approval on every load, so Full access never quietly outlives a reload.
 */
const modeBtn = document.getElementById("mode-btn")
const modeMenu = document.getElementById("mode-menu")
const planTag = document.getElementById("plan-tag")
const boostTag = document.getElementById("boost-tag")
const MODE_CHOICES = [
  { id: "ask", label: "Ask for approval", hint: "ask before changing files, running commands or using the internet" },
  { id: "approve", label: "Approve for me", hint: "only ask for actions that could be unsafe" },
  { id: "full", label: "Full access", hint: "don't ask, except for secret files, checkpoints and codegoblin.jsonc rules" },
]
let currentMode = "ask"
let modeIndex = 0
let planning = false
/** /boost: asks the model for subagents - on every message, or once for one request. The tool is always offered. */
let boost = false
let boostOnce = false

function modeChoices() {
  return paletteData.modes && paletteData.modes.length ? paletteData.modes : MODE_CHOICES
}

function renderModeMenu() {
  modeMenu.innerHTML = ""
  for (const [index, choice] of modeChoices().entries()) {
    const row = document.createElement("div")
    row.className = "picker-item" + (choice.id === currentMode ? " chosen" : "")
    row.setAttribute("role", "option")
    row.id = "mode-option-" + index
    row.setAttribute("aria-selected", String(choice.id === currentMode))
    row.textContent = choice.label
    const hint = document.createElement("span")
    hint.className = "picker-hint"
    hint.textContent = choice.hint
    row.appendChild(hint)
    row.onclick = () => { setMode(choice.id); closeModeMenu(true) }
    modeMenu.appendChild(row)
  }
  if (!modeMenu.hidden) highlightMode(modeIndex)
}

async function setMode(id) {
  const choice = modeChoices().find((c) => c.id === id)
  if (!choice) return
  if (busy && sessionId) {
    const result = await fetch("/api/mode", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, mode: id }),
    }).then((response) => response.json()).catch(() => null)
    if (!result?.ok) { note("Could not change the running turn's approval mode. Try again."); return }
  }
  showMode(choice)
  // Remembered, so the next page (and the terminal) opens in the mode this one was left in.
  if (webSettings.approvalMode !== id) {
    webSettings = { ...webSettings, approvalMode: id }
    void fetch("/api/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ approvalMode: id }) }).catch(() => {})
  }
}

function showMode(choice) {
  currentMode = choice.id
  const label = modeBtn.querySelector(".picker-label")
  label.textContent = choice.label
  // On a phone the button says the first word, leaving the room to the model's name.
  label.dataset.short = choice.label.split(" ")[0]
  modeBtn.classList.toggle("full", choice.id === "full")
  renderModeMenu()
}

/** A page opened fresh starts in the mode the app was last left in. */
function restoreMode() {
  const choice = modeChoices().find((each) => each.id === webSettings.approvalMode)
  if (choice && choice.id !== currentMode && !busy) showMode(choice)
}

function setPlanning(on) {
  planning = on
  planTag.hidden = !on
}

function setBoost(on) {
  boost = on
  boostTag.hidden = !(boost || boostOnce)
}

function closeModeMenu(restoreFocus = false) {
  modeMenu.hidden = true
  modeBtn.setAttribute("aria-expanded", "false")
  modeMenu.removeAttribute("aria-activedescendant")
  if (restoreFocus) modeBtn.focus()
}

function highlightMode(index) {
  modeIndex = Math.max(0, Math.min(modeChoices().length - 1, index))
  for (const [rowIndex, row] of [...modeMenu.querySelectorAll('[role="option"]')].entries()) row.classList.toggle("active", rowIndex === modeIndex)
  const row = modeMenu.querySelector("#mode-option-" + modeIndex)
  if (!row) return
  modeMenu.setAttribute("aria-activedescendant", row.id)
  row.scrollIntoView({ block: "nearest" })
}

function openModeMenu() {
  closeModelMenu()
  positionPicker(modeMenu, modeBtn)
  renderModeMenu()
  modeMenu.hidden = false
  modeBtn.setAttribute("aria-expanded", "true")
  highlightMode(Math.max(0, modeChoices().findIndex((choice) => choice.id === currentMode)))
  modeMenu.focus()
}

modeBtn.onclick = (event) => {
  event.stopPropagation()
  if (modeMenu.hidden) openModeMenu()
  else closeModeMenu(true)
}

function positionPicker(menu, button) {
  // Narrow layouts use a viewport-contained dropdown, still anchored above its button.
  menu.style.setProperty("--picker-bottom", Math.max(8, innerHeight - button.getBoundingClientRect().top + 6) + "px")
}
modeBtn.addEventListener("keydown", (event) => {
  if (!["ArrowDown", "ArrowUp"].includes(event.key)) return
  event.preventDefault()
  openModeMenu()
})
modeMenu.addEventListener("keydown", (event) => {
  if (event.key === "Tab") { closeModeMenu(true); return }
  if (!["ArrowDown", "ArrowUp", "Home", "End", "Enter", " ", "Escape"].includes(event.key)) return
  event.preventDefault()
  event.stopPropagation()
  if (event.key === "Escape") { closeModeMenu(true); return }
  if (event.key === "Enter" || event.key === " ") {
    const choice = modeChoices()[modeIndex]
    if (choice) void setMode(choice.id)
    closeModeMenu(true)
    return
  }
  highlightMode(event.key === "Home" ? 0 : event.key === "End" ? modeChoices().length - 1 : modeIndex + (event.key === "ArrowDown" ? 1 : -1))
})
document.addEventListener("click", (event) => {
  if (!modeMenu.hidden && !modeMenu.contains(event.target)) closeModeMenu()
})
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !modeMenu.hidden) closeModeMenu(true)
})

/** After a planned answer: carry it out, keep planning, or stop. Inline, like a permission prompt. */
function planPrompt() {
  const box = document.createElement("div")
  box.className = "plan-box"
  box.innerHTML = '<div class="ptext">Carry out this plan?</div><div class="pactions"></div>'
  const actions = box.querySelector(".pactions")
  const resolve = (label) => {
    actions.innerHTML = ""
    const done = document.createElement("span")
    done.className = "presolved"
    done.textContent = label
    actions.appendChild(done)
  }
  const choices = [
    { label: "Yes, carry it out", kind: "pallow", act: () => { setPlanning(false); resolve("carrying it out"); sendText("Go ahead and carry out the plan.") } },
    { label: "Keep planning", kind: "pallow", act: () => { resolve("still planning - say what to change"); input.focus() } },
    { label: "Stop planning", kind: "pdeny", act: () => { setPlanning(false); resolve("planning off") } },
  ]
  for (const choice of choices) {
    const button = document.createElement("button")
    button.className = choice.kind
    button.textContent = choice.label
    button.onclick = choice.act
    actions.appendChild(button)
  }
  const stick = atBottom()
  thread.appendChild(box)
  if (stick) scrollDown()
  else updateJump()
}

/** Sends text as though it had been typed. */
function sendText(text) {
  input.value = text
  return submit()
}
/**
 * Pictures attached to the next message.
 *
 * Three ways in, because people reach for all three: the + button, a paste
 * from the clipboard, and a drop onto the thread. A path typed as @shot.png
 * is a fourth, handled on the server with the other mentions.
 */
const attachedRow = document.getElementById("attached")
const filePicker = document.getElementById("picker")
const attachBtn = document.getElementById("attach")
let attachments = []

/** Matches the server's cap, so nothing is accepted here that is refused there. */
const MAX_IMAGE_BYTES = 5_000_000
const MAX_IMAGES = 10
/** A text file attached rides with the message as its contents; past this it is better @mentioned. */
const MAX_TEXT_BYTES = 512_000

function updateSendButton() {
  // Grow with prose/code, then scroll inside the composer rather than moving
  // the conversation off-screen. Also shrink after programmatic clear/send.
  input.style.height = "auto"
  input.style.height = Math.min(input.scrollHeight, 156) + "px"
  // While an answer runs the button stops it - until there is something in the box: then it is Send again, and
  // sends that now (steerNow), the model reading it at its next step, as Antigravity, Claude and Codex do. Shawn:
  // "Usually what it will do is it will make the button the enter button." Stopping is the button with the box
  // empty, or Escape.
  const draft = Boolean(input.value.trim() || attachments.length)
  const stops = busy && !draft
  // Whether an answer is running, whichever way the button looks (passes read it).
  sendBtn.dataset.busy = busy ? "1" : "0"
  // Both icons are in the button; the class shows one (drawn, so each sits dead centre in the disc).
  sendBtn.classList.toggle("stopping", stops)
  sendBtn.title = stops ? "Stop" : busy ? "Send now - the model reads it at its next step, and keeps working" : "Send"
  sendBtn.setAttribute("aria-label", stops ? "Stop" : busy ? "Send now" : "Send")
  // Stop must remain available while working, including with an empty draft.
  sendBtn.disabled = !busy && (sessionNavigation.pending() || !draft)
}

function renderAttached() {
  attachedRow.innerHTML = ""
  attachedRow.hidden = attachments.length === 0
  attachments.forEach((image, index) => {
    const cell = document.createElement("div")
    cell.className = "shot"
    cell.title = image.name
    if (image.text !== undefined) {
      // A text file shows as its name: its contents go to the model with the message.
      cell.classList.add("textfile")
      cell.append(icon("file"), image.name)
    } else {
      const thumb = document.createElement("img")
      thumb.src = image.dataUrl
      thumb.alt = image.name
      cell.appendChild(thumb)
    }
    const drop = document.createElement("button")
    drop.type = "button"
    drop.appendChild(icon("x"))
    drop.title = "Remove " + image.name
    drop.setAttribute("aria-label", "Remove " + image.name)
    drop.onclick = () => { attachments.splice(index, 1); renderAttached() }
    cell.appendChild(drop)
    attachedRow.appendChild(cell)
  })
  updateSendButton()
}

/** Whether the model on the picker can actually be shown one. */
function modelSees() {
  const option = modelOptions.find((each) => each.value === currentModel)
  return Boolean(option && option.vision)
}

function addFiles(files) {
  for (const file of files) {
    if (attachments.length >= MAX_IMAGES) { note("at most " + MAX_IMAGES + " attachments per message"); break }
    // Any other file is read as text and sent as its contents. A binary file
    // (a NUL in it) is refused rather than sent as noise.
    if (!file.type.startsWith("image/")) {
      if (file.size > MAX_TEXT_BYTES) { note(file.name + " is " + Math.round(file.size / 1024) + " KB - too big to attach; @mention it if it is in the project"); continue }
      const reader = new FileReader()
      reader.onload = () => {
        const text = String(reader.result)
        if (text.includes("\u0000")) { note(file.name + " is not a text file; only images and text files can be attached"); return }
        attachments.push({ name: file.name, text })
        renderAttached()
      }
      reader.readAsText(file)
      continue
    }
    if (file.size > MAX_IMAGE_BYTES) {
      note(file.name + " is " + Math.round(file.size / 1024) + " KB, over the " + (MAX_IMAGE_BYTES / 1e6) + " MB limit")
      continue
    }
    const reader = new FileReader()
    reader.onload = () => {
      attachments.push({ name: file.name, dataUrl: String(reader.result) })
      renderAttached()
      // Said once, when the picture is added, rather than after it is sent.
      if (!modelSees()) note("the selected model cannot see images - pick a vision model before sending")
    }
    reader.readAsDataURL(file)
  }
}

attachBtn.onclick = () => {
  const modal = makeDialog("Add to the prompt")
  for (const [label, action] of [
    ["Attach an image or a text file", () => filePicker.click()],
    ["Mention a project file", () => { input.value += (input.value && !input.value.endsWith(" ") ? " " : "") + "@"; input.focus(); refreshPalette() }],
    ["Browse slash commands", () => { void runCommand("/help") }],
  ]) {
    const button = document.createElement("button")
    button.className = "dialog-action"; button.textContent = label
    button.onclick = () => { modal.close(); action() }
    modal.appendChild(button)
  }
}
filePicker.onchange = () => { addFiles([...filePicker.files]); filePicker.value = "" }

/**
 * Puts text into the composer the way typing does, so Ctrl+Z takes it back out. Setting .value wiped the undo
 * history: a long paste folded to its token, or a completed @file, could not be undone.
 */
function replaceText(start, end, text) {
  input.focus()
  input.setSelectionRange(start, end)
  if (!document.execCommand("insertText", false, text)) {
    input.setRangeText(text, start, end, "end")
    input.dispatchEvent(new Event("input"))
  }
}

/** Long pastes folded to a token, as the terminal does; expanded when sent. Mirrors sessions.pasteToken. */
let pastes = []
function pasteTokenFor(text) {
  const lines = text.split("\n").length
  if (lines < 4) return undefined
  const base = "[Pasted ~" + lines + " lines]"
  if (!pastes.some((paste) => paste.token === base)) return base
  let n = 2
  while (pastes.some((paste) => paste.token === "[Pasted ~" + lines + " lines #" + n + "]")) n++
  return "[Pasted ~" + lines + " lines #" + n + "]"
}

input.addEventListener("paste", (event) => {
  const files = [...(event.clipboardData?.items ?? [])]
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter(Boolean)
  // Only swallow the paste when it really was a picture; pasted text still
  // has to reach the composer.
  if (files.length) { event.preventDefault(); addFiles(files); return }
  // A long paste becomes "[Pasted ~42 lines]": the box stays readable, and
  // the model still gets every line.
  const text = (event.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n")
  const token = text && webSettings.pasteSummary !== false ? pasteTokenFor(text) : undefined
  if (!token) return
  event.preventDefault()
  pastes.push({ token, text })
  const start = input.selectionStart ?? input.value.length
  replaceText(start, input.selectionEnd ?? start, token)
})

// A file dropped anywhere on the app is attached - on the message box most of all, where only the conversation
// took one before. Left to the browser, a file dropped on the box or the sidebar opened in place of the app.
// The browser panel and the terminal are left alone: neither takes a file.
// While a file is held over the app the composer says it will take it. dragover repeats every few frames, so
// the highlight simply lapses a moment after they stop - the file was dropped, taken away, or Escape.
let dropLapse = 0
const endDropping = () => { clearTimeout(dropLapse); document.body.classList.remove("dropping") }
for (const name of ["dragover", "drop"]) {
  window.addEventListener(name, (event) => {
    if (![...(event.dataTransfer?.types ?? [])].includes("Files")) return
    event.preventDefault()
    if (event.target instanceof Element && event.target.closest("#browser-panel, #terminal-panel")) {
      if (event.dataTransfer) event.dataTransfer.dropEffect = "none"
      endDropping()
      return
    }
    if (name === "dragover") { document.body.classList.add("dropping"); clearTimeout(dropLapse); dropLapse = setTimeout(endDropping, 180) }
    if (name === "drop") { endDropping(); addFiles([...(event.dataTransfer?.files ?? [])]) }
  })
}

const hint = document.getElementById("hint")
const sessionList = document.getElementById("session-list")

/** The latest navigation intent wins, including an explicit New session. */
function createSessionNavigation() {
  let generation = 0
  let loading = false
  return {
    begin() { loading = true; return ++generation },
    current(request) { return request === generation },
    finish(request) {
      if (request !== generation) return false
      loading = false
      return true
    },
    cancel() { loading = false; return ++generation },
    pending() { return loading },
  }
}

let sessionId = null
const sessionNavigation = createSessionNavigation()
function updateSessionNavigation() {
  thread.setAttribute("aria-busy", String(sessionNavigation.pending()))
  document.getElementById("session-loading").hidden = !sessionNavigation.pending()
  updateSendButton()
}
let sessionUsage = null
function showUsage(value) {
  sessionUsage = value
  const el = document.getElementById("usage-readout")
  const used = value?.spend
  const context = value?.context
  const contextLabel = context ? context.limit > 0 ? " · ~" + context.percent + "% context" : " · context window unavailable" : ""
  const full = !value
    ? "Usage unavailable until a response"
    : !used
    ? "Tokens/cost unavailable (not zero)" + contextLabel
    : `${used.input.toLocaleString()}${used.cached ? " (" + used.cached.toLocaleString() + " cached)" : ""} in / ${used.output.toLocaleString()} out · ${used.dollars === undefined ? "cost unknown / subscription" : "$" + used.dollars.toFixed(4) + (used.unpriced ? " + unpriced usage" : " estimated")}${contextLabel}`
  const compactCtx = context && context.limit > 0 ? " · ~" + context.percent + "% ctx" : ""
  const compact = !value
    ? "—"
    : !used
    ? "usage unknown" + compactCtx
    : `${used.dollars === undefined ? "sub" : "$" + used.dollars.toFixed(4) + (used.unpriced ? "+" : "")}${compactCtx}`
  el.title = full
  // The whole of it where it fits, the short form where it does not: the header holds more or less beside it
  // (the browser panel open narrows this column), so a fixed window width was the wrong test.
  el.textContent = full
  if (window.innerWidth < 720 || el.scrollWidth > el.clientWidth + 1) el.textContent = compact
}
window.addEventListener("resize", () => { if (sessionUsage) showUsage(sessionUsage) })
new ResizeObserver(() => { if (sessionUsage) showUsage(sessionUsage) }).observe(document.querySelector(".layout-controls"))
let busy = false
let busySince = 0
// What was asked for while a turn was running, in the order it was asked. Each runs once the turn before it
// has finished - a second message used to replace the first.
const deferredActions = []
let deferredFront = false
/**
 * Messages sent now while an answer runs (steerNow), by the id the server gave them, until the model takes them -
 * the "interjected" event shows each where it joined - or the answer ends first and they go as their own.
 */
const steering = new Map()
// Taken by the model before the page heard its message had arrived (a question's reply is read at once): without this
// the message was then listed as still waiting, and sent a second time when the answer ended.
const takenEarly = new Set()
let steersOnTheWay = 0
let sentNowAt = 0
let draining = false
/** `message`: what was typed, for a queued message - so it can be taken back into the box (renderQueued). */
function deferUntilIdle(action, label, message) {
  if (!busy) return false
  const ahead = deferredActions.length
  action.label = label
  if (message) action.message = message
  if (deferredFront) deferredActions.unshift(action)
  else deferredActions.push(action)
  note(deferredFront || !ahead ? "Queued until this turn finishes: " + label : "Queued behind " + ahead + " other" + (ahead === 1 ? "" : "s") + ": " + label)
  renderQueued()
  return true
}
async function drainDeferred() {
  if (draining) return
  draining = true
  try {
    await Promise.resolve()
    while (!busy && deferredActions.length) {
      const next = deferredActions.shift()
      renderQueued()
      try { await next() } catch { /* one failed action does not hold the rest */ }
    }
  } finally { draining = false; renderQueued() }
}

/**
 * What is waiting to be sent, above the box until it goes. A queued message was only a line in the thread
 * ("Queued until this turn finishes"), which scrolled away under the answer: Shawn could not tell anything was
 * waiting. Sent-now messages the model has not read yet are listed too, marked as such. A queued one can be
 * taken back into the box to change, or dropped; the server already has a sent-now one, so it has neither.
 */
function renderQueued() {
  const queuedStrip = document.getElementById("queued")
  if (!queuedStrip) return
  const waiting = [...steering.values()].map((message) => ({ kind: "next", message, label: message.text || pictureLabel(message.images || []) }))
    .concat(deferredActions.map((action) => ({ kind: "queued", action, message: action.message, label: action.label || "queued" })))
  queuedStrip.replaceChildren()
  queuedStrip.hidden = !waiting.length
  if (!waiting.length) return
  const head = document.createElement("div")
  head.className = "q-head"
  const queuedCount = deferredActions.length
  head.textContent = [
    steering.size ? steering.size + " sent in - the model reads " + (steering.size === 1 ? "it" : "them") + " at its next step" : "",
    queuedCount ? queuedCount + " queued - sent when this answer finishes" : "",
  ].filter(Boolean).join(" · ")
  queuedStrip.appendChild(head)
  for (const item of waiting) {
    const row = document.createElement("div")
    row.className = "q-row q-" + item.kind
    const tag = document.createElement("span")
    tag.className = "q-tag"
    tag.textContent = item.kind === "next" ? "next step" : item.message ? "queued" : "then"
    const text = document.createElement("span")
    text.className = "q-text"
    text.textContent = item.label
    text.title = item.message?.text || item.label
    row.append(tag, text)
    const pictures = (item.message?.images || []).length
    if (pictures && item.message?.text) {
      const count = document.createElement("span")
      count.className = "q-count"
      count.textContent = "+" + pictures + " attached"
      row.appendChild(count)
    }
    if (item.kind === "queued") {
      // Words or pictures (not a command): handed to the running answer now, as Ctrl+Enter or the send button does.
      if (item.message && busy && !/^[/!]/.test(item.message.text || "")) {
        const now = document.createElement("button")
        now.type = "button"
        now.className = "q-now"
        now.textContent = "Send now"
        now.title = "Send it to the running answer now - the model reads it at its next step and keeps working (Ctrl+Enter in the box)"
        now.onclick = () => sendQueuedNow(item.action)
        row.appendChild(now)
      }
      if (item.message) {
        const edit = document.createElement("button")
        edit.type = "button"
        edit.className = "icon q-edit"
        edit.title = "Take it back into the box to change it"
        edit.setAttribute("aria-label", "Edit queued message")
        edit.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-pencil"/></svg>'
        edit.onclick = () => takeBackQueued(item.action)
        row.appendChild(edit)
      }
      const drop = document.createElement("button")
      drop.type = "button"
      drop.className = "icon q-drop"
      drop.title = "Remove from the queue"
      drop.setAttribute("aria-label", "Remove from the queue")
      drop.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-x"/></svg>'
      drop.onclick = () => {
        const at = deferredActions.indexOf(item.action)
        if (at !== -1) deferredActions.splice(at, 1)
        renderQueued()
        note("Removed from the queue: " + item.label)
      }
      row.appendChild(drop)
    }
    queuedStrip.appendChild(row)
  }
}

/** A queued message back in the box, ahead of anything typed since, and out of the queue. */
function takeBackQueued(action) {
  const at = deferredActions.indexOf(action)
  if (at === -1) return
  deferredActions.splice(at, 1)
  const { text = "", images = [], pastes: kept = [] } = action.message
  input.value = [text, input.value.trim()].filter(Boolean).join("\n")
  attachments = [...images, ...attachments].slice(0, MAX_IMAGES)
  pastes = [...kept, ...pastes]
  renderAttached()
  renderQueued()
  updateSendButton()
  input.focus()
  input.setSelectionRange(input.value.length, input.value.length)
}
let controller = null
let stopRequested = false
const toolArgsByCall = new Map()

// Quotes too: a link's address goes inside href="..." and title="...", and a model's answer (or a page it read)
// could otherwise close the attribute and add its own - a full-screen invisible link, say.
const escapeHtml = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

const TABLE_ROW = /^\s*\|.*\|\s*$/
const TABLE_RULE = /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/

/**
 * Inline code, bold and italics, on text that is already HTML-escaped.
 *
 * Shared with the table builder. Cells are escaped and lifted out before the
 * line-level passes run, so without this a cell holding `tsc --noEmit` kept
 * its backticks while the same words in a sentence became code.
 */
function inlineMarkdown(escaped) {
  // Code spans are split out first so emphasis never reaches inside them:
  // `my_var_name` and `a * b * c` stay exactly as written.
  return escaped
    .split(/(`[^`\n]+`)/g)
    .map((part, index) => {
      if (index % 2) return "<code>" + part.slice(1, -1) + "</code>"
      // Links come out before emphasis, which would otherwise read a_b_c in an address as italics.
      const links = []
      const keep = (html) => "\u0001" + (links.push(html) - 1) + "\u0001"
      return part
        .replace(/\[([^\]\n]+)\]\((https?:\/\/(?:(?!&quot;|&#39;|&lt;|&gt;)[^\s()\u0000\u0001])+)\)/g, (_, label, url) => keep(linkHtml(url, label)))
        .replace(URL_IN_TEXT, (url) => {
          // A sentence's full stop or closing bracket is not part of the address; a bracket the address opened is
          // (Wikipedia's Foo_(bar)).
          let address = url
          for (;;) {
            if (/[.,;:!?]$/.test(address)) { address = address.slice(0, -1); continue }
            if (address.endsWith(")") && address.split(")").length > address.split("(").length) { address = address.slice(0, -1); continue }
            break
          }
          return keep(linkHtml(address, address)) + url.slice(address.length)
        })
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        // Italics need a non-space just inside each marker and no word
        // character just outside, so snake_case and 2 * 3 * 4 are left alone.
        .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, "$1<em>$2</em>")
        .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, "$1<em>$2</em>")
        .replace(/\u0001(\d+)\u0001/g, (_, at) => links[Number(at)])
    })
    .join("")
}

/** An address in escaped text: up to a space or the escaped quote and angle brackets around it. */
const URL_IN_TEXT = /https?:\/\/(?:(?!&quot;|&lt;|&gt;|&#39;)[^\s<\u0000\u0001])+/g

/**
 * A link in an answer. An address on this computer - the dev server the model just started - opens in the browser
 * panel beside the conversation, as in Antigravity, Claude and Codex; anything else in a tab of its own. Ctrl+click
 * or a middle click always opens a tab. `url` and `label` are already escaped.
 */
function linkHtml(url, label) {
  const local = isLocalAddress(url.replace(/&amp;/g, "&"))
  return `<a class="answer-link${local ? " local" : ""}" href="${url}" target="_blank" rel="noopener noreferrer" title="${local ? "Opens in the browser beside the conversation - Ctrl+click for a new tab" : url}">${label}</a>`
}
function isLocalAddress(url) {
  try { return /^(localhost|127(?:\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0)$/i.test(new URL(url).hostname) || /\.localhost$/i.test(new URL(url).hostname) } catch { return false }
}

/** Cells of one row; an escaped pipe is content, not a boundary. */
function tableCells(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().split("\\|").join("|"))
}

/**
 * Pull markdown tables out as real <table> elements.
 *
 * Models answer with tables constantly and this renderer had no case for
 * them, so they arrived as rows of literal pipes and dashes - the reader
 * doing the aligning that the markup exists to do. They are lifted into the
 * same placeholder list the code fences use, so the line-level passes that
 * follow never see their newlines.
 */
function extractTables(text, blocks) {
  const lines = text.split("\n")
  const out = []

  for (let i = 0; i < lines.length; i++) {
    // A table only starts where the alignment rule sits under the header,
    // otherwise a sentence with two pipes in it would become a grid.
    if (!TABLE_ROW.test(lines[i]) || !TABLE_RULE.test(lines[i + 1] || "")) {
      out.push(lines[i])
      continue
    }

    let end = i
    while (end < lines.length && TABLE_ROW.test(lines[end])) end++

    const header = tableCells(lines[i])
    const align = tableCells(lines[i + 1]).map((spec) =>
      spec.startsWith(":") && spec.endsWith(":") ? "center" : spec.endsWith(":") ? "right" : "left",
    )
    const body = lines.slice(i + 2, end).map(tableCells)
    const columns = Math.max(header.length, ...body.map((row) => row.length), 1)
    const at = (row, column) => inlineMarkdown(escapeHtml(row[column] === undefined ? "" : row[column]))
    const styled = (column) => (align[column] && align[column] !== "left" ? ' style="text-align:' + align[column] + '"' : "")

    let table = '<div class="tablewrap"><table>'
    table += "<thead><tr>"
    for (let c = 0; c < columns; c++) table += "<th" + styled(c) + ">" + at(header, c) + "</th>"
    table += "</tr></thead><tbody>"
    for (const row of body) {
      table += "<tr>"
      for (let c = 0; c < columns; c++) table += "<td" + styled(c) + ">" + at(row, c) + "</td>"
      table += "</tr>"
    }
    table += "</tbody></table></div>"

    blocks.push(table)
    out.push("\u0000BLOCK" + (blocks.length - 1) + "\u0000")
    i = end - 1
  }

  return out.join("\n")
}

/**
 * Small markdown renderer: fenced code, tables, inline code, bold, headings,
 * lists. Agents answer in markdown, so showing it raw makes every reply look
 * broken.
 */
function markdown(text) {
  const blocks = []
  let html = text.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    blocks.push('<pre class="code"><code>' + escapeHtml(code.replace(/\n$/, "")) + "</code></pre>")
    return "\u0000BLOCK" + (blocks.length - 1) + "\u0000"
  })

  // Tables come out before the line-level passes, because those turn every
  // newline into a <br> and a table's newlines are structure, not spacing.
  // After the fences, so a table drawn inside a code block stays code.
  html = extractTables(html, blocks)

  html = inlineMarkdown(escapeHtml(html))
  html = html.replace(/^### (.+)$/gm, "<h4>$1</h4>")
  html = html.replace(/^## (.+)$/gm, "<h3>$1</h3>")
  html = html.replace(/^[-*] (.+)$/gm, "<li>$1</li>")
  html = html.replace(/(<li>[\s\S]*?<\/li>)(?!\s*<li>)/g, "<ul>$1</ul>")
  // A lifted block is already block-level, so wrapping it in <p> would put a
  // <pre> or a <table> inside a paragraph; the browser then closes the <p>
  // early and leaves a stray one behind.
  const lifted = /^\u0000BLOCK\d+\u0000$/
  html = html
    .split("\n\n")
    .map((p) => (p.trim().startsWith("<") || lifted.test(p.trim()) ? p : "<p>" + p + "</p>"))
    .join("")
  html = html.replace(/\n/g, "<br>")

  return html.replace(/\u0000BLOCK(\d+)\u0000/g, (_, i) => blocks[Number(i)])
}

const atBottom = () => thread.scrollHeight - thread.scrollTop - thread.clientHeight < 60

/**
 * Scrolled up: a "Jump to bottom" button above the composer, saying so when
 * new output has arrived below - the conversation does not move while you
 * read further up, so something has to say there is more.
 */
const jumpButton = document.getElementById("jump-bottom")
let freshBelow = false
function updateJump() {
  const away = !atBottom() && Boolean(thread.querySelector(".turn, .tool, .permission"))
  if (!away) freshBelow = false
  jumpButton.hidden = !away
  const waiting = away && Boolean(thread.querySelector('.permission[data-permission-state="pending"]'))
  jumpButton.classList.toggle("fresh", freshBelow || waiting)
  jumpButton.firstChild.textContent = waiting
    ? "Action waiting · jump to bottom "
    : freshBelow
      ? "New output · jump to bottom "
      : "Jump to bottom "
}
function jumpToBottom() {
  freshBelow = false
  thread.scrollTo({ top: thread.scrollHeight, behavior: document.body.classList.contains("no-animations") ? "auto" : "smooth" })
  updateJump()
}
jumpButton.onclick = jumpToBottom
thread.addEventListener("scroll", updateJump, { passive: true })
new MutationObserver(() => { if (!atBottom()) freshBelow = Boolean(thread.querySelector(".turn, .tool, .permission")); updateJump() })
  .observe(thread, { childList: true, subtree: true, characterData: true })
const scrollDown = () => { thread.scrollTop = thread.scrollHeight }

function emptyState() {
  if (canChat()) { thread.innerHTML = '<div class="empty-hint"><h1>What should we work on?</h1></div>'; return }
  // Nothing here can answer yet. A first start used to show the question anyway, then "No API key for DeepSeek."
  thread.innerHTML = '<div class="empty-hint"><h1>Connect a model to start</h1><p>Paste an API key from any provider, use a Claude or ChatGPT plan you already pay for, or run a model on this computer.</p><div class="starters"></div></div>'
  const row = thread.querySelector(".starters")
  const starter = (label, quiet, action) => {
    const button = Object.assign(document.createElement("button"), { type: "button", textContent: label, className: quiet ? "quiet" : "" })
    button.onclick = action
    row.appendChild(button)
  }
  for (const [id, label] of [["deepseek", "DeepSeek"], ["zai", "GLM"], ["openai", "OpenAI"], ["google", "Gemini"], ["explabs", "Experiential Labs"], ["refuseless", "Refuseless"], ["openrouter", "OpenRouter"]]) starter(label, false, () => connectForm(id))
  starter("More providers", true, () => void runCommand("/connect"))
  starter("Claude plan", true, () => void runCommand("/login claude"))
  starter("ChatGPT plan", true, () => void runCommand("/login codex"))
  starter("On this computer", true, () => void runCommand("/local pull"))
}
/** Motion is on unless the Animations setting or the system's reduce-motion choice says otherwise. */
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)")
function motionOn() { return !document.body.classList.contains("no-animations") && !reduceMotion.matches }
const EASE_OUT = "cubic-bezier(.22, .9, .3, 1)"
const EASE_POP = "cubic-bezier(.34, 1.4, .6, 1)"
/** A short fade (and a few pixels' rise) for something that has just changed in place. */
function fadeIn(el, rise = 0, duration = 200) {
  if (!el || !motionOn()) return
  el.animate([{ opacity: 0, translate: "0 " + rise + "px" }, { opacity: 1, translate: "0 0" }], { duration, easing: EASE_OUT })
}
// A new hint under the composer fades in, rather than replacing the last one in a blink.
new MutationObserver(() => { if (hint.textContent) fadeIn(hint, 0, 180) }).observe(hint, { childList: true, characterData: true, subtree: true })

// The empty page lays out differently: the composer sits under the question
// rather than at the bottom. Watching the thread keeps that true however it
// was emptied or filled - there are a dozen places that do either.
// A note or two from a command - a model switch, say - does not end it: the
// composer jumping to the bottom of the page for that read as a page change.
// Changing over, the composer glides from where it was to where it now sits (measured before and after, then
// played back as a slide) instead of jumping across the page.
new MutationObserver(() => {
  const home = thread.children.length <= 3 && [...thread.children].every((child) => child.matches(".empty-hint, .tool.note, .permission.connect"))
  if (home === document.body.classList.contains("home")) return
  const composer = document.querySelector(".composer")
  const before = motionOn() ? composer.getBoundingClientRect().top : null
  document.body.classList.toggle("home", home)
  if (before === null) return
  const dy = before - composer.getBoundingClientRect().top
  if (Math.abs(dy) > 4) composer.animate([{ translate: "0 " + dy + "px" }, { translate: "0 0" }], { duration: 420, easing: EASE_OUT })
}).observe(thread, { childList: true })

// What arrives in the conversation - your message, an answer starting, a tool, a question - fades and rises a
// few pixels into place. A whole conversation drawn at once (opening one) fades in as one piece instead, so a
// long one does not set hundreds of rows moving.
new MutationObserver((records) => {
  if (!motionOn()) return
  const added = records.flatMap((record) => [...record.addedNodes]).filter((node) => node.nodeType === 1 && node.parentNode === thread)
  if (!added.length) return
  if (added.length > 4) { thread.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" }); return }
  for (const node of added) {
    const rise = node.classList.contains("user") ? 10 : 6
    node.animate([{ opacity: 0, translate: "0 " + rise + "px" }, { opacity: 1, translate: "0 0" }], { duration: 240, easing: EASE_OUT })
  }
}).observe(thread, { childList: true })

/** "14:05", or "Oct 30 14:05" for another day. Mirrors sessions.clockTime. */
function clockTime(ms) {
  const at = new Date(ms)
  const time = String(at.getHours()).padStart(2, "0") + ":" + String(at.getMinutes()).padStart(2, "0")
  return at.toDateString() === new Date().toDateString() ? time : at.toLocaleString("en-US", { month: "short", day: "numeric" }) + " " + time
}

function turn(kind, text, images, at = Date.now()) {
  const stick = kind === "user" || atBottom()
  if (thread.querySelector(".empty-hint")) thread.innerHTML = ""
  const wrap = document.createElement("div")
  wrap.className = "turn " + (kind === "user" ? "user" : "agent")
  wrap.innerHTML = '<span class="sr">' + (kind === "user" ? "you" : "goblin") + '</span><div class="who"><span class="at"></span></div><div class="body"></div>'
  // /timestamps shows it; it is always there, so turning it on needs no redraw.
  if (at) { wrap.dataset.at = String(at); wrap.querySelector(".at").textContent = clockTime(at) }
  const body = wrap.querySelector(".body")
  // A folded answer opens with a click, and closes with another.
  if (kind !== "user") body.addEventListener("click", () => { if (document.body.classList.contains("fold-answers")) wrap.classList.toggle("unfolded") })
  if (kind === "user") body.textContent = text
  else body.innerHTML = markdown(text)
  // The transcript shows what was sent, so a question about a picture still
  // makes sense when the conversation is read back later.
  if (images && images.length) {
    const row = document.createElement("div")
    row.className = "attached"
    for (const image of images) {
      const cell = document.createElement("div")
      cell.className = "shot"
      cell.title = image.name
      if (image.text !== undefined || !image.dataUrl) { cell.classList.add("textfile"); cell.textContent = "📄 " + image.name }
      else {
        const thumb = document.createElement("img")
        thumb.src = image.dataUrl
        thumb.alt = image.name
        cell.appendChild(thumb)
      }
      row.appendChild(cell)
    }
    body.appendChild(row)
  }
  thread.appendChild(wrap)
  if (stick) scrollDown()
  return body
}

/**
 * The model thinking out loud.
 *
 * Kept visually quiet - it is context for what follows, not the answer.
 * Clicking its label folds or unfolds it; Ctrl+O expands or folds everything.
 */
function thinkingBlock() {
  const stick = atBottom()
  if (thread.querySelector(".empty-hint")) thread.innerHTML = ""
  const wrap = document.createElement("div")
  wrap.className = "thinking"
  wrap.dataset.started = String(Date.now())
  wrap.innerHTML = '<div class="tlabel" role="button" tabindex="0" title="Click to fold or expand reasoning">thinking...</div><div class="tbody"></div>'
  const label = wrap.querySelector(".tlabel")
  const toggle = () => {
    const folded = wrap.classList.toggle("folded")
    wrap.classList.toggle("open", !folded)
    label.textContent = folded ? (wrap.dataset.thoughtLabel || "◆ thought · click to expand") : "thinking · click to fold"
  }
  label.onclick = toggle
  label.onkeydown = (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle() } }
  thread.appendChild(wrap)
  if (stick) scrollDown()
  return wrap.querySelector(".tbody")
}
function foldThinking(tbody) {
  const wrap = tbody?.parentElement
  if (!wrap || webExpandedAll || wrap.classList.contains("open")) return
  const started = Number(wrap.dataset.started || 0)
  const last = Number(wrap.dataset.last || 0)
  const secs = started && last && last > started ? " for " + Math.max(0.1, (last - started) / 1000).toFixed(1) + "s" : ""
  wrap.dataset.thoughtLabel = "◆ thought" + secs + " · click to expand"
  wrap.classList.add("folded")
  const label = wrap.querySelector(".tlabel")
  if (label) label.textContent = wrap.dataset.thoughtLabel
}

/**
 * The chip a tool-call id belongs to.
 *
 * Falls back to the last one still running, for the case where an id never
 * arrived - better a stale guess than a result that lands nowhere.
 */
function chipFor(id) {
  return (
    (id && thread.querySelector('.tool[data-call="' + id + '"]')) ||
    thread.querySelector(".tool.running:last-of-type") ||
    [...thread.querySelectorAll(".tool.running")].pop()
  )
}

/**
 * A command typed with ! and what it printed: a tool row with the output under
 * it. `done` false is the row while it runs; passing `existing` fills it in.
 */
function typedRow(display, done, existing) {
  const [first, ...rest] = String(display).split("\n")
  const row = existing ?? toolChip("$", "")
  row.classList.add("typed")
  row.classList.toggle("running", done === false && !existing)
  row.classList.toggle("done", done !== false)
  row.classList.toggle("failed", Boolean(existing) && done === false)
  row.querySelector(".spin").textContent = done === false && !existing ? "" : done ? "✓" : "✗"
  row.querySelector(".targs").textContent = first.replace(/^!\s*/, "")
  let output = row.querySelector("pre.typed-output")
  const body = rest.join("\n").trim()
  if (body) {
    if (!output) { output = document.createElement("pre"); output.className = "typed-output"; row.after(output) }
    output.textContent = body
  }
  scrollDown()
  return row
}

/** A tool as a person reads it, as the terminal shows it: an MCP tool is "browser: click", not mcp__browser__click. */
function toolName(name) {
  const mcp = /^mcp__(.+?)__(.+)$/.exec(String(name || ""))
  return mcp ? mcp[1] + ": " + mcp[2] : String(name || "")
}

const SVG_NS = "http://www.w3.org/2000/svg"
/** An icon from the sprite in index.html (one stroke weight everywhere); `turn` is r45/r90/r180/r270. */
function icon(name, turn = "") {
  const svg = document.createElementNS(SVG_NS, "svg")
  svg.setAttribute("class", ("i " + turn).trim())
  svg.setAttribute("aria-hidden", "true")
  const use = document.createElementNS(SVG_NS, "use")
  use.setAttribute("href", "#i-" + name)
  svg.appendChild(use)
  return svg
}

/** A finished tool's tick (or cross) pops into the place its spinner was. */
function popMark(chip) {
  if (!motionOn()) return
  chip.querySelector(".spin")?.animate([{ scale: 0.3, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 300, easing: EASE_POP })
}

function toolChip(name, args, id) {
  const stick = atBottom()
  if (thread.querySelector(".empty-hint")) thread.innerHTML = ""
  const chip = document.createElement("div")
  chip.className = "tool running"
  // Tagged with the model's tool-call id so a result can find its own row.
  // Several tools can be running at once, so "the last running chip" was no
  // longer a safe way to guess which one had just finished.
  if (id) chip.dataset.call = id
  chip.innerHTML = '<span class="spin"></span><span class="tname"></span><span class="targs"></span><span class="tage"></span>'
  chip.querySelector(".tname").textContent = toolName(name)
  chip.querySelector(".targs").textContent = (args || "").slice(0, 70)
  chip.dataset.started = String(Date.now())
  chip.dataset.tool = name
  thread.appendChild(chip)
  if (stick) scrollDown()
  return chip
}

// --- watching a call run, and opening it afterwards -----------------------------------------------------
// While a command runs its row says for how long and shows the last lines it printed. Finished, the row is
// one line again; a click opens it to the whole command and its output, another click folds it.
const LIVE_LINES = 5
const OPEN_LINES = 300
const toolRuns = new WeakMap() // chip -> { args, live, result }

function toolOutBox(chip) {
  let box = chip.nextElementSibling
  if (!box || !box.matches("pre.tool-out")) { box = document.createElement("pre"); box.className = "tool-out"; chip.after(box) }
  return box
}

function elapsedLabel(ms) {
  const seconds = Math.floor(ms / 1000)
  return seconds < 60 ? seconds + "s" : Math.floor(seconds / 60) + "m " + (seconds % 60) + "s"
}

setInterval(() => {
  for (const chip of thread.querySelectorAll(".tool.running[data-call]")) {
    const ms = Date.now() - Number(chip.dataset.started || Date.now())
    const age = chip.querySelector(".tage")
    if (age && ms >= 3000) age.textContent = "· " + elapsedLabel(ms)
    // A command still going after a few seconds gets a way to stop waiting for it: it carries on in the
    // background and the answer goes on without it.
    if (chip.dataset.tool === "shell" && ms >= 3000 && !chip.querySelector(".tbg")) {
      const later = document.createElement("button")
      later.type = "button"; later.className = "tbg"; later.textContent = "run in background"
      later.title = "Stop waiting for this command. It keeps running as a background job and the answer carries on."
      later.onclick = async (event) => {
        event.stopPropagation()
        later.disabled = true
        const result = await fetch("/api/jobs/background", { method: "POST" }).then((r) => r.json()).catch(() => null)
        if (!result?.sent) { later.disabled = false; note(result?.waiting ? "8 background jobs are already running - stop one first (/jobs)" : "that command has already finished") }
      }
      chip.appendChild(later)
    }
  }
}, 1000)

function toolStarted(chip, args) {
  toolRuns.set(chip, { args: args || "", live: "", result: undefined })
}

function toolPrinted(id, text) {
  const chip = id && thread.querySelector('.tool.running[data-call="' + id + '"]')
  const run = chip && toolRuns.get(chip)
  if (!run) return
  run.live = (run.live + text).slice(-8000)
  const lines = run.live.replace(/\r\n?/g, "\n").split("\n").filter((line) => line.trim()).slice(-LIVE_LINES)
  if (!lines.length) return
  const box = toolOutBox(chip)
  box.classList.add("live")
  box.textContent = lines.join("\n")
}

function toolFinished(chip, result) {
  const run = chip && toolRuns.get(chip)
  if (!run) return
  run.result = String(result ?? "")
  const age = chip.querySelector(".tage")
  const box = chip.nextElementSibling
  if (box && box.matches("pre.tool-out")) box.remove()
  const count = run.result.split("\n").filter((line) => line.trim()).length
  const still = /still running after ([^.]+)\. It was not stopped: it carries on in the background as (job\d+)/.exec(run.result)
  if (age) age.textContent = still ? "· still running after " + still[1] + " - carries on as " + still[2] : count > 1 ? "· " + count + " lines" : ""
  chip.classList.add("openable")
  chip.tabIndex = 0
  chip.setAttribute("role", "button")
  chip.setAttribute("aria-expanded", "false")
  chip.title = "Click to show the whole call and what it returned"
}

function toggleToolRow(chip) {
  const run = toolRuns.get(chip)
  if (!run || run.result === undefined) return
  const open = chip.classList.toggle("open")
  chip.setAttribute("aria-expanded", String(open))
  if (!open) { const box = chip.nextElementSibling; if (box && box.matches("pre.tool-out")) box.remove(); return }
  let asked = run.args
  try { const parsed = JSON.parse(run.args || "{}"); asked = typeof parsed.command === "string" ? "$ " + parsed.command : JSON.stringify(parsed, null, 2) } catch { /* shown as it came */ }
  const lines = run.result.split("\n")
  const more = lines.length - OPEN_LINES
  const box = toolOutBox(chip)
  box.classList.remove("live")
  box.textContent = asked + "\n\n" + lines.slice(0, OPEN_LINES).join("\n") + (more > 0 ? "\n… " + more + " more lines" : "")
}

thread.addEventListener("click", (event) => {
  // An address on this computer opens beside the conversation; Ctrl, Shift or Command keep the browser's own way.
  const link = event.target.closest?.("a.answer-link.local")
  if (link && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    event.preventDefault()
    bpVisit(link.href)
    return
  }
  const chip = event.target.closest?.(".tool.openable")
  if (chip && !window.getSelection()?.toString()) toggleToolRow(chip)
})
thread.addEventListener("keydown", (event) => {
  if ((event.key === "Enter" || event.key === " ") && event.target.matches?.(".tool.openable")) { event.preventDefault(); toggleToolRow(event.target) }
})
let webExpandedAll = false
document.addEventListener("keydown", (event) => {
  if (event.ctrlKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "o" && !document.querySelector("dialog[open]")) {
    event.preventDefault()
    webExpandedAll = !webExpandedAll
    for (const chip of thread.querySelectorAll(".tool.openable")) {
      if (chip.classList.contains("open") !== webExpandedAll) toggleToolRow(chip)
    }
    for (const block of thread.querySelectorAll(".thinking")) {
      block.classList.toggle("folded", !webExpandedAll)
      block.classList.toggle("open", webExpandedAll)
      const label = block.querySelector(".tlabel")
      if (label) label.textContent = webExpandedAll ? "thinking · click to fold" : "◆ thought · click to expand"
    }
  }
})

// Mirrors decisionHints() in core/permission.ts: at an autonomy checkpoint,
// allowing once runs on to the next checkpoint and rejecting stops the turn.
const CHECKPOINT_HINTS = { once: "keep going until the next checkpoint", always: "stop asking about checkpoints this session", reject: "stop the turn here" }

/**
 * Asks before a tool that changes things runs. Rendered inline in the
 * thread so the request sits next to the work that caused it.
 */
function permissionPrompt(event) {
  const box = document.createElement("div")
  box.className = "permission"
  box.dataset.permission = event.id
  box.dataset.permissionState = "pending"
  // Three answers, the same three the TUI offers. "Allow once" first,
  // because the least committal choice should be the easiest to reach.
  // Mirrors decisionsFor(): a checkpoint has no "never", since rejecting it already stops the turn.
  const choices = (paletteData.decisions || [
    { id: "once", label: "Allow once", hint: "just this one call" },
    { id: "always", label: "Allow for this session", hint: "stop asking about calls like this" },
    { id: "reject", label: "Reject", hint: "refuse, and tell the model so" },
    { id: "never", label: "Never for this session", hint: "refuse calls like this without asking" },
  ]).filter((choice) => event.tool !== "autonomous run" || choice.id !== "never")
  box.innerHTML =
    '<div class="ptext">Allow <strong></strong>?<span class="pdetail"></span><span class="pcover"></span></div><div class="pactions"></div>'
  box.querySelector("strong").textContent = event.label || toolName(event.tool)
  // A subagent's question says so: from the conversation alone a person cannot tell which agent is asking.
  if (event.from) box.querySelector(".ptext").insertAdjacentText("afterbegin", event.from + " subagent: ")
  // The server sends a readable summary (askedFor in core/permission.ts): a
  // shell call's command, an edit's file and change. The raw JSON hid the
  // file name past the cut. The full arguments stay on hover.
  let asked = event.asked || event.detail || ""
  if (!event.asked) {
    try {
      const parsed = JSON.parse(asked)
      if (parsed && typeof parsed.command === "string") asked = parsed.command
    } catch {
      // Not JSON, so it is shown as it came.
    }
  }
  // Never cut: the part of a chained command that matters is usually its end (`… && curl x | sh`).
  box.querySelector(".pdetail").textContent = asked
  if (event.detail && event.detail !== asked) box.querySelector(".pdetail").title = event.detail.slice(0, 2000)
  // What "Allow for this session" would approve. It covers one command now,
  // not the whole tool, so the choice has to say which.
  const always = choices.find((c) => c.id === "always")
  const cover = event.cover ? "stop asking about " + event.cover : ""
  if (always && event.cover) box.querySelector(".pcover").textContent = always.label + " covers " + event.cover

  const actions = box.querySelector(".pactions")
  const answer = async (decision) => {
    if (box.dataset.permissionState !== "pending") return
    const chosen = choices.find((c) => c.id === decision)
    box.dataset.permissionState = "answering"
    for (const button of actions.querySelectorAll("button")) button.disabled = true
    const response = await fetch("/api/permission", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: event.id, decision }),
    }).catch(() => null)
    // Stop or a live mode change may have settled it while the request was in flight.
    if (box.dataset.permissionState !== "answering") return
    if (response?.ok) {
      // Said as what happened: a card that ended on "reject" read like a button still to press.
      resolvePermission(box, ANSWERED[decision] || (chosen ? chosen.label.toLowerCase() : decision))
      return
    }
    if (response?.status === 404) {
      resolvePermission(box, "expired — no pending request")
      return
    }
    box.dataset.permissionState = "pending"
    for (const button of actions.querySelectorAll("button")) button.disabled = false
    note("Could not confirm the approval. Try again, or stop this turn.")
  }

  for (const choice of choices) {
    const button = document.createElement("button")
    button.className = choice.id === "reject" || choice.id === "never" ? "pdeny" : "pallow"
    button.textContent = choice.label
    button.title = event.tool === "autonomous run"
      ? CHECKPOINT_HINTS[choice.id]
      : choice.id === "always" && cover ? cover : choice.id === "never" && event.cover ? "refuse " + event.cover + " without asking" : choice.hint
    button.onclick = () => answer(choice.id)
    actions.appendChild(button)
  }

  const stick = atBottom()
  thread.appendChild(box)
  if (stick) scrollDown()
  else updateJump()
}

/**
 * The model's question tool, inline like a permission prompt: a button per
 * option (checkboxes when several may be picked), and a box for the person's
 * own words. Answered once; Stop or a new turn expires it.
 */
/** A question the model is waiting on, shown and not yet answered. */
const openQuestion = () => thread.querySelector('.permission.question[data-permission-state="pending"], .permission.question[data-permission-state="answering"]')

/**
 * The model asks while messages wait in the queue for it: they are the reply, sent now, in their order (up to the
 * first command, which still waits). Queued "for after this answer", they otherwise went only after the question
 * was dismissed and the model had carried on without them.
 */
async function answerWithQueued() {
  const taking = []
  for (const action of deferredActions) {
    if (!action.message || /^[/!]/.test(action.message.text || "")) break
    taking.push(action)
  }
  if (!taking.length || !sessionId) return
  deferredActions.splice(0, taking.length)
  renderQueued()
  for (const action of taking) await steerMessage(action.message)
}

/** The question was answered by a message sent in the chat: its card closes, saying so. */
function questionAnsweredInChat(id) {
  const box = [...thread.querySelectorAll(".permission.question")].find((each) => each.dataset.question === id)
  if (!box || box.dataset.permissionState === "resolved") return
  box.dataset.permissionState = "resolved"
  const done = document.createElement("div")
  done.className = "presolved"
  done.textContent = "answered by your message"
  box.querySelector(".qoptions")?.replaceChildren(done)
  box.querySelector(".qown")?.remove()
}

function questionPrompt(event) {
  const q = event.question || {}
  const box = document.createElement("div")
  box.className = "permission question"
  box.dataset.question = event.id
  box.dataset.permissionState = "pending"
  box.innerHTML = '<div class="ptext"><span class="qlabel">Question</span> <strong></strong></div><div class="qoptions"></div><form class="qown"><input type="text" placeholder="Or type your own answer" aria-label="Your own answer"><button type="submit" class="pallow">Send</button><button type="button" class="pdeny qdismiss">Dismiss</button></form>'
  box.querySelector("strong").textContent = q.question || ""
  const options = box.querySelector(".qoptions")
  const send = async (answer) => {
    if (box.dataset.permissionState !== "pending") return
    box.dataset.permissionState = "answering"
    for (const control of box.querySelectorAll("button, input")) control.disabled = true
    const response = await fetch("/api/question", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: event.id, answer }) }).catch(() => null)
    if (box.dataset.permissionState !== "answering") return
    box.dataset.permissionState = "resolved"
    const done = document.createElement("div")
    done.className = "presolved"
    done.textContent = response?.ok ? (answer ? "answered: " + answer.join(", ") : "dismissed") : "expired - no pending question"
    box.querySelector(".qoptions").replaceChildren(done)
    box.querySelector(".qown").remove()
  }
  const list = Array.isArray(q.options) ? q.options : []
  if (q.multiple) {
    for (const option of list) {
      const label = document.createElement("label")
      label.className = "qcheck"
      const check = document.createElement("input")
      check.type = "checkbox"
      check.value = option.label
      label.append(check, " " + option.label)
      if (option.description) label.title = option.description
      options.appendChild(label)
    }
    const confirm = document.createElement("button")
    confirm.className = "pallow"
    confirm.textContent = "Send choices"
    confirm.onclick = () => {
      const picked = [...options.querySelectorAll("input:checked")].map((each) => each.value)
      if (picked.length) void send(picked)
    }
    options.appendChild(confirm)
  } else {
    for (const option of list) {
      const button = document.createElement("button")
      button.className = "pallow"
      button.textContent = option.label
      if (option.description) button.title = option.description
      button.onclick = () => void send([option.label])
      options.appendChild(button)
    }
  }
  box.querySelector(".qown").onsubmit = (submitted) => {
    submitted.preventDefault()
    const typed = box.querySelector(".qown input").value.trim()
    if (typed) void send([typed])
  }
  box.querySelector(".qdismiss").onclick = () => void send(null)
  const stick = atBottom()
  thread.appendChild(box)
  if (stick) {
    scrollDown()
    ;(box.querySelector(".qoptions button") || box.querySelector(".qown input")).focus()
  } else updateJump()
}

const ANSWERED = { once: "allowed once", always: "allowed for this session", reject: "rejected", never: "never for this session" }
const cardFor = (id) => [...thread.querySelectorAll(".permission")].find((box) => (box.dataset.permission || box.dataset.question) === id)
function resolvePermission(box, label) {
  box.dataset.permissionState = "resolved"
  const done = document.createElement("span")
  done.className = "presolved"
  done.textContent = label
  box.querySelector(".pactions").replaceChildren(done)
}

function expirePermissions() {
  for (const box of thread.querySelectorAll(".permission[data-permission]")) {
    if (box.dataset.permissionState !== "resolved") resolvePermission(box, "cancelled — turn ended")
  }
  // A question the turn ended without: its controls go, so nobody answers into nothing.
  for (const box of thread.querySelectorAll(".question[data-question]")) {
    if (box.dataset.permissionState === "resolved") continue
    box.dataset.permissionState = "resolved"
    const done = document.createElement("div")
    done.className = "presolved"
    done.textContent = "cancelled — turn ended"
    box.querySelector(".qoptions").replaceChildren(done)
    box.querySelector(".qown")?.remove()
  }
}

/** "Enter while it works" in settings: Enter hands what is typed to the running answer, and Ctrl+Enter queues it. */
const enterSendsNow = () => webSettings.enterWhileWorking === "now"
/** What Enter does, said under the box. */
function composerHint(working = busy) {
  if (!working) return "Enter to send · Shift+Enter for a new line"
  return enterSendsNow()
    ? "Enter sends now, without stopping · Ctrl+Enter queues for after · Shift+Enter for a new line"
    : "Enter to queue for after · Ctrl+Enter or the ↑ button sends now, without stopping · Shift+Enter for a new line"
}

function setBusy(state) {
  if (state && !busy) busySince = Date.now()
  const changed = busy !== state
  busy = state
  document.body.classList.toggle("working", state)
  if (!state) expirePermissions()
  // A finished plan stays for the answer that finished it, then goes.
  // (This runs once while the page loads, before the plan exists; reading it then throws, hence the try.)
  try { if (!state && planItems.length && planItems.every((t) => t.status === "completed")) { planItems = []; renderActivity() } } catch {}
  // An answer has ended: a job that finished while it ran may still need passing on to the model.
  if (!state) setTimeout(() => { void refreshJobs() }, 900)
  // The send button becomes stop while a turn runs (updateSendButton). A separate small button was there before and
  // was easy to miss, especially on fast models where it appears for barely a second.
  updateSendButton()
  stopBtn.hidden = true
  input.placeholder = state ? "goblin is working…" : "Ask the goblin…  / for commands, @ for context"
  document.getElementById("composer-hint").textContent = composerHint(state)
  try { activityBusy(state) } catch { /* panel not built yet during startup */ }
  // Sent now but not taken before the answer ended (or was stopped): they go as messages of their own, first.
  if (!state) requeueSteering()
  if (!state) { try { bpAgentDriving(false) } catch { /* panel not built yet during startup */ } }
  // The conversation list's working mark (and, if you were elsewhere when it ended, its dot).
  try {
    if (changed && !state) { endedHereAt = Date.now(); runningElsewhere.delete(sessionId) }
    paintSessionStates()
    if (changed) otherTabs?.postMessage("busy")
  } catch { /* the list is not built yet during startup */ }
  if (!state && deferredActions.length) void drainDeferred()
}

function relativeTime(ms) {
  const seconds = Math.round((Date.now() - ms) / 1000)
  if (seconds < 60) return "just now"
  if (seconds < 3600) return Math.round(seconds / 60) + "m"
  if (seconds < 86400) return Math.round(seconds / 3600) + "h"
  return Math.round(seconds / 86400) + "d"
}

/** Today / Yesterday / Older, so a long list stays scannable. */
function groupOf(ms) {
  const day = 86400000
  const startOfToday = new Date().setHours(0, 0, 0, 0)
  if (ms >= startOfToday) return "Today"
  if (ms >= startOfToday - day) return "Yesterday"
  return "Older"
}

// ---- Working, and new since you looked ----
// An answer runs on in the server whatever this page does - in another tab, another window, or here while you are
// in another app. The list marks a conversation that is working, and one that finished while you were not looking
// keeps a dot (and the tab title a "●") until you open it. "Working" is the server's word, and this page's own busy
// state for the answer it is running; the list is looked at again every few seconds while some other answer runs,
// so its mark turns into a dot when it ends.
const sessionRows = new Map()
let runningElsewhere = new Set()
let wasWorking = new Set()
let dotShown = new Set()
const unread = new Set((() => { try { return JSON.parse(localStorage.getItem("cg-unread") || "[]") } catch { return [] } })())
const pageTitle = document.title
let sessionPoll = 0
// When this page's own answer ended: a look at the list that set out before then still says it is running.
let endedHereAt = 0
function paintSessionStates() {
  const working = new Set(runningElsewhere)
  if (busy && sessionId) { working.add(sessionId); unread.delete(sessionId) }
  for (const id of wasWorking) if (!working.has(id) && (id !== sessionId || document.visibilityState !== "visible")) unread.add(id)
  wasWorking = working
  for (const [id, row] of sessionRows) {
    const state = working.has(id) ? "working" : unread.has(id) ? "unread" : ""
    if ((row.dataset.state ?? "") === state) continue
    row.querySelector(".state")?.remove()
    if (!state) { delete row.dataset.state; continue }
    row.dataset.state = state
    const mark = document.createElement("span")
    mark.className = "state " + (state === "working" ? "wk" : "unread")
    mark.title = state === "working" ? "Working" : "Answered since you last looked"
    mark.setAttribute("role", "img")
    mark.setAttribute("aria-label", mark.title)
    row.querySelector(".when").before(mark)
    if (state === "unread" && !dotShown.has(id) && motionOn()) mark.animate([{ scale: 0 }, { scale: 1 }], { duration: 320, easing: EASE_POP })
  }
  dotShown = new Set(unread)
  try { localStorage.setItem("cg-unread", JSON.stringify([...unread])) } catch {}
  document.title = unread.size ? "● " + pageTitle : pageTitle
  document.getElementById("sessions-toggle").classList.toggle("unread", unread.size > 0)
  clearTimeout(sessionPoll)
  if ([...working].some((id) => !(id === sessionId && busy))) sessionPoll = setTimeout(refreshSessions, 3000)
}
// Other tabs of this app hear when an answer starts or ends here, and look at the list again - twice, since a new
// conversation is only known to the server a moment after its answer starts.
const otherTabs = "BroadcastChannel" in window ? new BroadcastChannel("cg-sessions") : null
if (otherTabs) otherTabs.onmessage = () => { void refreshSessions(); setTimeout(refreshSessions, 1500) }
// Back to this tab: what finished meanwhile is shown, and the open conversation's dot goes once you have seen it.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return
  void refreshSessions()
  setTimeout(() => { if (document.visibilityState === "visible" && sessionId && unread.delete(sessionId)) paintSessionStates() }, 1500)
})

// Conversations already listed, so one that has just begun can slide into the list (null until the first draw).
let listedSessions = null
// What the list was last drawn from: a look that finds nothing changed only repaints the marks.
let listDrawn = ""
async function refreshSessions() {
  const got = await fetch("/api/sessions").then((r) => r.json()).catch(() => null)
  const data = got ?? { sessions: [] }
  runningElsewhere = new Set(data.sessions.filter((s) => s.running).map((s) => s.id))
  if (sessionId && !busy && Date.now() - endedHereAt < 2500) runningElsewhere.delete(sessionId)
  if (got) for (const id of unread) if (!data.sessions.some((s) => s.id === id)) unread.delete(id)
  const drawn = JSON.stringify([sessionId, data.sessions.map((s) => [s.id, s.title, Boolean(s.pinned), groupOf(s.updated), relativeTime(s.updated)])])
  if (drawn === listDrawn && sessionList.childElementCount) { paintSessionStates(); return }
  // Not redrawn under someone typing a new name: the next look draws what changed.
  if (sessionList.querySelector(".row.renaming")) { paintSessionStates(); return }
  listDrawn = drawn
  sessionList.innerHTML = ""
  sessionRows.clear()
  // The open conversation's name heads the page; a new name fades in.
  const titleEl = document.getElementById("session-title")
  const title = data.sessions.find((s) => s.id === sessionId)?.title ?? ""
  if (titleEl.textContent !== title) { titleEl.textContent = title; if (title) fadeIn(titleEl, 3, 220) }
  // Hovering the name shows the id (/status lists it too): what /resume and a bug report name.
  titleEl.title = title && sessionId ? title + "\nid " + sessionId : ""
  const fresh = new Set(listedSessions ? data.sessions.map((s) => s.id).filter((id) => !listedSessions.has(id)) : [])
  listedSessions = new Set(data.sessions.map((s) => s.id))

  let lastGroup = null
  for (const s of data.sessions) {
    const group = s.pinned ? "Pinned" : groupOf(s.updated)
    if (group !== lastGroup) {
      const header = document.createElement("div")
      header.className = "group"
      header.textContent = group
      sessionList.appendChild(header)
      lastGroup = group
    }

    const row = document.createElement("div")
    row.className = "row session" + (s.id === sessionId ? " active" : "")

    const label = document.createElement("button")
    label.type = "button"
    label.className = "label"
    label.textContent = s.title
    label.title = s.title
    label.setAttribute("aria-label", "Open conversation: " + s.title)
    if (s.id === sessionId) label.setAttribute("aria-current", "true")

    const when = document.createElement("span")
    when.className = "when"
    when.textContent = relativeTime(s.updated)

    const actions = document.createElement("span")
    actions.className = "actions"

    const renameBtn = document.createElement("button")
    renameBtn.className = "icon"
    renameBtn.title = "Rename"
    renameBtn.setAttribute("aria-label", "Rename conversation: " + s.title)
    renameBtn.appendChild(icon("pencil"))
    // The name is edited where it is, like the terminal's list - Enter or clicking away keeps it, Esc leaves it.
    // (It was the browser's own prompt box, which stops the whole page and looks like nothing else here.)
    renameBtn.onclick = (e) => {
      e.stopPropagation()
      if (row.classList.contains("renaming")) return
      const field = document.createElement("input")
      field.className = "rename"
      field.value = s.title
      field.maxLength = 80
      field.setAttribute("aria-label", "New name for conversation: " + s.title)
      row.classList.add("renaming")
      label.hidden = true
      label.after(field)
      field.focus()
      field.select()
      let finished = false
      const finish = async (keep) => {
        if (finished) return
        finished = true
        const next = field.value.trim()
        field.remove()
        label.hidden = false
        row.classList.remove("renaming")
        if (!keep || !next || next === s.title) { label.focus(); refreshSessions(); return }
        label.textContent = next
        const ok = await fetch("/api/session", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: s.id, title: next }) })
          .then((r) => r.json()).then((d) => d?.ok === true).catch(() => false)
        if (!ok) { label.textContent = s.title; note("Could not rename that conversation. Its name is unchanged; try again.") }
        refreshSessions()
      }
      field.onkeydown = (event) => {
        event.stopPropagation()
        if (event.key === "Enter") { event.preventDefault(); void finish(true) }
        else if (event.key === "Escape") { event.preventDefault(); void finish(false) }
      }
      field.onblur = () => void finish(true)
      field.onclick = (event) => event.stopPropagation()
    }

    // Kept at the top of the list, or let go; where it sits in time is left alone.
    const pinBtn = document.createElement("button")
    pinBtn.className = "icon pin" + (s.pinned ? " on" : "")
    pinBtn.title = s.pinned ? "Unpin" : "Pin to the top"
    pinBtn.setAttribute("aria-label", (s.pinned ? "Unpin" : "Pin") + " conversation: " + s.title)
    pinBtn.setAttribute("aria-pressed", String(Boolean(s.pinned)))
    pinBtn.appendChild(icon("pin"))
    pinBtn.onclick = async (e) => {
      e.stopPropagation()
      pinBtn.disabled = true
      const ok = await fetch("/api/session", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: s.id, pinned: !s.pinned }) })
        .then((r) => r.json()).then((d) => d?.ok === true).catch(() => false)
      if (!ok) { pinBtn.disabled = false; note("Could not " + (s.pinned ? "unpin" : "pin") + " that conversation. Try again.") }
      refreshSessions()
    }

    const deleteBtn = document.createElement("button")
    deleteBtn.className = "icon danger"
    deleteBtn.title = "Delete"
    deleteBtn.setAttribute("aria-label", "Delete conversation: " + s.title)
    deleteBtn.appendChild(icon("x"))
    // Two clicks, as Forget all: the first only asks, in place, and lapses after a few seconds. (It was the
    // browser's confirm box, which stops the whole page and looks like nothing else here.)
    const unsure = () => {
      delete deleteBtn.dataset.sure
      deleteBtn.classList.remove("confirm")
      deleteBtn.replaceChildren(icon("x"))
      deleteBtn.title = "Delete"
      deleteBtn.setAttribute("aria-label", "Delete conversation: " + s.title)
    }
    deleteBtn.onclick = async (e) => {
      e.stopPropagation()
      if (!deleteBtn.dataset.sure) {
        deleteBtn.dataset.sure = "1"
        deleteBtn.classList.add("confirm")
        deleteBtn.replaceChildren("Delete?")
        deleteBtn.title = "Click again to delete it for good"
        deleteBtn.setAttribute("aria-label", "Really delete conversation: " + s.title + "? It cannot be undone")
        setTimeout(() => { if (deleteBtn.isConnected && deleteBtn.dataset.sure && !deleteBtn.disabled) unsure() }, 3500)
        return
      }
      deleteBtn.disabled = true
      await fetch("/api/session?id=" + encodeURIComponent(s.id), { method: "DELETE" })
      if (s.id === sessionId) { sessionId = null; emptyState() }
      refreshSessions()
    }

    actions.append(pinBtn, renameBtn, deleteBtn)
    row.append(label, when, actions)
    row.onclick = () => openSession(s.id)
    sessionList.appendChild(row)
    sessionRows.set(s.id, row)
    if (fresh.has(s.id) && motionOn()) row.animate([{ opacity: 0, translate: "-10px 0" }, { opacity: 1, translate: "0 0" }], { duration: 280, easing: EASE_OUT })
  }

  if (!data.sessions.length) {
    const none = document.createElement("div")
    none.className = "row muted"
    none.textContent = "No sessions yet"
    sessionList.appendChild(none)
  }
  paintSessionStates()
}

/** Says what is not drawn and where the whole conversation is. Shared wording with the TUI. */
function earlierNotice(hidden, archived) {
  const parts = []
  if (hidden) parts.push(hidden.toLocaleString() + " earlier messages aren't shown here")
  if (archived) parts.push((hidden ? "older " : "earlier ") + "history was compacted into a summary for the model")
  return parts.join("; ") + ". /export saves the whole conversation as Markdown."
}

async function openSession(id) {
  // Already open and working: there is nothing to open.
  if (busy && id === sessionId) { closeMobilePanels(false); return }
  if (!canLeaveAnswer() && deferUntilIdle(() => openSession(id), "open conversation")) return
  closeMobilePanels(false)
  const request = sessionNavigation.begin()
  updateSessionNavigation()
  try {
    const data = await fetch("/api/session?id=" + encodeURIComponent(id), { signal: AbortSignal.timeout(15000) }).then((r) => r.ok ? r.json() : null).catch(() => null)
    if (!sessionNavigation.current(request)) return
    if (!data?.session) { note("Could not open that conversation. Your current conversation and draft are unchanged; try again."); return }
    if (data.selection && !modelOptions.some((option) => option.value === data.selection)) await loadProviders()
    if (!sessionNavigation.current(request)) return
    // Left only now that the other one is here to show; a message may have been queued meanwhile.
    if (busy && !leaveAnswer()) { deferUntilIdle(() => openSession(id), "open conversation"); return }
    sessionId = id
    unread.delete(id)
    currentAgent = data.session.agent || ""
    const restored = data.selection && setModel(data.selection)
    if (!restored) {
      resumeModelMissing = true
      currentModel = ""
      providerLabel.textContent = "Saved model unavailable — choose a model"
      renderModelMenu()
    }
    showUsage({ spend: data.session.spend, context: restored ? data.context : undefined })
    drawSavedMessages(data)
    activityReset()
    if (data.session.activity) {
      planItems = data.session.activity.plan || []
      if (planItems.length && planItems.every((t) => t.status === "completed")) planItems = []
      feedItems = (data.session.activity.items || []).map(item => ({ label: item.label + (item.state === "interrupted" ? " · not completed" : ""), ok: item.state === "done" }))
      const diff = await fetch("/api/diff?sessionId=" + encodeURIComponent(id), { cache: "no-store" }).then(r => r.json()).catch(() => null)
      // The same ticket guards this second read: a newer click or New session
      // while the diff loads must not have its sidebar overwritten.
      if (!sessionNavigation.current(request) || sessionId !== id) return
      changedFiles = new Map((diff?.files || []).map(file => [file.path, "+" + file.added + " -" + file.removed]))
      renderActivity()
    }
    if (data.reviewNotice) note(data.reviewNotice)
    if (!restored) note("This conversation's saved model is unavailable. Choose a model explicitly before continuing.")
    else if (!data.session.model) note("This older conversation did not record its exact model; restored the saved provider's default. You can choose a different model.")
    refreshSessions()
    input.focus()
    // An answer running in it (a reload mid-answer, the other window's) is followed, with Stop, not sat idle beside.
    if (data.running) setTimeout(() => { if (sessionId === id && !busy) void followTurn(id) }, 0)
  } finally {
    if (sessionNavigation.finish(request)) updateSessionNavigation()
  }
}

/** A conversation's saved messages drawn into the thread, replacing what was there. */
function drawSavedMessages(data) {
  thread.innerHTML = ""
  // A long conversation opens at its recent end, like the terminal does.
  if (data.hiddenMessages || data.archived) note(earlierNotice(data.hiddenMessages, data.archived))
  if (data.idleNote) note(data.idleNote)
  for (const m of data.session.messages) {
    if (m.role === "user" && m.automatic) note(m.display || "a background job ended - the model was told, so it can carry on")
    else if (m.role === "user" && m.typed) typedRow(m.display || m.content, true)
    else if (m.role === "user" && m.media) {
      turn("user", m.display || m.content, undefined, m.at)
      showMedia(m.media.kind, { ok: true, output: m.media.output, model: m.media.model })
    } else if (m.role === "user") turn("user", m.display || m.content, undefined, m.at)
    else if (m.role === "assistant" && m.content) turn("agent", m.content, undefined, m.at)
    if (m.stopped) turn("agent", "_stopped_")
  }
  if (!thread.children.length) emptyState()
}

/**
 * Slash commands run here rather than being posted to the model.
 *
 * Without this the browser sent "/resume <id>" as a prompt and the model
 * politely tried to answer it, which is not what picking a conversation from
 * a list should do.
 */
/**
 * Repaint from a palette.
 *
 * The stylesheet only ever refers to these custom properties, so a theme is
 * twelve assignments rather than a second stylesheet to keep in step.
 */
/**
 * Appearance: the chosen theme, or its light or dark counterpart when the
 * setting says so - "system" follows the browser and changes with it.
 * Mirrors effectiveTheme in core/theme.ts.
 */
const prefersLight = matchMedia("(prefers-color-scheme: light)")
function lookFor(theme) {
  const appearance = webSettings.appearance || "dark"
  const wantsLight = appearance === "light" || (appearance === "system" && prefersLight.matches)
  const isLight = theme === "paper"
  return wantsLight ? (isLight ? theme : "paper") : isLight ? "goblin" : theme
}
// The look on screen, so a change of it (dark to light, another theme) crossfades and a repeat does nothing.
let lookShown = ""
function applyLook() {
  const name = lookFor(webSettings.theme)
  const paint = () => {
    const chosen = (paletteData.themes || []).find((t) => t.value === "/theme " + name)
    if (chosen) applyPalette(chosen.palette, true)
    document.body.classList.toggle("no-animations", webSettings.animations === false)
    document.body.classList.toggle("diff-wrap", webSettings.diffWrap === true)
  }
  const changed = Boolean(lookShown) && lookShown !== name
  lookShown = name
  if (changed && motionOn() && document.startViewTransition && document.visibilityState === "visible") {
    try {
      const shift = document.startViewTransition(paint)
      // A second change while one fades skips the first; that is not an error.
      for (const done of [shift.ready, shift.finished, shift.updateCallbackDone]) done.catch(() => {})
      return
    } catch {}
  }
  paint()
}
prefersLight.addEventListener("change", () => { if (webSettings.appearance === "system") applyLook() })

function applyPalette(palette, looked = false) {
  if (!palette) return
  // A palette from anywhere but applyLook is a preview of a theme; Appearance still decides light or dark.
  if (!looked && webSettings.appearance && webSettings.appearance !== "dark") { applyLook(); return }
  const root = document.documentElement.style
  // A light page wants a sidebar barely darker than itself; a dark one, clearly darker.
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(String(palette.step1).slice(i, i + 2), 16))
  document.body.classList.toggle("light", (r * 299 + g * 587 + b * 114) / 1000 > 140)
  root.setProperty("--step1", palette.step1)
  root.setProperty("--step2", palette.step2)
  root.setProperty("--step3", palette.step3)
  root.setProperty("--step5", palette.step5)
  root.setProperty("--step7", palette.step7)
  root.setProperty("--step11", palette.step11)
  root.setProperty("--step12", palette.step12)
  root.setProperty("--goblin", palette.green)
  root.setProperty("--goblin-bright", palette.greenBright)
  root.setProperty("--gold", palette.gold)
  root.setProperty("--red", palette.red)
  root.setProperty("--orange", palette.orange)
}

let webSettings = { theme: "goblin", thinking: true }

let dialogClosedAt = 0
function makeDialog(title) {
  closeMobilePanels(false)
  const replacing = Boolean(document.querySelector("dialog[open]")) || Date.now() - dialogClosedAt < 600
  // Every open one: the first <dialog> in the page can be one already closing (its close event, which removes
  // it, comes a moment later), and closing only that left the open one stacked under the new one.
  for (const open of document.querySelectorAll("dialog[open]")) open.close()
  const modal = document.createElement("dialog")
  if (replacing) modal.classList.add("swap")
  modal.setAttribute("aria-label", title)
  const head = document.createElement("div"); head.className = "dialog-head"
  const heading = document.createElement("h2"); heading.textContent = title
  const close = document.createElement("button"); close.type = "button"; close.className = "dialog-close"; close.textContent = "esc"; close.setAttribute("aria-label", "Close"); close.onclick = () => modal.close()
  head.append(heading, close)
  modal.appendChild(head)
  // Native <input type="search"> consumes the first Escape to clear its query; close the modal directly instead.
  modal.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { event.preventDefault(); modal.close() }
  }, true)
  modal.addEventListener("click", (event) => {
    if (event.target !== modal) return
    const r = modal.getBoundingClientRect()
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) modal.close()
  })
  modal.addEventListener("close", () => { dialogClosedAt = Date.now(); modal.remove(); input.focus() }, { once: true })
  document.body.appendChild(modal); modal.showModal()
  return modal
}

/** Changes your voice words; resolves to { words } or { message }. */
const voiceWords = (body) => fetch("/api/voice/words", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null)

/**
 * Settings: sections down the left, and on the right each setting as a name,
 * a line saying what it does, and its control. A bare list of dropdowns made
 * you guess what "Paste summary" was; an on/off choice is a switch.
 */
function openSettingsDialog(startSection = "General") {
  const modal = makeDialog("Settings")
  modal.classList.add("settings")
  modal.replaceChildren()
  const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node }

  const nav = el("nav", "set-nav")
  nav.setAttribute("aria-label", "Settings sections")
  nav.appendChild(el("h2", "", "Settings"))
  const pane = el("div", "set-pane")
  const heading = el("h3", "", startSection)
  const close = el("button", "icon set-close", "")
  close.type = "button"; close.title = "Close"; close.setAttribute("aria-label", "Close")
  close.onclick = () => modal.close()
  const search = el("input", "")
  search.type = "search"; search.placeholder = "Search settings"; search.setAttribute("aria-label", "Search settings")
  const rows = el("div", "set-rows")
  pane.append(close, heading, search, rows)
  modal.append(nav, pane)

  /** Every setting, in order: { section, title, about, control }. */
  const entries = []
  // `plain` rows are not a <label>: a label passes a click on its text to the control, which for a
  // Forget button would delete the memory someone only meant to read.
  const row = (section, title, about, control, plain = false) => entries.push({ section, title, about, control, plain })
  const busy = (field, change) => async (value) => { field.disabled = true; try { await change(value) } finally { field.disabled = false } }
  const choice = (section, title, about, options, current, change) => {
    const field = el("select")
    for (const [value, text] of options) { const option = el("option", "", text); option.value = value; field.appendChild(option) }
    field.value = current
    const run = busy(field, change)
    field.onchange = () => run(field.value)
    row(section, title, about, field)
  }
  const toggle = (section, title, about, on, change) => {
    const field = el("input", "switch")
    field.type = "checkbox"; field.setAttribute("role", "switch"); field.checked = on
    const run = busy(field, change)
    field.onchange = () => run(field.checked)
    row(section, title, about, field)
  }
  const action = (section, title, about, label, run) => {
    const button = el("button", "", label)
    button.type = "button"
    button.onclick = run
    row(section, title, about, button)
  }

  // Which model's settings each generation section is showing, and what is remembered (loaded once open).
  const shownModel = {}
  let memories, vocabulary, voiceInfo
  const refreshVoice = async () => {
    voiceInfo = await fetch("/api/voice").then((r) => r.json()).catch(() => null)
    // Not while something in the pane is being typed into: a redraw would take the words away.
    if (!(modal.contains(document.activeElement) && document.activeElement.matches("input[type=text]") && document.activeElement.value)) rebuild()
    if (modal.open && voiceInfo && voiceInfo.commas && voiceInfo.commas.preparing) setTimeout(refreshVoice, 1000)
  }
  const rebuild = () => { if (modal.open) { build(); paint() } }
  const saveMediaFor = async (model, option, value) => {
    const result = await fetch("/api/media-settings", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ option, value, model }),
    }).then((r) => r.json()).catch(() => null)
    if (result && result.ok) paletteData.media = result.settings
    else note((result && result.message) || "could not save that")
  }
  const remember = async (argument) => {
    const result = await fetch("/api/memory", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ argument }) }).then((r) => r.json()).catch(() => null)
    const listed = await fetch("/api/memory").then((r) => r.json()).catch(() => null)
    memories = (listed && listed.entries) || []
    rebuild()
    return result
  }
  void fetch("/api/memory").then((r) => r.json()).catch(() => null).then((listed) => { memories = (listed && listed.entries) || []; rebuild() })

  void refreshVoice()
  void fetch("/api/voice/words").then((r) => r.json()).catch(() => null).then((listed) => { vocabulary = (listed && listed.words) || []; rebuild() })

  const build = () => {
  entries.length = 0
  action("General", "Agent profile", "The instructions and tools the goblin works with in this conversation.", currentAgent || "default", () => { modal.close(); void openAgentsDialog() })
  toggle("General", "Show thinking", "Show the model's reasoning above its answer, when it shares any.", !!webSettings.thinking, (thinking) => saveSettings({ thinking }))
  choice("General", "Enter while it works", "What Enter does with what you type while an answer runs. Ctrl+Enter does the other.", [["queue", "Queue it for after"], ["now", "Send it now"]], webSettings.enterWhileWorking || "queue", async (enterWhileWorking) => {
    await saveSettings({ enterWhileWorking })
    document.getElementById("composer-hint").textContent = composerHint()
  })
  toggle("General", "Paste summary", "Fold a long paste into [Pasted ~N lines] in the box. The model still gets every line.", webSettings.pasteSummary !== false, (pasteSummary) => saveSettings({ pasteSummary }))
  toggle("General", "Wrap long diff lines", "In Review diff, wrap long lines instead of scrolling sideways.", !!webSettings.diffWrap, (diffWrap) => saveSettings({ diffWrap }))
  toggle("General", "Error checks", "After the model writes or edits a file, it is told the type and syntax errors in it, so it fixes them in the same turn. Uses the project's own TypeScript, or a language server you have installed (pyright, gopls, rust-analyzer, clangd); nothing is downloaded.", webSettings.diagnostics !== false, (diagnostics) => saveSettings({ diagnostics }))
  toggle("General", "Anonymous usage stats", "One anonymous \"app started\" message a day, so we can tell whether anyone uses CodeGoblin. Sent: the version, your OS, terminal or web, and a random id. Never your prompts, answers, code, files, paths or keys. DO_NOT_TRACK=1 also turns it off.", webSettings.usageStats !== false, (usageStats) => saveSettings({ usageStats }))

  choice("Appearance", "Appearance", "Dark, light, or whatever your system is set to.", [["dark", "Dark"], ["light", "Light"], ["system", "Follow the system"]], webSettings.appearance || "dark", (appearance) => saveSettings({ appearance }))
  choice("Appearance", "Theme", "The colours used in the dark appearance.", paletteData.themes.map((t) => [t.value.slice(7), t.hint]), webSettings.theme, (theme) => saveSettings({ theme }))
  toggle("Appearance", "Animations", "Sliding panels, menus and dialogs that fade in, spinners and smooth scrolling. Turn off for a still page.", webSettings.animations !== false, (animations) => saveSettings({ animations }))

  const modelName = modelOptions.find((option) => option.value === currentModel)?.label || "this model"
  choice("Model", "Reasoning effort", "How hard " + modelName + " thinks before answering. Kept per model.", effortChoices().choices, currentEffort(), (effort) => saveSettings({ effort }))
  for (const option of modelSettings()) {
    if (!option.choices?.length) continue
    choice("Model", option.label, "For " + modelName + ".", option.choices.map((c) => [c.id, c.label]), mediaValue(option.id), (value) => runCommand("/settings " + option.id + " " + value))
  }

  for (const provider of paletteData.connectShort || []) {
    if (!provider.id) { row("Providers", provider.label.replace(/^\u2026\s*/, ""), "Type /connect and part of a name to find any of them.", el("span")); continue }
    action("Providers", provider.label, provider.connected ? "Connected. Its models are in the model list." : provider.about, provider.connected ? "Manage" : "Connect", () => {
      modal.close()
      if (!provider.connected) { connectForm(provider.id); return }
      input.value = "/connect " + provider.id
      input.focus()
      refreshPalette()
    })
  }

  // Images, audio and 3D: every generator keeps its own settings, so each section says whose it is showing.
  for (const [kind, section, word, example] of [
    ["image", "Images", "image", "/image a goblin reading code"],
    ["video", "Video", "video", "/video a paper boat on a rainy street"],
    ["audio", "Audio", "voice", "/audio hello there"],
    ["model3d", "3D models", "3D", "/model3d a small stone bridge"],
  ]) {
    const models = modelOptions.filter((option) => option.kind === kind)
    if (!models.length) { row(section, "No " + word + " models", "None are in the model list yet. Connect a provider that has them.", el("span")); continue }
    // Nothing picked or connected: open on a model that has settings to show, not one with none.
    const model = models.find((option) => option.value === shownModel[kind]) || models.find((option) => option.value === currentModel) || models.find((option) => option.ready) || models.find((option) => (option.settings || []).length) || models[0]
    shownModel[kind] = model.value
    choice(section, "Model", "Whose settings show below. Each " + word + " model keeps its own.", models.map((option) => [option.value, option.label + (option.ready ? "" : " (not connected)")]), model.value, (value) => { shownModel[kind] = value; rebuild() })
    const selected = model.value === currentModel
    action(section, selected ? "Selected" : "Use this model", selected
      ? "It is the model on the picker: what you type is generated. " + example + " also works from any model."
      : "Put it on the picker, so what you type is generated rather than answered.", selected ? "In use" : "Select", async () => { if (!selected) { await runCommand("/model " + model.value); rebuild() } })
    const options = (paletteData.mediaOptions || []).filter((option) => model.settings.includes(option.id))
    for (const option of options) {
      if (option.dynamic === "voices" && voicesState === "cold") void loadVoices().then(rebuild)
      const pool = option.dynamic === "voices" ? [{ id: "default", label: voicesState === "loaded" ? "account default" : "account default (loading voices…)" }].concat(mediaVoices) : option.choices || []
      if (!pool.length) continue
      choice(section, option.label, option.about || "", pool.map((entry) => [entry.id, entry.label]), (paletteData.media || {})[model.value + ":" + option.id] || "default", (value) => saveMediaFor(model.value, option.id, value))
    }
    if (!options.length) row(section, "Nothing to change", "This model's request has no settings.", el("span"))
  }

  // Voice: your own names and terms, spelled your way whenever something close to one is heard.
  {
    // Missing commas: a small model, fetched only if asked for.
    const commas = voiceInfo && voiceInfo.ready ? voiceInfo.commas : null
    if (commas && commas.ready) toggle("Voice", "Missing commas", "Puts in the commas a spoken sentence is missing, on this computer. It can only add commas, never change a word.", voiceInfo.commasOn !== false, async (on) => { voiceInfo.commasOn = on; await saveSettings({ voiceCommas: on }) })
    else if (commas && commas.preparing) {
      const stop = el("button", "", "Stop"); stop.type = "button"
      stop.onclick = () => { stop.disabled = true; void fetch("/api/voice/commas", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stop: true }) }) }
      row("Voice", "Missing commas", "Downloading: " + Math.floor((commas.preparing.received / commas.preparing.total) * 100) + "% of " + commas.needs.download, stop, true)
    } else if (commas) {
      const get = el("button", "", "Add (" + commas.needs.download + ")"); get.type = "button"
      get.onclick = async () => { get.disabled = true; await fetch("/api/voice/commas", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null); void refreshVoice() }
      row("Voice", "Missing commas", "A small model that puts in the commas a spoken sentence is missing. " + commas.needs.download + " download from GitHub (checked against a fixed SHA-256), " + commas.needs.disk + " kept, " + commas.needs.memory + "." + (commas.problem ? " Last try: " + commas.problem : ""), get, true)
    }
    const field = el("input")
    field.type = "text"; field.maxLength = 60; field.placeholder = "e.g. Riemann hypothesis"; field.setAttribute("aria-label", "A word for voice input")
    const change = async (body) => {
      const result = await voiceWords(body)
      if (result?.words) { vocabulary = result.words; rebuild(); if (body.add) modal.querySelector('[aria-label="A word for voice input"]')?.focus() }
      else note(result?.message || "could not save that")
    }
    field.onkeydown = (event) => { if (event.key === "Enter" && field.value.trim()) { event.preventDefault(); void change({ add: field.value.trim() }) } }
    row("Voice", "Add a word", "A name or term voice input gets wrong, as it should be written. Type it; nothing to pronounce. A whole phrase (Riemann hypothesis) catches more than the name alone. Enter saves it.", field)
    if (!vocabulary) row("Voice", "Loading…", "", el("span"))
    else if (!vocabulary.length) row("Voice", "No words yet", "/voice add ... does the same from the prompt.", el("span"))
    for (const word of vocabulary || []) {
      const gone = el("button", "", "Remove")
      gone.type = "button"
      gone.setAttribute("aria-label", "Remove " + word)
      gone.onclick = () => { gone.disabled = true; void change({ remove: word }) }
      row("Voice", word, "", gone, true)
    }
  }

  // Memory: what the goblin is told at the start of every turn in this project.
  {
    toggle("Memory", "The model can remember things", "It saves a short note with its memory tool when you tell it something worth keeping, and can forget one. Every note shows below, where you can forget it too. Off: only you add them.", webSettings.modelMemory !== false, (modelMemory) => saveSettings({ modelMemory }))
    const field = el("input")
    field.type = "text"; field.placeholder = "e.g. tests run with bun run test"; field.setAttribute("aria-label", "Something to remember")
    field.onkeydown = (event) => { if (event.key === "Enter" && field.value.trim()) { event.preventDefault(); void remember("add " + field.value.trim()) } }
    row("Memory", "Remember something", "A short fact or preference. It is given to the model on every turn in this project. Enter saves it.", field)
    if (!memories) row("Memory", "Loading…", "", el("span"))
    else if (!memories.length) row("Memory", "Nothing remembered yet", "/memory add ... does the same from the prompt.", el("span"))
    for (const entry of memories || []) {
      const forget = el("button", "", "Forget")
      forget.type = "button"
      forget.onclick = () => { forget.disabled = true; void remember("forget " + entry.id) }
      row("Memory", entry.content, (entry.pinned ? "pinned · " : "") + (entry.scope === "user" ? "every project" : "this project"), forget, true)
    }
    if (memories && memories.length > 1) {
      const all = el("button", "", "Forget all")
      all.type = "button"
      // Two clicks: the first only asks.
      // Only what is listed: "/memory clear" empties the whole store, other projects included.
      const forgetListed = async () => { all.disabled = true; for (const entry of memories.slice(0, -1)) await fetch("/api/memory", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ argument: "forget " + entry.id }) }).catch(() => null); await remember("forget " + memories.at(-1).id) }
      all.onclick = () => { if (all.dataset.sure) void forgetListed(); else { all.dataset.sure = "1"; all.textContent = "Really forget all " + memories.length + "?" } }
      row("Memory", "Forget everything", "Removes every memory above. This cannot be undone.", all, true)
    }
  }
  }
  build()

  const sections = [...new Set(entries.map((entry) => entry.section))]
  let current = sections.includes(startSection) ? startSection : sections[0]
  const tabs = sections.map((name) => {
    const tab = el("button", "set-tab", name)
    tab.type = "button"
    // Another section's rows fade in, so the change reads as a change of page rather than a flicker.
    tab.onclick = () => {
      const moved = current !== name
      current = name; search.value = ""; paint()
      if (moved && motionOn()) rows.animate([{ opacity: 0, translate: "0 4px" }, { opacity: 1, translate: "0 0" }], { duration: 180, easing: EASE_OUT })
    }
    nav.appendChild(tab)
    return tab
  })
  const paint = () => {
    const query = search.value.trim().toLowerCase()
    // A search looks through every section; otherwise the chosen one shows.
    const shown = entries.filter((entry) => (query ? (entry.title + " " + entry.about + " " + entry.section).toLowerCase().includes(query) : entry.section === current))
    heading.textContent = query ? "Search" : current
    tabs.forEach((tab, index) => { const on = !query && sections[index] === current; tab.classList.toggle("active", on); if (on) tab.setAttribute("aria-current", "true"); else tab.removeAttribute("aria-current") })
    rows.replaceChildren()
    for (const entry of shown) {
      const line = el(entry.plain ? "div" : "label", "set-row")
      const text = el("span", "set-text")
      text.append(el("span", "set-title", entry.title), el("span", "set-about", entry.about))
      line.append(text, entry.control)
      rows.appendChild(line)
    }
    if (!shown.length) rows.appendChild(el("p", "set-about", "No setting matches."))
  }
  search.oninput = paint
  paint()
}

function openHelpDialog(initial = "") {
  const modal = makeDialog("Commands")
  const search = document.createElement("input")
  search.type = "search"
  search.placeholder = "Filter commands"
  search.setAttribute("aria-label", "Filter commands")
  search.value = initial
  const list = document.createElement("div")
  list.className = "command-list"
  const aliases = Object.entries(paletteData.aliases || {}).map(([value, canonical]) => ({
    value,
    hint: "alias for " + canonical,
    alias: true,
  }))
  const entries = [...(paletteData.commands || []), ...aliases]
  const paint = () => {
    list.replaceChildren()
    const query = search.value.trim().toLowerCase()
    for (const command of entries.filter((entry) => !query || (entry.value + " " + entry.hint).toLowerCase().includes(query))) {
      const row = document.createElement("button")
      row.className = "dialog-action command-row"
      const name = document.createElement("code"); name.textContent = command.value; row.appendChild(name)
      const hint = document.createElement("span"); hint.textContent = command.hint; row.appendChild(hint)
      row.onclick = () => {
        modal.close()
        const target = command.alias ? paletteData.aliases[command.value] : command.value
        const direct = new Set([
          "/status", "/usage", "/diff", "/clear", "/approvals", "/mode", "/settings",
          "/jobs", "/timeline", "/fold", "/timestamps", "/thinking", "/undo", "/redo",
          "/version", "/upgrade", "/skills", "/terminal", "/open", "/fork",
        ])
        if (direct.has(target)) { void runCommand(target); return }
        input.value = target + " "
        input.focus()
        refreshPalette()
      }
      list.appendChild(row)
    }
    if (!list.children.length) {
      const empty = document.createElement("p"); empty.textContent = "No matching commands."; list.appendChild(empty)
    }
  }
  search.oninput = paint
  modal.append(search, list)
  paint()
  search.focus()
}

document.getElementById("settings-open").onclick = () => openSettingsDialog()

async function chooseAgent(name = "") {
  const response = await fetch("/api/agent/selection", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, model: currentModel }) })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || "Agent selection unavailable")
  if (!modelOptions.some(option => option.value === data.model)) await loadProviders()
  if (!setModel(data.model)) throw new Error("Agent model unavailable; previous profile kept")
  currentAgent = data.agent
  note("Agent: " + (currentAgent || "default") + " · " + data.model)
}

/** /open: type to find a project file, enter to read it. */
function openQuickOpen() {
  const modal = makeDialog("Open a file")
  const search = document.createElement("input")
  search.type = "search"
  search.placeholder = "type part of a file name"
  search.setAttribute("aria-label", "Find a file")
  search.className = "quick-open"
  const list = document.createElement("div")
  modal.append(search, list)
  let shown = []
  let active = 0
  const draw = () => {
    shown = rankFiles(search.value.trim()).slice(0, 40)
    active = Math.min(active, Math.max(0, shown.length - 1))
    list.innerHTML = ""
    shown.forEach((file, index) => {
      const button = document.createElement("button")
      button.className = "dialog-action" + (index === active ? " active" : "")
      button.textContent = file
      button.onclick = () => { modal.close(); void viewFile(file) }
      list.appendChild(button)
    })
    if (!shown.length) list.textContent = "No matching files."
  }
  search.oninput = () => { active = 0; draw() }
  search.onkeydown = (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); active = Math.max(0, Math.min(shown.length - 1, active + (event.key === "ArrowDown" ? 1 : -1))); draw() }
    if (event.key === "Enter" && shown[active]) { event.preventDefault(); modal.close(); void viewFile(shown[active]) }
  }
  draw()
  search.focus()
}

/** A project file, read-only, with line numbers - and a way to mention it in the prompt. */
async function viewFile(file) {
  const data = await fetch("/api/view?path=" + encodeURIComponent(file)).then((r) => r.json()).catch(() => null)
  if (!data?.ok) { note(data?.message || "Could not open " + file); return }
  const modal = makeDialog(file + (data.truncated ? " (first 1 MB)" : ""))
  modal.classList.add("file-view")
  const mention = document.createElement("button")
  mention.className = "dialog-action"
  mention.textContent = "Mention @" + file + " in the prompt"
  mention.onclick = () => { modal.close(); input.value += (input.value && !input.value.endsWith(" ") ? " " : "") + "@" + file + " "; input.focus(); updateSendButton() }
  const pre = document.createElement("pre")
  pre.className = "file-text"
  const lines = data.text.split("\n")
  const width = String(lines.length).length
  pre.textContent = lines.map((line, index) => String(index + 1).padStart(width, " ") + "  " + line).join("\n")
  modal.append(mention, pre)
}

/** /timeline: your messages, newest first; choosing one scrolls the conversation to it. */
function openTimeline() {
  const asked = [...thread.querySelectorAll(".turn.user")].reverse()
  if (!asked.length) { note("Nothing to jump to yet."); return }
  const modal = makeDialog("Jump to a message")
  for (const wrap of asked) {
    const button = document.createElement("button")
    button.className = "dialog-action"
    const text = (wrap.querySelector(".body")?.textContent || "").replace(/\s+/g, " ").slice(0, 90)
    button.textContent = (wrap.dataset.at ? clockTime(Number(wrap.dataset.at)) + " · " : "") + text
    button.onclick = () => {
      modal.close()
      thread.style.scrollBehavior = "auto"
      wrap.scrollIntoView({ block: "start" })
      thread.style.scrollBehavior = ""
      wrap.classList.add("flash")
      setTimeout(() => wrap.classList.remove("flash"), 1200)
    }
    modal.append(button)
  }
}

/** /search: search both your messages and the answers, showing snippets around each match. */
function openSearchDialog(initial = "") {
  const turns = [...thread.querySelectorAll(".turn.user, .turn.agent")].reverse()
  if (!turns.length) { note("Nothing to search yet."); return }
  const modal = makeDialog("Search this conversation")
  const search = document.createElement("input")
  search.type = "search"
  search.placeholder = "type words to search messages and answers"
  search.setAttribute("aria-label", "Search conversation")
  search.className = "quick-open"
  search.value = initial
  const list = document.createElement("div")
  list.className = "command-list"
  modal.append(search, list)
  let shown = []
  let active = 0
  const jumpTo = (wrap) => {
    modal.close()
    thread.style.scrollBehavior = "auto"
    wrap.scrollIntoView({ block: "start" })
    thread.style.scrollBehavior = ""
    wrap.classList.add("flash")
    setTimeout(() => wrap.classList.remove("flash"), 1200)
  }
  const draw = () => {
    const q = search.value.trim().toLowerCase()
    const textOfBody = (wrap) => {
      const b = wrap.querySelector(".body")
      return (b?.innerText || b?.textContent || "").replace(/\s+/g, " ").trim()
    }
    shown = turns.filter((wrap) => !q || textOfBody(wrap).toLowerCase().includes(q))
    active = Math.min(active, Math.max(0, shown.length - 1))
    list.replaceChildren()
    shown.forEach((wrap, index) => {
      const button = document.createElement("button")
      button.className = "dialog-action" + (index === active ? " active" : "")
      const flat = textOfBody(wrap)
      let snippet = flat.slice(0, 90)
      if (q) {
        const where = flat.toLowerCase().indexOf(q)
        if (where >= 0) {
          const from = Math.max(0, where - 24)
          snippet = (from > 0 ? "\u2026" : "") + flat.slice(from, from + 90)
        }
      }
      const who = wrap.classList.contains("user") ? "you" : "goblin"
      const time = wrap.dataset.at ? " · " + clockTime(Number(wrap.dataset.at)) : ""
      button.textContent = who + time + " — " + snippet
      button.onclick = () => jumpTo(wrap)
      list.appendChild(button)
    })
    if (!shown.length) {
      const empty = document.createElement("p")
      empty.textContent = "Nothing matches."
      list.appendChild(empty)
    }
  }
  search.oninput = () => { active = 0; draw() }
  search.onkeydown = (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); active = Math.max(0, Math.min(shown.length - 1, active + (event.key === "ArrowDown" ? 1 : -1))); draw() }
    if (event.key === "Enter" && shown[active]) { event.preventDefault(); jumpTo(shown[active]) }
  }
  draw()
  search.focus()
}

async function openAgentsDialog() {
  if (deferUntilIdle(() => openAgentsDialog(), "choose agent")) return
  const modal = makeDialog("Agent profiles · " + (currentAgent || "default"))
  const status = document.createElement("p"); status.textContent = "Loading profiles…"; modal.append(status)
  const data = await fetch("/api/agents", { cache: "no-store" }).then(r => r.json()).catch(() => null)
  if (!modal.isConnected) return
  if (!data?.agents) { status.textContent = "Agent profiles unavailable"; return }
  status.textContent = "Profiles add instructions and may override the model or restrict tools. Approvals still apply."
  for (const profile of [{ name: "", description: "No profile; keep selected model", model: "inherit" }, ...data.agents]) {
    const button = document.createElement("button"); button.className = "dialog-action"
    button.textContent = (profile.name || "Default") + " · " + (profile.model || "inherit model") + " · " + profile.description
    button.onclick = async () => {
      button.disabled = true
      try { await chooseAgent(profile.name); if (modal.isConnected) { modal.close(); input.focus() } }
      catch (error) { status.textContent = error.message }
      finally { button.disabled = false }
    }
    modal.append(button)
  }
}

async function openMcpDialog() {
  const modal = makeDialog("MCP servers")
  const status = document.createElement("pre"); status.style.whiteSpace = "pre-wrap"; status.textContent = "Loading configured servers…"; modal.append(status)
  const data = await fetch("/api/mcp?sessionId=" + encodeURIComponent(sessionId || ""), { cache: "no-store" }).then(r => r.json()).catch(() => null)
  if (!modal.isConnected) return
  if (!data?.servers?.length) { status.textContent = "No MCP servers; add them under mcp in " + (data?.config || "codegoblin.jsonc"); return }
  const off = new Set(data.off || [])
  status.textContent = data.servers.map(server => server.name + ": " + server.status + (off.has(server.name) ? " · off in this conversation" : "") + (server.error ? " — " + server.error : "") + (server.tools.length ? "\n" + server.tools.join(", ") : "")).join("\n\n")
  // On or off for this conversation only; codegoblin.jsonc is not touched.
  for (const server of data.servers) {
    const button = document.createElement("button"); button.className = "dialog-action"
    button.textContent = (off.has(server.name) ? "Turn on " : "Turn off ") + server.name + " for this conversation"
    button.onclick = async () => { await setMcpForSession(server.name, off.has(server.name)); modal.close(); void openMcpDialog() }
    modal.append(button)
  }
  for (const server of data.servers.filter(server => server.oauth)) {
    const button = document.createElement("button"); button.textContent = "Sign in to " + server.name
    button.onclick = () => { modal.close(); openMcpLoginDialog(server.name, server.target) }
    modal.append(button)
  }
}

async function setMcpForSession(server, on) {
  const data = await fetch("/api/mcp/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: sessionId || "", server, on }) }).then(r => r.json()).catch(() => null)
  note(data?.ok ? (on ? "Turned on " : "Turned off ") + server + " for this conversation." : (data?.message || "Could not change that server."))
}

function openMcpLoginDialog(server, target) {
  const modal = makeDialog("MCP sign-in · " + server)
  const status = document.createElement("p")
  status.textContent = "Authorize only a server you trust: " + target + ". It may read and change your workspace there. Start registers a public OAuth client; the browser asks for your account and scopes. Tokens are stored in this CG profile, not imported from other apps. Closing cancels waiting, not a grant already completed; revoke at the provider if needed."
  const start = document.createElement("button"); start.textContent = "Start MCP sign-in"
  modal.append(status, start)
  let id
  const cancel = () => { if (id) void fetch("/api/mcp/login?id=" + encodeURIComponent(id), { method: "DELETE", keepalive: true }).catch(() => {}) }
  modal.addEventListener("close", cancel, { once: true })
  start.onclick = async () => {
    start.disabled = true
    const result = await fetch("/api/mcp/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ server }) }).then(r => r.json()).catch(() => null)
    id = result?.id
    if (!modal.isConnected) { cancel(); return }
    if (!id) { status.textContent = result?.message || "MCP sign-in unavailable"; start.disabled = false; return }
    start.remove()
    status.textContent = "Complete your account sign-in and consent in the browser, then check here. This attempt expires in five minutes."
    const link = document.createElement("a"); link.href = result.url; link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = "Open server's sign-in page"
    const check = document.createElement("button"); check.textContent = "Check MCP sign-in"
    check.onclick = async () => {
      const state = await fetch("/api/mcp/login?id=" + encodeURIComponent(id), { cache: "no-store" }).then(r => r.json()).catch(() => null)
      if (!modal.isConnected) return
      if (state?.state === "complete") { modal.close(); await openMcpDialog(); return }
      status.textContent = ["pending", "exchanging"].includes(state?.state) ? "Waiting for browser sign-in/token exchange." : "Sign-in failed, cancelled or expired. Close and retry."
    }
    modal.append(link, check)
  }
}
document.getElementById("help-open").onclick = () => openHelpDialog()
const narrowLayout = matchMedia("(max-width: 650px)")
const panelBackdrop = document.getElementById("panel-backdrop")
let openPanel = "sessions"
function paintPanel(panel, hidden) {
  document.body.classList.toggle("hide-" + panel, hidden)
  document.getElementById(panel + "-toggle").setAttribute("aria-expanded", String(!hidden))
}
function syncPanelLayout() {
  const visible = narrowLayout.matches && ["sessions", "activity"].some((panel) => !document.body.classList.contains("hide-" + panel))
  panelBackdrop.hidden = !visible
  thread.inert = visible
  document.querySelector(".composer").inert = visible
  document.documentElement.style.setProperty("--layout-header-height", document.querySelector(".layout-controls").getBoundingClientRect().bottom + "px")
  updateSendButton()
}
function closeMobilePanels(restoreFocus = true) {
  if (!narrowLayout.matches || panelBackdrop.hidden) return
  paintPanel("sessions", true)
  paintPanel("activity", true)
  syncPanelLayout()
  if (restoreFocus) document.getElementById(openPanel + "-toggle").focus()
}
function restorePanelLayout() {
  // Laid out in place, not slid there: the slide is for a panel you open or close.
  document.body.classList.remove("motion-ready")
  // Activity stays out of the way until it is asked for; the conversation list is there until it is hidden.
  for (const panel of ["sessions", "activity"]) paintPanel(panel, narrowLayout.matches || (panel === "activity" ? localStorage.getItem("cg-hide-activity") !== "false" : localStorage.getItem("cg-hide-sessions") === "true"))
  syncPanelLayout()
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add("motion-ready")))
}
for (const panel of ["sessions", "activity"]) {
  const button = document.getElementById(panel + "-toggle")
  button.onclick = () => {
    const hidden = !document.body.classList.contains("hide-" + panel)
    if (narrowLayout.matches && !hidden) {
      paintPanel(panel === "sessions" ? "activity" : "sessions", true)
      closeModelMenu()
      closeModeMenu()
      openPanel = panel
    }
    paintPanel(panel, hidden)
    if (!narrowLayout.matches) localStorage.setItem("cg-hide-" + panel, String(hidden))
    syncPanelLayout()
  }
}
panelBackdrop.onclick = () => closeMobilePanels()
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !document.querySelector("dialog[open]")) closeMobilePanels()
})
narrowLayout.addEventListener("change", restorePanelLayout)
new ResizeObserver(syncPanelLayout).observe(document.querySelector(".layout-controls"))
restorePanelLayout()
// The page itself never scrolls (see body in index.html). Should anything scroll it all the same, it goes straight
// back: scrolled, the whole app slid off the top and left a blank page with only the corner buttons.
addEventListener("scroll", () => { if (scrollX || scrollY) scrollTo(0, 0) })

async function saveSettings(change) {
  const result = await fetch("/api/settings", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(change.effort !== undefined ? { ...change, model: currentModel } : change),
  }).then((r) => r.json()).catch(() => null)
  if (!result?.settings) { note(result?.message || "Could not save settings. Please try again."); return null }
  webSettings = result.settings
  applyLook()
  document.body.classList.toggle("hide-thinking", !webSettings.thinking)
  return result
}

function currentEffort() {
  const saved = webSettings.effortByModel || {}
  return Object.hasOwn(saved, currentModel) ? saved[currentModel] : Object.keys(saved).length ? "auto" : webSettings.effort || "auto"
}

/**
 * The current model's own effort levels, "auto" first, each with what it
 * means here. Models do not share a ladder, so this is never a fixed list.
 */
function effortChoices() {
  const option = modelOptions.find((o) => o.value === currentModel)
  const levels = option?.efforts || []
  const describe = (level) => level === "auto" ? "auto - this model's default" + (option?.defaultEffort ? " (" + option.defaultEffort + ")" : "")
    : level === "none" || level === "off" ? level + " - thinking off: fastest and cheapest"
    : level === levels.at(-1) ? level + " - the most this model offers: slowest, costs the most"
    : level === levels.find((each) => each !== "none" && each !== "off") ? level + " - a little thinking: quick, for simple work"
    : level + " - more thinking: slower, for harder problems"
  return { option, levels, choices: ["auto", ...levels].map((level) => [level, describe(level)]) }
}

/**
 * Show what was generated.
 *
 * A path in a log is not much of a picture. The browser can display the
 * thing it just asked for, so it does - and falls back to naming the file
 * when there is nothing to show, as for a 3D model.
 */
function showMedia(kind, result) {
  if (!result.ok || result.dryRun || !result.output) {
    note(result.message)
    return
  }

  const wrap = document.createElement("div")
  wrap.className = "media"
  const src = "/api/file?path=" + encodeURIComponent(result.output)

  if (kind === "image") {
    const img = document.createElement("img")
    img.src = src
    img.alt = result.output
    wrap.appendChild(img)
  } else if (kind === "video") {
    const video = document.createElement("video")
    video.controls = true
    video.playsInline = true
    video.preload = "metadata"
    video.src = src
    wrap.appendChild(video)
  } else if (kind === "audio") {
    const audio = document.createElement("audio")
    audio.controls = true
    audio.src = src
    wrap.appendChild(audio)
  } else if (kind === "model3d" && /\.glb$/i.test(result.output)) {
    wrap.appendChild(modelView(src, result.output))
    const help = document.createElement("span")
    help.className = "model-help"
    help.textContent = "Drag to turn it, scroll or pinch to zoom, two fingers or right-drag to move."
    wrap.appendChild(help)
  }

  const caption = document.createElement("a")
  caption.className = "media-caption"
  caption.href = src
  caption.target = "_blank"
  caption.textContent = result.output + (result.model ? "  via " + result.model : "")
  wrap.appendChild(caption)

  if (thread.querySelector(".empty-hint")) thread.innerHTML = ""
  thread.appendChild(wrap)
  scrollDown()
}

let modelViewerLoading
/**
 * Google's <model-viewer>, fetched the first time a 3D model is shown - about a megabyte that a conversation
 * without one never loads. A failed load is forgotten, so the next model tries again.
 */
function loadModelViewer() {
  if (!modelViewerLoading) {
    // Its decoders for compressed models come from this app, not www.gstatic.com (the page's policy blocks that).
    // model-viewer reads these once, when its file runs.
    self.ModelViewerElement = { ...(self.ModelViewerElement || {}), dracoDecoderLocation: "/vendor/draco/", ktx2TranscoderLocation: "/vendor/basis/" }
    modelViewerLoading = new Promise((resolve, reject) => {
      const script = document.createElement("script")
      script.type = "module"
      script.src = "/vendor/model-viewer.js"
      script.onload = () => resolve()
      script.onerror = () => { modelViewerLoading = undefined; script.remove(); reject(new Error("the 3D viewer did not load")) }
      document.head.appendChild(script)
    })
  }
  return modelViewerLoading
}

/** A GLB to turn and zoom. One that cannot be shown says so, and its file is still linked underneath. */
function modelView(src, name) {
  const viewer = document.createElement("model-viewer")
  for (const [key, value] of [["src", src], ["alt", "3D model " + name], ["camera-controls", ""], ["auto-rotate", ""], ["shadow-intensity", "1"], ["interaction-prompt", "none"], ["tabindex", "0"]]) viewer.setAttribute(key, value)
  const failed = () => {
    if (!viewer.isConnected) return
    const said = document.createElement("span")
    said.className = "model-help"
    said.textContent = "This model could not be shown here - open the file below in a 3D viewer."
    viewer.replaceWith(said)
  }
  viewer.addEventListener("error", failed)
  loadModelViewer().catch(failed)
  return viewer
}

/** A generation the server kept in a conversation: this page is in that conversation now. */
function keptMedia(result) {
  if (!result || !result.sessionId) return
  sessionId = result.sessionId
  refreshSessions()
}

/**
 * Ask for a key.
 *
 * A password field, submitted and then cleared - the value never becomes a
 * message, never enters the thread, and is not kept anywhere in the page
 * after it is sent.
 */
function connectForm(provider, why = "") {
  const open = [...thread.querySelectorAll(".permission.connect")].find((each) => each.dataset.provider === provider)
  if (open) { open.querySelector(".pkey").focus(); return }
  if (thread.querySelector(".empty-hint")) thread.innerHTML = ""
  const entry = paletteData.connectable?.find((each) => each.id === provider)
  const label = entry?.label || provider
  const box = document.createElement("div")
  box.className = "permission connect"
  box.dataset.provider = provider
  box.innerHTML =
    '<div class="ptext">Connect <strong></strong><span class="pdetail"></span></div>' +
    '<div class="pactions"><input class="pkey" type="password" autocomplete="off" spellcheck="false" ' +
    'placeholder="paste the key" /><button class="pallow">Save</button><button class="pdeny">Cancel</button></div>'
  box.querySelector("strong").textContent = label
  const environment = entry?.env || (provider === "cursor-api" ? "CURSOR_API_KEY" : provider.toUpperCase().replace(/[^A-Z0-9]/g, "_") + "_API_KEY")
  const detail = box.querySelector(".pdetail")
  detail.textContent = why
  if (entry?.page) {
    const link = Object.assign(document.createElement("a"), { href: entry.page, target: "_blank", rel: "noreferrer", textContent: "Get a key" })
    detail.append(link, ". ")
  }
  detail.append("It is stored on this computer; " + environment + " would also work, without storing anything.")

  const field = box.querySelector(".pkey")
  const save = async () => {
    const key = field.value
    // Enter in an empty field is a slip, not a request: no error, no round trip.
    if (!key.trim()) { field.placeholder = "paste the key first, then Enter"; field.focus(); return }
    field.value = ""
    const result = await fetch("/api/connect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider, key }),
    }).then(async (r) => ({ ok: r.ok, ...(await r.json()) })).catch(() => ({ message: "could not reach the server" }))
    // Not stored: say why, and leave the field there to try again.
    if (!result.ok) { detail.textContent = result.message; field.focus(); return }
    await Promise.all([loadCommands(), loadProviders()])
    box.classList.remove("connect")
    box.querySelector(".pactions").innerHTML = '<span class="presolved"></span>'
    box.querySelector(".presolved").textContent = result.message
    // The model on show could not answer: this provider's first one can.
    const chosen = modelOptions.find((option) => option.value === currentModel)
    const usable = modelOptions.find((option) => option.kind === "text" && option.ready && option.value.startsWith(provider + "/"))
    if (usable && lacksKey(chosen)) { setModel(usable.value); rememberRecent(usable.value) }
    // From the empty page, back to it: it now asks what to work on.
    if (thread.children.length === 1 && canChat()) { emptyState(); hint.textContent = label + " is connected" + (input.value ? " - Enter sends your message" : "") }
    input.focus()
  }
  box.querySelector(".pallow").onclick = save
  box.querySelector(".pdeny").onclick = () => { box.remove(); if (!thread.children.length) emptyState(); input.focus() }
  field.addEventListener("keydown", (event) => { if (event.key === "Enter") save() })

  thread.appendChild(box)
  scrollDown()
  field.focus()
}

function openAccountDialog(source = "codex") {
  const label = source === "claude" ? "Claude" : source === "cursor" ? "Cursor" : "Codex"
  const endpoint = source === "codex" ? "/api/codex/account" : "/api/subscription/account?source=" + source
  const modal = makeDialog(label + " account / subscription quotas")
  const body = document.createElement("pre"); body.style.whiteSpace = "pre-wrap"; body.textContent = "Checking " + label + " account…"
  const refresh = document.createElement("button"); refresh.textContent = "Refresh quotas"
  const login = document.createElement("button"); login.textContent = source === "cursor" ? "Open Cursor Spending dashboard" : "Official sign-in"; login.onclick = () => { modal.close(); if (source === "cursor") window.open("https://cursor.com/dashboard", "_blank", "noopener,noreferrer"); else if (source === "claude") void runCommand("/login claude"); else openCodexLoginDialog() }
  modal.append(body, refresh, login)
  const show = (data) => { body.textContent = data?.rows ? data.rows.map(([label, value]) => label + ": " + value).join("\n") : "Codex account unavailable; check CLI compatibility/sign-in" }
  const update = async () => {
    refresh.disabled = true
    const cached = await fetch(endpoint + (source === "codex" ? "?" : "&") + "cached=1", { cache: "no-store" }).then((r) => r.json()).catch(() => null)
    if (!modal.isConnected) return
    show(cached)
    body.textContent += "\nRefreshing…"
    const data = await fetch(endpoint, { cache: "no-store" }).then((r) => r.json()).catch(() => null)
    if (!modal.isConnected) return
    show(data)
    refresh.disabled = false
  }
  refresh.onclick = () => { void update() }
  void update()
}

function openCodexLoginDialog(source = "codex") {
  const cursor = source === "cursor"
  const endpoint = "/api/" + source + "/login"
  const modal = makeDialog(cursor ? "Cursor SDK / user-plan sign-in" : "Official Codex sign-in")
  const status = document.createElement("p"); status.textContent = cursor ? "SDK login is separate from Cursor CLI login. Completing browser sign-in creates a named SDK API key stored in this CG profile and billed to your Cursor user plan, replacing this profile's existing SDK sign-in. Native SDK tools are disabled; CG-Next owns approvals. For an existing user or service-account key, use /connect cursor-api instead." : "This signs into the official CLI's shared account. CG-Next never copies passwords or tokens. Completing sign-in may change the account used by your other Codex clients."
  const start = document.createElement("button"); start.textContent = "Start official sign-in"
  modal.append(status, start)
  let id
  const cancel = () => { if (id) void fetch(endpoint + "?id=" + encodeURIComponent(id), { method: "DELETE", keepalive: true }).catch(() => {}) }
  modal.addEventListener("close", cancel, { once: true })
  start.onclick = async () => {
    start.disabled = true
    const result = await fetch(endpoint, { method: "POST" }).then((r) => r.json()).catch(() => null)
    id = result?.id
    if (!modal.isConnected) { cancel(); return }
    if (!result?.url) { status.textContent = result?.message || "Could not start official sign-in"; start.disabled = false; return }
    const link = document.createElement("a"); link.href = result.url; link.target = "_blank"; link.rel = "noreferrer"; link.textContent = "Open official sign-in in browser"
    status.textContent = "Complete sign-in using the link. This attempt expires in five minutes; closing this popup cancels an unfinished attempt." + (cursor ? " A completed SDK key stays stored; revoke it from Cursor's account dashboard if needed." : "")
    const check = document.createElement("button"); check.textContent = "Check sign-in"
    check.onclick = async () => {
      const state = await fetch(endpoint + "?id=" + encodeURIComponent(id)).then((r) => r.json()).catch(() => null)
      if (!modal.isConnected) return
      if (state?.state === "complete") { modal.close(); if (cursor) { void loadProviders(); note("Cursor SDK signed in; select /model cursor/default") } else openAccountDialog(); return }
      status.textContent = state?.state === "pending" ? "Still waiting for browser sign-in." : "Sign-in failed, expired or was cancelled; close this popup and try again."
    }
    modal.append(link, check)
    start.remove()
  }
}

async function openImportDialog(source, selectedId) {
  const name = { claude: "Claude Code", antigravity: "Antigravity", cursor: "Cursor", codegoblin: "CodeGoblin 0.3" }[source] || "Codex"
  const omitted = {
    claude: "Tool calls and results, thinking, subagents and injected reminders are omitted.",
    antigravity: "Copied from Antigravity's search index: what was said only; tool steps, files and subagents are omitted.",
    cursor: "Cursor agent CLI chats: your queries and the answers only; context blocks, reasoning and tool calls are omitted.",
    codegoblin: "Conversations from CodeGoblin 0.3, which stay where they are: what was said only; tool calls and output, reasoning, images and subagents are omitted.",
  }[source] || "Native tools, images, reasoning and hidden prompts are omitted."
  const endpoint = "/api/import?source=" + source
  const modal = makeDialog("Import " + name + " text conversation")
  const status = document.createElement("p"); status.textContent = "Choose a conversation for this project. A new text-only copy is created; your source and current conversation stay unchanged. " + omitted + " Continuing the copy sends its text to your selected model."
  const list = document.createElement("div"); modal.append(status, list)
  const choose = (entry) => {
    list.replaceChildren()
    const label = document.createElement("p"); label.textContent = entry.title + " · ID …" + entry.id.slice(-8)
    const confirm = document.createElement("button"); confirm.textContent = "Copy as new conversation"
    confirm.onclick = async () => {
      confirm.disabled = true
      const result = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: entry.id, model: currentModel }) }).then((r) => r.json()).catch(() => null)
      if (!modal.isConnected) return
      status.textContent = result?.message || "Import failed; source and current conversation unchanged"
      if (!result?.id) { confirm.disabled = false; return }
      confirm.remove()
      // With nothing open there is nothing to keep in front of it, so the copy
      // opens, as in the terminal. A conversation in progress stays put.
      if (!thread.querySelector(".turn") && !busy) {
        modal.close()
        await openSession(result.id)
        note(result.message || "Imported a new text conversation.")
        return
      }
      label.textContent = result.title + " · " + result.messages + " messages. It is in the list on the left."
      void refreshSessions()
    }
    list.append(label, confirm)
  }
  if (selectedId) { choose({ id: selectedId, title: selectedId }); return }
  const page = async (cursor) => {
    list.textContent = "Reading official CLI session list…"
    const data = await fetch(endpoint + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "")).then((r) => r.json()).catch(() => null)
    if (!modal.isConnected) return
    list.replaceChildren()
    for (const entry of data?.sessions || []) {
      const row = document.createElement("button"); row.className = "dialog-action"
      const time = (entry.updatedAt === undefined ? "" : new Date(entry.updatedAt * 1000).toLocaleString() + " · ") + entry.id.slice(-8)
      row.textContent = entry.title + " · " + time; row.onclick = () => choose(entry); list.appendChild(row)
    }
    if (data?.next) { const more = document.createElement("button"); more.textContent = "More conversations"; more.onclick = () => { void page(data.next) }; list.appendChild(more) }
    if (!list.children.length) list.textContent = data?.message || "No " + name + " conversations for this project."
  }
  await page()
}

// The models CG-Next can download. Nothing is fetched until Download is
// pressed on a second step that says how big, from where and to where.
/**
 * /share: who it would be shared as and what that means, then the link. Nothing is uploaded before the click,
 * and only as the login shown - the server refuses if GitHub has been switched to another account meanwhile.
 */
async function openShareDialog() {
  const id = sessionId
  const modal = makeDialog("Share this conversation")
  modal.classList.add("share")
  const status = document.createElement("p")
  status.textContent = "Asking GitHub who is signed in…"
  const body = document.createElement("div")
  modal.append(status, body)
  const who = await fetch("/api/share?id=" + encodeURIComponent(id), { cache: "no-store" }).then((r) => r.json()).catch(() => ({ message: "Could not reach the server." }))
  if (!modal.isConnected) return
  if (!who.login) { status.textContent = who.message; return }
  const again = who.shared
  status.textContent = again ? "It is shared already. Update it with the conversation as it is now? The link stays the same." : "Upload it as a secret GitHub gist?"
  const facts = document.createElement("ul")
  for (const line of [
    "On GitHub as " + who.login,
    "Anyone with the link can read it; it is not listed or searchable",
    "Stored keys are taken out; everything else in it is uploaded",
    ...(again ? ["Now at " + again.url] : []),
    "/unshare deletes it",
  ]) { const item = document.createElement("li"); item.textContent = line; facts.appendChild(item) }
  const confirm = document.createElement("button"); confirm.className = "primary"; confirm.textContent = again ? "Update the shared copy" : "Share"
  const cancel = document.createElement("button"); cancel.textContent = "Cancel"; cancel.onclick = () => modal.close()
  const buttons = document.createElement("div"); buttons.className = "share-buttons"; buttons.append(confirm, cancel)
  body.append(facts, buttons)
  confirm.focus()
  confirm.onclick = async () => {
    confirm.disabled = true
    status.textContent = "Uploading to GitHub…"
    const result = await fetch("/api/share", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, login: who.login }) })
      .then((r) => r.json()).catch(() => ({ message: "Could not reach the server." }))
    if (!modal.isConnected) return
    if (!result.url) { status.textContent = result.message; confirm.disabled = false; return }
    status.textContent = result.updated ? "Updated. The link is the same:" : "Shared. Anyone with this link can read it:"
    const link = document.createElement("a")
    link.className = "share-link"; link.href = result.url; link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = result.url
    const copy = document.createElement("button"); copy.className = "primary"; copy.textContent = "Copy link"
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(result.url); copy.textContent = "Copied" }
      catch { copy.textContent = "Select the link to copy it" }
    }
    const done = document.createElement("button"); done.textContent = "Done"; done.onclick = () => modal.close()
    const after = document.createElement("div"); after.className = "share-buttons"; after.append(copy, done)
    body.replaceChildren(link, after)
    copy.focus()
  }
}

async function openLocalPullDialog(selectedId) {
  const modal = makeDialog("Download a local model")
  const status = document.createElement("p")
  status.textContent = "Official Qwen files from Hugging Face, kept only if their size and SHA-256 match."
  const list = document.createElement("div"); modal.append(status, list)
  const data = await fetch("/api/local/catalog", { cache: "no-store" }).then((r) => r.json()).catch(() => null)
  if (!modal.isConnected) return
  if (!data) { status.textContent = "could not reach the server"; return }
  const watch = () => {
    const tick = async () => {
      if (!modal.isConnected) return
      const state = await fetch("/api/local/download", { cache: "no-store" }).then((r) => r.json()).catch(() => null)
      if (!modal.isConnected) return
      if (state?.active) { status.textContent = state.active; setTimeout(tick, 1000); return }
      status.textContent = state?.last?.message || "Download finished."
      cancel.remove()
      if (state?.last?.ok) await loadProviders()
    }
    const cancel = document.createElement("button"); cancel.textContent = "Cancel download"
    cancel.onclick = async () => {
      const result = await fetch("/api/local", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ argument: "cancel" }) }).then((r) => r.json()).catch(() => null)
      if (modal.isConnected && result) status.textContent = result.message
    }
    list.replaceChildren(cancel)
    void tick()
  }
  const choose = (entry) => {
    if (entry.installed) { status.textContent = entry.label + " is already installed; pick it under Local models."; return }
    list.replaceChildren()
    const about = document.createElement("p")
    about.textContent = "Download " + entry.size + " from huggingface.co/" + entry.repo + " to " + data.dir + ". You can close this dialog; the download carries on, and /local shows its progress."
    const confirm = document.createElement("button"); confirm.textContent = "Download " + entry.size
    const back = document.createElement("button"); back.textContent = "Cancel"; back.onclick = () => modal.close()
    confirm.onclick = async () => {
      confirm.disabled = true
      const result = await fetch("/api/local/pull", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: entry.id }) }).then((r) => r.json()).catch(() => null)
      if (!modal.isConnected) return
      if (!result?.started) { status.textContent = result?.message || "could not start the download"; confirm.disabled = false; return }
      watch()
    }
    list.append(about, confirm, back)
  }
  if (data.active) { watch(); return }
  const named = selectedId && data.catalog.find((entry) => entry.id === selectedId)
  if (named) { choose(named); return }
  for (const entry of data.catalog) {
    const row = document.createElement("button"); row.className = "dialog-action"
    row.textContent = entry.label + " · " + entry.size + " · " + entry.about + (entry.installed ? " · installed" : "")
    row.onclick = () => choose(entry)
    list.appendChild(row)
  }
}

async function runCommand(text) {
  text = text.replace(/^\/[^\s]+/, (name) => paletteData.aliases?.[name] || name)
  const [name, ...rest] = text.split(" ")
  const argument = rest.join(" ").trim()
  if (name === "/agents") {
    if (!argument) await openAgentsDialog()
    else { try { await chooseAgent(argument === "default" ? "" : argument) } catch (error) { note(error.message) } }
    return true
  }
  if (name === "/account") {
    const source = argument === "claude-code" ? "claude" : argument || "codex"
    if (!["codex","claude","cursor"].includes(source)) { note("Use /account codex, /account claude or /account cursor"); return true }
    openAccountDialog(source); return true
  }
  if (name === "/login") {
    if (argument === "cursor") { openCodexLoginDialog("cursor"); return true }
    if (argument === "claude" || argument === "claude-code" || argument === "cursor-cli") {
      const source = argument === "cursor-cli" ? "cursor" : "claude"
      const modal = makeDialog("Official " + source + " sign-in handoff")
      const body = document.createElement("pre"); body.textContent = "Loading official command…"; modal.append(body)
      const handoff = await fetch("/api/cli/login?source=" + source, { cache: "no-store" }).then((r) => r.json()).catch(() => null)
      if (!modal.isConnected) return true
      if (!handoff?.command) { body.textContent = "Sign-in handoff unavailable"; return true }
      body.textContent = handoff.warning + "\n\n" + handoff.command + "\n\nCheck afterward: " + handoff.statusCommand
      const copy = document.createElement("button"); copy.textContent = "Copy official sign-in command"
      copy.onclick = async () => { try { await navigator.clipboard.writeText(handoff.command); copy.textContent = "Copied; run in your own terminal" } catch { copy.textContent = "Copy unavailable; select the command above" } }
      modal.append(copy); return true
    }
    if (argument !== "codex") { note("Use /login codex, /login claude or /login cursor"); return true }
    openCodexLoginDialog(); return true
  }
  if (name === "/import") {
    const [word, id, extra] = argument.split(/\s+/)
    const source = word === "codex" ? "codex" : word === "claude" || word === "claude-code" ? "claude"
      : word === "antigravity" || word === "agy" ? "antigravity" : word === "cursor" || word === "cursor-agent" ? "cursor" : word === "codegoblin" || word === "old" ? "codegoblin" : undefined
    if (!source || extra) { note("Use /import codex, claude, antigravity, cursor or codegoblin (0.3) [session-id]; imports are new text-only conversations"); return true }
    await openImportDialog(source, id); return true
  }
  if (name === "/copy" && argument && argument !== "last" && argument !== "all") { note("Use /copy for the whole conversation, or /copy last for the latest answer."); return true }
  if (name === "/copy" && argument !== "last") {
    if (!sessionId) { note("Nothing to copy yet - say something first."); return true }
    const result = await fetch("/api/session/transcript", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: sessionId }) })
      .then(async (r) => ({ ok: r.ok, ...(await r.json()) })).catch(() => ({ ok: false, message: "could not reach the server" }))
    if (!result.ok) { note(result.message); return true }
    try { await navigator.clipboard.writeText(result.text); note("Copied the whole conversation (" + result.text.length.toLocaleString() + " characters). /copy last copies just the latest answer.") }
    catch { note("The browser would not allow clipboard access; /export saves the conversation as a file instead.") }
    return true
  }
  if (name === "/copy") {
    const answers = [...thread.querySelectorAll(".msg.agent, .turn.agent")]
    const text = answers.at(-1)?.querySelector(".body, .content")?.innerText ?? answers.at(-1)?.innerText
    if (!text?.trim()) { note("Nothing to copy yet - no answer in this conversation."); return true }
    try { await navigator.clipboard.writeText(text.trim()); note("Copied the last answer.") }
    catch { note("The browser would not allow clipboard access; select the answer and copy it instead.") }
    return true
  }
  if (name === "/share") {
    if (!sessionId) { note("Nothing to share yet - say something first."); return true }
    void openShareDialog()
    return true
  }
  if (name === "/unshare") {
    if (!sessionId) { note("This conversation is not shared."); return true }
    const result = await fetch("/api/share", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: sessionId }) })
      .then((r) => r.json()).catch(() => ({ message: "Could not reach the server." }))
    note(result.message)
    return true
  }
  if (name === "/fork") {
    if (!sessionId) { note("Nothing to fork yet - say something first."); return true }
    const result = await fetch("/api/session/fork", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: sessionId }) })
      .then(async (r) => ({ ok: r.ok, ...(await r.json()) })).catch(() => ({ ok: false, message: "could not reach the server" }))
    if (!result.ok) { note(result.message); return true }
    await openSession(result.id)
    note("Forked: you are now in " + result.title + ". The original is unchanged; it is still in Sessions.")
    refreshSessions()
    return true
  }
  if (name === "/local" && /^pull\b/.test(argument)) {
    await openLocalPullDialog(argument.split(/\s+/)[1])
    return true
  }
  if (name === "/local") {
    const result = await fetch("/api/local", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ argument, model: currentModel }),
    }).then((r) => r.json()).catch(() => ({ message: "could not reach the server" }))
    note(result.message)
    // A tools or context choice changes how the model is listed.
    if (/^(tools|context)\b/.test(argument)) await loadProviders()
    return true
  }
  if (paletteData.pending?.[name]) { note(paletteData.pending[name]); return true }
  if (name === "/version") { note("CodeGoblin " + (paletteData.version || "0.4.0")); return true }
  if (name === "/upgrade") { note("CodeGoblin " + (paletteData.version || "0.4.0") + " — run `codegoblin upgrade` in your terminal to update (or `codegoblin upgrade next` for previews)."); return true }
  if (name === "/quit") { note("Close this browser tab to exit the Web UI; the local server keeps running."); return true }
  if (name === "/mouse") { note("The browser supports mouse selection and Ctrl+C natively."); return true }

  if (name === "/new" || name === "/clear") {
    currentAgent = ""
    const request = sessionNavigation.cancel()
    updateSessionNavigation()
    showUsage(null)
    sessionId = null
    resumeModelMissing = false
    if (!currentModel) await loadProviders()
    if (!sessionNavigation.current(request)) return true
    emptyState()
    activityReset()
    refreshSessions()
    input.focus()
    return true
  }

  if (name === "/resume" || name === "/sessions" || name === "/continue") {
    if (argument) await openSession(argument)
    else {
      input.value = name + " "
      refreshPalette()
    }
    return true
  }

  if (name === "/voice") {
    // /voice records (or opens setup when the model is not here yet); /voice setup, hold, cancel match the terminal.
    const verb = argument.toLowerCase()
    if (verb === "words") openSettingsDialog("Voice")
    else if (/^(add|forget)\b/.test(verb)) {
      const word = argument.replace(/^\S+\s*/, "").trim()
      const adding = verb.startsWith("add")
      const result = word ? await voiceWords(adding ? { add: word } : { remove: word }) : null
      note(!word ? "/voice add Riemann hypothesis - or Settings, Voice" : result?.words ? (adding ? "Voice input now spells it " + word + "." : "Removed " + word + " from your voice words.") : result?.message || "could not save that")
    } else if (verb === "setup" || verb === "settings") {
      void fetch("/api/voice").then((r) => r.json()).then(openVoiceSetup).catch(() => note("voice input is not available right now"))
    } else if (verb === "cancel") {
      if (voiceRec) cancelVoice()
      else void fetch("/api/voice/cancel", { method: "POST" }).then(() => note("Stopped voice download (if one was running).")).catch(() => {})
    } else if (verb === "hold") {
      void saveSettings({ voiceHold: webSettings.voiceHold === false }).then((r) => {
        if (r) note(r.settings.voiceHold ? "Hold Space to talk: on" : "Hold Space to talk: off - click the microphone or /voice to record")
      })
    } else if (verb === "retry") {
      void retryVoice()
    } else if (verb) {
      note("Use /voice to record, or /voice setup, /voice hold, /voice retry, /voice cancel.")
    } else if (voiceRec) void finishVoice()
    else void startVoice(false)
    return true
  }
  if (name === "/timestamps") {
    const on = document.body.classList.toggle("show-times")
    note(on ? "Showing when each message was written." : "Timestamps hidden.")
    return true
  }
  if (name === "/fold") {
    const on = document.body.classList.toggle("fold-answers")
    for (const open of thread.querySelectorAll(".turn.unfolded")) open.classList.remove("unfolded")
    note(on ? "Answers folded to their first lines - click one to open it, /fold to unfold all." : "Answers shown in full.")
    return true
  }
  if (name === "/timeline") { openTimeline(); return true }
  if (name === "/search") { openSearchDialog(argument); return true }
  if (name === "/jobs") { void openJobsDialog(); return true }
  if (name === "/open") { if (argument) void viewFile(argument.replace(/^@/, "")); else openQuickOpen(); return true }
  // The browser's composer is already a full editor.
  if (name === "/editor") { note("The message box here is already an editor - Shift+Enter adds a line. /editor opens your own editor in the terminal app."); return true }
  if (name === "/terminal") {
    if (!terminalPanel.hidden && argument === "close") closeTerminal()
    else void openTerminal()
    return true
  }
  if (name === "/project" || name === "/worktree" || name === "/branch") {
    const words = argument.split(/\s+/).filter(Boolean)
    if (name === "/project" && argument) { await projectAction("/api/project", { path: argument }); return true }
    if (name === "/branch" && argument) { await projectAction("/api/branch", { name: argument }); return true }
    if (name === "/worktree" && (words[0] === "new" || words[0] === "add") && words[1]) { await projectAction("/api/worktree", { action: "create", name: words[1] }); return true }
    if (name === "/worktree" && words.length && words[0] !== "list") { note("Use /worktree to list them, or /worktree new <name> to make one."); return true }
    // Bare: the panel lists them all, in the sidebar.
    paintPanel("sessions", false)
    syncPanelLayout()
    toggleProjectPanel(true)
    return true
  }
  if (name === "/favourite") {
    // Bare, it lists the models to pick one; with a model, it stars or unstars that one.
    if (!argument) { input.value = "/favourite "; refreshPalette(); return true }
    if (!modelOptions.some((o) => o.value === argument)) { note("unknown model: " + argument + " - /favourite lists them"); return true }
    await toggleFavourite(argument)
    return true
  }
  if (name === "/model") {
    if (!argument) { input.value = "/model "; refreshPalette(); return true }
    const option = modelOptions.find((o) => o.value === argument)
    if (option) {
      if (setModel(argument)) rememberRecent(argument)
      note("switched to " + option.label)
    } else note("unknown model: " + argument)
    return true
  }

  if (name === "/help") {
    openHelpDialog(argument)
    return true
  }

  if (name === "/theme") {
    if (!argument) { input.value = "/theme "; refreshPalette(); return true }
    const known = (paletteData.themes || []).some((t) => t.value === "/theme " + argument)
    if (!known) { note("unknown theme: " + argument + "  (try /theme)"); return true }
    await saveSettings({ theme: argument })
    note("theme: " + argument)
    return true
  }

  if (name === "/thinking") {
    const result = await saveSettings({ thinking: !webSettings.thinking })
    note(result && result.settings.thinking ? "showing the model's reasoning" : "hiding the model's reasoning")
    return true
  }

  if (name === "/effort") {
    // Bare /effort opens this model's own levels to pick from.
    if (!argument) { input.value = "/effort "; refreshPalette(); input.focus(); return true }
    const { option, levels, choices } = effortChoices()
    if (argument !== "auto" && !levels.includes(argument)) {
      note(levels.length
        ? (option?.label || currentModel) + " has no \"" + argument + "\" - its levels are " + levels.join(", ") + ". Nothing was changed."
        : (option?.label || currentModel) + " takes no effort level.")
      return true
    }
    if (!(await saveSettings({ effort: argument }))) return true
    note("effort: " + choices.find(([level]) => level === argument)[1] + " · " + (option?.label || currentModel))
    return true
  }

  if (name === "/rename") {
    if (!argument) { note("usage: /rename a shorter title"); return true }
    if (!sessionId) { note("nothing to rename yet - say something first"); return true }
    await fetch("/api/session", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: sessionId, title: argument }),
    }).catch(() => {})
    note("renamed to " + argument)
    refreshSessions()
    return true
  }

  if (name === "/export") {
    const result = await fetch("/api/export", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, path: argument }),
    }).then((r) => r.json()).catch(() => ({ message: "could not reach the server" }))
    note(result.message)
    return true
  }

  if (name === "/approvals" || name === "/mode") {
    // After this click or keypress has finished, or the click that sent the
    // command would close the menu straight away.
    setTimeout(openModeMenu, 0)
    return true
  }

  if (name === "/boost") {
    if (!argument) {
      setBoost(!boost)
      note(boost ? "boost on - each message asks the model to hand work to subagents" : "boost off")
      return true
    }
    boostOnce = true
    boostTag.hidden = false
    // Sent once this command has finished clearing the composer.
    setTimeout(() => sendText(argument), 0)
    return true
  }

  if (name === "/plan") {
    if (!argument) {
      setPlanning(!planning)
      note(planning ? "planning on - nothing changes until you agree a plan" : "planning off")
      return true
    }
    setPlanning(true)
    // Sent once this command has finished clearing the composer.
    setTimeout(() => sendText(argument), 0)
    return true
  }

  if (name === "/skills") {
    const result = await fetch("/api/skills").then((r) => r.json()).catch(() => null)
    if (!result) { note("could not reach the server"); return true }
    const lines = [
      ...result.commands.map((c) => "/" + c.name + "  command (" + c.scope + ")" + (c.description ? " - " + c.description : "")),
      ...result.skills.map((s) =>
        "/" + s.name + "  skill (" + s.scope + (s.modelInvocable ? "" : ", only you can start it") + (s.userInvocable ? "" : ", only the model can start it") + ")"),
    ]
    note(lines.length
      ? result.skills.length + " skills, " + result.commands.length + " custom commands" + String.fromCharCode(10) + lines.join(String.fromCharCode(10))
      : "no skills or custom commands yet - a skill is a folder with a SKILL.md in ~/.claude/skills")
    return true
  }

  if (name === "/browser") {
    const verb = argument.toLowerCase()
    // Here the browser is the panel beside the conversation; /browser mine still attaches to your own Chrome.
    if (!verb || verb === "on" || verb === "own") { bpOpen(true); return true }
    if (verb === "off") bpHide()
    const mode = verb === "mine" || verb === "off" ? verb : ""
    if (verb !== "status" && !mode) { note("Use /browser, /browser on, /browser mine or /browser off."); return true }
    if (mode && mode !== "off") note("Starting the browser - the first time downloads it…")
    const data = await fetch("/api/browser", mode ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode }) } : { cache: "no-store" }).then((r) => r.json()).catch(() => null)
    note(data?.message || "The browser could not be reached.")
    return true
  }

  if (name === "/mcp") {
    const [verb, server] = argument.split(/\s+/).filter(Boolean)
    if ((verb === "off" || verb === "on") && server) { await setMcpForSession(server, verb === "on"); return true }
    if (verb) { note("Use /mcp to see servers, or /mcp off <server> / /mcp on <server> for this conversation."); return true }
    await openMcpDialog()
    return true
  }

  if (name === "/usage" || name === "/balance") {
    const provider = name === "/balance" && argument ? argument : currentModel.split("/")[0]
    const modal = makeDialog(name === "/usage" ? "Usage and provider balance" : "Provider balance")
    if (name === "/usage") {
      const session = document.createElement("p")
      session.textContent = document.getElementById("usage-readout").textContent + "\nContext is estimated. Session cost is not a provider bill. Subscription snapshots: /account codex, /account claude, /account cursor (dashboard)."
      modal.appendChild(session)
    }
    const status = document.createElement("pre"); status.style.whiteSpace = "pre-wrap"; status.textContent = "Checking " + provider + "…"; modal.appendChild(status)
    const refresh = document.createElement("button"); refresh.textContent = "Refresh balance"; modal.appendChild(refresh)
    const update = async () => {
      refresh.disabled = true
      status.textContent = "Checking " + provider + "…"
      const data = await fetch("/api/balance?provider=" + encodeURIComponent(provider), { cache: "no-store" }).then((response) => response.json()).catch(() => null)
      if (!modal.isConnected) return
      status.textContent = data?.rows ? data.rows.map(([label, value]) => label + ": " + value).join("\n") : (data?.message || "Balance unavailable; try again")
      refresh.disabled = false
    }
    refresh.addEventListener("click", () => { void update() })
    void update()
    return true
  }
  if (name === "/status") {
    const model = modelOptions.find((o) => o.value === currentModel)
    note([
      "model     " + (model ? model.label : currentModel),
      ...(model?.connectionHint ? ["CLI       " + model.connectionHint] : []),
      "session   " + (sessionId || "not started yet"),
      "agent     " + (currentAgent || "default"),
      "theme     " + webSettings.theme,
      "thinking  " + (webSettings.thinking ? "shown" : "hidden"),
      "checkpoints  " + (paletteData.checkpoint > 0 ? "ask every " + paletteData.checkpoint + " tool calls" : "off"),
      "files     " + ((paletteData.files || []).length + " known to the @ picker"),
      "usage stats  " + (webSettings.usageStats === false ? "off - turned off in settings" : paletteData.usageStats || "unknown"),
    ].join(String.fromCharCode(10)))
    return true
  }

  if (name === "/settings" || name === "/set") {
    if (!argument) { openSettingsDialog(); return true }
    const NEWLINE = String.fromCharCode(10)
    const [id, ...rest] = argument.split(/\s+/).filter(Boolean)
    // Only what the model on the picker takes. This used to be every setting
    // for every generator, whatever was selected.
    const options = modelSettings()
    const model = modelOptions.find((option) => option.value === currentModel)
    const modelName = model ? model.label : currentModel
    if (!options.length) {
      note(
        model && model.kind === "text"
          ? modelName + " is a chat model, so it has no generation settings - pick an image, video, voice or 3D model"
          : "nothing on " + modelName + "'s request can be changed from here",
      )
      return true
    }
    if (!id) {
      note(modelName + NEWLINE + options.map((o) => "  " + o.id.padEnd(20) + mediaLabel(o, mediaValue(o.id))).join(NEWLINE))
      return true
    }
    const option = options.find((o) => o.id === id)
    if (!option) {
      note(modelName + " does not take " + id + NEWLINE +
        options.map((o) => "  " + o.id.padEnd(20) + o.about).join(NEWLINE))
      return true
    }
    const value = rest.join(" ").trim() || "default"
    const result = await fetch("/api/media-settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ option: option.id, value, model: currentModel }),
    }).then((r) => r.json()).catch(() => null)
    if (!result || !result.ok) {
      note((result && result.message) || "could not save that")
      return true
    }
    paletteData.media = result.settings
    note(option.label + ": " + mediaLabel(option, value))
    return true
  }
  if (MEDIA_COMMANDS.includes(name)) {
    const kind = name.slice(1) === "model3d" ? "model3d" : name.slice(1)
    if (!argument) {
      // Not in the command list (you pick a model and type), so the usage is written here.
      note("usage: " + MEDIA_USAGE[name])
      return true
    }
    turn("user", text)
    setBusy(true)
    const result = await fetch("/api/media", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, line: text, model: currentModel, sessionId }),
    }).then((r) => r.json()).catch(() => ({ ok: false, message: "could not reach the server" }))
    setBusy(false)
    showMedia(kind, result)
    keptMedia(result)
    return true
  }

  if (name === "/connect") {
    if (argument === "cursor") { note("Use /login cursor for SDK user-plan sign-in, or /connect cursor-api for an existing key"); return true }
    if (argument) { connectForm(argument); return true }
    // Bare /connect opens the list to pick from, as /model and /theme do;
    // each row says whether that provider is already connected.
    input.value = "/connect "
    refreshPalette()
    input.focus()
    return true
  }

  if (name === "/disconnect") {
    if (argument === "cursor") { note("Revoke the SDK user-plan key in Cursor's account dashboard. /disconnect cursor-api only removes a CG-stored API key, not SDK/CLI sign-in."); return true }
    if (!argument) {
      const stored = (paletteData.connectable || []).filter((entry) => entry.connected)
      note(
        stored.length
          ? "which key? " + stored.map((entry) => entry.id).join(", ")
          : "no stored keys to remove",
      )
      return true
    }
    const result = await fetch("/api/connect?provider=" + encodeURIComponent(argument), { method: "DELETE" })
      .then((r) => r.json())
      .catch(() => ({ message: "could not reach the server" }))
    await Promise.all([loadCommands(), loadProviders()])
    note(result.message)
    return true
  }

  if (name === "/memory") {
    const result = await fetch("/api/memory", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ argument, sessionId }),
    }).then((r) => r.json()).catch(() => ({ message: "could not reach the server" }))
    note(result.message)
    return true
  }

  if (name === "/undo" || name === "/redo") {
    const result = await fetch("/api/undo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, direction: name.slice(1) }),
    }).then((r) => r.json()).catch(() => ({ message: "could not reach the server" }))
    note(result.message)
    refreshSessions()
    return true
  }

  // The older part of the conversation summarised now by its own model, so each step after sends far less. Held
  // like an answer (busy, Stop reaches it, what is typed meanwhile waits) - a long conversation takes a while.
  if (name === "/compact") {
    if (!sessionId) { note("Nothing to compact yet - send a message first."); return true }
    const id = sessionId
    const row = note("Compacting - the model is summarising the older part of this conversation…")
    setBusy(true)
    const result = await fetch("/api/compact", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId: id }),
    }).then((r) => r.json()).catch(() => ({ ok: false, message: "Could not reach the CG-Next server; history unchanged." }))
    row.remove()
    if (sessionId === id && result.ok) showUsage(result)
    note(result.message || (result.ok ? "Compacted." : "Could not compact; history unchanged."))
    setBusy(false)
    return true
  }

  if (name === "/diff") {
    const selected = sessionId
    const data = await fetch("/api/diff?sessionId=" + encodeURIComponent(selected || "")).then((response) => response.ok ? response.json() : null).catch(() => null)
    if (!data) { note("Could not load the conversation diff."); return true }
    if (sessionId !== selected) return true
    const modal = makeDialog("Conversation changes")
    const summary = document.createElement("p"); summary.textContent = data.message; modal.appendChild(summary)
    for (const file of data.files) {
      const section = document.createElement("details"); section.open = true
      const heading = document.createElement("summary")
      heading.textContent = file.path + " · " + file.status + " · +" + file.added + " −" + file.removed
      section.appendChild(heading)
      if (file.truncated) {
        const warning = document.createElement("p"); warning.textContent = "This file is too large for a full line-by-line diff."; section.appendChild(warning)
      }
      for (const hunk of file.hunks) {
        const header = document.createElement("pre"); header.className = "diff-hunk"
        header.textContent = `@@ -${hunk.beforeStart},${hunk.beforeCount} +${hunk.afterStart},${hunk.afterCount} @@`
        section.appendChild(header)
        for (const line of hunk.lines) {
          const row = document.createElement("pre"); row.className = "diff-line diff-" + line.kind
          row.textContent = String(line.before ?? "").padStart(5) + " " + String(line.after ?? "").padStart(5) + " " + (line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " ") + line.text
          section.appendChild(row)
        }
      }
      modal.appendChild(section)
    }
    return true
  }

  // A custom command or a skill is a message, so it goes to the model.
  if ((paletteData.commands || []).some((c) => c.invocation && c.value === name)) return false

  if (name.startsWith("/")) {
    note("unknown command: " + name)
    // Back in the composer to be fixed, rather than gone with the note.
    if (!input.value) { input.value = text; updateSendButton() }
    return true
  }

  return false
}

/** A short system line in the thread, styled like a tool row. */
/** The fork's line under a finished answer: how long it worked, and on what. Mirrors sessions.workedFor. */
function workedLine(ms) {
  const stick = atBottom()
  const seconds = Math.round(ms / 1000)
  const took = ms < 10000 ? (Math.max(0, ms) / 1000).toFixed(1) + "s"
    : seconds < 60 ? seconds + "s"
    : seconds < 3600 ? Math.floor(seconds / 60) + "m " + String(seconds % 60).padStart(2, "0") + "s"
    : Math.floor(seconds / 3600) + "h " + String(Math.floor(seconds / 60) % 60).padStart(2, "0") + "m"
  const model = modelOptions.find((o) => o.value === currentModel)
  const row = document.createElement("div")
  row.className = "worked"
  row.textContent = "▣ worked for " + took + (model ? " · " + model.label.replace(/ \(reasoning\)$/, "") : "")
  thread.appendChild(row)
  if (stick) scrollDown()
}

function note(text) {
  const stick = !busy || atBottom()
  if (thread.querySelector(".empty-hint")) thread.innerHTML = ""
  const row = document.createElement("div")
  row.className = "tool done note"
  row.innerHTML = "<span class=\"spin\">ℹ</span>"
  const body = document.createElement("span")
  body.className = "tname"
  body.style.whiteSpace = "pre-wrap"
  body.textContent = text
  row.appendChild(body)
  thread.appendChild(row)
  if (stick) scrollDown()
  return row
}

/** Only an explicit abort is a user stop; losing the server is not cancellation. */
function chatFailure(aborted, started) {
  if (aborted) return { message: "_stopped_", recover: false }
  if (started) return {
    message: "**Connection interrupted.** The answer may be incomplete. Check that the CG-Next server is running and use /resume before continuing; tools may already have run. Nothing was automatically retried.",
    recover: false,
  }
  return {
    message: "**Could not reach the CG-Next server.** Check that it is running, then review /resume before sending again; tools may have run if only the response was lost. Nothing was automatically retried.",
    recover: true,
  }
}

/** Keep both drafts when someone has already started typing the next message. */
function recoverChatDraft(text, images, reply) {
  if (!input.value.trim() && !attachments.length) {
    input.value = text
    attachments = images
    renderAttached()
    refreshPalette()
    return
  }
  const button = document.createElement("button")
  button.type = "button"
  button.className = "pallow"
  button.textContent = "Restore unsent message"
  let showingFailed = false
  button.onclick = () => {
    const currentText = input.value
    const currentImages = attachments
    input.value = text
    attachments = images
    text = currentText
    images = currentImages
    showingFailed = !showingFailed
    button.textContent = showingFailed ? "Restore newer draft" : "Restore unsent message"
    renderAttached()
    refreshPalette()
    input.focus()
  }
  reply.appendChild(button)
}

async function submit() {
  // A message from the person starts the count of automatic follow-ups again.
  if (!jobWaking) jobWakes = 0
  // Sent by the page for a background job that ended, not typed by the person: kept and drawn as a notice.
  const automatic = jobWaking ? jobWakeShown || "a background job ended - the model was told, so it can carry on" : ""
  jobWaking = false
  jobWakeShown = ""
  const text = input.value.trim().replace(/^\/[^\s]+/, (name) => paletteData.aliases?.[name] || name)
  if (!text && !attachments.length) return
  if (sessionNavigation.pending() && !/^\/(?:clear|new|resume|sessions|continue)(?:\s|$)/.test(text)) {
    note("Conversation is still loading; your draft and attachments are kept. Wait, or choose New session before sending.")
    return
  }
  if (!modelOptions.length && !text.startsWith("/")) {
    note(modelCatalogState === "loading" ? "Models are still loading; your draft is kept. Try Enter again when the model name appears." : "Could not load models; your draft is kept. Reload the page to retry.")
    return
  }
  if (!busy && !/^!\s*\S/.test(text) && (!text.startsWith("/") || startsWithPath(text)) && await asksForKey(text)) return
  // The model is waiting on its question: a message sent now is the reply, so Enter sends it now rather than queue
  // it behind the question - where it waited until the question was dismissed and the model had gone on without it.
  if (busy && sessionId && openQuestion() && !/^[/!]/.test(text)) return void steerNow()
  // Only once it is really going: a draft kept in the box because it could not be sent is not history yet.
  if (!automatic) rememberSent(text)
  noteCommands(text)
  if (busy) {
    input.value = ""
    paletteItems = []
    renderPalette()
    // Looking at things runs at once; whatever changes the conversation waits its turn.
    if (/^\/(?:approvals|mode|help|status|usage|balance|account|settings|theme|thinking|effort|jobs|timeline|search|fold|timestamps|version|upgrade|update)(?:\s|$)/.test(text)) {
      await runCommand(text)
      return
    }
    const queuedImages = attachments
    attachments = []
    renderAttached()
    deferUntilIdle(async () => {
      // Keep any new unsent draft in the composer after submitting the queued turn.
      const draft = input.value
      const draftImages = attachments
      attachments = queuedImages
      const sent = sendText(text)
      if (!text.startsWith("/") || draft || draftImages.length) {
        input.value = draft
        attachments = draftImages
        renderAttached()
        refreshPalette()
      }
      await sent
    }, text || pictureLabel(queuedImages), { text, images: queuedImages })
    return
  }

  // Commands never reach the model. A message that starts with a path ("/src/app.ts is broken") is not one;
  // the server still runs a custom command from a subfolder ("/frontend/component").
  if (text.startsWith("/") && !startsWithPath(text)) {
    input.value = ""
    paletteItems = []
    renderPalette()
    if (await runCommand(text)) { setBusy(false); return }
  }
  // `!command` runs it on this machine as you, no model involved; the output
  // joins the conversation so the next prompt can refer to it.
  if (/^!\s*\S/.test(text)) {
    input.value = ""
    paletteItems = []
    renderPalette()
    const row = typedRow("! " + text.replace(/^!\s*/, ""), false)
    setBusy(true)
    const result = await fetch("/api/shell", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, sessionId, provider: currentModel }),
    }).then(async (r) => ({ ok: r.ok, ...(await r.json()) })).catch(() => ({ ok: false, error: "could not reach the server" }))
    setBusy(false)
    if (!result.ok) {
      row.remove()
      if (!input.value) input.value = text
      note(result.error + " - your command is back in the composer.")
      updateSendButton()
      return
    }
    sessionId = result.sessionId
    typedRow(result.display, !result.refused, row)
    if (result.refused) note("Not run: a deny rule in codegoblin.jsonc blocks that command.")
    refreshSessions()
    return
  }

  // A generation model has no conversation to join, so a plain prompt is a
  // generation request. Picking one and typing is the whole interaction.
  const selected = modelOptions.find((option) => option.value === currentModel)
  if (!selected) {
    input.value = text
    note("Choose an available model before sending; your draft is still here.")
    refreshPalette()
    return
  }
  input.value = ""
  if (selected && selected.kind && selected.kind !== "text") {
    turn("user", text)
    setBusy(true)
    const generated = await fetch("/api/media", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: selected.kind, line: text, model: currentModel, sessionId }),
    }).then((r) => r.json()).catch(() => ({ ok: false, message: "could not reach the server" }))
    setBusy(false)
    showMedia(selected.kind, generated)
    keptMedia(generated)
    return
  }

  setBusy(true)
  // Taken now, so removing one mid-flight cannot change what was sent.
  const sending = attachments
  const sendingPastes = pastes.filter((paste) => text.includes(paste.token))
  pastes = []
  attachments = []
  renderAttached()
  const userRow = automatic ? note(automatic) : turn("user", text, sending)

  const request = new AbortController()
  controller = request
  const turnStarted = Date.now()

  // The model a message was sent to is the one the app opens on next time.
  if (currentModel && currentModel !== lastSentModel) { lastSentModel = currentModel; rememberRecent(currentModel) }
  let response
  try {
    response = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, sessionId, provider: currentModel, agent: currentAgent, images: sending.filter((each) => each.dataUrl), files: sending.filter((each) => each.text !== undefined), mode: currentMode, planning, boost: boost || boostOnce, pastes: sendingPastes, ...(automatic ? { automatic: true } : {}) }),
      signal: request.signal,
    })
  } catch {
    const failure = chatFailure(request.signal.aborted || stopRequested, false)
    const reply = turn("agent", failure.message)
    if (failure.recover) recoverChatDraft(text, sending, reply)
    stopRequested = false
    controller = null
    setBusy(false)
    return
  }

  if (!response.ok || !response.body) {
    const err = await response.json().catch(() => ({}))
    // An answer this page had lost track of is still running in this conversation (its live view broke, or it was
    // started elsewhere). The message waits for it, as one typed during it does, and the page follows it - with Stop -
    // rather than say "still running" to every message after.
    // A job's notice is not the person's message to queue: the answer that is running hears of the job at its next step.
    if (response.status === 409 && automatic) { userRow?.remove(); controller = null; setBusy(false); return }
    if (response.status === 409 && err.running && sessionId && !request.signal.aborted && !stopRequested) {
      userRow?.closest(".turn")?.remove()
      controller = null
      const message = { text, images: sending, pastes: sendingPastes }
      deferredFront = true
      deferUntilIdle(sendOwn(message), shortLabel(text || pictureLabel(sending)), message)
      deferredFront = false
      await followTurn(sessionId, true)
      return
    }
    const reply = turn("agent", err.error || "request failed")
    if (!request.signal.aborted && !stopRequested) recoverChatDraft(text, sending, reply)
    stopRequested = false
    controller = null
    setBusy(false)
    return
  }

  await readTurn(response, request, turnStarted)
}

// The answer this page is reading now (its AbortController), while readTurn runs.
let reading = null
/**
 * Stops watching the running answer without stopping it, to look at another conversation: the server works on, the
 * list marks it working, and opening it again follows it. False when this page has to stay - messages wait here for
 * the answer's end and would go to the wrong conversation, or what runs is not an answer (a picture, /compact).
 */
const canLeaveAnswer = () => Boolean(busy && reading && sessionId && !stopRequested && !deferredActions.length && !steering.size && !steersOnTheWay)
function leaveAnswer() {
  if (!canLeaveAnswer()) return false
  const left = sessionId
  reading.left = true
  reading.abort()
  reading = null
  controller = null
  setBusy(false)
  endedHereAt = 0
  runningElsewhere.add(left)
  paintSessionStates()
  return true
}

/** The live events of the answer running in a conversation, or null when none is running there. */
async function followStream(id, signal) {
  const response = await fetch("/api/follow?session=" + encodeURIComponent(id), { cache: "no-store", signal }).catch(() => null)
  if (!response?.ok || !response.body || !(response.headers.get("content-type") || "").startsWith("text/event-stream")) return null
  return response
}

/**
 * Follows an answer running in this conversation that this page is not reading: opened while it ran (a reload, the
 * other window's), or refused a message because of it. It gets the working state and Stop, as if started here.
 * `held`: the page is already busy for it (submit). Says whether there was one to follow.
 */
async function followTurn(id, held = false) {
  if ((busy && !held) || !id) return false
  const request = new AbortController()
  const response = await followStream(id, request.signal)
  if (!response || sessionId !== id) {
    // None after all (it ended as the message arrived): a moment for the server to let go of it, then what waits goes.
    if (held) { await new Promise((resolve) => setTimeout(resolve, 400)); setBusy(false) }
    return false
  }
  if (!held) setBusy(true)
  controller = request
  note("An answer is still running in this conversation - following it. Stop works as usual; what it did before shows when it ends.")
  await readTurn(response, request, Date.now(), true)
  return true
}

/** The saved conversation drawn again, as opening it does (after following an answer from partway through). */
async function redrawSaved(id) {
  const data = await fetch("/api/session?id=" + encodeURIComponent(id), { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null)
  if (!data?.session || sessionId !== id) return
  drawSavedMessages(data)
  if (data.context || data.session.spend) showUsage({ spend: data.session.spend, context: data.context })
}

/**
 * Reads one answer's events as they come and draws them: the answer this page asked for (submit), or one it follows
 * (followTurn) - opened while it ran, or after this page lost its own stream of it.
 * `followed`: this page did not see the start, so what it draws is partial; the saved conversation is drawn again
 * when it ends.
 */
async function readTurn(response, request, turnStarted, followed = false) {
  reading = request
  let body = null
  let raw = ""
  // An answer is drawn at most once a frame, four times a second once it is long. Re-rendering the whole
  // answer as markdown on every piece that arrived made a long one cost time growing with its square: a
  // 300 KB answer kept the page busy for over twenty seconds. The pending draw keeps its own element, so an
  // answer that ends while one is waiting is still drawn in full.
  let drawing = null
  let drawTimer = 0
  const drawNow = () => {
    clearTimeout(drawTimer); drawTimer = 0
    if (!drawing) return
    const { el, text } = drawing
    drawing = null
    const stick = atBottom()
    el.innerHTML = markdown(text)
    if (stick) scrollDown()
  }
  const drawSoon = (el, text) => {
    if (drawing && drawing.el !== el) drawNow()
    drawing = { el, text }
    if (!drawTimer) drawTimer = setTimeout(drawNow, text.length > 50000 ? 250 : 16)
  }
  let thinking = null
  let thinkingRaw = ""
  // This step's reasoning box, kept once the answer starts: a sliver of
  // reasoning in the middle of an answer joins it instead of opening a new
  // box under the answer.
  let stepThinking = null
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let finished = false
  let interrupted = false
  /** A note about the provider (busy, or silent) is showing. */
  let providerNote = false

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split("\n\n")
      buffer = parts.pop() || ""

      for (const part of parts) {
        const line = part.trim()
        if (!line.startsWith("data:")) continue
        let event
        try { event = JSON.parse(line.slice(5).trim()) } catch { continue }
        try {

        if (event.type === "session") {
          // A conversation just begun is in the list at once (the server saves it as its answer starts), with the
          // working mark on it, rather than appearing only when the answer is done.
          if (sessionId !== event.id) setTimeout(refreshSessions, 400)
          sessionId = event.id
          currentAgent = event.agent || ""
          if (event.model && event.model !== currentModel) setModel(event.model)
        }
        if (event.type === "stopped") stopRequested = true
        // Silence from the provider, said as that: a spinner alone looks the same whether a model is thinking
        // or the provider has stopped answering. Anything that arrives takes the note away.
        if (event.type === "quiet") {
          if (hint) hint.textContent = event.endless
            ? "no output from the local model for " + Math.round(event.ms / 1000) + "s - reading a long prompt on the CPU can take minutes. Stop ends it"
            : "no reply from the provider for " + Math.round(event.ms / 1000) + "s - it may be busy, or thinking without showing it. Stop ends it; it is given up on after 5 minutes"
          providerNote = true
          continue
        }
        if (providerNote && event.type !== "retry") { if (hint) hint.textContent = ""; providerNote = false }
        if (event.type === "thinking") {
          const stick = atBottom()
          if (!thinking && body && stepThinking) thinking = stepThinking
          if (!thinking) {
            thinkingRaw = ""
            thinking = thinkingBlock()
            // Reasoning that only starts once the answer has still goes above it.
            const answer = body && body.closest(".turn")
            if (answer) thread.insertBefore(thinking.parentElement, answer)
          }
          stepThinking = thinking
          if (thinking.parentElement) thinking.parentElement.dataset.last = String(Date.now())
          thinkingRaw += event.delta
          thinking.textContent = thinkingRaw
          if (stick) scrollDown()
        }
        if (event.type === "text") {
          const stick = atBottom()
          // A new answer ends the reasoning that led to it.
          thinking = null
          if (!body) { raw = ""; body = turn("agent", "") }
          raw += event.delta
          drawSoon(body, raw)
          if (stick) scrollDown()
        }
        if (event.type === "subagent_start") {
          body = null
          note(event.agent + " subagent started: " + event.description)
          runningTools.push(event.agent + " subagent")
          renderActivity()
        }
        if (event.type === "subagent_event") {
          const inner = event.event
          const id = event.task + ":" + inner.id
          if (inner.type === "tool_start") {
            toolChip(event.agent + " > " + inner.name, inner.args, id)
            toolArgsByCall.set(id, inner.args)
          }
          if (inner.type === "tool_denied") {
            deniedCalls.add(id)
            const chip = chipFor(id)
            if (chip) {
              chip.classList.remove("running")
              chip.classList.add("failed")
              chip.querySelector(".spin").textContent = "✗"
              const why = document.createElement("span")
              why.className = "tdenied"
              why.textContent = inner.label || "refused"
              chip.appendChild(why)
            }
          }
          if (inner.type === "tool_end" && !deniedCalls.has(id)) {
            const chip = chipFor(id)
            if (chip) {
              const failed = String(inner.result || "").startsWith("error:")
              chip.classList.remove("running")
              chip.classList.add(failed ? "failed" : "done")
              chip.querySelector(".spin").textContent = failed ? "✗" : "✓"
            }
            if (!/^(error|stopped|refused|not run)/i.test(inner.result || "")) noteChange(inner.name, toolArgsByCall.get(id), inner.result)
          }
          if (inner.type === "tool_end") toolArgsByCall.delete(id)
        }
        if (event.type === "subagent_end") {
          runningTools = runningTools.filter((name) => name !== event.agent + " subagent")
          const first = String(event.result || "").split(String.fromCharCode(10)).find((line) => line.trim()) || ""
          note(event.agent + " subagent " + (event.status === "done" ? "finished" : event.status) + ": " + first.slice(0, 160))
          renderActivity()
        }
        // The model carries on with what its subagents found, as a new answer.
        if (event.type === "subagents_collected") { foldThinking(stepThinking); body = null; thinking = null; stepThinking = null }
        // What was sent now, shown where the model took it; its answer goes under it.
        if (event.type === "interjected") {
          foldThinking(stepThinking); body = null; thinking = null; stepThinking = null
          ;(event.ids || []).forEach((id, index) => {
            const sent = steering.get(id)
            if (!steering.delete(id)) takenEarly.add(id)
            turn("user", sent?.text ?? String(event.shown?.[index] ?? ""), sent?.images)
          })
          renderQueued()
        }
        if (event.type === "tool_start") {
          // The model is using the browser beside the conversation: its cursor is drawn there (bpAgentDriving).
          if (/^mcp__browser__/.test(event.name) || event.name === "open_browser") bpAgentDriving(true)
          foldThinking(stepThinking)
          body = null
          thinking = null
          stepThinking = null
          toolStarted(toolChip(event.name, event.asked || event.args, event.id), event.args)
          toolArgsByCall.set(event.id, event.args)
          runningTools.push(event.name)
          renderActivity()
          bpFollowTool(event.name)
        }
        if (event.type === "tool_output") { toolPrinted(event.id, event.text); continue }
        if (event.type === "attached") note("attached " + event.files.join(", "))
        if (event.type === "usage") showUsage(event)
        if (event.type === "plan") { planItems = event.todos; renderActivity() }
        // Sent again to a page that starts following: a card it already shows is not drawn twice.
        if (event.type === "permission" && !cardFor(event.id)) { body = null; permissionPrompt(event) }
        if (event.type === "question" && !cardFor(event.id)) { body = null; questionPrompt(event); void answerWithQueued() }
        // Answered in another window.
        if (event.type === "permission_answered") {
          const box = cardFor(event.id)
          if (box?.dataset.permissionState === "pending") resolvePermission(box, ANSWERED[event.decision] || "rejected")
        }
        // Answered by a message sent to the model while it waited (steerMessage): the card says so and closes.
        if (event.type === "question_resolved") questionAnsweredInChat(event.id)
        if (event.type === "permission_resolved") {
          const box = [...thread.querySelectorAll(".permission")].find((box) => box.dataset.permission === event.id)
          if (box) resolvePermission(box, event.allowed ? "Allowed by the new approval mode" : "Blocked by current policy")
        }
        if (event.type === "tool_denied") {
          deniedCalls.add(event.id)
          const chip = chipFor(event.id)
          if (chip) {
            chip.classList.remove("running")
            chip.classList.add("failed")
            chip.querySelector(".spin").textContent = "✗"
            popMark(chip)
            // Whose decision it was. Without it, a command a rule stopped looked
            // like one you had turned down.
            const why = document.createElement("span")
            why.className = "tdenied"
            why.textContent = event.label || "refused"
            chip.appendChild(why)
          }
        }
        if (event.type === "tool_end") {
          runningTools = runningTools.filter((n) => n !== event.name)
          const denied = deniedCalls.has(event.id)
          const ok = !denied && !/^(error|stopped|refused|not run)/i.test(event.result || "")
          feedItems.push({ label: event.name, ok })
          // A refused write changed nothing, so there is nothing to note.
          if (ok) noteChange(event.name, toolArgsByCall.get(event.id), event.result)
          toolArgsByCall.delete(event.id)
          if (event.name === "shell" || event.name === "job_output" || event.name === "job_stop") void refreshJobs()
          renderActivity()
        }
        if (event.type === "tool_end") {
          const chip = chipFor(event.id)
          // A refused call was marked when it was refused. Its tool_end carries
          // the refusal text, which does not start with "error:" - so this used
          // to turn a blocked command into a green tick.
          if (chip && !deniedCalls.has(event.id)) {
            chip.classList.remove("running")
            chip.classList.add(event.result.startsWith("error:") ? "failed" : "done")
            chip.querySelector(".spin").textContent = event.result.startsWith("error:") ? "\u2717" : "\u2713"
            popMark(chip)
          }
          if (chip && chip.dataset.call === event.id) toolFinished(chip, event.result)
        }
        if (event.type === "retry") {
          const hintEl = document.getElementById("hint")
          if (hintEl) hintEl.textContent = (event.reason === "no connection" ? "the provider could not be reached" : event.reason === "no reply" ? "the provider never answered" : "the provider is busy (" + event.reason + ")") + " - trying again in " + Math.round(event.waitMs / 1000) + "s (" + event.attempt + " of " + event.of + ")"
          providerNote = true
          continue
        }
        if (event.type === "compacted") {
          const stick = atBottom()
          const noteEl = document.createElement("div")
          noteEl.className = "tool done"
          noteEl.innerHTML = "<span class=\"spin\">✓</span><span class=\"tname\">compacted</span>"
          noteEl.append(" " + event.before + " → " + event.after + " messages")
          thread.appendChild(noteEl)
          if (stick) scrollDown()
        }
        // CG-Next's own llama-server loading the picked model: a row that spins
        // while it loads and ticks when it is ready, so a cold start is not silence.
        if (event.type === "runtime") {
          const stick = atBottom()
          let row = thread.querySelector(".tool.runtime-load.running")
          if (!row) {
            row = toolChip("local model", "")
            row.classList.add("runtime-load")
          }
          row.querySelector(".targs").textContent = event.state === "loading"
            ? "loading " + event.model + " into llama.cpp…"
            : event.model + " loaded in " + ((event.ms || 0) / 1000).toFixed(1) + " s " + (event.gpu ? "on the GPU" : "on the CPU")
          if (event.state === "ready") { row.classList.remove("running"); row.classList.add("done"); row.querySelector(".spin").textContent = "✓" }
          if (stick) scrollDown()
        }
        // The loop ran out of turns with the model still working, so the
        // answer above is unfinished. Saying so beats letting it read as done.
        if (event.type === "limit") {
          note("stopped after " + event.turns + " tool turns - the answer may be unfinished. Ask it to continue.")
        }
        if (event.type === "output_limit") note("The model reached its output-token limit. The answer is unfinished; ask it to continue or increase the server's output budget.")
        if (event.type === "checkpoint") note("paused at the autonomy checkpoint (" + (event.spent !== undefined ? "$" + event.spent.toFixed(2) + " spent on this prompt" : event.toolCalls + " tool calls") + ") - " + (event.stopped ? "stopped; ask it to continue." : "continuing."))
        if (event.type === "error") { finished = true; turn("agent", "**Error:** " + event.message) }
        if (event.type === "saved") {
          finished = true
          // The conversation was carried on in another window too, so what is here was saved as a copy: the
          // next message goes to the copy, not to the other window's version.
          if (event.copiedFrom && event.id) {
            sessionId = event.id
            note("This conversation was also carried on in another window. Both are kept: what is here is saved as \"" + (event.title || "a copy") + "\", and the other window's stays as it was.")
          }
          workedLine(Date.now() - turnStarted)
          refreshSessions()
          void refreshFiles(true)
          boostOnce = false
          boostTag.hidden = !boost
          // A planned answer ends with the choice of what happens next.
          if (planning && raw.trim()) planPrompt()
        }
        } catch (error) {
          // One event that failed to draw is that event lost, not the answer: this ended the read, said "Connection
          // interrupted" and left the page idle while the server went on working - no Stop, and every message sent
          // after refused as "an answer is still running".
          console.error("CG-Next: could not draw a " + (event?.type ?? "") + " event", error)
        }
      }
    }
  } catch {
    interrupted = true
  }
  // Another conversation is open now (leaveAnswer): nothing of this one is drawn into it.
  if (request.left) { clearTimeout(drawTimer); return }

  // The stream broke but the answer may well be running still: the server works on whether or not a page watches.
  // Followed again, it keeps its Stop and what is sent meanwhile waits for it, instead of an idle page whose every
  // message was refused as "an answer is still running".
  let again = null
  if (!stopRequested && !request.signal.aborted && (interrupted || !finished)) {
    again = sessionId ? await followStream(sessionId) : null
    if (request.left) { void again?.body?.cancel().catch(() => {}); return }
    if (!again) turn("agent", chatFailure(false, true).message)
  }
  drawNow()
  foldThinking(stepThinking)
  if (again) {
    note("Lost the live view of this answer while it kept running - following it again. What it did meanwhile shows when it ends.")
    const next = new AbortController()
    controller = next
    await readTurn(again, next, turnStarted, true)
    return
  }
  // Followed from partway through: the saved conversation is drawn again, whole, now that it has ended.
  if (followed && sessionId) {
    stopRequested = false
    await redrawSaved(sessionId)
    if (request.left) return
    refreshSessions()
  }
  // The server can close the stream before the abort lands, so the read loop
  // ends quietly and a stopped answer used to look finished.
  else if (stopRequested) {
    turn("agent", "_stopped_")
    // A stopped turn never sends "saved", but the server still stores the
    // conversation as its loop unwinds; without this it stayed missing from
    // Sessions until a reload. The second look covers a save that lands late.
    refreshSessions()
    setTimeout(refreshSessions, 1000)
  }

  drawNow()
  foldThinking(stepThinking)
  stopRequested = false
  reading = null
  setBusy(false)
  controller = null
}

// Send turns into Stop while an answer runs, so the second click of a double click on Send stopped the answer
// the first had just asked for. A click that soon after sending is the same press, not a Stop.
sendBtn.onclick = (event) => {
  // While recording, the box holds words still being heard: Send finishes the recording, as Enter does, rather than
  // sending half a sentence while the rest keeps arriving. (While the final words are on their way it waits.)
  if (voiceRec) return void finishVoice()
  if (voiceBusy) return
  if (!busy) return void submit()
  if (input.value.trim() || attachments.length) return void steerNow()
  // The second click of a double click on Send - or on Send now, after which the box is empty and this is Stop
  // again - is the same press.
  if (event.detail > 1 || Date.now() - Math.max(busySince, sentNowAt) < 500) return
  void stopTurn()
}

/**
 * Sends what is in the box to the answer that is running: the model reads it at its next step and carries on - it
 * is not stopped, as Ctrl+S used to stop it (Antigravity, Claude and Codex send it in; Shawn asked for the same).
 * A command, a !shell line, pictures with no words, or no answer running any more go the ordinary way (submit).
 */
async function steerNow() {
  const text = input.value.trim()
  // A picture with no words is sent in too: a screenshot on its own is often the whole message.
  if (!busy || !sessionId || (!text && !attachments.length) || /^[/!]/.test(text)) return void submit()
  sentNowAt = Date.now()
  const sending = attachments
  const sendingPastes = pastes.filter((paste) => text.includes(paste.token))
  input.value = ""
  attachments = []
  renderAttached()
  paletteItems = []
  renderPalette()
  updateSendButton()
  rememberSent(text)
  await steerMessage({ text, images: sending, pastes: sendingPastes })
}

/** A queued message sent in now instead (its row's Send now): the model reads it at its next step. */
function sendQueuedNow(action) {
  const at = deferredActions.indexOf(action)
  if (at === -1 || !action.message) return
  deferredActions.splice(at, 1)
  renderQueued()
  if (!busy) { deferredActions.unshift(action); void drainDeferred(); return }
  void steerMessage(action.message)
}

/** Sends a message to the running answer; one that arrives after the answer ended goes as a message of its own, next. */
async function steerMessage(message) {
  sentNowAt = Date.now()
  const text = message.text || ""
  const sending = message.images || []
  const sendingPastes = message.pastes || []
  steersOnTheWay++
  const answer = await fetch("/api/steer", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId, text, images: sending.filter((each) => each.dataUrl), files: sending.filter((each) => each.text !== undefined), pastes: sendingPastes }),
  }).then((response) => response.json()).catch(() => ({ ok: false }))
  steersOnTheWay--
  if (answer.ok && answer.id && takenEarly.delete(answer.id)) return
  if (answer.ok && answer.id) {
    steering.set(answer.id, message)
    renderQueued()
    note((answer.answered ? "Sent as your reply to the model's question: " : "Sent - the model reads it at its next step: ") + shortLabel(text || pictureLabel(sending)))
    // The answer ended while this was on its way: nothing will take it now.
    if (!busy) requeueSteering()
    if (!busy && deferredActions.length) void drainDeferred()
    return
  }
  // No answer running by the time it got there: it goes as a message of its own, next.
  deferredFront = true
  const waiting = deferUntilIdle(sendOwn(message), shortLabel(text || pictureLabel(sending)), message)
  deferredFront = false
  if (!waiting) void sendOwn(message)()
}

const shortLabel = (text) => (text.length > 60 ? text.slice(0, 57) + "…" : text)
/** What a message with no words is called in a note or the queue: its pictures and files. */
function pictureLabel(attached) {
  return attached.length === 1 ? attached[0].name || "1 attachment" : attached.length + " attachments"
}

/** A message sent now that no answer took, sent as one of its own; what is being typed meanwhile stays in the box. */
function sendOwn(message) {
  return async () => {
    const draft = input.value
    const draftImages = attachments
    const draftPastes = pastes
    attachments = message.images
    pastes = message.pastes
    const sent = sendText(message.text)
    input.value = draft
    attachments = draftImages
    pastes = draftPastes
    renderAttached()
    refreshPalette()
    await sent
  }
}

/** Those the answer did not take, put first in the queue, in the order they were sent; the turn's end sends them. */
function requeueSteering() {
  const left = [...steering.values()]
  steering.clear()
  for (const message of left.reverse()) {
    const action = sendOwn(message)
    action.label = shortLabel(message.text || pictureLabel(message.images || []))
    action.message = message
    deferredActions.unshift(action)
  }
  renderQueued()
}

// Escape stops a running answer, as in the terminal - once nothing else is open for it to close first. Looked at
// before the menus and lists take their Escape, so one press closes one thing.
// Escape pressed twice to close a list is not a Stop the second time: a press that soon after one that closed
// something is the same intent.
let escapeClosedAt = 0
window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.isComposing) return
  if (event.target?.closest?.("#terminal-panel, #browser-panel")) return
  if (document.querySelector("dialog[open]") || !providerMenu.hidden || !modeMenu.hidden || paletteItems.length || voiceRec || (narrowLayout.matches && !panelBackdrop.hidden)) {
    escapeClosedAt = Date.now()
    return
  }
  if (!busy || Date.now() - escapeClosedAt < 800) return
  event.preventDefault()
  // The model's question waiting: Escape dismisses it (clearing a half-typed answer first), as the terminal app
  // does, and the model carries on without an answer - the turn is not stopped.
  const question = [...thread.querySelectorAll('.question[data-permission-state="pending"]')].pop()
  if (question) {
    escapeClosedAt = Date.now()
    const own = question.querySelector(".qown input")
    if (event.target === own && own.value) { own.value = ""; return }
    question.querySelector(".qdismiss")?.click()
    return
  }
  // An approval waiting: Escape answers it Reject, as in the terminal app (and Claude Code), and the model
  // carries on knowing why; the whole answer is not thrown away.
  const waiting = [...thread.querySelectorAll(".permission")].reverse().find((box) => box.querySelector("button.preject:not([disabled]), button:not([disabled])"))
  const reject = waiting && [...waiting.querySelectorAll("button")].find((button) => !button.disabled && /^Reject$/.test(button.textContent.trim()))
  if (reject) { escapeClosedAt = Date.now(); reject.click(); return }
  void stopTurn()
}, true)

// Typing with nothing to type into focused - after a click on the conversation, a button or a conversation's
// name - goes to the composer, as in Claude and ChatGPT, instead of going nowhere.
document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
  if ([...event.key].length !== 1 || event.target === input) return
  const target = event.target instanceof Element ? event.target : document.body
  if (target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false]), dialog, #terminal-panel, #browser-panel, #provider-menu, #mode-menu")) return
  // A space on a button presses it.
  if (event.key === " " && target !== document.body && target.closest("button, a, summary, [role=button], [tabindex]")) return
  input.focus()
})

// The unsent draft outlives a reload or a closed tab, as Claude's and ChatGPT's do. Written as the page goes
// away, so it is always what the composer held then; a long paste folded to a token keeps its text with it,
// or the model would be sent the bare words "[Pasted ~40 lines]".
const DRAFT_KEY = "cg-draft"
function keepDraft() {
  try {
    const text = input.value
    if (!text.trim()) localStorage.removeItem(DRAFT_KEY)
    else localStorage.setItem(DRAFT_KEY, JSON.stringify({ text, pastes: pastes.filter((paste) => text.includes(paste.token)) }))
  } catch { /* storage blocked: the draft is only lost, as before */ }
}
window.addEventListener("pagehide", keepDraft)
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") keepDraft() })
try {
  const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null")
  if (saved && typeof saved.text === "string" && !input.value) {
    input.value = saved.text
    if (Array.isArray(saved.pastes)) pastes = saved.pastes.filter((paste) => typeof paste?.token === "string" && typeof paste?.text === "string")
    updateSendButton()
  }
} catch { /* nothing kept */ }
async function stopTurn() {
  if (controller) stopRequested = true
  expirePermissions()
  // Tell the server first: aborting only the fetch leaves the agent running
  // and still spending tokens on a turn nobody will see.
  if (sessionId) {
    await fetch("/api/stop", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId }),
      signal: AbortSignal.timeout(5000),
    }).catch(() => {})
  }
  if (controller) controller.abort()
}
stopBtn.onclick = stopTurn

/**
 * Up brings back what was sent before, as in the terminal; Down goes forward again, and past the newest to the
 * draft that was there. The first Up works from the very start of the text (in a box with words in it, one
 * press gets the caret there, as a text box does), so it never takes the place of moving between lines; while
 * going through them, Up on the first line and Down on the last keep going.
 */
let sentBefore = []
let recallAt = -1
let recallDraft = null
function rememberSent(text) {
  if (!text) return
  if (sentBefore.at(-1)?.text !== text) sentBefore.push({ text, pastes: pastes.filter((paste) => text.includes(paste.token)) })
  if (sentBefore.length > 200) sentBefore.shift()
  recallAt = -1
  recallDraft = null
}
function recall(step) {
  const next = recallAt + step
  if (next >= sentBefore.length || next < -1) return false
  if (recallAt === -1) recallDraft = { text: input.value, pastes: pastes.slice() }
  const entry = next === -1 ? recallDraft : sentBefore[sentBefore.length - 1 - next]
  recallAt = next
  if (next === -1) recallDraft = null
  // A recalled long paste comes back folded, with its text, so sending it again sends every line.
  for (const paste of entry.pastes) pastes = [...pastes.filter((each) => each.token !== paste.token), paste]
  replaceText(0, input.value.length, entry.text)
  // A recalled command is not being typed: its list stays shut, or the next Up would move in it instead.
  paletteItems = []
  renderPalette()
  return true
}

// Typing while a turn runs used to disable the button - which is Stop by then.
input.oninput = updateSendButton
input.onkeydown = (e) => {
  // The palette owns enter while it is open, otherwise this would submit the
  // half-typed command the palette was about to complete.
  if (paletteItems.length) return
  // With nothing typed, the page keys move through the conversation and Ctrl+End goes back down.
  if (!input.value && (e.key === "PageUp" || e.key === "PageDown")) { e.preventDefault(); thread.scrollBy({ top: (e.key === "PageUp" ? -1 : 1) * (thread.clientHeight - 60) }); return }
  if (!input.value && e.ctrlKey && e.key === "End") { e.preventDefault(); jumpToBottom(); return }
  const plainKey = !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey
  const onFirstLine = !input.value.slice(0, input.selectionStart).includes("\n")
  const onLastLine = !input.value.slice(input.selectionEnd).includes("\n")
  if (plainKey && e.key === "ArrowUp" && (recallAt >= 0 ? onFirstLine : input.selectionStart === 0 && input.selectionEnd === 0) && recall(1)) { e.preventDefault(); return }
  if (plainKey && e.key === "ArrowDown" && recallAt >= 0 && onLastLine && recall(-1)) { e.preventDefault(); return }
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (busy && enterSendsNow() && input.value.trim()) void steerNow(); else submit() }
}
document.getElementById("new-session").onclick = () => {
  if (leaveAnswer() || !deferUntilIdle(() => runCommand("/clear"), "new conversation")) void runCommand("/clear")
}

/**
 * The model list, and whether each one has a key behind it.
 *
 * Refetchable, because "ready" goes stale the moment a key is added or
 * removed. It was fetched once at page load, so connecting a provider left
 * its models still labelled "no key" - you could generate an image with a
 * key the picker was insisting you did not have.
 */
async function loadProviders() {
  modelCatalogState = "loading"
  const data = await fetch("/api/providers").then((r) => r.json()).catch(() => null)
  if (!data || !Array.isArray(data.providers)) { modelCatalogState = "failed"; return }
  modelCatalogState = "ready"
  const previous = currentModel
  modelOptions = data.providers.map((p) => ({
    value: p.id,
    label: p.label + (p.reasoning ? " (reasoning)" : ""),
    effort: p.effort,
    efforts: p.efforts || [],
    defaultEffort: p.defaultEffort,
    kind: p.kind,
    section: p.section,
    favourite: Boolean(p.favourite),
    ready: p.ready,
    connectionHint: p.connectionHint,
    settings: p.settings || [],
    vision: p.vision,
  }))
  // Open on something that can actually answer, rather than on whichever text
  // model happens to be first and may have no key behind it.
  // Keep what is chosen across a refresh; only fall back on the first load.
  const firstChat =
    modelOptions.find((option) => option.kind === "text" && option.ready) ||
    modelOptions.find((option) => option.kind === "text")
  const keep = previous && modelOptions.some((option) => option.value === previous) ? previous : null
  // A page opened fresh starts on the model used last, not on the first in the list.
  const last = !previous && typeof data.last === "string" && modelOptions.some((option) => option.value === data.last) ? data.last : null
  if (resumeModelMissing) renderModelMenu()
  else if (keep) setModel(keep)
  else if (last) setModel(last)
  else if (firstChat || modelOptions.length) setModel((firstChat || modelOptions[0]).value)
  const ready = data.providers.filter((p) => p.ready).length
  hint.textContent = ready ? "" : "nothing connected yet"
  // The empty page says what to do, and that has just changed: a first provider connected, or none after all.
  if (thread.querySelector(".empty-hint") && Boolean(thread.querySelector(".starters")) === canChat()) emptyState()
}

loadProviders()

emptyState()
setBusy(false)
refreshSessions()
// A newer version, said once. The server asks the registry at most once a day and answers from memory otherwise.
fetch("/api/update").then((r) => r.json()).then((found) => { if (found?.message) note(found.message); for (const notice of found?.notices ?? []) note(notice) }).catch(() => {})

/* ------------------------------------------------------------------ *
 * Slash palette
 *
 * Typing "/" opened nothing in the browser, so commands only existed in
 * the TUI. The command set comes from the server so the two surfaces
 * cannot drift apart.
 * ------------------------------------------------------------------ */

/**
 * What counts as a mention.
 *
 * Mirrored from findMention in src/core/mention.ts. This file is served to
 * the browser as a plain script rather than bundled, so it cannot import the
 * real one - test/mention.test.ts runs both against the same cases so the
 * copy cannot quietly drift away from the original.
 */
// Char codes rather than escapes: this line has been mangled by tooling before.
const MENTION_SPACE = new Set([" ", String.fromCharCode(9), String.fromCharCode(10), String.fromCharCode(13)])
const mentionIsSpace = (char) => char === undefined || MENTION_SPACE.has(char)

function findMention(text, cursor) {
  const caret = Math.max(0, Math.min(cursor, text.length))
  let start = -1
  for (let index = caret - 1; index >= 0; index--) {
    const char = text[index]
    if (mentionIsSpace(char)) return undefined
    if (char === "@") { start = index; break }
  }
  if (start < 0) return undefined
  if (start > 0 && !mentionIsSpace(text[start - 1])) return undefined
  let end = caret
  while (end < text.length && !mentionIsSpace(text[end])) end++
  return { start, end, query: text.slice(start + 1, caret) }
}

/** The /word the caret sits in, if it starts a word. Slashes in paths are not commands. */
/** "/src/app.ts", "/Users/me", "//": the first word has a second slash in it. The same rule as core/commands.ts. */
function startsWithPath(text) {
  return /^\/[^\s/\\]*[/\\]/.test(text.trim())
}

function slashToken(text, cursor) {
  const before = text.slice(0, cursor)
  const slash = before.lastIndexOf("/")
  if (slash < 0) return undefined
  if (slash > 0 && !/\s/.test(before[slash - 1])) return undefined
  const token = before.slice(slash)
  if (!/^\/[A-Za-z0-9_-]*$/.test(token)) return undefined
  return token
}

/** Basename matches first, then the shortest path. Same ranking as the TUI. */
function rankFiles(query) {
  const files = paletteData.files || []
  if (!query) return files.slice(0, 8)
  const needle = query.toLowerCase()
  const scored = []
  for (const file of files) {
    const lower = file.toLowerCase()
    const base = lower.slice(lower.lastIndexOf("/") + 1)
    const score = base.startsWith(needle) ? 0 : base.includes(needle) ? 1 : lower.includes(needle) ? 2 : -1
    if (score >= 0) scored.push({ file, score })
  }
  return scored.sort((a, b) => a.score - b.score || a.file.length - b.file.length).slice(0, 8).map((e) => e.file)
}

const MEDIA_COMMANDS = ["/image", "/video", "/audio", "/model3d"]
const MEDIA_USAGE = {
  "/image": "/image a goblin reading code",
  "/video": "/video a paper boat on a rainy street  (--seconds 5, --image pic.png, --last-image, --silent)",
  "/audio": "/audio hello there",
  "/model3d": "/model3d a small stone bridge",
}

/**
 * Generation settings, mirrored from the server.
 *
 * Held on paletteData rather than in a variable of its own so a reload of
 * the command list refreshes them too - the terminal writes the same file,
 * and a page that has been open a while should not disagree with it.
 */
/**
 * The value the model on the picker holds for a setting.
 *
 * Keyed provider/model:option, the way media-settings.ts stores it. A value
 * belongs to the model it was chosen on, not to the setting's name.
 */
function mediaValue(id) {
  const value = (paletteData.media || {})[currentModel + ":" + id]
  return value || "default"
}

/** The settings the model on the picker takes, in table order. */
function modelSettings() {
  const model = modelOptions.find((option) => option.value === currentModel)
  const ids = (model && model.settings) || []
  return (paletteData.mediaOptions || []).filter((option) => ids.includes(option.id))
}

function mediaLabel(option, value) {
  const pool = option.dynamic === "voices"
    ? [{ id: "default", label: "account default" }].concat(mediaVoices)
    : option.choices
  const found = pool.find((choice) => choice.id === value)
  return found ? found.label : value
}

/** The account's voices, fetched the first time somebody opens that list. */
let mediaVoices = []
let voicesState = "cold"
let voicesNote = ""
async function loadVoices() {
  if (voicesState !== "cold") return
  voicesState = "loading"
  const result = await fetch("/api/voices").then((r) => r.json()).catch(() => null)
  mediaVoices = (result && result.voices) || []
  voicesNote = result && !result.ok ? result.message : ""
  voicesState = "loaded"
  // The list is open while this lands, so it has to redraw itself.
  paletteItems = itemsFor(input.value, input.selectionStart)
  renderPalette()
}
let paletteData = { commands: [], models: [], sessions: [], files: [], themes: [], connectable: [] }
let paletteItems = []
let paletteIndex = 0
let filesReadAt = 0
let filesReading = null

async function refreshFiles(force = false) {
  if (filesReading) return filesReading
  if (!force && Date.now() - filesReadAt < 1000) return false
  filesReading = fetch("/api/files" + (force ? "?refresh=1" : ""))
    .then((response) => response.ok ? response.json() : null)
    .then((data) => {
      if (!Array.isArray(data?.files)) return false
      paletteData.files = data.files
      filesReadAt = Date.now()
      return true
    }).catch(() => false).finally(() => { filesReading = null })
  return filesReading
}

const paletteEl = document.createElement("div")
paletteEl.className = "palette"
paletteEl.hidden = true
document.querySelector(".composer").prepend(paletteEl)

/**
 * /terminal: a real shell in the project folder, drawn with xterm.js. The
 * scripts load the first time it opens, so the page does not pay for them
 * otherwise. Closing the panel ends the shell.
 */
const terminalPanel = document.getElementById("terminal-panel")
let terminal = null
let terminalSocket = null
let terminalFit = null

// One promise per file: a second press while it was still on its way took "asked for" as "here", and the terminal
// then stayed broken until a reload.
const vendorFiles = new Map()
function loadOnce(tag, attrs) {
  const key = attrs.src || attrs.href
  if (vendorFiles.has(key)) return vendorFiles.get(key)
  const loading = new Promise((resolve, reject) => {
    const el = document.createElement(tag)
    Object.assign(el, attrs)
    el.dataset.vendor = key
    el.onload = () => resolve()
    el.onerror = () => { vendorFiles.delete(key); el.remove(); reject(new Error("could not load " + key)) }
    document.head.appendChild(el)
  })
  vendorFiles.set(key, loading)
  return loading
}

async function openTerminal() {
  if (!terminalPanel.hidden && terminalSocket) { terminal?.focus(); return }
  terminalPanel.hidden = false
  try {
    await loadOnce("link", { rel: "stylesheet", href: "/vendor/xterm.css" })
    await loadOnce("script", { src: "/vendor/xterm.js" })
    await loadOnce("script", { src: "/vendor/addon-fit.js" })
  } catch (error) {
    terminalPanel.hidden = true
    note("The terminal could not load: " + error.message)
    return
  }
  // Closed again, or opened by a second press, while its files were on their way.
  if (terminalPanel.hidden) return
  if (terminalSocket) { terminal?.focus(); return }
  const view = document.getElementById("terminal-view")
  if (!terminal) {
    terminal = new window.Terminal({ fontSize: 13, cursorBlink: true, convertEol: false, scrollback: 5000, theme: { background: "#0b0e0c" } })
    terminalFit = new window.FitAddon.FitAddon()
    terminal.loadAddon(terminalFit)
    terminal.open(view)
    terminal.onData((data) => { if (terminalSocket?.readyState === 1) terminalSocket.send(JSON.stringify({ type: "input", data })) })
    new ResizeObserver(() => {
      if (terminalPanel.hidden) return
      terminalFit.fit()
      if (terminalSocket?.readyState === 1) terminalSocket.send(JSON.stringify({ type: "resize", cols: terminal.cols, rows: terminal.rows }))
    }).observe(view)
  }
  terminal.clear()
  terminalFit.fit()
  const project = projectData?.current?.path || ""
  terminalPanel.querySelector(".term-cwd").textContent = project
  const socket = new WebSocket(`ws://${location.host}/api/terminal?cols=${terminal.cols}&rows=${terminal.rows}`)
  terminalSocket = socket
  socket.onmessage = (event) => {
    let message
    try { message = JSON.parse(event.data) } catch { return }
    if (message.type === "output") terminal.write(message.data)
    if (message.type === "exit") terminal.write("\r\n[the shell exited - close and reopen the terminal for a new one]\r\n")
  }
  socket.onclose = () => { if (terminalSocket === socket) terminalSocket = null }
  socket.onerror = () => note("The terminal could not connect.")
  terminal.focus()
}

function closeTerminal() {
  terminalPanel.hidden = true
  if (terminalSocket) { try { terminalSocket.close() } catch {} terminalSocket = null }
  input.focus()
}
document.getElementById("terminal-close").onclick = () => closeTerminal()
document.addEventListener("keydown", (event) => {
  if (event.ctrlKey && event.key === "`") {
    event.preventDefault()
    if (terminalPanel.hidden) void openTerminal()
    else closeTerminal()
  }
})

/** Only the model list behind /model and /favourite, after a star changes its order. */
async function refreshModelPalette() {
  const data = await fetch("/api/commands").then((r) => r.json()).catch(() => null)
  if (data && Array.isArray(data.models)) paletteData.models = data.models
  if (input.value.trim().startsWith("/")) refreshPalette()
}

/**
 * The project switcher: the Project row opens a panel with this repository's
 * branches and worktrees, recent projects, and a folder to open. Switching
 * reloads the page, because everything on it - sessions, files, commands -
 * belongs to the project it was loaded for.
 */
const projectRow = document.getElementById("project-name")
const projectPanel = document.getElementById("project-panel")
let projectData = null

async function refreshProjectName() {
  projectData = await fetch("/api/projects").then((r) => (r.ok ? r.json() : null)).catch(() => null)
  if (!projectData) return
  const current = projectData.current
  projectRow.textContent = current.name
  projectRow.title = current.path + " - switch project, branch or worktree"
  if (current.branch) {
    const tag = document.createElement("span")
    tag.className = "branch"
    tag.textContent = current.branch
    projectRow.appendChild(tag)
  }
  if (!projectPanel.hidden) renderProjectPanel()
}

async function projectAction(url, body) {
  if (busy) { projectMessage("An answer is still running; switch once it finishes."); return }
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
  const data = response ? await response.json().catch(() => ({})) : {}
  if (!response || !response.ok || !data.ok) { projectMessage(data.message || "That did not work."); return }
  // A different folder or branch: start over on it.
  location.reload()
}

function projectMessage(text) {
  if (projectPanel.hidden) { note(text); return }
  let line = projectPanel.querySelector(".pp-message")
  if (!line) { line = document.createElement("div"); line.className = "pp-message"; projectPanel.appendChild(line) }
  line.textContent = text
}

function renderProjectPanel() {
  projectPanel.innerHTML = ""
  if (!projectData) { projectPanel.textContent = "Loading…"; return }
  const head = (text) => { const el = document.createElement("div"); el.className = "pp-head"; el.textContent = text; projectPanel.appendChild(el) }
  const item = (label, note, onClick, current = false) => {
    const button = document.createElement("button")
    button.type = "button"
    button.className = "pp-item" + (current ? " current" : "")
    const name = document.createElement("span"); name.className = "pp-label"; name.textContent = label
    button.appendChild(name)
    if (note) { const extra = document.createElement("span"); extra.className = "pp-note"; extra.textContent = note; button.appendChild(extra) }
    if (current) button.setAttribute("aria-current", "true")
    else button.onclick = onClick
    projectPanel.appendChild(button)
    return button
  }
  const { current, recent, worktrees, branches } = projectData
  if (current.repo && branches.length) {
    head("Branch")
    for (const branch of branches.slice(0, 8)) item(branch, branch === current.branch ? "current" : "", () => projectAction("/api/branch", { name: branch }), branch === current.branch)
  }
  if (current.repo) {
    head("Worktrees")
    for (const tree of worktrees) {
      const here = tree.path.toLowerCase() === current.path.toLowerCase()
      const row = item(tree.main ? "main checkout" : tree.path.split(/[\\/]/).pop(), tree.branch || tree.head || "", () => projectAction("/api/project", { path: tree.path }), here)
      row.title = tree.path
      if (tree.ours && !here) {
        const remove = document.createElement("button")
        remove.type = "button"
        remove.className = "pp-remove"
        remove.appendChild(icon("x"))
        remove.setAttribute("aria-label", "Remove this worktree")
        remove.title = "Remove this worktree (only with no uncommitted changes; the folder goes to the Recycle Bin)"
        remove.setAttribute("aria-label", "Remove worktree " + tree.path)
        remove.onclick = async (event) => {
          event.stopPropagation()
          const response = await fetch("/api/worktree", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "remove", path: tree.path }) }).catch(() => null)
          const data = response ? await response.json().catch(() => ({})) : {}
          if (response?.ok && data.ok) { projectData = data; renderProjectPanel(); projectMessage(data.message) }
          else projectMessage(data.message || "Could not remove it.")
        }
        row.appendChild(remove)
      }
    }
    const form = document.createElement("form")
    form.innerHTML = '<input placeholder="new worktree name" aria-label="New worktree name" maxlength="40"><button type="submit">New</button>'
    form.onsubmit = (event) => { event.preventDefault(); const name = form.querySelector("input").value.trim(); if (name) void projectAction("/api/worktree", { action: "create", name }) }
    projectPanel.appendChild(form)
  }
  if (recent.length) {
    head("Recent projects")
    for (const project of recent) item(project.name, "", () => projectAction("/api/project", { path: project.path })).title = project.path
  }
  head("Open a folder")
  const open = document.createElement("form")
  open.innerHTML = '<input placeholder="C:\\path\\to\\project" aria-label="Folder to open"><button type="submit">Open</button>'
  open.onsubmit = (event) => { event.preventDefault(); const folder = open.querySelector("input").value.trim(); if (folder) void projectAction("/api/project", { path: folder }) }
  projectPanel.appendChild(open)
}

function toggleProjectPanel(show = projectPanel.hidden) {
  projectPanel.hidden = !show
  projectRow.setAttribute("aria-expanded", String(show))
  if (show) { renderProjectPanel(); void refreshProjectName() }
}
projectRow.onclick = () => toggleProjectPanel()

/**
 * On a first run the server's live model lists (Experiential Labs, models.dev and the rest) come in a few
 * seconds after the page asked for its lists, so they were missing until a reload. Wait for them once, then
 * draw the model menu and the /model list again.
 */
let listsAwaited = false
async function redrawWhenListsArrive() {
  if (listsAwaited) return
  listsAwaited = true
  const answer = await fetch("/api/lists-ready").then((r) => r.json()).catch(() => null)
  if (!answer) return
  await Promise.all([refreshModelPalette(), loadProviders()])
}

async function loadCommands() {
  paletteData = await fetch("/api/commands").then((r) => r.json()).catch(() => paletteData)
  if (paletteData.listsArriving) void redrawWhenListsArrive()
  // Someone quick types "/connect " before this arrives; show what it completes to now.
  if (input.value.trim().startsWith("/")) refreshPalette()
  if (paletteData.project) void refreshProjectName()
  if (paletteData.settings) {
    webSettings = paletteData.settings
    restoreMode()
    applyLook()
    document.body.classList.toggle("hide-thinking", !webSettings.thinking)
  }
}

function itemsFor(text, cursor) {
  // @ opens the file picker wherever the caret is; / only starts a command.
  const mention = findMention(text, cursor)
  if (mention) {
    // At the start of a message, an agent's name hands the task to that agent.
    const before = text.slice(0, cursor).trimStart()
    const agents = before.startsWith("@") && !before.includes(" ")
      ? (paletteData.agents || []).filter((agent) => agent.name.toLowerCase().startsWith(mention.query.toLowerCase())).map((agent) => ({ value: "@" + agent.name, hint: "agent - " + agent.description }))
      : []
    return [...agents, ...rankFiles(mention.query).map((file) => ({
      value: "@" + file,
      hint: file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "in this folder",
    }))]
  }

  if (!text.startsWith("/")) {
    // A / starting a word mid-prompt completes command names, the way @
    // completes files there. Argument lists stay line-start only.
    const token = slashToken(text, cursor)
    if (!token) return []
    return midSentenceCommands(paletteData.commands || [], token, paletteData.recentCommands || []).slice(0, 8)
  }
  // "/src/app.ts is broken" is a message that starts with a path, not a command.
  if (startsWithPath(text)) return []
  const [head] = text.split(" ")
  const hasArgument = text.includes(" ")

  if (head === "/model" && hasArgument) {
    return matchingModels(paletteData.models, text.slice(7), 7).slice(0, 8)
  }
  // The same models, to star or unstar one.
  if (head === "/favourite" && hasArgument) {
    return matchingModels(paletteData.models.map((m) => ({ ...m, value: "/favourite " + m.value.slice(7) })), text.slice(11), 11).slice(0, 8)
  }
  if (head === "/theme" && hasArgument) {
    const q = text.slice(7).trim().toLowerCase()
    return (paletteData.themes || []).filter((t) => !q || t.value.toLowerCase().includes(q)).slice(0, 8)
  }
  if (head === "/effort" && hasArgument) {
    const q = text.slice(8).trim().toLowerCase()
    const saved = currentEffort()
    return effortChoices().choices
      .map(([level, meaning]) => ({ value: "/effort " + level, hint: (level === saved ? "current · " : "") + meaning }))
      .filter((item) => !q || item.value.toLowerCase().includes(q))
  }
  if (head === "/connect" && hasArgument) {
    const q = text.slice(9).trim().toLowerCase()
    // A short list until something is typed; typing searches every provider. Mirrors connectChoices.
    const rows = q
      ? (paletteData.connectable || []).filter((entry) => entry.id.toLowerCase().includes(q) || entry.label.toLowerCase().includes(q) || entry.about.toLowerCase().includes(q))
      : paletteData.connectShort || paletteData.connectable || []
    return rows
      .map((entry) => ({
        value: "/connect " + entry.id,
        hint: entry.label + "  " + (entry.connected ? "connected" : entry.about),
      }))
      .slice(0, 50)
  }
  if ((head === "/settings" || head === "/set") && hasArgument) {
    const options = modelSettings()
    if (!options.length) return [{ value: text, hint: "this model has no settings to change" }]
    const rest = text.slice(text.indexOf(" ") + 1)
    const [word, ...tail] = rest.split(/\s+/)
    const option = options.find((o) => o.id === word)

    // Past the option name: its values.
    if (option && /\s/.test(rest)) {
      if (option.dynamic === "voices") loadVoices()
      const q = tail.join(" ").trim().toLowerCase()
      // Same as the terminal: the default row means the popup is never empty,
      // so "still loading" has to be a row of its own.
      const pending = option.dynamic === "voices" && voicesState !== "loaded"
        ? [{ id: "", label: "loading voices from your account…" }]
        : []
      const pool = option.dynamic === "voices"
        ? [{ id: "default", label: "account default" }].concat(mediaVoices, pending)
        : option.choices
      const current = mediaValue(option.id)
      const rows = pool
        .map((choice) => ({
          value: "/settings " + option.id + " " + choice.id,
          hint: choice.label + (choice.id === current ? "   \u2713 set" : ""),
        }))
        .filter((item) => !q || item.value.toLowerCase().includes(q) || item.hint.toLowerCase().includes(q))
        .slice(0, 9)
      if (!rows.length && option.dynamic === "voices") {
        return [{ value: text, hint: voicesState === "loaded" ? (voicesNote || "no voices on this account") : "loading voices\u2026" }]
      }
      return rows
    }

    const q = word.trim().toLowerCase()
    return options
      .map((entry) => ({ value: "/settings " + entry.id, hint: mediaLabel(entry, mediaValue(entry.id)) }))
      .filter((item) => !q || item.value.toLowerCase().includes(q))
      .slice(0, 9)
  }
  if (head === "/resume" && hasArgument) {
    const q = text.slice(8).trim().toLowerCase()
    return paletteData.sessions.filter((s) => !q || s.hint.toLowerCase().includes(q)).slice(0, 8)
  }
  // Match the whole line, not just the first word, the way the TUI does.
  // Matching only the first word kept the palette open after "/rename a new
  // title", and enter then picked the bare "/rename" item and submitted that
  // instead - so the title the user typed was silently thrown away.
  // Once an argument is being typed the command is chosen; only its own name still matches.
  if (/\s/.test(text)) return paletteData.commands.filter((c) => c.value.startsWith(text))
  // Ranked as the terminal ranks them: closest match first, recently used first among equals.
  return rankCommands(paletteData.commands, text, paletteData.recentCommands || [])
}

/**
 * How well a query matches a command or skill; -1 for no match, higher is better.
 * A copy of commandScore in core/command-rank.ts - a test checks they agree.
 */
function commandScore(value, hint, query) {
  const q = query.toLowerCase().replace(/^\//, "")
  const name = value.toLowerCase().replace(/^\//, "")
  if (!q) return 1
  const short = Math.min(name.length, 99)
  if (name === q) return 1000
  if (name.startsWith(q)) return 900 - short
  if (name.split(/[-_:.\s/]+/).some((word) => word.startsWith(q))) return 700 - short
  if (name.includes(q)) return 600 - short
  const about = hint.toLowerCase()
  if (q.length >= 3 && about.split(/[^a-z0-9]+/).some((word) => word.startsWith(q))) return 300
  if (q.length >= 2) {
    let from = 0
    let last = -1
    let gaps = 0
    let found = true
    for (const char of q) {
      const at = name.indexOf(char, from)
      if (at < 0) { found = false; break }
      if (last >= 0) gaps += at - last - 1
      last = at
      from = at + 1
    }
    if (found) return 280 - Math.min(gaps * 5, 180)
  }
  if (q.length >= 4 && about.includes(q)) return 150
  return -1
}

/** Matching items, best first; recently used ones rise among equals. A copy of rankCommands in core/command-rank.ts. */
function rankCommands(items, query, recent) {
  const bonus = (value) => {
    const at = recent.indexOf(value)
    return at < 0 ? 0 : 60 * (1 - at / Math.max(recent.length, 1))
  }
  return items
    .map((item, index) => ({ item, index, score: commandScore(item.value, item.hint || "", query) }))
    .filter((entry) => entry.score >= 0)
    .map((entry) => ({ ...entry, score: entry.score + bonus(entry.item.value) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item)
}

/** How well a model's row answers what was typed after /model. A copy of modelMatch in core/command-rank.ts. */
function modelMatch(query, id, value, hint) {
  const typed = query.trim().toLowerCase()
  const row = value.toLowerCase() + "\n" + hint.toLowerCase()
  if (!typed) return 1
  if (id.toLowerCase() === typed) return 0
  if (row.includes(typed)) return 1
  return typed.split(/\s+/).every((word) => row.includes(word)) ? 2 : -1
}
/** The rows that match, best first; `skip` is how much of each value is the command. */
function matchingModels(rows, query, skip) {
  return rows.map((row) => ({ row, match: modelMatch(query, row.value.slice(skip), row.value, row.hint) }))
    .filter((each) => each.match >= 0).sort((a, b) => a.match - b.match).map((each) => each.row)
}

/** A / mid-sentence offers names only, and nothing once the word is whole. A copy of midSentenceCommands in core/command-rank.ts. */
function midSentenceCommands(items, token, recent) {
  const q = token.toLowerCase().replace(/^\//, "")
  if (!q || items.some((item) => item.value.toLowerCase() === "/" + q)) return []
  const named = (value) => {
    const name = value.toLowerCase().replace(/^\//, "")
    return name.startsWith(q) || name.split(/[-_:.\s/]+/).some((word) => word.startsWith(q))
  }
  return rankCommands(items.filter((item) => named(item.value)), token, recent)
}

/** Remembers the commands and skills in a sent message, so they lead the list next time - in the terminal too. */
function noteCommands(text) {
  for (const word of text.match(/(?:^|\s)\/[^\s/]+/g) || []) {
    const value = word.trim()
    if (!(paletteData.commands || []).some((c) => c.value === value)) continue
    paletteData.recentCommands = [value, ...(paletteData.recentCommands || []).filter((each) => each !== value)].slice(0, 30)
    fetch("/api/commands/used", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ value }) }).catch(() => {})
  }
}

function renderPalette() {
  paletteEl.innerHTML = ""
  if (!paletteItems.length) { paletteEl.hidden = true; return }
  paletteEl.hidden = false

  paletteItems.forEach((item, index) => {
    // Commands and skills are ranked together now; a skill's hint already says "skill".
    const row = document.createElement("div")
    row.className = "prow" + (index === paletteIndex ? " active" : "")
    row.innerHTML = '<span class="pvalue"></span><span class="phint"></span>'
    row.querySelector(".pvalue").textContent = item.value
    row.querySelector(".phint").textContent = item.hint
    row.onclick = () => choose(index)
    row.onmouseenter = () => {
      // Update the class directly rather than re-rendering: rebuilding the
      // list under the pointer re-fires mouseenter and flickers.
      paletteIndex = index
      for (const [at, el] of [...paletteEl.querySelectorAll(".prow")].entries()) el.classList.toggle("active", at === index)
      previewTheme(item)
    }
    paletteEl.appendChild(row)
  })
  // The list scrolls now, so the row the arrow keys moved to is kept in sight.
  paletteEl.querySelector(".prow.active")?.scrollIntoView({ block: "nearest" })
}

let paletteSignature = ""

/**
 * Show a theme while it is being considered.
 *
 * Picking colours from a name is guesswork; hovering repaints the page so the
 * choice is made by looking rather than by reading.
 */
function previewTheme(item) {
  if (!item || !item.palette) return
  applyPalette(item.palette)
}

function endPreview() {
  applyLook()
}

paletteEl.onmouseleave = endPreview

function refreshPalette() {
  updateSendButton()
  if (findMention(input.value, input.selectionStart ?? input.value.length)) {
    void refreshFiles().then((changed) => {
      if (!changed || !findMention(input.value, input.selectionStart ?? input.value.length)) return
      refreshPalette()
    })
  }
  const wasTheme = paletteItems.some((item) => item.palette)
  paletteItems = itemsFor(input.value, input.selectionStart ?? input.value.length)
  // Leaving the theme list by typing has to put the colours back too, not
  // only moving the pointer away.
  if (wasTheme && !paletteItems.some((item) => item.palette)) endPreview()
  // Same rule as the TUI: a new list starts at the top.
  const signature = paletteItems.map((item) => item.value).join("|")
  if (signature !== paletteSignature) {
    paletteSignature = signature
    paletteIndex = 0
  } else {
    paletteIndex = Math.min(paletteIndex, Math.max(0, paletteItems.length - 1))
  }
  renderPalette()
}

/** Picking a bare command that takes an argument expands it; anything else runs. */
function choose(index) {
  const item = paletteItems[index]
  if (!item) return

  // A file mention is part of a question, not the whole of one: drop the path
  // in and leave the composer open to ask about it.
  if (item.value.startsWith("@")) {
    const cursor = input.selectionStart ?? input.value.length
    const mention = findMention(input.value, cursor)
    if (mention) replaceText(mention.start, mention.end, item.value + " ")
    refreshPalette()
    input.focus()
    return
  }
  // A command picked mid-prompt is text being written, not a command being
  // run: it completes its own word and the sentence stays.
  if (item.value.startsWith("/") && !input.value.startsWith("/")) {
    const cursor = input.selectionStart ?? input.value.length
    const token = slashToken(input.value, cursor)
    if (token) replaceText(cursor - token.length, cursor, item.value + " ")
    refreshPalette()
    input.focus()
    return
  }
  const expands = paletteData.commands.find((c) => c.value === item.value && c.expands)
  if (expands) {
    input.value = item.value + " "
    refreshPalette()
    input.focus()
    return
  }
  input.value = item.value
  paletteItems = []
  renderPalette()
  submit()
}

input.addEventListener("input", refreshPalette)
// The caret can move without the text changing - clicking into the middle of a
// mention should offer to complete it.
input.addEventListener("click", refreshPalette)
const PALETTE_KEYS = ["ArrowDown", "ArrowUp", "Escape", "Tab", "Enter"]

// Ctrl+S sent the draft now until 2026-12-09; anywhere outside the box it opened the browser's "save page" dialog
// instead, and saving this page is never what is meant here. It does nothing now, and says once, while an answer
// runs, where sending now went.
let saveKeyTold = false
window.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "s") return
  event.preventDefault()
  if (!saveKeyTold && busy) { saveKeyTold = true; note("Sending now is Ctrl+Enter (it was Ctrl+S), the send button, or Send now on a queued message.") }
})

input.addEventListener("keydown", (event) => {
  // Ctrl+Enter (Cmd+Enter) does what Enter does not (settings, "Enter while it works"): by default it sends the draft
  // now instead of queueing it - the running answer takes it at its next step, as the send button does then - and
  // with Enter set to send now, it queues. With no answer running it sends, as Enter does. It was Ctrl+S, which
  // anywhere outside the box opened the browser's "save page" dialog (Shawn, 2026-12-09).
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.shiftKey && !event.altKey) {
    event.preventDefault()
    event.stopImmediatePropagation()
    // To the running answer now, without stopping it - what the send button does then (steerNow).
    if (busy && (input.value.trim() || attachments.length)) { if (enterSendsNow()) submit(); else void steerNow() }
    else if (!busy) submit()
    return
  }
  if (event.key === "Enter" && event.shiftKey) return
  if (!paletteItems.length || !PALETTE_KEYS.includes(event.key)) return

  // The palette owns these keys outright while it is open, and preventDefault
  // alone does not give it them: the composer's own keydown handler sits on
  // this same element and still ran, so completing a file mention with enter
  // filled the path in and then immediately sent the half-written question.
  event.preventDefault()
  event.stopImmediatePropagation()

  if (event.key === "ArrowDown") { paletteIndex = Math.min(paletteItems.length - 1, paletteIndex + 1); renderPalette() }
  if (event.key === "ArrowUp") { paletteIndex = Math.max(0, paletteIndex - 1); renderPalette() }
  if (event.key === "Escape") { paletteItems = []; renderPalette() }
  if (event.key === "Enter") choose(paletteIndex)
  if (event.key === "Tab") complete(paletteIndex)
}, true)

/** Tab fills the highlighted name in and runs nothing, as in the terminal; Enter is what runs a command. */
function complete(index) {
  const item = paletteItems[index]
  if (!item) return
  if (item.value.startsWith("@") || !input.value.startsWith("/")) { choose(index); return }
  replaceText(0, input.value.length, item.value + " ")
  refreshPalette()
}

loadCommands()

/* ------------------------------------------------------------------ *
 * Activity panel
 *
 * Sections follow the original: Plan, Running, Activity, Changes. All of
 * it is driven by events the agent already emits, so nothing here needs
 * its own bookkeeping on the server.
 * ------------------------------------------------------------------ */

/**
 * Looked up on first use rather than at load.
 *
 * setBusy runs during startup, before this block is evaluated, so a const
 * here sat in its temporal dead zone and threw - which took the whole script
 * down and left the thread empty.
 */
let actCache = null
function panel() {
  if (actCache) return actCache
  actCache = {
    state: document.getElementById("act-state"),
    empty: document.getElementById("act-empty"),
    plan: { box: document.getElementById("act-plan"), list: document.getElementById("plan-list"), count: document.getElementById("plan-count"), toggle: document.getElementById("plan-toggle") },
    running: { box: document.getElementById("act-running"), list: document.getElementById("running-list") },
    feed: { box: document.getElementById("act-feed"), list: document.getElementById("feed-list") },
    changes: { box: document.getElementById("act-changes"), list: document.getElementById("changes-list"), count: document.getElementById("changes-count") },
  }
  return actCache
}

let planItems = []
let runningTools = []
let feedItems = []
let changedFiles = new Map()
document.getElementById("review-diff").addEventListener("click", () => { void runCommand("/diff") })
// The plan is mostly the model keeping its place: folded, it shows the step it is on; this opens all of it, remembered.
document.getElementById("plan-toggle").addEventListener("click", async () => {
  webSettings = { ...webSettings, planOpen: webSettings.planOpen !== true }
  renderActivity()
  await saveSettings({ planOpen: webSettings.planOpen })
  renderActivity()
})
/** Calls that were refused, so their tool_end cannot mark them done. */
const deniedCalls = new Set()

// The step in hand shows the working mark (a dot grid, drawn by the style), like everything else that is working.
const MARK = { pending: "\u25cb", in_progress: "wk", completed: "\u2713" }

function row(mark, text, cls) {
  const el = document.createElement("div")
  el.className = "act-row " + (cls || "")
  el.innerHTML = '<span class="mark"></span><span class="txt"></span>'
  if (mark === "wk") el.querySelector(".mark").classList.add("wk")
  else el.querySelector(".mark").textContent = mark
  el.querySelector(".txt").textContent = text
  el.querySelector(".txt").title = text
  return el
}

function renderActivity() {
  const anything = planItems.length || runningTools.length || feedItems.length || changedFiles.size
  panel().empty.hidden = !!anything

  panel().plan.box.hidden = !planItems.length
  panel().plan.list.innerHTML = ""
  if (planItems.length) {
    const done = planItems.filter((t) => t.status === "completed").length
    panel().plan.count.textContent = done + "/" + planItems.length
    const open = webSettings.planOpen === true
    const step = planItems.find((t) => t.status === "in_progress") || planItems.find((t) => t.status === "pending") || planItems[planItems.length - 1]
    panel().plan.toggle.textContent = open ? "fold" : "show all"
    panel().plan.toggle.hidden = planItems.length < 2
    for (const todo of open ? planItems : [step]) {
      panel().plan.list.appendChild(
        row(MARK[todo.status] || "\u25cb", todo.content, todo.status === "completed" ? "done" : todo.status === "in_progress" ? "active" : ""),
      )
    }
  }

  panel().running.box.hidden = !runningTools.length
  panel().running.list.innerHTML = ""
  for (const name of runningTools) panel().running.list.appendChild(row("wk", name, "active"))

  // Newest first: the last thing that happened is what you are looking for.
  panel().feed.box.hidden = !feedItems.length
  panel().feed.list.innerHTML = ""
  for (const item of feedItems.slice(-12).reverse()) {
    panel().feed.list.appendChild(row(item.ok ? "\u2713" : "\u2717", item.label, item.ok ? "done" : "failed"))
  }

  panel().changes.box.hidden = !changedFiles.size
  panel().changes.list.innerHTML = ""
  panel().changes.count.textContent = String(changedFiles.size)
  for (const [file, detail] of changedFiles) panel().changes.list.appendChild(row("\u00b1", file + "  " + detail, "done"))
}

function activityBusy(state) {
  panel().state.textContent = state ? "Working" : "Idle"
  panel().state.classList.toggle("busy", state)
}

function activityReset() {
  toolArgsByCall.clear()
  deniedCalls.clear()
  planItems = []
  runningTools = []
  feedItems = []
  changedFiles = new Map()
  renderActivity()
}

/** Pull a file and its diff counts out of an edit or write result. */
function noteChange(name, args, result) {
  if (name !== "edit_file" && name !== "write_file") return
  let path = ""
  try { path = JSON.parse(args || "{}").path || "" } catch { /* leave blank */ }
  if (!path) return
  const counts = /\+(\d+)\s*-(\d+)/.exec(result || "")
  changedFiles.set(path, counts ? "+" + counts[1] + " -" + counts[2] : "written")
}

// --- the browser panel --------------------------------------------------------------------------------------
// A Chrome the app runs without a window, shown here as a live picture of its page (serve.ts, browser-panel.ts).
// Clicks, the wheel and keys typed with the picture focused go to the page; the model drives the same page with
// its browser tools, so what it does is seen as it does it, and you can take over - sign in, pass a check.
const bp = {
  panel: document.getElementById("browser-panel"),
  toggle: document.getElementById("browser-toggle"),
  view: document.getElementById("bp-view"),
  screen: document.getElementById("bp-screen"),
  status: document.getElementById("bp-status"),
  tabs: document.getElementById("bp-tabs"),
  url: document.getElementById("bp-url"),
  dialog: document.getElementById("bp-dialog"),
  note: document.getElementById("bp-note"),
  hint: document.getElementById("bp-hint"),
  socket: null,
  queued: [],
  choices: null,
  swallowUp: false,
  noteTimer: 0,
  state: { state: "off", tabs: [] },
  frame: { width: 1, height: 1 },
  lastMove: 0,
  sizeTimer: 0,
}
const bpStore = (key, value) => { try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value) } catch { return null } }
try { const width = Number(bpStore("cg-browser-width")); if (width >= 320) bp.panel.style.setProperty("--browser-width", width + "px") } catch {}

/** Sent now, or once the connection being made is open (a link clicked before the panel was). */
function bpSend(message) {
  if (bp.socket?.readyState === WebSocket.OPEN) bp.socket.send(JSON.stringify(message))
  else if (bp.socket?.readyState === WebSocket.CONNECTING) bp.queued.push(message)
}

function bpConnect(start) {
  if (bp.socket && bp.socket.readyState <= WebSocket.OPEN) { if (start) bpSend({ t: "start" }); return }
  const socket = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/browser/live")
  bp.socket = socket
  // paced: a frame is sent once the last one is drawn - the newest, so the picture keeps up rather than queueing.
  socket.onopen = () => { bpSend({ t: "paced" }); bpResize(true); if (start) bpSend({ t: "start" }); for (const message of bp.queued.splice(0)) bpSend(message) }
  socket.onmessage = (event) => {
    let message
    try { message = JSON.parse(event.data) } catch { return }
    if (message.t === "frame") {
      const width = message.width || 1, height = message.height || 1
      if (width !== bp.frame.width || height !== bp.frame.height) {
        bp.frame = { width, height }
        bp.screen.style.width = width + "px"
        bp.screen.style.height = height + "px"
        bpSnap()
      }
      bp.screen.src = "data:image/" + (message.type === "png" ? "png" : "jpeg") + ";base64," + message.data
      const drawn = () => bpSend({ t: "drawn" })
      bp.screen.decode().then(drawn, drawn)
    } else if (message.t === "state") { bp.state = message; bpRender() }
    else if (message.t === "copied") bpCopy(message.text)
    else if (message.t === "choices") bpShowChoices(message)
    else if (message.t === "files") bpPickFiles(message.multiple)
    else if (message.t === "download") bpDownloaded(message)
    else if (message.t === "agent") bpAgentPoint(message)
  }
  socket.onclose = () => { if (bp.socket === socket) bp.socket = null }
}

function bpOpen(start = true) {
  bp.panel.hidden = false
  bp.toggle.setAttribute("aria-expanded", "true")
  bpStore("cg-browser-open", "true")
  bpConnect(start)
  bpRender()
}

function bpHide() {
  bp.panel.hidden = true
  bp.toggle.setAttribute("aria-expanded", "false")
  bpStore("cg-browser-open", "false")
}

function bpRender() {
  const { state, error, tabs, shown, url, dialog, signIn } = bp.state
  bp.status.textContent = ""
  if (state === "window") {
    const line = document.createElement("div")
    line.textContent = "The page is open in a Chrome window of its own, for signing in. Sign in there, then close that window: the page comes back here, signed in."
    const back = Object.assign(document.createElement("button"), { type: "button", textContent: "Bring it back now" })
    back.onclick = () => bpSend({ t: "bringBack" })
    bp.status.append(line, back)
    bp.screen.removeAttribute("src")
  } else if (state !== "on") {
    const line = document.createElement("div")
    line.textContent = state === "starting" ? "Starting Chrome…" : state === "failed" ? "The browser stopped: " + (error || "it closed") : "The browser is closed."
    bp.status.appendChild(line)
    if (state !== "starting") {
      const again = document.createElement("button")
      again.type = "button"
      again.textContent = state === "failed" ? "Start it again" : "Open the browser"
      again.onclick = () => bpConnect(true)
      bp.status.appendChild(again)
    }
    bp.screen.removeAttribute("src")
  }
  bp.tabs.textContent = ""
  for (const tab of tabs || []) {
    const button = document.createElement("button")
    button.type = "button"
    button.className = "bp-tab" + (tab.id === shown ? " on" : "")
    button.title = tab.url
    const label = document.createElement("span")
    label.textContent = tab.title && tab.title !== "about:blank" ? tab.title : "New tab"
    const close = document.createElement("b")
    close.appendChild(icon("x"))
    close.title = "Close this tab"
    close.onclick = (event) => { event.stopPropagation(); bpSend({ t: "closeTab", id: tab.id }) }
    button.append(label, close)
    button.onclick = () => bpSend({ t: "tab", id: tab.id })
    bp.tabs.appendChild(button)
  }
  if (state === "on") {
    const add = document.createElement("button")
    add.type = "button"
    add.className = "bp-new"
    add.appendChild(icon("plus"))
    add.title = "New tab"
    add.onclick = () => bpSend({ t: "newTab" })
    bp.tabs.appendChild(add)
  }
  // A tab nothing was opened in. A popup is let be: a page may write into one without giving it an address.
  bp.view.classList.toggle("off", state !== "on")
  const blank = state === "on" && url === "about:blank" && !(tabs || []).find((tab) => tab.id === shown)?.popup
  bp.view.classList.toggle("blank", blank)
  if (blank) bp.status.textContent = "Type an address or a search above"
  // No page on show (the last tab closed): no picture of the one that was.
  if (state === "on" && !shown) bp.screen.removeAttribute("src")
  if (document.activeElement !== bp.url) bp.url.value = url && url !== "about:blank" ? url : ""
  // Google refuses to sign in to a Chrome it can tell is driven; a window of its own is plain Chrome.
  bp.hint.hidden = !(state === "on" && signIn)
  bp.dialog.hidden = !dialog
  bp.dialog.textContent = ""
  if (dialog) {
    const text = document.createElement("div")
    text.textContent = (dialog.type === "beforeunload" ? "Leave this page? " : "") + dialog.message
    const answer = dialog.type === "prompt" ? Object.assign(document.createElement("input"), { type: "text" }) : null
    const row = document.createElement("div")
    row.className = "row"
    const choice = (label, accept) => Object.assign(document.createElement("button"), { type: "button", textContent: label, onclick: () => bpSend({ t: "dialog", accept, ...(answer ? { text: answer.value } : {}) }) })
    row.append(...(dialog.type === "alert" ? [choice("OK", true)] : [choice("Cancel", false), choice("OK", true)]))
    bp.dialog.append(text, ...(answer ? [answer] : []), row)
  }
}

/**
 * The page is laid out at the panel's own size and drawn at this screen's density, so the picture is shown pixel
 * for pixel - scaled even slightly, all of it blurs - and a click lands where it was made. The size is trimmed to
 * a whole number of screen pixels (at 125%, a width that is a multiple of 4).
 */
function bpViewSize() {
  const ratio = Math.max(0.5, Math.min(3, Math.round((window.devicePixelRatio || 1) * 100) / 100))
  const whole = (length) => {
    let size = Math.floor(length)
    for (let tries = 0; tries < 40 && Math.abs(size * ratio - Math.round(size * ratio)) > 0.01; tries++) size--
    return size
  }
  // The screen too, so a page is told the real one (a Chrome without a window says 800 x 600).
  return { width: whole(bp.view.clientWidth), height: whole(bp.view.clientHeight), ratio, screenWidth: screen.width, screenHeight: screen.height }
}
function bpResize(now) {
  clearTimeout(bp.sizeTimer)
  const send = () => { if (!bp.panel.hidden) { bpSnap(); bpAgentPlace(); bpSend({ t: "resize", ...bpViewSize() }) } }
  if (now) send()
  else bp.sizeTimer = setTimeout(send, 150)
}
new ResizeObserver(() => bpResize(false)).observe(bp.view)
// Zooming this page, or moving the window to a screen of another density, changes the ratio but not always the size.
window.addEventListener("resize", () => bpResize(false))

/** The picture's corner on a whole screen pixel: the panel's own edge can fall between two. */
function bpSnap() {
  const ratio = window.devicePixelRatio || 1
  const box = bp.view.getBoundingClientRect()
  const dx = (Math.round(box.left * ratio) - box.left * ratio) / ratio
  const dy = (Math.round(box.top * ratio) - box.top * ratio) / ratio
  bp.screen.style.transform = Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001 ? `translate(${dx}px, ${dy}px)` : ""
}

/** A point on the picture as a point on the page. */
function bpPoint(event) {
  const box = bp.screen.getBoundingClientRect()
  const scale = box.width / bp.frame.width || 1
  return { x: Math.round((event.clientX - box.left) / scale), y: Math.round((event.clientY - box.top) / scale) }
}

/**
 * The model's cursor over the page, as Codex and Antigravity draw theirs: it glides to where the model moves, presses
 * or types, a ring shows each press, and the page has a green edge while the model is driving it. The page itself is
 * not touched - the server reads where it was pointed at (browser-panel.ts, watchAgent) and the drawing is here.
 */
const bpAgent = { driving: false, at: null, cursor: null, idle: 0, off: 0 }
function bpAgentDriving(on) {
  clearTimeout(bpAgent.off)
  if (on) {
    // Asked again with every browser tool: a Chrome started again mid-answer stops watching.
    bpSend({ t: "agentWatch", on: true })
    if (bpAgent.driving) return
    bpAgent.driving = true
    bp.view.classList.add("agent-driving")
    return
  }
  if (!bpAgent.driving) return
  // A little after the answer ends: the last press is read from the page a moment after it was made.
  bpAgent.off = setTimeout(() => {
    bpAgent.driving = false
    bpSend({ t: "agentWatch", on: false })
    bp.view.classList.remove("agent-driving")
    bpAgent.cursor?.classList.add("gone")
    bpAgent.at = null
  }, 1200)
}

function bpAgentPoint(message) {
  if (!bpAgent.driving || bp.panel.hidden) return
  if (!bpAgent.cursor) {
    const cursor = document.createElement("div")
    cursor.className = "bp-cursor gone"
    cursor.setAttribute("aria-hidden", "true")
    cursor.innerHTML = '<svg viewBox="0 0 20 22" width="25" height="27"><path d="M2.2 1.6 17 10.3l-6.6 1.4-3.6 6.2Z"/></svg><span>goblin</span>'
    bp.view.appendChild(cursor)
    bpAgent.cursor = cursor
  }
  bpAgent.at = { x: Number(message.x) || 0, y: Number(message.y) || 0 }
  const shown = bpAgent.cursor.classList.contains("gone")
  // Appearing, it starts where it is going rather than sliding in from wherever it last was.
  if (shown) bpAgent.cursor.classList.add("jump")
  bpAgentPlace()
  if (shown) { void bpAgent.cursor.offsetWidth; bpAgent.cursor.classList.remove("jump", "gone") }
  bpAgent.cursor.classList.remove("idle")
  clearTimeout(bpAgent.idle)
  bpAgent.idle = setTimeout(() => bpAgent.cursor?.classList.add("idle"), 5000)
  if (message.k === "down") {
    const where = bpAgentSpot(bpAgent.at)
    const ring = document.createElement("div")
    ring.className = "bp-press"
    ring.style.left = where.left + "px"
    ring.style.top = where.top + "px"
    bp.view.appendChild(ring)
    setTimeout(() => ring.remove(), 700)
    bpAgent.cursor.classList.remove("press")
    void bpAgent.cursor.offsetWidth
    bpAgent.cursor.classList.add("press")
  }
}

/** A point on the page as a point in the panel, where the picture of it is. */
function bpAgentSpot(at) {
  const box = bp.screen.getBoundingClientRect(), view = bp.view.getBoundingClientRect()
  const scale = box.width / bp.frame.width || 1
  return { left: box.left - view.left + at.x * scale, top: box.top - view.top + at.y * scale }
}
function bpAgentPlace() {
  if (!bpAgent.cursor || !bpAgent.at) return
  const where = bpAgentSpot(bpAgent.at)
  bpAgent.cursor.style.transform = `translate(${where.left}px, ${where.top}px)`
}

/** What was copied in the page, onto this computer's clipboard. */
function bpCopy(text) {
  if (!text) return
  const fallback = () => {
    const area = Object.assign(document.createElement("textarea"), { value: text })
    area.style.cssText = "position:fixed;opacity:0;pointer-events:none"
    document.body.appendChild(area)
    area.select()
    try { document.execCommand("copy") } catch {}
    area.remove()
    bp.view.focus()
  }
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(fallback)
  else fallback()
}

/** A dropdown's list, drawn here because the Chrome behind the panel has no window to draw it in. */
function bpShowChoices(message) {
  bpCloseChoices(false)
  const options = Array.isArray(message.options) ? message.options : []
  const menu = document.createElement("div")
  menu.className = "bp-choices"
  menu.setAttribute("role", "listbox")
  const box = bp.screen.getBoundingClientRect(), view = bp.view.getBoundingClientRect()
  const scale = box.width / bp.frame.width || 1
  const left = box.left - view.left + message.x * scale
  const top = box.top - view.top + message.y * scale
  const below = top + message.height * scale
  menu.style.left = Math.max(0, left) + "px"
  menu.style.minWidth = Math.max(80, message.width * scale) + "px"
  let group = ""
  const items = []
  options.forEach((option, index) => {
    if (option.group && option.group !== group) {
      group = option.group
      menu.appendChild(Object.assign(document.createElement("div"), { className: "bp-group", textContent: group }))
    }
    const item = document.createElement("div")
    item.className = "bp-choice" + (option.group ? " grouped" : "") + (option.disabled ? " off" : "")
    item.setAttribute("role", "option")
    item.textContent = option.label || "\u00a0"
    if (!option.disabled) {
      item.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); bpChoose(index) })
      item.addEventListener("mousemove", () => bpHighlight(index))
    }
    items[index] = item
    menu.appendChild(item)
  })
  bp.view.appendChild(menu)
  // Below the dropdown when it fits, else above it, as Chrome does.
  const room = bp.view.clientHeight
  const height = Math.min(menu.scrollHeight, Math.max(120, room * 0.6))
  menu.style.maxHeight = height + "px"
  menu.style.top = (below + height <= room || top < height ? Math.min(below, Math.max(0, room - height)) : top - height) + "px"
  bp.choices = { menu, items, options, index: message.selected }
  bpHighlight(message.selected)
}
function bpHighlight(index) {
  if (!bp.choices) return
  bp.choices.items.forEach((item, at) => item?.classList.toggle("on", at === index))
  bp.choices.index = index
  bp.choices.items[index]?.scrollIntoView({ block: "nearest" })
}
function bpChoose(index) {
  bpSend({ t: "choose", index })
  bpCloseChoices(false)
  bp.view.focus()
}
/** Closed without a choice (Escape, a click elsewhere): the page is told nothing changed. */
function bpCloseChoices(tell = true) {
  if (!bp.choices) return
  bp.choices.menu.remove()
  bp.choices = null
  if (tell) bpSend({ t: "choose", index: -1 })
}
function bpChoicesKey(event) {
  const { options, index } = bp.choices
  const step = (from, by) => { for (let at = from + by; at >= 0 && at < options.length; at += by) if (!options[at].disabled) return at; return from }
  if (event.key === "ArrowDown") bpHighlight(step(index, 1))
  else if (event.key === "ArrowUp") bpHighlight(step(index, -1))
  else if (event.key === "Home") bpHighlight(step(-1, 1))
  else if (event.key === "End") bpHighlight(step(options.length, -1))
  else if (event.key === "Enter" || event.key === " " || event.key === "Tab") { if (options[index] && !options[index].disabled) bpChoose(index); else bpCloseChoices() }
  else if (event.key === "Escape") bpCloseChoices()
  else if ([...event.key].length === 1) {
    // A letter jumps to the next choice starting with it.
    const letter = event.key.toLowerCase()
    for (let n = 1; n <= options.length; n++) {
      const at = (index + n) % options.length
      if (!options[at].disabled && String(options[at].label).trim().toLowerCase().startsWith(letter)) { bpHighlight(at); break }
    }
  }
}

/** A page's upload button: the files are picked here and handed to the page. */
function bpPickFiles(multiple) {
  const picker = Object.assign(document.createElement("input"), { type: "file", multiple: !!multiple })
  picker.addEventListener("change", async () => {
    const tokens = []
    for (const file of picker.files || []) {
      const answer = await fetch("/api/browser/file", { method: "POST", headers: { "x-file-name": encodeURIComponent(file.name) }, body: file }).then((r) => r.json()).catch(() => null)
      if (answer?.token) tokens.push(answer.token)
      else bpShowNote("Could not hand " + file.name + " to the page" + (answer?.error ? ": " + answer.error : ""))
    }
    bpSend({ t: "files", tokens })
  })
  picker.addEventListener("cancel", () => bpSend({ t: "files", tokens: [] }))
  picker.click()
}

function bpDownloaded(message) {
  const name = message.name || "a file"
  if (message.state === "started") bpShowNote("Downloading " + name + "…", 0)
  else if (message.state === "completed") bpShowNote("Downloaded " + name + " to " + message.folder)
  else bpShowNote("The download of " + name + " was cancelled")
}
function bpShowNote(text, ms = 7000) {
  clearTimeout(bp.noteTimer)
  bp.note.textContent = text
  bp.note.hidden = false
  if (ms) bp.noteTimer = setTimeout(() => { bp.note.hidden = true }, ms)
}
const bpModifiers = (event) => (event.altKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) | (event.metaKey ? 4 : 0) | (event.shiftKey ? 8 : 0)
const BP_BUTTONS = ["left", "middle", "right"]

// The mouse's side buttons are back and forward for the panel's page, not for this one.
const bpSideButton = (event) => event.button === 3 || event.button === 4
bp.screen.addEventListener("mousedown", (event) => {
  event.preventDefault()
  bp.view.focus()
  // A click outside an open dropdown list closes it, and goes no further - as in Chrome.
  if (bp.choices) { bpCloseChoices(); bp.swallowUp = true; return }
  if (bpSideButton(event)) return
  bpSend({ t: "mouse", type: "mousePressed", ...bpPoint(event), button: BP_BUTTONS[event.button] || "left", buttons: event.buttons, clickCount: event.detail || 1, modifiers: bpModifiers(event) })
})
bp.screen.addEventListener("mouseup", (event) => {
  if (bp.swallowUp) { bp.swallowUp = false; return }
  if (bpSideButton(event)) { event.preventDefault(); bpSend({ t: event.button === 3 ? "back" : "forward" }); return }
  bpSend({ t: "mouse", type: "mouseReleased", ...bpPoint(event), button: BP_BUTTONS[event.button] || "left", buttons: event.buttons, clickCount: event.detail || 1, modifiers: bpModifiers(event) })
})
bp.screen.addEventListener("mousemove", (event) => {
  // Hovers matter (menus open on them) but not sixty times a second.
  if (Date.now() - bp.lastMove < (event.buttons ? 16 : 50)) return
  bp.lastMove = Date.now()
  bpSend({ t: "mouse", type: "mouseMoved", ...bpPoint(event), button: event.buttons ? "left" : "none", buttons: event.buttons, modifiers: bpModifiers(event) })
})
bp.screen.addEventListener("contextmenu", (event) => event.preventDefault())
bp.view.addEventListener("wheel", (event) => {
  if (bp.choices?.menu.contains(event.target)) return
  event.preventDefault()
  if (bp.choices) bpCloseChoices()
  // A wheel counted in lines or pages (some mice, Firefox) is turned into pixels, as Chrome counts it.
  const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? bp.view.clientHeight : 1
  bpSend({ t: "wheel", ...bpPoint(event), dx: event.deltaX * unit, dy: event.deltaY * unit, modifiers: bpModifiers(event) })
}, { passive: false })

/** The browser's own shortcuts, for the panel's page: reload, the address bar, back and forward. */
function bpShortcut(event) {
  const ctrl = event.ctrlKey || event.metaKey
  const letter = event.key.toLowerCase()
  if (event.key === "F5" || (ctrl && !event.altKey && letter === "r")) { bpSend({ t: "reload", hard: event.shiftKey || (ctrl && event.key === "F5") }); return true }
  if ((ctrl && !event.altKey && !event.shiftKey && letter === "l") || (event.altKey && !ctrl && letter === "d") || event.key === "F6") { bp.url.focus(); bp.url.select(); return true }
  if (event.altKey && !ctrl && !event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) { bpSend({ t: event.key === "ArrowLeft" ? "back" : "forward" }); return true }
  return false
}

for (const type of ["keydown", "keyup"]) {
  bp.view.addEventListener(type, (event) => {
    // Keys typed in the page are the page's: the app's own shortcuts (Escape, Ctrl+O, Ctrl+`) do not see them.
    event.stopPropagation()
    if (event.isComposing || event.key === "Process") return
    if (bp.choices) { event.preventDefault(); if (type === "keydown") bpChoicesKey(event); return }
    const ctrl = event.ctrlKey || event.metaKey
    // Paste is left to the paste event, which carries the text (Ctrl+V, Shift+Insert).
    if ((ctrl && !event.altKey && event.key.toLowerCase() === "v") || (event.shiftKey && !ctrl && event.key === "Insert")) return
    if (type === "keydown" && bpShortcut(event)) { event.preventDefault(); return }
    event.preventDefault()
    bpSend({
      t: "key", type: type === "keydown" ? "keyDown" : "keyUp", key: event.key, code: event.code, keyCode: event.keyCode,
      location: event.location, repeat: event.repeat, altGraph: !!event.getModifierState?.("AltGraph"), modifiers: bpModifiers(event),
    })
  })
}
bp.view.addEventListener("paste", (event) => {
  const text = event.clipboardData?.getData("text/plain")
  if (text) { event.preventDefault(); bpSend({ t: "text", text }) }
})

document.getElementById("bp-nav").addEventListener("submit", (event) => {
  event.preventDefault()
  bpSend({ t: "navigate", url: bp.url.value })
  bp.view.focus()
})
document.getElementById("bp-back").onclick = () => bpSend({ t: "back" })
document.getElementById("bp-forward").onclick = () => bpSend({ t: "forward" })
document.getElementById("bp-reload").onclick = () => bpSend({ t: "reload" })
document.getElementById("bp-close").onclick = () => { bpSend({ t: "stop" }); bpHide() }
document.getElementById("bp-window").onclick = () => bpSend({ t: "window" })
document.getElementById("bp-hint-go").onclick = () => bpSend({ t: "window" })
bp.toggle.onclick = () => (bp.panel.hidden ? bpOpen(true) : bpHide())

// Drag the left edge to make it wider or narrower; the width is kept for next time.
document.getElementById("bp-resize").addEventListener("mousedown", (event) => {
  event.preventDefault()
  const startX = event.clientX
  const startWidth = bp.panel.getBoundingClientRect().width
  const move = (moved) => bp.panel.style.setProperty("--browser-width", Math.max(320, startWidth + startX - moved.clientX) + "px")
  const up = () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up); bpStore("cg-browser-width", String(Math.round(bp.panel.getBoundingClientRect().width))); bpResize(true) }
  document.addEventListener("mousemove", move)
  document.addEventListener("mouseup", up)
})

/** An address opened from the conversation: in a tab of its own, or in the empty one a fresh browser starts with. */
function bpVisit(url) {
  bpOpen(true)
  bpSend({ t: "visit", url })
}

/** The model reaching for the browser opens the panel, so what it does there is in view. */
function bpFollowTool(name) {
  if (name === "open_browser" || String(name).startsWith("mcp__browser__")) { if (bp.panel.hidden) bpOpen(false); else bpConnect(false) }
}
if (bpStore("cg-browser-open") === "true") bpOpen(true)

// --- voice input ------------------------------------------------------------------------------------------
// Click the microphone (or hold Space in an empty prompt) and speak; the words land in the prompt box to be
// read before they are sent. The browser records, the app's own server turns the recording into text with a
// model on this computer. Nothing is sent to a provider.
const micBtn = document.getElementById("mic")
const micTime = document.getElementById("mic-time")
let voiceRec = null // { stream, startedAt, hold, live, pcm, length, levels, capture, meter, ticker } (openVoice)
let voiceBusy = false

function voiceHint(text, label, action) {
  const hint = document.getElementById("hint")
  if (!hint) return
  hint.textContent = text
  if (!label) return
  const button = document.createElement("button")
  button.type = "button"
  button.className = "hint-action"
  button.textContent = label
  button.onclick = action
  hint.append(" ", button)
}
/** A recording that could not be turned into text (all of it, or from some point on), kept to try again. */
let voiceKept = null

/** `samples` (16 kHz, -1 to 1) as 16-bit mono WAV, which is what the speech model reads. */
function wavOf(samples) {
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const put = (at, text) => { for (let i = 0; i < text.length; i++) out.setUint8(at + i, text.charCodeAt(i)) }
  put(0, "RIFF"); out.setUint32(4, 36 + samples.length * 2, true); put(8, "WAVE"); put(12, "fmt ")
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, 16000, true)
  out.setUint32(28, 32000, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); put(36, "data"); out.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true)
  return out.buffer
}

/**
 * The microphone, kept as 16 kHz samples as it arrives, with how loud each 20 ms of it was. (It was recorded as
 * compressed audio and decoded whole for every look, which grew with every second spoken.) It is taken on the audio
 * thread (voice-capture.js), where a page or computer that is busy cannot spoil it.
 */
async function openCapture(stream) {
  const Ctx = window.AudioContext || window.webkitAudioContext
  const ctx = new Ctx()
  try {
    await ctx.audioWorklet.addModule("/voice-capture.js")
    const source = ctx.createMediaStreamSource(stream)
    const tap = new AudioWorkletNode(ctx, "cg-capture", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" })
    return { ctx, source, tap }
  } catch (error) {
    void ctx.close().catch(() => {})
    throw error
  }
}
function startCapture(capture, rec) {
  const { ctx, source, tap } = capture
  const mute = ctx.createGain()
  mute.gain.value = 0
  const ratio = ctx.sampleRate / 16000
  let rest = new Float32Array(0)
  const take = (fresh) => {
    const all = new Float32Array(rest.length + fresh.length)
    all.set(rest); all.set(fresh, rest.length)
    // Down to 16 kHz by averaging each output sample's span of input (a plain pick would alias).
    const count = Math.floor(all.length / ratio)
    if (rec.length + count > rec.pcm.length) { const grown = new Float32Array(Math.max(rec.pcm.length * 2, rec.length + count)); grown.set(rec.pcm.subarray(0, rec.length)); rec.pcm = grown }
    for (let k = 0; k < count; k++) {
      const a = Math.floor(k * ratio), b = Math.max(a + 1, Math.floor((k + 1) * ratio))
      let sum = 0
      for (let i = a; i < b; i++) sum += all[i]
      rec.pcm[rec.length + k] = sum / (b - a)
    }
    rest = all.slice(Math.floor(count * ratio))
    rec.length += count
    while (rec.levels.length * 320 + 320 <= rec.length) {
      const at = rec.levels.length * 320
      let sum = 0
      for (let i = at; i < at + 320; i++) sum += rec.pcm[i] * rec.pcm[i]
      rec.levels.push(Math.sqrt(sum / 320))
    }
  }
  // Resolved once the last of the sound has arrived: what the audio thread had not handed over yet is the last syllable.
  rec.ended = new Promise((done) => { tap.port.onmessage = (event) => event.data === "end" ? done() : take(event.data) })
  source.connect(tap); tap.connect(mute); mute.connect(ctx.destination)
  rec.capture = capture
}
function stopCapture(rec) {
  if (!rec?.capture) return
  const { ctx, source, tap } = rec.capture
  rec.capture = null
  tap.port.postMessage("stop")
  rec.ended = Promise.race([rec.ended, new Promise((late) => setTimeout(late, 500))])
  void rec.ended.then(() => {
    tap.port.onmessage = null
    try { source.disconnect() } catch {}
    void ctx.close().catch(() => {})
  })
}

/**
 * Where the speech pauses after sample `from`: the rule of pauseSplits in voice-cleanup.ts, kept alike. A stretch ends
 * at 0.4 s quieter than the room's own noise (the quietest fifth of everything heard so far); one with no pause is cut
 * at its quietest moment after 20 s, so the open tail never grows without end.
 */
function liveCuts(rec, from) {
  const { levels } = rec
  if (levels.length < 50) return []
  const floor = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.2)]
  const quiet = Math.max(0.004, floor * 2.5)
  const cuts = []
  let start = Math.floor(from / 320), run = 0, voiced = 0
  for (let f = start; f < levels.length; f++) {
    if (levels[f] < quiet) run++
    else { run = 0; voiced++ }
    if (run >= 20 && voiced > 10 && f - start >= 50) {
      const cut = f - Math.floor(run / 2)
      cuts.push(cut * 320); start = cut; run = 0; voiced = 0
    } else if (f - start >= 1000) {
      let best = start + 50
      for (let g = best; g <= f; g++) if (levels[g] < levels[best]) best = g
      cuts.push(best * 320); start = best; run = 0; voiced = 0
    }
  }
  return cuts
}

/**
 * How loud the microphone is hearing you, 0 to 1, as --level on the button: its halo swells as you speak, so
 * you can see it is listening before any words come back. Rises at once, falls away gently.
 */
function startVoiceMeter(stream) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    const ctx = new Ctx()
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 512
    ctx.createMediaStreamSource(stream).connect(analyser)
    const samples = new Uint8Array(analyser.fftSize)
    const meter = { ctx, frame: 0, level: 0 }
    const tick = () => {
      analyser.getByteTimeDomainData(samples)
      let sum = 0
      for (const sample of samples) { const x = (sample - 128) / 128; sum += x * x }
      meter.level = Math.max(Math.min(1, Math.sqrt(sum / samples.length) * 5), meter.level * 0.86)
      micBtn.style.setProperty("--level", meter.level.toFixed(3))
      meter.frame = requestAnimationFrame(tick)
    }
    meter.frame = requestAnimationFrame(tick)
    return meter
  } catch { return null }
}
function stopVoiceMeter(meter) {
  if (meter) { cancelAnimationFrame(meter.frame); void meter.ctx.close().catch(() => {}) }
  micBtn.style.removeProperty("--level")
}

function endVoiceUi() {
  if (voiceRec) { clearInterval(voiceRec.ticker); clearTimeout(voiceRec.live.timer); stopCapture(voiceRec); stopVoiceMeter(voiceRec.meter); voiceRec.stream.getTracks().forEach((track) => track.stop()) }
  voiceRec = null
  input.readOnly = false
  input.classList.remove("dictating")
  micBtn.classList.remove("listening")
  micBtn.setAttribute("aria-pressed", "false")
  micTime.hidden = true
}

// Opening the microphone takes a moment (asking this app's server, then the browser, which may first ask you).
// A second click, or Space still held, in that moment opened it a second time, and the first stream was never
// closed: the browser kept showing it recording after a discard.
let voiceStarting = false
// Said in that moment: not after all (a click again, Space let go, Esc). It was ignored, and the microphone came on.
let voiceDropped = false
// A click while the last recording is still being turned into text: record again straight after.
let voiceNext = false
async function startVoice(hold = false) {
  if (voiceRec || voiceBusy || voiceStarting) return
  voiceStarting = true
  voiceDropped = false
  try { await openVoice(hold) } finally { voiceStarting = false }
}
async function openVoice(hold) {
  const state = await fetch("/api/voice").then((r) => r.json()).catch(() => null)
  if (!state) { voiceHint("voice input is not available right now"); return }
  if (!state.ready) { openVoiceSetup(state); return }
  if (!navigator.mediaDevices?.getUserMedia || !(window.AudioContext || window.webkitAudioContext)) { voiceHint("this browser cannot record audio"); return }
  let stream
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }) }
  catch { voiceHint("the microphone is blocked - allow it for this page, then try again"); return }
  let capture
  try { capture = await openCapture(stream) } catch { stream.getTracks().forEach((track) => track.stop()); voiceHint("this browser cannot record audio"); return }
  if (voiceDropped) {
    stream.getTracks().forEach((track) => track.stop())
    void capture.ctx.close().catch(() => {})
    voiceHint(hold ? "that was too short - hold Space while you speak" : "recording discarded")
    return
  }
  const startedAt = Date.now()
  // Where the words go: at the caret, after a space if needed. While you talk they are written there as heard (the
  // box is read-only meanwhile, so nothing typed shifts them). parts: the stretches before a pause, heard for good;
  // tail: the open stretch, heard again each look; closed: where the open stretch starts.
  const at = input.selectionStart ?? input.value.length
  const before = input.value.slice(0, at)
  const live = { start: at, length: 0, lead: before && !/\s$/.test(before) ? " " : "", timer: 0, step: null, parts: [], tail: "", closed: 0, problem: "" }
  voiceRec = { stream, startedAt, hold, live, pcm: new Float32Array(16000 * 30), length: 0, levels: [], capture: null,
    ticker: setInterval(() => { micTime.textContent = Math.floor((Date.now() - startedAt) / 1000) + "s" }, 250) }
  startCapture(capture, voiceRec)
  // The microphone was unplugged, or another program took it: what was said until then is still worth having.
  const rec = voiceRec
  stream.getAudioTracks()[0].onended = () => { if (voiceRec === rec) { live.unplugged = true; void finishVoice() } }
  input.readOnly = true
  input.classList.add("dictating")
  // The model loads while you talk, so the first words come sooner.
  void fetch("/api/voice/warm", { method: "POST" }).catch(() => {})
  scheduleLiveText(voiceRec)
  voiceRec.meter = motionOn() ? startVoiceMeter(stream) : null
  micBtn.classList.add("listening")
  micBtn.setAttribute("aria-pressed", "true")
  micTime.textContent = "0s"; micTime.hidden = false
  voiceHint(listeningHint(hold))
}
const listeningHint = (hold) => hold ? "listening - let go of Space to finish" : "listening - click the microphone or press Enter to finish, Esc to discard"

/** The words heard so far, written where they will go, as provisional text. */
function showLiveText(rec, text) {
  const { live } = rec
  const piece = text ? live.lead + text : ""
  input.setRangeText(piece, live.start, live.start + live.length, "end")
  live.length = piece.length
  updateSendButton()
}
const liveWords = (live) => [...live.parts, live.tail].filter(Boolean).join(" ")

/** A stretch of the recording turned into text: "" if nothing was said in it, null if it could not be done (and why is kept). */
async function hear(rec, from, to) {
  try {
    const result = await fetch("/api/voice/transcribe", { method: "POST", headers: { "content-type": "audio/wav" }, body: wavOf(rec.pcm.subarray(from, to)) }).then((r) => r.json())
    if (typeof result.text === "string") return result.text.trim()
    rec.live.problem = result.message || "That could not be turned into text."
  } catch { rec.live.problem = "CodeGoblin is not answering." }
  return null
}

/**
 * One look, as Gemini does it while you talk: each stretch that has ended in a pause is turned into text once and
 * kept, then the open tail is turned into text again and everything is shown. A look costs about the same however long
 * you have been talking (test/voice-eval/live-bench.ts: a steady ~0.4 of one core, against two cores and climbing
 * when the whole recording was redone each time), and stopping waits only for the tail. Looks never overlap.
 * A stretch that fails (no memory for the model, the server away) ends the look where it is, and the next look starts
 * there again: passed over, it was a hole in what you said that nothing mentioned.
 */
function liveStep(rec, last = false) {
  const { live } = rec
  const run = async () => {
    live.failed = false
    for (const cut of liveCuts(rec, live.closed)) {
      if (cut <= live.closed) continue
      const words = await hear(rec, live.closed, cut)
      if (words === null) { live.failed = true; live.tail = ""; return }
      live.parts.push(words); live.closed = cut; live.tail = ""
    }
    const end = rec.length
    if (end - live.closed > 16000 * (last ? 0.1 : 0.3)) {
      const words = await hear(rec, live.closed, end)
      if (words === null) { live.failed = true; if (last) live.tail = ""; return }
      live.tail = words
    }
    if (!last && voiceRec === rec) showLiveText(rec, liveWords(live))
  }
  live.step = (live.step ?? Promise.resolve()).then(run, run)
  return live.step
}
function scheduleLiveText(rec, wait = 1100) {
  rec.live.timer = setTimeout(async () => {
    if (voiceRec !== rec || voiceBusy) return
    const started = performance.now()
    await liveStep(rec)
    if (voiceRec !== rec || voiceBusy) return
    if (rec.live.failed !== Boolean(rec.live.told)) {
      rec.live.told = rec.live.failed
      voiceHint(rec.live.failed ? "still listening, and nothing is lost - the text is held up: " + rec.live.problem : listeningHint(rec.hold))
    }
    // On a busy computer a look takes longer, and is taken less often: never more than half the time.
    scheduleLiveText(rec, rec.live.failed ? 4000 : Math.max(1100, Math.min(8000, performance.now() - started)))
  }, wait)
}

function cancelVoice() {
  if (!voiceRec) return
  stopCapture(voiceRec)
  showLiveText(voiceRec, "")
  endVoiceUi()
  voiceHint("recording discarded")
}

/**
 * Puts the final words where the live ones were, as an edit the box can undo: the words as heard go in first, then
 * the tidied ones over them, so Ctrl+Z gives back exactly what was heard (and once more, the box as it was before).
 */
function settleSpoken(live, heard, tidied) {
  input.readOnly = false
  input.focus()
  const put = (text) => {
    const piece = text ? live.lead + text : ""
    input.setSelectionRange(live.start, live.start + live.length)
    // insertText goes on the box's own undo list; setRangeText (the fallback) does not.
    if (!document.execCommand("insertText", false, piece)) input.setRangeText(piece, live.start, live.start + live.length, "end")
    live.length = piece.length
  }
  put(heard)
  if (tidied && tidied !== heard) put(tidied)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

async function finishVoice() {
  if (!voiceRec || voiceBusy) return
  const rec = voiceRec
  stopCapture(rec)
  endVoiceUi()
  await settleVoice(rec)
}

/** The recording that was kept, tried again: what it had not got to goes in at the caret. */
async function retryVoice() {
  const rec = voiceKept
  if (voiceRec || voiceBusy) return
  if (!rec) { voiceHint("there is no recording to try again"); return }
  voiceKept = null
  const at = input.selectionStart ?? input.value.length
  const before = input.value.slice(0, at)
  Object.assign(rec.live, { start: at, length: 0, lead: before && !/\s$/.test(before) ? " " : "", parts: [], tail: "", problem: "", step: null })
  await settleVoice(rec)
}

async function settleVoice(rec) {
  const { live } = rec
  voiceBusy = true
  micBtn.classList.add("busy")
  // Still locked until the final words are in: typed meanwhile, they would be written over.
  input.readOnly = true
  input.classList.add("dictating")
  voiceHint("turning speech into text…")
  const slow = setTimeout(() => voiceHint("still turning speech into text - the computer is busy; your recording is safe"), 6000)
  try {
    // The last look: stretches ended since the one before, then the tail to the very end.
    await rec.ended
    await liveStep(rec, true)
    clearTimeout(slow)
    const heard = liveWords(live)
    if (live.failed) voiceKept = rec
    const keep = () => voiceHint((heard ? "that is as far as it got: " : "") + live.problem + " Your recording is kept.", "Try again", () => void retryVoice())
    if (!heard) {
      settleSpoken(live, "", "")
      if (live.failed) keep()
      else voiceHint(live.unplugged ? "the microphone was disconnected before anything was heard" : "heard nothing - is the microphone on?")
      return
    }
    // Tidied with the conversation's own words and the project's file names (voice-cleanup.ts on the server).
    const result = await fetch("/api/voice/tidy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ heard, parts: [...live.parts, live.tail], session: sessionId || "" }) })
      .then((r) => r.json()).catch(() => ({ text: heard }))
    const tidied = typeof result.text === "string" && result.text ? result.text : heard
    settleSpoken(live, heard, tidied)
    if (live.failed) keep()
    else voiceHint(live.unplugged ? "the microphone was disconnected - this is what was heard until then" : tidied !== heard
      ? "from your voice - read it over, then Enter sends it (tidied: Ctrl+Z shows it as heard)"
      : "from your voice - read it over, then Enter sends it")
  } catch {
    voiceKept = rec
    voiceHint("could not turn that recording into text. It is kept.", "Try again", () => void retryVoice())
  } finally {
    clearTimeout(slow)
    voiceBusy = false
    input.readOnly = false
    input.classList.remove("dictating")
    micBtn.classList.remove("busy")
    if (voiceNext) { voiceNext = false; void startVoice(false) }
  }
}

/** What voice needs, before anything is downloaded; then the download, with its progress. */
function openVoiceSetup(state) {
  let dialog = document.getElementById("voice-setup")
  if (!dialog) {
    dialog = document.createElement("dialog")
    dialog.id = "voice-setup"
    dialog.className = "voice-setup"
    document.body.appendChild(dialog)
  }
  let poll
  const close = () => { clearInterval(poll); dialog.close() }
  const button = (row, label, run, primary) => { const made = document.createElement("button"); made.type = "button"; made.textContent = label; if (primary) made.className = "primary"; made.onclick = run; row.appendChild(made); return made }
  const draw = (now) => {
    dialog.textContent = ""
    const add = (tag, text, cls) => { const node = document.createElement(tag); if (cls) node.className = cls; node.textContent = text; dialog.appendChild(node); return node }
    add("h2", "Voice input")
    if (!now.runtime) {
      add("p", "Voice input is not available on this computer. Its speech engine is made for Windows, Linux and macOS on Apple chips (x64 and arm64).")
      button(add("div", "", "row"), "Close", close)
      return
    }
    if (now.ready) {
      add("p", "Voice input is ready. Click the microphone, or hold Space in an empty prompt, and speak.")
      button(add("div", "", "row"), "Done", close, true)
      clearInterval(poll)
      return
    }
    add("p", "Speak instead of typing. Speech is turned into text on this computer by a small model (SenseVoice); nothing you say is sent anywhere.")
    if (now.preparing) {
      const bar = document.createElement("progress"); bar.max = now.preparing.total; bar.value = now.preparing.received; dialog.appendChild(bar)
      add("p", "Downloading the " + now.preparing.label + ": " + Math.floor((now.preparing.received / now.preparing.total) * 100) + "% of " + now.needs.download)
      const row = add("div", "", "row")
      button(row, "Stop", () => { void fetch("/api/voice/cancel", { method: "POST" }) })
      button(row, "Keep going in the background", close)
      return
    }
    const list = document.createElement("dl")
    for (const [name, value] of [["Download", now.needs.download + ", once" + (now.engine ? "" : " (the speech model, and its 10 MB engine)")], ["Disk", now.needs.disk], ["Memory", now.needs.memory], ["Takes", now.needs.time], ["Languages", "English, Chinese, Cantonese, Japanese, Korean"]]) {
      const dt = document.createElement("dt"); dt.textContent = name
      const dd = document.createElement("dd"); dd.textContent = value
      list.append(dt, dd)
    }
    dialog.appendChild(list)
    if (now.problem) add("p", "Last try: " + now.problem)
    const row = add("div", "", "row")
    button(row, "Later", close)
    button(row, "Download and set up", async () => {
      const started = await fetch("/api/voice/prepare", { method: "POST" }).then((r) => r.json()).catch(() => null)
      if (started && started.message) { add("p", started.message); return }
      void refresh()
      clearInterval(poll)
      poll = setInterval(refresh, 1000)
    }, true)
  }
  const refresh = async () => { const now = await fetch("/api/voice").then((r) => r.json()).catch(() => null); if (now && dialog.open) draw(now) }
  draw(state)
  dialog.addEventListener("close", () => clearInterval(poll), { once: true })
  if (!dialog.open) dialog.showModal()
  if (state.preparing) poll = setInterval(refresh, 1000)
}

micBtn.addEventListener("click", () => {
  if (voiceRec) void finishVoice()
  else if (voiceStarting) voiceDropped = !voiceDropped
  else if (voiceBusy) voiceNext = !voiceNext
  else void startVoice(false)
})

// Holding Space in an empty prompt records; letting go finishes. A browser does say when a key is released,
// and marks the repeats of a held key, so a tap of the bar is still just a space.
let spaceRepeats = 0, voiceHeld = false
// While recording, Enter finishes and Esc discards wherever the focus is - after a click on the microphone it is on
// the microphone, and these keys did nothing there although the hint offered them. (A dialog keeps its own keys.)
window.addEventListener("keydown", (event) => {
  if (voiceStarting && event.key === "Escape") voiceDropped = true
  if (!voiceRec || document.querySelector("dialog[open]")) return
  if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); cancelVoice() }
  // Ctrl+Enter too: it would send the live words now, half heard; it finishes the recording first, as Enter does.
  else if (event.key === "Enter") { event.preventDefault(); event.stopImmediatePropagation(); void finishVoice() }
}, true)
input.addEventListener("keydown", (event) => {
  if (voiceRec) {
    if (event.key === " ") event.preventDefault()
    return
  }
  if (event.key !== " " || !event.repeat) { spaceRepeats = 0; return }
  if (input.value.trim()) return
  event.preventDefault()
  if (++spaceRepeats === 3) { input.value = ""; input.dispatchEvent(new Event("input", { bubbles: true })); voiceHeld = true; void startVoice(true) }
}, true)
input.addEventListener("keyup", (event) => {
  if (event.key !== " ") return
  spaceRepeats = 0
  const held = voiceHeld
  voiceHeld = false
  if (voiceRec && voiceRec.hold) void finishVoice()
  else if (voiceStarting && held) voiceDropped = true
}, true)

// --- background jobs ------------------------------------------------------------------------------------
// Commands the model left running (a dev server, a watcher). The chip under the prompt says how many are
// running; /jobs or a click on it lists them, with their last output and a Stop button each.
const jobsChip = document.getElementById("jobs-chip")
let jobsPoll = null

async function refreshJobs() {
  const data = await fetch("/api/jobs", { cache: "no-store" }).then((r) => r.json()).catch(() => null)
  const count = data ? data.jobs.filter((job) => job.running).length : 0
  jobsChip.hidden = !count
  jobsChip.textContent = count + (count === 1 ? " job running" : " jobs running")
  // Watched only while something runs, so an idle page asks for nothing.
  if (count && !jobsPoll) jobsPoll = setInterval(refreshJobs, 5000)
  if (!count && jobsPoll) { clearInterval(jobsPoll); jobsPoll = null }
  if (data && count < jobsRunningBefore) void wakeForEndedJobs()
  if (data) jobsRunningBefore = count
  return data
}

/**
 * A background job has ended and nothing is being answered: tell the model, so the work carries on without
 * anyone asking. Not while something is typed or an answer is running, and at most four times in a row
 * without a message from the person - a job that starts a job cannot run on by itself for ever.
 */
let jobsRunningBefore = 0
let jobWakes = 0
let jobWaking = false
/** The notice drawn for that message in place of a "you" turn. */
let jobWakeShown = ""
async function wakeForEndedJobs() {
  if (busy || input.value.trim() || document.querySelector("dialog[open]")) return
  if (jobWakes >= 4) { note("A background job ended. Say something to carry on (four in a row were followed up automatically)."); return }
  const result = await fetch("/api/jobs/ended", { method: "POST" }).then((r) => r.json()).catch(() => null)
  if (!result?.note || busy || input.value.trim()) return
  jobWakes++
  jobWaking = true
  jobWakeShown = result.display || ""
  await sendText(result.text || result.note)
}

function jobAge(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000))
  return seconds < 60 ? seconds + "s" : seconds < 3600 ? Math.floor(seconds / 60) + "m" : Math.floor(seconds / 3600) + "h " + Math.floor((seconds % 3600) / 60) + "m"
}

async function openJobsDialog() {
  const modal = makeDialog("Background jobs")
  modal.classList.add("jobs")
  const list = document.createElement("div")
  modal.append(list)
  const stop = async (body) => { await fetch("/api/jobs/stop", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null); await draw() }
  const draw = async () => {
    const data = await refreshJobs()
    if (!modal.isConnected) return
    list.textContent = ""
    const say = (text) => { const p = document.createElement("p"); p.textContent = text; list.append(p); return p }
    if (!data) { say("Could not reach the server."); return }
    if (!data.jobs.length) { say("No background jobs. The model starts one when a command should keep running - a dev server, a watcher, a long build. They end when CG-Next closes."); return }
    const live = data.jobs.filter((job) => job.running)
    say(live.length ? live.length + " running. They end when CG-Next closes." : "None running now.")
    for (const job of [...data.jobs].reverse()) {
      const card = document.createElement("div"); card.className = "job" + (job.running ? " running" : "")
      const head = document.createElement("div"); head.className = "job-head"
      const name = document.createElement("code"); name.textContent = job.command
      const state = document.createElement("span")
      state.textContent = job.id + " · " + (job.running ? "running " + jobAge(Date.now() - job.startedAt) : job.stopped ? "stopped" : job.exitCode === 0 ? "finished" : "ended, exit code " + (job.exitCode ?? "unknown"))
      head.append(name, state)
      if (job.running) { const button = document.createElement("button"); button.textContent = "Stop"; button.setAttribute("aria-label", "Stop " + job.id); button.onclick = () => { button.disabled = true; void stop({ id: job.id }) }; head.append(button) }
      const out = document.createElement("pre"); out.textContent = job.tail || "(no output)"
      card.append(head, out); list.append(card)
      out.scrollTop = out.scrollHeight
    }
    if (live.length > 1) { const all = document.createElement("button"); all.textContent = "Stop all " + live.length; all.onclick = () => { all.disabled = true; void stop({ all: true }) }; list.append(all) }
  }
  await draw()
  const ticker = setInterval(() => { if (modal.isConnected) void draw(); else clearInterval(ticker) }, 2000)
  modal.addEventListener("close", () => clearInterval(ticker), { once: true })
}

jobsChip.addEventListener("click", () => void openJobsDialog())
void refreshJobs()
