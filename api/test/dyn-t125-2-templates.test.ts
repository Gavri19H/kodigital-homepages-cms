// T125 rows 5 and 6 and the cases 1, 5, 8, 10, 11, 18: the list of saved templates, its ⋯ and what it refuses.
import { describe, expect, it } from "vitest";
import { API, EDITOR } from "./helpers/t02-nothing-lost";
import { COPY, L, LIST_ACTIONS, LONG, SEVEN, STARTING, SUMMER, cancel, clean, copy, dialogOpen, enter, go, hide, inWorld, isOpen, js, lineProven, lines, message, named, openList, openMenu, openNew, openRename, plantText, press, proven, remove, says, typeName, until } from "./helpers/dyn-t125-page";

const T = { timeout: 90_000 };
for (const width of [1280, 390]) describe(`${width}px`, () => {
  it(`T125.1 row 5 ${width}: seven fitted lines with picture, name, usage and default; New template, Apply and A/B are there`, T, () => inWorld(width, {}, async (w, page) => {
    await openList(w);
    const read = async () => { const all = await lines(w), out: string[] = [];
      for (const r of all) { if (r.none) { out.push(r.name + " isn't there"); continue; } if (Math.abs(r.high - 32) > 1) out.push(`${r.name} is ${r.high} px high`); if (!/^28x(19|20|21)$/.test(r.pic)) out.push(`${r.name}: its picture is ${r.pic || "missing"}`); if (r.more !== 1) out.push(`${r.name}: ${r.more} ⋯`); if (r.cut) out.push(`${r.name} is cut`);
        const want = [r.name, r.name === "Centered card" ? "9 funnels" : "", r.name === "Minimal" ? "Default" : ""].filter(Boolean).join(" "), got = r.text.replace(/\s*(⋯|…|\.\.\.|•••|···)\s*/g, "").trim(); if (got !== want) out.push(`the line reads "${got}" instead of "${want}"`); }
      if (new Set(all.map(r => r.left)).size > 1 || all.some((r, i) => i && r.top <= all[i - 1]!.top)) out.push("the templates don't stand one under the other");
      return out.concat(await js<string[]>(page, `[[/^\\+? ?New template$/, "New template"], [/^Apply( to funnel)?(\\.\\.\\.|…)?$/, "Apply"], [/^A\\/B( templates)?(\\.\\.\\.|…)?$/, "A/B"]].filter(([re]) => T125.press(re).length !== 1).map(([, n]) => n + " isn't there once")`)); };
    await proven(`row 5 ${width}`, read, "the usage of Centered card hidden", () => hide(page, `T125.named("9 funnels", T125.rowOf("Centered card", ${JSON.stringify(SEVEN)}))[0]`));
  }));
  it(`T125.1 row 6 ${width}: Summer's ⋯ is a white menu inside the window with rename, copy, default and delete, once each`, T, () => inWorld(width, {}, async (w, page) => {
    await openMenu(w);
    const read = () => js<string[]>(page, `(() => { const m = T125.menu(); if (!m) return ["no menu"]; const r = T125.box(m), out = []; if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push("the menu leaves the window: " + [r.left, r.top, r.right, r.bottom].map(Math.round)); if (getComputedStyle(m).backgroundColor !== "rgb(255, 255, 255)") out.push("the menu isn't white");
      for (const [n, re] of [["Rename", /^Rename/], ["Copy", ${COPY}], ["Default", /default/i], ["Delete", /^Delete/]]) { const k = T125.press(re, m).length; if (k !== 1) out.push(n + " stands there " + k + " times"); } return out; })()`);
    await proven(`row 6 ${width}`, read, "the menu past the edge", () => js(page, `(() => { const m = T125.menu(); m.style.setProperty("position", "fixed", "important"); m.style.setProperty("left", (innerWidth - 20) + "px", "important"); })()`));
    expect(w.writes, "nothing was stored").toEqual([]);
  }));
  for (const a of LIST_ACTIONS) it(`T125.1 row 6 ${width}: ${a.name} does what it says`, T, () => inWorld(width, {}, async (w, page) => {
    await a.first(w); expect(await until(page, () => a.done(w), Boolean), a.name).toBe(true); await page.waitForTimeout(700); expect(w.asked, "no window of the browser").toEqual([]); expect((await says(page)).filter(t => Object.values(L).includes(t)), "no complaint").toEqual([]);
    if (a.name === "Rename") w.names[6] = "Autumn"; if (a.name === "Delete") w.names.pop(); await openList(w); const all = await lines(w); expect(all.filter(r => r.none).map(r => r.name), "the list is up to date").toEqual([]);
    if (a.name === "Set as default") expect(all.filter(r => /Default/.test(r.text)).map(r => r.name), "Default stands once").toEqual([SUMMER]);
  }));
  it(`T125.1 pair 10 and case 18 ${width}: 60 letters, Default, 9 funnels and an open ⋯: cut only with …, whole in the title`, T, () => inWorld(width, { long: true }, async (w, page) => {
    for (const [table, more] of [["leadgen_funnels", ""], ["leadgen_quote_default_template", ""]] as const) w.kit.database.prepare(`UPDATE ${table} SET frame_template_id = (SELECT id FROM leadgen_frame_templates WHERE name = ?)${more}`).run(LONG); await enter(w); await openMenu(w, LONG);
    const read = async () => { const r = (await lines(w)).find(r => r.name === LONG)!; if (r.none) return ["the long name isn't there"];
      return [!r.cut || r.dots === "ellipsis" ? "" : "cut without …", r.title.includes(LONG) ? "" : "the title doesn't hold the whole name", Math.abs(r.high - 32) > 1 ? `${r.high} px high` : "", /9 funnels/.test(r.text) && /Default/.test(r.text) ? "" : "usage or Default is gone: " + r.text.slice(-40)].concat(await js<string[]>(page, `(() => { const m = T125.menu(); if (!m) return ["the menu is gone"]; const r = T125.box(m); return [r.right > innerWidth || r.left < 0 || r.bottom > innerHeight ? "the menu leaves the window" : "", document.documentElement.scrollWidth > innerWidth + 1 ? "the page scrolls sideways" : ""]; })()`)).filter(Boolean); };
    await proven(`pair 10 ${width}`, read, "a name cut without …", () => js(page, `T125.named(${JSON.stringify(LONG)}, T125.templates(${JSON.stringify(w.names)})).forEach(e => { for (const [k, v] of [["text-overflow", "clip"], ["overflow", "hidden"], ["max-width", "60px"], ["display", "block"]]) e.style.setProperty(k, v, "important"); })`));
  }));
  it(`T125.1 case 8 and pair 4 ${width}: in use, not deleted: the line, the names in a fold; the next ⋯ takes it away`, T, () => inWorld(width, { used: true, long: true }, async (w, page) => {
    await remove(w); clean(`case 8 ${width}`, await message(page, L.inUse)); expect(named(w, LONG)).toBe(1);
    const fold = await js<string>(page, `(() => { for (let p = T125.at(${JSON.stringify(L.inUse)})[0]; p && p !== document.body; p = p.parentElement) { const f = T125.q("summary, [aria-expanded=false]", p).find(e => !e.closest("[data-t125=bar], [data-t125=list], [data-t125=panel]") && /[a-z0-9]/i.test(T125.text(e))); if (f) { T125.hit(f); return T125.text(f); } } return ""; })()`); expect(fold, "a fold with the names").not.toBe(""); await page.locator("[data-t125-hit]").click();
    const text = (await says(page)).join(" | "); expect(text, "a funnel's name").toContain("Other 2"); expect(text, "a version with its funnel's name").toMatch(/Other 3/);
    clean("the long name", await js<string[]>(page, `T125.q("*").filter(e => T125.own(e).startsWith("MMMM") && (T125.box(e).right > innerWidth || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== "ellipsis")).map(() => "the long name is cut or past the edge")`));
    await openMenu(w, "Minimal"); const read = async () => (await says(page)).includes(L.inUse) ? ["the refusal still stands"] : []; await proven(`case 8 the next action ${width}`, read, "the refusal put back", () => plantText(page, L.inUse));
  }));
  it(`T125.1 row 7 ${width}: Rename's Cancel stores nothing and asks nothing`, T, () => inWorld(width, {}, async (w, page) => { await openRename(w); await dialogOpen(w); await typeName(w, "Autumn"); await cancel(w); await page.waitForTimeout(300); expect([w.writes, w.asked, await isOpen(w)]).toEqual([[], [], false]); }));
});

describe("1280px, refused", () => {
  const at = 1280;
  for (const [what, open] of [["New template", openNew], ["Rename", openRename]] as const) it(`T125.1 case 1 ${what}: a taken name at its field, more than 60 letters`, T, () => inWorld(at, {}, async (w, page) => {
    await open(w); await typeName(w, "Minimal"); await go(w); const near = async () => [...await message(page, L.taken), ...await js<string[]>(page, `(() => { const l = T125.at(${JSON.stringify(L.taken)})[0], i = T125.q("input", T125.dialog())[0]; if (!l || !i) return ["no line or no box"]; const d = T125.box(l).top - T125.box(i).bottom; return d >= 0 && d <= 16 ? [] : ["the line stands " + Math.round(d) + " px from its box"]; })()`)];
    clean(`case 1 ${what}`, await near()); expect(w.asked, "no window of the browser").toEqual([]); await typeName(w, LONG + "W"); const stands = await js<string>(page, `T125.q("input", T125.dialog())[0].value`); if (stands.length > 60) { await go(w); await lineProven(`case 1 too long, ${what}`, page, L.tooLong); } else { await typeName(w, "Minimal"); await go(w); await lineProven(`case 1 taken again, ${what}`, page, L.taken); }
    expect(w.templates().map(t => t.name), "the names stay").toEqual(SEVEN);
  }));
  it("T125.1 case 1: a copy of a 60-letter name gets a shortened name", T, () => inWorld(at, { long: true }, async (w, page) => { await copy(w); expect(await until(page, () => w.templates().length, n => n === 8), JSON.stringify(await says(page)).slice(0, 300)).toBe(8); const name = w.templates().at(-1)!.name; expect(name.length).toBeLessThanOrEqual(60); expect(name).not.toBe(LONG); }));
  it("T125.1 case 5: the first reading fails: the line, no word of the server", T, () => inWorld(at, {}, async (w, page) => { w.reads = "500"; await page.reload({ waitUntil: "domcontentloaded" }); await lineProven("case 5 first", page, L.notLoaded); }));
  for (const what of ["Rename", "Set as default", "Delete", "Copy"]) it(`T125.1 case 10 ${what}: gone in another window`, T, () => inWorld(at, {}, async (w, page) => {
    const gone = () => w.kit.database.prepare("DELETE FROM leadgen_frame_templates WHERE name = ?").run(SUMMER);
    if (what === "Rename") { await openRename(w); await typeName(w, "Autumn"); gone(); await go(w); } else { await openMenu(w); gone(); await press(page, what === "Copy" ? COPY : what === "Delete" ? /^Delete/ : /default/i, "T125.menu()"); await page.waitForTimeout(300); if (await isOpen(w)) await go(w); } await lineProven(`case 10 ${what}`, page, L.gone);
  }));
  it("T125.1 case 11: a starting template can be copied and has no Delete; the server refuses it too", { timeout: 150_000 }, () => inWorld(at, {}, async (w, page) => {
    for (const n of STARTING) { await openMenu(w, n); expect(await js<number[]>(page, `[/^Delete/, ${COPY}].map(re => T125.press(re, T125.menu()).length)`), `${n}: Delete, copy`).toEqual([0, 1]); await page.keyboard.press("Escape"); await page.waitForTimeout(200); }
    await enter(w); await remove(w); await until(page, () => w.writes.length, n => n > 0); const sent = w.writes.find(x => x.method === "DELETE"); expect(sent, "Delete sends a DELETE").toBeDefined(); const first = w.kit.database.prepare("SELECT id, public_id FROM leadgen_frame_templates WHERE name = 'Full background'").get() as { id: number; public_id: string }, path = sent!.path.split("?")[0]!, last = path.split("/").pop()!;
    const res = await w.kit.ask(path.replace(last, /^\d+$/.test(last) ? String(first.id) : first.public_id), { method: "DELETE", headers: { origin: EDITOR } }), text = await res.text(); expect(path).toContain(API); expect(res.status, text).toBeGreaterThanOrEqual(400); expect(res.status).toBeLessThan(500); expect(text).toContain(L.starting); expect(named(w, "Full background")).toBe(1);
  }));
});
