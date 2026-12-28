// Reviewer 1 of T337, never committed. A: stored switch weight without a size. B: the page's sheet from the draft against the one from the stored section.
import { afterAll, beforeAll, describe, it, vi } from "vitest";
const old = vi.hoisted(() => ({ id: "", on: false, last: null as any }));
vi.mock("../src/public/leadgen/config-dto", async original => {
  const real = await original<any>();
  return { ...real,
    buildPublicConfig: (...a: any[]) => { const c = real.buildPublicConfig(...a); if (c.sections?.some((s: any) => s.section_public_id === old.id)) old.last = c; return c; },
    pageSectionComponents: (...a: any[]) => old.on ? old.last.sections.find((s: any) => s.section_public_id === old.id).components : real.pageSectionComponents(...a) };
});
import { editor } from "./helpers/t41-stage";
import { world, type World } from "./helpers/dyn-t226-page";
import { setup } from "./helpers/dyn-t309-table";
import { CASES, Sized, put } from "./helpers/dyn-t337";
const say = (...x: unknown[]) => process.stdout.write("R337A | " + x.map(v => typeof v === "string" ? v : JSON.stringify(v)).join(" | ").slice(0, 1500) + "\n");
const PARTS = ["number", "choice", "picture-answers", "dropdown", "slider", "multi-select", "yes-no"];
const caseOf = (part: string) => CASES.find(c => c.part === part && (part !== "number" || c.n === "10"))!;
const words = () => {
  const bs = [...document.querySelectorAll("[data-l2-units] > *")] as any[];
  const read = () => bs.map(b => { const s = getComputedStyle(b); return `${b.textContent} ${b.getAttribute("aria-pressed")} ${s.fontSize}/${s.fontWeight} w${Math.round(b.getBoundingClientRect().width)}`; });
  const now = read(), rules: string[] = [], gone: string[] = [];
  const walk = (list: any) => { for (let i = list.length - 1; i >= 0; i--) { const r = list[i]; if (r.cssRules && !r.selectorText) { walk(r.cssRules); continue; }
    if (!r.selectorText || !bs[0]) continue; let hit = false; try { hit = bs.some(b => b.matches(r.selectorText)); } catch {}
    if (hit && /font/.test(r.cssText)) { rules.push(r.cssText.slice(0, 260));
      if (/\[data-l2-unit\]$/.test(r.selectorText) && /!important/.test(r.cssText)) { gone.push(r.selectorText); r.style.removeProperty("font-weight"); r.style.removeProperty("font-size"); } } } };
  for (const s of [...document.styleSheets]) try { walk(s.cssRules); } catch {}
  return { now, without: read(), gone, rules };
};
describe("reviewer 1", () => {
  let w: World;
  beforeAll(async () => { w = await world(PARTS.map(p => "part-" + p)); }, 120000);
  afterAll(async () => { await w?.close(); }, 30000);
  it("A weight", async () => {
    const c = caseOf("number"), f = await setup(w, "number"), p = await editor(w.s, 1280);
    const r = new Sized(w, c, f, p, x => { c.first?.(x); put(x, c.path, undefined); });
    try {
      await r.start();
      for (const [name, look, fields] of [["nothing", "", {}], ["weight 400", "", { switch_weight: 400 }], ["weight 700", "", { switch_weight: 700 }],
        ["links, weight 400", "text_links", { switch_weight: 400 }], ["links, size 24", "text_links", { switch_size: 24 }]] as const) {
        const body = structuredClone(r.body), part = body.content_json.components[1];
        for (const [k, v] of Object.entries(fields)) put(part, "props.dyn.field_appearance." + k, v);
        if (look) put(part, "props.dyn.units.switch_look", look);
        await r.seed(body); await r.reload(); r.last.clear(); r.ready = () => true;
        for (const width of name === "nothing" ? [390, 1280] : [390]) {
          await r.seen("visitor", width);
          for (const [k, v] of r.visitors as Map<any, any>) if (v.viewportSize()!.width === width) { const m = await v.evaluate(words); say("A", name, "visitor " + k, m.now, "without the new rule", m.without); if (name === "nothing" || name === "weight 700") say("A rules", name, m.rules); }
        }
      }
    } finally { await Promise.all([p, ...r.visitors.values()].map(v => v.context().close())); }
  }, 120000);
  for (const part of PARTS) it("B " + part, async () => {
    const c = caseOf(part), f = await setup(w, part), p = await editor(w.s, 1280);
    const r = new Sized(w, c, f, p, x => { c.first?.(x); });
    let sent: any = null;
    p.on("request", (q: any) => { if (q.method() === "POST" && /sections\/preview/.test(q.url())) sent = { path: new URL(q.url()).pathname + new URL(q.url()).search, body: q.postDataJSON() }; });
    try {
      await r.start(); await p.waitForTimeout(800);
      if (!sent) return say("B", part, "no preview request seen");
      old.id = f.id;
      const ask = async (body: any, stored: boolean) => { old.on = stored; const a = await w.s.ask(sent.path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), t = await a.text(); old.on = false;
        let css = ""; try { css = JSON.parse(t).preview.css; } catch {} return { status: a.status, css, t: t.slice(0, 200) }; };
      const partOf = (o: any): any => { if (!o || typeof o !== "object") return null; if (o.question_id === f.q) return o; for (const v of Object.values(o)) { const x = partOf(v); if (x) return x; } return null; };
      say("B", part, "body keys", Object.keys(sent.body).join(), "part found", !!partOf(sent.body));
      const dig = (x: any, k: string) => x[k] && typeof x[k] === "object" ? x[k] : (x[k] = {});
      const drafts: [string, (n: any) => void][] = [["as stored", () => {}],
        ["half typed", n => { const d = dig(dig(n, "props"), "dyn"); d.field_appearance = { switch_size: "1", number_colour: "#1", unit_size: null, live_value_size: 5, text_size: "" }; d.choice_look = { circle_size: "abc" }; }],
        ["dyn a word", n => { dig(n, "props").dyn = "x"; }], ["props null", n => { n.props = null; }], ["overrides null", n => { n.design_overrides = { size: null, columns: "x" }; }],
        ["no id", n => { delete n.question_id; }], ["answers null", n => { n.options = null; n.choices = null; dig(n, "props").options = [null]; }],
        ["conditional half", n => { n.conditional = { all: [null] }; }], ["type unknown", n => { n.type = "Nothing"; }]];
      for (const [name, change] of drafts) {
        const body = structuredClone(sent.body); change(partOf(body));
        const a = await ask(body, true), b = await ask(body, false), cut = (x: string) => x.split("}").map(y => y.trim());
        const A = new Set(cut(a.css)), B = new Set(cut(b.css));
        say("B", part, name, `status ${a.status} -> ${b.status}`, a.css === b.css ? "same bytes " + a.css.length : "OTHER", "gone", [...A].filter(x => !B.has(x)).slice(0, 4).map(x => x.slice(0, 170)), "new", [...B].filter(x => !A.has(x)).slice(0, 4).map(x => x.slice(0, 170)), b.status === 200 ? "" : b.t);
      }
    } finally { await Promise.all([p, ...r.visitors.values()].map(v => v.context().close())); }
  }, 60000);
});
