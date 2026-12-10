import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { buildPublicConfig, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { call, createDb } from "./helpers/x06-a2-sqlite";

// Dropdown has a native and a searchable renderer. Name and Address have several boxes.
const typedParts = [
  ["DropdownQuestion", 1], ["SearchableDropdownQuestion", 2], ["NumberInputQuestion", 1], ["DateQuestion", 1],
  ["EmailInputQuestion", 1], ["PhoneInputQuestion", 1], ["NameFieldsGroup", 2], ["AddressAutocompleteQuestion", 4],
  ["ZIPInputQuestion", 1], ["FreeTextQuestion", 1], ["CurrencyInputQuestion", 1],
] as const;
const centre = { input_look: { text_box: "centre" } };
const endings = (blocked_domains: unknown) => ({ email_check: { blocked_domains } });
function part(type: LeadgenComponentNode["type"], field: string, dyn?: Record<string, unknown>): LeadgenComponentNode {
  return {
    type, question_id: "q_" + field, question_key: "key_" + field, internal_field: field,
    props: dyn ? { dyn } : {},
    ...(type.includes("Dropdown") && { choices: [{ value: "yes", label: "Yes", analytics_id: "yes" }] }),
  };
}
const email = (blocked: unknown = ["@Example.COM"]) => part("EmailInputQuestion", "email", endings(blocked));
const render = (parts: LeadgenComponentNode[]) => renderSectionComponents(parts, defaultFunnelDesign);
function group(key: string) {
  const def = dynOptionGroups().find(g => g.key === key);
  expect(def, key).toBeDefined();
  return def!;
}

function screen(parts: LeadgenComponentNode[]) {
  const resolved = makeResolved(["contact", "next"].map(public_id => ({ public_id, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  const next: LeadgenComponentNode = { type: "ContinueButton", question_id: "continue" };
  for (const [i, section] of resolved.sections.entries()) {
    Object.assign(section.section, {
      continue_mode: "button", content_json: JSON.stringify({ components: i === 0 ? [...parts, next] : [next] }),
    });
  }
  const design = getFunnelDesign();
  return { config: buildPublicConfig(resolved, design), html: renderVariantSectionsHtml(resolved.sections, design, null) };
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
let classicMarkup: string;
const plainParts = typedParts.map(([type], i) => part(type, "field" + i));
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  try { classicMarkup = screen(plainParts).html; } finally { vi.unstubAllGlobals(); }
  registerDynamicLanes([l1]);
  assets = await buildDynamicRuntime(); // The engine and packs are built in memory.
});
afterAll(__resetDynamicRegistryForTests);

// Exercise the pack through the real preview engine's Continue and delegated input handlers.
async function visit(parts: LeadgenComponentNode[]) {
  const { config, html } = screen(parts);
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' + html +
    '</main><script id="lg-config" type="application/json">' + JSON.stringify(config).replace(/</g, "\\u003c") + "</script></body></html>");
  document.readyState = "loading";
  for (const el of document.root.all()) Object.assign(el, {
    ownerDocument: document, dataset: {}, type: el.getAttribute("type"),
    contains: (child: MiniNode) => el === child || el.all().includes(child),
  });
  type Engine = { getAnswers(): Record<string, unknown>; getState(): { section_index: number } };
  const window = Object.assign(new EventTarget(), { __LG_ENGINE__: undefined as Engine | undefined });
  const warn = vi.fn();
  const sandbox = createContext({
    window, document, location: new URL("https://preview.invalid/"), crypto, URLSearchParams,
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, CSS: { escape: String },
    Node: { TEXT_NODE: 3 }, Event, CustomEvent, console: { ...console, warn },
    addEventListener: vi.fn(), dispatchEvent: vi.fn(), setTimeout: vi.fn(), clearTimeout: vi.fn(),
  });
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  for (const name of packsFor(config).first) runInContext(assets.packs[name]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  expect(warn.mock.calls).toEqual([]);
  return {
    document, engine: window.__LG_ENGINE__!,
    next: () => document.querySelector("[data-lg-continue]")!.click(),
    edit(field: string, value: string) {
      const box = document.querySelector(`input[data-lg-field="${field}"]`)!;
      box.value = value;
      box.fire("input");
    },
    error: (field: string) => document.querySelector(`[data-lg-error-for="${field}"]`)!,
  };
}

it.each(typedParts)("centres every %s box and its placeholder", async (type, count) => {
  const node = part(type, "aligned", centre);
  const look = group("input_look");
  expect(look.forTypes).toContain(type);
  expect(look.validate(centre.input_look, node)).toEqual([]);
  expect(look.project(centre.input_look, node)).toEqual(centre.input_look);
  expect(look.serverAttrs!(centre.input_look, node)).toEqual({ "data-l1-align": "centre" });
  expect(projectSectionComponents([node])[0]!.dyn).toEqual(centre);
  const { document } = await visit([node, part("FreeTextQuestion", "neighbour")]);
  expect(document.querySelector('[data-lg-question="q_aligned"]')!.getAttribute("data-l1-align")).toBe("centre");
  const css = document.getElementById("lg-dyn-l1-inputs")!.textContent;
  const painted = visiblePage(css, document.getElementById("lg-funnel-root")!.innerHTML).visible;
  const boxes = painted.filter(box => box.el.classes.has("lg-input"));
  expect(boxes).toHaveLength(count + 1);
  for (const box of boxes.slice(0, count)) {
    expect(box.style.get("text-align")?.value).toBe("center");
    if (box.el.tag === "input") {
      const placeholder = box.pseudos.get("::placeholder")?.get("text-align") ?? box.style.get("text-align");
      expect(placeholder?.value).toBe("center");
    }
  }
  expect(boxes[count]!.style.get("text-align")).toBeUndefined();
  expect(painted.filter(el => el.el.classes.has("lg-label")).every(el => !el.style.has("text-align"))).toBe(true);
});

it("keeps the classic markup and pack selection when the settings are absent", () => {
  const { html, config } = screen(plainParts);
  expect(html).toBe(classicMarkup);
  expect(usesDynamic(config)).toBe(false);
  expect(packsFor(config)).toEqual({ first: [], later: [] });
  expect(group("input_look").serverAttrs!(undefined, plainParts[0]!)).toEqual({});
});

it("accepts Left, rejects unknown alignments and retains an Address part's box layout", () => {
  const node = part("AddressAutocompleteQuestion", "address");
  const look = group("input_look");
  expect(look.validate({ text_box: "left" }, node)).toEqual([]);
  expect(look.serverAttrs!({ text_box: "left" }, node)).toEqual({});
  expect(look.validate({ text_box: "center" }, node)).toMatchObject([{ path: "text_box" }]);
  expect(look.project({ text_box: "center" }, node)).toBeUndefined();
  const layout = { layout_boxes: "street_then_city_state" };
  const aligned = part(node.type, "address", { input_look: { ...layout, ...centre.input_look } });
  const host = miniDocument(render([aligned])).querySelector("[data-lg-question]")!;
  expect(host.getAttribute("data-l1-layout-boxes")).toBe(layout.layout_boxes);
  expect(host.getAttribute("data-l1-align")).toBe("centre");
});

it("saves the operator's original list and serves only distinct canonical domains", async () => {
  const db = createDb();
  try {
    const typed = ["@Example.COM", "example.com", "@Mail.Example.COM"];
    const created = await call(db, "POST", "/api/admin/leadgen/sections", {
      section_name: "Contact", headline_text: "Email address", activity: "quote_funnel", vertical: "finance",
      content_json: { components: [email(typed)] },
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").get(created.json.id) as { content_json: string };
    const stored = JSON.parse(row.content_json).components[0];
    expect(stored.props.dyn.email_check.blocked_domains).toEqual(typed);
    expect(projectSectionComponents([stored])[0]!.dyn).toEqual(endings(["example.com", "mail.example.com"]));
    const page = await visit([stored]);
    page.edit("email", "you@example.com");
    page.next();
    expect(page.engine.getState().section_index).toBe(0);
    expect(page.error("email").textContent).toBe("Enter a valid email address.");
  } finally { db.close(); }
});

it("accepts 1–50 dotted domains of at most 253 characters and refuses malformed lists", () => {
  const node = email();
  const check = group("email_check");
  expect(check.forTypes).toEqual(["EmailInputQuestion"]);
  expect(check.packs).toEqual(["l1-inputs"]);
  for (const raw of [undefined, {}]) {
    expect(check.validate(raw, node)).toEqual([]);
    expect(check.project(raw, node)).toBeUndefined();
  }
  const longest = [63, 63, 63, 61].map(n => "a".repeat(n)).join(".");
  const fifty = Array.from({ length: 50 }, (_, i) => "box-" + i + ".com");
  for (const list of [["@" + longest], fifty]) {
    expect(check.validate({ blocked_domains: list }, node)).toEqual([]);
  }
  for (const invalid of [[], [...fifty, fifty[0]], longest, null, [5], [longest + "a"], ["a".repeat(64) + ".com"],
    ["@@example.com"], ["example"], ["a..com"], ["-x.com"], ["x-.com"], ["example.com/path"], ["work@example.com"],
    ["good.com", "ex(am|um)ple.com"], ["*.example.com"], ["example\\.com"]]) {
    const raw = { blocked_domains: invalid };
    expect(check.validate(raw, node).length, JSON.stringify(invalid)).toBeGreaterThan(0);
    expect(check.project(raw, node)).toBeUndefined();
  }
  expect(check.validate({ domains: ["example.com"] }, node)).toMatchObject([{ path: "domains" }]);
  const wrongPart = part("FreeTextQuestion", "name", endings(["example.com"]));
  expect(validateSectionContent({ components: [wrongPart] }).errors).toMatchObject([{ path: "components[0].props.dyn.email_check" }]);
  expect(projectSectionComponents([wrongPart])[0]!.dyn).toBeUndefined();
});

it("shows the Email part's wrong-answer text, clears it on edit and preserves the typed answer", async () => {
  const node = email();
  const wrong = "Use a work address <please>.";
  node.props!.error_text = wrong;
  const page = await visit([node]);
  const typed = "You+Tag@EXAMPLE.COM ";
  page.edit("email", typed);
  page.next();
  expect(page.engine.getState().section_index).toBe(0);
  expect(page.error("email").hidden).toBe(false);
  expect(page.error("email").textContent).toBe(wrong);
  expect(page.error("email").innerHTML).toContain("&lt;please&gt;");
  const input = page.document.querySelector('[data-lg-field="email"]')!;
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(input.value).toBe(typed);
  expect(page.engine.getAnswers()).toEqual({ email: typed });
  page.edit("email", "you@example.co");
  expect(page.error("email").hidden).toBe(true);
  expect(input.hasAttribute("aria-invalid")).toBe(false);
  page.next();
  expect(page.engine.getState().section_index).toBe(1);
});

it("formats a saved wrong-answer message the same way for an invalid address and a blocked ending", async () => {
  const node = part("EmailInputQuestion", "email", {
    ...endings(["example.com"]),
    vars: { spans: { s1: { var: "answer:key_other", fallback: "This field is required." } } },
    messages: { if_not_answered: "Supply an email address." },
  });
  node.props!.error_text = "{{v:s1}}";
  const page = await visit([node, part("FreeTextQuestion", "other")]);
  for (const answer of ["invalid", "you@example.com"]) {
    page.edit("email", answer);
    page.next();
    expect(page.error("email").textContent).toBe("This field is required.");
    expect(page.engine.getState().section_index).toBe(0);
  }
});

it.each(["mail.example.com", "example.com.au", "notexample.com", "exampleXcom.test"])(
  "accepts the unlisted domain %s", async domain => {
    const page = await visit([email()]);
    page.edit("email", "you@" + domain);
    page.next();
    expect(page.engine.getState().section_index).toBe(1);
    expect(page.error("email").hidden).toBe(true);
  },
);

it("ignores a blocked Email once a visibility rule hides it, while retaining its answer", async () => {
  const node = email();
  node.conditional = { when: "contact", op: "eq", value: "yes" };
  const page = await visit([part("FreeTextQuestion", "contact"), node]);
  page.edit("contact", "yes");
  page.edit("email", "you@example.com");
  page.next();
  expect(page.error("email").textContent).toBe("Enter a valid email address.");
  page.edit("contact", "no");
  expect(page.document.querySelector('[data-lg-field="email"]')!.hidden).toBe(true);
  page.next();
  expect(page.engine.getState().section_index).toBe(1);
  expect(page.engine.getAnswers().email).toBe("you@example.com");
});
