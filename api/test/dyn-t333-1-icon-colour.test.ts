// T333.1: the icon colour picked in the panel is the one the visitor sees, on all 17 parts.
// fixtures/dyn-t333-before.json = what the version before drew and picked, recorded by dyn-t333-0-find.
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "vitest";
import { drawn, node, OLDER, OWN, PARTS17, pick, picked, plain, put, say, setting, stored, THEME, withIcon, type IconRow, type Seen } from "./helpers/dyn-t333";
import { check, line, pressAndHear, settle } from "./helpers/dyn-t247-pieces";
import { picsDir } from "./helpers/dyn-t226-page";
import { lab, unfoldAll } from "./helpers/dyn-t239";
import { designTrial } from "./helpers/dyn-t239-design";

const FILE = new URL("./fixtures/dyn-t333-before.json", import.meta.url);
const before: Record<string, any> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
const N = JSON.stringify, T = 100_000;
const NEWER = ["amount","car","dropdown","email","phone","zip","multi-select"];
const last = (m: Record<string,Seen>, where: string) => m[(where.startsWith("canvas") ? "canvas 1280" : "visitor 390")] as Seen;

/** One line per step; the case fails at its end with every wrong line. */
function book(part: string, name: string) {
  const wrong: string[] = [];
  const step = (where: string, wanted: unknown, saw: { drawn?: unknown; picked?: unknown; stored?: unknown }, ok: boolean, why = "") => {
    const text = `T333 | ${part} | ${name} | ${where} | wanted ${N(wanted)} | drawn ${N(saw.drawn ?? "-")} | picked ${N(saw.picked ?? "-")} | stored ${N(saw.stored ?? "-")} | ${ok ? "ok" : "WRONG: " + why}`;
    say(text); if (!ok) wrong.push(text);
  };
  return { step, end: () => check(!wrong.length, `T333.1 ${part} ${name}`, wrong) };
}
type Book = ReturnType<typeof book>;
const known = (part: string) => { const t = before[part]; check(t?.done, "the version before was recorded for " + part, t?.failed ?? "nothing"); return t; };
/** Both pages at both widths draw exactly this colour, and something is there to draw it. */
async function draws(b: Book, r: IconRow, what: string, want: string) {
  for (const [where, saw] of Object.entries(await drawn(r)))
    b.step(where + " " + what, want, { drawn: saw }, saw.length === 1 && saw[0] === want, saw.length ? "another colour" : "nothing of it is drawn");
}
async function holds(b: Book, r: IconRow, what: string, want: string) {
  const p = await picked(r), s = await stored(r), values = Object.values(s).map(plain);
  b.step("editor " + r.size + " " + what, want, { picked: p, stored: s }, p === want && (want === "theme" ? !values.length : values.length === 1 && values[0] === want),
    p !== want ? "the panel shows another" : "the store holds it " + values.length + " times");
}
async function asBefore(b: Book, r: IconRow, what: string, kind: any, visitorAsCanvas = false) {
  for (const [where, saw] of Object.entries(await drawn(r))) {
    const want = visitorAsCanvas ? kind["canvas 1280"] : last(kind, where);
    b.step(where + " " + what, want, { drawn: saw }, N(saw) === N(want), "not as before");
  }
}
const empty = (o: any): string[] => o && typeof o === "object" ? Object.entries(o).flatMap(([k, v]) => v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length ? [k] : empty(v)) : [];
const at = async (r: IconRow, width: number) => { await r.p.setViewportSize({ width, height: width === 390 ? 844 : 900 }); await settle(r.p); await r.open(); };
const begin = async (r: IconRow) => { await r.start(); if (r.part === "answer-toast") r.body = await r.f.read(); };

for (const part of PARTS17) describe("T333.1 " + part, () => {
  it(`T333.1 ${part} lines 1 to 3`, async () => {
    const b = book(part, "lines 1 to 3"), t = known(part);
    await withIcon(part, async r => {
      await begin(r); const was = await r.f.read();
      await pick(r, "accent"); await r.save(); await r.reload();
      await holds(b, r, "theme colour, saved and reloaded", "accent"); await draws(b, r, "theme colour", THEME.accent);
      await at(r, 390); await pick(r, OWN.own); await r.save(); await r.reload();
      await holds(b, r, "own colour, saved and reloaded", OWN.own); await draws(b, r, "own colour", OWN.drawn);
      await pick(r, "theme"); await r.save(); await r.reload();
      await holds(b, r, "back to the theme's", "theme"); await asBefore(b, r, "back to the theme's", t.kinds.none);
      const now = await r.f.read(), left = empty(node(now)).filter(k => !empty(node(was)).includes(k));
      b.step("store, back to the theme's", "no empty group", { stored: left }, !left.length, "an empty group stays");
    }); b.end();
  }, T);

  it(`T333.1 ${part} line 4`, async () => {
    const b = book(part, "line 4"), t = known(part), own = t.place[0] as string;
    await withIcon(part, async r => {
      await begin(r);
      for (const where of [...new Set([own, OLDER])]) {
        const old = where !== own, kind = t.kinds[(old ? "older " : "own ") + "error"];
        // Not the setting's place on this part, and nothing there was ever picked or drawn: the page has nothing to show.
        if (old && !NEWER.includes(part)) { b.step("older place", "has no meaning on this part", { picked: kind.picked }, true); continue; }
        await put(r, { [where]: "error" }); await r.reload();
        const p = await picked(r); b.step("editor 1280 stored in " + where, "error", { picked: p, stored: await stored(r) }, p === "error", "not picked at once");
        await asBefore(b, r, "stored in " + where, kind, !old);
        await pick(r, OWN.own); await r.save(); await r.reload();
        await holds(b, r, "another chosen after " + where, OWN.own);
        for (const [w, saw] of Object.entries(await drawn(r, [390]))) b.step(w + " another chosen", OWN.drawn, { drawn: saw }, N(saw) === N([OWN.drawn]), "not only the new one");
      }
    }); b.end();
  }, T);

  it(`T333.1 ${part} as before`, async () => {
    const b = book(part, "as before"), t = known(part);
    await withIcon(part, async r => {
      await begin(r); await asBefore(b, r, "no colour stored", t.kinds.none);
      for (const [name, kind] of Object.entries(t.kinds) as [string, any][]) {
        if (name === "none") continue;
        const [group, value] = name.split(" ") as [string, string], place = group === "own" ? t.place[0] : OLDER;
        await put(r, { [place]: value }); await r.reload();
        const p = await picked(r), want = value.startsWith("#") || group === "older" && !NEWER.includes(part) ? kind.picked : plain(value);
        b.step("editor 1280 " + name, want, { picked: p }, p === want, "picked otherwise");
        for (const [where, saw] of Object.entries(await drawn(r, [390], [1280]))) {
          // Decision 7: what only the canvas drew before, the visitor sees too from now on.
          const w = group === "own" ? kind["canvas 1280"] : last(kind, where);
          b.step(where + " " + name, w, { drawn: saw }, N(saw) === N(w), "not as before");
        }
      }
    }); b.end();
  }, T);
});

for (const part of ["email","phone","zip","amount"]) it(`T333.1 ${part} both places filled`, async () => {
  const b = book(part, "both places filled"), t = known(part);
  await withIcon(part, async r => {
    await begin(r); const both = { [t.place[0]]: "error", [OLDER]: "accent" }; await put(r, both); await r.reload();
    const p = await picked(r);
    const all = await drawn(r); for (const [where, saw] of Object.entries(all)) b.step(where, p, { drawn: saw, picked: p }, saw.length === 1 && saw[0] === (THEME as any)[p], "picked is not drawn");
    const label = r.p.locator('[data-insp-entry="part-' + part + '"] [data-insp-tab-btn="Content"]').first(); await label.click(); await settle(r.p);
    const box = r.p.locator(`[data-insp-control^="part-${part}/content/"]`).filter({ hasText: /^\s*Label\b/, visible: true }).locator("input,textarea").first();
    await box.fill("Another label"); await box.press("Tab"); await r.save(false);
    const s = await stored(r); b.step("store after the label alone was saved", both, { stored: s }, N(Object.entries(s).sort()) === N(Object.entries(both).sort()), "the label's Save changed a colour");
  }); b.end();
}, T);

for (const part of boxes_()) it(`T333.1 ${part} box without an icon`, async () => {
  const b = book(part, "box without an icon");
  await withIcon(part, async r => {
    await begin(r); await pick(r, "accent"); await r.save();
    for (const [where, saw] of Object.entries(await drawn(r))) b.step(where, [], { drawn: saw }, !saw.length, "an icon appeared");
  }, { prepare: (p, body) => { setting().prepare!(p, body); const c = node(body); for (const k of ["icon","firstIcon","lastIcon"]) delete c.props[k]; } });
  b.end();
}, T);
function boxes_() { return ["address","date","email","free-text","name","number","phone","zip"]; }

for (const part of ["email","address"]) {
  it(`T333.1 ${part} refused, lost and pressed again`, async () => {
    const b = book(part, "refused, lost and pressed again");
    await withIcon(part, async r => {
      await begin(r); const { p, replies } = r, clean = await stored(r);
      await pick(r, "accent"); replies.way = "refused";
      const refused = await pressAndHear(p, r.saveButton, r.mine, line(p, "Not saved. Try again."));
      let s = await stored(r), v = await picked(r);
      b.step("editor 1280 refused", "Not saved. Try again.", { picked: v, stored: s }, !refused && v === "accent" && N(s) === N(clean), refused.slice(0, 160) || "choice or store changed");
      replies.way = "lost";
      const lost = await pressAndHear(p, r.saveButton, r.mine, line(p, "Save not confirmed. Try again."));
      s = await stored(r); v = await picked(r); const sent = replies.asked.length;
      b.step("editor 1280 answer lost", "Save not confirmed. Try again.", { picked: v, stored: s }, !lost && v === "accent" && Object.values(s).join() === "accent", lost.slice(0, 160) || "choice or store wrong");
      await r.saveButton.click(); await p.waitForTimeout(2500); const again = replies.asked.length - sent, stays = await line(p, "Save not confirmed. Try again.").count();
      s = await stored(r); v = await picked(r);
      b.step("editor 1280 Save pressed again", "nothing sent twice, the line gone", { picked: v, stored: s }, !again && !stays && v === "accent" && Object.values(s).join() === "accent", `${again} more sent, the line stands ${stays} times`);
    }); b.end();
  }, T);

  it(`T333.1 ${part} by keys`, async () => {
    const b = book(part, "by keys");
    await withIcon(part, async r => {
      await begin(r); const select = r.control.locator("select").first(), names = await select.evaluate((e: any) => [...e.options].map((o: any) => o.value));
      const from = await select.evaluate((e: any) => e.selectedIndex), to = names.indexOf("accent");
      await select.focus(); await r.p.keyboard.press("Shift+Tab"); await r.p.keyboard.press("Tab");
      const reached = await select.evaluate((e: any) => e === e.ownerDocument.activeElement);
      for (let i = 0; i < Math.abs(to - from); i++) await r.p.keyboard.press(to > from ? "ArrowDown" : "ArrowUp");
      await settle(r.p); const v = await picked(r), focus = await select.evaluate((e: any) => e === e.ownerDocument.activeElement);
      b.step("editor 1280", "accent, focus stays", { picked: v }, reached && focus && v === "accent", `reached by Tab ${reached}, focus stays ${focus}`);
      await r.save(false); const s = await stored(r); b.step("store", "accent", { stored: s }, Object.values(s).join() === "accent", "not stored once");
    }); b.end();
  }, T);
}

describe("T333.1 design", () => {
  const room = lab();
  for (const screen of ["panel-button-lists","panel-names","panel-names-address"]) for (const width of [390,1280])
    it(`T333.1 Design ${screen} ${width}`, async () => {
      const p = await room.pick(width, screen.endsWith("address") ? "part-address" : "part-button", "Style");
      try {
        if (screen !== "panel-button-lists") { await unfoldAll(p); await settle(p); }
        if (picsDir()) await p.screenshot({ path: `${picsDir()}/${screen}-${width}.png` });
        await designTrial(p, screen, width);
      } finally { await p.context().close(); }
    }, 60_000);
});
