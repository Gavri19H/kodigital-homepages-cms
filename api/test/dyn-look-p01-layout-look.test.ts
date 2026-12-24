import { LOGO_CHIP } from "./helpers/no-logo-chip";
import { recordedPage, withRecordedNames } from "./helpers/recorded-page";
import { createHash } from "node:crypto";
import { parse } from "postcss";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { LEADGEN_MAX_CONTAINER_DEPTH } from "../src/public/leadgen/components/content-schema";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import groupMap from "../src/public/leadgen/look/map/part-group.json";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { dynamicPageCss } from "../src/public/leadgen/serve";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { todayRenderer } from "./helpers/dyn-look-base";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { addSite, call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Part = Record<string, unknown>;
type Page = { html: string; css: string };
const site = "layout-test";
const variant = FUNNEL.replace("lgf_", "lgn_");
const context = { funnel_public_id: FUNNEL, variant_public_id: variant, site_id: site };
const digest = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
const kinds = ["card", "contact", "group", "columns", "grid"];
const corner = (n: number) => ({ "box.corners.all": n });
const radius = (n: number) => "border-radius:" + n + "px";
const role = (kind: string) => kind === "card" ? "info_card" : kind === "columns" || kind === "grid" ? "slot" : "group_box";
const target = (kind: string) => ({ info_card: ".lg-card-panel", slot: ".lg-el", group_box: ".lg-stack" })[role(kind)];
function layout(kind: string, values: Part | null, id = 1, children?: Part[]): Part {
  const part = makePart("part-" + kind, id);
  return { ...part, children: children ?? part.children ?? [makePart("part-text", id + 100)],
    ...(values && { look: { [role(kind)]: values } }) };
}
const card = (n = 13, id = 1) => layout("card", corner(n), id);
const heading = (id: number) => ({ ...makePart("part-headline", id), look: { headline: { "text.size": id } } });

let db: SqliteDb;
beforeEach(async () => {
  db = seed();
  addSite(db, site, "Example", "home");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 61, 1)").run(site);
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?").run(JSON.stringify({ version: 1, template: "centered" }));
  db.prepare("UPDATE leadgen_sections SET content_json = ?, status = 'active'").run('{"components":[]}');
  await markNewerEngine(db);
});
afterEach(() => db.close());

function screen(components: Part[], section: string = SEC.a) {
  db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify({ components }), section);
}
function detached(mode: "popup" | "header", components: Part[]) {
  const section = mode === "header" ? SEC.b : SEC.c;
  screen(components, section);
  db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE section_id IN (SELECT id FROM leadgen_sections WHERE public_id=?)").run(section);
  db.prepare("UPDATE leadgen_sections SET display_mode=? WHERE public_id=?").run(mode, section);
  const value = mode === "header" ? { section, slots: components.map(() => "left") }
    : { rules: [{ id: "details", popup: section, trigger: { kind: "manual" } }] };
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (61, ?, ?)")
    .run(mode === "header" ? "header" : "popups", JSON.stringify(value));
}
function documentPage(html: string): Page {
  return { html, css: /<style id="lg-dyn-theme">([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "" };
}
async function visitor(components: Part[]) {
  screen(components);
  const { ctx, promises } = ctxCapture();
  const res = await leadgenPublicRouter.request("https://" + site + ".example/lg", { headers: { Cookie: "ko_sid=test" } },
    { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" }, ctx);
  expect(res.status).toBe(200);
  const html = await res.text();
  await Promise.all(promises);
  return documentPage(html);
}

// Only count declarations in the rule for the id actually stamped onto this element.
function check(page: Page, kind: string, declaration: string, index = 0, container?: string) {
  const selector = target(kind) + "[data-lg-look]";
  const tag = parseHtml(page.html).querySelectorAll(selector)[index]?.getAttribute("data-lg-look");
  expect(tag, selector + " #" + index).toBeTruthy();
  const attr = '[data-lg-look="' + tag + '"]';
  const rules: string[] = [];
  parse(page.css).walkRules(rule => {
    if (!rule.selector.includes(attr) || !rule.selector.includes(target(kind))) return;
    if ((rule.parent?.type === "atrule" ? rule.parent.params : undefined) !== container) return;
    if (rule.nodes.some(d => d.type === "decl" && d.prop + ":" + d.value === declaration)) rules.push(rule.toString());
  });
  // group_box and slot register the same selector for multiple parts. Check the actual
  // rule here and verify one emission per look by comparing one and two parts below.
  const message = attr + " " + declaration + " " + (container ?? "");
  expect(new Set(rules).size, message).toBe(1);
  if (kind === "card") expect(rules, message).toHaveLength(1);
  return rules[0]!;
}

const properties: [string, Part, string][] = [
  ["corners", corner(13), radius(13)],
  ["fill", { "box.fill.colour": "#125689" }, "background-color:#125689"],
  ["shadow", { "box.shadow.blur": 7 }, "box-shadow:0px 0px 7px 0px currentColor"],
  ["above", { "place.above": 17 }, "margin-top:17px"],
  ["below", { "place.below": 19 }, "margin-bottom:19px"],
];
for (const kind of kinds) {
  for (const [name, values, declaration] of properties) {
    it("visitor " + kind + " " + name + " on its own tag", async () => {
      check(await visitor([layout(kind, values)]), kind, declaration);
    });
  }
}
it("visitor phone and desktop overrides target the same Card", async () => {
  const page = await visitor([layout("card", { "box.corners.all@phone": 9, "box.corners.all@desktop": 22 })]);
  check(page, "card", radius(9), 0, "lg-page (max-width: 480px)");
  check(page, "card", radius(22), 0, "lg-page (min-width: 640px)");
});

it("visitor walks children, styling both nested layouts", async () => {
  const page = await visitor([layout("group", corner(21), 2, [card()])]);
  check(page, "card", radius(13));
  check(page, "group", radius(21));
});
const conditional = { when: "age", op: "gte", value: 18 };
it("visitor keeps the layout when a rule hides its children", async () => {
  const page = await visitor([layout("card", corner(11), 1, [{ ...makePart("part-text", 2), conditional }])]);
  expect(configBytes(page.html)).toContain(JSON.stringify(conditional));
  check(page, "card", radius(11));
});
it("visitor keeps a layout's own rule and look", async () => {
  const page = await visitor([{ ...card(), conditional }]);
  expect(configBytes(page.html)).toContain(JSON.stringify(conditional));
  check(page, "card", radius(13));
});
it("visitor keeps the old setting alongside the look", async () => {
  const page = await visitor([{ ...card(), props: { dyn: { stick: { to: "top" } } } }]);
  expect(configBytes(page.html)).toContain('"stick":{"to":"top"}');
  check(page, "card", radius(13));
});
it("visitor styles a detached pop-up", async () => {
  detached("popup", [card()]);
  const page = await visitor([]);
  expect(parseHtml(page.html).querySelector('[data-lg-section-id="' + SEC.c + '"] .lg-card-panel')).toBeTruthy();
  check(page, "card", radius(13));
});
it("visitor styles the quote header before screens and pop-ups", async () => {
  detached("header", [card(11)]);
  detached("popup", [card(17)]);
  db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=64").run(JSON.stringify({ components: [card(15)] }));
  const page = await visitor([card(13)]);
  expect(parseHtml(page.html).querySelector(".lg-frame-header .lg-card-panel")).toBeTruthy();
  const rules = [11, 13, 15, 17].map((n, i) => check(page, "card", radius(n), i));
  expect(page.css.endsWith(rules.join(""))).toBe(true);
});
for (const kind of kinds) {
  it("visitor emits the " + kind + " look once for two matching tags", async () => {
    const one = await visitor([layout(kind, corner(13))]);
    const two = await visitor([layout(kind, corner(13)), layout(kind, corner(13), 2)]);
    expect(check(two, kind, radius(13), 1)).toBe(check(two, kind, radius(13)));
    expect(two.css).toBe(one.css);
  });
}
it("visitor stops at the last rendered layout depth", async () => {
  const shallow = await visitor([card(29)]);
  const tag = parseHtml(shallow.html).querySelector(".lg-card-panel")!.getAttribute("data-lg-look")!;
  let inner = card(29);
  for (let i = 0; i < LEADGEN_MAX_CONTAINER_DEPTH; i++) inner = layout("group", i ? null : corner(11), i + 2, [inner]);
  const page = await visitor([inner]);
  expect(parseHtml(page.html).querySelector(".lg-card-panel")).toBeNull();
  expect(page.css).not.toContain('[data-lg-look="' + tag + '"]');
  check(page, "group", radius(11));
});

async function preview(path: string, body: Part) {
  const { status, json } = await call(db, "POST", "/api/admin/leadgen/" + path + "/preview", body);
  expect(status, JSON.stringify(json.fields)).toBe(200);
  return json.preview as Page & { events_html: string };
}

const { collapsibleHooks } = await vi.importActual<{
  collapsibleHooks: { decorateComponent(part: object, element: MiniNode): void };
}>("../src/public/leadgen/dynamic/l3/client/collapsible");

// Resolve the group box selectors on the rendered tree. Mini DOM supports descendant
// chains, but needs help with direct children and the decorated Stack exclusions.
function groupHits(root: MiniNode, selector: string) {
  const stack = selector.includes(":not([data-lg-show-as])");
  const plain = selector.replace(":is(#lg-funnel-root,.lg-preview) ", "").replace(/:where\(([^()]+)\)/g, "$1")
    .replace(":not([data-lg-show-as]):not([data-lg-stick]):not(:has(> [data-lg-scratch-cover]))", "");
  const [first, ...children] = plain.split(/\s*>\s*/);
  let hits = root.querySelectorAll(first!);
  for (const child of children) hits = hits.flatMap(n => n.children.filter(c => c.closest(child) === c));
  return stack ? hits.filter(n => !n.hasAttribute("data-lg-show-as") && !n.hasAttribute("data-lg-stick") &&
    !n.children.some(c => c.hasAttribute("data-lg-scratch-cover"))) : hits;
}

const exactGap = groupMap.find(row => row.control === "part-group/style/exact-gap")!;
for (const place of ["page", "canvas", "Preview", "Play"]) {
  for (const kind of ["group", "foldout"]) for (const wrapped of [false, true]) {
    it(place + " " + kind + (wrapped ? " with slot" : "") + " keeps Exact gap and box off nested layouts", async () => {
      const text = (id: number) => makePart("part-text", id);
      const inner = layout("foldout", null, 3, [text(4), text(5)]);
      const questions = makePart("part-question-group", 6);
      const children = kind === "group" ? [questions, inner] :
        [layout("group", null, 2, [text(7), questions, inner]), layout("group", null, 8, [text(9), text(10)])];
      const outer = layout(kind, null, 1, children);
      outer.look = { [exactGap.role]: { ...Object.assign({}, ...properties.map(([, values]) => values)),
        [exactGap.look[0]!]: 40 }, ...(wrapped && { slot: { "place.offset_x": 2 } }) };
      const components = [outer];
      const draft = { section_public_id: SEC.a, content_json: { components } };
      const page = place === "page" ? await visitor(components) : place === "canvas" ?
        await preview("sections", { ...draft, frame_context: context, viewport: "mobile", studio_canvas: true, match_live: true }) :
        documentPage((await preview("sections", { ...draft, runtime: true, theme_from: context,
          ...(place === "Play" ? { studio_play: true, play_screen: true } : { studio_preview: true }) })).events_html);
      const doc = miniDocument(page.html);
      const element = (part: Part) => doc.querySelector('[data-question-id="' + part.question_id + '"]')!;
      const box = element(outer);
      expect((wrapped ? box.parentNode : box)?.hasAttribute("data-lg-look")).toBe(true);
      expect(box.querySelectorAll(".lg-qgrid")).toHaveLength(1);
      if (place !== "canvas") {
        Object.assign(doc, { createElementNS: (_ns: string, tag: string) => doc.createElement(tag) });
        vi.stubGlobal("document", doc);
        try {
          for (const part of kind === "group" ? [inner] : [outer, inner]) {
            collapsibleHooks.decorateComponent(toPublicComponent(part as LeadgenComponentNode), element(part));
          }
        } finally { vi.unstubAllGlobals(); }
        expect(element(inner).querySelectorAll("[data-lg-fold-body]")).toHaveLength(1);
      }
      const bodies = box.querySelectorAll("[data-lg-fold-body]");
      const own = bodies.filter(body => body.parentNode?.parentNode === box);
      expect(own).toHaveLength(kind === "foldout" && place !== "canvas" ? 2 : 0);
      const expected = own.length ? own : [box];
      const sheet = parse(page.css);
      for (const declaration of [...properties.map(([, , value]) => value), "gap:40px"]) {
        const hits = new Set<MiniNode>();
        sheet.walkRules(rule => {
          if (!rule.selector.includes("[data-lg-look=") ||
            !rule.nodes.some(d => d.type === "decl" && d.important && d.prop + ":" + d.value === declaration)) return;
          for (const selector of rule.selectors) for (const node of groupHits(doc.root, selector)) hits.add(node);
        });
        expect.soft([...hits].map(n => expected.indexOf(n)), declaration).toEqual(expected.map((_, i) => i));
      }
    });
  }
}

const button = () => ({ ...makePart("part-button", 1), props: { label: "Continue", dyn: {
  stick: { to: "bottom" }, button_look: { inset_px: 16 },
} }, look: { button: { "place.left": 0, "place.right": "auto" } } });

for (const canvas of [true, false]) {
  it((canvas ? "framed canvas" : "visitor") + " puts left alignment after the last Continue pin rule", async () => {
    const components = [button()];
    const page = canvas ? await preview("sections", { frame_context: context, viewport: "mobile", studio_canvas: true,
      match_live: true, section_public_id: SEC.a, content_json: { components } }) : await visitor(components);
    const tag = parseHtml(page.html).querySelector('.lg-continue[data-lg-pin="bottom"][data-lg-pin-sizing="inset"]')
      ?.getAttribute("data-lg-look");
    expect(tag).toBeTruthy();
    const order: string[] = [];
    parse(page.css).walkRules(rule => {
      if (rule.selector.endsWith("[data-lg-pin-sizing]") && rule.toString().includes("margin-inline:auto!important")) order.push("pin");
      if (rule.selector.includes('.lg-btn.lg-continue[data-lg-look="' + tag + '"]') &&
        rule.toString().includes("margin-left:0px!important")) order.push("left");
    });
    expect(order.filter(value => value === "left")).toHaveLength(1);
    expect(order.slice(-2)).toEqual(["pin", "left"]);
  });
}

it("visitor resets the funnel's exact button height for a part minimum", async () => {
  db.prepare("UPDATE leadgen_funnels SET theme_json=?").run(JSON.stringify({
    engine: "dyn", looks: { button: { "size.height": "90px" } },
  }));
  const page = await visitor([{ ...makePart("part-button", 1), look: { button: { "size.min_height": 120 } } }]);
  const tag = parseHtml(page.html).querySelector(".lg-continue")?.getAttribute("data-lg-look");
  const declarations: string[] = [];
  parse(page.css).walkRules(rule => {
    if (rule.selector.includes('[data-lg-look="' + tag + '"]')) declarations.push(...rule.nodes.map(d => d.toString()));
  });
  expect(declarations).toContain("min-height:120px!important");
  expect(declarations).toContain("height:auto!important");
});

it("framed canvas emits a look shared by header and draft once", async () => {
  detached("header", [card()]);
  const page = await preview("sections", { frame_context: context, viewport: "mobile", studio_canvas: true,
    match_live: true, section_public_id: SEC.a, content_json: { components: [card()] } });
  check(page, "card", radius(13), 1);
});

it("framed canvas styles the unsaved header draft", async () => {
  detached("header", [card(23)]);
  const page = await preview("sections", { frame_context: context, viewport: "mobile", studio_canvas: true,
    match_live: true, section_public_id: SEC.b, display_mode: "header", content_json: { components: [card(17)] } });
  check(page, "card", radius(17));
});

it("quote preview styles the screen below the header", async () => {
  detached("header", [card(23)]);
  screen([card(17)]);
  const page = await preview("variants/" + variant, { site_id: site, mode: "section" });
  check(page, "card", radius(17), 1);
});

for (const copy of [false, true]) {
  const suffix = copy ? " with drawing copy" : " without drawing copy";
  // A header gets an old-field drawing copy when the funnel would otherwise override its width.
  function headerCard(n: number) {
    if (!copy) return card(n);
    db.prepare("UPDATE leadgen_funnels SET theme_json=?").run(JSON.stringify({
      engine: "dyn", looks: { info_card: { "size.max_width": 540 } },
    }));
    return { ...card(n), props: { width: "s" } };
  }
  const parts = () => [card(), ...(copy ? [{ ...makePart("part-choice", 2), props: {},
    look: { answer_card: { "place.variant": "cards" } } }] : [])];
  it("visitor" + suffix, async () => {
    const page = await visitor(parts());
    expect(configBytes(page.html).includes("tall_cards")).toBe(copy);
    check(page, "card", radius(13));
  });
  it("quote header preview" + suffix, async () => {
    detached("header", [headerCard(13)]);
    const page = await preview("variants/" + variant, { site_id: site, mode: "frame", play_header: true });
    check(page, "card", radius(13));
    if (copy) check(page, "card", "max-width:320px");
  });
  it("canvas emits each header and draft rule once" + suffix, async () => {
    detached("header", [headerCard(23)]);
    screen(parts());
    const page = await preview("sections", { frame_context: context, viewport: "mobile", studio_canvas: true,
      match_live: true, section_public_id: SEC.a, content_json: { components: parts() } });
    check(page, "card", radius(13), 1);
    check(page, "card", radius(23));
    if (copy) check(page, "card", "max-width:320px");
  });
  for (const play of [false, true]) {
    it((play ? "Play" : "Preview") + suffix, async () => {
      const result = await preview("sections", { runtime: true, theme_from: context, section_public_id: SEC.a,
        ...(play ? { studio_play: true, play_screen: true } : { studio_preview: true }), content_json: { components: parts() } });
      const page = documentPage(result.events_html);
      expect(configBytes(page.html).includes("tall_cards")).toBe(copy);
      check(page, "card", radius(13));
    });
  }
}

const configBytes = (html: string) => /<script type="application\/json" id="lg-config">([\s\S]*?)<\/script>/.exec(html)![1]!;
function signature(today: string) {
  const html = recordedPage(today);
  const scripts = Array.from(html.matchAll(/<script src="([^"]+)"/g), m => m[1]!);
  expect(scripts.length).toBeGreaterThan(0);
  const engine = scripts.some(url => url.startsWith("/lg/runtime/dyn/")) ? "dyn" : "classic";
  return { config: digest(configBytes(html)), scripts: digest(JSON.stringify(scripts)), engine: digest(engine) };
}

// Captured before any product edit at 55b21c4a. From api/:
// REQUIRE_LIVE_COPY=1 npx vitest run --configLoader runner --no-cache --maxWorkers 1 --testTimeout 60000 --hookTimeout 120000 test/dyn-look-p01-layout-look.test.ts
for (const withLooks of [false, true]) {
  it("base config, ordered scripts and engine " + (withLooks ? "with" : "without") + " looks", async () => {
    detached("popup", [layout("card", withLooks ? corner(8) : null)]);
    detached("header", [layout("card", withLooks ? corner(9) : null)]);
    const page = await visitor([layout("card", withLooks ? corner(13) : null),
      withLooks ? heading(22) : makePart("part-headline", 22), makePart("part-choice", 3)]);
    expect(signature(page.html)).toEqual({
      config: withLooks ? "d3bc00826c5ffd294fae6590579e93a9ec0792f7e17d5e46ca6c274c2c3c9758"
        : "b71c8b9594bc32e54a252887129c9ef65bff04d70316d47bc416dd65d26241f9",
      scripts: "188b3db4b77701c6a6f41d20f32330f7a857143166eb27acd237ea1e2c00cac8",
      engine: "d17b771fc7fa8a5ed0e7ba39d18ed0e853599c3390f588765fb6cfe15e619009",
    });
    // The hint for a missing logo stood behind the card in the header's left place then.
    const then = withRecordedNames(page.html).replace(/data-lg-header-slot="left">.*?New text<\/p><\/div><\/div>/s, left => left + LOGO_CHIP);
    if (!withLooks) expect(digest(then)).toBe("2b413f771aa88f57ccee5e27d39ce3b2f2d188a6c01eb763139cb52be3730526");
  });
}
for (const kind of kinds) {
  it("old sheet order after removing only the new " + kind + " rule", async () => {
    const page = await visitor([heading(22), layout(kind, corner(13)), heading(31)]);
    const before = await visitor([heading(22), layout(kind, null), heading(31)]);
    expect(digest(before.css)).toBe("0af65b7bd937a6c65432b2c0ea06e8289cb97fa5e4f59536e5ac4047b90e586f");
    const added = check(page, kind, radius(13));
    const tag = added.match(/\[data-lg-look="[^"]+"\]/)![0];
    let rest = page.css;
    parse(page.css).walkRules(rule => {
      if (!rule.selector.includes(tag)) return;
      expect(rule.nodes.map(d => d.toString())).toEqual(["border-radius:13px!important"]);
      rest = rest.replace(rule.toString(), "");
    });
    expect(rest).toBe(before.css);
  });
}
it("parts alone without any look leave the sheet unchanged", async () => {
  const page = await visitor([layout("card", null)]);
  const config: LeadgenPublicConfig = JSON.parse(configBytes(page.html));
  const roles = resolveTokens(getFunnelDesign()).roles;
  const looks = { parts: [layout("card", null)] };
  expect(dynamicPageCss(config, null, roles, [], "", undefined, undefined, looks)).toBe(dynamicPageCss(config, null, roles));
});
it("classic remains classic when a Card gains a look", async () => {
  db.prepare("UPDATE leadgen_funnels SET theme_json=NULL").run();
  const before = await visitor([layout("card", null)]);
  const after = await visitor([card()]);
  expect(signature(before.html).engine).toBe(digest("classic"));
  expect(signature(after.html)).toEqual(signature(before.html));
  expect(after.css).toBe("");
});

it("whole HTML of every committed fixture funnel and version is byte-identical to base", async () => {
  const fixture = createDb();
  try {
    (fixture.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
    const renderer = await todayRenderer();
    const funnels = fixture.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as Part[];
    const pages: string[] = [];
    for (const funnel of funnels) {
      const versions = fixture.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY id").all(funnel.id);
      expect(versions.length).toBeGreaterThan(0);
      const binding = fixture.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC, site_id").get(funnel.quote_id)
        ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
      const theme = JSON.parse(String(funnel.theme_json ?? "null"));
      for (const version of versions) {
        const input = await renderer.resolve(env(fixture).DB, binding, funnel, version);
        const html = renderer.page(input, (themes as Record<string, unknown>)[theme?.theme_id] ?? null);
        pages.push(digest(theme?.theme_id ? withRecordedNames(html) : recordedPage(html))); // a page with a saved theme never had the logo hint
      }
    }
    expect([funnels.length, pages.length]).toEqual([22, 25]);
    // 24 Dec, joined cut: 25 of 25 pages as at 439db97ec, letter for letter, once the file names of the page scripts are set aside.
    expect(digest(pages.join("\n"))).toBe("710f7716d7bd957e0a4ed149065f537d5aa6d7307facb1ff6520ef4a7d4b67a7");
  } finally { fixture.close(); }
});
