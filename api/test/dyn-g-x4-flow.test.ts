// X4 P7: Flow > Screens > "The quiz ends after this screen" (one screen, picked).
import { setImmediate as settleRequests } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { registerL12FlowTab } from "../src/admin/leadgen/dynamic/l12/flow-tab";
import { dynQuoteTabs, type DynQuoteTab } from "../src/admin/leadgen/dynamic/slots";
import { flowArea } from "../src/public/leadgen/dynamic/l12/area";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const flowUrl = "/api/admin/leadgen/dyn/l12/flow?quote_id=41";
const screens = [{ public_id: "lgs_review", name: "Review" }, { public_id: "lgs_paywall", name: "Paywall" }];

describe("Flow settings: quiz_end", () => {
  it("accepts one picked screen and publishes it; refuses a second or a non-true value", () => {
    const settings = { v: 1, screens: [{ section: "lgs_review", quiz_end: true }, { section: "lgs_paywall", report_name: "paywall" }] };
    expect(flowArea.validate(settings)).toEqual([]);
    expect(flowArea.project(settings)).toEqual({ v: 1, screens: [
      { section: "lgs_review", quiz_end: true }, { section: "lgs_paywall", report_name: "paywall" },
    ] });
    expect(flowArea.validate({ v: 1, screens: [{ section: "a", quiz_end: true }, { section: "b", quiz_end: true }] })
      .map(issue => issue.code)).toEqual(["duplicate_quiz_end"]);
    expect(flowArea.validate({ v: 1, screens: [{ section: "a", quiz_end: false }] }).map(issue => issue.code))
      .toEqual(["invalid_quiz_end"]);
  });

  it("publishes byte-identical Flow settings when no screen is picked", () => {
    const settings = { v: 1, screens: [{ section: "lgs_review", report_name: "review", back: "lgs_paywall" }] };
    expect(JSON.stringify(flowArea.project(settings)))
      .toBe('{"v":1,"screens":[{"section":"lgs_review","back":"lgs_paywall","report_name":"review"}]}');
  });
});

describe("Flow tab: The quiz ends after this screen", () => {
  let tab: DynQuoteTab;
  beforeAll(() => {
    __resetDynamicRegistryForTests();
    registerL12FlowTab();
    tab = dynQuoteTabs().find(entry => entry.key === "flow")!;
  });
  afterAll(__resetDynamicRegistryForTests);

  async function open(settings: unknown) {
    const document = miniDocument(`<div id="lg-quote-editor" data-quote-public-id="lgq_walk">${
      await tab.render({ db: {} as D1Database, quoteId: 41 })}</div>`);
    const panel = document.querySelector("section[data-l12-flow]")!;
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url === flowUrl && (init.method ?? "GET") === "GET") {
        return Response.json({ settings, screens, activations: [], has_signing_key: true });
      }
      if (url === flowUrl && init.method === "PUT") return Response.json({ settings: JSON.parse(String(init.body)) });
      return Response.json({ items: [] });
    });
    runInNewContext(tab.script!, { document, fetch, navigator: { clipboard: { writeText: async () => {} } } });
    await settleRequests();
    const box = (name: string) => panel.querySelectorAll("input").find(input => input.getAttribute("aria-label") === "The quiz ends after " + name)!;
    const save = async () => {
      panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
      panel.querySelectorAll("button").find(node => node.textContent === "Save flow settings")!.click();
      await settleRequests();
      return fetch.mock.calls.filter(([, init]) => init?.method === "PUT").map(([, init]) => JSON.parse(String(init?.body)));
    };
    return { panel, box, save };
  }

  it("shows one picked checkbox per screen, ticks the saved one, keeps one ticked and saves it", async () => {
    const { panel, box, save } = await open({ v: 1, screens: [{ section: "lgs_review", quiz_end: true }] });
    expect(panel.textContent).toContain("The quiz ends after this screen");
    const review = box("Review") as MiniNode;
    const paywall = box("Paywall") as MiniNode;
    expect([review.getAttribute("type"), review.checked, paywall.checked]).toEqual(["checkbox", true, false]);
    paywall.checked = true;
    paywall.fire("change");
    expect([review.checked, paywall.checked]).toEqual([false, true]);
    expect(await save()).toEqual([{ v: 1, screens: [{ section: "lgs_paywall", quiz_end: true }] }]);
  });

  it("saves no screen row when nothing is ticked", async () => {
    const { panel, save } = await open({ v: 1 });
    // INT-F10 ruling: no-op save writes nothing; a real edit with nothing ticked still sends no screen row.
    expect(await save()).toEqual([]);
    panel.querySelector('[name="codes"]')!.checked = true;
    expect(await save()).toEqual([{ v: 1, codes: true }]);
  });
});
