// T355.1: the checks see the fault they are there for: each is planted in the page and must be red.
import { describe, expect, it } from "vitest";
import { MEASURE, OWN, SETTINGS, WIDTHS, choose, faults, frameOf, inWorld, look, open, preview, save, stage, visitorPage, type Seen, type State, type World } from "./helpers/dyn-t355-1";
const css = (rule: string) => `{ const s = document.createElement("style"); s.id = "t355"; s.textContent = ${JSON.stringify(rule)}; document.head.append(s); }`, off = `document.getElementById("t355")?.remove()`;
async function planted(w: World, now: State, rule: string, where: "preview" | "visitor"): Promise<State> { const f = where === "preview" ? await frameOf(w) : visitorPage(w); await f.evaluate(css(rule)); const seen = await f.evaluate(MEASURE) as Seen; await f.evaluate(off); return where === "preview" ? { ...now, canvas: seen } : { ...now, visitor: seen }; }
const PLANT: Record<string, [string, string, string]> = { // [the choice it is about, what stands there instead, a change of another part]
  "T355.1-1": ["Success", "[data-frame-region=background]{background:#123456!important}", "[data-frame-region=footer] *{color:#123456!important}"], "T355.1-2": [OWN, "[data-frame-region=free_text] *{color:#123456!important}", "[data-frame-region=footer] *{color:#123456!important}"],
  "T355.1-3": ["Large", "[data-frame-region=free_text] *{font-size:33px!important}", "[data-frame-region=footer] *{font-size:33px!important}"], "T355.1-4": ["Left", "[data-frame-region=free_text] *{text-align:right!important}", "[data-frame-region=footer] *{color:#123456!important}"],
  "T355.1-5": ["Left", "[data-frame-region=image]{text-align:right!important;max-width:none!important;margin:0!important}", "[data-frame-region=free_text] *{color:#123456!important}"], "T355.1-6": ["Large", "[data-frame-region=footer] *{font-size:33px!important}", "[data-frame-region=free_text] *{font-size:33px!important}"],
};
describe("planted faults", () => { for (const width of WIDTHS) it(`T355.1-1 to T355.1-6 ${width} self test: every check is red for its own fault`, { timeout: 200_000 }, () => inWorld(width, {}, async w => {
  await stage(w); const missed: string[] = []; let red = 0;
  for (const s of SETTINGS) { const [option, wrong, other] = PLANT[s.id]!; await open(w, s.screen); const was = await look(w, s); await choose(w, s, option); await save(w); const now = await look(w, s), old = faults(s, option, now, was);
    const see = (what: string, x: State, word: RegExp) => { if (faults(s, option, x, was).some(f => word.test(f) && !old.includes(f))) red++; else missed.push(`${s.id}: ${what}`); };
    for (const where of ["preview", "visitor"] as const) { see(`${where} draws another`, await planted(w, now, wrong, where), /preview draws/); see(`${where} changes another part`, await planted(w, now, other, where), /changed too/); }
    const path = Object.keys(now.store).find(k => s.path.test(k)); if (!path) { missed.push(`${s.id}: nothing stored`); continue; } const twin = { ...now.store, [s.id === "T355.1-1" ? "theme." + path : path + ""]: now.store[path]! };
    const second: Record<string, string> = { "T355.1-2": "theme.looks.body_text.text.colour", "T355.1-3": "theme.looks.body_text.text.size", "T355.1-4": "theme.looks.body_text.place.frame_align.items.9", "T355.1-5": "theme.looks.frame_image.place.frame_align.items.9" }; if (second[s.id]) { twin[second[s.id]!] = '"x"'; see("stored a second time", { ...now, store: twin }, /stored 2 times/); }
    const none = { ...now.store }; delete none[path]; see("not stored", { ...now, store: none }, /stored 0 times/); see("something else stored", { ...now, store: { ...now.store, "back.label": '"Zed"' } }, /something else is stored/);
    const next = s.opts.find(o => o !== option && o !== "Success")!; await choose(w, s, next); see("the panel names another", { ...now, panel: (await look(w, s, now.visitor)).panel }, /panel says/); await choose(w, s, option); await save(w); await preview(w);
  }
  process.stdout.write(`[t355] self test ${width}: ${red} planted faults seen red, missed ${missed.length}\n`); expect(missed, missed.join("\n")).toEqual([]);
})); });
