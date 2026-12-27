// FIX-X4 (review B3 + M3). B3: seven catalogue screens had no page that drew them (fn-publish, fn-analytics, fn-popups,
// fn-visits, scr-event-plan, scr-offers-list on their pages; fn-values-picker / fn-ai-pictures are the Studio's part
// tools). M3: the Studio's read-only lists (Add part › Found, Recent, Starters, library lists, outline keys, read-only
// types, screen timeline, Play events) had no provider, so they stayed empty. The Chromium drive is in the evidence
// folder (B/R6/X4/drive/x4.mjs); these checks pin the wiring it relies on.
import { popupOverlapBinding } from "../src/admin/leadgen/inspector/spec/funnel-screens/fn-popups";
import { popupsQuoteTab } from "../src/admin/leadgen/dynamic/l7/popups-tab";
import { describe, expect, it } from "vitest";
import { NATIVE_SCREEN_ENTRIES } from "../src/admin/leadgen/inspector/native-host";
import { QUOTE_OFFER_SCREEN_ENTRIES, QUOTE_OFFER_SCREEN_TABS, QUOTE_OFFER_SCREENS_SCRIPT } from "../src/admin/leadgen/inspector/quote-offer-screens";
import { STUDIO_OFFER_PAGE_LINKS, STUDIO_SCREEN_LINKS } from "../src/admin/leadgen/inspector/screen-entries";
import { quoteScreensScript } from "../src/admin/leadgen/inspector/spec/screens-engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { STUDIO_SCREEN_ACTIONS_SCRIPT } from "../src/admin/leadgen/inspector/studio-screen-actions";

describe("FIX-X4: every catalogue screen is drawn by a page a person reaches", () => {
  it("the Funnel tools screens are installed on the funnel editor with their siblings", () => {
    const script = quoteScreensScript();
    for (const id of ["fn-popups", "fn-visits", "fn-analytics"]) expect(script, id).toContain(`"id":"${id}"`);
    // Publish is the Activation tab's block: the page's host draws it and moves to that tab for it.
    expect(QUOTE_OFFER_SCREEN_ENTRIES as readonly string[]).toContain("fn-publish");
    expect(QUOTE_OFFER_SCREEN_TABS["fn-publish"]).toBe("activation");
  });

  it("Pop-ups › overlap is bound to the open saved rule, with no second picker", () => {
    expect(popupOverlapBinding).toMatchObject({
      owner: "quote-area:popups", path: "rules.$row.if_another_open",
      valueMap: [{ option: "Wait, then open", stored: "wait_then_open" }, { option: "Skip this time", stored: "skip_time" }]
    });
    expect(QUOTE_OFFER_SCREENS_SCRIPT).not.toContain("data-x4-popup-rule");
    const tab = popupsQuoteTab.script! + QUOTE_OFFER_SCREENS_SCRIPT;
    expect(tab).toContain("data-l7-rule");
    expect(tab).toMatch(/if-another-pop-up-is-open|if_another_open/);
    expect(tab).toMatch(/(?:\.id\b[^;\n]{0,80}={2,3}|={2,3}[^;\n]{0,80}\.id\b)/);
  });

  it("Event plan is a Connectors-tab screen of the funnel editor and a Studio link (C-28)", () => {
    expect(QUOTE_OFFER_SCREEN_ENTRIES as readonly string[]).toContain("scr-event-plan");
    expect(QUOTE_OFFER_SCREEN_TABS["scr-event-plan"]).toBe("dyn-connectors");
    expect(STUDIO_SCREEN_LINKS.map(link => link.id)).toContain("scr-event-plan");
  });

  it("Offers list is drawn on the offers list page (C-27) and linked from the Studio", () => {
    expect(NATIVE_SCREEN_ENTRIES["offers-list"]).toEqual(["scr-offers-list"]);
    expect(STUDIO_OFFER_PAGE_LINKS.find(link => link.entry === "scr-offers-list")?.list).toBe("/admin/leadgen/offers");
  });
});

describe("FIX-X4: every Studio read-only list has a provider", () => {
  it("each studio:* computed readout of the screen specs is registered by the Studio screen script", () => {
    const describes = new Set<string>();
    for (const file of SPEC_FILES) {
      for (const binding of Object.values(file.bindings)) {
        if (binding.kind === "readonly" && binding.source === "computed" && !binding.path && binding.describe?.startsWith("studio:")) {
          describes.add(binding.describe);
        }
      }
    }
    expect([...describes].sort()).toEqual([
      "studio:add-part:found", "studio:add-part:recent", "studio:add-part:starters", "studio:library-box:popups",
      "studio:library-box:sections", "studio:outline:keyboard", "studio:outline:read-only-types",
      "studio:outline:screen-timeline", "studio:play:events",
    ]);
    for (const describe of describes) expect(STUDIO_SCREEN_ACTIONS_SCRIPT, describe).toContain(`readout('${describe}'`);
  });
});
