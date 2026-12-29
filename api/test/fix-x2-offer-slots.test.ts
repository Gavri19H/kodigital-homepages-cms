// FIX-X2 (release blocker): "could not be found — open the old editor" and "Not available on this page." must appear
// nowhere. Three controls showed them: Studio › Answer → offer mapping › "Offers on this section" and its Unlock / Open
// buttons row; the lead offer's Request › "Remove the saved token"; the traffic split's Try a visitor › "Bucket".
import { studioEvents } from "./helpers/mini-dom";
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { renderControl } from "../src/admin/leadgen/inspector/render";
import { part as funnelOfferRules } from "../src/admin/leadgen/inspector/spec/offer-screens/scr-funnel-offer-rules";
import { part as answerOfferMap } from "../src/admin/leadgen/inspector/spec/offer-screens/scr-answer-offer-map";
import { part as leadOffer } from "../src/admin/leadgen/inspector/spec/offer-screens/scr-lead-offer";
import { part as trafficSplit } from "../src/admin/leadgen/inspector/spec/offer-screens/scr-traffic-split";
import type { Binding, CatalogueControl, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import "../src/admin/leadgen/inspector/widgets/lock";
import "../src/admin/leadgen/inspector/widgets/offers-legacy";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const BANNED = ["Not available yet", "Not available on this page", "could not be found"];
const OFFERS = "scr-answer-offer-map/mapping/offers-on-this-section";
const BUTTONS = "scr-answer-offer-map/mapping/btns-10";
const TOKEN = "scr-lead-offer/request/remove-the-saved-token";
const BUCKET = "scr-traffic-split/try-a-visitor/bucket";
const QUOTE = "scr-funnel-offer-rules/rules/quote";

function control(id: string): CatalogueControl {
  for (const entry of CATALOGUE) {
    const found = (function walk(list: readonly CatalogueControl[]): CatalogueControl | undefined {
      for (const c of list) { if (c.id === id) return c; const inner = c.items && walk(c.items); if (inner) return inner; }
    })(entry.controls);
    if (found) return found;
  }
  throw new Error("No catalogue control " + id);
}

function binding(id: string): WidgetBinding {
  const all: Record<string, Binding> = { ...funnelOfferRules.bindings, ...answerOfferMap.bindings, ...leadOffer.bindings, ...trafficSplit.bindings };
  const found = all[id];
  if (!found || found.kind !== "widget") throw new Error("No widget binding " + id);
  return found;
}

// The page as the Studio / offer pages draw it (ui-section-studio.ts mapping drawer; no token saved; no buckets),
// with the inspector's rows rendered by the real renderControl.
function pageHtml(rows: string) {
  return `<html><body>
<div class="studio-drawer-panel" data-studio-drawer-panel="mapping" hidden>
  <p class="alert alert-error" data-studio-zero-offers-warning hidden></p>
  <p class="form-help" data-studio-offers-note>Loading matching Offers…</p>
  <div class="empty-state" data-studio-offers-empty hidden><p data-studio-offers-empty-copy></p>
    <button type="button" data-studio-change-pair>Change Activity/Vertical</button></div>
  <div class="table-wrapper" data-studio-offers-table-wrap><table><tbody data-studio-offers-body><tr><td>
    <button type="button" class="btn btn-sm" data-studio-offer-payload="7">Payload</button></td></tr></tbody></table></div>
</div>
<div class="lg-apanel" data-panel="simulator"><div class="card"><h3>Simulator (dry-run)</h3></div></div>
<div id="lg-frr-root"><div class="lg-frr-picker"><div class="form-group"><label class="form-label" for="lg-frr-quote">Quote</label>
  <select id="lg-frr-quote" class="form-select"><option value="">— choose a quote —</option></select></div></div></div>
<div class="form-group"><label for="lg-token-value">API token</label><input id="lg-token-value" type="password" /></div>
<div data-insp-root><div data-insp-entry="screen">${rows}</div></div>
</body></html>`;
}

function open(ids: string[], studio: unknown, href = "https://cms.example/admin/leadgen/sections/lgs_1/edit?inspector=2&quote_id=16") {
  // The engine's owner sessions are not under test here: each control reads the one record populated below.
  const bindings: Record<string, WidgetBinding> = {};
  for (const id of ids) bindings[id] = { ...binding(id), owner: undefined } as WidgetBinding;
  const document = miniDocument(pageHtml(ids.map(id => renderControl(control(id), bindings[id])).join("")));
  const location = new URL(href);
  const window = { location, addEventListener() {}, __LG_INSPECTOR__: undefined as any };
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ live_funnels: 0 }) }));
  const context = createContext({ window, document, location, URL, URLSearchParams, Event, fetch,
    setTimeout: () => 0, clearTimeout() {} });
  const root = document.querySelector("[data-insp-root]")!;
  const bootstrap = root.appendChild(document.createElement("script"));
  bootstrap.setAttribute("id", "lg-inspector-bootstrap");
  bootstrap.textContent = JSON.stringify({ bindings, entries: {} });
  runInContext(inspectorClientScript(), context);
  window.__LG_INSPECTOR__.studio = studio;
  window.__LG_INSPECTOR__.populate("screen", { public_id: "lgs_1" });
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  return { document, field };
}

function texts(node: MiniNode): string {
  const own = ["title", "data-insp-unavailable", "aria-label"].map(name => node.getAttribute?.(name) ?? "").join(" ");
  return own + " " + (node.nodeType === 3 ? node.textContent : node.childNodes.map(texts).join(" "));
}

// The browser's Node.contains, which the widgets use and the mini DOM lacks.
beforeEach(() => {
  Object.defineProperty(MiniNode.prototype, "contains", { configurable: true, value(this: MiniNode, other: MiniNode | null) {
    for (let n = other; n; n = n.parentNode) if (n === this) return true;
    return false;
  } });
});
afterEach(() => {
  Reflect.deleteProperty(MiniNode.prototype, "contains");
  vi.unstubAllGlobals();
});

describe("FIX-X2 offer slots never say the editor part could not be found", () => {
  it("the bindings name what the page draws in each state", () => {
    const offers = binding(OFFERS).config as Record<string, any>;
    expect(offers.selector).toBe("[data-studio-offers-table-wrap]");
    expect(offers.with).toEqual(["[data-studio-offers-note]", "[data-studio-zero-offers-warning]", "[data-studio-offers-empty]"]);
    expect(offers.delegate.container).toBe('[data-studio-drawer-panel="mapping"]');
    // The screen opens on the section; a part owner has no record there ("Not available on this page.").
    expect(binding(BUTTONS).owner).toBe("section");
    for (const id of [TOKEN, BUCKET]) {
      const absent = String((binding(id).config as Record<string, unknown>).absent ?? "");
      expect(absent.length, id).toBeGreaterThan(20);
      for (const text of BANNED) expect(absent).not.toContain(text);
      // The moved checkbox / pickers carry their own labels: the row's label is shown once.
      expect((binding(id).config as Record<string, unknown>).ownLabel, id).toBe(true);
    }
  });

  it("moves the offers table with its states, and a Payload click outside the drawer still reaches the drawer's handler", () => {
    const studio = { ...studioEvents, state: () => ({ public_id: "lgs_1", answer_maps: [{ question_id: "q_cars" }], content: { components: [] } }),
      selected: () => null };
    const { document, field } = open([OFFERS, BUTTONS], studio);
    const drawer = document.querySelector('[data-studio-drawer-panel="mapping"]')!;
    const payloads: string[] = [];
    drawer.addEventListener("click", (event: any) => {
      const hit = event.target.closest("[data-studio-offer-payload]");
      if (hit) payloads.push(hit.getAttribute("data-studio-offer-payload"));
    });
    const offers = field(OFFERS);
    for (const selector of ["[data-studio-offers-table-wrap]", "[data-studio-offers-note]", "[data-studio-offers-empty]"]) {
      expect(offers.querySelector(selector), selector).not.toBeNull();
    }
    offers.querySelector("[data-studio-offer-payload]")!.click();
    expect(payloads).toEqual(["7"]);
    expect(drawer.querySelectorAll("[data-studio-offer-payload]")).toHaveLength(0); // the replayed copy is removed
    // Unlock / Open the part: links to the first mapped question's Action tab.
    const links = field(BUTTONS).querySelectorAll("a");
    expect(links.map(a => a.textContent)).toEqual(["Unlock a value… (opens the part)", "Open the part to edit ›"]);
    for (const a of links) expect(a.getAttribute("href")).toContain("q=q_cars");
    for (const id of [OFFERS, BUTTONS]) for (const text of BANNED) expect(texts(field(id)), id).not.toContain(text);
  });

  it("a section with no question that records an answer says so on the buttons row", () => {
    const studio = { ...studioEvents, state: () => ({ public_id: "lgs_1", answer_maps: [], content: { components: [{ type: "TextBlock", question_id: "q_t" }] } }),
      selected: () => null };
    const { field } = open([BUTTONS], studio);
    expect(field(BUTTONS).textContent).toContain("This section has no question that records an answer");
    for (const text of BANNED) expect(texts(field(BUTTONS))).not.toContain(text);
  });

  // #11: in the Studio (no split page) the pickers' slot says where they are; the split page's own "load" line
  // is true only there.
  it("no saved token and the bucket pickers not drawn: the slots explain the state instead of 'could not be found'", () => {
    const { field } = open([TOKEN, BUCKET], undefined);
    expect(field(TOKEN).textContent).toContain("No token is saved");
    expect(field(BUCKET).textContent).toContain("Pick a Bucket and Share on the split’s own page");
    expect(field(BUCKET).textContent).not.toContain("buckets load");
    for (const id of [TOKEN, BUCKET]) for (const text of BANNED) expect(texts(field(id)), id).not.toContain(text);
  });

  it("the funnel-rules Quote picker shows its label once (the moved group's own label; the row label is hidden)", () => {
    const { field } = open([QUOTE], undefined);
    const row = field(QUOTE);
    const select = row.querySelector("#lg-frr-quote");
    expect(select, "the page's Quote select sits in the row").not.toBeNull();
    const shown = row.querySelectorAll(".form-label").filter(label => {
      for (let n: MiniNode | null = label; n && n !== row.parentNode; n = n.parentNode) if (n.hidden) return false;
      return true;
    });
    expect(shown.map(label => label.textContent.trim())).toEqual(["Quote"]);
    expect(shown[0]!.getAttribute("for")).toBe("lg-frr-quote");
  });
});

// #11 re-review: the share-mode lines are true only on the split page with a share open (?share=).
describe("#11 share mode lines show only on the split page", () => {
  const BUCKETS = "scr-traffic-split/who-goes-where/buckets", FORM = "scr-traffic-split/who-goes-where/bucket/bucket-name";
  const SPLIT = "https://cms.example/admin/leadgen/auction/lga_1/edit";
  it("with a share open: Buckets says so once and the Bucket group's form line is not repeated", () => {
    const { field } = open([BUCKETS, FORM, BUCKET], undefined, SPLIT + "?share=lgas_1");
    expect(field(BUCKETS).textContent).toContain("A share is open below");
    expect(field(FORM).textContent).not.toContain("A share is open below");
    expect(field(BUCKET).textContent).toContain("buckets load");
  });
  it("in the Studio: no share-mode line and no split-page load line", () => {
    const { field } = open([BUCKETS, FORM, BUCKET], undefined);
    for (const id of [BUCKETS, FORM, BUCKET]) expect(field(id).textContent, id).not.toMatch(/A share is open below|buckets load/);
  });
  it("on the split page without a share: Buckets keeps its normal text", () => {
    const { field } = open([BUCKETS], undefined, SPLIT);
    expect(field(BUCKETS).textContent).not.toContain("A share is open below");
  });
});
