// FULL-FC (P13 visitor proof, canvas): the V2 Studio canvas (studio/preview.ts: a script-less srcdoc of the section,
// iframe.studio-preview-canvas) showed the Checkout's plans as nothing at all: the server's plan preview is hidden
// unless it sits in the classic .studio-canvas-render, and the l9 Studio script painted only the classic canvas frame.
// The canvas must list what the visitor will see (dyn-g-w2-checkout-preview): the offer's plans, the picked one marked.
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

it("paints the offer's plans, picked one marked, on the V2 preview canvas and shows the preview there", async () => {
  const node = { type: "Checkout", question_id: "plans", props: { source: { offer }, picked_first: "4_week", show: { plans: true } } };
  const group = dynInspectorGroups().find(entry => entry.key === "checkout")!;
  const document = miniDocument('<body><div data-dyn-group="checkout">' + group.html() + "</div></body>");
  // No classic canvas frame: only the V2 preview canvas, as the V2 Studio shows it.
  const canvas = miniDocument(`<html><head></head><body><section data-lg-section data-lg-section-id="lgs_paywall">
    <div data-lg-dyn="Checkout" data-lg-dyn-id="plans">${renderCheckoutSkeleton(node)}</div></section></body></html>`);
  const frame = { tagName: "IFRAME", contentDocument: canvas, classList: { contains: (name: string) => name === "studio-preview-canvas" } };
  const all = document.querySelectorAll;
  document.querySelectorAll = (selector: string) => selector === "iframe.studio-preview-canvas" ? [frame as never] : all(selector);
  const listeners: ((event: { target: unknown }) => void)[] = [];
  const add = document.addEventListener;
  document.addEventListener = ((type: string, fn: never) => { if (type === "load") listeners.push(fn); else add(type, fn); }) as never;
  const fetch = vi.fn(async () => Response.json(catalogue));
  // X5: the full editor (?inspector=2) draws this group with its v2 script; the flag-off Studio keeps its bytes.
  runInNewContext("(function () {\n" + (group.v2Script ?? group.script) + "\n}());", {
    window: { __LG_STUDIO_DYN__: { group: vi.fn() }, location: new URL("https://studio.example/") }, document, URLSearchParams,
    state: { content: { components: [node] } },
    walkTree(list: { children?: unknown[] }[], _depth: number, visit: (item: unknown) => void) {
      const walk = (items: { children?: unknown[] }[]) => items.forEach(item => { visit(item); if (item.children) walk(item.children as never); });
      walk(list);
    },
    fetch, Event, MutationObserver: class { observe() {} },
  });
  // The preview canvas (re)loads its srcdoc.
  listeners.forEach(run => run({ target: frame }));
  const rows = () => canvas.querySelectorAll("[data-l9-preview-plan]").map(row =>
    [row.querySelectorAll("span")[0]!.textContent, row.hasAttribute("data-picked")]);
  await vi.waitFor(() => expect(rows()).toEqual([["1-Week Plan", false], ["4-Week Plan", true], ["12-Week Plan", false]]));
  const style = canvas.getElementById("lg-l9-v2-preview");
  expect(style?.textContent).toContain('[data-lg-dyn="Checkout"] [data-l9-preview][hidden]{display:grid');
  expect(fetch).toHaveBeenCalledTimes(1);
});
