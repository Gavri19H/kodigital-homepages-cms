// T121.2: the settings of Look, Themes: eleven common ones in sight, the rest folded, nothing lost (INVENTORY.md) and nothing twice.
import { afterEach, describe, expect, it } from "vitest";
import { A, F12, NAMES, startWorld, type Obj, type World } from "./helpers/dyn-t121-world";
import { CHOICES, COLOURS, ELEVEN, FOLDS, FOURTEEN, ROLES, SIZES, broken, choices, choose, closeBox, colour, drawn, fill, find, fold, go, j, js, openBox, openThemes, otherWrites, pickIn, press, quiet, reload, save, says, section, setFilter, settings, shot, shows, themeWrites, toStart, until, type Fold, type Row, type Setting } from "./helpers/dyn-t121-themes";
import type { Page } from "playwright";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 540_000 };
const PADDING = SIZES.find(s => s.key === "card_defaults.padding_px")!;
const at = (t: Obj, key: string): unknown => { const [a, b] = key.split(".") as [string, string]; const v = t[a]?.[b]; return v === "" || v === null ? undefined : v; };
const count = (t: string) => t.split(/\s+/).filter(x => /[\p{L}\p{N}]/u.test(x)).length;
const hidden = async (page: Page, label: string, kind: "colour" | "list" | "px") => (await settings(page, label, "top", kind)).length === 0;

/** Row 1, as the screen opens. */
async function short(page: Page): Promise<string[]> {
  const out: string[] = [], name = await js<{ there: number; whole: number; high: number }>(page, "T121.funnelName()"), high = page.viewportSize()!.height;
  if (!name.whole) out.push(`the funnel's full name isn't to be read: it stands there ${name.there} times, whole ${name.whole} times`);
  if (name.high > 34) out.push(`the funnel's box is ${name.high} px high, no one line`);
  await toStart(page); const L: [string, Row | undefined][] = [], phone = await js<{ high: number; bottom: number }>(page, "T121.phone()");
  for (const e of ELEVEN) { const F = await settings(page, e.label, "top", e.kind); if (F.length !== 1) out.push(`${e.label} stands ${F.length} times above the folds`); L.push([e.label, F[0]]); }
  const under = page.viewportSize()!.width > 800 ? 0 : phone.bottom, first = await js<number | null>(page, "(() => { const H = T121.heads().filter(h => T121.at('col').contains(h) && h.hasAttribute('data-t121-head')).map(h => h.getBoundingClientRect().top); return H.length ? Math.min(...H) : null; })()");
  if (phone.high < 100) out.push(`the phone isn't in sight with them: ${Math.round(phone.high)} px`);
  for (const [n, r] of L) if (r) {
    if (r.bottom > high + 1 || r.top < under - 1) out.push(`${n} is out of sight: ${Math.round(r.top)} to ${Math.round(r.bottom)} of ${under} to ${high}`);
    if (first !== null && r.top > first) out.push(`${n} stands below the first fold`);
    if (String(r.look.size) !== "11.5px" || r.look.corner !== "7px" || r.look.ground !== "#ffffff" || r.look.font !== "Inter") out.push(`${n} is no white box of 11.5 px Inter with 7 px corners: ${j(r.look)}`);
  }
  const F = await js<{ key: string; open: boolean }[]>(page, "T121.folds()");
  for (const k of Object.keys(FOLDS)) { const f = F.find(x => x.key === k); if (!f || f.open) out.push(`${k}: ${f ? "stands open" : "no such fold"}`); }
  for (const c of COLOURS.filter(c => !c[2])) if (!await hidden(page, `^${c[1]}$`, "colour")) out.push(`${c[1]} isn't folded away`);
  for (const s of [...CHOICES.filter(c => c.where !== "top").map(c => ({ ...c, kind: "list" as const })), ...SIZES.map(c => ({ ...c, kind: "px" as const }))]) if (!await hidden(page, s.label, s.kind)) out.push(`${s.key} isn't folded away`);
  const long = (await js<string[]>(page, "T121.q('*', T121.at('col')).filter(e => T121.own(e) && !e.closest('option')).map(T121.own)")).filter(t => count(t) > 12); if (long.length) out.push("paragraphs: " + j(long));
  const inter = await js<boolean>(page, "document.fonts.ready.then(() => [...document.fonts].some(f => /^[\"']?Inter[\"']?$/.test(f.family) && f.status === 'loaded'))"); if (!inter) out.push("Inter isn't loaded");
  return out;
}
/** One of each, and the labels and hints of a place in the settings. */
async function once(page: Page, where: "top" | Fold): Promise<string[]> {
  await go(page, where); const out: string[] = []; if (where !== "top" && !await js<boolean>(page, `T121.folds().some(f => f.key === ${j(where)})`)) return [`${where} doesn't fold: its settings stand open`];
  const all: [string, string, "colour" | "list" | "px"][] = [...COLOURS.filter(c => (c[2] ? "top" : "more") === where).map(c => ["palette." + c[0], `^${c[1]}$`, "colour"] as [string, string, "colour"]), ...CHOICES.filter(c => c.where === where).map(c => [c.key, c.label, "list"] as [string, string, "list"]), ...SIZES.filter(c => c.where === where).map(c => [c.key, c.label, "px"] as [string, string, "px"]), ...ROLES.filter(c => c.where === where).map(c => [c.key, c.label, "colour"] as [string, string, "colour"])];
  for (const [key, label, kind] of all) { const n = (await settings(page, label, where, kind)).length; if (n !== 1) out.push(`${key} stands ${n} times in ${where}`); }
  const names = await js<string[]>(page, `T121.allNames(${j(where)})`), hints = await js<string[]>(page, `T121.hints(${j(where)})`);
  for (const n of names) if (count(n) > 3) out.push(`label of ${count(n)} words in ${where}: ${n}`);
  if (hints.length > 1 || hints.some(h => count(h) > 12)) out.push(`${hints.length} hints in ${where}: ${j(hints)}`);
  return out;
}
const PRESETS: [string, string][] = [["Apply", "^apply"], ["test", "\\btest\\b|a/b"], ["save as new", "^save as"], ["manage", "^manage"]];
async function presets(page: Page): Promise<string[]> {
  await fold(page, "presets"); const out: string[] = [];
  for (const [n, re] of PRESETS) { const c = await js<number>(page, `T121.q(T121.CLICK, T121.at("col")).filter(e => new RegExp(${j(re)}, "i").test(T121.text(e))).length`); if (c !== 1) out.push(`${n} stands ${c} times among the presets`); }
  const list = await js<boolean>(page, "[...T121.q('option', document)].length >= 0 && T121.q('select, [aria-haspopup], button', T121.root('presets')).some(e => e.matches('select') ? [...e.options].some(o => /Navy/.test(o.text)) : /preset|Navy/i.test(T121.text(e)))"); if (!list) out.push("no list with the preset Navy");
  return out;
}
const versions = (page: Page) => js<string[]>(page, "T121.q(T121.CLICK + ', option', T121.at('col')).map(T121.text).filter(t => /^(same as funnel|override|own colou?rs)/i.test(t))");

describe.each([1280, 390])("T121.2 at %i", width => {
  it(`T121.2 row 1 ${width} the eleven common settings with the phone, the rest folded`, T, async () => {
    w = await startWorld(width); const page = w.page; await openThemes(w); await toStart(page); await shot(page, "t121-2-row1");
    expect(await short(page)).toEqual([]);
    await broken(`T121.2 row 1 ${width}`, "a block of 900 px before the settings", () => js(page, `(() => { const d = document.createElement("div"); d.style.cssText = "height:900px;flex:none"; T121.press(null); T121.find("^Fill$|^Button fill$", "top", "list")[0][0].before(d); })()`), () => short(page));
  });

  it(`T121.2 row 2 ${width} every setting of the inventory once and working`, T, async () => {
    w = await startWorld(width, { second: true }); const page = w.page; await openThemes(w); const bad: string[] = [], seen = (x: string[]) => { bad.push(...x); };
    const tried = async (what: string, f: () => Promise<void>) => { try { await f(); } catch (e) { bad.push(`${what}: ${String((e as Error).message).slice(0, 400)}`); } };
    for (const where of ["top", ...Object.keys(FOLDS).filter(k => k !== "presets")] as ("top" | Fold)[]) await tried(where, async () => seen(await once(page, where)));
    await tried("presets", async () => seen(await presets(page))); seen((await versions(page)).map(v => `${v} stands on the main version`));
    const value = async (key: string, want: unknown) => { let v = at(w.theme(w.a), key); v = await until(page, async () => at(w.theme(w.a), key), x => x === want, 2500); if (v !== want) { await save(w); v = at(w.theme(w.a), key); } return v; };
    for (const s of CHOICES) await tried(s.key, async () => {
      await go(page, s.where); const n = await choices(page, s); if (n !== s.values!.length + 1) { bad.push(`${s.key} has ${n} choices instead of ${s.values!.length + 1} (inherited and ${s.values!.join(", ")})`); return; }
      const got: unknown[] = []; for (let i = n - 1; i >= 0; i--) { const was = at(w.theme(w.a), s.key); await go(page, s.where); await choose(page, s, i); const v = await until(page, async () => at(w.theme(w.a), s.key), x => x !== was, 4000); got.push(v); }
      got.pop(); const last = await value(s.key, undefined); if (last !== undefined) bad.push(`${s.key}: the first choice stores ${j(last)} instead of the inherited value`);
      if ([...got].sort().join() !== [...s.values!].sort().join()) bad.push(`${s.key} stores ${j(got)} instead of ${j(s.values)}`);
    });
    for (const [i, s] of SIZES.entries()) await tried(s.key, async () => { const v = s.key.includes("min_height") ? 40 + i : i + 1; await fill(page, s, String(v)); const got = await value(s.key, v); if (got !== v) bad.push(`${s.key} stores ${j(got)} instead of ${v}`); await fill(page, s, ""); if (await value(s.key, undefined) !== undefined) bad.push(`${s.key} emptied isn't inherited again`); });
    for (const s of ROLES) await tried(s.key, async () => { const miss = await openBox(page, s.label, s.where, FOURTEEN); if (miss.length) { bad.push(`${s.key} lacks ${miss.join(", ")}`); return; } await pickIn(page, "Muted text"); await closeBox(page); const got = await value(s.key, "text_muted"); if (got !== "text_muted") bad.push(`${s.key} stores ${j(got)} instead of the name text_muted`); });
    for (const [key, words] of COLOURS) await tried(key, async () => { await openBox(page, `^${words}$`, COLOURS.find(c => c[0] === key)![2] ? "top" : "more", FOURTEEN); await pickIn(page, "Muted text"); await closeBox(page); const got = await value("palette." + key, "text_muted"); if (got !== "text_muted") bad.push(`palette.${key} stores ${j(got)} instead of the name text_muted`); });
    if (w.raw(w.b).includes("text_muted")) bad.push("Birch's theme changed"); expect.soft(bad, "main version").toEqual([]);
    await openThemes(w, true); const V = await versions(page); await shot(page, "t121-2-row2-second"); expect(V.length, "second version: Same as funnel or override: " + j(V)).toBe(2); expect(V.some(v => /^same as funnel/i.test(v))).toBe(true);
    await openThemes(w); await broken(`T121.2 row 2 ${width}`, "Card shadow taken out of its fold", async () => { await go(page, "cards"); await js(page, `(() => { const s = T121.find("^(card )?shadows?$", "cards", "list")[0]; T121.rowBox(...s).remove(); })()`); }, () => once(page, "cards"));
  });

  it(`T121.2 row 3 ${width} Padding 65 under Cards is refused with its limit`, T, async () => {
    w = await startWorld(width); const page = w.page; await openThemes(w); await fold(page, "cards"); const before = w.raw(w.a), limit = async () => (await says(page)).filter(t => /\b64\b/.test(t)); expect(await limit(), "no 64 before").toEqual([]);
    await fill(page, PADDING, "65"); await until(page, limit, x => x.length > 0, 8000); await quiet(w); await shot(page, "t121-2-row3");
    const read = async () => [...(await limit()).length ? [] : ["the limit 64 isn't shown: " + (await says(page)).join(" | ").slice(0, 900)], ...w.raw(w.a) === before ? [] : ["stored: " + w.raw(w.a)], ...themeWrites(w).filter(x => x.status < 400).map(x => `a write was accepted: ${j(x.body)}`)];
    expect(await read()).toEqual([]); expect(w.writes.filter(x => x.status < 400).map(x => x.path), "nothing else stored").toEqual([]);
    await broken(`T121.2 row 3 ${width}`, "the message without its limit", () => js(page, `T121.q("body *").filter(e => /\\b64\\b/.test(T121.own(e))).forEach(e => { e.textContent = "Not saved"; })`), read);
  });

  it(`T121.2 row 4 ${width} 16 is drawn as a draft before the reply, one write to A alone`, T, async () => {
    w = await startWorld(width); const page = w.page; await openThemes(w); await fold(page, "cards"); const b = w.raw(w.b), quote = w.sectionsRow();
    await fill(page, PADDING, "65"); await until(page, async () => (await says(page)).some(t => /\b64\b/.test(t)), Boolean, 8000); await quiet(w); const from = w.writes.length, asked = w.previews.length;
    const pads = () => js<string[]>(page, "T121.pads()"), was = (await pads()).filter(p => p === "16px").length;
    w.hold.write = (path, body) => path.includes(String(w.a.public_id)) && /"padding_px":16\b/.test(body); await fill(page, PADDING, "16");
    expect(await until(page, async () => w.held.length, n => n > 0, 10_000), "a write of 16 leaves the page").toBe(1);
    const drawn = async () => (await pads()).filter(p => p === "16px").length > was ? [] : [`no card with 16 px inside: ${j(await pads())}`], early = await until(page, drawn, x => !x.length, Math.max(500, 5000 - (Date.now() - w.held[0]!.at)));
    const drafts = w.previews.slice(asked).filter(p => { try { return JSON.parse(p.body).frame_context?.draft_theme?.card_defaults?.padding_px === 16; } catch { return false; } }).length; await shot(page, "t121-2-row4");
    w.hold.write = undefined; w.held[0]!.go(); await quiet(w); await page.waitForTimeout(800);
    expect(early, "before the reply").toEqual([]); expect(drafts, "previews asked for as a draft with 16").toBeGreaterThan(0);
    const read = async () => { const L = themeWrites(w, from).map(x => x.body?.theme_json?.card_defaults?.padding_px), out: string[] = []; if (j(L) !== "[16]") out.push(`writes to A: ${j(L)} instead of one of 16`); if (otherWrites(w, from).length) out.push("other writes: " + j(otherWrites(w, from))); if (at(w.theme(w.a), PADDING.key) !== 16) out.push("stored: " + w.raw(w.a)); if (w.raw(w.b) !== b || w.sectionsRow() !== quote) out.push("something else changed"); return out; };
    expect(await read()).toEqual([]);
    await broken(`T121.2 row 4 ${width}`, "the card drawn without its 16 px", () => js(page, `for (const e of T121.q("iframe")[0].contentDocument.querySelectorAll("body, body *")) if (getComputedStyle(e).paddingTop === "16px") e.style.setProperty("padding", "3px", "important")`), drawn);
    await broken(`T121.2 row 4 ${width}`, "a second write", () => js(page, `fetch("/api/admin/leadgen/funnels/${w.a.public_id}/theme", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ theme_json: { card_defaults: { padding_px: 16 } } }) }).then(r => r.status)`), read);
  });

  it(`T121.2 row 5 ${width} after a reload Padding under Cards reads 16`, T, async () => {
    w = await startWorld(width); const page = w.page; await openThemes(w); await fill(page, PADDING, "16"); await until(page, async () => at(w.theme(w.a), PADDING.key), v => v === 16, 8000); await reload(w);
    const read = async () => { await fold(page, "cards"); const v = (await settings(page, PADDING.label, "cards", "px"))[0]?.value; return v === "16" ? [] : [`Padding under Cards reads ${j(v)}`]; };
    expect(await read()).toEqual([]); await shot(page, "t121-2-row5"); await broken(`T121.2 row 5 ${width}`, "another number in the box", () => js(page, `document.querySelector("[data-t121-press]").value = "12"`), read);
  });

  it(`T121.2 state ${width} the message of Themes stays off Templates`, T, async () => {
    w = await startWorld(width, { theme: F12 }); const page = w.page; await openThemes(w); await fill(page, PADDING, "65"); await until(page, async () => (await says(page)).some(t => /\b64\b/.test(t)), Boolean, 8000);
    await js(page, "window.scrollTo(0, 0)"); await press(page, `T121.press(T121.q("[role=tab]").find(e => T121.text(e) === "Templates"))`, "Templates"); await page.waitForTimeout(800);
    const read = async () => (await says(page)).filter(t => /\b64\b/.test(t) && /padding|between|limit|most|pixels|px/i.test(t)); expect(await read(), "on Templates").toEqual([]);
    await broken(`T121.2 state ${width} other tab`, "the message carried over", () => js(page, `(() => { const p = document.createElement("p"); p.textContent = "Padding: at most 64 px"; document.body.prepend(p); })()`), read);
  });
  it(`T121.2 review ${width} a choice taken back to inherited, at once and while the write runs, is stored as inherited`, T, async () => {
    w = await startWorld(width); const page = w.page, s = CHOICES[2]!; await openThemes(w); const read = async () => { const v = at(w.theme(w.a), s.key); return v === undefined ? [] : [`${s.key} is stored as ${j(v)} instead of inherited`]; };
    const settled = async () => { await quiet(w); await page.waitForTimeout(1500); await quiet(w); };
    await choose(page, s, 2); await choose(page, s, 0); await settled(); expect(await read(), "taken back at once").toEqual([]);
    w.hold.write = path => path.includes(String(w.a.public_id)) && !w.held.length; await choose(page, s, 3); expect(await until(page, async () => w.held.length, n => n > 0, 8000), "the write runs").toBe(1);
    await choose(page, s, 0); await page.waitForTimeout(1500); w.held[0]!.go(); await settled(); w.hold.write = undefined; expect(await read(), "taken back while the write runs").toEqual([]);
    await broken(`T121.2 review ${width} inherited`, "the choice stored after all", () => js(page, `fetch("/api/admin/leadgen/funnels/${w.a.public_id}/theme", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ theme_json: { typography: { size: "m" } } }) }).then(r => r.status)`), read);
  });

  it(`T121.2 review ${width} a refused number shows only its own sentence`, T, async () => {
    w = await startWorld(width, { theme: F12 }); const page = w.page; await openThemes(w); await fold(page, "cards"); const was = new Set(await says(page)); await fill(page, PADDING, "65"); await until(page, async () => (await says(page)).some(t => /\b64\b/.test(t)), Boolean, 8000); await quiet(w);
    const rows = () => js<number>(page, `(() => { const e = T121.q("body *").find(e => /\\b64\\b/.test(T121.own(e))); if (!e) return 0; const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map(x => Math.round(x.top / 6))).size; })()`);
    const read = async () => { const L = (await says(page)).filter(t => !was.has(t) && !/^(unsaved changes|not saved|saving)\W*$/i.test(t)), t = L.join(" "); return /\b64\b/.test(t) && (t.match(/[.!?](\s|$)/g) ?? []).length <= 1 && !/validation|colou?r|contrast|design system/i.test(t) && t.split(/\s+/).length <= 12 && await rows() <= (width > 800 ? 1 : 2) ? [] : [`the message (at most 12 words, ${width > 800 ? "one row" : "two lines"}) takes ${await rows()} rows: ${j(L)}`]; };
    expect(await read()).toEqual([]); await broken(`T121.2 review ${width} own sentence`, "a sentence about colours added", () => js(page, `(() => { const p = document.createElement("p"); p.textContent = "Custom colors skip the design system."; T121.at("col").append(p); })()`), read);
  });

  it(`T121.2 review ${width} with a message under the bar the phone and the settings still end inside the window`, T, async () => {
    w = await startWorld(width, { theme: F12 }); const page = w.page; await openThemes(w); const was = await says(page); await save(w); const line = (await says(page)).filter(t => !was.includes(t)); await shot(page, "t121-2-message");
    expect(line.length, "a message comes with Save").toBeGreaterThan(0);
    const read = () => js<string[]>(page, `(() => { const c = T121.at("col"), f = T121.at("frame").getBoundingClientRect(), L = T121.q(T121.CLICK + ", " + T121.FIELD, c), e = Math.round(Math.max(...L.map(x => x.getBoundingClientRect().bottom))), h = Math.round(c.getBoundingClientRect().height), out = []; if (innerWidth < 800) { if (h > innerHeight) out.push("the settings are " + h + " px high"); if (f.right > innerWidth + 1) out.push("the phone is wider than the window"); return out; } if (e > innerHeight + 1) out.push("the settings end at " + e + " of " + innerHeight); if (f.bottom > innerHeight + 1) out.push("the phone ends at " + Math.round(f.bottom) + " of " + innerHeight); return out; })()`);
    expect(await read()).toEqual([]); await broken(`T121.2 review ${width} message`, "the settings pushed down and longer", () => js(page, `(() => { const d = document.createElement("div"); d.style.cssText = "height:900px;flex:none"; T121.press(null); T121.find("^Fill$|^Button fill$", "top", "list")[0][0].before(d); })()`), read);
  });

  it(`T121.2 review ${width} no note about a logo in or around the phone`, T, async () => {
    w = await startWorld(width); const page = w.page; await openThemes(w); const read = async () => [...await says(page), ...await shows(page)].filter(t => /logo/i.test(t)).map(t => "a note about the logo: " + t);
    for (const n of [NAMES.start, NAMES.details, NAMES.loan]) { await section(page, n); await until(page, () => shows(page), d => d.includes(n), 8000); expect(await read(), n).toEqual([]); }
    await broken(`T121.2 review ${width} logo`, "a note put into the phone", () => js(page, `(() => { const D = T121.at("frame").contentDocument, p = D.createElement("p"); p.textContent = "No logo set"; D.body.append(p); })()`), read);
  });
  const typed = async (page: Page, v: string) => { await fold(page, "cards"); if ((await settings(page, PADDING.label, "cards", "px")).length !== 1) throw new Error("no Padding under Cards"); await page.locator("[data-t121-press]").fill(v); };
  const news = async (page: Page, was: string[]) => (await says(page)).filter(t => !was.includes(t) && !/^saved\b|^(unsaved changes|not saved|saving)\W*$/i.test(t)); // what the top Save says when it is done belongs to another batch
  const over = (page: Page, theme: Obj) => js(page, `fetch("/api/admin/leadgen/funnels/${w.a.public_id}/theme", { method: "PUT", headers: { "content-type": "application/json" }, body: ${j(j({ theme_json: theme }))} }).then(r => r.status)`);

  /** A runs on the preset Dusk, opened anew. */
  const dusk = async (page: Page) => { await w.kit.send("POST", "/themes", { name: "Dusk", roles: { brand_primary: "#4A148C", accent: "#7A1FA2", page_bg: "#EDE7F6", card: "#FFFDE7", text: "#212121", success: "#00695C", error: "#B71C1C" }, typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } }, { "X-Look-Version": "1" });
    await openThemes(w); await fold(page, "presets"); await js(page, `T121.press(T121.q("select", T121.at("col")).find(e => [...e.options].some(o => /Dusk/.test(o.text))))`); await page.locator("[data-t121-press]").selectOption({ label: "Dusk" }); await press(page, `T121.press(T121.q("button", T121.at("col")).find(e => /^apply/i.test(T121.text(e))))`, "Apply"); await quiet(w); await reload(w); };
  // The question at the first change of a funnel with a preset: what lies over the window, its box, its buttons.
  const COPY = /copy of this theme/i, box = (re: RegExp) => `T121.q("dialog, [role=dialog]").find(e => ${re}.test(T121.text(e)))`;
  const ask = (re: RegExp) => `(() => { const D = ${box(re)}; if (!D) return null; const B = T121.q("button, [role=button]", D), alpha = c => { const m = c.match(/rgba?\\(([^)]+)\\)/), v = m ? m[1].split(",") : []; return v.length > 3 ? +v[3] : m ? 1 : 0; }, W = innerWidth * innerHeight, area = e => { const r = e.getBoundingClientRect(); return Math.max(0, Math.min(innerWidth, r.right) - Math.max(0, r.left)) * Math.max(0, Math.min(innerHeight, r.bottom) - Math.max(0, r.top)) / W; };
    const over = [D, ...T121.q("*", D)].map(e => [alpha(getComputedStyle(e).backgroundColor) * +getComputedStyle(e).opacity, area(e)]).filter(x => x[0] > 0.6).map(x => x[1]), behind = [T121.at("frame"), T121.at("col")].filter(e => e && T121.seen(e)).length;
    return { words: B.reduce((t, e) => t.replace(T121.text(e), " "), T121.text(D)).trim(), fonts: [D, ...T121.q("*", D)].filter(e => T121.own(e)).map(e => getComputedStyle(e).fontFamily.split(",")[0].replace(/["']/g, "")).filter(f => f !== "Inter"), off: [...B.map(e => { const c = getComputedStyle(e), v = [c.fontSize, c.fontWeight, c.padding, c.borderTopLeftRadius].join(" "); return v === "11.5px 600 5px 12px 7px" ? "" : T121.text(e) + ": " + v; }), ...[D, ...T121.q("*", D)].filter(e => T121.own(e) && !e.closest("button") && getComputedStyle(e).fontSize !== "12.5px").map(e => "words " + getComputedStyle(e).fontSize), ...[D, ...T121.q("*", D)].filter(e => T121.hex(getComputedStyle(e).backgroundColor) === "#ffffff" && T121.q("button", e).length > 1).slice(0, 1).map(e => getComputedStyle(e).borderTopLeftRadius).filter(c => c !== "9px").map(c => "box corner " + c)].filter(Boolean), covered: Math.round(Math.max(0, ...over) * 100), back: D.matches("dialog") ? alpha(getComputedStyle(D, "::backdrop").backgroundColor) : 0, behind, buttons: B.map(e => [T121.text(e), T121.hex(getComputedStyle(e).backgroundColor)]) }; })()`, Q = ask(COPY);
  interface Question { words: string; off: string[]; fonts: string[]; covered: number; back: number; behind: number; buttons: [string, string][] }
  const question = (page: Page, re = COPY) => until(page, () => js<Question | null>(page, ask(re)), Boolean, 5000);
  const answer = async (page: Page, yes: boolean, re = COPY) => { await press(page, `T121.press(T121.q("button, [role=button]", ${box(re)}).find(e => (T121.hex(getComputedStyle(e).backgroundColor) === "#1b3a5c") === ${yes}))`, yes ? "the navy button" : "the white button"); await page.waitForTimeout(400); };
  const dot = (page: Page) => js<boolean>(page, `T121.says().some(t => /unsaved/i.test(t)) || T121.q("header *, h1 *, [class*=bar] *").some(e => { const r = e.getBoundingClientRect(), m = getComputedStyle(e).backgroundColor.match(/\\d+/g) || []; return r.top < 70 && r.width <= 12 && r.height <= 12 && !T121.text(e) && +m[0] > 200 && +m[1] > 90 && +m[1] < 190 && +m[2] < 100; })`);

  const asked = async (page: Page, re = COPY) => { const q = await js<Question | null>(page, ask(re)), out: string[] = []; if (!q) return ["no question"]; if (q.covered > 60 || q.back > 0.6 || q.behind < 2) out.push(`the editor behind can't be seen: ${q.covered} % of the window covered, ${q.behind} of phone and settings`); if (q.buttons.length !== 2 || q.buttons.filter(b => b[1] === "#1b3a5c").length !== 1) out.push("not two buttons, one navy: " + j(q.buttons)); if (q.off.length) out.push("not 11.5 / 600, 5 x 12, corner 7 (buttons), 12.5 (words), corner 9 (box): " + j(q.off)); if (count(q.words) > 12 || q.fonts.length) out.push(`${count(q.words)} words, fonts beside Inter ${j(q.fonts)}: ${q.words}`); return out; };
  const override = async (page: Page) => { const o = page.locator("select", { has: page.locator("option", { hasText: /^\s*(override|own colou?rs)/i }) }); if (await o.count()) await o.first().selectOption(await o.first().locator("option", { hasText: /^\s*(override|own colou?rs)/i }).first().getAttribute("value") ?? ""); else await press(page, `T121.press(T121.q(T121.CLICK, T121.at("col")).find(e => /^(override|own colou?rs)/i.test(T121.text(e))))`, "Override"); await page.waitForTimeout(600); await quiet(w); await js(page, "T121.places()"); };
  const SHEET = `(() => { const d = document.createElement("div"); d.setAttribute("role", "dialog"); d.style.cssText = "position:fixed;inset:0;background:#fff;z-index:2147483647"; d.innerHTML = "Create a copy of this theme?" + "<button style='background:#1b3a5c'>Yes</button>".repeat(3); document.body.append(d); })()`;

  it(`T121.2 review ${width} second version on Override: after Save the phone shows its Page and Display font without a reload`, T, async () => {
    w = await startWorld(width, { theme: F12, second: true }); const page = w.page; await openThemes(w, true); await override(page); await openBox(page, "^Page$", "top", FOURTEEN); await pickIn(page, "Error"); await closeBox(page); await choose(page, CHOICES[0]!, 3); await save(w); await page.waitForTimeout(1500); await quiet(w); await shot(page, "t121-2-override-saved");
    const read = async () => { const c = (await colour(page, "Page"))[0]?.sample ?? "", f = (await settings(page, CHOICES[0]!.label, "top", "list"))[0]?.value ?? "", d = await drawn(page), out: string[] = [], grounds = await js<string[]>(page, `(() => { const D = T121.q("iframe")[0].contentDocument, W = D.defaultView; return [...new Set([D.documentElement, ...D.querySelectorAll("body, body *")].filter(e => { const r = e.getBoundingClientRect(); return r.width * r.height > W.innerWidth * W.innerHeight * 0.3; }).map(e => T121.hex(W.getComputedStyle(e).backgroundColor)).filter(Boolean))]; })()`);
      if (!/error/i.test((await colour(page, "Page"))[0]?.says ?? "") || !c || !f) out.push(`the rows don't show the choice: ${c} ${f}`); if (!grounds.includes(c)) out.push(`Page is ${c}, the phone's grounds are ${grounds}`); if (!String(d?.head?.font).toLowerCase().replace(/[^a-z]/g, "").includes(f.replace(/[^a-z]/g, ""))) out.push(`Display font is ${f}, the phone's headline stands in ${d?.head?.font}`); return out; };
    expect(await read()).toEqual([]); await broken(`T121.2 review ${width} Override in the phone`, "the phone's headline in another font", () => js(page, `T121.q("iframe")[0].contentDocument.querySelectorAll("body *").forEach(e => e.style.setProperty("font-family", "Arial", "important"))`), read);
  });

  it.each(["yes", "no"])(`T121.2 review ${width} a preset applied over an own theme asks like the copy question, answered %s`, T, async say => {
    w = await startWorld(width, { theme: F12 }); const page = w.page, re = /theme|preset/i; await openThemes(w); const before = w.raw(w.a), birch = w.raw(w.b), look = async () => j((await colour(page, "Accent")).map(r => [r.sample, r.says])), was = await look();
    await fold(page, "presets"); await js(page, `T121.press(T121.q("select", T121.at("col")).find(e => [...e.options].some(o => /Navy/.test(o.text))))`); await page.locator("[data-t121-press]").selectOption({ label: "Navy" }); await press(page, `T121.press(T121.q("button", T121.at("col")).find(e => /^apply/i.test(T121.text(e))))`, "Apply");
    const q0 = await question(page, re); await shot(page, "t121-2-apply-question"); expect(q0, "a question on the page; the browser's own: " + j(w.asked)).not.toBeNull(); const read = () => asked(page, re); expect(await read()).toEqual([]); expect(w.raw(w.a), "nothing stored before the answer").toBe(before);
    await answer(page, say === "yes", re); await page.waitForTimeout(1200); await quiet(w); expect(await js(page, ask(re)), "the question is gone").toBeNull(); await shot(page, "t121-2-apply-" + say);
    const done = async () => { const out: string[] = []; if ((w.raw(w.a) === before) !== (say === "no")) out.push(`answered ${say}, stored is ${w.raw(w.a)}`); const now = await look(); if (say === "no" && now !== was) out.push(`answered no, Accent shows ${now}, before ${was}`); if (w.raw(w.b) !== birch) out.push("Birch changed"); if (await dot(page)) out.push("the orange dot is on"); return out; };
    expect(await done()).toEqual([]); await broken(`T121.2 review ${width} Apply ${say}: answer`, say === "no" ? "another theme stored" : "the old theme stored again", async () => { if (say === "no") await over(page, { palette: { accent: "error" } }); else w.kit.database.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(before, w.a.public_id); }, done);
    await broken(`T121.2 review ${width} Apply ${say}: look`, "a white sheet with three navy buttons", () => js(page, SHEET), read);
  });

  it.each(["yes", "no"])(`T121.2 review ${width} the question at a preset's first change, answered %s`, T, async say => {
    w = await startWorld(width); const page = w.page; await dusk(page); const before = w.raw(w.a), birch = w.raw(w.b), from = w.writes.length, presets = () => js<string>(page, `fetch("/api/admin/leadgen/themes").then(r => r.text())`), P = await presets(), was = (await colour(page, "Accent"))[0];
    await openBox(page, "^Accent$", "top", FOURTEEN); await pickIn(page, "Muted text"); const q0 = await question(page); await shot(page, "t121-2-question"); expect(q0, "a question about a copy of the theme").not.toBeNull();
    const read = () => asked(page);
    expect(await read()).toEqual([]); expect(themeWrites(w, from).filter(x => x.status < 400).length, "nothing stored before the answer").toBe(0);
    await answer(page, say === "yes"); await page.waitForTimeout(1200); await quiet(w); expect(await js(page, Q), "the question is gone").toBeNull(); await closeBox(page); await shot(page, "t121-2-question-" + say);
    const done = async () => { const v = at(w.theme(w.a), "palette.accent"), r = (await colour(page, "Accent"))[0], out: string[] = []; if (say === "yes" ? v !== "text_muted" : w.raw(w.a) !== before) out.push(`answered ${say}, stored is ${w.raw(w.a)}`); if (say === "yes" ? !/Muted text/.test(r?.says ?? "") : r?.sample !== was?.sample || r?.says !== was?.says) out.push(`answered ${say}, Accent shows ${j(r?.says)} ${r?.sample}, before ${j(was?.says)} ${was?.sample}`); if (w.raw(w.b) !== birch) out.push("Birch changed"); if (await presets() !== P) out.push("the presets changed"); if (await dot(page)) out.push(`answered ${say}, the orange dot is on`); return out; };
    expect(await done()).toEqual([]);
    if (say === "no") { await save(w); await page.waitForTimeout(1200); await quiet(w); expect(await js(page, Q), "a later Save asks nothing").toBeNull(); expect(await done(), "after a later Save").toEqual([]); }
    await broken(`T121.2 review ${width} question ${say}: answer`, "another accent stored", () => over(page, { palette: { accent: "error" } }), done);
    await broken(`T121.2 review ${width} question ${say}: look`, "a white sheet with the question and three navy buttons", () => js(page, SHEET), read);
  });

  it.each(["by itself", "at Save"])(`T121.2 review ${width} a refusal %s is said once, in the row at the Save`, T, async how => {
    w = await startWorld(width, { theme: F12 }); const page = w.page; await openThemes(w); await typed(page, "65"); if (how === "at Save") await save(w); else await page.keyboard.press("Tab"); await until(page, async () => (await says(page)).some(t => /\b64\b/.test(t)), Boolean, 8000); await quiet(w); await js(page, "scrollTo(0, 0)"); await page.waitForTimeout(300); await shot(page, "t121-2-refused-once-" + how.replace(/ /g, "-"));
    const read = () => js<string[]>(page, `(() => { const S = T121.q("button").find(e => T121.text(e) === "Save" && !e.closest("dialog, [role=dialog]")).getBoundingClientRect(), L = T121.q("body *").filter(e => /\\b64\\b/.test(T121.own(e)) && !e.closest("option, script, style")).map(e => { const r = e.getBoundingClientRect(); return [T121.own(e), Math.round(r.top - S.top), Math.round(r.top - S.bottom)]; }); return L.length === 1 && L[0][1] > -20 && L[0][2] < 40 ? [] : ["said " + L.length + " times (words, px from the Save's top and bottom): " + JSON.stringify(L)]; })()`);
    expect(await read()).toEqual([]); await broken(`T121.2 review ${width} once ${how}`, "the sentence a second time at the box", () => js(page, `(() => { const p = document.createElement("p"); p.textContent = "Use 0 to 64 pixels."; T121.at("col").append(p); })()`), read);
  });

  it.each(["main version", "second version on Override"])(`T121.2 review ${width} a refusal goes at the next change of a setting, %s`, T, async which => {
    const second = which !== "main version"; w = await startWorld(width, { theme: F12, second }); const page = w.page; await openThemes(w, second);
    if (second) await override(page);
    await fill(page, PADDING, "65"); if (second) await save(w); /* a second version is stored by Save alone */ await until(page, async () => (await says(page)).some(t => /\b64\b/.test(t)), Boolean, 8000); await quiet(w); await shot(page, "t121-2-refusal-stands" + (second ? "-second" : ""));
    const read = async () => (await says(page)).filter(t => /\b64\b/.test(t)).map(t => "the refusal still stands: " + t); expect((await read()).length, "65 is refused").toBeGreaterThan(0);
    // The answers are held: what is said now comes from the change, not from a new answer.
    w.hold.write = () => true; await choose(page, CHOICES[2]!, 3); const left = await until(page, read, x => !x.length, 1500); await shot(page, "t121-2-refusal-gone" + (second ? "-second" : "")); expect(left).toEqual([]);
    await broken(`T121.2 review ${width} refusal goes, ${which}`, "the refusal put back under the bar", () => js(page, `(() => { const p = document.createElement("p"); p.textContent = "The card padding must be between 0 and 64 pixels."; document.body.prepend(p); })()`), read); w.hold.write = undefined;
  });

  it(`T121.2 review ${width} a press on the word of a colour picks it like its spot`, T, async () => {
    w = await startWorld(width, { theme: F12 }); const page = w.page; await openThemes(w); let on = true;
    const read = async () => { const out: string[] = []; for (const [word, want] of [["Muted text", "text_muted"], ["Darker", "darker"], ["Reset to inherited", undefined]] as const) { await openBox(page, "^Accent$", "top", FOURTEEN); if (!on) await js(page, `T121.at("menu").addEventListener("click", e => { e.stopImmediatePropagation(); e.preventDefault(); }, true)`);
      const was = j(at(w.theme(w.a), "palette.accent") ?? null), there = await js<boolean>(page, `T121.press(T121.q("*", T121.at("menu")).find(e => T121.own(e) === ${j(word)}))`); if (!there) { out.push(word + " doesn't stand there"); continue; }
      const e = page.locator("[data-t121-press]"), before = await e.boundingBox(); await e.click({ timeout: 6000 }); const moved = j(before); // the click waits until the menu stands still
      await until(page, async () => j(at(w.theme(w.a), "palette.accent") ?? null), v => v !== was, 4000); await quiet(w); await closeBox(page); const v = at(w.theme(w.a), "palette.accent"); if (j(v ?? null) === was || (want === "darker" ? v === undefined : v !== want)) out.push(`a press on the word ${word} leaves Accent at ${j(v)}; the word stood at ${moved}`); } return out; };
    expect(await read()).toEqual([]); await broken(`T121.2 review ${width} words of the menu`, "a menu that doesn't take the press", async () => { on = false; }, read);
  });

  it(`T121.2 review ${width} a filter of the library doesn't light the orange dot`, T, async () => {
    w = await startWorld(width, { theme: F12 }); const page = w.page; await openThemes(w); const read = async () => await dot(page) ? ["the orange dot is on: " + j((await says(page)).filter(t => /unsaved/i.test(t)))] : []; expect(await read(), "as it opens").toEqual([]);
    for (const [k, v] of [["activit", "Insurance"], ["vertical", "Home"]] as const) { await setFilter(page, k, v); await page.waitForTimeout(600); expect(await read(), v).toEqual([]); } await find(page, "home"); await page.waitForTimeout(900); expect(await read(), "home typed in Search sections").toEqual([]); await shot(page, "t121-2-filter-dot");
    w.hold.write = path => path.includes(String(w.a.public_id)); await broken(`T121.2 review ${width} dot`, "a real change, its write held", async () => { await choose(page, CHOICES[2]!, 3); await until(page, () => dot(page), Boolean, 5000); }, read); w.hold.write = undefined;
  });

  it.each([false, true])(`T121.2 review ${width} 16 typed and Save pressed at once is stored, after a refusal: %s`, T, async after => {
    w = await startWorld(width, { theme: F12 }); const page = w.page; await openThemes(w); await fold(page, "cards"); const was = await says(page), raw = w.raw(w.a);
    expect(await over(page, { ...F12, card_defaults: { padding_px: "16" } }), "the store refuses a number sent as text").toBeGreaterThanOrEqual(400); expect(w.raw(w.a), "and keeps what it has").toBe(raw);
    if (after) { await fill(page, PADDING, "65"); await until(page, async () => (await news(page, was)).some(t => /\b64\b/.test(t)), Boolean, 8000); await quiet(w); }
    await typed(page, "16"); await save(w); await page.waitForTimeout(1200); await quiet(w); await shot(page, "t121-2-save-at-once" + (after ? "-refused" : ""));
    const read = async () => { const v = at(w.theme(w.a), PADDING.key), n = await news(page, was); return [...v === 16 ? [] : [`stored is ${j(v)} instead of 16`], ...n.length ? ["a message stands there: " + j(n)] : []]; };
    expect(await read()).toEqual([]); await broken(`T121.2 review ${width} Save at once ${after}`, "12 stored instead", () => over(page, { ...F12, card_defaults: { padding_px: 12 } }), read);
  });

  it(`T121.2 review ${width} a refusal at Save is short`, T, async () => {
    w = await startWorld(width, { theme: F12 }); const page = w.page; await openThemes(w); await fold(page, "cards"); const was = await says(page); await typed(page, "65"); await save(w); await until(page, () => news(page, was), x => x.length > 0, 5000); await shot(page, "t121-2-refused-at-save");
    const read = async () => { const n = (await news(page, was)).join(" "), rows = await js<number>(page, `(() => { const e = T121.q("body *").filter(e => /\\b64\\b/.test(T121.own(e))); return Math.max(0, ...e.map(x => { const r = document.createRange(); r.selectNodeContents(x); return new Set([...r.getClientRects()].map(c => Math.round(c.top / 6))).size; })); })()`), k = n.split(/\s+/).length; return /\b64\b/.test(n) && k <= 12 && rows <= (width > 800 ? 1 : 2) ? [] : [`${k} words in ${rows} rows: ${j(n)}`]; };
    expect(await read()).toEqual([]); await broken(`T121.2 review ${width} short refusal`, "thirteen words more", () => js(page, `(() => { const e = T121.q("body *").find(e => /\\b64\\b/.test(T121.own(e))); e.append(" and here is a much longer story than anybody would ever want to read"); })()`), read);
  });

  it(`T121.2 review ${width} 1.5 gets a word and isn't sent`, T, async () => {
    w = await startWorld(width, { theme: F12 }); const page = w.page; await openThemes(w); await fold(page, "cards"); const was = await says(page), from = w.writes.length; await typed(page, "1.5"); await page.keyboard.press("Tab"); await page.waitForTimeout(1200); await quiet(w); await shot(page, "t121-2-half");
    const NEW = `T121.q("body *").filter(e => { const t = T121.own(e); return /[a-z]{3}/i.test(t) && !${j(was)}.includes(t) && !/^(unsaved changes|not saved|saving|saved)\\W*$/i.test(t) && !e.closest("option, script, style"); })`, read = async () => (await js<string[]>(page, NEW + ".map(T121.own)")).length ? [] : ["1.5 stands there and no word says that it can't be"];
    expect.soft(themeWrites(w, from).map(x => x.body?.theme_json?.card_defaults), "nothing sent").toEqual([]); expect(await read()).toEqual([]); await broken(`T121.2 review ${width} 1.5`, "the word taken away", () => js(page, NEW + ".forEach(e => e.remove())"), read);
  });

  it(`T121.2 review ${width} after a faster second window the settings show what is stored`, T, async () => {
    w = await startWorld(width, { theme: F12 }); const page = w.page; await openThemes(w); const other = await w.window(); await openThemes(w, false, other); await choose(other, CHOICES[3]!, 2); await quiet(w); await other.close(); await choose(page, CHOICES[2]!, 3); await quiet(w); await page.waitForTimeout(1200); await quiet(w); await shot(page, "t121-2-second-window");
    const read = async () => { const out: string[] = []; for (const s of [CHOICES[2]!, CHOICES[3]!]) { const v = (await settings(page, s.label, s.where, "list"))[0]?.value, t = at(w.theme(w.a), s.key); if (v !== String(t ?? "")) out.push(`${s.key} shows ${j(v)} while ${j(t)} is stored`); } return out; };
    expect(await read()).toEqual([]); await broken(`T121.2 review ${width} second window`, "Fill stored otherwise", () => over(page, { ...w.theme(w.a), button_defaults: { fill: "soft" } }), read);
  });

  it(`T121.2 review ${width} a preset's values stand in the rows after Save without a reload`, T, async () => {
    w = await startWorld(width); const page = w.page; await dusk(page);
    const rows = async () => { const out: string[] = []; for (const c of COLOURS.filter(c => c[2])) { const r = (await colour(page, c[1]))[0]; out.push(`${c[1]}: ${r?.sample} ${r?.says}`); } return out; };
    await openBox(page, "^Card$", "top", FOURTEEN); await pickIn(page, "Muted text"); if (await question(page)) await answer(page, true); await quiet(w); await closeBox(page); await save(w); const now = await rows(); await shot(page, "t121-2-preset"); await reload(w);
    const read = async () => { const L = await rows(); return [...L.some(x => /^Accent: #7a1fa2/.test(x)) ? [] : ["Accent isn't the preset's: " + j(L)], ...L.filter((x, i) => x !== now[i]).map(x => `after a reload ${j(x)}, before it ${j(now[L.indexOf(x)])}`)]; };
    expect(await read()).toEqual([]); await broken(`T121.2 review ${width} preset`, "Accent shown in another colour", () => js(page, `(() => { const [c, l] = T121.find("^Accent$", "top", "colour")[0]; T121.rowBox(c, l).querySelectorAll("*").forEach(e => { if (T121.hex(getComputedStyle(e).backgroundColor) === "#7a1fa2") e.style.setProperty("background", "#00ff00", "important"); }); })()`), read);
  });

  it(`T121.2 review ${width} a colour reset by Save stays reset at the next edit`, T, async () => {
    w = await startWorld(width, { theme: F12 }); const page = w.page; await openThemes(w); await openBox(page, "^Accent$", "top", FOURTEEN); await pickIn(page, "/reset|inherit"); await save(w); await closeBox(page); await choose(page, CHOICES[2]!, 3); await quiet(w); await page.waitForTimeout(1200); await quiet(w);
    const read = async () => { const t = w.theme(w.a); return [...t.palette?.accent === undefined ? [] : [`Accent is stored as ${t.palette.accent}`], ...t.typography?.size === "l" ? [] : [`the next edit isn't stored: ${t.typography?.size}`]]; };
    expect(await read()).toEqual([]); await broken(`T121.2 review ${width} reset`, "Accent stored again", () => over(page, { ...F12, typography: { size: "l" } }), read);
  });
  void [A, colour];
});
