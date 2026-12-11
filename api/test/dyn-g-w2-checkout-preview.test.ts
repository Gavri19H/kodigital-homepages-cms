// Gap fix W2 item 3 (B2-G5): the Checkout part's editor preview listed only 4-Week and
// 12-Week although "Show 1-Week" was ticked. The Studio canvas must list what the visitor
// will see: the offer's plans in offer order, without the unticked ones.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import { renderCheckoutSkeleton } from "../src/public/leadgen/dynamic/l9/model";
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
