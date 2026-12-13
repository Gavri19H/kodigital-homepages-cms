// FULL-FN (conductor ruling C-27, approved catalogue 60-offers.js + 70-auction.js group "Offers and auction (their own
// CMS tabs)"): the lead offer, traffic split, funnel offer rules, product offer, product-offer split and build path
// screens live on their own CMS pages (inspector/native-host.ts; the build path on the funnel editor), each opened in the
// Studio inspector by its own button. The Chromium drive of the served pages is in the evidence folder
// (B/R6/FN: fn-sweep.cjs, fn-drive.cjs, fn-studio.cjs); these checks pin the wiring those drives rely on.
import { runInNewContext } from "node:vm";
import { studioPanel, studioPanelScript } from "../src/admin/leadgen/inspector/studio-panel";
import { miniDocument } from "./helpers/mini-dom";
import { describe, expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { NATIVE_SCREEN_ENTRIES, nativeHostScripts, renderNativeHost, type NativePage } from "../src/admin/leadgen/inspector/native-host";
import { STUDIO_OFFER_PAGE_LINKS, STUDIO_SCREEN_ENTRIES } from "../src/admin/leadgen/inspector/screen-entries";
import { renderOfferPageLinks, renderScreenNav } from "../src/admin/leadgen/inspector/screen-host";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import type { Binding, CatalogueControl } from "../src/admin/leadgen/inspector/types";

// FIX-X4 (B3): the Offers list screen joins them, on the offers list page itself (?inspector=2).
const MOVED = ["scr-lead-offer", "scr-traffic-split", "scr-funnel-offer-rules", "scr-product-offer", "scr-product-offer-split", "scr-build-path",
  "scr-offers-list"];
const PAGES = Object.keys(NATIVE_SCREEN_ENTRIES) as NativePage[];
const bindings: Record<string, Binding> = Object.assign({}, ...SPEC_FILES.map(file => file.bindings));

function controlsOf(entry: string): CatalogueControl[] {
  const out: CatalogueControl[] = [];
  const walk = (controls: readonly CatalogueControl[]) => controls.forEach(control => { out.push(control); if (control.items) walk(control.items); });
  walk(CATALOGUE.find(item => item.id === entry)!.controls);
  return out;
}
function boundOf(entry: string): [string, Binding][] {
  return controlsOf(entry).filter(control => bindings[control.id]).map(control => [control.id, bindings[control.id]!]);
}

describe("FULL-FN: offer screens on their own pages (C-27)", () => {
  it("opens each owner page from an icon and label in the Studio funnel menu", () => {
    for (const id of MOVED) expect(STUDIO_SCREEN_ENTRIES as readonly string[], id).not.toContain(id);
    expect(STUDIO_OFFER_PAGE_LINKS.map(link => link.entry).sort()).toEqual([...MOVED].sort());
    const nav = renderScreenNav(STUDIO_SCREEN_ENTRIES, renderOfferPageLinks());
    for (const id of MOVED) expect(nav).not.toContain(`data-insp-screen="${id}"`);
    expect(nav.match(/data-offer-page-link="/g)).toHaveLength(MOVED.length);
    const labels = {
      offersList: "Offers", offer: "Lead offer", auction: "Auction", rules: "Offer rules",
      productOffer: "Product offer", productSplit: "Product split", quote: "Build checklist",
    };
    const doc = miniDocument(nav);
    expect(doc.querySelectorAll("a")).toHaveLength(0);
    for (const link of STUDIO_OFFER_PAGE_LINKS) {
      const row = doc.querySelector(`button[data-funnel-row][data-offer-page-link="${link.kind}"]`)!;
      expect(row.querySelector("[aria-hidden]")?.textContent).toBeTruthy();
      expect(row.querySelector("[data-funnel-label]")?.textContent).toBe(labels[link.kind]);
      expect(row.getAttribute("data-panel-url")).toBe(link.list);
    }
  });

  it("opens the right inspector on demand, ignores a late result and retains the mounted editor", async () => {
    const nav = renderScreenNav(STUDIO_SCREEN_ENTRIES, renderOfferPageLinks());
    const document = miniDocument(nav + "<aside>" + studioPanel + "</aside>");
    const get = (selector: string) => document.querySelector(selector)!;
    const panel = get("aside [data-funnel-panel]");
    let resolve!: (ids: object) => void;
    const ids = new Promise<object>(done => { resolve = done; });
    const inspector = {
      offerViewIds: () => ids,
      m08: { funnels: async () => [{ public_id: "first", name: "One" }, { public_id: "second", name: "Two" }] },
    };
    runInNewContext(studioPanelScript, { document, window: { __LG_INSPECTOR__: inspector, location: { search: "" } }, URLSearchParams });
    expect(document.querySelector("iframe")).toBeNull();
    get('[data-offer-page-link="auction"]').click();
    get('[data-offer-page-link="offersList"] [data-funnel-label]').click();
    resolve({ auction: "linked" });
    await ids;
    expect(panel.hidden).toBe(false);
    expect(panel.querySelectorAll("iframe").map(frame => frame.getAttribute("src"))).toEqual(["/admin/leadgen/offers"]);
    get('[data-offer-page-link="rules"]').click();
    await ids;
    const rules = get('aside iframe[title="Offer rules"]');
    expect(rules.getAttribute("src")).toBe("/admin/leadgen/auction/linked/edit?tab=rules&screen=scr-funnel-offer-rules");
    get('[data-fo-screen-link="scr-event-plan"]').click();
    await Promise.resolve();
    const picker = get("[data-panel-quote]");
    expect(picker.hidden).toBe(false);
    picker.value = "second";
    picker.fire("change");
    expect(get("[data-panel-open]").getAttribute("href")).toBe("/admin/leadgen/quotes/second/edit?screen=scr-event-plan#tab=dyn-connectors");
    expect(rules.hidden).toBe(true);
    get('[data-offer-page-link="rules"]').click();
    await ids;
    expect(panel.querySelectorAll('iframe[title="Offer rules"]')).toHaveLength(1);
    expect(rules.hidden).toBe(false);
    get("[data-panel-close]").click();
    expect(panel.hidden).toBe(true);
    expect(rules.hidden).toBe(true);
    expect(get('[data-offer-page-link="rules"]').focused).toBe(true);
  });

  it("each native page hosts its screens; together with the funnel editor's build path they are the seven", () => {
    expect([...PAGES.flatMap(page => NATIVE_SCREEN_ENTRIES[page]), "scr-build-path"].sort()).toEqual([...MOVED].sort());
    for (const page of PAGES) {
      const html = renderNativeHost(page);
      expect(html).toContain(`data-insp-native="${page}"`);
      for (const entry of NATIVE_SCREEN_ENTRIES[page]) {
        expect(html).toContain(`data-insp-screen="${entry}"`);
        expect(html).toContain(`data-insp-entry="${entry}"`);
      }
      // The served html still titles each action "Not available yet" until the page's scripts register its handler
      // (engine action()); the Chromium sweep counts that text after load (B/R6/FN/sweep-after.log: 0).
    }
  });

  it("every bound control of the six reads an owner the native page provides (never the Studio's part or section)", () => {
    const provided = new Set(["offer", "lead-offer", "traffic-split", "offer-banner", "product-offer", "screen"]);
    for (const entry of MOVED) {
      for (const [id, binding] of boundOf(entry)) {
        if (binding.kind === "action" || binding.kind === "link") continue;
        const owner = (binding as { owner?: string }).owner;
        // A readonly row without an owner reads the host's own record ("screen"); every other kind names its owner.
        if (binding.kind === "readonly" && owner === undefined) continue;
        expect(provided.has(String(owner)), `${id} owner ${owner}`).toBe(true);
      }
    }
  });

  it("every action and every computed readout of a native page has a handler or provider in the page's scripts", () => {
    for (const page of PAGES) {
      const script = nativeHostScripts(page);
      for (const entry of NATIVE_SCREEN_ENTRIES[page]) {
        for (const [id, binding] of boundOf(entry)) {
          if (binding.kind === "action") expect(script, `${id} action ${binding.action}`).toMatch(new RegExp(`["']${binding.action}["']`));
          if (binding.kind === "readonly" && !binding.path && binding.describe) {
            expect(script, `${id} readout ${binding.describe}`).toMatch(new RegExp(`["']${binding.describe.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`));
          }
        }
      }
    }
  });

  it("the traffic split's six readouts are provided from the admin routes or the page's own simulator", () => {
    const script = nativeHostScripts("traffic-split");
    for (const describe of ["answer-buckets", "auction-simulate-trace", "offers_payload_explain", "variants_referencing",
      "auction-analytics", "auction-analytics-range"]) {
      expect(script).toContain(`'${describe}'`);
    }
    expect(script).toContain("/answer-buckets");
    expect(script).toContain("/usage");
    expect(script).toContain("/analytics");
    expect(script).toContain("lg-sim-results");
  });

  it("Checkout › Payment methods reads the product offer (its own owner), worded as the catalogue rows", () => {
    for (const suffix of ["from-the-offer", "layout"]) {
      const binding = bindings["part-checkout/content/payment-methods/" + suffix]!;
      expect(binding).toMatchObject({ kind: "readonly", owner: "product-offer" });
      expect((binding as { path?: string }).path).toBeUndefined();
    }
  });
});
