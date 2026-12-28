// T234.2: under Launch, Activation one row per site. Written from the page of the order alone, without the product's code.
// Everything is found by its visible words; the world is the one of T234.1.
import { afterEach, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { pick } from "./helpers/dyn-t117-editor";
import { heads, open, photo, save, see, set, shown, startRig, tab, until, words, type Rig, type Site } from "./helpers/dyn-t234-rig";

let r: Rig;
afterEach(async () => { await r?.close(); });
const print = (what: string, x: unknown) => process.stdout.write(`\n[T234 ${what}] ${typeof x === "string" ? x : JSON.stringify(x)}\n`);

interface Tab { text: string; picked: boolean; back: string; aria: string | null; left: number; right: number; mid: number; cut: boolean }
/** The strip in which Sites stands: every tab of it, which one is picked, and whether one is cut off. */
const strip = (page: Page) => see(page, `const all = [...T234.root().querySelectorAll("button, [role=tab]")].filter(T234.seen), at = all.find(e => e.innerText.trim() === "Sites"); if (!at) return [];
  let p = at.parentElement; while (p !== T234.root() && [...p.querySelectorAll("button, [role=tab]")].filter(T234.seen).length < 2) p = p.parentElement;
  return [...p.querySelectorAll("button, [role=tab]")].filter(T234.seen).map(e => { const b = e.getBoundingClientRect(), c = getComputedStyle(e); let cut = b.left < 0 || b.right > innerWidth || e.scrollWidth > e.clientWidth + 1;
    for (let q = e.parentElement; q; q = q.parentElement) { const s = getComputedStyle(q); if (s.overflowX !== "visible") { const f = q.getBoundingClientRect(); if (b.left < f.left - 1 || b.right > f.right + 1) cut = true; } }
    return { text: e.innerText.replace(/\\s+/g, " ").trim(), picked: c.backgroundColor === "rgb(234, 240, 246)", back: c.backgroundColor, aria: e.getAttribute("aria-selected") ?? e.getAttribute("aria-pressed"), left: b.left, right: b.right, mid: Math.round(b.top + b.height / 2), cut }; })`) as Promise<Tab[]>;
/** What a person reads under the strip, in order; an input counts by its value. */
const below = (page: Page) => see(page, `const T = [...T234.root().querySelectorAll("button, [role=tab]")].filter(T234.seen).find(e => e.innerText.trim() === "Sites"), from = T.getBoundingClientRect().bottom - 2;
  return [...T234.root().querySelectorAll("*")].filter(e => T234.seen(e) && !e.closest("svg, script, style, option") && (T234.own(e) || e.matches("input, select, textarea")) && T234.box(e).top >= from).sort((a, b) => T234.box(a).top + T234.box(a).height / 2 - T234.box(b).top - T234.box(b).height / 2 || T234.box(a).left - T234.box(b).left).map(e => T234.own(e) || (e.type === "checkbox" ? "[switch " + T234.is(e) + "]" : "[" + (e.value ?? "") + "]"))`) as Promise<string[]>;
/** Cards and boxes under the strip that hold nothing to read. */
const empty = (page: Page) => see(page, `return [...T234.root().querySelectorAll(".card, section, fieldset, details")].filter(e => T234.seen(e) && !e.innerText.trim() && !e.querySelector("input, select, textarea, img, button")).map(e => e.outerHTML.slice(0, 160))`) as Promise<string[]>;
/** The open row as a person reads it: its texts joined line by line, its buttons, its links. */
const row = (page: Page, site: Site) => see(page, `const E = [...T234.root().querySelectorAll("*")].filter(e => T234.seen(e) && !e.closest("svg, script, style, option") && T234.inside(e, "${site}"));
  const L = []; for (const e of E.filter(e => T234.own(e) || e.matches("input:not([type=checkbox]), textarea"))) { const b = T234.box(e), m = b.top + b.height / 2, t = T234.own(e) || e.value || ""; const at = L.find(l => Math.abs(l.m - m) < 8); if (at) at.t.push([b.left, t]); else L.push({ m, t: [[b.left, t]] }); }
  return { lines: L.sort((a, b) => a.m - b.m).map(l => l.t.sort((a, b) => a[0] - b[0]).map(x => x[1]).join(" ").replace(/\\s+/g, " ").trim()), buttons: E.filter(e => e.matches("button")).map(e => e.innerText.trim()), links: E.filter(e => e.matches("a[href]")).map(e => [e.innerText.replace(/[›▸]/g, "").trim(), e.href]) }`) as Promise<{ lines: string[]; buttons: string[]; links: [string, string][] }>;
const has = (L: string[], re: RegExp) => L.some(l => re.test(l));

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it("T234.2 row 1 the strip has three tabs, the pressed one is picked, none cut off", async () => {
    r = await startRig(width); const { page } = r, seen: Record<string, Tab[]> = {};
    await pick(page, "Launch", "Activation");
    for (const name of ["Live funnel", "Status", "Sites"]) { if (!await tab(page, name)) { expect.soft(false, `no tab ${name}; ${await words(page)}`).toBe(true); continue; } seen[name] = await strip(page); }
    print("strip", seen);
    for (const [name, S] of Object.entries(seen)) {
      const saw = `after pressing ${name}: ${JSON.stringify(S)}`;
      expect.soft(S.map(t => t.text), saw).toEqual(["Sites", "Live funnel", "Status"]);
      expect.soft(S.filter(t => t.picked).map(t => t.text), saw).toEqual([name]);
      expect.soft(S.filter(t => t.cut).map(t => t.text), saw).toEqual([]);
      expect.soft(new Set(S.map(t => t.mid)).size, `one row. ${saw}`).toBe(1);
    }
  });

  it("T234.2 row 1 under Sites stand only two closed rows, East On and West Off", async () => {
    r = await startRig(width); const { page } = r, B = await below(page), none = await empty(page), H = await heads(page); await photo(page, "sites-closed");
    const saw = JSON.stringify({ B, none, H, page: await words(page) }); print("sites closed", saw);
    expect.soft(B.filter(t => !/^[▸›▾]?$/.test(t)), `only East, On and West, Off. ${saw}`).toEqual(["East", "On", "West", "Off"]);
    expect.soft(none, `no empty card. ${saw}`).toEqual([]);
    expect.soft([H.East?.state, H.West?.state], saw).toEqual(["On", "Off"]);
  });

  it("T234.2 row 1 East open, then West", async () => {
    r = await startRig(width); const { page } = r;
    await open(page, "East"); const e = await row(page, "East"), boxes = await shown(page, "East"); await photo(page, "east-open");
    const saw = JSON.stringify({ e, boxes }); print("East open", saw);
    expect.soft(boxes, saw).toEqual({ on: true, address: "join", id: "G-OLD" });
    expect.soft(e.links.filter(l => l[0] === "https://east.example/lg/join" || /Visitors open/.test(l[0])).map(l => l[1]), `Visitors open with its link. ${saw}`).toEqual(["https://east.example/lg/join"]);
    expect.soft(e.lines.join(" "), `the link stands beside or right under the words Visitors open. ${saw}`).toMatch(/Visitors open https:\/\/east\.example\/lg\/join(\s|$)/);
    for (const line of [/^Site name\b.*east\.example$/, /^Icon\b.*Not set$/, /^Brand colou?r\b.*#1ba8c8$/i, /^Logo\b.*Not set$/]) expect.soft(has(e.lines, line), `East's line ${line}. ${saw}`).toBe(true);
    expect.soft(has(e.lines, /Open site settings/), `Open site settings ›. ${saw}`).toBe(true);
    expect.soft(e.buttons.filter(b => /^(Save|Deactivate)$/.test(b)), `Save and Deactivate. ${saw}`).toEqual(["Save", "Deactivate"]);
    await open(page, "West"); const x = await row(page, "West"), its = await shown(page, "West"); await photo(page, "west-open");
    const say = JSON.stringify({ x, its }); print("West open", say);
    expect.soft(its, say).toEqual({ on: false, address: "", id: "" });
    expect.soft(x.links.filter(l => /https:|Visitors open/.test(l[0])).map(l => l[1]), `Off: no link to its address. ${say}`).toEqual([]);
    expect.soft(x.lines.join(" "), `Off: its address as plain words under Address when On. ${say}`).toMatch(/Address when On https:\/\/west\.example\/lg(\s|$)/);
    expect.soft(x.lines.join(" "), `Off: no word of visitors. ${say}`).not.toMatch(/Visitors open/);
    expect.soft(x.buttons.filter(b => /^(Save|Deactivate)$/.test(b)), `West was never on: Save alone, no Deactivate. ${say}`).toEqual(["Save"]);
    expect.soft(x.lines.filter(l => /^(Site name|Icon|Brand colou?r|Logo)\b/i.test(l)), `none of the four lines. ${say}`).toEqual([]);
  });

  it("T234.2 row 2 typed, closed, opened, Save, Cancel, Save, Publish anyway double-clicked, then typed again", async () => {
    r = await startRig(width); const { page } = r;
    await set(page, "East", { address: "next" });
    await see(page, 'T234.mark(T234.head("East"), "head")'); await page.locator("[data-t234-head]").click();
    await until(page, '!T234.field("East", "Address")', "East's row closes"); await open(page, "East");
    expect.soft((await shown(page, "East")).address, "next stays typed after close and open").toBe("next");
    const press = async (site: Site, word: string) => { if (!await see(page, `T234.mark(T234.button("${site}", "${word}"), "save")`)) throw new Error(`no ${word}; ${await words(page)}`); await page.locator("[data-t234-save]").click(); };
    const anyway = page.getByRole("button", { name: "Publish anyway", exact: true }).filter({ visible: true }).first();
    await press("East", "Save"); await anyway.waitFor({ timeout: 8000 }); await photo(page, "review");
    await page.getByRole("button", { name: "Cancel", exact: true }).filter({ visible: true }).first().click(); await anyway.waitFor({ state: "hidden", timeout: 5000 }); await page.waitForTimeout(400);
    // Without opening anything again: Sites stands there, East still open.
    const S = await strip(page), back = JSON.stringify({ strip: S, page: await words(page), sent: r.sent }); print("after Cancel", back);
    expect.soft(r.sent.length, `Cancel: nothing sent. ${back}`).toBe(0);
    expect.soft(S.filter(t => t.picked).map(t => t.text), `Sites stands there again. ${back}`).toEqual(["Sites"]);
    expect.soft(await see(page, 'T234.field("East", "Address")?.value ?? "closed"'), `East is still open with next. ${back}`).toBe("next");
    await open(page, "East"); await press("East", "Save"); await anyway.waitFor({ timeout: 8000 }); await anyway.dblclick();
    await until(page, "T234.says(/\\bSaved\\b/).length > 0", "'Saved' after Publish anyway");
    const saved = await see(page, 'const L = T234.says(/\\bSaved\\b/); const h = T234.head("East"); return { all: L.map(T234.own), head: h ? L.filter(e => { const a = T234.box(e), b = T234.box(h); return Math.abs(a.top + a.height / 2 - b.top - b.height / 2) < 12; }).length : 0 }') as { all: string[]; head: number };
    await page.waitForTimeout(1200); await photo(page, "saved"); const now = r.stored("East"), sent = r.sent.map(s => [s.method, s.path, s.body, s.status]);
    const saw = JSON.stringify({ saved, sent, now, page: await words(page) }); print("saved", saw);
    expect.soft(sent.length, `one write from the double click. ${saw}`).toBe(1);
    expect.soft(saved.head, `'Saved' stands in East's head line. ${saw}`).toBe(1); expect.soft(saved.all.length, `'Saved' once and not at the page's top. ${saw}`).toBe(1);
    expect.soft([now.on, now.address, now.id], saw).toEqual([true, "next", "G-OLD"]);
    await open(page, "East"); const e = await row(page, "East");
    expect.soft(e.links.filter(l => /^https?:/.test(l[0]) || /Visitors open/.test(l[0])), `Visitors open shows and leads to next. ${JSON.stringify(e)}`).toEqual([["https://east.example/lg/next", "https://east.example/lg/next"]]);
    await set(page, "East", { address: "last" }); await page.waitForTimeout(300);
    expect.soft(await see(page, "T234.says(/\\bSaved\\b/).map(T234.own)"), `'Saved' goes as last is typed; ${await words(page)}`).toEqual([]);
  });
});
