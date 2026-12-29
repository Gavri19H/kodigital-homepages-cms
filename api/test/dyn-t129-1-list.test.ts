// T129.1: one place per connection. The list, each open connection, the whole inventory of both committed drafts, looking without writing.
import { describe, expect, it } from "vitest";
import { twice } from "./helpers/cms-design";
import { C, KIND, LINES, NINE, TAG, add, clean, controls, enter, hit, inWorld, isOpen, js, opened, openRow, press, proven, rowsOf, says, set, spoil, store, unfold, until, valueOf, type Control, type Obj, type World } from "./helpers/dyn-t129-page";
import type { Page } from "playwright";

const EIGHT = ["Pine", "Fern", "Moss", "Adler", "Lime", "Loom", "Oak", "Post"], ALL = [...EIGHT, "Rose"];
const reads = (page: Page, where = "T129.box()") => js<string>(page, `T129.text(${where})`);
/** What stands open the moment a connection opens, and what only Request or Test show (S0, THE SCREEN). An Address that belongs to a request may stand in either: noted. */
const OPEN: Record<string, RegExp[]> = { Pine: [/^name$/i, /key/i], Fern: [/^name$/i, /pixel/i, /browser/i, /server/i, /version/i], Moss: [/^name$/i], Adler: [/^name$/i, /tag/i], Lime: [/^name$/i, /key/i], Loom: [/^name$/i, /key/i], Oak: [/^name$/i, /offer/i], Rose: [/^name$/i, /script/i, /pixel id/i], Post: [/^name$/i] };
const REQUEST = [/^method$/i, /^body( type)?$/i, /^header/i], TEST: Record<string, RegExp[]> = { Pine: [/ending/i], Fern: [/test.*code/i], Loom: [/^test mode/i, /ending/i] };
const hasRequest = (n: string) => ["Pine", "Fern", "Moss", "Loom", "Post"].includes(n);

/** The choices as ccb214d74 offers them: none is dropped. */
const METHODS = ["GET", "POST", "PUT"], BODIES: Record<string, string> = { json: "JSON", query: "Address parameters", form: "Form" }, PLATFORMS = ["TikTok", "Snapchat", "Pinterest", "X", "Bing", "Reddit", "Quora", "Custom"];
/** Row 1: every connection one line with its name, its kind and how it stands. */
async function listFaults(page: Page, names: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const r of await rowsOf(page, names)) {
    if (r.times !== 1) out.push(`${r.name} stands ${r.times} times`);
    if (!r.text.includes(KIND[r.name]!)) out.push(`${r.name} doesn't say ${KIND[r.name]}: ${r.text.slice(0, 80)}`);
    if (!/\b(On|No key)$/.test(r.text)) out.push(`${r.name} doesn't end in On or No key: ${r.text.slice(0, 80)}`);
    if (Math.abs(r.high - 29) /* T227.1 one-table */ > 2) out.push(`${r.name} is ${r.high} px high instead of 29`);
    if (r.bold < 600) out.push(`${r.name} isn't bold`);
  }
  const c = await js<Control[]>(page, "T129.plain(T129.controls(T129.root()))");
  for (const x of c) if (/^connection$/i.test(x.name) || x.kind === "list" && names.some(n => x.options.some(o => o.startsWith(n)))) out.push("a list of connections beside the table: " + x.name);
  if (await js<number>(page, `T129.pressable(/^(Amplitude|Facebook|Google|AppLovin and Loops|App account|Pixel|Web address)$/, T129.root()).length`)) out.push("a bar of kinds stands there");
  const plus = await js<string>(page, "T129.text(T129.plus())"); if (!/^\+ ?Connection$/.test(plus)) out.push("the button says " + plus);
  if (await js<number>(page, `T129.q("*", T129.root()).filter(e => /^(moment|row off|column off|all moments)$/i.test(T129.own(e))).length`)) out.push("the event plan stands on this screen");
  return out;
}
/** Row 2: what stands open, what is folded, and whether it fits. */
async function openFaults(page: Page, name: string, width: number): Promise<string[]> {
  const out: string[] = [], c = await controls(page), text = await reads(page);
  for (const re of OPEN[name]!) if (!c.some(x => re.test(x.name)) && !(await js<number>(page, `T129.q("*", T129.box()).filter(e => ${re}.test(T129.own(e))).length`))) out.push(`${re} doesn't stand open: ${JSON.stringify(c.map(x => x.name))}`);
  for (const re of [...hasRequest(name) ? REQUEST : [], ...TEST[name] ?? []]) if (c.some(x => re.test(x.name))) out.push(`${re} isn't folded away`);
  const folds = await js<string[]>(page, "T129.folds(T129.box()).map(T129.text)");
  if (hasRequest(name) && !folds.some(f => /^request/i.test(f))) out.push("no fold Request: " + JSON.stringify(folds));
  if (TEST[name] && !folds.some(f => /^test/i.test(f))) out.push("no fold Test: " + JSON.stringify(folds));
  const high = await js<number>(page, "(() => { const b = T129.box(); return Math.round(Math.max(b.getBoundingClientRect().height, b.scrollHeight)); })()"), room = width < 800 ? 844 : 900 - 125; if (high > room) out.push(`${high} px high in ${room}`);
  for (const x of c) if (/^(quote|funnel|version|connection)$/i.test(x.name)) out.push(`it asks for ${x.name}`);
  if (name === "Moss") { if (!text.includes(TAG)) out.push("no Measurement ID: " + text.slice(0, 200)); if (c.some(x => x.value === TAG && !x.ro)) out.push("the Measurement ID can be typed over"); }
  if (name === "Oak") for (const w of ["Call", "When", "Sends"]) if (!new RegExp(`\\b${w}\\b`, "i").test(text)) out.push("no head " + w);
  return out;
}
/** Row 3: every stored value of a connection is there once, under one name. */
async function inventoryFaults(page: Page, c: Obj): Promise<string[]> {
  const out: string[] = [], all = await controls(page), text = await reads(page);
  const once = (what: string, v: unknown) => { const n = all.filter(x => x.value === v).length || (text.split(String(v)).length - 1); if (n !== 1) out.push(`${what} ${JSON.stringify(v)} stands ${n} times: ${JSON.stringify(all.map(x => [x.name, x.value]))}`); };
  const on = (re: RegExp, v: boolean) => { const L = all.filter(x => x.kind === "switch" && re.test(x.name)); if (L.length !== 1 || L[0]!.value !== v) out.push(`switch ${re}: ${JSON.stringify(L)} instead of one, ${v}`); };
  once("Name", c.name);
  const choice = (re: RegExp, v: string, of: string[]) => { const L = all.filter(x => re.test(x.name)); if (L.length !== 1 || L[0]!.value !== v || L[0]!.options.join() !== of.join()) out.push(`${re} reads ${JSON.stringify(L.map(x => [x.value, x.options]))} instead of ${v} of ${of.join(", ")}`); };
  if (c.web) once("Address", c.web.url);
  if (c.web && !c.facebook) { choice(/^method$/i, c.web.method, METHODS); choice(/^body/i, BODIES[c.web.body]!, Object.values(BODIES)); }
  for (const h of c.web?.headers ?? []) { once("Header", h.name); if (h.value && !/vault/.test(h.value)) once("Header value", h.value); }
  for (const p of c.facebook?.pixel_ids ?? []) once("Pixel", p);
  if (c.facebook) { on(/browser/i, c.facebook.browser); on(/server/i, c.facebook.server); once("API version", c.facebook.api_version); }
  if (c.google_ads) once("Tag ID", c.google_ads.tag_id); if (c.applovin) once("Event key", c.applovin.event_key); if (c.app_account) once("Address", c.app_account.base_url);
  if (c.preset === "loops") on(/test mode/i, !!c.web.test_addresses_only);
  if (/amplitude|loops/.test(c.preset ?? "") && all.filter(x => /ending/i.test(x.name)).length !== 1) out.push("Test email endings isn't there once");
  if (c.preset === "facebook_server" && all.filter(x => /test.*code/i.test(x.name)).length !== 1) out.push("Test event code isn't there once");
  if (c.pixel) for (const v of [c.pixel.script_url, c.pixel.pixel_id, c.pixel.call.global, c.pixel.call.init, c.pixel.call.track]) once("Pixel setting", v);
  if (/amplitude|loops|facebook/.test(c.preset ?? "") || c.kind === "app_account") { const n = await js<number>(page, "T129.pressable(/^(save key|replace)$/i, T129.box()).length"); if (n < 1) out.push("no place for the key"); }
  const heads = (c.web?.headers ?? []).length; out.push(...twice(all.filter(x => !(heads && /header/i.test(x.name)) && !/pixel/i.test(x.name)).map(x => x.name)).map(f => f.says));
  return out;
}
const double = (page: Page) => js(page, `(() => { const c = T129.controls(T129.box())[0].e, n = c.closest("label") || c; n.parentElement.append(n.cloneNode(true)); })()`);

for (const width of [1280, 390]) describe(`${width}px`, () => {
  it("T129.1 row 1 each connection is one line with name, kind and state; Google Analytics isn't Google Ads", { timeout: 90_000 }, () => inWorld(width, { have: EIGHT, keys: { Pine: "local-key-1357" } }, async (w, page) => {
    const read = async () => { const out = await listFaults(page, w.names), r = await rowsOf(page, w.names), of = (n: string) => r.find(x => x.name === n)!.text;
      if (!/\bOn$/.test(of("Pine"))) out.push("Pine has a key and reads " + of("Pine")); if (!/No key$/.test(of("Loom"))) out.push("Loom has no key and reads " + of("Loom"));
      if (/Ads/.test(of("Moss")) || /Analytics/.test(of("Adler"))) out.push("the two Googles read alike"); return out; };
    await proven("T129.1 row 1 " + width, read, "Google Ads called Google Analytics", () => js(page, `T129.q("*", T129.row("Adler", ${JSON.stringify(w.names)})).filter(e => T129.own(e) === "Google Ads").forEach(e => { e.textContent = "Google Analytics"; })`));
  }));
  it("T129.1 row 1 the site-wide postbacks stay to be read: on only when stored as on", { timeout: 60_000 }, () => inWorld(width, { have: ["Post"] }, async (_w, page) => {
    if (await js<boolean>(page, `T129.hit(T129.folds(T129.root()).find(f => /^site connections/i.test(T129.text(f)) && !T129.isOpen(f)))`)) { await page.locator("[data-t129-hit]").click(); await page.waitForTimeout(300); }
    const read = async () => { const t = await js<string[]>(page, `["larch", "birch"].map(n => { const e = T129.q("*").find(e => new RegExp("^" + n + "\\\\b", "i").test(T129.own(e))); if (!e) return n + " isn't there"; let p = e; while (p.parentElement && !/\\b(on|off)\\b/i.test(T129.text(p).replace(/connection/ig, "")) && T129.text(p).length < 80) p = p.parentElement; return T129.text(p).slice(0, 80); })`);
      return [/\bon\b/i.test(t[0]!) && !/\boff\b/i.test(t[0]!) ? "" : "larch (stored on) reads: " + t[0], /\boff\b/i.test(t[1]!) ? "" : "birch (stored 0) reads: " + t[1]].filter(Boolean); };
    await proven("T129.1 row 1 postbacks " + width, read, "the platforms taken away", () => js(page, `T129.q("*").filter(e => /^(larch|birch)\\b/i.test(T129.own(e))).forEach(e => { e.textContent = "none"; })`));
  }));
  for (const name of ALL) it(`T129.1 row 2 ${name} (${KIND[name]}): the common settings stand open and fit, the rest is folded`, { timeout: 60_000 }, () => inWorld(width, { have: ALL }, async (w, page) => {
    await opened(w, name); await proven(`T129.1 row 2 ${name} ${width}`, () => openFaults(page, name, width), "a block of 2,000 px", () => js(page, `T129.box().insertAdjacentHTML("beforeend", "<div style='height:2000px'>x</div>")`));
  }));
});

for (const width of [1280, 390]) describe(`${width}px, everything unfolded`, () => {
  for (const [title, id] of [["Walk challenge", 16], ["Walk-fit", 17]] as const) it(`T129.1 row 3 the ${title} draft: every stored setting once, by its owner`, { timeout: 150_000 }, () => inWorld(width, { fixture: true }, async (w, page) => {
    const db = w.kit.database, quote = String((db.prepare("SELECT public_id FROM leadgen_quotes WHERE id = ?").get(id) as Obj).public_id), was = w.stored(id), names = was.connectors.map((_: Obj, i: number) => "Entry " + (i + 1));
    spoil(w, a => a.connectors.forEach((c: Obj, i: number) => { c.name = names[i]; }), id); w.names = names; const list = w.stored(id).connectors as Obj[], bad: string[] = [];
    await enter(w, page, quote); const shown = (await rowsOf(page, names)).filter(r => r.times === 1).length; if (shown !== list.length) bad.push(`${shown} of ${list.length} connections are listed once`);
    for (const c of list) { try { await opened(w, c.name); await unfold(page); bad.push(...(await inventoryFaults(page, c)).map(f => `${c.name} (${c.preset ?? c.kind}): ${f}`)); if (c === list.at(-1)) { const n = bad.length; if (!n) { await double(page); expect((await inventoryFaults(page, c)).length, "a doubled setting is noticed").toBeGreaterThan(0); } }
      process.stdout.write(`\n[T129 choices ${width}] ${c.preset ?? c.kind}: ${JSON.stringify((await controls(page)).filter(x => x.options.length).map(x => [x.name, x.kind, x.options]))}\n`); await press(page, "Cancel", {}, "T129.box()"); } catch (e) { bad.push(`${c.name}: ${(e as Error).message.slice(0, 200)}`); await enter(w, page, quote); } }
    clean("everything once", bad);
  }));
  it("T129.1 row 3 the made-up kinds no draft uses: Custom pixel, Web address, the tag, the endings, the offer, the sends", { timeout: 120_000 }, () => inWorld(width, { have: ALL }, async (w, page) => {
    const bad: string[] = [], look = async (n: string) => { await opened(w, n); await unfold(page); bad.push(...(await inventoryFaults(page, C[n]!)).map(f => `${n}: ${f}`)); return reads(page); };
    await look("Rose"); if (await valueOf(page, /platform/i) !== "Custom") bad.push("Rose's Platform reads " + await valueOf(page, /platform/i)); const offered = (await controls(page)).filter(c => c.options.length); process.stdout.write(`\n[T129 choices ${width}] pixel: ${JSON.stringify(offered.map(x => [x.name, x.kind, x.options]))}\n`); for (const p of PLATFORMS) if (!offered.some(c => /platform/i.test(c.name) && c.options.some(o => new RegExp("^" + p + "\\b").test(o)))) bad.push("Platform doesn't offer " + p); await press(page, "Cancel", {}, "T129.box()"); await look("Post"); await press(page, "Cancel", {}, "T129.box()");
    const pine = await look("Pine"); for (const n of [1, 2, 3]) if (pine.split("Sample event " + n).length !== 2) bad.push(`the send Sample event ${n} stands ${pine.split("Sample event " + n).length - 1} times`); await press(page, "Cancel", {}, "T129.box()");
    const moss = await look("Moss"); if (moss.split(TAG).length !== 2) bad.push(`the Measurement ID stands ${moss.split(TAG).length - 1} times`); await press(page, "Cancel", {}, "T129.box()");
    const oak = await look("Oak"), offer = (await controls(page)).filter(c => /offer/i.test(c.name)); if (!(offer.length === 1 ? String(offer[0]!.value).includes("Club") : /\bClub\b/.test(oak))) bad.push("App account doesn't name the offer Club: " + oak.slice(0, 200)); if (!/save key|replace/i.test(oak)) bad.push("no place for the App internal key");
    clean("everything once", bad); spoil(w, a => { a.connectors.find((c: Obj) => c.name === "Rose").pixel.pixel_id = "PX8"; }); await enter(w); await look("Rose"); expect(bad.length, "another stored value is noticed").toBeGreaterThan(0);
  }));
  it("T129.1 row 3 two Purchase labels: the count 2, one link to Event plan, no box; both stay when another setting is saved", { timeout: 60_000 }, () => inWorld(width, { have: ["Adler"] }, async (w, page) => {
    await opened(w, "Adler"); await unfold(page);
    const read = async () => { const t = await reads(page), c = await controls(page), links = await js<string[]>(page, `T129.q("a, button", T129.box()).filter(e => /event plan/i.test(T129.spoken(e))).map(T129.text)`), out: string[] = [];
      if (!/\b2\b/.test(t.replace("AW-12345", ""))) out.push("the count 2 isn't there: " + t.slice(0, 200)); if (links.length !== 1) out.push(`${links.length} links to Event plan`); if (c.some(x => /label/i.test(x.name) || /First|Second/.test(String(x.value)))) out.push("a box for a label: " + JSON.stringify(c)); return out; };
    await proven("T129.1 row 3 labels " + width, read, "a box for the label", () => js(page, `T129.box().insertAdjacentHTML("beforeend", "<label>Conversion label<input value='First'></label>")`));
    await enter(w); await opened(w, "Adler"); await set(page, /^name$/i, "Alder"); expect(await store(page)).toBe(true); await until(page, () => w.raw(), t => t.includes("Alder"));
    const after = () => { const a = w.stored(); return [a.connectors[0].name, ...a.plan.flatMap((m: Obj) => m.cells.map((c: Obj) => c.event))].join(); };
    expect(after()).toBe("Alder,First,Second"); spoil(w, a => { a.plan[0].cells.pop(); }); expect(after()).not.toBe("Alder,First,Second");
  }));
  it("T129.1 row 4 looking and Cancel: nothing changed, nothing asked, nothing written", { timeout: 90_000 }, () => inWorld(width, { have: ["Pine", "Fern", "Post"] }, async (w, page) => {
    const was = w.raw();
    const read = async () => [...w.raw() === was ? [] : ["the stored entries changed"], ...w.asked.map(a => "asked: " + a), ...w.writes.map(x => `wrote ${x.method} ${x.path}`)];
    for (const n of w.names) { await opened(w, n); await unfold(page); await press(page, "Cancel", {}, "T129.box()"); expect(await until(page, () => isOpen(page), x => !x), n + " closes").toBe(false); }
    await page.reload({ waitUntil: "domcontentloaded" }); await enter(w); await opened(w, "Pine"); await press(page, "Cancel", {}, "T129.box()"); await page.goBack({ timeout: 4000 }).catch(() => null); await page.waitForTimeout(500);
    await proven("T129.1 row 4 " + width, read, "one entry renamed behind the page", () => spoil(w, a => { a.connectors[0].name = "Other"; }));
  }));
  it("T129.1 row 5 two quick presses: one connection open, no control doubled, no write", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine", "Fern"] }, async (w, page) => {
    await openRow(w, "Fern", page, { twice: true }); if (!await isOpen(page)) await opened(w, "Fern"); // a second press may close it again
    const read = async () => [...await js<string[]>(page, `(() => { const n = T129.q("input, select").filter(e => /^(name|api version)$/i.test(T129.nameOf(e))).map(T129.nameOf); return n.length > 2 ? ["doubled: " + n.join(", ")] : []; })()`), ...w.writes.map(x => "wrote " + x.path)];
    await proven("T129.1 row 5 " + width, read, "the open connection doubled", () => js(page, `(() => { const b = T129.box(); b.after(b.cloneNode(true)); })()`));
  }));
  it("T129 pair 8 + Connection pressed twice, then a stored row: one picker, one open connection, no write", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine"] }, async (w, page) => {
    await hit(page, "T129.plus()", "+ Connection", { twice: true, force: true }); if (!await js<boolean>(page, "!!T129.picker()")) await hit(page, "T129.plus()", "+ Connection");
    const kinds = () => js<string[]>(page, `${JSON.stringify(NINE)}.flatMap(k => { const n = T129.pressable(new RegExp("^" + k + "( \\\\(server\\\\))?$"), T129.picker()).length; return n === 1 ? [] : [k + " stands " + n + " times"]; })`);
    await proven("T129 pair 8 " + width, kinds, "a second Loops", () => js(page, `(() => { const e = T129.pressable(/^Loops$/, T129.picker())[0]; e.after(e.cloneNode(true)); })()`));
    await enter(w); await add(page, "Loops"); await openRow(w, "Pine").catch(() => {}); const names = await js<string[]>(page, `T129.q("input").filter(e => /^name$/i.test(T129.nameOf(e))).map(e => e.value)`); expect(names.length, "one is open: " + names.join()).toBe(1); expect(w.writes).toEqual([]);
  }));
});
void [says, LINES]; export type { World };
