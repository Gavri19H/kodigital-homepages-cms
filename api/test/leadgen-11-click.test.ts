// Ticket #11 D1/D2 (decision M-D2): the card click handler in banner.ts.
// The vitest env is node (no jsdom installed), so the handler is run against a
// tiny fake DOM built FROM the real renderBanners markup: it implements only the
// calls the handler makes (closest, querySelector(All), dataset, hidden, style).
import { describe, expect, it, vi } from "vitest";
import { HIDE_ON_CLICK, renderBanners, type BannerRenderCarrier, type BannerRenderConfig } from "../src/public/leadgen/auction/banner";
import { carrierIdentity } from "../src/leadgen/auction-core";
import { getBannerDesign } from "../src/public/leadgen/designs/registry";

vi.mock("../src/leadgen/auction-core", async (orig) => {
  const actual = await orig<typeof import("../src/leadgen/auction-core")>();
  return { ...actual, carrierIdentity: vi.fn(actual.carrierIdentity) };
});

const SIZE = Buffer.byteLength(HIDE_ON_CLICK);
const DESIGN = getBannerDesign(null);
const CTX = { auction_instance_id: "ai_1", funnel_attempt_id: "fa_1" };
const OPTS = { mintId: () => "brid_1" };
const AUTO: BannerRenderConfig = {
  mode: "automatic",
  field_map_json: { carrier_name: "name", carrier_logo: "logo", headline: "headline", click_url: "cta" },
};

function kinds(): Record<string, { c: BannerRenderCarrier[]; cfg: BannerRenderConfig }> {
  const base = { carrier_key: "acme-life", carrier_key_source: "slug" as const, carrier_name: "Acme Life", carrier_logo: "https://cdn.example.com/acme.png", headline: "Rates from $9/mo", subheadline: null, click_url: "https://p.example.com/click", bid: 3.2, bid_currency: "USD", tracking_id: null, disclaimer: null, pricing_model: null };
  const auto: BannerRenderConfig = { mode: "automatic", field_map_json: { carrier_name: "name", carrier_logo: "logo", headline: "headline", click_url: "cta" } };
  return {
    autoWinner: { c: [{ carrier: base, offer_public_id: "lgo_x", slot: 1, source: "winner" as const, bid: 3.2 }], cfg: auto },
    autoRichNoLogo: { c: [{ carrier: { ...base, carrier_key: "kin", carrier_name: "Kin <b>Home</b> & \"Co\"", carrier_logo: null, subheadline: "<ul><li>Fast</li></ul>", disclaimer: "Terms apply" }, offer_public_id: "lgo_y", slot: 2, source: "multi_offer" as const, bid: 2 }], cfg: auto },
    manual: { c: [{ carrier: base, offer_public_id: "lgo_m", slot: 1, source: "winner" as const, bid: 1 }], cfg: { mode: "manual", banner_config_json: { headline: "Our pick", subheadline: "Great", logo: "https://cdn.example.com/m.png", legal: "Legal", cta: "Go", badge: "TOP" } } },
    backfillPixel: { c: [{ carrier: { ...base, carrier_key: "bf-1", carrier_name: null }, offer_public_id: "lgo_b", slot: 3, source: "backfill" as const, bid: 0.5, clickout_offer: { clickout_meta_conversion: 1, clickout_meta_dataset_id: "1234567890" } }], cfg: auto },
  };
}

// Output of the code BEFORE this change (HEAD), for the four card kinds above.
const TODAY: Record<string, string> = {
  "autoWinner": "<div class=\"lg-banners\" data-banner-render-id=\"brid_1\"><a class=\"lg-banner\" href=\"/lg/lc/lgo_x?ck=acme-life&amp;aiid=ai_1&amp;brid=brid_1&amp;slot=1&amp;faid=fa_1\" data-recommended=\"true\" data-slot=\"1\" data-carrier-key=\"acme-life\" data-offer=\"lgo_x\"><div class=\"lg-banner-badge\">BEST MATCH FOR YOU</div><img class=\"lg-banner-logo\" src=\"https://cdn.example.com/acme.png\" alt=\"Acme Life\" onerror=\"this.style.display='none'\" /><div class=\"lg-banner-content\"><div class=\"lg-banner-name\">Acme Life</div><div class=\"lg-banner-headline\">Rates from $9/mo</div></div><span class=\"lg-banner-cta\">VIEW MY RATE</span></a></div>",
  "autoRichNoLogo": "<div class=\"lg-banners\" data-banner-render-id=\"brid_1\"><a class=\"lg-banner\" href=\"/lg/lc/lgo_y?ck=kin&amp;aiid=ai_1&amp;brid=brid_1&amp;slot=2&amp;faid=fa_1\" data-recommended=\"false\" data-slot=\"2\" data-carrier-key=\"kin\" data-offer=\"lgo_y\"><div class=\"lg-banner-content\"><div class=\"lg-banner-name\">Kin &lt;b&gt;Home&lt;/b&gt; &amp; &quot;Co&quot;</div><div class=\"lg-banner-headline\">Rates from $9/mo</div></div><span class=\"lg-banner-cta\">VIEW MY RATE</span></a></div>",
  "manual": "<div class=\"lg-banners\" data-banner-render-id=\"brid_1\"><a class=\"lg-banner\" href=\"/lg/lc/lgo_m?ck=acme-life&amp;aiid=ai_1&amp;brid=brid_1&amp;slot=1&amp;faid=fa_1\" data-recommended=\"true\" data-slot=\"1\" data-carrier-key=\"acme-life\" data-offer=\"lgo_m\"><div class=\"lg-banner-badge\">TOP</div><img class=\"lg-banner-logo\" src=\"https://cdn.example.com/m.png\" alt=\"Our pick\" onerror=\"this.style.display='none'\" /><div class=\"lg-banner-content\"><div class=\"lg-banner-name\">Our pick</div><div class=\"lg-banner-subheadline\">Great</div><div class=\"lg-banner-disclaimer\">Legal</div></div><span class=\"lg-banner-cta\">Go</span></a></div>",
  "backfillPixel": "<div class=\"lg-banners\" data-banner-render-id=\"brid_1\"><a class=\"lg-banner\" href=\"/lg/lc/lgo_b?ck=bf-1&amp;aiid=ai_1&amp;brid=brid_1&amp;slot=3&amp;faid=fa_1\" data-recommended=\"false\" data-slot=\"3\" data-carrier-key=\"bf-1\" data-offer=\"lgo_b\" data-lg-px=\"1234567890\" data-lg-px-event=\"Purchase\" data-lg-px-currency=\"USD\"><img class=\"lg-banner-logo\" src=\"https://cdn.example.com/acme.png\" alt=\"Rates from $9/mo\" onerror=\"this.style.display='none'\" /><div class=\"lg-banner-content\"><div class=\"lg-banner-name\">Rates from $9/mo</div></div><span class=\"lg-banner-cta\">VIEW MY RATE</span></a></div>"
};

function parsed(key: string, name: string | null) {
  return {
    carrier_key: key, carrier_key_source: "slug" as const, carrier_name: name, carrier_logo: null,
    headline: "Rates", subheadline: null, click_url: "https://p.example.com/c", bid: 2, bid_currency: "USD",
    tracking_id: null, disclaimer: null, pricing_model: null,
  };
}
function entry(key: string, name: string | null, slot: number, source: BannerRenderCarrier["source"] = "winner"): BannerRenderCarrier {
  return { carrier: parsed(key, name), offer_public_id: `lgo_${slot}`, slot, source, bid: 2 };
}
const render = (cards: BannerRenderCarrier[], click_hide?: true) =>
  renderBanners(cards, CTX, AUTO, DESIGN, click_hide ? { ...OPTS, click_hide } : OPTS);

// ---------------------------------------------------------------------------
// Fake DOM: just enough for the handler.
// ---------------------------------------------------------------------------
const unent = (v: string) => v.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const cssEscape = (v: string) => v.replace(/[^A-Za-z0-9_-]/g, (c) => "\\" + c);
const camelToAttr = (n: string) => "data-" + n.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());

class El {
  attrs = new Map<string, string>();
  kids: El[] = [];
  parent: El | null = null;
  style: { display: string } = { display: "" };
  constructor(public tag: string) {}
  get href() { return this.attrs.get("href"); } // a real link gives the absolute URL; the test compares the attribute
  get hidden() { return this.attrs.has("hidden"); }
  set hidden(v: unknown) { if (v) this.attrs.set("hidden", ""); else this.attrs.delete("hidden"); }
  get dataset(): Record<string, string | undefined> {
    return new Proxy({}, {
      get: (_t, n: string) => this.attrs.get(camelToAttr(n)),
      set: (_t, n: string, v) => { this.attrs.set(camelToAttr(n), String(v)); return true; },
    });
  }
  add(k: El) { k.parent = this; this.kids.push(k); return k; }
  descendants(): El[] { return this.kids.flatMap((k) => [k, ...k.descendants()]); }
  // [a], [a=v], [a='v'] and any number of :not(<those>), optionally prefixed by a tag name.
  matches(sel: string): boolean {
    const m = /^([a-z]*)((?:\[[^\]]+\])*)((?::not\([^()]*\))*)$/.exec(sel);
    if (m === null) throw new Error("fake DOM: unsupported selector " + sel);
    if (m[1] !== "" && m[1] !== this.tag) return false;
    for (const a of (m[2] ?? "").match(/\[[^\]]+\]/g) ?? []) if (!this.attr(a)) return false;
    for (const n of (m[3] ?? "").matchAll(/:not\(([^()]*)\)/g)) if (this.matches(n[1]!)) return false;
    return true;
  }
  private attr(a: string): boolean {
    const m = /^\[([\w-]+)(?:=(?:'((?:[^'\\]|\\.)*)'|([^\]']*)))?\]$/.exec(a);
    if (m === null) throw new Error("fake DOM: unsupported attribute selector " + a);
    const have = this.attrs.get(m[1]!);
    if (have === undefined) return false;
    const want = m[2] ?? m[3];
    return want === undefined || have === want.replace(/\\(.)/g, "$1");
  }
  closest(sel: string): El | null { for (let e: El | null = this; e; e = e.parent) if (e.matches(sel)) return e; return null; }
  querySelectorAll(sel: string) { return this.descendants().filter((e) => e.matches(sel)); }
  querySelector(sel: string) { return this.querySelectorAll(sel)[0] ?? null; }
}

interface Page { root: El; mount: El; wrappers: El[]; cards: El[]; timers: (() => void)[] }

// Build a page from the REAL renderBanners html: root > mount > one or more
// .lg-banners wrappers > cards. `reserve` marks a card (by order) as a hidden
// spare, the way the serving code does.
function page(html: string, reserve: Record<number, "empty" | "click"> = {}): Page {
  const root = new El("div"); root.attrs.set("data-lg-auction", "filled");
  const mount = root.add(new El("div")); mount.attrs.set("data-lg-banners", "");
  const wrappers: El[] = []; const cards: El[] = [];
  const read = (el: El, tag: string, from: number) => {
    for (const m of tag.slice(from, -1).matchAll(/([\w-]+)(?:="([^"]*)")?/g)) el.attrs.set(m[1]!, unent(m[2] ?? ""));
  };
  for (const m of html.matchAll(/<div class="lg-banners"(?:[^>"]|"[^"]*")*>|<a (?:[^>"]|"[^"]*")*>/g)) {
    if (m[0].startsWith("<div")) {
      const w = mount.add(new El("div")); read(w, m[0], 5); wrappers.push(w);
      continue;
    }
    const a = wrappers[wrappers.length - 1]!.add(new El("a")); cards.push(a);
    read(a, m[0], 3);
    const r = reserve[cards.length - 1];
    if (r) { a.attrs.set("data-lg-reserve", r); a.hidden = true; a.style.display = "none"; }
  }
  return { root, mount, wrappers, cards, timers: [] };
}
// A click on `target` bubbles to its wrapper: run the wrapper's own onclick text
// (what a browser runs) with this = wrapper and event.target = target.
interface ClickOpts { blocked?: boolean; mods?: Partial<Record<"ctrlKey" | "metaKey" | "shiftKey" | "altKey", boolean>>; button?: number }
// Returns what the handler did: the window.open calls and whether it marked the click handled.
function clickAt(pg: Page, wrapper: El, target: El, o: ClickOpts = {}): { opened: unknown[][]; prevented: boolean } {
  const fn = new Function("event", "CSS", "setTimeout", "window", wrapper.attrs.get("onclick") ?? "");
  const ev = { target, button: o.button ?? 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o.mods, prevented: false, preventDefault() { ev.prevented = true; } };
  const opened: unknown[][] = [];
  const tab = { opener: "the results page" as unknown };
  fn.call(wrapper, ev, { escape: cssEscape }, (cb: () => void) => pg.timers.push(cb), { open: (...a: unknown[]) => { opened.push(a); return o.blocked ? null : tab; } });
  const card = target.tag === "a" && target.attrs.has("data-lg-hide-on-click") ? target : null;
  const plain = o.button === undefined && o.mods === undefined;
  // A flagged card, plain left click: the handler opens its own link in a new
  // tab and marks the click handled, so the page's same-tab card script stands
  // down. A modified click or another button: untouched.
  expect(opened).toEqual(card !== null && plain ? [[card.attrs.get("href"), "_blank"]] : []);
  expect(ev.prevented).toBe(card !== null && plain && !o.blocked);
  if (card !== null && plain && !o.blocked) expect(tab.opener).toBeNull(); // the partner tab can't reach back
  expect(target.hidden).toBe(false); // nothing hides before the next task
  pg.timers.splice(0).forEach((t) => t());
  return { opened, prevented: ev.prevented };
}
const click = (pg: Page, card: El) => clickAt(pg, card.parent!, card);
const visible = (pg: Page) => pg.cards.map((c, i) => (c.hidden ? null : i)).filter((i) => i !== null);

// ---------------------------------------------------------------------------
describe("D1 markup: flag on / off", () => {
  it("refuse: without the flag no card carries any new attribute and the html equals today's, for four card kinds", () => {
    for (const [k, v] of Object.entries(kinds())) {
      const html = renderBanners(v.c, CTX, v.cfg, DESIGN, OPTS).html;
      expect(html, k).toBe(TODAY[k]);
      expect(html).not.toMatch(/data-lg-company|data-lg-hide-on-click|onclick|target=|rel=/);
    }
  });

  it("allow: with the flag each card gets target, rel, the marker, the escaped company and the one handler", () => {
    for (const [k, v] of Object.entries(kinds())) {
      const html = renderBanners(v.c, CTX, v.cfg, DESIGN, { ...OPTS, click_hide: true }).html;
      const tag = html.match(/<a (?:[^>"]|"[^"]*")*>/)![0];
      expect(tag, k).toContain(' target="_blank" rel="noopener" data-lg-hide-on-click="1" data-lg-company="');
      expect(tag).not.toContain("onclick"); // cards carry no script
      expect(html).toContain(`<div class="lg-banners" data-banner-render-id="brid_1" onclick="${HIDE_ON_CLICK}">`);
      // Only the card anchor and the wrapper changed: strip them and it is today's html.
      const stripped = html
        .replace(/ target="_blank" rel="noopener" data-lg-hide-on-click="1" data-lg-company="[^"]*"/, "")
        .replace(` onclick="${HIDE_ON_CLICK}"`, "");
      expect(stripped, k).toBe(TODAY[k]);
    }
  });

  it("allow: one handler on each wrapper, none on any card (main, runner, backfill), byte-identical, with its real size", () => {
    const html = render([entry("a", "A Co", 1), entry("b", "B Co", 2, "multi_offer"), entry("c", "C Co", 3, "backfill")], true).html;
    const handlers = [...html.matchAll(/ onclick="([^"]*)"/g)].map((m) => m[1]);
    expect(handlers).toEqual([HIDE_ON_CLICK]);
    expect(html.match(/<a [^>]*onclick/)).toBeNull();
    expect(html.match(/<a [^>]*data-lg-hide-on-click="1"/g)).toHaveLength(3);
    // The shortest handler that does all three jobs (hide, show spares, unfilled).
    expect(Buffer.byteLength(HIDE_ON_CLICK)).toBe(SIZE);
    expect(HIDE_ON_CLICK).not.toMatch(/return false|stopPropagation|noopener|["&<]/);
    expect(HIDE_ON_CLICK).toContain("var w=window.open(a.href,'_blank');if(w){w.opener=null;event.preventDefault();");
  });

  it("allow: manual mode cards carry it too", () => {
    const v = kinds()["manual"]!;
    expect(renderBanners(v.c, CTX, v.cfg, DESIGN, { ...OPTS, click_hide: true }).html).toContain(`onclick="${HIDE_ON_CLICK}"`);
  });
});

describe("D1 trust boundary: partner-supplied names never reach the handler text", () => {
  const NASTY = `Evil" onmouseover='x()' </a><script>alert(1)</script> O'Brien`;
  it("a name with quotes, </a> and ' is reduced to letters and numbers; the handler text is unchanged", () => {
    const html = render([entry("k1", NASTY, 1)], true).html;
    expect(html).toContain(`data-lg-company="${carrierIdentity(NASTY, "k1")}"`);
    expect(html.match(/data-lg-company="([^"]*)"/)![1]).toMatch(/^[\p{L}\p{N}]+$/u);
    expect(html).toContain(`onclick="${HIDE_ON_CLICK}"`);
    expect(html).not.toContain("<script>");
  });

  it("a nameless card falls back to its carrier_key: the key is escaped in the attribute, the handler is still constant, and a click still hides it", () => {
    const key = `we"ird'</a>key`;
    const html = render([entry(key, null, 1), entry("other", "Other Co", 2, "multi_offer")], true).html;
    const company = html.match(/data-lg-company="([^"]*)"/)![1]!;
    expect(company).toBe("we&quot;ird&#39;&lt;/a&gt;key");
    expect(company).not.toMatch(/["'<>]/);
    expect(html.split(HIDE_ON_CLICK).length - 1).toBe(1); // the one handler text, once (on the wrapper)
    expect(html.match(/ onclick="([^"]*)"/g)).toHaveLength(1);
    const pg = page(html);
    expect(pg.cards[0]!.attrs.get("data-lg-company")).toBe(key);
    click(pg, pg.cards[0]!);
    expect(visible(pg)).toEqual([1]);
  });

  it("best effort: if reading the company throws, the card renders exactly as today", () => {
    vi.mocked(carrierIdentity).mockImplementationOnce(() => { throw new Error("boom"); });
    const v = kinds()["autoWinner"]!;
    // The card is today's; only the (inert, no flagged card inside) wrapper handler remains.
    const html = renderBanners(v.c, CTX, v.cfg, DESIGN, { ...OPTS, click_hide: true }).html;
    expect(html.replace(` onclick="${HIDE_ON_CLICK}"`, "")).toBe(TODAY["autoWinner"]);
  });
});

describe("D2 the handler on a page of six cards", () => {
  // Progressive comes from two partners: different carrier keys, same shown name.
  const six = () => render([
    entry("qs-progressive", "Progressive", 1),
    entry("geico", "GEICO", 2, "multi_offer"),
    entry("abm-progressive-auto", "Progressive.", 3, "multi_offer"),
    entry("kin", "Kin", 4, "multi_offer"),
    entry("allstate", "Allstate", 5, "multi_offer"),
    entry("farmers", "Farmers", 6, "backfill"),
  ], true).html;

  it("allow: clicking Progressive hides both Progressive cards (hidden + display none) and leaves the other four", () => {
    const pg = page(six());
    expect(pg.cards[0]!.attrs.get("data-lg-company")).toBe(pg.cards[2]!.attrs.get("data-lg-company"));
    click(pg, pg.cards[0]!);
    expect(visible(pg)).toEqual([1, 3, 4, 5]);
    for (const i of [0, 2]) { expect(pg.cards[i]!.hidden).toBe(true); expect(pg.cards[i]!.style.display).toBe("none"); }
    expect(pg.root.attrs.get("data-lg-auction")).toBe("filled");
  });

  it("refuse: a card without the flag hides nothing and its html is today's", () => {
    const html = render([entry("qs-progressive", "Progressive", 1), entry("geico", "GEICO", 2, "multi_offer")]).html;
    expect(html).not.toContain("onclick");
    const pg = page(html);
    expect(pg.wrappers[0]!.attrs.get("onclick")).toBeUndefined();
    expect(pg.cards[0]!.attrs.get("onclick")).toBeUndefined();
    click(pg, pg.cards[0]!);
    expect(visible(pg)).toEqual([0, 1]);
  });

  it("allow: the last click shows the 'when nothing else is left' cards; the page is not unfilled", () => {
    const html = render([entry("a", "A Co", 1), entry("e1", "Spare One", 2, "backfill"), entry("e2", "Spare Two", 3, "backfill"), entry("c", "Click Spare", 4, "backfill")], true).html;
    const pg = page(html, { 1: "empty", 2: "empty", 3: "click" });
    click(pg, pg.cards[0]!);
    expect(visible(pg)).toEqual([1, 2]);
    expect(pg.cards[1]!.style.display).toBe("");
    expect(pg.cards[3]!.hidden).toBe(true); // an on-click spare stays hidden
    expect(pg.root.attrs.get("data-lg-auction")).toBe("filled");
  });

  it("allow: clicking a revealed spare then hides it and, with nothing left, the page becomes unfilled", () => {
    const html = render([entry("a", "A Co", 1), entry("e1", "Spare One", 2, "backfill")], true).html;
    const pg = page(html, { 1: "empty" });
    click(pg, pg.cards[0]!);
    expect(visible(pg)).toEqual([1]);
    click(pg, pg.cards[1]!);
    expect(visible(pg)).toEqual([]);
    expect(pg.root.attrs.get("data-lg-auction")).toBe("unfilled");
  });

  it("allow: the last click with no spare cards sets unfilled", () => {
    const pg = page(render([entry("a", "A Co", 1), entry("b", "B Co", 2, "multi_offer")], true).html);
    click(pg, pg.cards[0]!);
    expect(pg.root.attrs.get("data-lg-auction")).toBe("filled");
    click(pg, pg.cards[1]!);
    expect(visible(pg)).toEqual([]);
    expect(pg.root.attrs.get("data-lg-auction")).toBe("unfilled");
  });

  it("refuse: a spare of the company just clicked is never shown again", () => {
    const html = render([entry("a", "A Co", 1), entry("a2", "A Co", 2, "backfill")], true).html;
    const pg = page(html, { 1: "empty" });
    click(pg, pg.cards[0]!);
    expect(visible(pg)).toEqual([]);
    expect(pg.root.attrs.get("data-lg-auction")).toBe("unfilled");
  });

  it("#283 review 2: two clicks (Geico, then State Farm): a Geico spare from another offer never comes back", () => {
    const html = render([
      entry("geico", "GEICO", 1),
      entry("statefarm", "State Farm", 2, "multi_offer"),
      { ...entry("o2-geico", "GEICO", 3, "backfill"), offer_public_id: "lgo_offer2" },
      entry("kin", "Kin", 4, "backfill"),
    ], true).html;
    const pg = page(html, { 2: "empty", 3: "empty" });
    expect(pg.cards[2]!.attrs.get("data-lg-company")).toBe(pg.cards[0]!.attrs.get("data-lg-company"));
    click(pg, pg.cards[0]!); // Geico: State Farm is still visible, no reveal yet
    expect(visible(pg)).toEqual([1]);
    click(pg, pg.cards[1]!); // State Farm: nothing left, the spares show, except Geico's
    expect(visible(pg)).toEqual([3]);
    expect(pg.cards[2]!.hidden).toBe(true);
    expect(pg.root.attrs.get("data-lg-auction")).toBe("filled");
  });

  it("#283 review 7: a blocked popup changes nothing (today's same-tab click runs); Ctrl/Cmd/Shift/Alt and other buttons pass through", () => {
    const pg = page(render([entry("a", "A Co", 1), entry("b", "B Co", 2, "multi_offer")], true).html);
    const r = clickAt(pg, pg.wrappers[0]!, pg.cards[0]!, { blocked: true });
    expect(r).toEqual({ opened: [[pg.cards[0]!.attrs.get("href"), "_blank"]], prevented: false });
    expect(visible(pg)).toEqual([0, 1]);
    for (const mods of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }]) {
      expect(clickAt(pg, pg.wrappers[0]!, pg.cards[0]!, { mods })).toEqual({ opened: [], prevented: false });
    }
    expect(clickAt(pg, pg.wrappers[0]!, pg.cards[0]!, { button: 1 })).toEqual({ opened: [], prevented: false });
    expect(visible(pg)).toEqual([0, 1]);
    click(pg, pg.cards[0]!); // a plain click still works afterwards
    expect(visible(pg)).toEqual([1]);
  });

  it("allow: main and fill wrappers in ONE mount: a click in one hides the same company in the other", () => {
    const main = render([entry("qs-progressive", "Progressive", 1), entry("geico", "GEICO", 2, "multi_offer")], true).html;
    const fill = render([entry("abm-progressive", "Progressive", 3, "backfill"), entry("kin", "Kin", 4, "backfill")], true).html;
    const pg = page(main + fill);
    expect(pg.wrappers).toHaveLength(2);
    click(pg, pg.cards[2]!); // Progressive in the fill wrapper
    expect(visible(pg)).toEqual([1, 3]);
  });

  it("refuse: a click on the wrapper outside any card, or on a card without the flag, does nothing", () => {
    const pg = page(six());
    clickAt(pg, pg.wrappers[0]!, pg.wrappers[0]!);
    expect(visible(pg)).toEqual([0, 1, 2, 3, 4, 5]);
    const plain = page(render([entry("a", "A Co", 1)]).html);
    const fn = new Function("event", "CSS", "setTimeout", "window", HIDE_ON_CLICK);
    const opened: unknown[] = [];
    fn.call(plain.wrappers[0], { target: plain.cards[0], button: 0, preventDefault: () => opened.push("prevented") }, { escape: cssEscape }, (cb: () => void) => plain.timers.push(cb), { open: () => { opened.push("open"); return {}; } });
    expect(opened).toEqual([]);
    plain.timers.splice(0).forEach((t) => t());
    expect(visible(plain)).toEqual([0]);
    expect(plain.root.attrs.get("data-lg-auction")).toBe("filled");
  });

  it("refuse: cards of another banners mount are not touched", () => {
    const pg = page(six());
    const other = page(six());
    click(pg, pg.cards[0]!);
    expect(visible(other)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("allow: a hidden dismiss-type spare is not counted as a visible card", () => {
    const html = render([entry("a", "A Co", 1), entry("d", "Dismiss Spare", 2, "backfill")], true).html;
    const pg = page(html, { 1: "click" });
    click(pg, pg.cards[0]!);
    expect(pg.root.attrs.get("data-lg-auction")).toBe("unfilled");
  });
});
