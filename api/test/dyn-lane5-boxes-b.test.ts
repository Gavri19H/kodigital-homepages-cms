// A range rule with one end, or upside down, stays in its boxes and is not stored (Show when, Required when).
// The served Studio page with its own scripts, the real section route (SQLite) and the real visitor page.
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { registerDynRuleFieldProvider } from "../src/public/leadgen/dynamic/registry";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { equipPanel, matchMedia, MutationObserver } from "./helpers/compact-panel-dom";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { addSite, createDb, env, page as adminPage } from "./helpers/x06-a2-sqlite";

ensureDynamicRegistered();
registerDynRuleFieldProvider({ lane: "l1", fields: async () => [{ internal_field: "dyn:l1:start", label: "Start time", group: "question", input: "time" }] });
type Obj = Record<string, any>;
const get = (o: any, p: string) => p.split(".").reduce((v, k) => v?.[k], o);
const theme = { id: "sample", name: "Sample",
  roles: { brand_primary: "#335577", accent: "#556688", page_bg: "#ffffff", card: "#eeeeee", text: "#222222", success: "#007700", error: "#990000" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } };

async function studio(node: Obj, { old = false, before = [] as Obj[] } = {}) {
  const db = createDb(), { kv, store } = makeKvStub();
  Object.assign(kv, { async list(o?: { prefix?: string }) { return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" }; } });
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: theme }));
  const bindings = { ...env(db), CACHE: kv };
  addSite(db, "sample", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('sample', 'sample.example', 'active')").run();
  const q = db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json, status) VALUES (?, 'Example', 'quote_funnel', '[\"life\"]', 'active')").run(FUNNEL.replace("lgf_", "lgq_")).lastInsertRowid;
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('sample', ?, 1)").run(q);
  const f = db.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, theme_json) VALUES (?, ?, 'Sample', 'active', ?)").run(FUNNEL, q, JSON.stringify({ theme_id: "sample" })).lastInsertRowid;
  await markNewerEngine(db as any, FUNNEL);
  const v = db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id) VALUES (?, ?)").run(FUNNEL.replace("lgf_", "lgn_"), f).lastInsertRowid;
  const components = [{ id: "title", question_id: "title", type: "QuestionHeadline", props: { text: "Example" } }, ...before, node,
    { id: "next", question_id: "next", type: "ContinueButton", props: { label: "Continue" } }];
  const s = db.prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, status, continue_mode) VALUES (?, 'Sample', 'quote_funnel', 'life', 'Example', ?, 'active', 'button')").run(SEC.a, JSON.stringify({ components })).lastInsertRowid;
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, 0)").run(v, s);

  const html = await adminPage(db, `/admin/leadgen/sections/${SEC.a}/edit?quote_id=${q}${old ? "&inspector=1" : ""}`);
  const document = miniDocument(html) as any;
  equipPanel(document);
  const chunk = html.includes("inspector-widgets.") ? await servedWidgetChunk(document, bindings as any) : "";
  let script = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]!).find(x => x.includes("  // --- first paint"))!;
  script = script.slice(0, script.indexOf("  // --- first paint"));
  const code = chunk + "\n;\n" + script;
  const window: Obj = { location: { search: old ? "?inspector=1" : "", href: "http://localhost/" }, addEventListener() {}, removeEventListener() {}, matchMedia, setTimeout() {}, clearTimeout() {} };
  const studio = runInNewContext(code + "\nreturn { select: selectComponent, collect: function () { return JSON.parse(JSON.stringify(collectSection())); }, node: function () { return selectedNode(); } }; }());", {
    document, window, URL, URLSearchParams, Event, CustomEvent, MutationObserver, matchMedia, console, setTimeout() {}, clearTimeout() {}, requestAnimationFrame() {}, fetch: () => new Promise(() => {}) }) as any;
  studio.select(node.question_id);
  const stored = () => JSON.parse((db.prepare("SELECT content_json AS c FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as any).c).components.find((x: Obj) => x.question_id === node.question_id) as Obj;
  const api = `/api/admin/leadgen/sections/${SEC.a}`;
  // A browser reports what a listener throws and goes on; this small page would hand it to the test.
  const fire = (el: any, type: string) => { try { el.fire(type); } catch (error) { if ((error as Error).name !== "InspectorSaveError") throw error; } };
  return {
    html, document, stored, live: () => studio.node() as Obj,
    one: (css: string) => { const el = document.querySelector(css); if (!el) throw new Error("no box " + css); return el; },
    fire,
    type(el: any, ...values: string[]) { el.focus?.(); for (const x of values) { el.value = x; fire(el, "input"); } fire(el, "change"); },
    async save() {
      const body = studio.collect(), content = typeof body.content_json === "string" ? JSON.parse(body.content_json) : body.content_json;
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const rec: any = await (await admin.request(api, {}, bindings as any, ctx)).json();
      const r = await admin.request(api, { method: "PATCH", headers: { "Content-Type": "application/json", ...(rec.revision && { "If-Match": rec.revision }) }, body: JSON.stringify({ content_json: content }) }, bindings as any, ctx);
      await Promise.all(promises);
      const text = await r.text();
      return r.status === 200 ? "200" : r.status + " " + text.slice(0, 160);
    },
    async visitor() {
      const { ctx, promises } = ctxCapture(), fresh = makeKvStub();
      fresh.store.set(LEADGEN_THEMES_KV_KEY, store.get(LEADGEN_THEMES_KV_KEY)!);
      const r = await leadgenPublicRouter.request("http://sample.example/lg", { headers: { Cookie: "ko_sid=test" } }, { ...bindings, CACHE: fresh.kv, EDGE_INNER: "1" } as any, ctx);
      await Promise.all(promises); expect(r.status).toBe(200);
      return r.text();
    },
  };
}
const near = (html: string, re: RegExp) => html.match(re)?.[0] ?? "-";
const age = { id: "age", question_id: "age", question_key: "age", internal_field: "age", type: "NumberRangeQuestion", answer_type: "number", props: { label: "Age", min: 0, max: 99 } };
const range = { when: "age", op: "range", from: 13, to: 38 };
const word = (rule: Obj, required: boolean) => ({ id: "q", question_id: "q", question_key: "word", internal_field: "word", type: "FreeTextQuestion", answer_type: "string",
  props: { label: "Word", ...(required && { requiredWhen: rule }) }, ...(!required && { conditional: rule }) });
const seen = /"from":\d+,"to":\d+/, higher = "The from number is higher than the to number.", both = "Enter both numbers, from and to.";
type W = Awaited<ReturnType<typeof studio>>;

for (const [name, attr, path] of [["Show when", "cond", "conditional"], ["Required when", "reqcond", "props.requiredWhen"]] as const) {
  const open = (rule: Obj = range, old = false) => studio(word(structuredClone(rule), attr === "reqcond"), { old, before: [age] });
  const box = (w: W, key: string) => w.one(`[data-inspector-${attr}="${key}"]`);
  const said = (w: W) => String(box(w, "to").closest("[data-insp-widget-slot]").querySelector("[data-insp-group-error]")?.textContent ?? "");
  const refused = async (w: W, reason: string, rule: Obj = range) => {
    expect(said(w)).toContain(reason);
    expect(get(w.live(), path)).toEqual(rule);
    await expect(w.save()).rejects.toThrow(reason);
    expect(get(w.stored(), path)).toEqual(rule);
  };

  it(`${name}: "1" on the way to a new To is not stored`, async () => {
    const w = await open();
    w.type(box(w, "to"), "1");
    expect(box(w, "to").value).toBe("1");
    await refused(w, higher);
    expect(box(w, "to").value).toBe("1");
    expect(near(await w.visitor(), seen)).toBe('"from":13,"to":38');
  }, 60_000);

  it(`${name}: the whole number is stored and the word goes`, async () => {
    const w = await open();
    w.type(box(w, "to"), "1", "14");
    expect(said(w)).toBe("");
    expect(await w.save()).toBe("200");
    expect(get(w.stored(), path)).toEqual({ ...range, to: 14 });
    expect(near(await w.visitor(), seen)).toBe('"from":13,"to":14');
  }, 60_000);

  it.each(["from", "to"])(`${name}: an emptied %s is not stored`, async key => {
    const w = await open();
    w.type(box(w, key), "");
    expect(box(w, key).value).toBe("");
    await refused(w, both);
  }, 60_000);

  it(`${name}: a range picked first waits for its numbers`, async () => {
    const first = { when: "age", op: "eq", value: 20 }, w = await open(first);
    box(w, "op").value = "range"; w.fire(box(w, "op"), "change");
    expect(box(w, "from").hidden).toBe(false);
    w.type(box(w, "from"), "18");
    expect(box(w, "from").value).toBe("18");
    await refused(w, both, first);
    w.type(box(w, "to"), "25");
    expect(await w.save()).toBe("200");
    expect(get(w.stored(), path)).toEqual({ when: "age", op: "range", from: 18, to: 25 });
  }, 60_000);

  it(`${name}: a change of another field leaves the half value in its box`, async () => {
    const w = await open();
    w.type(box(w, "to"), "1");
    const label = w.document.querySelectorAll("[data-insp-input]").find((x: any) => x.value === "Word");
    w.type(label, "Other");
    expect(box(w, "to").value).toBe("1");
    await refused(w, higher);
    w.type(box(w, "to"), "15");
    expect(await w.save()).toBe("200");
    expect(w.stored().props.label).toBe("Other");
    expect(get(w.stored(), path)).toEqual({ ...range, to: 15 });
  }, 60_000);

  it(`${name}: the second condition of a group is held to the same`, async () => {
    const group = { match: "all", conditions: [{ when: "age", op: "gt", value: 5 }, range] }, w = await open(group);
    const second = w.one(`[data-${attr}-extra-row] [data-inspector-${attr}="to"]`);
    w.type(second, "1");
    expect(second.value).toBe("1");
    await refused(w, higher, group);
  }, 60_000);

  it(`${name}: a time of day may run over midnight`, async () => {
    const w = await open({ when: "dyn:l1:start", op: "range", from: 900, to: 2300 });
    w.type(box(w, "to"), "600");
    expect(said(w)).toBe("");
    expect(get(w.live(), path)).toEqual({ when: "dyn:l1:start", op: "range", from: 900, to: 600 });
  }, 60_000);

  it(`${name}: the old page stores as before`, async () => {
    const w = await open(range, true);
    expect(w.html).not.toContain("refuseUnfinishedRange");
    expect(w.html).not.toContain("collectWhole");
    w.type(box(w, "to"), "1");
    expect(await w.save()).toBe("200");
    expect(get(w.stored(), path)).toEqual({ ...range, to: 1 });
  }, 60_000);
}
