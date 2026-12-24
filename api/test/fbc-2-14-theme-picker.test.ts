import { logoHintCss } from "../src/admin/leadgen/sections-handlers";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type {
  LeadgenFunnelApi, LeadgenFunnelVariantApi, LeadgenQuoteApi, LeadgenSectionApi,
} from "../src/admin/leadgen/db-types";
import { module as playModule } from "../src/admin/leadgen/studio/play";
import { module as previewModule, previewRequestBody, previewThemeChoices } from "../src/admin/leadgen/studio/preview";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import app from "../src/index";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { MiniNode, miniDocument } from "./helpers/mini-dom";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine, markOlderEngine } from "./helpers/dyn-look-engine-marker";

const api = "/api/admin/leadgen";
const themes = [
  { name: "Spruce", background: "#E5F2EC", brand: "#18563F", align: "left", thickness: "s", counter: false },
  { name: "Amber", background: "#FFF0C8", brand: "#713C14", align: "center", thickness: "l", counter: false },
  { name: "Midnight", background: "#121C32", brand: "#758DDA", align: "right", thickness: "m", counter: true },
] as const;
type Funnel = LeadgenFunnelApi & { variants: LeadgenFunnelVariantApi[] };
type Quote = LeadgenQuoteApi & { funnels: Funnel[] };
type SavedFunnel = typeof themes[number] & {
  quote: Quote; funnel: Funnel; variant: LeadgenFunnelVariantApi; siteId: string; slug: string;
  logo: string; shared: LeadgenSectionApi;
};
type PreviewReply = { preview: { html: string; css: string } };

// Include the region itself in the comparison (attributes control the frame's layout).
function markup(node: MiniNode): string {
  const wrapper = new MiniNode("div");
  wrapper.appendChild(node.cloneNode(true));
  return wrapper.innerHTML;
}

describe.skipIf(!hasSqlite)("L2-14 saved-funnel previews", () => {
  let db: SqliteDb;
  let bindings: Env;
  let edited: LeadgenSectionApi;
  let unusedFunnel: Funnel;
  const targets: SavedFunnel[] = [];

  async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const url = path.startsWith("/api/admin/") ? path : api + path;
    const res = await admin.request(url, {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }, bindings, ctx);
    await Promise.all(promises);
    const json = await res.json();
    expect(res.status, method + " " + path + " " + JSON.stringify(json)).toBe(status);
    return json as T;
  }

  function section(key: string, headline: string) {
    return request<LeadgenSectionApi>("POST", "/sections", {
      activity: "quote_funnel", vertical: "finance", section_name: headline, headline_text: headline,
      content_json: { components: [
        { type: "QuestionHeadline", question_id: "headline", bind: "section_headline" },
        { type: "TwoButtonYesNo", question_id: key, question_key: key, internal_field: key, answer_type: "boolean" },
        { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
      ] },
    }, 201);
  }

  beforeAll(async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    db = createDb();
    const { kv, store } = makeKvStub();
    bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "preview-theme-picker-test",
      CACHE: Object.assign(kv, {
        async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
        async list({ prefix = "" } = {}) {
          return { keys: [...store.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })), list_complete: true };
        },
      }),
    };
    edited = await section("coverage", "Choose your coverage");
    for (const theme of themes) {
      const slug = theme.name.toLowerCase();
      const siteId = slug + "-site";
      const hostname = siteId + ".example";
      addSite(db, siteId, theme.name, "finance");
      db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(siteId, hostname);
      const logo = "https://" + hostname + "/media/brand.svg";
      await request("PATCH", "/api/admin/settings", {
        site_id: siteId, updates: { site_name: theme.name + " Insurance", site_logo_url: logo },
      });

      const quote = await request<Quote>("POST", "/quotes", { quote_name: theme.name, funnel_name: theme.name + " plan",
        activity: "quote_funnel", verticals: ["finance"] }, 201);
      const funnel = quote.funnels[0]!;
      await markOlderEngine(db, funnel.public_id); // only the counter theme's funnel is a newer-engine one here; a new funnel is born there
      const variant = funnel.variants[0]!;
      const shared = await section(slug, "Welcome to " + theme.name);
      await request("POST", "/quotes/" + quote.public_id + "/shared-page", { sections: [{ section_id: shared.id }] }, 201);
      await request("PUT", "/variants/" + variant.public_id, { sections: [{ section_id: edited.id }] });
      await request("PUT", "/funnels/" + funnel.public_id + "/theme", { theme_json: {
        version: 1, palette: { page_background: theme.background, brand_primary: theme.brand },
      } });
      await request("PUT", "/funnels/" + funnel.public_id + "/frame", { frame_config_json: {
        version: 1, template: "header-footer", background: { role: "page_background", style: "flat" },
        header: { logo_source: "site", brand_name: "", logo_align: theme.align, tagline: theme.name + " coverage" },
        progress: { style: "bar", thickness: theme.thickness, show_label: false },
        footer: { enabled: true, show_on: "all", show_logo: true, trust_text: theme.name + " member services" },
      } });
      if (theme.counter) {
        await markNewerEngine(db, funnel.public_id); // CR-S2-8: the header step counter (quote progress settings) is a newer-engine feature
        await request("PUT", "/dyn/l6/progress?quote=" + quote.public_id, {
          counter: { place: "header", side: "right", format: "step_words", hide_on: [] },
        });
      }
      await request("PUT", "/quotes/" + quote.public_id + "/activation/" + siteId, { enabled: true, slug });
      targets.push({ ...theme, quote, funnel, variant, siteId, slug, logo, shared });
    }
    unusedFunnel = await request<Funnel>("POST", "/quotes/" + targets[0]!.quote.public_id + "/funnels", {
      funnel_name: "Unplaced plan",
    }, 201);
  });

  afterAll(() => {
    db?.close();
    __resetDynamicRegistryForTests();
    vi.unstubAllGlobals();
  });

  it("lists every saved funnel once, including a sibling that does not use the current section", async () => {
    const { items: quotes } = await request<{ items: LeadgenQuoteApi[] }>("GET", "/quotes");
    const funnelsByQuote: Record<string, Funnel[]> = {};
    for (const quote of quotes) {
      const { items } = await request<{ items: Funnel[] }>("GET", "/quotes/" + quote.public_id + "/funnels");
      funnelsByQuote[quote.public_id] = items;
    }
    const expected = [targets[1]!, targets[2]!, targets[0]!].map(({ quote, funnel }) => ({
      label: quote.quote_name + " · " + funnel.funnel_name, funnelPublicId: funnel.public_id,
    }));
    expected.push({ label: targets[0]!.quote.quote_name + " · Unplaced plan", funnelPublicId: unusedFunnel.public_id });
    expect(previewThemeChoices(quotes, funnelsByQuote)).toEqual(expected);
    expect(previewThemeChoices(quotes.concat(quotes), funnelsByQuote)).toEqual(expected);
  });

  it.each(themes)("matches the public $name frame and theme around the same section", async theme => {
    const target = targets.find(row => row.name === theme.name)!;
    const body = previewRequestBody({ content: edited.content_json, viewport: "mobile",
      funnelPublicId: target.funnel.public_id, variantPublicId: target.variant.public_id, siteId: target.siteId });
    const { preview } = await request<PreviewReply>("POST", "/sections/preview", {
      ...body, section_public_id: edited.public_id, headline: edited.headline_text,
      subheadline: edited.subheadline_text, continue_mode: edited.continue_mode, design_overrides: edited.design_overrides_json,
    });
    // The public resolver batches SELECTs. The admin test kit batches writes.
    const tenant = { ...bindings, DB: env(db).DB };
    tenant.DB.batch = <T>(statements: D1PreparedStatement[]) => Promise.all(statements.map(q => q.all<T>()));
    const served = await app.request("https://" + target.siteId + ".example/lg/" + target.slug, {}, tenant);
    expect(served.status).toBe(200);
    const livePage = miniDocument(await served.text());
    const live = livePage.getElementById("lg-funnel-root")!;
    const drawn = miniDocument(preview.html).getElementById("lg-funnel-root")!;
    const sectionSelector = '[data-lg-section-id="' + edited.public_id + '"]';
    expect(live.querySelector(sectionSelector)!.querySelector("h1")!.textContent).toBe(edited.headline_text);
    // CR-S2-42 / CR-S6-14: only the newer-engine visitor marks this flat fixture's stored parts.
    const { components } = edited.content_json as { components: { type: string; question_id: string }[] };
    const liveSection = live.querySelector(sectionSelector)!;
    expect(drawn.querySelector("[data-lg-part]")).toBeNull();
    expect(liveSection.hasAttribute("data-lg-part")).toBe(false);
    const markers = liveSection.querySelectorAll("[data-lg-part]");
    const counts = new Map<string, number>();
    const expected = components.map(({ type }) => {
      const index = counts.get(type) ?? 0;
      counts.set(type, index + 1);
      return `${type}:${index}`;
    });
    expect(markers.map(node => node.getAttribute("data-lg-part"))).toEqual(theme.counter ? expected : []);
    for (const [i, node] of markers.entries()) {
      expect(node.getAttribute("data-component-type")).toBe(components[i]!.type);
      expect(node.getAttribute("data-question-id")).toBe(components[i]!.question_id);
      node.removeAttribute("data-lg-part");
    }
    expect(drawn.querySelector(sectionSelector)!.innerHTML).toBe(live.querySelector(sectionSelector)!.innerHTML);
    expect(drawn.getAttribute("data-funnel-id")).toBe(target.funnel.public_id);
    expect(drawn.getAttribute("data-funnel-variant-id")).toBe(target.variant.public_id);
    // serve.ts emits the runtime pack's #lg-dyn-theme before the page frame's chromeCss.
    const frameSheets = livePage.head!.querySelectorAll("style").filter(sheet => sheet.id !== "lg-dyn-theme");
    expect(frameSheets).toHaveLength(1);
    // P15 A1 (FULL-FB): on a dynamic page the canvas draws the live page's #lg-dyn-theme sheet too, after the frame
    // sheet (its values hold no "<", so the visitor's "\3c " escape leaves the text equal). A classic page has none.
    const dynSheet = livePage.getElementById("lg-dyn-theme")?.textContent ?? "";
    expect(dynSheet === "").toBe(theme.name !== "Midnight");
    expect(preview.css).toBe(frameSheets[0]!.textContent + dynSheet + (dynSheet === "" ? "" : logoHintCss)); // the editor's own "No logo" hint
    expect(preview.css).toContain("--lg-role-page_background:" + target.background);
    expect(preview.css).toContain("--lg-role-brand_primary:" + target.brand);

    const headerSelector = '[data-frame-region="header"]';
    const liveHeader = live.querySelector(headerSelector)!.cloneNode(true);
    const previewHeader = drawn.querySelector(headerSelector)!.cloneNode(true);
    expect(liveHeader.querySelector(".lg-logo-img")!.getAttribute("src")).toBe(target.logo);
    expect(liveHeader.querySelector(".lg-frame-brand-name")!.textContent).toBe(theme.name + " Insurance");
    expect(liveHeader.querySelector(".lg-frame-tagline")!.textContent).toBe(theme.name + " coverage");
    const counter = ".lg-frame-header-counter";
    if (theme.counter) {
      expect(liveHeader.querySelector(counter)!.textContent).toBe("Step 1 of 2");
      // L8a-14b owns the counter and its grid placement in the composed preview.
      for (const header of [liveHeader, previewHeader]) {
        const node = header.querySelector(counter);
        if (node) header.removeChild(node);
        header.classList.remove("lg-frame-header--counter-right");
      }
    } else {
      expect(liveHeader.querySelector(counter)).toBeNull();
    }
    expect(markup(previewHeader)).toBe(markup(liveHeader));

    const region = (name: string) => '[data-frame-region="' + name + '"]';
    expect(live.querySelector(region("background"))!.classList.contains("lg-frame-bg-role-page_background")).toBe(true);
    const progress = live.querySelector(region("progress"))!;
    expect(progress.classList.contains("lg-frame-progress--th-" + theme.thickness)).toBe(true);
    expect(progress.querySelector('[role="progressbar"]')!.getAttribute("aria-valuemax")).toBe("2");
    expect(live.querySelector(region("footer"))!.textContent).toContain(theme.name + " member services");
    for (const selector of [region("background"), ".lg-logo-img", region("progress"), region("footer")]) {
      expect(markup(drawn.querySelector(selector)!), selector).toBe(markup(live.querySelector(selector)!));
    }
  });

  it("shows the unit alone with the frame switched off", async () => {
    const { preview } = await request<PreviewReply>("POST", "/sections/preview", {
      ...previewRequestBody({ content: edited.content_json, viewport: "desktop", funnelPublicId: null }),
      section_public_id: edited.public_id, headline: edited.headline_text,
    });
    const unit = miniDocument(preview.html);
    expect(unit.querySelector(".lg-preview-desktop h1")!.textContent).toBe(edited.headline_text);
    expect(unit.querySelector("[data-frame-region]")).toBeNull();
  });

  function browserStorage() {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
  }

  function openDraft(localStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void },
    unavailable: (path: string) => boolean = () => false) {
    const ctx = { sectionPublicId: null, quoteId: null, live: false };
    const document = miniDocument('<div data-studio-module="preview">' + previewModule.html(ctx) +
      '</div><div data-studio-module="play">' + playModule.html(ctx) +
      '</div><div class="studio-cell-canvas"><div data-studio-canvas></div></div>');
    const root = document.querySelector('[data-studio-module="preview"]')!;
    const tab = { document: miniDocument("<html><head></head><body></body></html>"), opener: {},
      innerWidth: 1280, innerHeight: 800, addEventListener: vi.fn() };
    const open = vi.fn(() => tab);
    const draft = { public_id: null, content: edited.content_json, headline_text: "Unsaved headline",
      continue_mode: edited.continue_mode, design_overrides: edited.design_overrides_json };
    const studio = { state: () => draft, draftSection: () => draft, select: vi.fn(), on: vi.fn() };
    const fetch = vi.fn((url: string, init: RequestInit) => {
      const route = new URL(url, "https://studio.example");
      if (unavailable(route.pathname)) return Promise.resolve(new Response(null, { status: 503 }));
      // Exercise the real directory's paging with a small catalogue.
      if (route.pathname === api + "/quotes") route.searchParams.set("page_size", "1");
      return admin.request(route.pathname + route.search, init, bindings);
    });
    const inspectorEvents = new Map<string, () => void>();
    runInNewContext(previewModule.script, { document, setTimeout, clearTimeout, window: {
      __LG_INSPECTOR__: {
        module: (_: string, impl: { mount(el: MiniNode, client: typeof studio): void }) => impl.mount(root, studio),
        on: (event: string, fn: () => void) => inspectorEvents.set(event, fn),
      },
      localStorage, fetch, open,
    } });
    const canvas = document.querySelector(".studio-cell-canvas .studio-preview-canvas")!;
    const control = (name: string) => document.querySelector("[data-preview-" + name + "]")!;
    const options = (name: string) => control(name).querySelectorAll("option").map(option => option.value);
    function choose(name: string, value: string) {
      expect(options(name)).toContain(value);
      control(name).value = value;
      control(name).fire("change");
    }
    const drawn = () => canvas.getAttribute("srcdoc") ?? "";
    const renders = () => fetch.mock.calls.filter(([url]) => url === api + "/sections/preview");
    return { canvas, control, options, choose, drawn, renders, document, studio, draft, inspectorEvents, open, tab };
  }

  it("previews a new draft in any saved funnel, jumps read-only, and reopens the same document", async () => {
    const storage = browserStorage();
    const view = openDraft(storage);
    const target = targets[0]!;
    const otherSite = targets[1]!;
    await vi.waitFor(() => expect(view.options("in")).toHaveLength(4));
    expect(view.options("in")).toContain(unusedFunnel.public_id);
    view.choose("in", target.funnel.public_id);
    await vi.waitFor(() => expect(view.drawn()).toContain(target.logo));
    expect(view.drawn()).toContain(view.draft.headline_text);
    expect(view.control("version").value).toBe(target.variant.public_id);
    expect(view.options("screen")).toContain(target.shared.public_id);
    expect(view.options("screen")).not.toContain(otherSite.shared.public_id);
    expect(view.control("screen").closest("[data-play-controls]")).not.toBeNull();

    view.draft.headline_text = "Pending inspector edit";
    view.inspectorEvents.get("changes")!();
    expect(view.control("open").disabled).toBe(true);
    await vi.waitFor(() => expect(view.drawn()).toContain(view.draft.headline_text));

    view.choose("site", otherSite.siteId);
    view.choose("screen", target.shared.public_id);
    view.document.querySelector('[data-preview-device="desktop"]')!.click();
    await vi.waitFor(() => {
      expect(view.drawn()).toContain(target.shared.headline_text);
      expect(view.drawn()).toContain(otherSite.logo);
    });
    expect(view.drawn()).not.toContain(view.draft.headline_text);
    expect(view.canvas.getAttribute("data-device")).toBe("desktop");
    const jumpedDoc = miniDocument(view.drawn());
    Object.assign(view.canvas, { contentDocument: jumpedDoc });
    view.canvas.fire("load");
    jumpedDoc.querySelector('[data-question-id="headline"]')!.click();
    expect(view.studio.select).not.toHaveBeenCalled();
    expect(view.draft.public_id).toBeNull();

    const count = view.renders().length;
    view.control("refresh").click();
    await vi.waitFor(() => {
      expect(view.renders().length).toBeGreaterThan(count);
      expect(view.control("open").disabled).toBe(false);
    });
    const renderedCount = view.renders().length;
    view.control("open").click();
    expect(view.open).toHaveBeenCalledTimes(1);
    const tabFrame = view.tab.document.querySelector("iframe")!;
    expect(tabFrame.getAttribute("srcdoc")).toBe(view.drawn());
    expect(tabFrame.getAttribute("sandbox")).toBe(view.canvas.getAttribute("sandbox"));
    expect(view.renders()).toHaveLength(renderedCount);

    view.control("frame").checked = false;
    view.control("frame").fire("change");
    await vi.waitFor(() => expect(view.drawn()).toContain('class="lg-preview lg-preview-desktop"'));
    expect(view.drawn()).toContain(target.shared.headline_text);
    expect(miniDocument(view.drawn()).querySelector("[data-frame-region]")).toBeNull();
    const reopened = openDraft(storage);
    await vi.waitFor(() => expect(reopened.drawn()).toContain(reopened.draft.headline_text));
    expect(reopened.control("in").value).toBe(target.funnel.public_id);
    expect(reopened.control("site").value).toBe(otherSite.siteId);
    expect(reopened.control("frame").checked).toBe(false);
    expect(reopened.canvas.getAttribute("data-device")).toBe("desktop");
  });

  it("recovers the operator’s chosen funnel and site after a partial catalogue response", async () => {
    const storage = browserStorage();
    const target = targets[2]!;
    const chosenSite = targets[1]!;
    const first = openDraft(storage);
    await vi.waitFor(() => expect(first.options("in")).toContain(target.funnel.public_id));
    first.choose("in", target.funnel.public_id);
    await vi.waitFor(() => expect(first.options("site")).toContain(chosenSite.siteId));
    first.choose("site", chosenSite.siteId);
    await vi.waitFor(() => expect(first.drawn()).toContain(chosenSite.logo));

    let offline = true;
    const reopened = openDraft(storage, path => offline && path === api + "/quotes/" + target.quote.public_id + "/funnels");
    await vi.waitFor(() => expect(reopened.control("retry").hidden).toBe(false));
    expect(reopened.options("in")).not.toContain(target.funnel.public_id);
    reopened.document.querySelector('[data-preview-device="desktop"]')!.click();
    offline = false;
    reopened.control("retry").click();
    await vi.waitFor(() => expect(reopened.drawn()).toContain(chosenSite.logo));
    expect(reopened.control("in").value).toBe(target.funnel.public_id);
    expect(reopened.control("version").value).toBe(target.variant.public_id);
    expect(reopened.control("site").value).toBe(chosenSite.siteId);
  });

  it("lists each version’s screens in visitor order even when browser storage is unavailable", async () => {
    const control = unusedFunnel.variants[0]!;
    const opening = await section("opening", "First on page one");
    const inserted = await section("inserted", "Added to page one");
    const last = targets[2]!.shared;
    await request("PUT", "/variants/" + control.public_id, { sections: [{ section_id: opening.id }, { section_id: last.id }] });
    await request("POST", "/funnels/" + unusedFunnel.public_id + "/place-section", {
      section_id: inserted.public_id, page: 1, as: "same",
    });
    const experiment = await request<{ public_id: string }>("POST", "/funnels/" + unusedFunnel.public_id + "/experiments", {}, 201);
    await request("POST", "/experiments/" + experiment.public_id + "/start", {});
    const version = await request<LeadgenFunnelVariantApi>("POST", "/variants/" + control.public_id + "/fork", {}, 201);
    const onlyInVersion = targets[1]!.shared;
    await request("PUT", "/variants/" + version.public_id, { sections: [{ section_id: onlyInVersion.id }] });

    const unavailable = () => { throw new Error("Storage unavailable"); };
    const view = openDraft({ getItem: unavailable, setItem: unavailable });
    await vi.waitFor(() => expect(view.options("in")).toContain(unusedFunnel.public_id));
    view.choose("in", unusedFunnel.public_id);
    await vi.waitFor(() => expect(view.options("screen")).toEqual([
      "", targets[0]!.shared.public_id, opening.public_id, inserted.public_id, last.public_id,
    ]));
    expect(view.options("screen")).not.toContain(onlyInVersion.public_id);
    view.choose("version", version.public_id);
    await vi.waitFor(() => expect(view.options("screen")).toContain(onlyInVersion.public_id));
    view.choose("screen", onlyInVersion.public_id);
    await vi.waitFor(() => expect(view.drawn()).toContain(onlyInVersion.headline_text));
    const document = miniDocument(view.drawn());
    expect(document.getElementById("lg-funnel-root")!.getAttribute("data-funnel-variant-id")).toBe(version.public_id);
    expect(document.querySelector("[data-lg-section]")!.getAttribute("data-lg-section-id")).toBe(onlyInVersion.public_id);
    view.choose("version", control.public_id);
    await vi.waitFor(() => expect(view.drawn()).toContain(view.draft.headline_text));
    expect(view.options("screen")).not.toContain(onlyInVersion.public_id);
  });

  it.todo("header counter parity — L8a-14b");
});
