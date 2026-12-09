/**
 * The chosen theme, written into the page before it is sent. It used to come with the settings, in the same
 * answer as the commands, the models and the project's files: the page drew in the default colours first and
 * changed to the chosen ones a second or so later. The page then sets the same colours itself (applyPalette in
 * app.js), and those win from then on.
 */
import { effectiveTheme, paletteOf, type Appearance, type Palette } from "../core/theme"

/** The properties applyPalette sets in app.js, by the same names. */
function properties(palette: Palette): string {
  return [
    ["--step1", palette.step1], ["--step2", palette.step2], ["--step3", palette.step3], ["--step5", palette.step5],
    ["--step7", palette.step7], ["--step11", palette.step11], ["--step12", palette.step12], ["--goblin", palette.green],
    ["--goblin-bright", palette.greenBright], ["--gold", palette.gold], ["--red", palette.red], ["--orange", palette.orange],
  ].map(([name, value]) => name + ":" + value).join(";")
}

/** A light page by its background's brightness, as applyPalette decides. */
export function looksLight(palette: Palette): boolean {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(palette.step1.slice(at, at + 2), 16)) as [number, number, number]
  return (r * 299 + g * 587 + b * 114) / 1000 > 140
}

/** The page with its look in it: after the page's own style, so it wins over the default colours there. */
export function withLook(page: string, settings: { theme: string; appearance: Appearance }): string {
  const dark = paletteOf(effectiveTheme(settings.theme, settings.appearance, false))
  const light = paletteOf(effectiveTheme(settings.theme, settings.appearance, true))
  // "System" follows the computer, which only the browser knows: both, chosen by the browser.
  const style = ":root{" + properties(dark) + "}" + (light === dark ? "" : "@media (prefers-color-scheme: light){:root{" + properties(light) + "}}")
  // The body's light class tunes shadows and the sidebar; it is known here unless the computer decides.
  const body = light === dark && looksLight(dark) ? '<body class="light">' : ""
  const at = page.indexOf("</style>")
  if (at < 0) return page
  const end = at + "</style>".length
  return page.slice(0, end) + '\n<style id="look">' + style + "</style>" + body + page.slice(end)
}
