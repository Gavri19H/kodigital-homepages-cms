import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime, buildRuntimeBundle } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { evaluateTree } from "../src/public/leadgen/dynamic/l1/calc";
import { matchRuleGroups } from "../src/public/leadgen/dynamic/l1/cond";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const year = String(new Date().getFullYear());
const july = year + "-07-01";
const required = "This field is required.";
const enabled = { add_no_specific: true };
const looks = ["native", "day_month_year_boxes", "scroll_wheels", "calendar_on_page", "year_only"] as const;

function date(settings?: Record<string, unknown>, field = "target"): LeadgenComponentNode {
  return {
    type: "DateQuestion", question_id: "q_" + field, internal_field: field, required: true,
    props: { min: july, max: year + "-07-31", ...(settings && { dyn: { date_look: settings } }) },
  };
}

function screens(parts: LeadgenComponentNode[]) {
  const resolved = makeResolved(["dates", "next"].map(public_id => ({ public_id, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  const next = { type: "ContinueButton", question_id: "continue", props: { label: "Continue" } };
  const back = { type: "BackButton", question_id: "back", props: { label: "Back" } };
  [[...parts, next], [back]].forEach((components, i) => Object.assign(resolved.sections[i]!.section, {
    content_json: JSON.stringify({ components }), continue_mode: "button",
  }));
  const design = getFunnelDesign();
  return { config: buildPublicConfig(resolved, design), markup: renderVariantSectionsHtml(resolved.sections, design, null) };
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
let original: ReturnType<typeof screens>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  original = screens([date()]);
  registerDynamicLanes([l1]);
  assets = await buildDynamicRuntime(); // Use the engine and pack from this checkout, built in memory.
});
afterAll(__resetDynamicRegistryForTests);

async function visit(parts: LeadgenComponentNode[]) {
  const { config, markup } = screens(parts);
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' + markup +
    '</main><script id="lg-config" type="application/json">' + JSON.stringify(config).replace(/</g, "\\u003c") + "</script></body></html>");
  document.readyState = "loading";
  // DOM operations used by the native date, its proxy and its optional Clear button.
  function wire(el: MiniNode) {
    return Object.assign(el, {
      ownerDocument: document, dataset: {}, type: el.getAttribute("type"),
      contains: (child: MiniNode) => child === el || el.all().includes(child),
      dispatchEvent(event: Event) { expect(event.bubbles).toBe(true); el.fire(event.type); return true; },
      after(sibling: MiniNode) {
        const parent = el.parentNode!;
        parent.childNodes.splice(parent.childNodes.indexOf(el) + 1, 0, sibling);
        sibling.parentNode = parent;
      },
      replaceChild(next: MiniNode, old: MiniNode) {
        const index = el.childNodes.indexOf(old);
        el.removeChild(old);
        el.childNodes.splice(index, 0, next);
        next.parentNode = el;
        return old;
      },
    });
  }
  document.root.all().forEach(wire);
  const create = document.createElement;
  document.createElement = tag => wire(create(tag));
  const window = Object.assign(new EventTarget(), {
    __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown>; getState(): { section_index: number } } | undefined,
  });
  const warn = vi.fn();
  const sandbox = createContext({
    document, window, location: new URL("https://preview.invalid/"), crypto, URLSearchParams, Event, CustomEvent,
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, CSS: { escape: String },
    addEventListener: vi.fn(), dispatchEvent: vi.fn(), setTimeout: vi.fn(), clearTimeout: vi.fn(), console: { ...console, warn },
    queueMicrotask, // every browser has it; the shown date's Clear button waits for it (l1/client/inputs.ts)
  });
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  for (const name of packsFor(config).first) runInContext(assets.packs[name]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  expect(warn).not.toHaveBeenCalled();
  const find = (selector: string) => document.querySelector(selector)!;
  return {
    document, find, answers: () => window.__LG_ENGINE__!.getAnswers(), index: () => window.__LG_ENGINE__!.getState().section_index,
    next: () => find("[data-lg-continue]").click(), back: () => find("[data-lg-back]").click(),
    error: (field = "target") => find(`[data-lg-error-for="${field}"]`),
    setChecked(checked: boolean) {
      const box = find('input[type="checkbox"]');
      expect(box, "No specific date checkbox").toBeTruthy();
      box.checked = checked;
      box.fire("change");
    },
  };
}

it("accepts a boolean and up to 60 characters of label text on Date parts only", () => {
  const group = dynOptionGroups().find(g => g.key === "date_look")!;
  expect(group.forTypes).toEqual(["DateQuestion"]);
  const longest = "🌻".repeat(60);
  const settings = { ...enabled, no_date_label: longest, look: "year_only" };
  const node = date(settings);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(projectSectionComponents([node])[0]!.dyn?.date_look).toEqual(settings);
  expect(packsFor(screens([node]).config).first).toEqual(["l1-inputs"]);
  for (const [key, value] of [["add_no_specific", "true"], ["no_date_label", 7], ["no_date_label", longest + "!"]] as const) {
    const part = date({ [key]: value });
    expect(validateSectionContent({ components: [part] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.date_look." + key,
    }));
    expect(projectSectionComponents([part])[0]!.dyn).toBeUndefined();
  }
  expect(projectSectionComponents([{ ...node, type: "FreeTextQuestion" }])[0]!.dyn).toBeUndefined();
});

it("keeps classic date markup, pack selection, required copy and runtime bytes when the answer is absent or off", async () => {
  expect((await buildRuntimeBundle()).js === LEADGEN_RUNTIME_JS).toBe(true);
  for (const settings of [undefined, { no_date_label: "Later" }, { add_no_specific: false, no_date_label: "Later" }]) {
    const { config, markup } = screens([date(settings)]);
    expect(markup).toBe(original.markup);
    expect(config).toEqual(original.config);
    expect(usesDynamic(config)).toBe(false);
    expect(packsFor(config)).toEqual({ first: [], later: [] });
    const page = await visit([date(settings)]);
    expect(page.find('input[type="checkbox"]')).toBeNull();
    page.next();
    expect(page.index()).toBe(0);
    expect(page.error().textContent).toBe(required);
  }
  const page = await visit([date({ look: "year_only", add_no_specific: false })]);
  expect(page.find('[aria-label="Year"]')).toBeTruthy();
  expect(page.find('input[type="checkbox"]')).toBeNull();
});

it("renders the custom label as text and waives only this Date's required failure", async () => {
  const label = 'Later <b>day & "time"</b>';
  const page = await visit([date({ ...enabled, no_date_label: label }), date(undefined, "other")]);
  const row = page.find('input[type="checkbox"]')?.closest("label");
  expect(row?.textContent).toBe(label);
  expect(row!.innerHTML).toContain('Later &lt;b&gt;day &amp; "time"&lt;/b&gt;');
  expect(row!.classList.contains("lg-btn-answer")).toBe(true);
  expect(page.answers()).toEqual({});
  page.next();
  expect(page.error().textContent).toBe(required);
  page.setChecked(true);
  expect(page.error().hidden).toBe(true);
  page.next();
  expect(page.index()).toBe(0);
  expect(page.error().textContent).toBe("");
  expect(page.error("other").textContent).toBe(required);
  expect(page.answers()).toEqual({ target: "" });
  const other = page.find('input[data-lg-field="other"]');
  other.value = july;
  other.fire("input");
  page.setChecked(false);
  page.next();
  expect(page.index()).toBe(0);
  expect(page.error().textContent).toBe(required);
  page.setChecked(true);
  page.next();
  expect(page.index()).toBe(1);
  expect(page.error().hidden).toBe(true);
});

it.each(looks)("clears, dims and restores the %s date control through Continue and Back", async look => {
  const page = await visit([date(look === "native" ? enabled : { ...enabled, look })]);
  const box = page.find('input[type="checkbox"]');
  expect(box?.closest("label")?.textContent).toBe("No specific date");
  expect(box.checked).toBe(false);
  const input = page.find('input[type="date"]');
  function pick() {
    if (look === "native") {
      input.value = july;
      input.fire("change");
    } else if (look === "calendar_on_page") {
      page.find(`button[aria-label="${july}"]`).click();
    } else {
      const segments = look === "year_only" ? [["Year", year]] : [["Day", "01"], ["Month", "07"], ["Year", year]];
      for (const [label, value] of segments) {
        const control = page.find(`[aria-label="${label}"]`);
        if (look === "scroll_wheels") control.querySelector(`[data-value="${value}"]`)!.click();
        else { control.value = value!; control.fire("input"); }
      }
    }
  }
  function dateOpacity() {
    const css = page.document.getElementById("lg-dyn-l1-inputs")!.textContent;
    const { visible } = visiblePage(css, page.document.getElementById("lg-funnel-root")!.innerHTML);
    const control = visible.find(n => look === "native" ? n.el.attrs.get("type") === "date" : n.el.attrs.get("data-look") === look);
    expect(control).toBeDefined();
    return Number(control!.style.get("opacity")?.value ?? 1);
  }
  pick();
  expect(page.answers().target).toBe(july);
  page.setChecked(true);
  expect(input.value).toBe("");
  expect(page.answers()).toEqual({ target: "" });
  expect(dateOpacity()).toBeLessThan(1);
  const answer = () => page.answers().target;
  expect(matchRuleGroups({ groups: [{ field: "target", op: "neq", value: "" }] }, answer)).toBe(false);
  expect(evaluateTree({ op: "year_of", args: [{ var: "answer:target" }] }, answer, { now: 0 })).toBeUndefined();
  page.next();
  expect(page.index()).toBe(1);
  expect(page.error().hidden).toBe(true);
  page.back();
  expect(page.index()).toBe(0);
  expect(box.checked).toBe(true);
  pick();
  expect(box.checked).toBe(false);
  expect(dateOpacity()).toBe(1);
  expect(input.value).toBe(july);
  expect(page.answers().target).toBe(july);
  page.next();
  expect(page.index()).toBe(1);
});

it("keeps date bounds and the Clear button's ordinary required check after replacing the no-date answer", async () => {
  const node = date({ ...enabled, look: "year_only" });
  Object.assign(node.props!.dyn as object, { input_look: { clear_button_box: true } });
  const page = await visit([node]);
  page.setChecked(true);
  const proxy = page.find('[aria-label="Year"]');
  proxy.value = String(Number(year) - 1);
  proxy.fire("input");
  page.next();
  expect(page.index()).toBe(0);
  expect(page.error().hidden).toBe(false);
  expect(page.error().textContent).toContain(july);
  page.find('button[aria-label="Clear"]').click();
  expect(proxy.value).toBe("");
  expect(page.find('input[type="checkbox"]').checked).toBe(false);
  page.next();
  expect(page.error().textContent).toBe(required);
});
