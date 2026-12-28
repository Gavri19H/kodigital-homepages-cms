// T317.1: ‘Columns on tablets’ of a Grid: every width of a tablet (481 to 1023: a phone ends at 480, a desktop starts at 1024), a Grid saved long ago, an unlucky Save, and where the focus stays.
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { API } from "./helpers/t39-stage";
import { answers, js, line, pressAndHear, reset } from "./helpers/dyn-t317-pieces";
import { openEditor, quiet } from "./helpers/dyn-t226-page";
import { changed, columns, find, open, openStage, partOf, press, put, reload, save, says, snapCanvas, visits, type Ed, type Obj, type Placed, type Stage, type TableRow } from "./helpers/dyn-t317-table";

const SIX = ["Tile one", "Tile two", "Tile three", "Tile four", "Tile five", "Tile six"], TABLETS = "Columns on tablets", T = 280_000;
const N = JSON.stringify, grid = (props: Obj): Obj => ({ type: "GridContainer", props }), at = (widths: number[]) => ({ words: SIX, widths }) as TableRow;
const stage = () => openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
const editor = async (s: Stage, on: Placed) => { const p = await openEditor(s, { edit: on.edit } as never, 1280); await open(p, "Style"); await find(p, TABLETS); return p; };
const counts = async (s: Stage, on: Placed, widths: number[]) => { const got = await visits(s, on.slug, at(widths)); return Object.fromEntries(widths.map(w => [w, got[w]!.missing || columns(got[w]!)])); };
const put6 = (s: Stage, props: Obj) => put(s, { start: grid(props), words: SIX });
const word = async (p: Ed) => (await says(p, TABLETS)).word;

it("T317.1 Grid: 2, 3 and 4 pressed stand on phones, tablets and desktop; Reset of the tablets alone", async () => {
  const s = await stage(); try {
    const on = await put6(s, {}), p = await editor(s, on);
    await press(p, "Columns on phones", "2"); await press(p, "Columns on desktop", "4"); expect(await save(p, on.section)).toBe(200);
    const before = await counts(s, on, [481, 820]), kept = partOf(s, on.section);
    await reload(p, "Style"); await find(p, TABLETS); await press(p, TABLETS, "3"); expect(await save(p, on.section)).toBe(200);
    const page = await counts(s, on, [390, 480, 481, 600, 768, 820, 1023, 1024, 1280]), canvas = { Phone: columns(await snapCanvas(p, at([]), "Phone")), Desktop: columns(await snapCanvas(p, at([]), "Desktop")) };
    process.stdout.write(`T317 | tablet | before the press ${N(before)} | page ${N(page)} | canvas ${N(canvas)}\n`);
    await reload(p, "Style"); await find(p, TABLETS); const said = await word(p); await reset(p, TABLETS); await quiet(p); expect(await save(p, on.section)).toBe(200);
    const after = await counts(s, on, [390, 481, 820, 1280]), left = changed(kept, partOf(s, on.section)); process.stdout.write(`T317 | tablet | after Reset ${N(after)} | left ${N(left)}\n`);
    expect.soft(page).toEqual({ 390: 2, 480: 2, 481: 3, 600: 3, 768: 3, 820: 3, 1023: 3, 1024: 4, 1280: 4 }); expect.soft(canvas).toEqual({ Phone: 2, Desktop: 4 }); expect.soft(said).toBe("3");
    expect.soft(after).toEqual({ 390: 2, 481: before[481], 820: before[820], 1280: 4 }); expect.soft(left).toEqual({});
  } finally { await s.close(); } }, T);

/** The part as the visitor's page carries it and every style text of that page, without what is new in every run. */
async function carried(s: Stage, on: Placed): Promise<{ sha: string; size: string }> {
  const p = await s.open(820, 900); try { const raw = await (await p.goto(`https://one.test/lg/${on.slug}`))!.text(); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    const style = [...raw.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n");
    const part = await js<string>(p as never, `(() => { const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").trim(), all = [...document.querySelectorAll("#lg-funnel-root *")], a = all.find(e => own(e) === "Tile one"), top = all.find(e => own(e) === "Stands above it"); let e = a; while (!e.parentElement.contains(top)) e = e.parentElement; return e.outerHTML; })()`);
    const plain = (t: string) => t.split(on.section).join("SECTION").split(on.slug).join("SLUG");
    return { sha: createHash("sha256").update(plain(part) + "\n" + plain(style)).digest("hex").slice(0, 24), size: `${part.length} + ${style.length}` };
  } finally { await p.context().close(); } }

it("T317.1 Grid saved earlier with 2 on tablets and never pressed draws as before", async () => {
  const s = await stage(); try {
    const old = { columnsTablet: 2, columnsDesktop: 4 }, on = await put6(s, old), twin = await put6(s, old), page = await counts(s, on, [390, 480, 481, 820, 1023, 1280]);
    const one = await carried(s, on), two = await carried(s, twin); process.stdout.write(`T317 | fingerprint | ${one.sha}\nT317 | fingerprint size | ${one.size}\n`);
    const p = await editor(s, on), said = await word(p); process.stdout.write(`T317 | saved earlier | page ${N(page)} | the panel says ‘${said}’\n`);
    expect.soft(two.sha, "the fingerprint of the same Grid made twice").toBe(one.sha); expect.soft(page).toEqual({ 390: 1, 480: 1, 481: 4, 820: 4, 1023: 4, 1280: 4 }); expect.soft(said).toBe("4"); expect.soft(partOf(s, on.section).props).toMatchObject(old);
  } finally { await s.close(); } }, T);

for (const way of ["refused", "lost"] as const) it(`T317.1 Grid ‘Columns on tablets’: ${way === "refused" ? "a refused Save" : "a lost answer"}`, async () => {
  const s = await stage(); try {
    const on = await put6(s, { columnsDesktop: 4 }), start = partOf(s, on.section), path = `${API}/sections/${on.section}`, mine = (m: string, at: string) => m === "PATCH" && at === path, p = await editor(s, on);
    const a = await answers(s, p as never, mine); await reload(p, "Style"); await find(p, TABLETS); await press(p, TABLETS, "3");
    const button = p.locator("#lg-section-save"), notice = way === "refused" ? "Not saved. Try again." : "Save not confirmed. Try again."; a.way = way;
    expect.soft(await pressAndHear(p, button, mine, line(p, notice)), notice).toBe(""); expect.soft(await word(p), "the choice after the Save").toBe("3");
    const first = changed(start, partOf(s, on.section)); if (way === "refused") expect.soft(first, "nothing is stored").toEqual({});
    const asked: string[] = []; p.on("request", r => { const u = new URL(r.url()); if (u.pathname === path) asked.push(r.method()); });
    await button.click(); const all = p.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true }); for (let i = 0; i < 40; i++) { if (await all.count()) { await all.click().catch(() => {}); break; } await p.waitForTimeout(75); } await p.waitForTimeout(2500);
    const then = changed(start, partOf(s, on.section)); process.stdout.write(`T317 | ${way} | stored ${N(first)} then ${N(then)} | asked ${asked.join(" ")} | Saves ${a.asked.length}\n`);
    if (way === "lost") { /* the section's Save sends the same again without reading first: older, not this batch, named in the end row */ expect.soft(then, "stored once").toEqual(first); }
    expect.soft(Object.entries(then).filter(([k]) => k === "props.dyn.tablet_columns")).toEqual([["props.dyn.tablet_columns", 3]]);
    await reload(p, "Style"); await find(p, TABLETS); expect.soft(await word(p), "after the reload").toBe("3"); expect.soft(await counts(s, on, [820])).toEqual({ 820: 3 });
  } finally { await s.close(); } }, T);

/** What has the focus, when it stands in the row; else where it is. */
const focus = (p: Ed) => js<string>(p, `(() => { const e = document.activeElement, T = T304, at = T.named(${N(TABLETS)})[0]; if (!e || !at) return "(nowhere)"; const a = T.area(at), y = (T.box(e).top + T.box(e).bottom) / 2, says = e.matches("select") ? e.selectedOptions[0].text : T.text(e); return T.side().contains(e) && y > a.top && y < a.bottom ? says : "(outside: " + e.tagName + " " + says.slice(0, 40) + ")"; })()`);
it("T317.1 Grid ‘Columns on tablets’: the focus stays on the pressed choice", async () => {
  const s = await stage(); try {
    const on = await put6(s, { columnsDesktop: 4 }), p = await editor(s, on); await press(p, TABLETS, "3"); await p.waitForTimeout(700); await word(p); const mouse = await focus(p);
    await reload(p, "Style"); await find(p, TABLETS); await word(p); const from = await js<string>(p, `(() => { const T = T304, a = T.area(T.named(${N(TABLETS)})[0]), all = [...T.side().querySelectorAll("button, select, input, summary")].filter(e => T.seen(e) && !e.disabled && e.tabIndex >= 0 && T.box(e).bottom <= a.top + 1), e = all.sort((x, y) => T.box(x).bottom - T.box(y).bottom).at(-1); e.focus(); return document.activeElement === e ? T.text(e) || e.tagName : "(no focus)"; })()`); process.stdout.write(`T317 | focus | Tab starts at ${from}\n`);
    const way: string[] = []; let now = ""; for (let i = 0; i < 140 && now !== "3"; i++) { await p.keyboard.press("Tab"); now = await focus(p); if (!now.startsWith("(")) way.push(now); }
    if (now === "3") { await p.keyboard.press("Space"); await p.waitForTimeout(700); await quiet(p); } const said = await word(p), keys = await focus(p);
    process.stdout.write(`T317 | focus | mouse ‘${mouse}’ | Tab reaches ${way.join(", ") || "nothing"} | after Space ‘${keys}’, the panel says ‘${said}’\n`);
    expect.soft(mouse, "by mouse").toBe("3"); expect.soft(way, "by Tab").toContain("3"); expect.soft(said).toBe("3"); expect.soft(keys, "after Space").toBe("3");
  } finally { await s.close(); } }, T);
