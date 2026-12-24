import { recordedPage } from "./helpers/recorded-page";
import { createHash } from "node:crypto";
import { parse } from "postcss";
import { afterEach, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import type { LookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { MARGIN_SPACING } from "../src/public/leadgen/look/reader";
import { saveLooks } from "../src/public/leadgen/look/save";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { popupLookCss } from "../src/public/leadgen/dynamic/r6-p09/model";
import { toastStyle } from "../src/public/leadgen/dynamic/r6-p11/toast-model";
import type { AccountSettings } from "../src/public/leadgen/dynamic/r6-p14/settings";
import { registrationParts } from "../src/public/leadgen/dynamic/r6-p14/form";
import { partLookEdits, partReadBack, writePartEdits } from "../src/public/leadgen/look/write-through";
import { todayRenderer, type Renderer } from "./helpers/dyn-look-base";
import { makePart as newPart } from "./helpers/dyn-look-check7-inputs";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";
import { env } from "./helpers/x06-a2-sqlite";

// Client modules are built under the DOM tsconfig. Use only their small hook surface here.
const { placeHooks } = await vi.importActual<{
  placeHooks: { decorateSection(config: object, root: MiniNode): void };
}>("../src/public/leadgen/dynamic/l3/client/place");
const { drawAccount } = await vi.importActual<{
  drawAccount(root: MiniNode, parts: NonNullable<ReturnType<typeof registrationParts>>,
    settings: AccountSettings, css: string, preview: boolean): () => void;
}>("../src/public/leadgen/dynamic/r6-p14/client/presentation");

const rows = MAP_ROWS.filter(r => r.control.endsWith("/space-above-and-below-overrides-the-section-gap"));
const parts = rows.filter(r => r.binding.path === "props.dyn.spacing.space_above_below");
const steps = ["none", "xs", "s", "m", "l", "xl"] as const;
const sizes = [0, "xs", "sm", "md", "lg", "xl"] as const;
const pair = (size: string | number) => ({ "place.above": size, "place.below": size });
const theme = {
  scales: { spacing: "roomy" }, id: "sample", name: "Sample",
  roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16, size: "l" },
  controls: { field_height: "large", button_size: "s", corners: "pill" },
};

/** A new part, with a chosen picture where it shows one: a visitor's page draws nothing for an empty one (O28), so it has no space either. */
function makePart(...args: Parameters<typeof newPart>): ReturnType<typeof newPart> {
  const part = newPart(...args);
  return part.type === "ImageBlock" ? { ...part, props: { ...(part.props as object), logoMediaId: "sample.webp" } } : part;
}

let visitor: Renderer, input: Parameters<Renderer["page"]>[0];
beforeAll(async () => {
  const db = seed();
  try {
    await markNewerEngine(db, FUNNEL);
    db.prepare("UPDATE leadgen_sections SET subheadline_text = 'Example' WHERE public_id = ?").run(SEC.a);
    visitor = await todayRenderer();
    const funnel = db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL);
    const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = 61").get();
    input = await visitor.resolve(env(db).DB, { site_id: "offline", settings_overrides_json: null, quote_id: 61 }, funnel, variant);
  } finally { db.close(); }
});

function page(components: unknown[], custom = false) {
  input.sections[0]!.section.content_json = JSON.stringify({ components });
  const themed = { ...input, funnel: { ...input.funnel, theme_json: JSON.stringify({ theme_id: theme.id }) } };
  return custom ? visitor.page(themed, theme) : visitor.page(input, null);
}

afterEach(() => vi.unstubAllGlobals());

function old(part: Record<string, unknown>, value: string) {
  const props = part.props as { dyn?: object };
  return { ...part, props: { ...props, dyn: { ...props?.dyn, spacing: { space_above_below: value } } } };
}

function pick(row: MapRow, part: object, value: string) {
  const saved = writePartEdits({ components: [part] }, [{ row, nodePath: [0], value }], [row]);
  return (saved.components as { look?: unknown }[])[0]!;
}

// Supply just the DOM surface used by the actual placement client. Capture its final
// important declarations, including the facing edges of labels, helpers and neighbours.
function prepare(root: MiniNode) {
  const nodes = [root, ...root.all()];
  for (const el of nodes) {
    const siblings = el.parentNode?.children ?? [];
    const i = siblings.indexOf(el);
    const values: Record<string, string> = {};
    const priorities: Record<string, string> = {};
    const style = {
      getPropertyValue: (k: string) => values[k] ?? "",
      getPropertyPriority: (k: string) => priorities[k] ?? "",
      removeProperty(k: string) { delete values[k]; delete priorities[k]; },
      setProperty(k: string, v: string, p: string) { values[k] = v; priorities[k] = p; },
    };
    Object.assign(el, {
      compareDocumentPosition: (other: MiniNode) => nodes.indexOf(other) > nodes.indexOf(el) ? 4 : 2,
      parentElement: el === root ? null : el.parentNode,
      previousElementSibling: siblings[i - 1], nextElementSibling: siblings[i + 1],
      matches: (selector: string) => selector.split(",").some(s => el.closest(s) === el),
      getClientRects: () => el.hidden ? [] : [el.getBoundingClientRect()],
      style,
    });
    const inline = el.getAttribute("style");
    if (inline) parse("a{" + inline + "}").walkDecls(d => {
      style.setProperty(d.prop, d.value, d.important ? "important" : "");
    });
  }
  return nodes as (MiniNode & { style: { getPropertyValue(k: string): string; getPropertyPriority(k: string): string } })[];
}

const layouts = new Map<string, Record<string, string>>();
function rowLayout(css: string, width: number) {
  const key = width + css;
  if (!layouts.has(key)) {
    const result: Record<string, string> = { flexDirection: "row", flexWrap: "nowrap" };
    parse(css).walkRules(rule => {
      if (!rule.selector.endsWith(" .lg-el-row")) return;
      for (let at = rule.parent; at?.type === "atrule"; at = at.parent) {
        for (const [, bound, px] of at.params.matchAll(/(min|max)-width:\s*([\d.]+)px/g)) {
          if (bound === "max" ? width > Number(px) : width < Number(px)) return;
        }
      }
      rule.walkDecls(d => {
        if (d.prop === "display") result.display = d.value;
        if (d.prop === "flex-direction") result.flexDirection = d.value;
        if (d.prop === "gap" || d.prop === "row-gap") result.rowGap = d.value;
      });
    });
    layouts.set(key, result);
  }
  return layouts.get(key)!;
}

function measure(html: string, shared: boolean) {
  const section = html.match(/<section data-lg-section [\s\S]*?<\/section>/)?.[0];
  if (!section) throw new Error("Missing visitor section");
  const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]!).find(s => s.includes(" .lg-el-row{"))!;
  const scripts = [...html.matchAll(/<script src="\/lg\/runtime\/dyn\/([^"]+)"/g)].map(m => m[1]);
  if (section.includes(" data-lg-part-space=")) expect(scripts).toContain(LG_DYN_PACKS["l3-place"]!.file);
  const edges = [390, 1280].map(width => {
    const root = parseHtml(section).querySelector("section")!;
    const nodes = prepare(root);
    const row = rowLayout(css, width);
    expect(!!root.querySelector(".lg-el-row")).toBe(shared);
    if (shared) expect(row.flexDirection).toBe(width === 390 ? "column" : "row");
    vi.stubGlobal("window", {
      addEventListener() {},
      getComputedStyle: (el: MiniNode) => el.classList.contains("lg-el-row") ? row : { display: "block" },
    });
    placeHooks.decorateSection({}, nodes[0]!);
    return nodes.flatMap((node, i) => ["margin-top", "margin-bottom", "row-gap"].flatMap(property => {
      if (node.style.getPropertyPriority(property) !== "important") return [];
      const value = node.style.getPropertyValue(property).replace(/var\((--lg-space-\w+)\)/g, (_, token) => {
        const size = css.split(token + ":")[1]?.split(/[;}]/)[0];
        if (!size) throw new Error("Missing theme step " + token);
        return size;
      });
      return [[i, property, value]];
    }));
  });
  return { section, edges };
}

it("accounts for all controls and preserves the unconfigured visitor document", () => {
  expect(rows).toHaveLength(59);
  expect(parts).toHaveLength(55);
  expect(parts.filter(r => !r.kind).map(r => r.entry).sort()).toEqual(["part-columns", "part-grid", "part-group"]);
  expect(rows.filter(r => !parts.includes(r)).map(r => [r.entry, r.look]).sort()).toEqual([
    ["part-answer-toast", []], ["part-create-account", []], ["part-exit-offer", []], ["part-popup", []],
  ]);
  const html = recordedPage(page([makePart("part-text", 1)]));
  expect(createHash("sha256").update(html).digest("hex")).toBe("09c65a8dbe689f57f6aaea9e3c08e4fa886bf8495c68903aeea9eb26e93973ce");
});

function withMotionOff(part: Record<string, unknown>) {
  const props = part.props as { dyn?: object };
  return { ...part, props: { ...props, dyn: { ...props?.dyn, motion: { enter: "none" } } } };
}

for (const row of parts) it(row.entry + " · lone and shared at 390 and 1280", () => {
  const bare = makePart(row.entry, 1);
  // Two carried mappings are on layout containers. Keep those layouts in the
  // public config so the placement client is actually served (registry.ts:358).
  const carriedLayout = row.entry === "part-card" || row.entry === "part-contact";
  const part = carriedLayout ? withMotionOff(bare) : bare;
  const next = { ...makePart("part-text", 2), layout: { row: "pair" } };
  for (const shared of [false, true]) {
    const draw = (node: object) => measure(page(shared ? [{ ...node, layout: next.layout }, next] : [node], shared), shared);
    for (const [index, step] of steps.entries()) {
      const prior = draw(old(part, step));
      if (carriedLayout) expect(draw(old(bare, step)).section).toContain(" data-lg-part-space=");
      const label = JSON.stringify({ shared, step });
      const length = index ? "var(--lg-space-" + sizes[index] + ")" : "0px";
      expect(prior.section, label).toContain("margin-block:" + length + "!important");
      expect(prior.edges.every(edges => edges.length >= 2), label).toBe(true);
      if (!row.kind) {
        // The inspector still saves the actual legacy draft on flattened layouts.
        const draft = { components: [old(part, step)] };
        const edits = partLookEdits({ components: [part] }, draft, MAP_ROWS, true);
        expect(edits).toEqual([]);
        expect(draw((writePartEdits(draft, edits).components as object[])[0]!)).toEqual(prior);
        continue;
      }
      const saved = pick(row, part, step);
      expect(saved.look).toEqual({ [row.role]: pair(sizes[index]!) });
      if (MARGIN_SPACING.has(row.entry)) {
        // As release 1 (adc461aa): margins of the part itself, the page script touches no edge.
        const drawn = draw(saved);
        expect(drawn.section, label).not.toContain(" data-lg-part-space=");
        expect(drawn.edges, label).toEqual([[], []]);
        const html = page([saved]), id = html.match(/ data-lg-look="([a-f0-9]+)"/)?.[1];
        expect(html.split("}").filter(r => r.includes(`[data-lg-look="${id}"]`)).join("}"), label)
          .toContain("margin-top:" + (index ? length : "0") );
        continue;
      }
      expect(draw(saved), label).toEqual(prior);
      if (step === "m") {
        for (const edges of prior.edges) {
          expect(edges.some(([, , v]) => v === (shared ? "1.25rem" : "1rem")), "theme scale").toBe(true);
        }
        const broken = pick({ ...row, options: { ...row.options, m: row.options.s! } }, part, step);
        expect(draw(broken).edges, "Medium drawn as Small " + label).not.toEqual(prior.edges);
      }
    }
  }
  // Unequal custom edges are ordinary look values. The old single option cannot represent them.
  const own = { look: { [row.kind ? row.role : "slot"]: { "place.above": 13, "place.below": 27 } } };
  // The visitor config flattens plain containers (config-dto.ts:872). Check the
  // bare node on the canvas and also keep it in the visitor sheet with motion off.
  for (const shared of [false, true]) {
    const group = (node: object) => shared ? [{ ...node, ...own, layout: next.layout }, next] : [{ ...node, ...own }];
    const canvas = visitor.canvas({ components: group(bare) as LeadgenComponentNode[] }, visitor.design(), undefined,
      { engine: { marker: true, framePacks: 0 } });
    for (const html of [canvas, page(group(withMotionOff(bare)))]) {
      const id = html.match(/ data-lg-look="([a-f0-9]+)"/)?.[1];
      expect(id).toBeTruthy();
      const rules = html.split("}").filter(s => s.includes('[data-lg-look="' + id + '"]')).join("}");
      expect(rules).toContain("margin-top:13px!important");
      expect(rules).toContain("margin-bottom:27px!important");
      expect(html).not.toContain(" data-lg-part-space=");
    }
  }
});

it.each(["part-popup", "part-exit-offer"])("%s uses section panel padding", entry => {
  expect(rows.find(r => r.entry === entry)?.binding.path).toBe("dyn.popup_part.space");
  for (const space of steps) expect(popupLookCss(".panel", { space })).toMatch(/^\.panel\{padding-block:.+!important\}$/);
});

it("answer toast changes inline margins only", () => {
  for (const space of steps) {
    expect(toastStyle({ space, position: "inline" })).toMatch(/^margin-block:/);
    expect(toastStyle({ space, position: "bottom" })).toBe("");
  }
});

it("create account uses the first and last fields of the form", () => {
  const parts = registrationParts(["first", "last"].map((question_id, i) => ({
    type: "FreeTextQuestion", question_id, question_key: question_id,
    dyn: { secret: true, hidden_typing: i ? { must_match: "first" } : {} },
  })))!;
  vi.stubGlobal("CSS", { escape: String });
  const root = parseHtml('<div><input data-question-id="first"><input data-question-id="last"></div>').querySelector("div")!;
  const [, first, last] = prepare(root);
  Object.assign(root, { ownerDocument: { getElementById: () => ({}) } });
  for (const space of steps) {
    const undo = drawAccount(root, parts, { space_above_below: space }, "", true);
    expect(first!.style.getPropertyValue("margin-block-start")).toMatch(/^calc\(/);
    expect(last!.style.getPropertyValue("margin-block-end")).toBe(first!.style.getPropertyValue("margin-block-start"));
    expect(first!.style.getPropertyValue("margin-block-end")).toBe("");
    undo();
  }
});

it.each(["part-choice", "part-picture", "part-legal"])("%s · different here, undo, copy and clear", async entry => {
  const db = seed();
  onTestFinished(() => db.close());
  await markNewerEngine(db, FUNNEL);
  const part = makePart(entry, 1);
  const other = makePart("part-divider", 2);
  const before = { components: [old(part, "s")] };
  const store = db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?");
  store.run(JSON.stringify(before), SEC.a);
  store.run(JSON.stringify({ components: [other] }), SEC.b);
  function bytes(id: string) {
    return (db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
      .get(id) as { content_json: string }).content_json;
  }
  const read = (id: string) => JSON.parse(bytes(id));
  const fetch = routerFetch(db);
  const opts = { scope: "part" as const, admin: ADMIN, fetch };
  const target = { scope: opts.scope, targetId: SEC.a, part: { partType: String(part.type), partIndex: 0 }, role: "slot" };
  const destination = { ...target, targetId: SEC.b, part: { partType: String(other.type), partIndex: 0 } };
  async function open() {
    const response = await fetch(ADMIN + "/api/admin/leadgen/looks/plan", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(target),
    });
    const text = await response.text();
    expect(response.status, text).toBe(200);
    const { model, values, sources, grey } = JSON.parse(text) as {
      model: LookPanelRole; values: Record<string, unknown>; sources: Record<string, unknown>; grey: Record<string, unknown>;
    };
    const chips = model.tabs.flatMap(t => t.presets).find(p => p.label.startsWith("Space above and below"))!;
    const selected = chips.options.find(o => Object.entries(o.values).every(([k, v]) => v === values[k]));
    return { control: chips.control, label: selected?.label, sources, grey };
  }
  const opened = await open();
  expect(opened.label).toBe("Small");
  expect(opened.sources["place.above"]).toMatchObject({ from: "old", level: "part" });
  expect(partLookEdits(before, partReadBack(before), MAP_ROWS, true)).toEqual([]);
  expect(bytes(SEC.a)).toBe(JSON.stringify(before));
  const edit = { ...target, changes: {}, control: { id: opened.control, value: "m" } };
  // Refuse the second PATCH after the first has landed. saveLooks must restore the old field byte for byte.
  let during: unknown;
  const failed = await saveLooks([edit, { ...destination, changes: pair("lg") }], {
    ...opts, async fetch(url, init) {
      if (init.method === "PATCH" && url.endsWith(SEC.b)) {
        during = read(SEC.a);
        return new Response(null, { status: 409 });
      }
      return fetch(url, init);
    },
  });
  expect(failed.conflict).toMatchObject({ status: 409, restored: 1 });
  expect(during).toMatchObject({ components: [{ look: { slot: pair("md") } }] });
  expect(bytes(SEC.a)).toBe(JSON.stringify(before));

  expect(await saveLooks([edit], opts)).toMatchObject({ ok: true, refused: [] });
  const saved = read(SEC.a);
  const node = saved.components[0];
  expect(node.props?.dyn?.spacing).toBeUndefined();
  expect(node.look).toEqual({ slot: pair("md") });
  expect(partReadBack(saved)).toMatchObject({ components: [{ props: { dyn: { spacing: { space_above_below: "m" } } } }] });
  expect(measure(page(saved.components), false)).toEqual(measure(page([old(part, "m")]), false));
  const reopened = await open();
  expect(reopened.label).toBe("Medium");
  for (const key of Object.keys(pair(0))) {
    expect(reopened.sources[key]).toEqual({ from: "part" });
    expect(reopened.grey[key]).toBeUndefined();
  }
  expect(await saveLooks([{ ...destination, changes: node.look.slot }], opts)).toMatchObject({ ok: true, refused: [] });
  expect(measure(page(read(SEC.b).components), false)).toEqual(measure(page([old(other, "m")]), false));

  expect(await saveLooks([{ ...edit, control: { id: opened.control, value: null } }], opts)).toMatchObject({ ok: true, refused: [] });
  expect((await open()).label).toBeUndefined();
  expect(measure(page(read(SEC.a).components), false)).toEqual(measure(page([part]), false));
});

it("a placement width and a join do not turn the spacing preset into a second box", () => {
  const part = makePart("part-choice", 1);
  const next = makePart("part-text", 2);
  for (const shared of [false, true]) {
    const slot = { "place.variant": "m", "place.row": shared ? "with_next" : "own" };
    const before = { ...old(part, "m"), look: { slot } };
    const after = { ...part, look: { slot: { ...slot, ...pair("md") } } };
    const draw = (node: object) => measure(page(shared ? [node, next] : [node]), shared);
    expect(draw(after)).toEqual(draw(before));
  }
});

it("a preset on a part that release 1 drew with margins leaves the 30 px typed on its neighbour, in both orders", () => {
  expect(parts.filter(r => MARGIN_SPACING.has(r.entry))).toHaveLength(23);
  for (const row of parts.filter(r => MARGIN_SPACING.has(r.entry))) {
    const none = pick(row, makePart(row.entry, 1), "none");
    const text = (key: string) => ({ ...makePart("part-text", 2), look: { body_text: { [key]: 30 } } });
    for (const list of [[none, text("place.above")], [text("place.below"), none]]) {
      expect(measure(page(list), false).edges, row.entry).toEqual([[], []]);
    }
  }
});

it("other slot values keep their outer scope, including phone and desktop overrides", () => {
  const part = makePart("part-choice", 1);
  for (const suffix of ["@phone", "@desktop"]) {
    for (const base of [pair("md"), {}]) {
      const slot = { ...base, ["place.above" + suffix]: 31, ["place.below" + suffix]: 21 };
      const html = page([{ ...part, look: { slot } }]);
      expect(html).not.toContain(" data-lg-part-space=");
      expect(html).toMatch(/class="lg-el" data-lg-look="/);
      expect(html).toContain("margin-top:31px!important;margin-bottom:21px!important");
    }
  }
  // Text maps the pair on body_text. The same values on slot are an independent drawing.
  const html = page([{ ...makePart("part-text", 1), look: { slot: pair("sm") } }]);
  expect(html).not.toContain(" data-lg-part-space=");
  expect(html).toMatch(/class="lg-el" data-lg-look="/);
  expect(html).toContain("margin-top:var(--lg-space-sm)!important");
});
