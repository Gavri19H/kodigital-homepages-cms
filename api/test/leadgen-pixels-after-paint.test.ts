import { createHash } from "node:crypto";
import { createContext, runInContext } from "node:vm";
import { expect, it, onTestFinished, vi } from "vitest";
import leadgenRouter from "../src/public/leadgen/runtime-routes";
import { metaPixelShellScript } from "../src/public/leadgen/serve";
import { parseHtml } from "./helpers/mini-dom";
import { addSite, createDb, env } from "./helpers/x06-a2-sqlite";
import { withNumber23, withoutFirstMoment } from "./helpers/recorded-page";

const host = "quotes.example";
const gaId = "G-QUOTE123";
const metaId = "656145712939950";

async function renderShell(
  { ga4, meta, logo }: { ga4?: string; meta?: string; logo?: string } = {},
): Promise<string> {
  const db = createDb();
  const id = (prefix: string) => prefix + "_" + "1".padStart(26, "0");
  try {
    addSite(db, "quotes", "Home Quotes", "health");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('quotes', ?, 'active')").run(host);
    if (logo !== undefined) {
      db.prepare("INSERT INTO site_settings (site_id, key, value) VALUES ('quotes', 'site_logo_url', ?)").run(logo);
    }
    db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
      VALUES (1, ?, 'Home', 'quote_funnel', '[]', 'active')`).run(id("lgq"));
    db.prepare(`INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug, settings_overrides_json)
      VALUES ('quotes', 1, 1, 'home', ?)`).run(JSON.stringify({ ga4_measurement_id: ga4 }));
    db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, meta_pixel_id)
      VALUES (1, ?, 1, 'Home', 'active', ?)`).run(id("lgf"), meta ?? null);
    db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp)
      VALUES (1, ?, 1, 'A', 10000)`).run(id("lgn"));
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (1, ?, 'Home', 'quote_funnel', 'health', 'Do you own your home?', '{"components":[]}')`).run(id("lgs"));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, 1, 0)").run();

    const res = await leadgenRouter.request(`https://${host}/lg/home`, {
      headers: { "x-cms-variant": "lg:" + id("lgn") },
    }, { ...env(db), EDGE_INNER: "1" });
    if (res.status !== 200) throw new Error(`Funnel returned ${res.status}: ${await res.text()}`);
    return await res.text();
  } finally {
    db.close();
  }
}

type ScriptTag = { tag: string; async: boolean; src: string };
type QueuedCall = ArrayLike<unknown>;

// URLs and attributes captured from the original parser-loaded GA tag and
// Meta's original insertBefore call for this activation.
const expectedLoaders: ScriptTag[] = [
  { tag: "script", async: true, src: "https://www.googletagmanager.com/gtag/js?id=G-QUOTE123" },
  { tag: "script", async: true, src: "https://connect.facebook.net/en_US/fbevents.js" },
];

function executeHead(html: string, dataLayer?: QueuedCall[]) {
  const page = parseHtml(html);
  const head = page.querySelector("head")!;
  const scripts = head.querySelectorAll("script");
  for (const script of scripts) {
    expect(script.getAttribute("src") ?? "").not.toMatch(/gtag\/js|fbevents\.js/);
  }

  const inserted: ScriptTag[] = [];
  const insert = (script: ScriptTag) => inserted.push(script);
  const document = Object.assign(new EventTarget(), {
    cookie: "ko_sid=returning",
    createElement: (tag: string): ScriptTag => ({ tag, async: false, src: "" }),
    head: { appendChild: insert },
    getElementsByTagName: () => [{ parentNode: { insertBefore: insert } }],
    querySelectorAll: page.querySelectorAll.bind(page),
  });
  const windowEvents = new EventTarget();
  const frames: Array<() => void> = [];
  const timers: Array<() => void> = [];
  const window = createContext({
    Date, document, dataLayer, URL, URLSearchParams, location: { href: `https://${host}/lg/home` },
    addEventListener: windowEvents.addEventListener.bind(windowEvents),
    requestAnimationFrame: (fn: () => void) => frames.push(fn),
    setTimeout(fn: () => void, delay: number) {
      expect(delay).toBe(0);
      timers.push(fn);
    },
  });
  window.window = window;
  for (const script of scripts) runInContext(script.textContent, window);
  return {
    window, inserted, page,
    domReady: () => document.dispatchEvent(new Event("DOMContentLoaded")),
    load: () => windowEvents.dispatchEvent(new Event("load")),
    pageshow: () => windowEvents.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })),
    frame: () => frames.splice(0).forEach(fn => fn()),
    timers: () => timers.splice(0).forEach(fn => fn()),
  };
}

const calls = (queue: QueuedCall[]) => Array.from(queue, args => Array.from(args));

it("queues the original calls in the head and inserts both async loaders after the first frame and timer", async () => {
  const existingLayer = [["existing entry"]];
  const run = executeHead(await renderShell({ ga4: gaId, meta: metaId }), existingLayer);
  const { window } = run;
  expect(window.dataLayer).toBe(existingLayer);
  expect(typeof window.gtag).toBe("function");
  expect(window.fbq).toBeTypeOf("function");
  expect(window.fbq).toBe(window._fbq);
  window.gtag("event", "quote_start", { step: 1 });
  window.__lgOnEvent({ event_type: "answer_click", funnel_attempt_id: "attempt-1" });
  const gaCalls = calls(window.dataLayer);
  const metaCalls = calls(window.fbq.queue);
  expect(gaCalls).toEqual([
    ["existing entry"], ["js", expect.any(Date)], ["config", gaId], ["event", "quote_start", { step: 1 }],
  ]);
  expect(metaCalls).toEqual([
    ["dataProcessingOptions", []], ["init", metaId, { external_id: "returning" }],
    ["trackSingle", metaId, "PageView", {}, { eventID: expect.stringMatching(/^lgp_[A-Za-z0-9]{20}$/) }],
    ["trackSingle", metaId, "Lead", {}, { eventID: expect.stringMatching(/^lgl_[A-Za-z0-9]{20}$/) }],
  ]);

  run.frame();
  run.timers();
  expect(run.inserted).toEqual([]);
  run.domReady();
  run.timers();
  expect(run.inserted).toEqual([]);
  run.frame();
  expect(run.inserted).toEqual([]);
  run.timers();
  expect(run.inserted).toEqual(expectedLoaders);
  run.load();
  expect(run.inserted).toEqual(expectedLoaders);

  // Requests have started. Calls during the SDK downloads still append to the original queues.
  window.gtag("event", "next_step", { step: 2 });
  window.fbq("trackCustom", "NextStep", { step: 2 });
  expect(calls(window.dataLayer)).toEqual([...gaCalls, ["event", "next_step", { step: 2 }]]);
  expect(calls(window.fbq.queue)).toEqual([...metaCalls, ["trackCustom", "NextStep", { step: 2 }]]);
});

it("uses load when the animation frame is stalled, and the later frame cannot insert either loader twice", async () => {
  const run = executeHead(await renderShell({ ga4: gaId, meta: metaId }));
  run.domReady();
  expect(run.inserted).toEqual([]);
  run.load();
  expect(run.inserted).toEqual(expectedLoaders);
  run.frame();
  run.timers();
  expect(run.inserted).toEqual(expectedLoaders);
});

it.each(["answer_click", "quote_complete"])("loads an offer-only pixel once, after the first %s paints", event_type => {
  const meta = metaPixelShellScript({ funnel_pixel_id: null, click_events: true, fields: {} });
  const run = executeHead(`<head>${meta}</head>`);
  run.domReady();
  run.load();
  run.window.__lgOnEvent({ event_type: "section_view" });
  run.window.__lgOnEvent({ event_type: "answer_change" });
  run.frame();
  run.timers();
  expect(run.inserted).toEqual([]);
  expect(calls(run.window.fbq.queue)).toEqual([["dataProcessingOptions", []]]);

  run.window.__lgOnEvent({ event_type });
  run.window.__lgOnEvent({ event_type: "quote_complete" });
  run.timers();
  expect(run.inserted).toEqual([]);
  run.frame();
  expect(run.inserted).toEqual([]);
  run.timers();
  expect(run.inserted).toEqual([expectedLoaders[1]]);
  run.window.__lgOnEvent({ event_type: "answer_click" });
  run.frame();
  run.timers();
  expect(run.inserted).toEqual([expectedLoaders[1]]);
});

function executeOfferTap(html: string) {
  const run = executeHead(html);
  const { window, page } = run;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => { vi.useRealTimers(); });
  window.setTimeout = setTimeout;
  window.document.hidden = false;
  const card = parseHtml('<a class="lg-banner" href="/lg/lc/one?slot=1" data-lg-px="987654321" data-lg-px-value="6"><span>View offer</span></a>')
    .querySelector("a")!;
  page.querySelector("[data-lg-banners]")!.appendChild(card);
  const currentUrl = () => new URL(card.getAttribute("href")!, `https://${host}/lg/home`);
  Object.defineProperty(card, "href", { get: () => currentUrl().href });
  const navigate = vi.fn();
  window.location = { set href(url: string) { navigate(url); } };

  const script = page.querySelectorAll("body script").find(s => s.textContent.includes("data-lg-go"))!;
  expect(script, "offer feedback script in the quote body").toBeDefined();
  expect(script.textContent).not.toMatch(/=>|\b(?:let|const|async|await)\b|`/);
  const register = vi.spyOn(window.document as EventTarget, "addEventListener");
  runInContext(script.textContent, window);
  expect(register.mock.calls.filter(([type]) => type === "click").map(([, , capture]) => capture ?? false)).toEqual([false]);

  function click(
    type = "click",
    init: { button?: number; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean } = {},
    canceled = false,
    target = card.querySelector("span")!,
  ) {
    const event = Object.assign(new Event(type, { cancelable: true }), { button: 0, ...init });
    Object.defineProperty(event, "target", { value: target });
    if (canceled) event.preventDefault();
    window.document.dispatchEvent(event);
    return event;
  }
  return { ...run, card, currentUrl, navigate, click, timers: (ms = 0) => vi.advanceTimersByTime(ms) };
}

it.each(["pageshow", "visibilitychange"])("paints the tapped offer, follows its current URL once with the Purchase eid, and clears feedback on %s", async returnEvent => {
  const html = await renderShell({ meta: metaId });
  expect(html).toContain('[data-funnel-design="default-funnel"] .lg-banner[data-lg-go]{opacity:.6}');
  const run = executeOfferTap(html);
  expect(run.click().defaultPrevented).toBe(true);
  expect(run.card.hasAttribute("data-lg-go")).toBe(true);
  const eid = run.currentUrl().searchParams.get("eid");
  expect(eid).toMatch(/^lgc_[A-Za-z0-9]{20}$/);
  expect(calls(run.window.fbq.queue).filter(args => args[2] === "Purchase")).toEqual([
    ["trackSingle", "987654321", "Purchase", { currency: "USD", value: 6 }, { eventID: eid }],
  ]);
  run.timers();
  expect(run.navigate).not.toHaveBeenCalled();
  run.frame();
  expect(run.navigate).not.toHaveBeenCalled();
  // A later href update must also survive, even after the frame callback.
  run.card.setAttribute("href", run.card.getAttribute("href") + "&late=1");
  run.timers();
  run.frame();
  run.timers();
  expect(run.navigate.mock.calls).toEqual([[`https://${host}/lg/lc/one?slot=1&eid=${eid}&late=1`]]);
  const otherCard = run.card.cloneNode(true);
  run.card.parentNode!.appendChild(otherCard);
  const doc = run.window.document;
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  run.timers(3000);
  expect(run.card.hasAttribute("data-lg-go")).toBe(true);
  expect(otherCard.hasAttribute("data-lg-go")).toBe(true);
  doc.hidden = false;
  if (returnEvent === "pageshow") run.pageshow();
  else doc.dispatchEvent(new Event("visibilitychange"));
  expect(run.card.hasAttribute("data-lg-go")).toBe(false);
  expect(otherCard.hasAttribute("data-lg-go")).toBe(false);
  run.frame();
  vi.runAllTimers();
  expect(run.navigate).toHaveBeenCalledTimes(1);
});

it("clears offer feedback at three seconds when the page stays visible and follows the offer only once", async () => {
  const run = executeOfferTap(await renderShell());
  expect(run.click().defaultPrevented).toBe(true);
  run.frame();
  run.timers();
  expect(run.navigate.mock.calls).toEqual([[run.currentUrl().href]]);
  expect(vi.getTimerCount()).toBe(1);
  run.timers(2999);
  expect(run.card.hasAttribute("data-lg-go")).toBe(true);
  run.timers(1);
  expect(run.card.hasAttribute("data-lg-go")).toBe(false);
  expect(run.navigate).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("preserves native modified, middle, auxiliary and canceled clicks, and handles plain taps without any pixel", async () => {
  const run = executeOfferTap(await renderShell());
  for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { button: 2 }]) {
    expect(run.click("click", init).defaultPrevented).toBe(false);
  }
  expect(run.click("auxclick", { button: 1 }).defaultPrevented).toBe(false);
  run.click("click", {}, true);
  expect(run.click("click", {}, false, run.page.querySelector("body")!).defaultPrevented).toBe(false);
  const raf = run.window.requestAnimationFrame;
  delete run.window.requestAnimationFrame;
  expect(run.click().defaultPrevented).toBe(false);
  run.window.requestAnimationFrame = raf;
  expect(run.card.hasAttribute("data-lg-go")).toBe(false);
  run.frame();
  run.timers();
  expect(run.navigate).not.toHaveBeenCalled();

  expect(run.click().defaultPrevented).toBe(true);
  run.frame();
  run.timers();
  expect(run.navigate.mock.calls).toEqual([[`https://${host}/lg/lc/one?slot=1`]]);
});

it("URL-encodes the measurement id for the SDK and queues its original trimmed value for config", async () => {
  const id = `G-QUOTE'"&</script>`;
  const run = executeHead(await renderShell({ ga4: " " + id + " " }));
  expect(calls(run.window.dataLayer)[1]).toEqual(["config", id]);
  run.load();
  expect(run.inserted).toEqual([
    { tag: "script", async: true, src: "https://www.googletagmanager.com/gtag/js?id=G-QUOTE'%22%26%3C%2Fscript%3E" },
  ]);
});

it("pins the complete shell when neither pixel nor a logo is configured", async () => {
  const html = await renderShell();
  // Includes the attempt kickoff, v23 runtime retry, Continue spinner, iOS picker guard, offer feedback resets, inline vitals beacon
  // and the redirect script whose "Stay here" never empties the results box.
  // Release 2 and T24 only raised the page script's number: with 23 in its place the page is the recorded one, letter for letter.
  // T455.2-10 and T455.2-11 added two named pieces, the line behind Back and the waiting of an early Continue: without exactly these it is still that page.
  expect(createHash("sha256").update(withoutFirstMoment(withNumber23(html))).digest("hex")).toBe("6f62cf4507566a0541c3e5a0bc59586eb94ff57ee1568a2530eb0371220b267b");
});

it.each(["/media/logo.png", `https://${host}/media/logo.png`])("resizes the same-origin OG logo %s on the funnel host", async logo => {
  const html = await renderShell({ logo: logo + "?v=1&lang=en" });
  expect(html).toContain(`<meta property="og:image" content="https://${host}/cdn-cgi/image/width=1200,fit=scale-down/media/logo.png?v=1&amp;lang=en">`);
});

it("keeps the original OG behavior for off-origin media and other local images", async () => {
  expect(await renderShell({ logo: "https://cdn.example/media/logo.png" })).not.toContain('property="og:image"');
  expect(await renderShell({ logo: "/brand/logo.png" })).toContain(`<meta property="og:image" content="https://${host}/brand/logo.png">`);
});
