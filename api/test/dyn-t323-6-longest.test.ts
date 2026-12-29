// @ts-nocheck -- its measurements run inside the page, and this build has no DOM types.
// T323-longest: Screen settings and Section with 'A pop-up' chosen, every fold open, every option on and the longest text in every box, all at once, nothing saved,
// at 390 and 1280: nothing cut, overlapping or alone on its own row. The measuring is that of dyn-t338-6-longest.
// The unit 'ms (0–5000)' already stands beside each box: a wide box alone is no fault here, only what is cut, overlaps or stands alone.
// What touches none of the nine settings is older than this order: printed with OLD, not red.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { openKit } from "./helpers/t02-nothing-lost";
import { questions } from "./helpers/dyn-t323-asked";
import { panel, toPanel } from "./helpers/dyn-t308-page";
import { funnel, N, say, Stage, type Kit } from "./helpers/dyn-t323-save";
import { control, LIB, look, mark, MARKED, NINE, names9, pick, PLANTS, tell } from "./helpers/dyn-t323-look";

const RULES = ["cut", "overlapping", "alone on its own row"];
async function longest(s: Stage, screen: string, wrong: string[]) {
  const id = `T323-longest-${screen}`, { p, width } = s;
  const line = (what: string, wanted: string, saw: unknown, ok: boolean, old = false) => { const t = `T323 | ${id} | ${what} ${width} | wanted ${wanted} | saw ${(typeof saw === "string" ? saw : N(saw) ?? "nothing").slice(0, 400)} | `;
    say(`${!ok && old ? "OLD | " : ""}${t}${ok ? "ok" : old ? "OLD" : `WRONG: ${what}`}`); if (!ok && !old) wrong.push(t); };
  const note = (what: string, saw: unknown) => say(`T323 | ${id} | ${what} ${width} | saw ${typeof saw === "string" ? saw : N(saw)} | SEEN`);
  const run = (x: string, at = panel): Promise<any> => p.evaluate(`(() => { const LINE = "Not saved. Try again.", BAR = "[data-no-bar]", FOLDS = true, SKIP = /^(Reset|Remove|Delete|Save|Cancel|Format|Preview|\\{|\\+)/, R = document.querySelector(${N(at)}); if (!R) throw new Error("not on the screen: " + ${N(at)}); ${LIB}\nreturn (${x}); })()`);
  // Every option on: 'A pop-up' first, it brings the four rows. Each press waits until the panel rests.
  const no = await pick(s, "Show as", "A pop-up"); line("'A pop-up' chosen", "picked", no || "picked", !no);
  await (screen === "panel-section" ? s.sectionPanel() : s.screen());
  const did: string[] = []; for (let i = 0; i < 40; i++) { const now = await run("round()"); if (!now.length) break; did.push(...now); await s.rest(); }
  note("opened and switched on", did);
  const held: string[] = []; for (const [name] of NINE) { const n = await control(s, name).count(); if (n) held.push(name); else if (screen !== "panel-section") line(name, "in the panel", "missing", false); }
  note("of the nine settings in this panel", held.join(", ") || "none");
  const choose = async (list: string[][]) => { for (const [name, option] of list) if (await control(s, name).count()) note(`${name}: ${option}`, await pick(s, name, option) || "picked"); };
  await choose([["Logo alignment", "Right"], ["Back button", "Arrow only"], ["Keep on top", "Timer bar"], ["Sheet font", "Poppins"]]);
  const type = async (one: boolean) => {
    await run("folds()"); const n = Number(await run("boxes().length"));
    for (let i = 0; i < Math.min(n + 10, 50); i++) {
      const t = await run(`(() => { document.querySelectorAll("[data-longest-box]").forEach(e => e.removeAttribute("data-longest-box")); const e = boxes()[${i}]; if (!e || isSearch(e)) return e ? { search: true } : null; e.setAttribute("data-longest-box", ""); return { name: nameOf(e), text: longest(e, ${one}) }; })()`);
      if (!t) break; if (t.search) continue;
      const box = p.locator("[data-longest-box]");
      await box.fill(t.text, { timeout: 3000 }).catch(e => line(`typing into ${t.name}`, "the box takes the longest text", String(e.message).split("\n")[0], false, !names9(t.name)));
      await box.blur({ timeout: 1000 }).catch(() => {}); await s.rest();
    }
    await run("folds()"); await run(`quietly(${one}, true)`);
  };
  const measureAll = async (state: string) => {
    await p.mouse.move(1, 1); await toPanel(p as never); await s.rest();
    const m = await run("measure()"); note(`${state}: boxes and what stands in them`, m.boxes); if (m.under.length) note(`${state}: buttons under their own sentence, not counted`, m.under);
    line(`${state}: there is something to measure`, "words and controls", { texts: m.texts, controls: m.controls, boxes: m.boxes.length }, m.texts > 0 && m.controls > 0);
    for (const rule of RULES) {
      const L = m.out.filter(f => f.rule === rule); if (!L.length) line(`${state}: ${rule}`, "nothing", "nothing", true);
      for (const f of L.slice(0, 25)) line(`${state}: ${rule}: ${f.what}`, f.wanted, f.saw, false, !names9(f.what));
    }
    // Each of the nine by itself: here every fault is this order's.
    for (const [name, kind] of NINE) {
      if (!await mark(s, name)) continue;
      const own = (await run("measure()", MARKED)).out.filter(f => f.what !== "the page" && f.what !== "the panel");
      if (!own.length) line(`${state}: ${name} alone`, "nothing cut, overlapping or alone", "nothing", true);
      for (const f of own) line(`${state}: ${name} alone: ${f.rule}: ${f.what}`, f.wanted, f.saw, false);
      wrong.push(...tell(id, name, state, width, (await look(s, name, kind)).filter(x => /cut|uncut|inside the panel|one row|whole|the unit/.test(x.what))));
    }
    const dir = process.env.D2_PICS; if (!dir) return;
    // The panel scrolls inside itself: for its picture alone the window is made as high as the panel, after the measuring.
    mkdirSync(dir, { recursive: true }); const size = p.viewportSize()!, high = Math.min(6000, size.height + Number(await run("Math.round(Math.max(0, box(R).height - innerHeight, ...[R, ...R.querySelectorAll('*')].map(e => e.scrollHeight - e.clientHeight).filter(n => n < 6000)))")));
    await p.setViewportSize({ width: size.width, height: high }); await p.waitForTimeout(300);
    await p.screenshot({ path: join(dir, `longest-${screen}${state === "words" ? "" : "-one-word"}-${width}.png`), fullPage: true }).catch(e => note("no picture", String(e.message).slice(0, 200))); await p.setViewportSize(size); await s.rest();
  };
  // Two states: words with a picture as Background, then one word without a space with a theme colour.
  await choose([["Background", "An image"]]); await type(false); await measureAll("words");
  await choose([["Background", "A theme colour"]]); await type(true); await measureAll("one word");
  for (const [rule, html] of PLANTS) { // the measuring itself: each planted fault is seen
    const seen = await run(`(() => { const d = document.createElement("div"); d.id = "t323-plant"; d.innerHTML = ${N(html)}; R.prepend(d); try { return measure().out.filter(f => f.rule === ${N(rule)} && /plant|px/i.test(f.what)).map(f => f.what + ": " + f.saw); } finally { d.remove(); } })()`);
    line(`planted: ${rule}`, "noticed", seen[0] ?? "nothing", seen.length > 0);
  }
}

describe.skipIf(!hasSqlite)("T323 the longest state", () => {
  for (const width of [390, 1280]) describe(`${width}px`, () => {
    let kit: Kit;
    beforeAll(async () => { kit = await openKit({ hasTouch: width === 390 }); }, 60_000);
    afterAll(async () => { await kit?.close(); });
    for (const screen of ["screen-settings-funnel", "panel-section"]) it(`T323-longest-${screen} ${width}`, async () => {
      const wrong: string[] = []; let s: Stage | undefined;
      try {
        s = await Stage.open(kit, (await funnel(kit)).sections[1]!, width);
        await (screen === "panel-section" ? s.sectionPanel() : s.screen()); await longest(s, screen, wrong);
      } catch (e) {
        wrong.push(`T323 | T323-longest-${screen} | stopped ${width} | ${String(e).slice(0, 500)}`); say(wrong.at(-1)!);
        if (process.env.D2_PICS) await s?.p.screenshot({ path: `${process.env.D2_PICS}/stopped-longest-${screen}-${width}.png` }).catch(() => {});
      } finally { await s?.p.context().close(); }
      wrong.push(...questions()); if (wrong.length) throw new Error(wrong.join("\n"));
    }, 220_000);
  });
});
