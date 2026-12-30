// Regression for the held rows measured by dyn-look-held-rows. Use the same
// Studio harness, catalogue fixtures, event paths and visitor CSS cascade.
import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { Script } from "node:vm";
import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { seed, SEC, FUNNEL } from "./helpers/dyn-look-s6-apply";
import { todayRenderer } from "./helpers/dyn-look-base";
import { env } from "./helpers/x06-a2-sqlite";
import { getThemeRecord, writeThemeRecords } from "../src/public/leadgen/designs/theme-store";
import { storedLookKinds } from "../src/admin/leadgen/look-panel/stored-kinds";
import { lookHeldControls, lookPanelKinds, lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { lookTabs } from "../src/admin/leadgen/look-panel/shell";
import { hereTabs } from "../src/admin/leadgen/looks-copy/here-panel";
import { partPanel } from "../src/admin/leadgen/looks-copy/part-panel";
import { lookCaptions } from "../src/admin/leadgen/inspector/part-captions";
import { parse } from "postcss";
import { fieldCss } from "../src/public/leadgen/dynamic/r6-p04/appearance";
import admin from "../src/admin/router";
import { parseDom, computedStyle, specIfMatches, type Rule } from "./helpers/leadgen-visible-paint";
import { declareElements } from "../src/public/leadgen/look/roles";
import { validateLook } from "../src/public/leadgen/look/index";
import { MAP_ROWS } from "../src/public/leadgen/look/map";
import { PART_ENTRIES } from "../src/public/leadgen/look/save";
import { inspectorLayoutScript } from "../src/admin/leadgen/inspector/layout";
import { draftAsStored } from "../src/admin/leadgen/sections-handlers";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";

type Obj = Record<string, any>;
const screens: Obj[] = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")).screens;
const entries = screens.map(s => String(s.entry)).filter(e => e.startsWith("part-") && e !== "part-defaults");
entries.push("part-older");
const kinds = lookPanelKinds();
const held = lookHeldControls(kinds.map(k => k.role));

function sample(entry: string): Obj {
  const section = screens.find(s => s.entry === entry)?.section;
  const old = section?.content_json.components[1];
  if (entry === "part-popup") return { ...section, display_mode: "popup" };
  if (entry === "part-exit-offer")
    return {
      rules: [{ id: "a", popup: SEC.a, shape: "sheet_card", trigger: { kind: "leave" }, where: [SEC.b], panel: "button_primary_bg" }],
    };
  if (entry === "part-highlight") {
    const part: Obj = makePart(entry, 1);
    return { ...part, props: { ...part.props, number: { num: 150 } } };
  }
  if (entry === "part-email") return { ...makePart(entry, 1), props: { label: "Email" } };
  if (entry === "part-text")
    return { ...makePart(entry, 1), props: { text: "100, then 300", role: "body", dyn: { motion: { count_up: true } } } };
  if (!old) return { type: "StepIndicator", question_id: "older" };
  let node: Obj;
  try {
    node = makePart(entry, 1);
  } catch {
    node = structuredClone(old);
  }
  // Enough answers to distinguish all five grid settings.
  if (["part-choice", "part-picture-answers", "part-multi-select"].includes(entry) && node.choices?.length) {
    while (node.choices.length < 5) {
      const value = "sample_" + node.choices.length;
      node.choices.push({ ...node.choices[0], label: value, value, analytics_id: value });
    }
  }
  return node;
}

function extendMini() {
  const p: any = MiniNode.prototype;
  Object.defineProperties(p, {
    data: { get() { return this.text; }, set(v: string) { this.text = v; } },
    label: { get() { return this.textContent; }, set(v: string) { this.textContent = v; } },
    selectedOptions: { get() { return this.options.filter((o: any) => o.selected); } },
    placeholder: { get() { return this.getAttribute("placeholder") || ""; }, set(v: string) { this.setAttribute("placeholder", v); } },
    dataset: { get(this: MiniNode) {
      return new Proxy({}, { get: (_, key: string) =>
        this.getAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase())) ?? undefined });
    } },
    parentElement: { get() { return this.parentNode; } },
    firstElementChild: { get() { return this.children[0] ?? null; } },
    nextElementSibling: { get() { const a = this.parentNode?.children ?? []; return a[a.indexOf(this) + 1] ?? null; } },
    previousElementSibling: { get() { const a = this.parentNode?.children ?? []; return a[a.indexOf(this) - 1] ?? null; } },
    nextSibling: { get() { const a = this.parentNode?.childNodes ?? []; return a[a.indexOf(this) + 1] ?? null; } },
    isConnected: { get() { return this.ownerDocument?.root.contains(this); } },
  });
  p.getClientRects = function (this: any) { return visible(this) ? [this.getBoundingClientRect()] : []; };
  p.getContext = () => ({ measureText: (word: string) => ({ width: 6 * word.length }) });
  p.add = function (this: any, n: any) { this.appendChild(n); };
  p.before = function (this: any, n: any) { this.parentNode.insertBefore(n, this); };
  p.prepend = function (this: any, n: any) { this.insertBefore(n, this.firstChild); };
  p.append = function (this: any, ...ns: any[]) {
    for (const n of ns) this.appendChild(typeof n === "string" ? this.ownerDocument.createTextNode(n) : n);
  };
  p.dispatchEvent = function (this: any, ev: any) { this.fire(ev.type); };
}

class Observer { observe() {} disconnect() {} }

// Like dyn-look-studio-drive, restrict only the catalogue entries. Execute the
// actual inspector and widget registrations, stopping before Studio first paint.
// renderSectionStudio sets the served script, so compile only after rendering.
const scripts = new Map<string, Script>();
function studioScript(source: string) {
  const previous = scripts.get(source);
  if (previous) return previous;
  const stop = source.indexOf("  // --- first paint");
  if (stop < 0) throw Error("Missing Studio first paint boundary");
  const boot = new Script(source.slice(0, stop) + `return {
    nodes: state.content.components, insp: inspectorApi,
    mount(qid) {
      selectComponent(qid);
      historyReset();
      inspectorApi.funnelContext = () => ({ public_id: "${FUNNEL}" });
      mountStudioModule("different-here");
      return inspectorApi.studio;
    }
  }; }());`);
  scripts.set(source, boot);
  return boot;
}
const layout = new Script(inspectorLayoutScript);

function studio(entry: string, roles: string[]) {
  const view = {
    public_id: SEC.a,
    section_name: "Example",
    status: "draft",
    activity: "",
    vertical: "",
    headline_text: "Example",
    subheadline_text: null,
    continue_mode: "button",
    address_validation_enabled: false,
    content: { components: [] },
  };
  const render = engine.renderInspectorV2;
  const spy = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => {
    const context = { ...ctx, storedLookKinds: roles };
    return render(context, { entries: [entry] });
  });
  let html: string;
  try {
    html = renderSectionStudio(
      view,
      { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0 },
      "",
      false,
      0,
      false,
      [],
      { live: false, sectionPublicId: view.public_id, quoteId: null }
    );
  } finally {
    spy.mockRestore();
  }
  const doc: any = miniDocument('<html><body data-builder-studio>' + html +
    '<script id="lg-section-data" type="application/json">' + JSON.stringify(view) + '</script></body></html>');
  doc.createComment = () => new MiniNode("#comment", 8, doc);
  doc.defaultView.Event = Event;
  let failPlan = false;
  const fetch = (path: string, init: RequestInit) => {
    if (path !== "/api/admin/leadgen/looks/plan") return new Promise<Response>(() => {});
    if (failPlan) return Promise.resolve(Response.json({}, { status: 503 }));
    return admin.request(path, init, ctx.env);
  };
  const api = studioScript(SECTION_STUDIO_SCRIPT).runInNewContext({
    Event,
    MutationObserver: Observer,
    document: doc,
    window: { location: { search: "?inspector=2" }, addEventListener() {}, fetch, Event, setTimeout, clearTimeout },
    URL,
    URLSearchParams,
    setTimeout() {},
    clearTimeout() {},
    fetch,
  });
  const panel = partPanel(doc, lookCaptions);
  const root = doc.querySelector('[data-insp-entry="' + entry + '"]');
  const wrapped: string[] = root
    .querySelectorAll("[data-insp-look-held][hidden]")
    .flatMap((w: any) => w.querySelectorAll("[data-insp-control]").map((f: any) => f.dataset.inspControl));
  let record: Obj;
  const select = (node: Obj) => {
    record = structuredClone(node);
    if (entry === "part-popup" || entry === "part-exit-offer") {
      api.insp.populate(entry, record, entry === "part-popup" ? { owner: "section" } : { owner: "quote-area:popups", row: 0 });
    } else {
      api.nodes[0] = record;
      api.insp.populate(entry, record, { owner: "part" });
    }
    if (panel.active() !== root) throw Error("cannot select " + entry);
  };
  const collect = (): Obj => structuredClone(api.insp.collect(record).record);
  const host = doc.createElement("fieldset");
  root.querySelector('[data-insp-tab="Style"]')?.prepend(host);
  const edits: Obj = {};
  function arrange(data: Obj, node: Obj) {
    panel.release();
    panel.shortcuts(root, data, node.look);
    const values = { ...data.values };
    for (const k of Object.keys(values))
      if (data.sources[k] && (data.sources[k].level ?? data.sources[k].from) !== "part") delete values[k];
    hereTabs(
      host,
      {
        role: data.role,
        model: data.model,
        view: { values, grey: data.grey, dots: Object.keys(values) },
        onRedraw: panel.sync,
        onChange(k, v) {
          edits[k] = v;
        },
      },
      lookTabs
    );
    panel.arrange(root, host, {
      ...data,
      values,
      partType: node.type,
      own: true,
      kind: entry === "part-text",
      oneStep: (f: any) => f(),
    });
  }
  function tidy() {
    const css = (n: any) => ({
      ...n.style,
      display:
        n.hidden ||
        n.matches(
          '[data-insp-control$="/animation/starts"],[data-insp-control$="/animation/extra-wait-before-it-starts"],[data-insp-off],[data-studio-blank],[data-studio-explanation],[data-insp-drawing]'
        )
          ? "none"
          : "block",
    });
    layout.runInNewContext({
      document: doc,
      Option: function (text: string, value: string) {
        const el = doc.createElement("option");
        el.textContent = text;
        el.value = value;
        return el;
      },
      window: { getComputedStyle: css },
      getComputedStyle: css,
      MutationObserver: Observer,
      ResizeObserver: Observer,
      Event,
      setTimeout() {},
      requestAnimationFrame() {},
    });
  }
  function mount(node: Obj) {
    host.remove();
    api.nodes.push(structuredClone(node));
    return api.mount(node.question_id);
  }
  return { collect, root, wrapped, select, arrange, edits, tidy, mount, fail(value = true) { failPlan = value; } };
}

const visible = (el: any) => {
  if (!el) return false;
  for (let p = el; p && !p.hasAttribute("data-insp-tab"); p = p.parentNode)
    if (
      p.hidden ||
      p.matches('[data-insp-control$="/animation/starts"],[data-insp-control$="/animation/extra-wait-before-it-starts"]') ||
      p.matches("[data-insp-empty],[data-insp-off],[data-studio-blank],[data-studio-explanation]")
    )
      return false;
  return !!el.closest("[data-insp-tab]");
};
const field = (root: any, id: string) => root.querySelector('[data-insp-control="' + id + '"]');

const db = seed();
const memory = new Map<string, string>();
const cache = {
  get: async (k: string, as: string) => (as === "json" ? JSON.parse(memory.get(k) ?? "null") : (memory.get(k) ?? null)),
  put: async (k: string, v: string) => {
    memory.set(k, v);
  },
} as unknown as KVNamespace;
const ctx = { env: { ...env(db), CACHE: cache } } as Parameters<typeof draftAsStored>[0];

async function plan(node: Obj, role: string, changes?: Obj) {
  const resp = await admin.request(
    "/api/admin/leadgen/looks/plan",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        scope: "part",
        targetId: SEC.a,
        part: { partType: node.type, partIndex: 0, questionId: node.question_id },
        funnelId: FUNNEL,
        role,
        changes,
        draft: { components: [node] },
      }),
    },
    ctx.env
  );
  if (!resp.ok) throw Error(await resp.text());
  return (await resp.json()) as Obj;
}

function funnel(looks: Obj) {
  db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=61").run(JSON.stringify({ engine: "dyn", looks }));
}

const theme = {
  id: "held",
  name: "Held",
  roles: {
    brand_primary: "#0F1F3D",
    accent: "#369FFF",
    page_bg: "#EDF4FB",
    card: "#FFFFFF",
    text: "#0F1F3D",
    success: "#4ADE80",
    error: "#E8604A",
  },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "large", button_size: "l", corners: "rounded" },
} as const;
function trigger(role: string, preferred?: string, scope: Scope = "funnel") {
  const keys = lookPanelRole(role, undefined, scope).tabs.flatMap(t => t.keys.map(k => k.key));
  const values: Obj = {
    "text.scale": 0.9,
    "text.size": 23,
    "text.weight": 800,
    "text.colour": "#A53162",
    "box.fill.colour": "#126397",
    "size.height": "71px",
    "size.min_height": 73,
    "size.width": "93px",
    "size.max_width": 211,
    "text.align": "right",
    "motion.in.type": "pop",
    "motion.loop.effect": "float",
    "box.corners.all": 17,
  };
  for (const key of [preferred, ...keys]) {
    if (!key) continue;
    for (const v of [values[key], 4, 1, 0, "accent", "upper", true]) {
      if (v !== undefined && !validateLook({ [role]: { [key]: v } }, scope).length) return { [key]: v };
    }
  }
  throw Error("no trigger " + role);
}

type Scope = "funnel" | "theme";
let savedTheme: Awaited<ReturnType<typeof getThemeRecord>>;
async function storeLooks(looks: Obj, scope: Scope) {
  if (scope === "theme") {
    await writeThemeRecords(cache, { held: { ...theme, looks } });
    db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=61").run(JSON.stringify({ theme_id: theme.id, engine: "dyn" }));
  } else funnel(looks);
  input.funnel.theme_json = (db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id=61").get() as Obj).theme_json;
  savedTheme = scope === "theme" ? await getThemeRecord(cache, theme.id) : null;
  return storedLookKinds(ctx.env.DB, cache, { quoteId: 61 });
}

function keyFor(id: string) {
  if (dead.has(id)) return target(id).key;
  const draws = MAP_ROWS.find(r => r.control === id)?.draws?.[0];
  if (draws) return draws;
  const tail = id.split("/").at(-1)!;
  if (/how-it-appears/.test(tail)) return "motion.in.type";
  if (/keeps-drawing/.test(tail)) return "motion.loop.effect";
  if (/(text|label|number|title|caption)-size|^exact-number-size/.test(tail)) return "text.size";
  if (tail === "underline-weight") return "box.border.width";
  if (/weight/.test(tail)) return "text.weight";
  if (/text-colour|^number-colour|^letters|^text$/.test(tail)) return "text.colour";
  if (/alignment|answer-text|text-in-the-box/.test(tail)) return "text.align";
  if (/corner/.test(tail)) return "box.corners.all";
  if (/height/.test(tail)) return "size.height";
  if (id === "part-picture/style/exact-width") return "size.max_width";
  if (/width/.test(tail)) return "size.width";
  if (/gap|space-between/.test(tail)) return "place.gap";
  if (/border/.test(tail)) return "box.border.width";
  return "box.fill.colour";
}

function opening(entry: string, node: Obj) {
  if (!(Object.values(PART_ENTRIES) as string[]).includes(entry)) return;
  const roles = declareElements(entry).map(e => e.role);
  const text = MAP_ROWS.find(r => r.entry === entry && r.role_by_node);
  if (text) return text.role_by_node![node.props?.role || "heading"] || text.role;
  const beside = ["field_label", "error_text", "pinned_bar", "answer_list", "chart_label", "slot"];
  if (entry === "part-slider" && !["from_to", "radial"].includes(node.props?.slider_type)) beside.push("input");
  return roles.find(r => !beside.includes(r)) ?? roles[0];
}
// Mirrors in inspector/layout dispatch to these same buttons. Use the
// underlying events in the mini DOM.
// Inventory calls this without a name to check for an active input only.
function choice(f: any, name?: string): (() => void) | undefined {
  const get = (sel: string): any[] => f.querySelectorAll(sel).filter((i: any) => visible(i) && !i.disabled);
  const fire = (input: any, value: string) => () => {
    input.value = value;
    if (input.tagName === "INPUT") input.fire("input");
    input.fire("change");
  };
  const type = f.dataset.inspType;
  if (type === "num") {
    const n = get("input")[0];
    return n && fire(n, name ?? n.value);
  }
  if (type === "toggle") {
    const n = get("input[type=checkbox]")[0];
    return n && (() => { n.checked = !n.checked; n.fire("change"); });
  }
  if (type !== "color") {
    const radios = get("input[type=radio]");
    if (radios.length) {
      const radio = radios.find(r => !name || r.value === name);
      return radio && (() => { radio.checked = true; radio.fire("change"); });
    }
    const buttons = get("button").filter(b => !b.matches("[data-choice-bar] button,[data-insp-help]"));
    if (buttons.length) {
      const button = buttons.find(b => !name || (b.dataset.inspOption || b.getAttribute("aria-label") || b.textContent.trim() || b.title) === name);
      return button && (() => button.click());
    }
  }
  const select = get("select")[0];
  if (select) for (const opt of select.options) {
    if (opt.disabled || (type === "color" && /own|custom|other|hex/i.test(opt.value))) continue;
    if (!name || opt.textContent === name) return fire(select, opt.value);
  }
  if (type === "color" && !name) {
    const hex = get("input[type=text]")[0];
    return hex && fire(hex, "#B51238");
  }
}

let visitor: Awaited<ReturnType<typeof todayRenderer>>;
let input: Awaited<ReturnType<typeof visitor.resolve>>;

function base(entry: string, node: Obj) {
  const content = entry === "part-popup" ? node.content_json : { components: [node] };
  db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=61").run(JSON.stringify(content));
  return db.prepare("SELECT * FROM leadgen_sections WHERE id=61").get() as Parameters<typeof draftAsStored>[1];
}

function page(node: Obj) {
  input.sections[0]!.section.content_json = JSON.stringify({ components: [node] });
  return visitor.page(input, savedTheme).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
}
// Use the published cascade. A change to an inline style under an important
// rule (in particular the answer button's font-size) does not change its paint.
// Resolve the zero-specificity card guard against the actual parent before matching the cascade.
const cardSelector = declareElements("part-choice").find(e => e.role === "answer_card" && e.selector.includes(":where("))!.selector;
const fixedCard = cardSelector.slice(cardSelector.indexOf(":where("));
const ordinaryCard = ":not(" + fixedCard + ")";
const sheets = new Map<string, Rule[]>();
function sheet(css: string, fixed = false) {
  const cacheKey = fixed ? "fixed:" + css : css;
  if (!sheets.has(cacheKey)) {
    const rules: Rule[] = [];
    for (const r of parse(css).nodes) {
      if (r.type !== "rule") continue;
      const decls = new Map<string, string>();
      r.walkDecls(d => {
        decls.set(d.prop, d.value + (d.important ? "!important" : ""));
      });
      rules.push({
        selectors: r.selectors.filter(s => !s.includes(fixedCard) || s.includes(ordinaryCard) !== fixed).map(s =>
          s.replaceAll(fixed ? fixedCard : ordinaryCard, "")
            .replace(/:where\(\.lg-field-boxed\):has\(\[data-lg-look=("[^"]+")\]\)/g, "[data-held-descendant=$1]")
            .replace(/:is\((\[data-lg-box-[a-z]+\]),[^)]*\)/g, "$1")
            .replace(/\.lg-field-boxed:has\(\.lg-input[^)]*q_check7_1[^)]*\)/g, ".lg-field-boxed")
            .replaceAll(":is([data-lg-choice],[data-lg-other-trigger],[data-lg-vslot])", "[data-lg-choice]")
            .replaceAll(":is(#lg-funnel-root,.lg-preview)", "#lg-funnel-root")
            .replace(/=([\w-]+)\]/g, '="$1"]')
        ),
        decls,
      });
    }
    if (sheets.size > 30) sheets.clear();
    sheets.set(cacheKey, rules);
  }
  return sheets.get(cacheKey)!;
}
const resolved: Record<string, string> = {
  "answer-text-size": "text.size",
  "box-text-size": "text.size",
  "box-text-weight": "text.weight",
  "label-size": "text.size",
  "label-weight": "text.weight",
  "exact-number-size": "text.size",
  "exact-box-height": "size.height",
  "exact-card-height": "size.height",
  "minimum-answer-height": "size.min_height",
  "exact-card-width": "size.width",
  "box-fill": "box.fill.colour",
  "box-corner-radius": "box.corners.all",
  corners: "box.corners.all",
  "exact-width": "size.max_width",
  "exact-height": "size.height",
};
const props: Record<string, string> = {
  "text.size": "font-size",
  "text.weight": "font-weight",
  "box.fill.colour": "background-color",
  "size.height": "height",
  "size.min_height": "min-height",
  "size.width": "width",
  "size.max_width": "max-width",
  "box.corners.all": "border-radius",
};

function target(id: string) {
  const role = MAP_ROWS.find(r => r.control === id)!.role;
  const key = resolved[id.split("/").at(-1)!]!;
  const selectors = declareElements(id.split("/")[0]!)
    .filter(x => x.role === role)
    .map(x => x.selector.replace(ordinaryCard, ""));
  return { role, key, selectors };
}

function drawing(entry: string, id: string, html: string) {
  if (id.endsWith("/answers-per-row")) return html.match(/--lg-cols:\s*(\d+)/)?.[1] ?? "default";
  if (id.endsWith("/circle-size")) {
    if (!html.includes("width:var(--lg-circle-size)!important")) return "default";
    return html.match(/--lg-circle-size:\s*([.\d]+px)/)?.[1] ?? "default";
  }
  const t = target(id);
  const els = parseDom(html);
  const el = els.find(e => t.selectors.some(s => specIfMatches(s, e, els)));
  if (!el) throw Error("No visitor element for " + id);
  // Resolve the published field-label sibling selectors on the actual input.
  // The paint helper understands attribute selectors but not :where/:has.
  // :where contributes zero specificity, :has here contributes one attribute.
  for (const e of els) {
    if (e.parent === null) continue;
    const parent = els[e.parent]!;
    if (!parent.classes.has("lg-field-boxed")) continue;
    const marker = e.attrs.get("data-lg-look");
    if (marker) parent.attrs.set("data-held-descendant", marker);
  }
  const parent = el.parent === null ? undefined : els[el.parent]?.attrs;
  const fixed = parent?.get("data-l2-look") === "picture_right" ||
    (parent?.has("data-r6-answer-look") && parent.get("data-r6-answer-look") !== "tall_cards");
  const rules = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].flatMap(m => sheet(m[1]!, fixed));
  if (entry === "part-dropdown") rules.unshift(...sheet(fieldCss));
  const style = computedStyle(rules, el, els);
  let value = style.get(props[t.key]!)?.value ?? "inherit";
  const varName = value.match(/^var\((--[\w-]+)/)?.[1];
  if (varName)
    for (let p: any = el; p; p = els[p.parent])
      if (p.inline.has(varName)) {
        value = p.inline.get(varName);
        break;
      }
  if (id === "part-picture/style/exact-width") {
    const width = style.get("width")?.value ?? "inherit";
    value = width + " / max " + value;
  }
  return t.key === "box.fill.colour" && value === "inherit" ? (style.get("background")?.value ?? value) : value;
}

async function twin(s: Studio, id: string, node: Obj, entry: string) {
  const t = target(id);
  s.select(node);
  const data = await plan(node, t.role);
  s.arrange(data, node);
  const look = s.root.querySelector('[data-look-key="' + t.key + '"]') ?? s.root.querySelector('[data-look-editing~="' + t.key + '"]');
  const label = look?.querySelector("[data-part-caption]")?.textContent || t.key;
  const before = drawing(entry, id, page(node));
  expect(visible(look), label).toBe(true);
  // section-view hides the look input when an original shortcut supplies
  // the value. Its :has selector still matches inside a hidden wrapper.
  if (!look.querySelector("[data-here-dot]") && !look.dataset.lookEditing?.includes("@desktop"))
    expect.soft(!!look.querySelector('[data-part-shortcut="original"]:not([hidden])'), id + " hides its twin").toBe(false);
  let pick = look
    .querySelectorAll("input[type=number],select,input[type=text]")
    .find((n: any) => visible(n) && !n.closest("[data-insp-control]") && !n.disabled);
  expect(pick, label).toBeDefined();
  const edits: Record<string, string> = {
    "text.weight": "600", "text.size": "27", "size.width": "137", "size.height": "89",
    "size.min_height": "91", "box.fill.colour": "accent", "box.corners.all": "11",
  };
  const value = edits[t.key]!;
  for (const k in s.edits) delete s.edits[k];
  if (pick.tagName === "SELECT" && pick.options.some((x: any) => x.textContent === "px")) {
    pick.value = pick.options.find((x: any) => x.textContent === "px").value;
    pick.fire("change");
    pick = look.querySelectorAll("input[type=number]").find((n: any) => visible(n) && !n.closest("[data-insp-control]")) ?? pick;
  }
  if (pick.tagName === "SELECT") {
    const opt = pick.options.find((x: any) => x.value === value || x.textContent === value || /semi.bold/i.test(x.textContent));
    expect(opt, label).toBeDefined();
    pick.value = opt.value;
  } else pick.value = value;
  pick.fire("change");
  expect(Object.hasOwn(s.edits, t.key), label).toBe(true);
  const response = await plan(node, t.role, s.edits);
  const after = response.requests?.[0]?.body.content_json.components[0];
  expect(after, label).toBeDefined();

  expect(after, label).not.toEqual(node);
  const painted = drawing(entry, id, page(after));
  expect(painted, label).not.toBe(before);
  expect(painted, label).toContain(value);
}

// Captured before the repair on 38babae73 after opening the default role
// and running inspectorLayoutScript. Every other wrapped control was visible.
const previouslyHidden: Record<string, string[]> = {
  "part-button": ["style/side-inset-when-pinned", "style/bottom-inset-when-pinned", "style/maximum-pinned-width", "style/white-fade-behind-the-button", "animation/how-it-appears", "animation/starts", "animation/keeps-drawing-attention", "animation/pulse-period"],
  "part-choice": ["style/answer-height", "animation/starts"],
  "part-picture-answers": ["style/more-style/alignment", "style/more-style/height", "animation/starts"],
  "part-multi-select": ["style/circle-size", "style/circle-side", "style/more-style/alignment", "style/more-style/height", "animation/starts"],
  "part-yes-no": ["animation/starts"],
  "part-dropdown": ["style/box-height", "animation/how-it-appears", "animation/starts", "animation/extra-wait-before-it-starts", "animation/keeps-drawing-attention"],
  "part-slider": ["animation/starts", "animation/extra-wait-before-it-starts"],
  "part-headline": ["animation/how-it-appears", "animation/extra-wait-before-it-starts"],
  "part-text": ["style/size", "style/exact-size", "style/weight", "style/font", "style/box-colour", "style/box-strength", "style/box-width", "animation/how-it-appears", "animation/starts", "animation/keeps-drawing-attention"],
  "part-picture": ["style/column-side-space", "style/alignment", "style/more-placement/height", "style/more-placement/pull-up-over-the-part-above", "animation/how-it-appears", "animation/keeps-drawing-attention"],
  "part-beforeafter": ["style/column-side-space", "style/more-placement/pull-up-over-the-part-above", "animation/how-it-appears", "animation/keeps-drawing-attention"],
  "part-divider": ["style/more-placement/pull-up-over-the-part-above", "animation/how-it-appears", "animation/extra-wait-before-it-starts", "animation/keeps-drawing-attention"],
  "part-card": ["style/text-colour-on-the-card"],
  "part-group": ["style/on-phones", "style/card-colour", "style/strength", "style/text-colour-on-the-card", "animation/how-it-appears", "animation/gap-between-them", "animation/keeps-drawing-attention"],
  "part-columns": ["animation/extra-wait-before-it-starts"],
  "part-grid": ["animation/extra-wait-before-it-starts", "animation/gap-between-them"],
  "part-slides": ["style/tab-track-colour", "style/tab-track-border", "animation/extra-wait-before-it-starts", "animation/time-for-one-full-round-continuous-scroll", "animation/fade-rise", "animation/slide-change-takes"],
  "part-foldout": ["animation/how-it-appears", "animation/extra-wait-before-it-starts", "animation/keeps-drawing-attention"],
  "part-sticky": ["animation/how-it-appears", "animation/keeps-drawing-attention"],
  "part-in-page-progress": ["animation/extra-wait-before-it-starts"],
  "part-scratch": ["animation/starts", "animation/extra-wait-before-it-starts"],
  "part-story": ["animation/extra-wait-before-it-starts"],
  "part-popup": ["style/panel-colour"],
  "part-exit-offer": ["style/more-placement/width-in-its-row", "style/more-placement/fine-tune-position-up-to-48-px-each-way", "style/more-placement/space-above-and-below-overrides-the-section-gap", "animation/new-price", "animation/how-it-leaves"],
  "part-checkout": ["animation/starts", "animation/extra-wait-before-it-starts"],
};

const grids = ["choice", "picture-answers", "multi-select"];
const rows = (part: string, ...names: string[]) => names.map(name => "part-" + part + "/style/" + name);
const dead = new Set([
  ...grids.flatMap(part => rows(part, "exact-card-width", "exact-card-height", "minimum-answer-height")),
  ...rows("yes-no", "exact-card-width"),
  ...rows("choice", "answer-text-size"),
  ...rows("dropdown", "box-fill", "box-text-size", "box-text-weight", "corners"),
  ...rows("email", "exact-box-height", "label-size", "label-weight"),
  ...rows("free-text", "box-fill", "box-corner-radius"),
  ...rows("highlight", "exact-number-size"),
]);
const pictureHeight = "part-picture/style/exact-height";
const works = new Set([
  ...grids.flatMap(part => rows(part, "answers-per-row")),
  ...rows("choice", "circle-size"),
  ...rows("picture", "exact-width"),
]);
// The apparent twins for these two set height instead of min-height.
const noTwin = new Set(["picture-answers", "multi-select"].flatMap(part => rows(part, "minimum-answer-height")));

beforeAll(async () => {
  extendMini();
  funnel({});
  visitor = await todayRenderer();
  input = await visitor.resolve(
    ctx.env.DB,
    { site_id: "offline", settings_overrides_json: null, quote_id: 61 },
    db.prepare("SELECT * FROM leadgen_funnels WHERE id=61").get(),
    db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id=61").get()
  );
}, 15000);
afterAll(() => db.close());

async function open(entry: string, node: Obj, roles: string[]) {
  const s = studio(entry, roles);
  s.select(node);
  const role = opening(entry, node);
  if (role) s.arrange(await plan(node, role), node);
  s.tidy();
  return s;
}

it.each(["funnel", "theme"] as const)(
  "compares every other %s wrapper with 38babae73",
  async scope => {
    const looks = Object.fromEntries(kinds.map(({ role }) => [role, trigger(role, undefined, scope)]));
    const roles = await storeLooks(looks, scope);
    const context = { quoteId: 61, sectionPublicId: SEC.a, storedLookKinds: roles, live: false };
    const dom = miniDocument(engine.renderInspectorV2(context, { entries }));
    const others: string[] = [],
      hidden: string[] = [],
      restored: string[] = [],
      wrapped: string[] = [];
    let unclassified = 0,
      commands = 0,
      inactive = 0;
    for (const entry of entries) {
      const root = dom.querySelector('[data-insp-entry="' + entry + '"]')!;
      const ids = root
        .querySelectorAll("[data-insp-look-held][hidden] [data-insp-control]")
        .map(f => f.getAttribute("data-insp-control")!);
      if (!ids.length) continue;
      const node = sample(entry);
      base(entry, node);
      const focus = Object.fromEntries(
        ids.map(id => {
          const role = held.get(id)!.role;
          return [role, trigger(role, keyFor(id), scope)];
        })
      );
      await storeLooks(focus, scope);
      const s = await open(entry, node, roles);
      expect(s.wrapped).toEqual(ids);
      wrapped.push(...ids);
      for (const id of ids) {
        const f = field(s.root, id);
        expect(f, id).toBeTruthy();
        if (dead.has(id)) {
          if (visible(f)) restored.push(id);
          continue;
        }
        others.push(id);
        if (!visible(f)) hidden.push(id);
        else if (!choice(f)) inactive++;
        else if (id.endsWith("look-for-the-whole-funnel")) commands++;
        else if (!works.has(id) && id !== pictureHeight) unclassified++;
      }
    }
    const expected = Object.entries(previouslyHidden).flatMap(([entry, tails]) => tails.map(tail => entry + "/" + tail));
    expect(hidden.sort()).toEqual(expected.sort());
    expect(others).toHaveLength(360);
    // Also pin the set of IDs so replacing one visible row with another fails.
    const ids = wrapped.sort().join("\n") + "\n";
    expect(createHash("sha256").update(ids).digest("hex")).toBe("c93e5038c1bfe64b7f013594ae2a76dbdf77acd10e25457370c1a749f6744bda");
    expect([unclassified, commands, inactive]).toEqual([236, 16, 16]);
    console.log(
      scope,
      others.length,
      "other wrapped rows unchanged,",
      unclassified,
      "not classified,",
      commands,
      "commands,",
      inactive,
      "without active input"
    );
    expect(restored).toEqual([]);
  },
  45000
);

it("uses inheritedKeys only to hide the panel row, leaving Save and the full visitor page byte-identical", async () => {
  const entry = "part-choice";
  const node = sample(entry);
  const roles = await storeLooks({ answer_text: { "text.size": 23 } }, "funnel");
  const row = base(entry, node);
  const reply = await plan(node, "answer_card");
  expect(reply.inheritedKeys).toContain("answer_text:text.size");
  const without = structuredClone(reply);
  delete without.inheritedKeys;

  async function save(data: Obj, shown: boolean) {
    const s = studio(entry, roles);
    s.select(node);
    s.arrange(data, node);
    s.tidy();
    const original = field(s.root, "part-choice/style/answer-text-size");
    expect(original).toBeTruthy();
    expect(visible(original)).toBe(shown);
    // Make the same unrelated edit in both panels before collecting the draft.
    choice(field(s.root, "part-choice/style/answers-per-row"), "1")!();
    const draft = s.collect();
    const stored = await draftAsStored(ctx, row, { components: [draft] });
    expect(stored).toMatchObject({ components: [{ look: { answer_list: { "place.columns": 1 } } }] });
    const bytes = JSON.stringify(stored);
    input.sections[0]!.section.content_json = bytes;
    return { bytes, html: visitor.page(input, savedTheme) };
  }

  const before = await save(without, true);
  const after = await save(reply, false);
  expect(after.bytes).toBe(before.bytes);
  expect(after.html).toBe(before.html);
  expect(after.bytes).not.toContain("inheritedKeys");
  expect(after.html).not.toContain("inheritedKeys");
});

it("limits inheritedKeys to the plan writer and the part panel reader", () => {
  const src = new URL("../src/", import.meta.url);
  const readers: string[] = [];
  for (const path of readdirSync(src, { recursive: true, encoding: "utf8" })) {
    if (!/\.[cm]?[jt]sx?$/.test(path)) continue;
    const source = readFileSync(new URL(path, src), "utf8");
    const code = path === "admin/leadgen/look-panel/plan-route.ts"
      ? source.replace(/reply\["inheritedKeys"\]\s*=(?!=)/, "")
      : source;
    if (/\binheritedKeys\b/.test(code)) readers.push(path);
  }
  expect(readers).toEqual(["admin/leadgen/looks-copy/part-panel.ts"]);
});

type Studio = ReturnType<typeof studio>;
// A changed draft or changed markup alone is insufficient. Read the winning
// property on the visitor element after the normal save conversion.
async function press(s: Studio, id: string, node: Obj, row: Parameters<typeof draftAsStored>[1]) {
  const entry = id.split("/")[0]!;
  const before = drawing(entry, id, page(node));
  // Use Large for the answer text. Small would match its held scale.
  s.select(node);
  const edit: Record<string, string> = {
    "answer-text-size": "Large",
    "box-fill": "Brand primary",
    "box-text-weight": "Regular",
    "label-weight": "Regular",
    corners: "Square",
    "answers-per-row": "1",
    "box-corner-radius": "2",
  };
  const suffix = id.split("/").at(-1)!;
  const name = edit[suffix] ?? (suffix.endsWith("height") ? "57" : suffix.endsWith("width") ? "92" : "17");
  const action = choice(field(s.root, id), name);
  if (!action) throw Error("No active edit for " + id);
  action();
  const draft = s.collect();
  const result = await draftAsStored(ctx, row, { components: [draft] });
  const stored = (result.components as Obj[])[0]!;
  expect(draft, id).not.toEqual(node);
  expect(stored, id).not.toEqual(node);
  const after = drawing(entry, id, page(stored));
  expect.soft(after, id + " stored " + name + " without changing visitor drawing").not.toBe(before);
  if (works.has(id)) expect(after).toMatch(new RegExp("^" + name + "(?:px|$)"));
  return stored;
}

it.each([...dead, ...works, pictureHeight])(
  "%s under a funnel look, a saved theme and neither",
  async id => {
    const entry = id.split("/")[0]!,
      node = sample(entry);
    const row = base(entry, node);
    const { role } = target(id);
    const looks = { [role]: trigger(role, keyFor(id)) };
    if (dead.has(id)) expect(Object.keys(looks[role]!)).toEqual([keyFor(id)]);
    const original = await open(entry, node, await storeLooks({}, "funnel"));
    expect(visible(field(original.root, id)), id).toBe(true);
    const stored = await press(original, id, node, row);
    for (const scope of ["funnel", "theme"] as const) {
      const s = await open(entry, node, await storeLooks(looks, scope));
      expect(field(s.root, id), id).toBeTruthy();
      const shown = visible(field(s.root, id));
      expect.soft(shown, scope + " " + id).toBe(!dead.has(id));
      // Picture height remains a focus target even when the look overrides its pixels.
      if (shown && id !== pictureHeight) await press(s, id, node, row);
      if (works.has(id)) continue;
      s.select(stored);
      expect(s.collect(), id + " retained its original value").toEqual(stored);
      expect.soft(visible(field(s.root, id)), scope + " populated " + id).toBe(!dead.has(id));
      if (!noTwin.has(id)) await twin(s, id, scope === "theme" ? stored : node, entry);
      expect.soft(visible(field(s.root, id)), scope + " " + id + " after role change").toBe(!dead.has(id));
    }
  },
  10000
);

// Drive the merged Studio, including its real Different here menu and history.
// Only the failed plan response is synthetic. Successful reads use the local router.
async function ready(root: any, role?: string) {
  return vi.waitFor(() => {
    const picker = root.querySelector("[data-here-role]");
    expect(picker?.disabled).toBe(false);
    expect(root.querySelector("[data-look-status]")?.textContent).not.toBe("Look unavailable");
    if (role) expect(picker.value).toBe(role);
    expect(root.querySelector("[data-look-key]")).toBeTruthy();
    return picker;
  }, { interval: 5, timeout: 2000 });
}

const otherRole: Record<string, string> = {
  answer_card: "answer_text", answer_text: "answer_card", input: "field_label", field_label: "input", big_number: "slot",
};

const originalValues: Record<string, string | number> = {
  "exact-card-width": 153, "exact-card-height": 101, "minimum-answer-height": 103, "answer-text-size": "s",
  "box-fill": "own_f12345", "box-text-size": 17, "box-text-weight": 400, corners: "sharp",
  "exact-box-height": 101, "label-size": 17, "label-weight": 400, "box-corner-radius": 7, "exact-number-size": 42,
};

it.each([...dead])("%s hides only for the matching element and key", async id => {
  const entry = id.split("/")[0]!;
  const { role, key } = target(id);
  const other = otherRole[role]!;
  const match = { [role]: trigger(role, key) };
  const different = trigger(role, "text.colour");
  expect(different).not.toHaveProperty([key]);
  const node = sample(entry);
  const path = MAP_ROWS.find(row => row.control === id)!.binding.path.split(".");
  const prop = path.pop()!;
  const parent = path.reduce<Obj>((obj, name) => obj[name] ??= {}, node);
  parent[prop] = originalValues[id.split("/").at(-1)!];
  base(entry, node);
  for (const [name, inherited, own, shown] of [
    ["no look", {}, undefined, true],
    ["other element", { [other]: trigger(other, key) }, undefined, true],
    ["other key", { [role]: different }, undefined, true],
    ["draft", {}, match, false],
  ] as const) {
    const s = studio(entry, await storeLooks(inherited, "funnel"));
    s.mount({ ...node, look: own });
    const picker = await ready(s.root);
    const original = field(s.root, id);
    expect(original, id).toBeTruthy();
    if (shown) expect(original.dataset.partShortcut, name).not.toBe("empty");
    expect.soft(visible(original), name + " on opening").toBe(shown);
    if (picker.value !== role) {
      picker.value = role;
      picker.fire("change");
      await ready(s.root, role);
      expect(field(s.root, id) === original).toBe(true);
      expect.soft(visible(original), name + " on " + role).toBe(shown);
    }
  }
}, 15000);

const affected = [...new Set([...dead].map(id => id.split("/")[0]!))];
it.each(affected)("%s keeps original rows across role changes, part selection, Undo and a failed plan", async entry => {
  const ids = [...dead].filter(id => id.startsWith(entry + "/"));
  const node = sample(entry);
  base(entry, node);
  const looks: Obj = {};
  for (const id of ids) {
    const { role } = target(id);
    Object.assign(looks[role] ??= {}, trigger(role, keyFor(id)));
  }
  for (const masked of [true, false]) {
    const s = studio(entry, await storeLooks(masked ? looks : {}, "funnel"));
    const page = s.mount(node);
    const picker = await ready(s.root);
    const first = picker.value;
    const roles = Array.from<any, string>(picker.options, option => option.value);
    expect(new Set(roles)).toEqual(new Set(declareElements(entry).map(element => element.role)));
    const others = roles.filter(role => role !== first);
    const away = others.includes("field_label") ? "field_label" : others[0];
    const check = (step: string, hidden = masked) => {
      for (const id of ids) {
        const original = field(s.root, id);
        expect(original, id).toBeTruthy();
        if (hidden) expect(original.hasAttribute("data-part-shortcut"), id).toBe(false);
        expect.soft(visible(original), id + " " + step + (hidden ? " held" : " unheld")).toBe(!hidden);
      }
    };
    const pick = async (role: string) => {
      picker.value = role;
      picker.fire("change");
      await ready(s.root, role);
      check(role);
    };
    check("opening");
    if (away) {
      await pick(away);
      await pick(first);
      // Visit the remaining roles and leave the picker away from its opening role.
      for (const role of others) if (role !== away) await pick(role);
      if (others.length === 1) await pick(away);
    }
    const copy = page.duplicate(node.question_id);
    expect(copy.question_id).not.toBe(node.question_id);
    expect(page.selected().question_id).toBe(copy.question_id);
    await ready(s.root);
    check("duplicate");
    page.select(node.question_id);
    expect(page.selected().question_id).toBe(node.question_id);
    await ready(s.root);
    check("back");
    expect(page.undo()).toBe(true);
    const current = await ready(s.root);
    check("Undo");
    if (away) {
      current.value = away;
      current.fire("change");
      await ready(s.root, away);
      check(away);
    }
    s.fail();
    current.value = first;
    current.fire("change");
    await vi.waitFor(() => expect(s.root.querySelector("[data-look-status]")?.textContent).toBe("Look unavailable"), { interval: 5 });
    check("failed plan retains the last successful mask");
    await storeLooks(masked ? {} : looks, "funnel");
    s.fail(false);
    current.value = away ?? first;
    current.fire("change");
    await ready(s.root, current.value);
    check("next successful plan replaces the mask", !masked);
  }
}, 15000);

it("Picture Height Custom focuses a visible Exact height under a held key", async () => {
  const entry = "part-picture", node = sample(entry);
  base(entry, node);
  const { role } = target(pictureHeight);
  const s = studio(entry, await storeLooks({ [role]: trigger(role, keyFor(pictureHeight)) }, "funnel"));
  expect(field(s.root, pictureHeight)).toBeTruthy();
  s.mount(node);
  await ready(s.root);
  s.root.querySelector('[data-insp-tab-btn="Style"]').click();
  const custom = field(s.root, "part-picture/style/height").querySelector('[data-insp-option="Custom (drag the edge)"]');
  expect(visible(custom)).toBe(true);
  custom.click();
  const input = field(s.root, pictureHeight).querySelector('input[aria-label="Exact height"]');
  expect(input).toBeTruthy();
  expect(s.root.ownerDocument.activeElement === input).toBe(true);
  expect(visible(input)).toBe(true);
  expect(input.closest("[hidden]") === null).toBe(true);
});
