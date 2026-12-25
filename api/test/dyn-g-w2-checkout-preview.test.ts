// Gap fix W2 item 3 (B2-G5): the Checkout part's editor preview listed only 4-Week and
// 12-Week although "Show 1-Week" was ticked. The Studio canvas must list what the visitor
// will see: the offer's plans in offer order, without the unticked ones.
import { runInNewContext } from "node:vm";
import { chromium, type Browser } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import { ADDON_PREVIEW_CSS, projectCheckout, renderCheckoutSkeleton, renderPricedCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const catalogue = {
  auctions: [],
  offers: [{ id: offer, name: "Walk", products: [
    { key: "1_week", name: "1-Week Plan", addon: false },
    { key: "4_week", name: "4-Week Plan", addon: false },
    { key: "12_week", name: "12-Week Plan", addon: false },
    { key: "coaching", name: "Coaching", addon: true },
  ] }],
};

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l9]);
});
afterEach(__resetDynamicRegistryForTests);

function studio(props: Record<string, unknown>) {
  const node = { type: "Checkout", question_id: "plans", props: { source: { offer }, ...props } };
  const group = dynInspectorGroups().find(entry => entry.key === "checkout")!;
  const document = miniDocument('<body><div data-dyn-group="checkout">' + group.html() + "</div></body>");
  const canvas = miniDocument(`<body><div id="lg-studio-canvas-render"><div data-question-id="plans">
    <div data-lg-dyn="Checkout" data-lg-dyn-id="plans">${renderCheckoutSkeleton(node)}</div></div></div></body>`);
  const frame = { contentDocument: canvas, addEventListener: vi.fn() };
  const byId = document.getElementById;
  document.getElementById = id => id === "lg-studio-canvas-frame" ? frame as never : byId(id);
  const observers: (() => void)[] = [];
  const fetch = vi.fn(async () => Response.json(catalogue));
  // X5: the full editor (?inspector=2) draws this group with its v2 script; the flag-off Studio keeps its bytes.
  runInNewContext("(function () {\n" + (group.v2Script ?? group.script) + "\n}());", {
    window: { __LG_STUDIO_DYN__: { group: vi.fn() }, location: new URL("https://studio.example/") }, document, URLSearchParams,
    state: { content: { components: [{ type: "Stack", question_id: "box", children: [node] }] } },
    walkTree(list: { children?: unknown[] }[], depth: number, visit: (node: unknown) => void) {
      const walk = (items: { children?: unknown[] }[]) => items.forEach(item => {
        visit(item);
        if (item.children) walk(item.children as never);
      });
      walk(list);
    },
    fetch, Event, MutationObserver: class { constructor(run: () => void) { observers.push(run); } observe() {} },
  });
  const rows = () => canvas.querySelectorAll("[data-l9-preview-plan]").map(row =>
    [row.querySelectorAll("span")[0]!.textContent, row.hasAttribute("data-picked"), row.querySelectorAll("span")[1]?.textContent]);
  return { canvas, rows, fetch, observers, node };
}

it("lists every shown plan of the offer, in offer order with the offer's names", async () => {
  const ui = studio({ picked_first: "4_week", most_popular: "12_week", items: { "4_week": { note: "Balanced" } }, show: { plans: true, summary: true } });
  // The server draws only the plans the settings name.
  await vi.waitFor(() => expect(ui.rows()).toEqual([
    ["1-Week Plan", false, "— per day"],
    ["4-Week PlanBalanced", true, "— per day"],
    ["12-Week PlanMost popular", false, "— per day"],
  ]));
  expect(ui.fetch).toHaveBeenCalledTimes(1);
  expect(ui.canvas.querySelector('[data-l9-preview-part="summary"] .l9-preview-pair span')!.textContent).toBe("4-Week Plan");
});

it("leaves out an unticked plan and uses a renamed plan's own name", async () => {
  const ui = studio({ products: ["12_week", "1_week"], items: { "1_week": { name: "Starter" } } });
  // W2-C: the stored list is also the order the visitor sees ("Order: as listed above"); the first one is picked.
  await vi.waitFor(() => expect(ui.rows()).toEqual([
    ["12-Week Plan", true, "— per day"],
    ["Starter", false, "— per day"],
  ]));
});

it("lists the add-ons for a One-tap Checkout and repaints after the canvas is redrawn", async () => {
  const ui = studio({ mode: "one_tap" });
  await vi.waitFor(() => expect(ui.rows()).toEqual([["Coaching", true, "—"]]));
  const render = ui.canvas.getElementById("lg-studio-canvas-render")!;
  render.textContent = "";
  // The operator switched the part to Buy; the island redraws the canvas from the model.
  (ui.node.props as Record<string, unknown>).mode = "buy";
  const redrawn = miniDocument(`<div data-lg-dyn="Checkout" data-lg-dyn-id="plans">${renderCheckoutSkeleton(ui.node)}</div>`);
  render.appendChild(redrawn.root.querySelector("[data-lg-dyn]")!);
  ui.observers.forEach(run => run());
  expect(ui.rows().map(([name]) => name)).toEqual(["1-Week Plan", "4-Week Plan", "12-Week Plan"]);
  expect(ui.fetch).toHaveBeenCalledTimes(1);
});

// The canvas and Preview follow the page: the picked plan's look and the add-on's own looks (60-offers.js Picked plan, Skip as).
const prices = { picked: "4_week", version: "", products: [["1_week", "1-Week"], ["4_week", "4-Week"], ["12_week", "12-Week"]]
  .map(([key, name]) => ({ key: key!, name: name!, total: "$20.00", price: "$1.00" })) };
const priced = (props: Record<string, unknown>, theme?: Record<string, unknown>) => renderPricedCheckout(
  projectCheckout({ type: "Checkout", question_id: "plans", props: { source: { offer }, ...props } }).props, { ...prices, theme } as never);
const unpriced = async (props: Record<string, unknown>) => {
  const drawn = studio({ picked_first: "4_week", ...props });
  await vi.waitFor(() => expect(drawn.rows().length).toBeGreaterThan(0));
  await vi.waitFor(() => expect(drawn.fetch).toHaveBeenCalled());
  await new Promise(resolve => setTimeout(resolve, 20));
  const css = drawn.canvas.getElementById("lg-l9-preview-looks")?.textContent ?? "";
  return `<style>${css}</style><div class="studio-canvas-render">${drawn.canvas.querySelector('[data-lg-dyn="Checkout"]')!.innerHTML}</div>`;
};
let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); }, 60_000);
afterAll(async () => { await browser?.close(); });
async function read(html: string, width: number) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  try {
    await page.setContent(`<body style="--lg-space-xs:4px;--lg-space-sm:8px;--lg-space-md:12px;--lg-radius-md:10px;--lg-role-border:#ccc;--lg-role-card_background:#fff;--lg-role-accent:#06c;font:16px/18px Arial">${html}</body>`);
    return await page.evaluate(() => {
      const w = globalThis as any, all = (sel: string) => [...w.document.querySelectorAll(sel)] as any[];
      const skip = all("[data-l9-skip]")[0] ?? all('[data-l9-preview-part="payment"] > span')[0], box = skip && w.getComputedStyle(skip);
      return {
        marks: all("[data-l9-preview-plan]").map(row => w.getComputedStyle(row, "::after").content),
        skip: skip && { height: skip.getBoundingClientRect().height, corner: box.borderRadius, line: box.borderTopWidth },
      };
    });
  } finally { await page.close(); }
}
const ticks = ["none", '"✓"', "none"];
for (const width of [390, 1280]) {
  it(`Picked plan Tick: only the picked card has the tick, ${width}`, async () => {
    const own = { plan_cards_look: { selected: "tick" }, picked_first: "4_week" };
    expect((await read(priced(own), width)).marks).toEqual(ticks);
    expect((await read(priced({}, { selected: "tick" }), width)).marks).toEqual(ticks);
    expect((await read(priced({ plan_cards_look: { selected: "outline" } }, { selected: "tick" }), width)).marks).toEqual(["none", "none", "none"]);
    expect((await read(await unpriced(own), width)).marks).toEqual(ticks);
  });
  it(`Skip as Button: a box 36 px high with 10 px corners; without it a plain text, ${width}`, async () => {
    const own = { mode: "one_tap", addon_look: { skip_as: "button" } };
    for (const html of [priced(own), await unpriced(own)])
      expect((await read(html, width)).skip).toEqual({ height: 36, corner: "10px", line: "1px" });
    expect((await read(priced({ mode: "one_tap" }), width)).skip.line).toBe("0px");
  });
}
it("the line under the button and Plain price lines also reach the canvas, with the page's own rules", async () => {
  const html = priced({ mode: "one_tap", addon_look: { under_button: "One payment", lines_look: "plain" } });
  expect(html).toContain("<p data-l9-under-button>One payment</p>");
  expect(html).toContain('data-l9-addon-lines="plain"');
  const { installAddonLookStyle } = await vi.importActual<{ installAddonLookStyle(): void }>("../src/public/leadgen/dynamic/l9/client/style");
  const doc = miniDocument("<html><head></head><body></body></html>");
  vi.stubGlobal("document", doc);
  try { installAddonLookStyle(); } finally { vi.unstubAllGlobals(); }
  expect(doc.getElementById("lg-l9-addon-look")!.textContent).toBe(ADDON_PREVIEW_CSS);
});
it("the skeleton in the visitor's page carries none of the editor's looks", () => {
  const html = renderCheckoutSkeleton({ type: "Checkout", question_id: "plans", props: { mode: "one_tap", source: { offer },
    plan_cards_look: { selected: "tick" }, addon_look: { skip_as: "button", under_button: "One payment" } } });
  expect(html).not.toMatch(/data-l9-(preview-selected|skip-button|under-button)/);
});
