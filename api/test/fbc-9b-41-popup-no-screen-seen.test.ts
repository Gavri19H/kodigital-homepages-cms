import { afterEach, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("keeps screen moments on the underlying screen when a pop-up opens, scrolls and closes", async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const screen = mintPublicId("section"), popup = mintPublicId("section");
  const resolved = makeResolved([screen, popup].map(public_id => ({ public_id, content_version: 1 })));
  resolved.quote.public_id = mintPublicId("quote");
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  resolved.sections[0]!.section.headline_text = "Welcome";
  resolved.popups = resolved.sections.splice(1);
  const email = { type: "EmailInputQuestion", question_id: "contact", question_key: "email", internal_field: "email" } as const;
  const popupRow = resolved.popups[0]!.section;
  popupRow.display_mode = "popup";
  popupRow.content_json = JSON.stringify({ components: [email] });
  resolved.dyn = { quote: { connectors: { m: {} }, flow: { v: 1, screens: [{ section: screen, quiz_end: true }] } } };
  const design = getFunnelDesign("default");
  const config = buildPublicConfig(resolved, design);
  expect(config.sections[1]?.display_mode).toBe("popup");

  const doc = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">
    <section data-lg-section data-lg-section-id="${screen}"></section>
    <section data-lg-section data-lg-section-id="${popup}" hidden>${renderSectionComponents([email], design)}</section>
    </main></body></html>`), { createComment: () => new MiniNode("#comment", 8) });
  const elements = doc.querySelectorAll("[data-lg-section]");
  const root = doc.getElementById("lg-funnel-root")!;
  // The pop-up moves its section into a dialog and restores it at a placeholder on close.
  Object.assign(root, { replaceChild(child: MiniNode, old: MiniNode) {
    child.parentNode?.removeChild(child);
    root.childNodes.splice(root.childNodes.indexOf(old), 1, child);
    child.parentNode = root;
    old.parentNode = null;
  } });
  doc.createElement = tag => {
    const node = new MiniNode(tag);
    return Object.assign(node, { remove: () => node.parentNode?.removeChild(node) });
  };
  for (const node of doc.querySelectorAll("[data-question-id]")) Object.assign(node, { dataset: {} });
  const page = Object.assign(doc.documentElement, { scrollHeight: 500, clientHeight: 100, scrollTop: 0 });
  const win = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: true }), clearTimeout,
    __LG_DYN__: undefined as LgDynRuntime | undefined });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("dispatchEvent", win.dispatchEvent.bind(win));
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("Element", MiniNode);
  vi.stubGlobal("HTMLElement", MiniNode);
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  const dynamic = "../src/public/leadgen/dynamic/";
  for (const path of ["client/registry", "l7/client/pack", "l11/client/pack"]) await import(dynamic + path);
  const runtime = win.__LG_DYN__!;
  const emit = vi.spyOn(runtime, "emit");
  const clock = vi.spyOn(Date, "now").mockReturnValue(0);
  runtime.c("boot", { config, current: () => 0, answers: () => ({}), sectionEl: (i: number) => elements[i],
    goTo() {}, next() {} } as unknown as LgDynEngineApi);
  await Promise.resolve();

  clock.mockReturnValue(1000);
  runtime.actions[ACTION_OPEN_POPUP]!({ section: popup });
  const input = doc.querySelector("[data-lg-dyn-popup-open] input")!;
  input.value = "visitor@example.test";
  input.fire("change");
  page.scrollTop = 100;
  win.dispatchEvent(new Event("scroll"));
  clock.mockReturnValue(3000);
  runtime.actions[ACTION_CLOSE_POPUP]!({ section: popup });
  clock.mockReturnValue(4000);
  runtime.c("screenLeave", 0, config.sections[0]!);

  expect(emit).toHaveBeenCalledWith("popup_shown", expect.objectContaining({ popup }));
  expect(emit).toHaveBeenCalledWith("email_given", { email: "visitor@example.test" });
  expect(emit).toHaveBeenCalledWith("popup_closed", expect.objectContaining({ popup }));
  expect(emit.mock.calls.filter(([name]) => ["screen_seen", "scroll_depth", "time_on_screen", "quote_completed"].includes(name))).toEqual([
    ["screen_seen", { screen_id: screen, screen_name: "Welcome", position: 1 }],
    ["scroll_depth", { depth: 25 }],
    ["time_on_screen", { seconds: 4 }],
  ]);
});
