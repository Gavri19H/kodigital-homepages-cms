// T121.3: one box per colour that says what it follows; the stored names of a live theme (funnel 12's) stay names.
import { afterEach, describe, expect, it } from "vitest";
import { B, F12, startWorld, type Obj, type World } from "./helpers/dyn-t121-world";
import { COLOURS, FOURTEEN, ROLES, STEPS, broken, closeBox, colour, fold, funnel, j, js, openAccent, openBox, openThemes, otherWrites, pickIn, quiet, reload, save, says, settings, shot, themeWrites, typeExact, until, type Fold } from "./helpers/dyn-t121-themes";
import type { Page } from "playwright";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 300_000 };
const FOLLOWS: Record<string, string> = { "Brand secondary": "Success", Success: "Success", "Page background": "Button text", "Card background": "Page background", Border: "Muted text", Text: "Text" };
const LINKS = Object.fromEntries(Object.entries(F12.palette as Obj).filter(([k]) => k !== "accent"));
const palette = (): Obj => w.theme(w.a).palette ?? {};
const sorted = (x: Obj) => j(Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)));
const start = async (width: number) => { w = await startWorld(width, { theme: F12 }); await openThemes(w); return w.page; };

/** What the seven common rows say. */
async function said(page: Page, accent = "#fce7de"): Promise<string[]> {
  const out: string[] = [];
  for (const [n, to] of Object.entries(FOLLOWS)) { const r = (await colour(page, n))[0]; if (!r) { out.push(`no row ${n}`); continue; } const m = [...r.says.matchAll(/follows\s+(Brand primary|Brand secondary|Accent|Success|Error|Page background|Card background|Soft fill|Border|Text|Muted text|Button text|Button|Secondary button)/gi)].map(x => x[1]); if (!m.length || m.some(x => x !== to)) out.push(`${n} says ${j(r.says)} instead of follows ${to}`); }
  const a = (await colour(page, "Accent"))[0]; if (!a) out.push("no row Accent"); else if (accent[0] === "#" ? !(a.says + " " + a.value).toLowerCase().includes(accent) || /follows/i.test(a.says) || a.sample !== accent : !new RegExp("follows " + accent, "i").test(a.says)) out.push(`Accent says ${j(a.says)} with the sample ${a.sample}: it should name ${accent}`);
  return out;
}
/** The palette in the store: the six links as names, and Accent. */
const stored = (accent: string | undefined): string[] => { const want = sorted({ ...LINKS, ...accent !== undefined && { accent } }), p = sorted(palette()); return p === want ? [] : [`A's colours are ${p} instead of ${want}`]; };
/** One automatic write to A, nothing else. */
const one = (from: number): string[] => { const n = themeWrites(w, from); return [...n.length === 1 && n[0]!.status < 300 ? [] : [`${n.length} writes to A: ${j(n.map(x => [x.status, x.body?.theme_json?.palette]))}`], ...otherWrites(w, from).map(x => "another write: " + x)]; };
/** A foreign hand writes A's theme from the page. */
const write = (page: Page, colours: Obj) => js(page, `fetch("/api/admin/leadgen/funnels/${w.a.public_id}/theme", { method: "PUT", headers: { "content-type": "application/json" }, body: ${j(j({ theme_json: { ...F12, palette: colours } }))} }).then(r => r.status)`);
const RESOLVED = { brand_secondary: "#0E7C3A", success: "#0E7C3A", page_background: "#FFFFFF", card_background: "#F5F7FA", border: "#475569", text_primary: "#1A1F36", accent: "#fce7de" };
const accentTo = async (page: Page, do_: () => Promise<void>, right: (v: unknown) => boolean, need = FOURTEEN) => { const from = w.writes.length; await openAccent(page, need); await do_(); await until(page, async () => palette().accent as unknown, right, 8000); await quiet(w); await page.waitForTimeout(1200); return from; };

describe.each([1280, 390])("T121.3 at %i", width => {
  it(`T121.3 row 1 ${width} each colour says what it follows`, T, async () => {
    const page = await start(width); await js(page, "T121.at('col').scrollIntoView({ block: 'start' })"); await shot(page, "t121-3-follows"); expect(await said(page)).toEqual([]);
    await broken(`T121.3 row 1 ${width}`, "Border follows another colour", () => js(page, `(() => { const [c, l] = T121.find("^Border$", "top", "colour")[0]; T121.rowBox(c, l).querySelectorAll("*").forEach(e => { if (/Muted text/.test(T121.own(e))) e.textContent = "follows Error"; for (const a of ["aria-label", "title"]) if (e.hasAttribute(a)) e.setAttribute(a, e.getAttribute(a).replace("Muted text", "Error")); }); })()`), () => said(page));
  });

  it(`T121.3 row 2 ${width} the sample is the colour that is really drawn`, T, async () => {
    const page = await start(width), read = async () => { const c = (await colour(page, "Card background"))[0]?.sample, p = (await colour(page, "Page background"))[0]?.sample; return [...c === "#f5f7fa" ? [] : [`Card background's sample is ${c} instead of #f5f7fa`], ...p === "#ffffff" ? [] : [`Page background's sample is ${p} instead of #ffffff`]]; };
    expect(await read()).toEqual([]);
    await broken(`T121.3 row 2 ${width}`, "Card background with the changed Page background", () => js(page, `T121.setting("^Card background$", "top", "colour"), T121.rowBox(...T121.find("^Card background$", "top", "colour")[0]).querySelectorAll("*").forEach(e => { if (T121.hex(getComputedStyle(e).backgroundColor) === "#f5f7fa") e.style.setProperty("background", "#ffffff", "important"); if (e.type === "color") e.value = "#ffffff"; })`), read);
  });

  it(`T121.3 row 3 ${width} Save twice without an edit leaves the six names`, T, async () => {
    const page = await start(width), before = sorted(w.theme(w.a));
    const reach = () => js<string[]>(page, `(() => { const e = T121.q("button").find(e => T121.text(e) === "Save"); if (!e) return ["no Save"]; const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && T121.free(e) ? [] : ["Save isn't to be reached: " + JSON.stringify(r)]; })()`);
    expect(await reach()).toEqual([]); await save(w); expect(stored("#fce7de"), "after the first").toEqual([]); await save(w); expect(stored("#fce7de"), "after the second").toEqual([]); expect(sorted(w.theme(w.a)), "the whole theme").toBe(before);
    await broken(`T121.3 row 3 ${width}`, "a Save that stores colours instead of names", () => write(page, RESOLVED), async () => stored("#fce7de"));
  });

  it(`T121.3 row 4 ${width} fourteen colours, one row and one box each, the same box for buttons and cards`, T, async () => {
    const page = await start(width), looks: Record<string, string> = {}, small = (l: Record<string, string | number>) => j(l);
    const read = async () => { const out: string[] = [];
      for (const [key, words, , use] of COLOURS) { const R = await colour(page, words); if (R.length !== 1) { out.push(`${words}: ${R.length} rows`); continue; } if (R[0]!.presses !== 1) out.push(`${words}: ${R[0]!.presses} boxes in its row`); if (!R[0]!.sample) out.push(`${words}: no sample`); looks[key] = small(R[0]!.look);
        let t = R[0]!.titles + " " + R[0]!.says.replace(words, "").replace(/follows .*/i, ""); if (!use.test(t)) { const was = new Set(await says(page)); await page.locator("[data-t121-press]").hover(); t = (await until(page, async () => (await says(page)).filter(x => !was.has(x)), x => x.length > 0, 1200)).join(" "); await page.mouse.move(1, 1); } if (!use.test(t)) out.push(`${words}: pointing at it doesn't say where it is used: ${j(t.slice(0, 120))}`); }
      for (const s of ROLES) { await fold(page, s.where as Fold); const R = await settings(page, s.label, s.where, "colour"); if (R.length !== 1) { out.push(`${s.key}: ${R.length} rows`); continue; } looks[s.key] = small(R[0]!.look); if (R[0]!.presses !== 1) out.push(`${s.key}: ${R[0]!.presses} boxes in its row`); }
      const kinds = new Set(Object.values(looks)); if (kinds.size !== 1) out.push(`the boxes look ${kinds.size} different ways: ${j(looks)}`); return out; };
    expect(await read()).toEqual([]);
    await broken(`T121.3 row 4 ${width}`, "Accent's box in another height", () => js(page, `T121.find("^Accent$", "top", "colour")[0][0].style.setProperty("height", "44px", "important")`), read);
  });

  it(`T121.3 row 5 ${width} Accent opened: everything together, no second colour editor`, T, async () => {
    const page = await start(width), need = [...FOURTEEN, ...STEPS, "Apply"];
    const read = async () => { const m = await openBox(page, "^Accent$", "top", need), out = m.map(x => `${x} is missing`), menu = "T121.at('menu')"; if (m.length) return out;
      if (!await js(page, `!!T121.inMenu("/reset|inherit")`)) out.push("no reset"); const e = await js<number>(page, `T121.exact().filter(e => ${menu}.contains(e)).length`); if (e !== 1) out.push(`${e} boxes for an exact colour`);
      const free = await js<string[]>(page, `T121.q(T121.CLICK + ", input", ${menu}).filter(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 1; }).map(T121.text)`); if (free.length) out.push("outside the window: " + j(free));
      await shot(page, "t121-3-accent"); await closeBox(page); return out; };
    const second = async () => { const out: string[] = []; for (const f of await js<{ key: Fold }[]>(page, "T121.folds()")) { await fold(page, f.key); const n = await js<number>(page, "T121.exact().length"); if (n) out.push(`${n} more colour editors with ${f.key} open`); } const a = (await says(page)).filter(t => /token|advanced/i.test(t)); if (a.length) out.push("a second editor: " + j(a)); return out; };
    expect(await read()).toEqual([]); expect(await second()).toEqual([]);
    await broken(`T121.3 row 5 ${width}`, "a second box for exact colours", () => js(page, `(() => { const i = document.createElement("input"); i.placeholder = "Custom color value"; T121.at("col").append(i); })()`), second);
  });

  it(`T121.3 row 6 ${width} 'red' is refused with an example, no colour sent`, T, async () => {
    const page = await start(width), from = w.all.length, wrote = w.writes.length; await openAccent(page); await typeExact(page, "red");
    const read = async () => { const t = [...await says(page), ...await js<string[]>(page, "T121.q('input').map(e => e.validationMessage)")]; return t.some(x => /#1a2b3c/i.test(x)) ? [] : ["no message asks for a colour like #1a2b3c: " + j(t.filter(x => /colou?r|#/i.test(x))).slice(0, 600)]; };
    await until(page, read, x => !x.length, 5000); await quiet(w); await shot(page, "t121-3-red"); expect(await read()).toEqual([]);
    expect(w.writes.slice(wrote).map(x => j(x.body)), "nothing written").toEqual([]); expect(w.previews.filter(p => /"red"/.test(p.body)).length, "no preview with it").toBe(0); void from; expect(stored("#fce7de")).toEqual([]);
    await broken(`T121.3 row 6 ${width}`, "a message without an example", () => js(page, `T121.q("body *").filter(e => /#1a2b3c/i.test(T121.own(e))).forEach(e => { e.textContent = "Not a colour"; }), T121.q("input").forEach(e => e.setCustomValidity && e.setCustomValidity(""))`), read);
  });

  it(`T121.3 row 7 ${width} #123456 changes Accent alone, in one write`, T, async () => {
    const page = await start(width), from = w.writes.length; await openAccent(page); w.hold.write = path => path.includes(String(w.a.public_id)); await typeExact(page, "#123456");
    expect(await until(page, async () => w.held.length, n => n > 0, 8000), "one write leaves the page").toBe(1); await page.waitForTimeout(3000); w.hold.write = undefined; w.held.forEach(h => h.go()); await quiet(w); await page.waitForTimeout(1500);
    const read = async () => [...one(from), ...stored("#123456")]; expect(await read()).toEqual([]);
    await broken(`T121.3 row 7 ${width}`, "a second write that turns the links into colours", () => write(page, { ...RESOLVED, accent: "#123456" }), read);
  });

  it(`T121.3 row 8 ${width} after a reload the links and #123456`, T, async () => {
    const page = await start(width); await accentTo(page, () => typeExact(page, "#123456"), v => v === "#123456", [...FOURTEEN, "Apply"]); await reload(w); expect(await said(page, "#123456")).toEqual([]); await shot(page, "t121-3-row8");
    await broken(`T121.3 row 8 ${width}`, "Accent stored with another colour, read again", async () => { await write(page, { ...LINKS, accent: "#654321" }); await reload(w); }, () => said(page, "#123456"));
  });

  it(`T121.3 row 9 ${width} Accent picks Success: the name is stored and shown`, T, async () => {
    const page = await start(width), from = await accentTo(page, () => pickIn(page, "Success"), v => v === "success"); await closeBox(page); const read = async () => [...one(from), ...stored("success"), ...await said(page, "Success")]; expect(await read()).toEqual([]); await shot(page, "t121-3-row9");
    await broken(`T121.3 row 9 ${width}`, "the colour stored instead of the name", () => write(page, { ...LINKS, accent: "#0E7C3A" }), read);
  });

  it(`T121.3 row 10 ${width} reset takes only Accent out`, T, async () => {
    const page = await start(width); await accentTo(page, () => pickIn(page, "Success"), v => v === "success"); await closeBox(page);
    const from = await accentTo(page, () => pickIn(page, "/reset|inherit"), v => v === undefined), read = async () => [...one(from), ...stored(undefined)]; expect(await read()).toEqual([]);
    await broken(`T121.3 row 10 ${width}`, "Success gone with it", () => { const { success: _s, ...rest } = LINKS; return write(page, rest); }, read);
  });

  it(`T121.3 row 11 ${width} Birch: no link of A, the base colours`, T, async () => {
    const page = await start(width), from = w.writes.length; await funnel(page, B); await quiet(w); await js(page, "T121.places()");
    const read = async () => { const out: string[] = []; for (const [, words] of COLOURS) { const r = (await colour(page, words))[0]; if (!r) out.push(`no row ${words}`); else { if (/follows/i.test(r.says)) out.push(`${words} says ${j(r.says)}`); if (words === "Page background" && r.sample !== "#f5f7fa" || !r.sample || words === "Accent" && ["#fce7de", ""].includes(r.sample)) out.push(`${words} shows ${r.sample}, no base colour`); } } return out; };
    expect(await read()).toEqual([]); expect(w.writes.slice(from).map(x => x.path), "nothing written").toEqual([]); await shot(page, "t121-3-row11");
    await broken(`T121.3 row 11 ${width}`, "a link of A left standing", () => js(page, `(() => { const [c, l] = T121.find("^Border$", "top", "colour")[0], s = document.createElement("span"); s.textContent = "follows Muted text"; (T121.rowBox(c, l).matches("button") ? T121.rowBox(c, l) : c).append(s); })()`), read);
  });

  it(`T121.3 review ${width} '#12345' is refused in the opened colour`, T, async () => {
    const page = await start(width), wrote = w.writes.length; await openAccent(page); await typeExact(page, "#12345");
    const read = async () => { const t = [...await says(page), ...await js<string[]>(page, "T121.q('input').map(e => e.validationMessage)")]; return t.some(x => /#1a2b3c/i.test(x)) ? [] : ["no message asks for a colour like #1a2b3c"]; };
    await until(page, read, x => !x.length, 5000); await quiet(w); expect(await read()).toEqual([]); expect(w.writes.slice(wrote).map(x => j(x.body)), "nothing written").toEqual([]); expect(stored("#fce7de")).toEqual([]);
    await broken(`T121.3 review ${width} #12345`, "the message gone", () => js(page, `T121.q("body *").filter(e => /#1a2b3c/i.test(T121.own(e))).forEach(e => e.remove()), T121.q("input").forEach(e => e.setCustomValidity && e.setCustomValidity(""))`), read);
  });

  it(`T121.3 review ${width} each colour box is spoken with its setting's name`, T, async () => {
    const page = await start(width), read = async () => { const out: string[] = []; const S: [string, Fold | "top"][] = [...COLOURS.map(c => [`^${c[1]}$`, c[2] ? "top" : "more"] as [string, Fold | "top"]), ...ROLES.map(r => [r.label, r.where] as [string, Fold | "top"])];
      for (const [label, where] of S) { if (where !== "top") await fold(page, where); await settings(page, label, where, "colour"); const n = await js<string[]>(page, `T121.names(document.querySelector("[data-t121-press]"))`); if (!n.some(x => new RegExp(label, "i").test(x))) out.push(`${label} in ${where} is spoken as ${j(n)}`); } return out; };
    expect(await read()).toEqual([]);
    await broken(`T121.3 review ${width} spoken`, "Accent's box without its name", () => js(page, `(() => { const e = T121.find("^Accent$", "top", "colour")[0][0]; for (const l of [...(e.labels || [])]) l.removeAttribute("for"); e.removeAttribute("aria-label"); e.removeAttribute("aria-labelledby"); if (e.closest("label")) e.closest("label").replaceWith(...e.closest("label").childNodes); })()`), read);
  });

  it(`T121.3 review ${width} the opened colour closes when the focus leaves it`, T, async () => {
    const page = await start(width); await openAccent(page); const read = async () => await js<boolean>(page, "!!T121.at('menu') && T121.seen(T121.at('menu'))") ? ["the opened colour still stands there"] : [];
    await js(page, `T121.q("button, input, a[href], [tabindex]", T121.at("menu")).filter(e => e.tabIndex >= 0).at(-1)?.focus()`); await page.keyboard.press("Tab"); await page.waitForTimeout(300);
    if (await js(page, "!!T121.at('menu') && T121.at('menu').contains(document.activeElement)")) { await js(page, "T121.search().focus()"); await page.waitForTimeout(300); }
    expect(await read(), "after the focus left").toEqual([]); await js(page, "T121.forget()"); await broken(`T121.3 review ${width} focus`, "opened again", () => openAccent(page), read);
  });
});
