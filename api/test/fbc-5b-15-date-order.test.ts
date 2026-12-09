import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const looks = ["day_month_year_boxes", "scroll_wheels"] as const;
const dayFirst = ["Day", "Month", "Year"];
const monthFirst = ["Month", "Day", "Year"];

function date(look?: string, order?: unknown): LeadgenComponentNode {
  const settings = { ...(look && { look }), ...(order !== undefined && { date_order: order }) };
  return {
    type: "DateQuestion", question_id: "q_birth", internal_field: "birth", required: true,
    props: Object.keys(settings).length ? { dyn: { date_look: settings } } : {},
  };
}

function screen(node: LeadgenComponentNode) {
  const resolved = makeResolved([{ public_id: "dates", content_version: 1 }]);
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  resolved.sections[0]!.section.content_json = JSON.stringify({ components: [node] });
  const design = getFunnelDesign();
  return { config: buildPublicConfig(resolved, design), html: renderVariantSectionsHtml(resolved.sections, design, null) };
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l1]);
  assets = await buildDynamicRuntime();
});
afterAll(__resetDynamicRegistryForTests);

type VisitOptions = { lang?: string; language?: string; latePack?: "l1" | "l1-inputs"; publishedInputs?: boolean };
async function visit(node: LeadgenComponentNode, options: VisitOptions = {}) {
  const { config, html } = screen(node);
  const document = Object.assign(miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' + html +
    '</main><script id="lg-config" type="application/json">' + JSON.stringify(config) + "</script></body></html>"),
    { activeElement: null as MiniNode | null });
  document.readyState = "loading";
  Object.assign(document.documentElement, { lang: options.lang ?? "en-GB" });

  function wire(el: MiniNode) {
    function insertBefore(child: MiniNode, before: MiniNode | null) {
      if (child === before) return child;
      child.parentNode?.removeChild(child);
      if (document.activeElement === child) { document.activeElement = null; child.focused = false; }
      el.childNodes.splice(before ? el.childNodes.indexOf(before) : el.childNodes.length, 0, child);
      child.parentNode = el;
      return child;
    }
    return Object.assign(el, {
      ownerDocument: document, dataset: {}, type: el.getAttribute("type"), insertBefore,
      contains: (child: MiniNode) => child === el || el.all().includes(child),
      focus() {
        if (document.activeElement) document.activeElement.focused = false;
        document.activeElement = el;
        el.focused = true;
      },
      after(sibling: MiniNode) {
        const parent = el.parentNode!;
        parent.childNodes.splice(parent.childNodes.indexOf(el) + 1, 0, sibling);
        sibling.parentNode = parent;
      },
      dispatchEvent(event: Event) { el.fire(event.type); return true; },
    });
  }
  document.root.all().forEach(wire);
  const create = document.createElement;
  document.createElement = tag => wire(create(tag));
  const window = Object.assign(new EventTarget(), {
    __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown> } | undefined,
  });
  let respond!: (response: Response) => void;
  let reject!: (error: Error) => void;
  const fetch = vi.fn(() => new Promise<Response>((resolve, fail) => { respond = resolve; reject = fail; }));
  const warn = vi.fn();
  onTestFinished(() => expect(warn).not.toHaveBeenCalled());
  const sandbox = createContext({
    document, window, fetch, navigator: { language: options.language ?? "en-US" },
    location: new URL("https://preview.invalid/"), crypto, URLSearchParams, Event, CustomEvent,
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, CSS: { escape: String },
    addEventListener: vi.fn(), dispatchEvent: vi.fn(), setTimeout: vi.fn(), clearTimeout: vi.fn(), console: { warn },
  });
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  const packs = packsFor(config).first;
  function load(name: string) {
    const source = options.publishedInputs && name === "l1-inputs" ? LG_DYN_PACKS : assets.packs;
    runInContext(source[name]!.js, sandbox);
  }
  for (const name of packs) if (name !== options.latePack) load(name);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  const native = document.querySelector('input[type="date"]')!;
  const host = () => document.querySelector(".l1-date-look");
  const field = (label: string) => host()!.querySelector(`[aria-label="${label}"]`)!;
  return {
    native, get host() { return host(); }, field, fetch, answers: () => window.__LG_ENGINE__!.getAnswers(),
    readCountry: () => runInContext('window.__LG_DYN__.vars("ready:visitor_country")', sandbox),
    async loadLatePack() { expect(packs).toContain(options.latePack); load(options.latePack!); await tick(); },
    async country(result: string | null | Error) {
      expect(fetch).toHaveBeenCalledExactlyOnceWith("/lg/dyn/l1/visitor", { cache: "no-store", credentials: "same-origin" });
      if (result instanceof Error) reject(result);
      else respond(Response.json({ country: result, region: null }));
      await tick();
    },
    checkOrder(labels: string[]) {
      const controls = host()!.children;
      expect(controls.map(n => n.getAttribute("aria-label"))).toEqual(labels);
      expect(controls.map(n => n.tagName === "INPUT" ? (n as MiniNode & { placeholder: string }).placeholder
        : n.querySelector('[data-value=""]')!.textContent)).toEqual(labels);
    },
    enter(label: string, value: string) {
      const control = field(label);
      if (control.tagName === "INPUT") { control.value = value; control.fire("input"); }
      else control.querySelector(`[data-value="${value}"]`)!.click();
    },
  };
}

it("validates and projects the three Date-only choices and selects the resolver by stored value", () => {
  const group = dynOptionGroups().find(g => g.key === "date_look")!;
  expect(group.forTypes).toEqual(["DateQuestion"]);
  for (const order of [undefined, "day_month_year", "month_day_year", "by_country"]) {
    const node = date(looks[0], order);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(projectSectionComponents([node])[0]!.dyn).toEqual(node.props!.dyn);
    expect(packsFor(screen(node).config)).toEqual({
      first: order === "by_country" ? ["l1", "l1-inputs"] : ["l1-inputs"], later: [],
    });
  }
  for (const order of ["s_country", null, 1]) {
    const node = date(undefined, order);
    expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.date_look.date_order",
    }));
    expect(projectSectionComponents([node])[0]!.dyn).toBeUndefined();
  }
  expect(projectSectionComponents([{ ...date(undefined, "by_country"), type: "FreeTextQuestion" }])[0]!.dyn).toBeUndefined();
  expect(packsFor(screen(date()).config)).toEqual({ first: [], later: [] });
});

for (const [order, labels] of [["day_month_year", dayFirst], ["month_day_year", monthFirst]] as const) {
  it.each(looks)(`uses ${order} in %s and stores the same ISO answer`, async look => {
    const page = await visit(date(look, order), { lang: order === "day_month_year" ? "en-US" : "en-GB" });
    page.checkOrder(labels);
    expect(page.answers()).toEqual({});
    const values: Record<string, string> = { Day: "28", Month: "02", Year: "2024" };
    for (const [i, label] of labels.entries()) {
      page.enter(label, values[label]!);
      if (look === looks[0] && labels[i + 1]) expect(page.field(labels[i + 1]!).focused).toBe(true);
    }
    expect(page.native.value).toBe("2024-02-28");
    expect(page.answers()).toEqual({ birth: "2024-02-28" });
    expect(page.fetch).not.toHaveBeenCalled();
  });
}

for (const [country, lang, before, after] of [
  ["US", "en-GB", dayFirst, monthFirst], ["GB", "en-US", monthFirst, dayFirst],
] as const) {
  it.each(looks)(`moves the existing %s controls for ${country} after the visitor starts a date`, async look => {
    const latePack = country === "US" ? "l1" : undefined;
    const page = await visit(date(look, "by_country"), { lang, latePack });
    page.checkOrder(before);
    const day = page.field("Day");
    day.focus();
    const typed = look === looks[0] ? "8" : "08";
    page.enter("Day", typed);
    expect(page.answers()).toEqual({ birth: "" });
    const edit = vi.fn();
    page.native.addEventListener("input", edit);
    page.native.addEventListener("change", edit);
    if (latePack) await page.loadLatePack();
    await page.country(country);
    expect(page.field("Day")).toBe(day);
    expect(day.focused).toBe(true);
    expect(look === looks[0] ? day.value : day.getAttribute("aria-valuetext")).toBe(typed);
    expect(edit).not.toHaveBeenCalled();
    expect(page.host!.children.map(n => n.getAttribute("aria-label"))).toEqual(after);
    page.enter("Month", "02");
    page.enter("Year", "2024");
    expect(page.native.value).toBe("2024-02-08");
    expect(page.answers()).toEqual({ birth: "2024-02-08" });
    expect(page.fetch).toHaveBeenCalledTimes(1);
  });
}

it("reads an already-resolved country when the input pack loads later", async () => {
  const page = await visit(date(looks[1], "by_country"), { latePack: "l1-inputs" });
  expect(page.host).toBeNull();
  expect(page.readCountry()).toBeUndefined();
  await page.country("US");
  await page.loadLatePack();
  page.checkOrder(monthFirst);
  expect(page.fetch).toHaveBeenCalledTimes(1);
});

it.each([null, new Error("offline")])("keeps the navigator's year-first order when country is unavailable (%s)", async result => {
  const page = await visit(date(looks[0], "by_country"), { lang: "", language: "ja-JP" });
  const yearFirst = ["Year", "Month", "Day"];
  page.checkOrder(yearFirst);
  page.enter("Year", "2024");
  expect(page.field("Month").focused).toBe(true);
  await page.country(result);
  page.checkOrder(yearFirst);
  page.enter("Month", "02");
  page.enter("Day", "29");
  expect(page.answers()).toEqual({ birth: "2024-02-29" });
});

it.each([
  { lang: "zh-u-ca-chinese", labels: ["Year", "Month", "Day"] },
  { lang: "en_US", labels: monthFirst },
])("orders all three fields with document language $lang and no visitor country", async ({ lang, labels }) => {
  const page = await visit(date(looks[0], "by_country"), { lang, language: "en-US" });
  await page.country(null);
  page.checkOrder(labels);
});

it("uses the country's full Intl field sequence, including year-first layouts, without changing a completed answer", async () => {
  const page = await visit(date(looks[0], "by_country"));
  page.enter("Day", "28"); page.enter("Month", "02"); page.enter("Year", "2024");
  expect(page.answers()).toEqual({ birth: "2024-02-28" });
  await page.country("CA");
  const fields = new Intl.DateTimeFormat("en-CA").formatToParts().map(p => p.type)
    .filter(type => type === "year" || type === "month" || type === "day");
  page.checkOrder(fields.map(key => key[0]!.toUpperCase() + key.slice(1)));
  expect(page.field("Day").value).toBe("28");
  expect(page.answers()).toEqual({ birth: "2024-02-28" });
});

it.each(looks)("keeps the published %s markup byte-for-byte when date_order is absent", async look => {
  const node = date(look);
  const published = await visit(node, { lang: "en-US", publishedInputs: true });
  const page = await visit(node, { lang: "en-US" });
  expect(page.host!.innerHTML).toBe(published.host!.innerHTML);
  page.checkOrder(dayFirst);
  expect(page.fetch).not.toHaveBeenCalled();
});

it("leaves the one-box date picker under browser control", async () => {
  const classic = screen(date());
  expect(usesDynamic(classic.config)).toBe(false);
  const node = date(undefined, "by_country");
  expect(screen(node).html).toBe(classic.html);
  const page = await visit(node);
  expect(page.host).toBeNull();
  expect(page.native.hasAttribute("aria-hidden")).toBe(false);
  page.native.value = "2024-02-29"; page.native.fire("input");
  expect(page.answers()).toEqual({ birth: "2024-02-29" });
  expect(page.fetch).not.toHaveBeenCalled();
});
