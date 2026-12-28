// T318.3 and T318.4: the boxes a visitor fills in and the button, every setting from its press to the visitor's page.
// Pieces, each a run of its own: -t "390px piece 1". All misses of a part are collected; one line per setting in BOXES.md (DESIGN_PICS).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boxes, CASES, differ, leftover, node, note, openRow, put, shows, turn, visit as answers, walk, type Boxes, type Case, type Own, type W } from "./helpers/dyn-t318-boxes";
import { animation, choose, js, openEditor, panel, quiet, readLine, readRow, reload, save, timing, toPanel, type, visit, words, type Ed, type Tab, type Visit } from "./helpers/dyn-t226-page";
import { TABLE, wrongLine, wrongStarts, wrongVisit, wrongWait } from "./helpers/dyn-t226-table";
import { judge, labels, picture, twice } from "./helpers/cms-design";

const PIECES = [["email", "free-text", "name"], ["amount", "phone", "zip"], ["date", "address", "car"], ["contact", "pin", "pinwide"], ["waits", "letters"]];
it("T318 the table holds 14 cases, each in one piece", () => { expect(PIECES.flat().sort()).toEqual(CASES.map(c => c.key).sort()); });
for (const width of [390, 1280] as W[]) describe(`${width}px`, () => {
  const groups: [string, string[]][] = [["try", (process.env.T318_KEYS ?? "email,address,pin").split(",")], ...PIECES.map((p, i) => [`piece ${i + 1}`, p] as [string, string[]])];
  for (const [name, keys] of groups) describe(name, () => {
    const cases = keys.map(k => CASES.find(c => c.key === k)!);
    let w: Boxes;
    beforeAll(async () => { w = await boxes(cases); }, 240_000);
    afterAll(async () => { await w?.close(); }, 60_000);
    for (const c of cases) it.concurrent(`${c.line} ${c.part}: ${c.key}, every setting`, async () => {
      const red = await walk(w, c, width);
      if (red.length) throw new Error(red.join("\n"));
    }, 270_000);
  });
});

const of = (key: string) => CASES.find(c => c.key === key)!, short = (e: unknown) => String(e).replace(/\s*\n\s*/g, " / ").slice(0, 500);
/** One trial with a window of the editor: all misses at the end, a stop with what the panel said. */
const trial = (w: Boxes, key: string, width: W, f: (p: Ed, one: Own, bad: (t: string) => void) => Promise<unknown>) => turn(async () => {
  const one = w.all.get(key)!, red: string[] = [], p = await openEditor(w.s, one, width);
  try { await f(p, one, t => { red.push(t); note(`trial | ${key} | ${t}`); }); } catch (e) { const t = `stopped: ${short(e)} | the panel: ${(await words(p)).slice(0, 250)}`; red.push(t); note(`trial | ${key} | ${t}`); }
  finally { await p.context().close().catch(() => {}); }
  if (red.length) throw new Error(red.join("\n"));
});

describe("starts", () => {
  const cases = ["car", "contact"].map(k => ({ ...of(k), key: k + "-start", act: "none", rows: [] }) as Case); let w: Boxes;
  beforeAll(async () => { w = await boxes(cases); }, 240_000);
  afterAll(async () => { await w?.close(); }, 60_000);
  const pair = async (one: Own, o = {}): Promise<Record<W, Visit>> => { const [a, b] = await Promise.all([visit(w as never, one, 390, o), visit(w as never, one, 1280, o)]); return { 390: a, 1280: b }; };
  /** What the page does, told by the eye: there at once, once scrolled to, or later. */
  const does = (v: Visit, far: Visit) => far.before <= .02 && far.seen >= .98 ? "On scroll" : v.soon >= .98 ? "With screen" : v.seen >= .98 ? "later" : "never seen";
  for (const c of cases) it.concurrent(`T318.3 line 1 ${c.part}: Starts and Wait, unset and each choice`, () => trial(w, c.key, 1280, async (p, one, bad) => {
    const near = await pair(one), far = await pair(one, { far: true });
    await animation(p, one.q); await timing(p); const row = await readRow(p);
    for (const k of [390, 1280] as W[]) { const d = does(near[k], far[k]), as = /After previous|At time/.test(row.picked) ? "later" : row.picked; if (as !== d) bad(`saved without Starts, the panel names "${row.picked || "nothing"}", the visitor's page at ${k} starts it "${d}" (0.7 s: ${near[k].soon}, end ${near[k].seen}, unscrolled ${far[k].before})`); }
    note(`trial | ${c.key} | unset: panel ${row.picked || "nothing"} with ${row.value}, page ${does(near[390], far[390])} / ${does(near[1280], far[1280])}`);
    for (const s of TABLE) {
      const own = { ...s, only: undefined }, tell = (t: string) => bad(`${s.starts}, ${s.wait}: ${t}`);
      try {
        await choose(p, s.starts); if ((await readRow(p)).value !== s.wait) await type(p, s.wait);
        await quiet(p); await save(p as never); await reload(p); await animation(p, one.q);
        for (const t of wrongLine(await readLine(p), own)) tell("after the reload " + t);
        await timing(p); const r = await readRow(p); for (const t of [...wrongStarts(r, own), ...wrongWait(r, own)]) tell("after the reload " + t);
        const v = await pair(one, s.comes === "scroll" ? { far: true } : {});
        for (const k of [390, 1280] as W[]) for (const t of wrongVisit(c.part, v[k], own, near[k].soon >= .98 ? near[k] : v[k])) tell(`visitor ${k}: ${t}`);
      } catch (e) { tell("stopped: " + short(e)); await reload(p).catch(() => {}); await animation(p, one.q); await timing(p); }
    }
  }), 270_000);
});

describe("trials", () => {
  const cases = [of("email"), { ...of("email"), key: "answer" }, { ...of("zip"), key: "lost" }, of("pin")]; let w: Boxes;
  beforeAll(async () => { w = await boxes(cases); }, 240_000);
  afterAll(async () => { await w?.close(); }, 60_000);
  const press = async (p: Ed) => { await p.locator("#lg-section-save").click(); const all = p.locator("[data-insp-save-all]").filter({ visible: true }); await all.waitFor({ timeout: 1500 }).then(() => all.click(), () => {}); await p.waitForTimeout(4000); };
  /** The page's own questions are answered in the page: refused = never sent, lost = stored and the answer gone. */
  const fault = (p: Ed, how: "refused" | "lost" | "") => js(p, `(()=>{const w=window;w.__fault=${JSON.stringify(how)};w.__hit=0;if(w.__real)return;w.__real=w.fetch;w.fetch=async(...a)=>{const u=String(a[0]?.url??a[0]),m=(a[1]?.method??a[0]?.method??"GET").toUpperCase();
    if(!w.__fault||m==="GET"||/preview|\\/plan\\b|check-save|double-count|compare/.test(u))return w.__real(...a);w.__hit++;if(w.__fault==="refused")return new Response('{"error":"Please try again"}',{status:503,headers:{"content-type":"application/json"}});await w.__real(...a);throw new TypeError("Failed to fetch")}})()`);
  for (const [how, key] of [["refused", "email"], ["lost", "lost"]] as const) it.concurrent(`T318.3 line 4 a ${how} save: the choice stays and is stored once`, () => trial(w, key, 1280, async (p, one, bad) => {
    const r = cases.find(c => c.key === key)!.rows[1]!, was = node(w, one), many = (w.s.db.prepare("SELECT COUNT(*) AS n FROM leadgen_sections").get() as { n: number }).n;
    await openRow(p, one, r.id); await put(p, one, r.id, r.press[0]!); const shown = await shows(p, one, r.id); await quiet(p);
    await fault(p, how); await press(p); if (!await js<number>(p, "window.__hit")) throw new Error("test: no save passed through the page's fetch");
    const says = await p.locator("[role=status],[role=alert],#lg-section-error").filter({ visible: true }).allInnerTexts(); note(`trial | ${how} | the page says: ${says.join(" / ").replace(/\s+/g, " ").slice(0, 300)}`);
    if (how === "refused" && differ(was, node(w, one)).length) bad("a refused save changed the store");
    const after = await shows(p, one, r.id); if (after !== shown) bad(`${how}: the choice was ${shown}, now ${after}`);
    await fault(p, ""); await save(p as never).catch(e => { note(`trial | ${how} | the second save: ${short(e)}`); if (!/sent nothing/.test(String(e))) bad(`${how}: it can't be saved again: ${short(e)}`); });
    await reload(p); const end = await shows(p, one, r.id); if (end !== shown) bad(`${how}, saved again, reloaded: the panel shows ${end}, not ${shown}`);
    const d = leftover(cases.find(c => c.key === key)!, r, was, node(w, one)); if (d.length !== 1) bad(`${how}: stored ${d.length} times: ${d.join("; ")}`);
    const now = (w.s.db.prepare("SELECT COUNT(*) AS n FROM leadgen_sections").get() as { n: number }).n; if (now !== many) bad(`${how}: ${many} sections became ${now}`);
  }), 200_000);
  it.concurrent("T318.3 line 2 the answer is sent as before with every setting changed", () => trial(w, "answer", 390, async (p, one, bad) => {
    const c = cases[1]!, send = async () => ((await answers(w, c, one, 390, undefined, async t => { const n = t.getByRole("button", { name: "Next", exact: true }).filter({ visible: true }).first(); if (await n.count()) await n.click(); await t.waitForTimeout(2500);
      return (t as Tab).sent.filter(x => x.method === "POST").map(x => { let b: unknown = x.body; try { b = JSON.parse(x.body); } catch { /* not JSON */ } return { path: x.path.split("?")[0], b }; }); })).after as { path: string; b: unknown }[]);
    const flat = (l: { path: string; b: unknown }[]) => { const o = new Map<string, string>(), go = (v: any, k: string) => { if (v && typeof v === "object") for (const [i, x] of Object.entries(v)) go(x, `${k}.${i}`); else o.set(k, JSON.stringify(v) ?? "-"); }; const n = new Map<string, number>(); for (const x of l) { const i = n.get(x.path) ?? 0; n.set(x.path, i + 1); go(x.b, `${x.path}#${i}`); } return o; };
    const a = flat(await send()), b = flat(await send()), own = (k: string) => a.get(k) === b.get(k); if (![...a.values()].some(v => v.includes("ann.tester"))) bad("test: the address typed is in none of the bodies: " + [...a.keys()].slice(0, 12).join(", "));
    for (const r of c.rows) await put(p, one, r.id, r.press[0]!); await quiet(p); await save(p as never);
    const z = flat(await send()), off = [...new Set([...a.keys(), ...z.keys()])].filter(k => (own(k) || !a.has(k) && !b.has(k)) && a.get(k) !== z.get(k)); note(`trial | answer | ${a.size} values sent, ${[...a.keys()].filter(own).length} the same in two visits`);
    if (off.length) bad("sent otherwise with the settings changed: " + off.slice(0, 8).map(k => `${k}: ${a.get(k) ?? "-"} -> ${z.get(k) ?? "-"}`).join("; ").slice(0, 700));
  }), 200_000);
  it.concurrent("T318.4 line 4 a number box emptied, and a value that isn't allowed", () => trial(w, "pin", 1280, async (p, one, bad) => {
    const r = of("pin").rows.find(x => /bottom/.test(x.id))!, was = node(w, one), first = await shows(p, one, r.id), inStore = () => r.path!.split(".").reduce((o: any, k) => o?.[k], node(w, one));
    await put(p, one, r.id, 40); await quiet(p); await save(p as never); if (inStore() !== 40) bad(`40 saved, the store holds ${inStore()}`);
    await put(p, one, r.id, ""); await quiet(p); await save(p as never); const l = leftover(of("pin"), r, was, node(w, one)); if (l.length) bad("emptied, left in the store: " + l.join("; ")); const e = await shows(p, one, r.id); if (e !== first) bad(`emptied, the box shows ${e}, before ${first}`);
    for (const wrong of ["-9999", "99999"]) {
      await put(p, one, r.id, "=" + wrong); await quiet(p); const shown = await shows(p, one, r.id), row = await openRow(p, one, r.id), says = await row.evaluate((x: any) => (x.closest("[data-look-row]") ?? x.parentElement ?? x).innerText.replace(/\s+/g, " ").slice(0, 200)); let saved = "saved";
      await save(p as never).catch(x => { saved = short(x); }); const held = inStore(); note(`trial | pin | ${wrong} typed: the box shows ${shown}, the row says "${says}", ${saved}, the store holds ${held}`);
      if (held !== undefined && (typeof held !== "number" || held < 0 || held > 1000)) bad(`${wrong} typed, the store holds ${held}`);
      await reload(p); const again = await shows(p, one, r.id); if (again !== (held === undefined ? first : String(held))) bad(`${wrong} typed: after the reload the box shows ${again}, the store holds ${held}`);
    }
  }), 200_000);
});

describe("design", () => {
  const cases = [of("address"), { ...of("pin"), key: "lists" }]; let w: Boxes;
  beforeAll(async () => { w = await boxes(cases); }, 240_000);
  afterAll(async () => { await w?.close(); }, 60_000);
  const PART = ["Content", "Style", "Animation", "Show when"];
  for (const width of [390, 1280] as W[]) for (const [screen, key] of [["panel-address-animation", "address"], ["panel-button-lists", "lists"]] as const) it.concurrent(`Design ${screen} ${width}`, () => trial(w, key, width, async (p, one, bad) => {
    await openRow(p, one, cases.find(c => c.key === key)!.rows.at(-1)!.id); await toPanel(p); await p.mouse.move(1, 1); await p.waitForTimeout(300);
    await picture(p as never, screen).catch(e => bad(`Design Look ${screen} ${width}: ${short(e)}`));
    const at = { root: panel, tabs: PART, tabsAt: panel + " [data-insp-tab-btn]", panelSpacing: true, fits: true };
    for (const f of [...twice(await labels(p as never, panel)), ...await judge(p as never, at)]) bad(`Design ${f.rule} ${screen} ${width}: ${f.says}`);
    const place = await js<number[][]>(p, `[".studio-cell-library",".studio-cell-canvas","${panel}"].map(s=>{const r=document.querySelector(s).getBoundingClientRect();return [r.left,r.top,r.right,r.bottom].map(Math.round)})`);
    if (place.some((r, i) => i && (width === 390 ? r[1]! < place[i - 1]![3]! - 1 : r[0]! < place[i - 1]![2]! - 1))) bad(`Design Layout ${screen} ${width}: Layers, canvas, settings stand at ${JSON.stringify(place)}`);
  }), 200_000);
});
