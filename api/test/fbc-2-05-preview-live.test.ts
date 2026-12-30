// A12, L2-05. Quote/funnel creation, placement and public serving follow
// leadgen-section-preview-frame.test.ts (seedFixture). Both sections go through
// POST /api/admin/leadgen/sections, createSectionHandler in admin/leadgen/router.ts.
import { logoHintCss } from "../src/admin/leadgen/sections-handlers";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeadgenSectionApi } from "../src/admin/leadgen/db-types";
import { module as preview, previewRequestBody } from "../src/admin/leadgen/studio/preview";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import app from "../src/index";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { withoutFirstMoment } from "./helpers/recorded-page";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const site = "preview-site";
const hostname = site + ".example";
type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: (Entity & { variants: Entity[] })[] };
type FetchPreview = (url: string, init: RequestInit) => Promise<Response>;
type Draft = Pick<LeadgenSectionApi, "headline_text" | "subheadline_text" | "continue_mode"> & {
  public_id: string | null; content: unknown; design_overrides?: unknown;
};

// Mount the actual serialized module. The same request built here paints the
// canvas and passes through the admin router in the public-page comparisons.
function mount(draft: Draft, fetch: FetchPreview, opened: { quoteId?: string; saved?: unknown } = {}) {
  const ctx = { sectionPublicId: draft.public_id, quoteId: null, live: false };
  const document = miniDocument('<div data-module>' + preview.html(ctx) +
    '</div><div class="studio-cell-canvas"><div data-studio-canvas></div></div>' +
    (opened.quoteId ? `<div data-insp-root data-insp-quote-id="${opened.quoteId}"></div>` : ""));
  const root = document.querySelector("[data-module]")!;
  const listeners = new Map<string, () => void>();
  const studio = {
    state: () => ({ public_id: draft.public_id, content: draft.content }),
    draftSection: () => ({ ...draft }),
    on: (event: string, listener: () => void) => listeners.set(event, listener),
    select: vi.fn(),
  };
  const register = (key: string, impl: { mount(el: MiniNode, api: typeof studio): void }) => {
    expect(key).toBe("preview");
    impl.mount(root, studio);
  };
  const requests = vi.fn(fetch);
  runInNewContext(preview.script, {
    document, window: { __LG_INSPECTOR__: { module: register }, fetch: requests,
      ...(opened.saved !== undefined && { localStorage: { getItem: () => JSON.stringify(opened.saved), setItem() {} } }) },
    setTimeout, clearTimeout,
  });
  const canvas = document.querySelector(".studio-cell-canvas .studio-preview-canvas")!;
  const picker = root.querySelector("[data-preview-in]")!;
  const bodies = () => requests.mock.calls.filter(([url]) => url === api + "/sections/preview")
    .map(([, init]) => JSON.parse(String(init.body)) as Record<string, unknown>);
  const drawn = () => canvas.getAttribute("srcdoc") ?? "";
  function loadCanvas(html = drawn()) {
    const contentDocument = miniDocument(html);
    Object.assign(canvas, { contentDocument });
    canvas.fire("load");
    return contentDocument;
  }
  return { root, picker, bodies, drawn, loadCanvas, emit: (event: string) => listeners.get(event)!() };
}

it("sends only real frame IDs and requests live matching only with a funnel", () => {
  const opts = { content: { components: [] }, viewport: "desktop" as const };
  const unit = { content_json: JSON.stringify(opts.content), viewport: "desktop" };
  for (const funnelPublicId of [null, "", "  "]) {
    expect(previewRequestBody({ ...opts, funnelPublicId, variantPublicId: "version", siteId: site })).toEqual(unit);
  }
  expect(previewRequestBody({ ...opts, funnelPublicId: "funnel", variantPublicId: null, siteId: "" }))
    .toEqual({ ...unit, match_live: true, frame_context: { funnel_public_id: "funnel" } });
  expect(previewRequestBody({ ...opts, content: unit.content_json, funnelPublicId: "funnel", variantPublicId: "version", siteId: site }))
    .toEqual({ ...unit, match_live: true, frame_context: { funnel_public_id: "funnel", variant_public_id: "version", site_id: site } });
});

it("skips unowned usage rows, keeps the operator's pick on save, and discards a late canvas reply", async () => {
  vi.useFakeTimers();
  try {
    const draft: Draft = { public_id: "section", content: { components: [] }, headline_text: "Start", subheadline_text: null, continue_mode: "button" };
    const usage = [
      { funnel_public_id: null }, { funnel_public_id: "first", variant_public_id: "a" },
      { funnel_public_id: "first", variant_public_id: "b" }, { funnel_public_id: "second", variant_public_id: "c" },
    ];
    let finishFirst!: (value: Response) => void;
    const first = new Promise<Response>(resolve => { finishFirst = resolve; });
    const response = (html: string) => Response.json({ preview: { css: "", html } });
    const view = mount(draft, async (url, init) => {
      if (url.endsWith("/usage")) return Response.json({ usage: { variants: usage, rules: [] } });
      const body = JSON.parse(String(init.body));
      return body.frame_context.funnel_public_id === "first" ? first : response(body.headline);
    });
    await vi.runAllTimersAsync();
    expect(view.picker.querySelectorAll("option").map(o => o.value)).toEqual(["first", "second"]);
    expect(view.bodies()[0]?.frame_context).toEqual({ funnel_public_id: "first", variant_public_id: "a" });
    view.picker.value = "second";
    view.picker.fire("change");
    view.root.querySelector('[data-preview-device="desktop"]')!.click();
    await vi.runAllTimersAsync();
    expect(view.bodies().at(-1)).toMatchObject({ viewport: "desktop", frame_context: { funnel_public_id: "second", variant_public_id: "c" } });
    draft.headline_text = "Edited headline";
    view.emit("change");
    await vi.runAllTimersAsync();
    expect(view.drawn()).toContain("<body>Edited headline</body>");
    view.emit("saved");
    await vi.runAllTimersAsync();
    expect(view.picker.value).toBe("second");
    finishFirst(response("Superseded preview"));
    await vi.runAllTimersAsync();
    expect(view.drawn()).toContain("<body>Edited headline</body>");
  } finally {
    vi.useRealTimers();
  }
});

// FULL-FK: Preview in starts on the funnel the editor was opened from (quote_id) or, opened from the Sections list, on
// the section's only funnel — over a remembered pick of another funnel. Otherwise the remembered pick, as before.
describe("FULL-FK Preview in starts on the opened funnel", () => {
  const draft: Draft = { public_id: "section", content: { components: [] }, headline_text: "Start", subheadline_text: null, continue_mode: "button" };
  const quotes = [{ id: 16, public_id: "q16", quote_name: "Walk" }, { id: 17, public_id: "q17", quote_name: "Run" }];
  const funnels: Record<string, { public_id: string; funnel_name: string; variants: { public_id: string; status: string }[] }[]> = {
    q16: [{ public_id: "first", funnel_name: "A", variants: [{ public_id: "a", status: "active" }] }],
    q17: [{ public_id: "second", funnel_name: "B", variants: [{ public_id: "b", status: "active" }] },
      { public_id: "third", funnel_name: "C", variants: [{ public_id: "c", status: "active" }] }],
  };
  const row = (quote: { id: number; public_id: string }, funnel: string | null, variant: string | null) =>
    ({ quote_id: quote.id, quote_public_id: quote.public_id, funnel_public_id: funnel, variant_public_id: variant });
  async function start(usage: unknown[], opened: { quoteId?: string; saved?: unknown } = {}) {
    vi.useFakeTimers();
    try {
      const view = mount(draft, async url => {
        if (url.startsWith(api + "/quotes?")) return Response.json({ items: quotes, paging: { has_next: false } });
        const own = /\/quotes\/(q\d+)\/funnels$/.exec(url);
        if (own) return Response.json({ items: funnels[own[1]!] });
        if (url.endsWith("/usage")) return Response.json({ usage: { variants: usage, rules: [] } });
        if (url.endsWith("/activation")) return Response.json({ sites: [] });
        if (url.endsWith("/structure")) return Response.json({ funnels: [], shared_page: null });
        return Response.json({ preview: { css: "", html: "" } });
      }, opened);
      await vi.runAllTimersAsync();
      return { picker: view.picker.value, frame: view.bodies().at(-1)?.frame_context };
    } finally { vi.useRealTimers(); }
  }
  const shared = [row(quotes[0]!, "first", "a"), row(quotes[1]!, "third", "c")];

  it("opened from a funnel (quote_id): that funnel, its placement first, over a remembered pick", async () => {
    expect(await start(shared, { quoteId: "17", saved: { funnel: "first" } }))
      .toEqual({ picker: "third", frame: { funnel_public_id: "third", variant_public_id: "c" } });
    // A quote the section is not placed in still opens on that quote's funnel.
    expect((await start([row(quotes[0]!, "first", "a")], { quoteId: "17" })).picker).toBe("second");
  });

  it("opened from the Sections list: the section's only funnel, over a remembered pick of another funnel", async () => {
    expect(await start([row(quotes[1]!, "third", "c"), row(quotes[1]!, "third", "c")], { saved: { funnel: "first" } }))
      .toEqual({ picker: "third", frame: { funnel_public_id: "third", variant_public_id: "c" } });
    // A quote-wide use (a pop-up rule) reaches the quote's one funnel.
    expect((await start([row(quotes[0]!, null, null)], { saved: { funnel: "second" } })).picker).toBe("first");
  });

  it("a section of several funnels keeps the remembered pick, else its first placement, as before", async () => {
    expect((await start(shared, { saved: { funnel: "second" } })).picker).toBe("second");
    expect((await start(shared)).picker).toBe("first");
    // A quote-wide use of a quote with two funnels names no single funnel: the list's first, as before.
    expect((await start([row(quotes[1]!, null, null)])).picker).toBe("second");
  });
});

describe.skipIf(!hasSqlite)("V2 section preview and GET /lg/:slug", () => {
  let db: SqliteDb;
  let bindings: Env;
  beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
  afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
  beforeEach(() => {
    db = createDb();
    addSite(db, site, "Preview", "finance");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, hostname);
    const { kv, store } = makeKvStub();
    bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "section-preview-test-key", CACHE: Object.assign(kv, {
      async getWithMetadata(key: string) { return { value: await kv.get(key), metadata: null }; },
      async list({ prefix = "" } = {}) {
        return { keys: [...store.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })), list_complete: true };
      },
    }) };
  });
  afterEach(() => db.close());

  async function request<T = Entity>(method: string, path: string, body: unknown, status = 200) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request(api + path, {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }, bindings, ctx);
    await Promise.all(promises);
    const json = await res.json();
    expect(res.status, method + " " + path + " " + JSON.stringify(json)).toBe(status);
    return json as T;
  }
  function createSection(key: string, panel = false) {
    const components: LeadgenComponentNode[] = [
      { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
      { type: "TwoButtonYesNo", question_id: key, question_key: key, internal_field: key, answer_type: "boolean" },
      { type: "ContinueButton", question_id: "next", props: { label: "Next" } },
    ];
    if (panel) components.unshift({ type: "BackgroundPanel", question_id: "old_panel", children: [
      { type: "TextBlock", question_id: "panel_text", props: { text: "Existing panel" } },
    ] });
    return request<LeadgenSectionApi>("POST", "/sections", { activity: "quote_funnel", vertical: "finance",
      section_name: key, headline_text: "Choose " + key, content_json: { components } }, 201);
  }
  function openSection(section: LeadgenSectionApi) {
    return mount({ ...section, content: section.content_json, design_overrides: section.design_overrides_json },
      async (url, init) => admin.request(url, init, bindings));
  }
  async function publicPage() {
    // The public resolver batches SELECTs. The shared admin test kit batches writes.
    const tenant = { ...bindings, DB: env(db).DB };
    tenant.DB.batch = <T>(statements: D1PreparedStatement[]) => Promise.all(statements.map(q => q.all<T>()));
    const res = await app.request("https://" + hostname + "/lg/coverage", {}, tenant);
    expect(res.status).toBe(200);
    return res.text();
  }
  function visitorMarkup(root: MiniNode) {
    const frame = root.cloneNode(true);
    for (const hint of frame.querySelectorAll("[data-lg-editor-only]")) hint.parentNode!.removeChild(hint);
    return frame.innerHTML;
  }

  it.each([
    { name: "themed minimal frame", template: "minimal", slot: "bare", panel: false },
    { name: "quote's saved template default", template: "centered", slot: "card", panel: false },
    { name: "minimal frame with a stored BackgroundPanel", template: "minimal", slot: "bare", panel: true },
    { name: "frameless funnel with a stored BackgroundPanel", template: null, slot: null, panel: true },
  ].flatMap(frame => (["older", "newer"] as const).map(kind => ({ ...frame, kind }))))("draws the live section, wrapper and slot for a $name ($kind funnel)", async ({ template, slot, panel, kind }) => {
    const quote = await request<Quote>("POST", "/quotes", { quote_name: "Coverage", activity: "quote_funnel", verticals: ["finance"] }, 201);
    const funnel = quote.funnels[0]!;
    if (kind === "older") await markOlderEngine(db, funnel.public_id); // a new funnel is born on the newer engine
    const variant = funnel.variants[0]!;
    const shared = await createSection("intro");
    const question = await createSection("coverage", panel);
    await request("POST", "/quotes/" + quote.public_id + "/shared-page", { sections: [{ section_id: shared.id }] }, 201);
    await request("PUT", "/variants/" + variant.public_id, { sections: [{ section_id: question.id }] });
    if (template !== null) {
      const theme = await request<{ item: { id: string } }>("POST", "/themes", {
        name: "Night", roles: { brand_primary: "#123456", accent: "#339966", page_bg: "#101820",
          card: "#262626", text: "#FFFFFF", success: "#0E7C3A", error: "#B23A2C" },
        typography: { headline_font: "Poppins", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      }, 201);
      await request("PUT", "/funnels/" + funnel.public_id + "/theme", { theme_json: { theme_id: theme.item.id } });
    }
    if (template === "centered") {
      const saved = await request("POST", "/frame-template-records", { name: "Wide coverage card",
        frame_json: { version: 1, template, header: { brand_name: "Coverage desk" }, section_slot: { max_width: "l" } } }, 201);
      await request("PATCH", "/quotes/" + quote.public_id, { default_template_id: saved.id });
    }
    expect(db.prepare("SELECT frame_config_json FROM leadgen_funnels WHERE id = ?").get(funnel.id))
      .toEqual({ frame_config_json: null });
    await request("PUT", "/quotes/" + quote.public_id + "/activation/" + site, { enabled: true, slug: "coverage" });
    const liveHtml = await publicPage();
    // T455.2-10: only the visitor's page has the line behind Back that hides it before the first paint; a preview runs no script and keeps Back
    // (designs/frame.ts visitorPage). Without exactly that line the two are the same.
    const live = miniDocument(withoutFirstMoment(liveHtml));
    const liveRoot = live.getElementById("lg-funnel-root")!;
    const liveSlot = liveRoot.querySelector(".lg-frame-slot");
    expect(liveRoot.getAttribute("data-frame-template")).toBe(template);
    if (slot) expect(liveSlot!.classList.contains("lg-frame-slot--" + slot)).toBe(true);
    else expect(liveSlot).toBeNull();
    if (template === "centered") expect(liveSlot!.classList.contains("lg-frame-slot--w-l")).toBe(true);
    if (template === "minimal") expect(liveRoot.querySelector('[data-frame-region="header"]')).toBeNull();
    const liveSection = liveRoot.querySelector('[data-lg-section-id="' + question.public_id + '"]')!;
    expect(liveSection.querySelector(".lg-question-card")).not.toBeNull();
    expect(liveSection.querySelector("h1")!.textContent).toBe("Choose coverage");
    expect(!!liveSection.querySelector('[data-question-id="old_panel"]')).toBe(panel && !template);
    expect(liveRoot.querySelector("[data-lg-editor-only]")).toBeNull();
    // Only the newer engine's visitor page names its stored parts, for our own tools (see fbc-2-14).
    const marked = liveRoot.querySelectorAll("[data-lg-part]");
    expect(marked.length > 0).toBe(kind === "newer");
    for (const part of marked) part.removeAttribute("data-lg-part");
    // Display the live question as the preview does, on its own at position zero.
    const sharedSection = liveRoot.querySelector('[data-lg-section-id="' + shared.public_id + '"]')!;
    sharedSection.parentNode!.removeChild(sharedSection);
    liveSection.hidden = false;
    liveSection.setAttribute("data-lg-index", "0");
    liveSection.setAttribute("data-screen-label", "01 · " + question.headline_text);

    const view = openSection(question);
    await vi.waitFor(() => expect(view.drawn()).toContain('id="lg-funnel-root"'));
    const expectedBody = previewRequestBody({ content: question.content_json, viewport: "mobile",
      funnelPublicId: funnel.public_id, variantPublicId: variant.public_id });
    expect(view.bodies()).toEqual([{ ...expectedBody, look_read_back: true, headline: question.headline_text, subheadline: question.subheadline_text,
      section_public_id: question.public_id, continue_mode: question.continue_mode, design_overrides: question.design_overrides_json }]);
    const drawn = view.loadCanvas();
    const root = drawn.getElementById("lg-funnel-root")!;
    expect(root.parentNode).toBe(drawn.body);
    expect(root.className).toBe(liveRoot.className);
    expect(root.getAttribute("data-frame-template")).toBe(template);
    expect(root.querySelector(".lg-frame-slot")?.className).toBe(liveSlot?.className);
    expect(visitorMarkup(root)).toBe(liveRoot.innerHTML);
    // The newer page has its theme sheet first; the canvas draws both, that one last. An older page has none.
    const liveCss = live.head!.querySelectorAll("style").find(sheet => sheet.id !== "lg-dyn-theme")!.textContent
      + (live.getElementById("lg-dyn-theme")?.textContent ?? "");
    expect(drawn.head!.querySelectorAll("style").at(-1)!.textContent)
      .toBe(liveCss + (template === null ? "" : logoHintCss)); // the editor's own hint, on a funnel with a theme
    if (template !== null) expect(liveCss).toContain("#101820");
    if (template === "centered") {
      // This site has no uploaded logo. The badge and optional settings link
      // belong to the editor. The saved brand name belongs to both pages.
      const sameSiteBody = previewRequestBody({ content: question.content_json, viewport: "mobile",
        funnelPublicId: funnel.public_id, variantPublicId: variant.public_id, siteId: site });
      const sameSite = await request<{ preview: { html: string } }>("POST", "/sections/preview",
        { ...view.bodies()[0], ...sameSiteBody });
      const siteRoot = view.loadCanvas(sameSite.preview.html).getElementById("lg-funnel-root")!;
      for (const canvasRoot of [root, siteRoot]) {
        expect(canvasRoot.querySelectorAll(".lg-frame-logo-fallback[data-lg-editor-only]")).toHaveLength(1);
        expect(canvasRoot.querySelector(".lg-frame-brand-name")!.textContent).toBe("Coverage desk");
      }
      expect(siteRoot.querySelector("[data-admin-preview-hint][data-lg-editor-only] a")?.getAttribute("href"))
        .toBe("/admin/settings?site_id=" + site);
      expect(liveRoot.querySelector(".lg-frame-logo-fallback, [data-admin-preview-hint]")).toBeNull();
      expect(visitorMarkup(siteRoot)).toBe(liveRoot.innerHTML);
    }
  });

  it("draws an unused section alone", async () => {
    const question = await createSection("unused");
    const view = openSection(question);
    await vi.waitFor(() => expect(view.drawn()).toContain(">Choose unused</h1>"));
    const [body] = view.bodies();
    expect(body).toBeDefined();
    expect(body).not.toHaveProperty("frame_context");
    expect(body).not.toHaveProperty("match_live");
    expect(view.drawn()).not.toContain('id="lg-funnel-root"');
    expect(view.drawn()).toContain('class="lg-preview lg-preview-mobile"');
  });
});
