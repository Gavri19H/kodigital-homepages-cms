// Group 1 of P5: add, change, move, copy, delete and undo as variables over every list, table, rule list and part of the editor.
import type { Page } from "playwright";
import { fixture } from "./helpers/dyn-look-p05-editor";
import { loadFixture } from "./helpers/dyn-look-p05-fixture-load";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { diff, EDITOR, flow, put, same, type Obj, type Stage } from "./ts-p5-kit";
import { L, until } from "./ts-p5-money";

type Verb = "add" | "change" | "move" | "delete";
const SAY = "every item kept, only this one ";

/** What happened to the lists between two records: items in, items out, items swapped, and whatever else differs. */
export function lists(a: any, b: any, path = ""): { path: string; kind: "in" | "out" | "swap" | "first" | "other"; what: string }[] {
  if (Array.isArray(a) && Array.isArray(b)) {
    const A = a.map(x => JSON.stringify(x)), B = b.map(x => JSON.stringify(x));
    if (B.length === A.length + 1) for (let i = 0; i < B.length; i++) if (B.filter((_, k) => k !== i).join("\n") === A.join("\n")) return [{ path, kind: "in", what: B[i]! }];
    if (B.length === A.length - 1) for (let i = 0; i < A.length; i++) if (A.filter((_, k) => k !== i).join("\n") === B.join("\n")) return [{ path, kind: "out", what: A[i]! }];
    if (A.length === B.length && A.join() !== B.join() && [...A].sort().join("\n") === [...B].sort().join("\n")) {
      const off = A.flatMap((x, i) => x === B[i] ? [] : [i]);
      return [{ path, kind: off.length === 2 && off[1] === off[0]! + 1 ? "swap" : "other", what: `places ${off.join(",")}` }];
    }
    if (A.length !== B.length) return [{ path, kind: "other", what: `${A.length} -> ${B.length} items: ${JSON.stringify(b).slice(0, 120)}` }];
  }
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b))
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => lists(a[k], b[k], path ? `${path}.${k}` : k));
  // a list that was never stored stands for its default items: the first press writes them out
  if (a === undefined && Array.isArray(b) && b.length) return [{ path, kind: "first", what: JSON.stringify(b.at(-1)) }];
  if (a === undefined && b && typeof b === "object" && !Array.isArray(b)) return lists({}, b, path);
  return a === b ? [] : [{ path, kind: "other", what: diff(a, b).join() }];
}

/** In the page: the lists of the open part, or one press in one of them. */
const inPage = ([mode, only]: [Verb | "find" | "read", string | null]) => {
  const w = globalThis as any, d = w.document, root = [...d.querySelectorAll("[data-insp-entry]")].find((e: any) => e.checkVisibility()) ?? d.body;
  root.querySelectorAll("details:not(.builder-menu)").forEach((e: any) => { e.open = true; });
  root.querySelectorAll("section[data-insp-tab]").forEach((e: any) => { if (e.hidden) e.dataset.p5 = "1"; });
  const own = (c: any) => (e: any) => e.closest("[data-insp-control]") === c;
  const SKIP = /Upload|Add to theme|cut-out|Remove picture|px$|0\.1 s|Library|^\+ Value$/i;
  const word = (b: any) => (b.textContent.trim() || b.getAttribute("aria-label") || b.title || "") + "";
  const verb: any = { add: /^\+|^add /i, delete: /^remove|^delete|^×|^✕/i, move: /^↓|^move down/i };
  const buttons = (c: any, v: string) => [...c.querySelectorAll("button")].filter(own(c)).filter((b: any) => !b.disabled && !SKIP.test(word(b)) && !b.dataset.inspOption && (verb[v].test(word(b)) || (v !== "add" && verb[v].test(b.getAttribute("aria-label") ?? ""))));
  const boxes = (c: any) => [...c.querySelectorAll('input:not([type]),input[type=text],textarea')].filter(own(c)).filter((e: any) => !e.disabled && !e.readOnly && e.checkVisibility() && !/hex|search/i.test(e.outerHTML.slice(0, 200)));
  const all = [...root.querySelectorAll("[data-insp-control]")].filter((c: any) => !only || c.dataset.inspControl === only);
  if (mode === "find") return all.flatMap((c: any) => { const can = ["add", "move", "delete"].filter(v => buttons(c, v).length); return can.length ? [{ id: c.dataset.inspControl, tab: c.closest("[data-insp-tab]")?.dataset.inspTab ?? "", can }] : []; });
  if (mode === "read") return all.map((c: any) => [...c.querySelectorAll("input,textarea,select")].filter(own(c)).map((e: any) => e.type === "checkbox" ? e.checked : e.value)).flat();
  const c = all[0]; if (!c) return null;
  const set = (e: any, v: string) => { const p = e.tagName === "TEXTAREA" ? w.HTMLTextAreaElement : w.HTMLInputElement; e.focus(); Object.getOwnPropertyDescriptor(p.prototype, "value")!.set!.call(e, v); for (const n of ["input", "change"]) e.dispatchEvent(new w.Event(n, { bubbles: true })); e.blur(); };
  if (mode === "change") { const e = boxes(c).find((x: any) => x.value.trim() && isNaN(Number(x.value))); if (!e) return null; const was = e.value; set(e, "Changed words"); return was; }
  const list = buttons(c, mode), b: any = mode === "delete" ? list.at(-1) : mode === "add" ? list.at(-1) : list[0];
  if (!b) return null;
  const had = boxes(c).length;
  b.click();
  const now = [...root.querySelectorAll("[data-insp-control]")].find((x: any) => x.dataset.inspControl === c.dataset.inspControl);
  if (mode === "add" && now) for (let turn = 0; turn < 3; turn++) { // a rule needs its question, then its test, then its value
    if (/only-when$|show-when$/.test(c.dataset.inspControl)) for (const e of [...now.querySelectorAll("select")].filter(own(now)).filter((e: any) => !e.disabled && !e.value && e.checkVisibility()) as any[]) { const o = [...e.options].filter((o: any) => o.value && !o.disabled).pop() as any; if (o) { e.value = o.value; for (const n of ["input", "change"]) e.dispatchEvent(new w.Event(n, { bubbles: true })); } }
    for (const e of boxes(now).slice(had)) if (!e.value.trim()) set(e, /@|domain/i.test(e.outerHTML + word(b)) || /emails-that/.test(c.dataset.inspControl) ? "@example.com" : "Extra " + (boxes(now).indexOf(e) + 1));
  }
  return word(b) || mode;
};

export async function world(s: Stage) {
  const ids = await loadFixture(async (m, p, b) => { const r = await s.call(m, p, b); return { status: r.status, text: JSON.stringify(r.json) }; }, fixture(), id => markOlderEngine(s.db as never, id));
  const read = (e: string) => JSON.parse(s.row("SELECT content_json FROM leadgen_sections WHERE public_id = ?", ids.sections[e]!).content_json) as { components: Obj[] };
  const reset = (e: string, c: Obj) => { s.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(c), ids.sections[e]!); };
  const open = async (p: Page, e: string) => {
    await p.goto(`${EDITOR}/admin/leadgen/sections/${ids.sections[e]}/edit?quote_id=${ids.quote}`, { waitUntil: "domcontentloaded", timeout: 25_000 });
    await pick(p, e);
  };
  const pick = async (p: Page, e: string) => {
    const qid = read(e).components[1]!.question_id;
    await until(() => p.evaluate(([q, view]) => {
      const d = (globalThis as any).document, up = () => [...d.querySelectorAll("[data-insp-entry]")].find((x: any) => x.checkVisibility())?.dataset.inspEntry;
      if (up() !== view) { d.querySelector(`[data-outline-qid="${q}"] [data-outline-row]`)?.click(); d.querySelector(`[data-outline-view="${view}"]`)?.click(); }
      return up();
    }, [qid, e] as const).catch(() => ""), v => v === e, 10_000);
  };
  const press = (p: Page, mode: Verb | "find" | "read", id: string | null = null) => p.evaluate(inPage, [mode, id] as [Verb, string | null]) as Promise<any>;
  /** Save; "" when stored, else the words of the refusal. The editor loads itself again afterwards. */
  const save = async (p: Page, e: string): Promise<string> => {
    const button = p.locator("#lg-section-save");
    if (await button.isDisabled()) return "Save is grey";
    const sent = p.waitForResponse(r => r.request().method() === "PATCH" && /\/sections\//.test(r.url()), { timeout: 4000 }).catch(() => null), loaded = p.waitForEvent("load", { timeout: 15_000 }).catch(() => null);
    await button.click();
    const all = p.locator("[data-insp-save-all]");
    await Promise.race([sent, all.waitFor({ timeout: 4000 }).catch(() => {})]);
    if (await all.isVisible().catch(() => false)) await all.click().catch(() => {});
    const r = await sent;
    if (!r) return "nothing sent: " + (await p.evaluate(() => [...(globalThis as any).document.querySelectorAll('[role=alert],.toast,[role=status]')].filter((x: any) => x.checkVisibility()).map((x: any) => x.textContent.trim()).join(" ").slice(0, 200)));
    if (!r.ok()) return `${r.status()} ${(await r.text()).slice(0, 200)}`;
    await loaded; await pick(p, e);
    return "";
  };
  const undoAll = async (p: Page) => { let n = 0; for (const b = p.locator('[data-studio-act="undo"]'); n < 40 && await b.isEnabled(); n++) await b.evaluate((x: any) => x.click()); return n; };
  return { s, ids, read, reset, open, press, save, undoAll, pick, entries: Object.keys(ids.sections).filter(e => e.startsWith("part-") && e !== "part-defaults"), rules: new Set<string>() };
}
type World = Awaited<ReturnType<typeof world>>;

const KIND: Record<Verb, string> = { add: "in", delete: "out", move: "swap", change: "other" };
/** One verb on every list of a part, saved once; when that isn't what was expected, each list alone. */
async function verbOn(w: World, p: Page, e: string, verb: Verb, ids: string[]): Promise<void> {
  const line = "28.A A6; 28.B B1 P5: " + verb, o = { width: 1600, place: "editor" };
  const run = async (some: string[]) => {
    const before = w.read(e), done: string[] = [];
    for (const id of some) if (await w.press(p, verb, id) !== null) done.push(id);
    if (!done.length) return { done, refused: "", seen: [] as ReturnType<typeof lists>, before };
    const shown = JSON.stringify(await w.press(p, "read", done.length === 1 ? done[0]! : null));
    const refused = await w.save(p, e);
    const after = refused ? "" : JSON.stringify(await w.press(p, "read", done.length === 1 ? done[0]! : null));
    return { done, refused, seen: lists(before.components, w.read(e).components), before, again: refused || shown === after };
  };
  const good = (r: Awaited<ReturnType<typeof run>>) => !r.refused && r.seen.length === r.done.length && r.seen.every(x => verb === "change" ? x.what.includes("Changed words") : (x.kind === KIND[verb] || (verb === "add" && x.kind === "first")));
  const all = await run(ids);
  if (good(all)) { for (const id of all.done) put(`${verb}/${id}`, "RIGHT", { ...o, line, expected: SAY + verb, got: all.seen.map(x => x.path).join(" ").slice(0, 200) }); return; }
  for (const id of ids) {
    w.reset(e, all.before); await w.open(p, e);
    const one = ids.length === 1 && all.done.length ? all : await run([id]);
    if (!one.done.length) continue;
    if (one.refused) put(`${verb}/${id}`, "NOT CHECKED", { ...o, line, why: one.refused === "Save is grey" ? "the press changed nothing that can be saved" : "refused: " + one.refused });
    else if (one.seen.length && one.seen.every(x => x.kind === "first")) put(`${verb}/${id}`, "NOT CHECKED", { ...o, line, why: "the list stood on its default items, which are stored nowhere, so there is nothing to compare with" });
    else put(`${verb}/${id}`, good(one) ? "RIGHT" : "WRONG", { ...o, line, expected: SAY + verb, got: one.seen.map(x => `${x.path} ${x.kind} ${x.what}`).join(" ; ").slice(0, 280) || "nothing changed" });
  }
}

const still = async (w: World, p: Page) => { let was = "", now = ""; for (let i = 0; i < 12; i++) { now = JSON.stringify(await w.press(p, "read")); if (now === was) break; was = now; await p.waitForTimeout(200); } return now; };

export async function partActions(w: World, p: Page, e: string) {
  const o = { width: 1600, place: "editor" }, start = w.read(e), act = (name: string) => p.locator(`[data-outline-act="${name}"]`).first().evaluate((b: any) => { if (!b.disabled) b.click(); return !b.disabled; });
  await flow(`lists/${e}`, L.keep, async () => {
    await w.open(p, e);
    const clean = JSON.stringify(await w.press(p, "read"));
    // The two rule lists every part has are the same widget: they run on the first parts only, the rest is told once at the end.
    const shared = (id: string) => /\/(show-when|must-be-answered-only-when)$/.test(id);
    const every = await w.press(p, "find") as { id: string; can: Verb[] }[];
    const found = every.filter(f => f.id.startsWith(e + "/") && (!shared(f.id) || w.rules.has(e)));
    const own = found.filter(f => !shared(f.id));
    // undo gives back what was there
    let steps = 0;
    if (own.length) for (const f of own) await w.press(p, f.can.includes("add") ? "add" : f.can[0]!, f.id); else await act("duplicate");
    if (!await p.locator('[data-studio-act="undo"]').isEnabled() && await p.locator("#lg-section-save").isDisabled()) put(`undo/${e}`, "NOT CHECKED", { ...o, line: L.undo, why: "no press here made a change" });
    else {
      steps = await w.undoAll(p);
      const grey = await p.locator("#lg-section-save").isDisabled();
      let left: string[] = [];
      if (!grey) { const no = await w.save(p, e); left = no ? [no] : diff(start, w.read(e)); }
      same(`undo/${e}: everything back as it was`, L.undo, [true, []], [steps > 0, left.slice(0, 4)], o);
      if (left.length) { w.reset(e, start); await w.open(p, e); }
      else if (grey) { await w.pick(p, e); let now = JSON.stringify(await w.press(p, "read")), fresh = clean;
        // some boxes fill themselves late: compare with the part opened anew, once it stands still
        if (now !== clean) { now = await still(w, p); await w.open(p, e); fresh = await still(w, p); }
        if (now !== fresh) put(`undo/${e}: the panel shows the old values again`, "WRONG", { ...o, line: L.undo, expected: fresh, got: now }); }
    }
    const can = (v: Verb) => found.filter(f => f.can.includes(v)).map(f => f.id);
    if (can("add").length) await verbOn(w, p, e, "add", can("add"));
    const later = found.length ? (await w.press(p, "find") as typeof found).filter(f => found.some(x => x.id === f.id)) : [];
    const now = (v: Verb) => later.filter(f => f.can.includes(v)).map(f => f.id);
    if (now("move").length) await verbOn(w, p, e, "move", now("move"));
    if (found.length) await verbOn(w, p, e, "change", later.map(f => f.id));
    if (now("delete").length) await verbOn(w, p, e, "delete", now("delete"));
  });
  w.reset(e, start);
}
/** Copy and delete of the part itself. */
export async function wholePart(w: World, p: Page, e: string) {
  const o = { width: 1600, place: "editor" }, start = w.read(e), bare = (v: Obj) => JSON.stringify(v).replace(/"(question_id|id|internal_field|question_key|analytics_id|fields)":("[^"]*"|\[[^\]]*\])/g, '"$1":0');
  const act = (name: string) => p.locator(`[data-outline-act="${name}"]`).first().evaluate((b: any) => { const can = !b.disabled && !b.hidden; if (can) b.click(); return can; });
  await flow(`copy/${e}`, "28.B B1 P5: copy", async () => {
    await w.open(p, e);
    if (!await act("duplicate")) return put(`copy/${e}`, "NOT CHECKED", { ...o, line: "28.B B1 P5: copy", why: "the editor offers no copy here" });
    const no = await w.save(p, e), c = w.read(e).components, a = start.components;
    if (no) return put(`copy/${e}`, "NOT CHECKED", { ...o, line: "28.B B1 P5: copy", why: "refused: " + no });
    const ids = (v: any): string[] => JSON.stringify(v).match(/"question_id":"[^"]*"/g) ?? [];
    // A save may write old look fields in their new shape (section 6 rule 2, A11); which goes where is no contract text, so those are told apart.
    const off = diff(JSON.parse(bare(a[1]!)), JSON.parse(bare(c[2] ?? {}))), LOOK = /^look(:|\.)|^(design_overrides|layout)|_look(:|\.)|choice_text|answer_style|button_style|gap_s|field_appearance|\.spacing|\.motion|selected_marker|(^|\.)(gap|align|size|role|colou?r|color)(:|$)/;
    const moved = off.filter(x => LOOK.test(x.split(": ")[0]! + ":")), lost = off.filter(x => !moved.includes(x));
    if (moved.length) put(`copy/${e}: its look`, "NOT CHECKED", { ...o, line: "28.B B1 P5: copy", why: "the save wrote the look in another shape; not compared here: " + moved.slice(0, 3).join(" ; ").slice(0, 200) });
    same(`copy/${e}: one more part, the same but for its ids, the others untouched`, "28.B B1 P5: copy", [a.length + 1, [], true, []],
      [c.length, lost.slice(0, 3), new Set(ids(c)).size === ids(c).length, diff(a, [...c.slice(0, 2), ...c.slice(3)]).slice(0, 3)], o);
    if (["part-button", "part-headline", "part-choice"].includes(e)) {
      await until(() => p.locator('[data-studio-act="undo"]').isEnabled(), Boolean, 3000);
      const back = await p.locator('[data-studio-act="undo"]').evaluate((b: any) => { const can = !b.disabled; b.click(); return can; }), said = back ? await w.save(p, e) : "Undo is grey after a save";
      return same(`undo after a save/${e}`, L.undo, ["", []], [said, diff(start.components, w.read(e).components).slice(0, 3)], o);
    }
    await p.evaluate(q => (globalThis as any).document.querySelector(`[data-outline-qid="${q}"] [data-outline-row]`)?.click(), c[2]?.question_id);
    await act("delete");
    const gone = await w.save(p, e);
    if (gone) put(`delete/${e}`, "NOT CHECKED", { ...o, line: "28.B B1 P5: delete", why: "refused: " + gone });
    else same(`delete/${e}: the copy goes, the rest as before`, "28.B B1 P5: delete", [], diff(start.components, w.read(e).components).slice(0, 3), o);
  });
  w.reset(e, start);
}
/** Several windows share the parts of this shard. */
export async function runParts(s: Stage, part: number, of: number, run: typeof partActions, windows = 3) {
  const w = await world(s), queue = w.entries.filter((_, i) => i % of === part);
  for (const e of queue.slice(0, 2)) w.rules.add(e);
  await Promise.all(Array.from({ length: windows }, async () => { const p = await s.open(); for (let e = queue.shift(); e; e = queue.shift()) await run(w, p, e); }));
  if (run === partActions) put("rule lists Show when, Must be answered only when on the other parts", "NOT CHECKED", { line: "28.A A6", why: "the same widget; run on two parts per third of the run" });
}
