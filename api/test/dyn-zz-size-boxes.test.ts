// Measurement only, no product change: types a number into every box for a size (or a scale) in each part's panel as it opens
// and says what the editor's canvas draws otherwise. Prints one line per box: "ZZROW " + JSON.
// ZZ_PARTS=part-a,part-b (all 61 when not given), ZZ_CODE=a word printed with every line, ZZ_LIMIT_MS=the whole run's limit.
// Two editors are known: the one with the look's rows sorted into the part's tabs, and the older one, where they stand in a
// block of their own beside the tabs. So a box counts wherever it stands in the inspector.
import { it } from "vitest";
import { startEditor, fixture, type Obj } from "./helpers/dyn-look-p05-editor";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const { ZZ_PARTS, ZZ_CODE = "", ZZ_LIMIT_MS = "1500000" } = process.env;
const put = (o: Obj) => console.log("ZZROW " + JSON.stringify({ code: ZZ_CODE, ...o }));
const PARTS = [...(fixture() as any).screens.map((s: Obj) => s.entry as string).filter((e: string) => e.startsWith("part-") && e !== "part-defaults"), "part-older"];
const mine = ZZ_PARTS ? ZZ_PARTS.split(",").map(e => e.trim()).filter(Boolean) : PARTS;
/** The part without styles, sizes and movement of its own. */
const bare = (x: any): any => Array.isArray(x) ? x.map(bare) : x && typeof x === "object"
  ? Object.fromEntries(Object.entries(x).filter(([k]) => !/^(design_overrides|layout|look|motion|answer_motion|text_motion)$|_px$/.test(k)).map(([k, v]) => [k, bare(v)])) : x;

/** Runs in the editor's page: opens every fold of a tab and lists its number boxes on show; `want` = marks one. */
const boxes = ({ tab, want }: { tab: string; want?: Obj }) => {
  const d = (globalThis as any).document;
  const panel = [...d.querySelectorAll('[data-builder-studio] [data-insp-entry]')].find((e: any) => e.checkVisibility());
  if (!panel) return null;
  const root = panel.closest(".studio-cell-inspector") ?? panel, here = (x: any) => (x.closest("[data-insp-tab]")?.dataset.inspTab ?? tab) === tab;
  const btn = [...panel.querySelectorAll(`[data-insp-tab-btn="${tab}"]`)].find((e: any) => e.checkVisibility()) as any;
  if (btn && btn.getAttribute("aria-selected") !== "true") btn.click();
  for (const x of root.querySelectorAll("details:not([open])")) if (here(x) && x.checkVisibility()) x.open = true;
  const seen: Record<string, number> = {}, out: Obj[] = [];
  d.querySelectorAll("[data-zz]").forEach((e: any) => e.removeAttribute("data-zz"));
  for (const el of root.querySelectorAll('input[type="number"],input[inputmode="numeric"],input[inputmode="decimal"]')) {
    if (!el.checkVisibility() || !el.getClientRects().length || !here(el)) continue;
    const row = el.closest("[data-look-key]"), field = el.closest("[data-insp-control]"), id = (row?.dataset.lookKey ?? "") + "|" + (field?.dataset.inspControl ?? "");
    const n = seen[id] = (seen[id] ?? -1) + 1, near = row && field ? (row.contains(field) ? field : row) : row || field;
    const words = (e: any) => (e?.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 90);
    const folds: string[] = []; for (let p = el.parentElement; p && p !== root; p = p.parentElement) if (p.tagName === "DETAILS") folds.unshift(words(p.querySelector("summary")).slice(0, 40));
    if (want && want.id === id && want.n === n) el.setAttribute("data-zz", "1");
    out.push({ tab, id, n, label: words(near?.querySelector(".form-label,label,legend")) || words(near), aria: el.getAttribute("aria-label") || words(el.closest("label")), prev: words(near?.previousElementSibling).slice(0, 60),
      folds: folds.join(" > "), value: el.value, ph: el.placeholder, min: el.min, max: el.max, step: el.step, off: el.disabled || el.readOnly });
  }
  return out;
};
/** Runs in the canvas: every element with its text size and drawn box. */
const snap = () => {
  const w = globalThis as any;
  const root = w.document.querySelector("#lg-studio-canvas-render") ?? w.document.body;
  const all = [...root.querySelectorAll("*")].filter((e: any) => !["STYLE", "SCRIPT", "TEMPLATE"].includes(e.tagName)).map((e: any) => {
    const own = [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" ").replace(/\s+/g, " ").trim() || (/^(INPUT|TEXTAREA)$/.test(e.tagName) ? e.value || e.placeholder : "") || "";
    const r = e.getBoundingClientRect(), c = w.getComputedStyle(e), b = w.getComputedStyle(e, "::before"), a = w.getComputedStyle(e, "::after");
    const px = (s: string) => Math.round(parseFloat(s) * 10) / 10;
    const pseudo = [b, a].filter(s => s.content && !["none", "normal", '""'].includes(s.content)).map(s => s.content.slice(0, 20) + px(s.fontSize)).join();
    return { k: e.tagName.toLowerCase() + "." + (typeof e.className === "string" ? e.className.split(" ").filter((x: string) => !x.startsWith("studio-"))[0] ?? "" : ""), t: own.slice(0, 28).replace(/\d/g, "9"), f: px(c.fontSize), w: Math.round(r.width), h: Math.round(r.height), v: e.checkVisibility() && r.width > 0, p: pseudo };
  });
  return { wide: w.innerWidth, all };
};
type Snap = { wide: number; all: Obj[] };
const flat = (x: any, at = "", out: Record<string, string> = {}) => { if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) flat(v, at ? at + "." + k : k, out); else out[at] = JSON.stringify(x); return out; };

it("size boxes", async () => {
  const ed = await startEditor(), p = ed.page, plans: Obj[] = [];
  await markNewerEngine(ed.db as never);
  await p.emulateMedia({ reducedMotion: "reduce" }); // counters that never rest can't be compared
  ed.setPart("theme-frame", { type: "StepIndicator", question_id: "q_older", props: {} });
  for (const e of PARTS) if (e !== "part-older") ed.setPart(e, bare(ed.part(e)));
  p.on("response", async r => { if (r.url().includes("/looks/plan")) { const j = await r.json().catch(() => null); if (j?.model) plans.push(j); } });
  const look = async (): Promise<Snap | null> => (await (await p.$("#lg-studio-canvas-frame").catch(() => null))?.contentFrame().catch(() => null))?.evaluate(snap).catch(() => null) ?? null;
  /** The drawing at rest: two equal readings 500 ms apart. */
  const rest = async (least = 0) => { let last = "", s: Snap | null = null; const from = Date.now(); for (let i = 0; i < 12; i++) { s = await look(); const now = JSON.stringify(s); if (s?.all.length && now === last && Date.now() - from >= least) return s; last = now; await p.waitForTimeout(400); } return s!; };
  const draft = () => { for (let i = ed.writes.length - 1; i >= 0; i--) { const b = ed.writes[i]!.body; if (!b.includes('"content_json"')) continue; try { const c = JSON.parse(b).content_json; return flat(typeof c === "string" ? JSON.parse(c) : c); } catch { /* not JSON */ } } return {}; };
  const panelNow = () => p.evaluate(() => { const d = (globalThis as any).document, e = [...d.querySelectorAll('[data-builder-studio] [data-insp-entry]')].find((x: any) => x.checkVisibility()) as any, s = (e?.closest(".studio-cell-inspector") ?? e)?.querySelector("[data-here-role]"), sel = s?.tagName === "SELECT" ? s : s?.querySelector("select");
    return { entry: e?.dataset.inspEntry, role: sel?.value ?? null, element: sel?.selectedOptions[0]?.textContent ?? null, roles: sel ? [...sel.options].map((o: any) => o.value) : [], tabs: e ? [...e.querySelectorAll("[data-insp-tab-btn]")].filter((x: any) => x.checkVisibility()).map((x: any) => x.dataset.inspTabBtn) : [], open: e ? [...e.querySelectorAll("[data-insp-tab]")].filter((x: any) => x.checkVisibility()).map((x: any) => x.dataset.inspTab) : [] }; });
  async function open(entry: string) {
    plans.length = 0; ed.writes.length = 0;
    if (entry !== "part-older") await ed.open(entry, 1600);
    else {
      await p.setViewportSize({ width: 1600, height: 1000 });
      await p.goto(`https://studio.test/admin/leadgen/sections/${ed.ids.sections["theme-frame"]}/edit?quote_id=${ed.ids.quote}`);
      for (let i = 0; i < 20 && (await panelNow()).entry !== entry; i++) { await p.locator('[data-outline-qid="q_older"] [data-outline-row]').first().evaluate((e: any) => e.click()); await p.waitForTimeout(150); }
    }
    for (let i = 0; i < 14 && !(await panelNow()).role; i++) await p.waitForTimeout(150);
    for (let i = 0; i < 14 && !plans.length; i++) await p.waitForTimeout(150);
    await p.waitForTimeout(300);
    return rest(600);
  }
  const listAll = async (tabs: string[]) => { const out: Obj[] = []; for (const tab of tabs) { await p.evaluate(boxes, { tab }); await p.waitForTimeout(120); for (const b of (await p.evaluate(boxes, { tab })) ?? []) if (!out.some(o => o.id === b.id && o.n === b.n)) out.push(b); } return out; };
  const compare = (a: Snap, b: Snap) => {
    const same = a.all.length === b.all.length, out: Obj[] = [], index = new Map<string, Obj>();
    const keyed = (all: Obj[]) => { const c: Record<string, number> = {}; return all.map(x => { const k = x.k + "/" + x.t; c[k] = (c[k] ?? -1) + 1; return [k + c[k], x] as const; }); };
    if (!same) for (const [k, x] of keyed(a.all)) index.set(k, x);
    const bs = keyed(b.all);
    bs.forEach(([k, y], i) => { const x = same ? a.all[i]! : index.get(k); if (!x) { out.push({ k: y.k, t: y.t, d: "new", at: y.f, v: y.v }); return; }
      const d = [x.f !== y.f && `font ${x.f}>${y.f}`, (x.w !== y.w || x.h !== y.h) && `box ${x.w}x${x.h}>${y.w}x${y.h}`, x.p !== y.p && `mark ${x.p}>${y.p}`].filter(Boolean).join(" ");
      if (d) out.push({ k: y.k, t: y.t, d, v: y.v, font: x.f !== y.f, box: x.w !== y.w || x.h !== y.h, pseudo: x.p !== y.p, from: x.f, to: y.f }); });
    return out;
  };
  const brief = (c: Obj[]) => { const words = c.filter(x => x.font && x.t && x.v), icons = c.filter(x => /^(svg|img|path|circle|use|canvas|picture)\./.test(x.k) && x.box && x.v), pseudo = c.filter(x => x.pseudo && x.v), empty = c.filter(x => x.font && !x.t && x.v);
    const s = (l: Obj[]) => l.slice(0, 6).map(x => `${x.k} "${x.t}" ${x.d}`);
    return { all: c.length, words: words.length, wordsAre: s(words), icons: icons.length, iconsAre: s(icons), pseudo: s(pseudo), empty: empty.length, emptyAre: s(empty).slice(0, 3), boxes: c.filter(x => x.box && x.v).length, boxesAre: s(c.filter(x => x.box && x.v)).slice(0, 4), fresh: c.filter(x => x.d === "new").length, freshAre: c.filter(x => x.d === "new").slice(0, 6).map(x => `${x.k} "${x.t}" now ${x.at} ${x.v ? "on show" : "hidden"}`) }; };

  for (const entry of mine) try {
    const t0 = Date.now(); let base = await open(entry); const at = await panelNow();
    const list = await listAll(at.tabs);
    const chosen = list.filter(b => !/^(place|state|size|box)\./.test(b.id) && /size|scale/i.test([b.id.replace(/part-[a-z-]+/, ""), b.label, b.aria].join(" ")));
    put({ kind: "panel", entry, role: at.role, element: at.element, wide: base.wide, boxes: list.length, chosen: chosen.length });
    let moved = 0;
    for (const b of chosen) try {
      await p.evaluate(boxes, { tab: b.tab, want: b }); await p.waitForTimeout(150); await p.evaluate(boxes, { tab: b.tab, want: b });
      const el = p.locator('[data-zz="1"]').first(), was = await el.inputValue(), before = draft();
      const now = +(was || b.ph.replace(/[^\d.]/g, "") || 16), lo = b.min === "" ? 1 : +b.min, hi = b.max === "" ? 200 : +b.max, step = +b.step || 1;
      let want = now >= 60 ? Math.round(now * 0.6) : now < 4 ? now * 1.5 : now + 13; want = Math.min(hi, Math.max(lo, want)); if (Math.abs(want - now) < step) want = now > lo ? lo : hi;
      want = Math.round((lo + Math.round((want - lo) / step) * step) * 100) / 100;
      const sent = ed.writes.length, t1 = Date.now(); await el.scrollIntoViewIfNeeded(); await el.click({ clickCount: 3 }); await p.keyboard.type(String(want)); await p.keyboard.press("Tab");
      const t2 = Date.now(); let after = await rest(1300), c = compare(base, after);
      if (!c.length) { after = await rest(2200); c = compare(base, after); }
      const holds = await p.evaluate(boxes, { tab: b.tab, want: b }) && await p.locator('[data-zz="1"]').count() ? await p.locator('[data-zz="1"]').first().inputValue() : "gone";
      const d = draft(), stored = Object.keys(d).filter(k => d[k] !== before[k] && !/revision|version|updated/.test(k)).map(k => `${k}=${d[k]}`).slice(0, 8), gone = Object.keys(before).filter(k => !(k in d)).slice(0, 4);
      if (c.length) moved++;
      put({ kind: "box", entry, role: at.role, element: at.element, ...b, now, typed: want, holds, first: !Object.keys(before).length, writes: ed.writes.length - sent, stored, gone, ...brief(c), t: [t1 - t0, t2 - t1, Date.now() - t2] });
      // back, or a fresh start
      if (await p.locator('[data-zz="1"]').count()) { await p.locator('[data-zz="1"]').first().fill(was); await p.keyboard.press("Tab"); }
      let back = await rest(900), left = compare(base, back); for (let i = 0; i < 5 && left.length; i++) { back = await rest(600); left = compare(base, back); } if (left.length) { put({ kind: "again", entry, id: b.id, left: brief(left).all, ms: Date.now() - t0 }); base = await open(entry); } else base = back;
    } catch (e) { put({ kind: "box", entry, role: at.role, ...b, error: String(e).slice(0, 200) }); base = await open(entry); }
    // the control: a named size
    await listAll(["Style"].filter(t => at.tabs.includes(t)));
    const name = await p.evaluate(() => { const d = (globalThis as any).document, e = [...d.querySelectorAll('[data-builder-studio] [data-insp-entry]')].find((x: any) => x.checkVisibility()) as any;
      for (const r of e.querySelectorAll("[data-insp-control],[data-look-preset]")) { if (!r.checkVisibility() || !/size/i.test((r.dataset.inspControl ?? "") + (r.dataset.lookPreset ?? "") + r.innerText.slice(0, 40))) continue;
        for (const want of [/^(Large|L)$/, /^(Extra large|XL|Huge|Small|S)$/]) for (const x of r.querySelectorAll("button,[role=radio],label")) if (x.checkVisibility() && want.test(x.innerText.trim()) && x.getAttribute("aria-pressed") !== "true" && x.getAttribute("aria-checked") !== "true") { x.click(); return (r.dataset.inspControl ?? r.dataset.lookPreset) + ": " + x.innerText.trim(); }
        for (const s of r.querySelectorAll("select")) if (s.checkVisibility()) { const o = [...s.options].find((q: any) => /^(Large|Small)$/.test(q.textContent.trim()) && !q.selected) as any; if (o) { s.value = o.value; for (const ev of ["input", "change"]) s.dispatchEvent(new (globalThis as any).Event(ev, { bubbles: true })); return (r.dataset.inspControl ?? r.dataset.lookPreset) + ": " + o.textContent.trim(); } } }
      return null; });
    const c = name ? compare(base, await rest(1800)) : [];
    put({ kind: "control", entry, control: name, moved, seen: c.length, ...brief(c), ms: Date.now() - t0 });
  } catch (e) { put({ kind: "error", entry, error: String(e).slice(0, 300) }); }
  put({ kind: "end", parts: mine.length });
  await ed.stop();
}, +ZZ_LIMIT_MS);
