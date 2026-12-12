/**
 * Terminal control, written directly rather than pulled from a framework.
 *
 * Colours come from core/theme, which the browser reads too, so /theme
 * means the same thing in either surface.
 */

import { paletteOf, DEFAULT_THEME } from "../core/theme"

const ESC = "\x1b["

export const ansi = {
  clear: `${ESC}2J${ESC}H`,
  hideCursor: `${ESC}?25l`,
  showCursor: `${ESC}?25h`,
  altScreen: `${ESC}?1049h`,
  mainScreen: `${ESC}?1049l`,
  /**
   * Auto-wrap off while the app draws, back on when it hands the terminal back. Every line of a frame is cut to the
   * width first, but a character measured narrower than the terminal draws it made a line one column too long; with
   * wrap on, that line took two rows, the whole frame scrolled up one and the caret and a selection sat a row too high.
   * With it off, such a line loses its last column instead and nothing else moves.
   */
  wrapOff: `${ESC}?7l`,
  wrapOn: `${ESC}?7h`,
  moveTo: (row: number, col: number) => `${ESC}${row};${col}H`,
  reset: `${ESC}0m`,
  /**
   * Turn OFF alternate scroll, and ask for no mouse reporting at all.
   *
   * Mouse reporting would give the app the wheel - and, unavoidably, the drag
   * with it, which is the terminal own text selection. Taking the wheel cost
   * the ability to highlight anything at all, which is a bad trade: reading
   * and copying output matters more than scrolling with a wheel.
   *
   * So the mouse stays entirely the terminal own. Alternate scroll (1007) is
   * what turns the wheel into arrow keys on the alternate screen, and those
   * arrows landed in the composer as prompt history - disabling it makes the
   * wheel do nothing rather than do damage. Scrolling moved to the keyboard.
   */
  /**
   * Bracketed paste: the terminal wraps pasted text in ESC[200~ ... ESC[201~.
   *
   * Without it a paste is indistinguishable from very fast typing, so a
   * hundred lines arrive as a hundred lines of keystrokes - newlines and
   * all, which submit the half-arrived prompt again and again.
   */
  pasteOn: `${ESC}?2004h`,
  pasteOff: `${ESC}?2004l`,
  /** Button, wheel and drag reporting, SGR encoded - the app takes the mouse. */
  takeMouse: `${ESC}?1002h${ESC}?1006h`,
  ownMouse: `${ESC}?1007l`,
  releaseMouse: `${ESC}?1007h`,
}

/** 24-bit colour. Every modern terminal supports it. */
export const rgb = (r: number, g: number, b: number) => `${ESC}38;2;${r};${g};${b}m`
/** The same, as a background. */
export const rgbOn = (r: number, g: number, b: number) => `${ESC}48;2;${r};${g};${b}m`
export const bold = `${ESC}1m`
export const dim = `${ESC}2m`
/** Reverse video, for a selected span in the composer. */
export const invert = `${ESC}7m`
export const noInvert = `${ESC}27m`

const channels = (value: string): [number, number, number] => [
  parseInt(value.slice(1, 3), 16),
  parseInt(value.slice(3, 5), 16),
  parseInt(value.slice(5, 7), 16),
]

const hex = (value: string) => rgb(...channels(value))
const hexOn = (value: string) => rgbOn(...channels(value))

/**
 * The colours in use, as ready-made escape sequences.
 *
 * Mutated in place by applyTheme rather than replaced, because every module
 * that draws holds a reference to this object - swapping it would leave half
 * the screen painted in the old theme.
 */
export const theme = {
  goblin: "",
  goblinBright: "",
  gold: "",
  text: "",
  muted: "",
  border: "",
  borderStrong: "",
  error: "",
  warning: "",
  /**
   * The ground everything is drawn on.
   *
   * Themes used to set foregrounds only, so switching one changed a few
   * accents and left the dominant surface - the whole screen - exactly as it
   * was. Every palette's greens are green and its golds are gold, so the
   * honest report was that /theme did nothing. Painting step1 is what makes
   * the difference visible, and it is the difference the palette was
   * describing all along.
   */
  ground: "",
}

export function applyTheme(name: string) {
  const palette = paletteOf(name)
  theme.goblin = hex(palette.green)
  theme.goblinBright = hex(palette.greenBright)
  theme.gold = hex(palette.gold)
  theme.text = hex(palette.step12)
  theme.muted = hex(palette.step11)
  theme.border = hex(palette.step5)
  theme.borderStrong = hex(palette.step7)
  theme.error = hex(palette.red)
  theme.warning = hex(palette.orange)
  theme.ground = hexOn(palette.step1)

  // Reset has to put the ground back. ESC[0m clears the background along with
  // everything else, and there are ninety-odd resets in a frame - without
  // this the theme would survive only until the first coloured word ended.
  ansi.reset = `${ESC}0m` + theme.ground
}

applyTheme(DEFAULT_THEME)
