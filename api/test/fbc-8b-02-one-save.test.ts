import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import type { ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-types";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Style = "numbered" | "dyn_sections" | "dyn_counter";
const endpoint = "/api/admin/leadgen/dyn/l6/progress?quote=18";
const screen = { section_public_id: "welcome", name: "Welcome", position: 1 };

beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

function openEditor(style: Style, settings: ProgressSettings | null = null) {
  const frame = { progress: { style } };
  const boot = { frame: { frame_config: frame, effective_frame: frame } };
  const document = miniDocument(`<html><body><button type="button" id="lg-variant-save">Save</button>
    ${renderTemplatesTabPanel(true, [])}
    <script type="application/json" id="lg-quote-data">${JSON.stringify(boot)}</script></body></html>`);
  const watchers = new Map<MiniNode, () => void>();
  class MutationObserver {
    constructor(private notify: () => void) {}
    observe(target: MiniNode, options: { attributeFilter: string[] }) {
      if (options.attributeFilter.includes("hidden")) watchers.set(target, this.notify);
    }
  }
  let revision = 1;
  const write = vi.fn((value: ProgressSettings) => Response.json(value));
  const progressFetch = vi.fn(async (path: string, init?: RequestInit) => {
    expect(path).toBe(endpoint);
    if (init?.method === "PUT") {
      const value: ProgressSettings = JSON.parse(String(init.body));
      const response = write(value);
      if (response.ok) {
        settings = value;
        revision++;
      }
      return response;
    }
    return Response.json({ screens: [screen], settings }, { headers: { ETag: `W/"${revision}"` } });
  });
  const fetch = (path: string, init?: RequestInit) => path.startsWith("/api/admin/leadgen/dyn/l6/progress")
    ? progressFetch(path, init) : Promise.resolve(Response.json({ items: [] }));
  const location = { pathname: "/admin/leadgen/quotes/18/edit", hash: "" };
  const window = { location, fetch, setTimeout: vi.fn(), clearTimeout: vi.fn(), addEventListener: vi.fn() };
  runInNewContext(document.querySelector("script")!.textContent, { document, window, location, fetch, MutationObserver });

  function choose(next: Style) {
    const previous = new Map(Array.from(watchers.keys(), block => [block, block.hidden]));
    const radios = document.querySelectorAll("#lg-tpl-progress-types input");
    for (const radio of radios) radio.checked = radio.value === next;
    radios.find(radio => radio.checked)!.fire("change");
    for (const [block, notify] of watchers) {
      if (previous.get(block) !== block.hidden) notify();
    }
  }
  return {
    document, choose, write, progressFetch, save: document.getElementById("lg-variant-save")!,
    block: (key: Style) => document.querySelector(`[data-dyn-progress-controls="${key}"]`)!,
    methods: () => progressFetch.mock.calls.map(([, init]) => init?.method ?? "GET"),
  };
}

async function ready(block: MiniNode) {
  await vi.waitFor(() => expect(block.querySelector("[data-l6-fields]")!.disabled).toBe(false));
}

function setLabel(block: MiniNode, text: string) {
  const field = block.querySelector("[data-l6-label]")!;
  field.value = text;
  field.fire("input");
}

const settle = () => new Promise<void>(resolve => setImmediate(resolve));

it("opens the numbered-style fixture for funnel 18 with one Save and sends no progress request on Save", async () => {
  const editor = openEditor("numbered");
  const panel = editor.document.querySelector('[data-tplbox-panel="progress"]')!;
  expect(editor.document.getElementById("lg-tpl-progress-numbered-note")!.classList.contains("lg-hidden")).toBe(false);
  expect(editor.block("dyn_sections").hidden).toBe(true);
  expect(editor.block("dyn_counter").hidden).toBe(true);
  expect(panel.querySelector("[data-l6-save]")).toBeNull();
  expect(panel.querySelectorAll("button").filter(button => /save/i.test(button.textContent))).toHaveLength(0);
  editor.save.click();
  await settle();
  expect(editor.progressFetch).not.toHaveBeenCalled();
});

it("retries a failed screen load from the page Save without writing the counter defaults", async () => {
  const editor = openEditor("numbered");
  editor.progressFetch.mockResolvedValueOnce(Response.json({ error: "Screens unavailable." }, { status: 503 }));
  editor.choose("dyn_counter");
  const block = editor.block("dyn_counter");
  await vi.waitFor(() => expect(block.querySelector("[data-l6-status]")!.textContent).toContain("Screens unavailable."));
  editor.save.click();
  await ready(block);
  editor.save.click();
  await settle();
  expect(editor.methods()).toEqual(["GET", "GET"]);
});

it("skips untouched defaults and reverted edits, then saves a changed section label only once", async () => {
  const sibling = { hide_on: [screen.section_public_id] };
  const editor = openEditor("dyn_sections", { counter: sibling });
  const block = editor.block("dyn_sections");
  await ready(block);
  editor.save.click();
  const original = block.querySelector("[data-l6-label]")!.value;
  setLabel(block, "Draft");
  setLabel(block, original);
  editor.save.click();
  await settle();
  expect(editor.methods()).toEqual(["GET"]);

  setLabel(block, "About you");
  await settle();
  expect(editor.methods()).toEqual(["GET"]);
  editor.save.click();
  editor.save.click();
  await vi.waitFor(() => expect(block.querySelector("[data-l6-status]")!.textContent).toBe("Saved progress sections."));
  expect(editor.write.mock.calls).toEqual([[{
    sections: { segments: [{ label: "About you", screens: ["welcome"] }], hide_on: [], hide_unmapped: false, count_current: false },
    counter: sibling,
  }]]);
  editor.save.click();
  await settle();
  expect(editor.methods()).toEqual(["GET", "GET", "PUT"]);
});

it("flushes edits to both styles in order from one click, preserving the first write in the second", async () => {
  const editor = openEditor("dyn_sections");
  const sections = editor.block("dyn_sections");
  await ready(sections);
  setLabel(sections, "Your plan");
  editor.choose("dyn_counter");
  const counter = editor.block("dyn_counter");
  await ready(counter);
  const hide = counter.querySelector("[data-l6-hide-on] input")!;
  hide.checked = true;
  hide.fire("change");
  expect(editor.methods()).toEqual(["GET", "GET"]);
  editor.save.click();
  await vi.waitFor(() => expect(counter.querySelector("[data-l6-status]")!.textContent).toBe("Saved progress counter."));
  const expected = { segments: [{ label: "Your plan", screens: ["welcome"] }], hide_on: [], hide_unmapped: false, count_current: false };
  expect(editor.write.mock.calls).toEqual([[{ sections: expected }], [{ sections: expected, counter: { hide_on: ["welcome"] } }]]);
  expect(editor.methods()).toEqual(["GET", "GET", "GET", "PUT", "GET", "PUT"]);
  const puts = editor.progressFetch.mock.calls.filter(([, init]) => init?.method === "PUT");
  expect(puts.map(([, init]) => new Headers(init?.headers).get("If-Match"))).toEqual(['W/"1"', 'W/"2"']);
});

it("shows a failed write even after switching styles and retries the unsaved draft from the page Save", async () => {
  const editor = openEditor("dyn_sections");
  const block = editor.block("dyn_sections");
  await ready(block);
  const status = block.querySelector("[data-l6-status]")!;
  setLabel(block, "Overview");
  editor.choose("numbered");
  editor.write.mockReturnValueOnce(Response.json({ issues: [{ message: "Check the segment label." }] }, { status: 400 }));
  editor.save.click();
  await vi.waitFor(() => expect(status.textContent).toMatch(/could not save progress sections.*Check the segment label/i));
  expect(status.closest("[hidden]")).toBeNull();
  expect(block.querySelector("[data-l6-label]")!.value).toBe("Overview");
  editor.save.click();
  await vi.waitFor(() => expect(status.textContent).toBe("Saved progress sections."));
  expect(editor.write.mock.calls[1]).toEqual(editor.write.mock.calls[0]);
  expect(editor.methods()).toEqual(["GET", "GET", "PUT", "GET", "PUT"]);
});
