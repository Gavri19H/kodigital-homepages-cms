// X6: behavioural test for the Studio row forwarders (studio-screen-actions.ts forward(), fixed in 2120701d "the
// Studio row forwarders read a select's options where the page DOM has no .options"). The Preview panel's "Preview in"
// row is drawn by the real catalogue renderer with its real binding; the Studio's own Preview in select is the real
// Preview module (studio/preview.ts), which fills its choices from the section's usage and remembers the pick. The
// forwarded row must offer the Studio select's choices, and a pick in the row must reach the Studio select and be
// stored exactly as the operator picking it there stores it.
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { renderControl } from "../src/admin/leadgen/inspector/render";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { STUDIO_SCREEN_ACTIONS_SCRIPT } from "../src/admin/leadgen/inspector/studio-screen-actions";
import { module as preview } from "../src/admin/leadgen/studio/preview";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const api = "/api/admin/leadgen";
const rowId = "fn-preview/preview/preview-in";

afterEach(() => { vi.useRealTimers(); });

it.each([true, false])("the Preview in row offers the Studio select's choices, and a pick there is applied and stored like the Studio's own (select.options available: %s)", async hasOptions => {
  vi.useFakeTimers();
  const control = CATALOGUE.find(entry => entry.id === "fn-preview")!.controls.find(item => item.id === rowId)!;
  const binding = Object.assign({}, ...SPEC_FILES.map(file => file.bindings))[rowId];
  expect(binding).toEqual({ kind: "action", action: "studio:preview:theme" });
  const document = miniDocument('<div data-module>' + preview.html({ sectionPublicId: "section", quoteId: null, live: false }) +
    '</div><div class="studio-cell-canvas"><div data-studio-canvas></div></div>' +
    '<div data-insp-root>' + renderControl(control, binding) + '</div>');
  const root = document.querySelector("[data-module]")!;
  const draft = { public_id: "section", content: { components: [] }, headline_text: "Start", subheadline_text: null, continue_mode: "button" };
  const studio = { state: () => ({ public_id: draft.public_id, content: draft.content }), draftSection: () => ({ ...draft }),
    on() {}, select: vi.fn() };
  // The section is placed in two funnels of one quote (the preview module's own data, as in fbc-2-05 FULL-FK).
  const quotes = [{ id: 16, public_id: "q16", quote_name: "Walk" }];
  const funnels = [{ public_id: "first", funnel_name: "A", variants: [{ public_id: "a", status: "active" }] },
    { public_id: "second", funnel_name: "B", variants: [{ public_id: "c", status: "active" }] }];
  const usage = [{ quote_id: 16, quote_public_id: "q16", funnel_public_id: "first", variant_public_id: "a" },
    { quote_id: 16, quote_public_id: "q16", funnel_public_id: "second", variant_public_id: "c" }];
  const requests = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.startsWith(api + "/quotes?")) return Response.json({ items: quotes, paging: { has_next: false } });
    if (url === api + "/quotes/q16/funnels") return Response.json({ items: funnels });
    if (url.endsWith("/usage")) return Response.json({ usage: { variants: usage, rules: [] } });
    if (url.endsWith("/activation")) return Response.json({ sites: [] });
    if (url.endsWith("/structure")) return Response.json({ funnels: [], shared_page: null });
    if (url === api + "/sections/preview") return Response.json({ preview: { css: "", html: "" } });
    throw new Error("Unexpected request " + url);
  });
  const stored = new Map<string, string>();
  const localStorage = { getItem: (key: string) => stored.get(key) ?? null, setItem: vi.fn((key: string, value: string) => { stored.set(key, value); }) };
  runInNewContext(preview.script, {
    document, setTimeout, clearTimeout,
    window: { __LG_INSPECTOR__: { module: (_key: string, impl: { mount(el: MiniNode, api: typeof studio): void }) => impl.mount(root, studio) },
      fetch: requests, localStorage },
  });
  await vi.runAllTimersAsync();
  const native = root.querySelector("[data-preview-in]")!;
  const choices = (select: MiniNode) => select.querySelectorAll("option").map(option => [option.value, option.textContent]);
  expect(choices(native).map(([value]) => value)).toEqual(["first", "second"]);
  expect(native.value).toBe("first");
  // mini-dom now supplies options. Reproduce the original missing-property case as well.
  const select = native as MiniNode & { options?: MiniNode[] };
  if (!hasOptions) delete select.options;
  if (hasOptions) expect(select.options).toEqual(native.querySelectorAll("option"));
  else expect(select.options).toBeUndefined();
  // A dispatched event runs the Studio select's own listeners (mini-dom has fire(), not dispatchEvent()).
  Object.assign(native, { dispatchEvent: (event: Event) => !native.fire(event.type).defaultPrevented });

  const actions = new Map<string, (ctx: unknown) => void>();
  runInNewContext(STUDIO_SCREEN_ACTIONS_SCRIPT, {
    document, Event, Promise,
    // The engine's inspector API (engine.ts) also offers readonly(); FIX-X4's Studio read-only lists register with it.
    window: { __LG_INSPECTOR__: { action: (id: string, handler: (ctx: unknown) => void) => actions.set(id, handler), readonly: () => {} },
      location: { search: "" } },
  });
  expect(actions.has("studio:preview:theme")).toBe(true);
  const row = document.querySelector(`[data-insp-control="${rowId}"] select`)!;
  // The row offers exactly the Studio select's choices and starts on its value.
  expect(choices(row)).toEqual(choices(native));
  expect(row.value).toBe("first");

  const before = requests.mock.calls.length;
  localStorage.setItem.mockClear();
  row.value = "second";
  row.fire("change");
  await vi.runAllTimersAsync();
  expect(native.value).toBe("second");
  expect(document.querySelector(`[data-insp-control="${rowId}"] [data-fl-note]`)).toBeNull();
  // The Studio stores the pick as when the operator picks it in the Studio select, and redraws on that funnel.
  expect(localStorage.setItem).toHaveBeenCalled();
  expect(JSON.parse(stored.get("lg-studio-preview-pick")!)).toMatchObject({ funnel: "second" });
  const bodies = requests.mock.calls.slice(before).filter(([url]) => url === api + "/sections/preview")
    .map(([, init]) => JSON.parse(String(init!.body)) as { frame_context?: unknown });
  expect(bodies.at(-1)?.frame_context).toEqual({ funnel_public_id: "second", variant_public_id: "c" });
});
