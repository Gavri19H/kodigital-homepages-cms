import "./helpers/templates-mini-dom";
// A12, L8b-22. Quote, variant sections and activation follow
// leadgen-section-preview-frame.test.ts. The frame PUT, variant preview and
// mini-dom panel drive follow leadgen-f11-templates.test.ts.
//
// W0/live-copy (funnels, funnel_variants and quote_default_template):
// (a) No funnel uses a theme_id with a null frame. The seven stored themes
//     are inline and all seven funnels also have a stored frame.
// (b) Saved default, no frame: Car Insurance — Funnel A, Auto — Funnel A,
//     Test3 — Funnel A, car-insurance — Funnel A (quote defaults), and
//     New funnel 1 (funnel template).
// (b+c) A quote default and a stored frame: Car Insurance Match | Short,
//     Home Insurance | Match, Business Loans Match, Home Insurance | PD,
//     Business Loans | Match, Business Loans Match | PII.
// (c) Stored frame alone: Home Insurance — Funnel A, Home Security Solutions | Short,
//     Car Insurance | Match, Car Insurance | Contact.
// The remaining five have neither a frame, theme nor saved default:
// car — Funnel A, Car_ins — Funnel A, Car_insurissimo — Funnel A,
// Test1 — Funnel A, SMB Loans — Funnel A.
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import app from "../src/index";
import type { Env } from "../src/env";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const site = "frame-site";
const slug = "frame-preview";
const domain = site + ".example";
type Id = { id: number; public_id: string };
type Quote = Id & { funnels: (Id & { variants: Id[] })[] };
type FrameCase = "theme preset" | "quote default" | "stored frame" | "legacy";
type Call = { method: string; url: string; body?: Record<string, unknown> };
let db: SqliteDb;
let bindings: Env;

async function request<T = Id>(method: string, path: string, body: unknown, status = 200): Promise<T> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request(api + path, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, bindings, ctx);
  await Promise.all(promises);
  const json = await res.json();
  expect(res.status, method + " " + path + " " + JSON.stringify(json)).toBe(status);
  return json as T;
}

async function seed(frameCase: FrameCase) {
  const quote = await request<Quote>("POST", "/quotes", {
    quote_name: "Frame preview", activity: "quote_funnel", verticals: ["finance"],
  }, 201);
  const funnel = quote.funnels[0]!;
  const variant = funnel.variants[0]!;
  async function section(key: string) {
    return request("POST", "/sections", {
      activity: "quote_funnel", vertical: "finance", section_name: key, headline_text: key,
      content_json: { components: [
        { type: "TwoButtonYesNo", question_id: key, question_key: key, internal_field: key, answer_type: "boolean" },
        { type: "ContinueButton", question_id: "continue" },
      ] },
    }, 201);
  }
  const shared = await section("intro");
  const question = await section("coverage");
  await request("POST", `/quotes/${quote.public_id}/shared-page`, { sections: [{ section_id: shared.id }] }, 201);
  await request("PUT", `/variants/${variant.public_id}`, { sections: [{ section_id: question.id }] });

  let themeId = "";
  if (frameCase === "theme preset") {
    const theme = await request<{ item: { id: string } }>("POST", "/themes", {
      name: "Night",
      roles: { brand_primary: "#123456", accent: "#339966", page_bg: "#101010", card: "#262626",
        text: "#FFFFFF", success: "#0E7C3A", error: "#B23A2C" },
      typography: { headline_font: "Poppins", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    }, 201);
    themeId = theme.item.id;
    await request("PUT", `/funnels/${funnel.public_id}/theme`, { theme_json: { theme_id: themeId } });
  } else if (frameCase === "quote default") {
    const template = await request("POST", "/frame-template-records", {
      name: "Wide header", frame_json: { version: 1, template: "header-footer", section_slot: { max_width: "l" } },
    }, 201);
    await request("PATCH", `/quotes/${quote.public_id}`, { default_template_id: template.id });
  } else if (frameCase === "stored frame") {
    await request("PUT", `/funnels/${funnel.public_id}/frame`, {
      frame_config_json: { version: 1, template: "full-background", section_slot: { padding: "l" } },
    });
  }
  await request("PUT", `/quotes/${quote.public_id}/activation/${site}`, { enabled: true, slug });
  return { quote, funnel, variant, shared, themeId };
}

// GET /lg/:slug exercises serve.ts's resolveFrameComposition and shell render.
async function publicPage() {
  const tenant = { ...bindings, DB: env(db).DB };
  // The public resolver batches SELECTs. The shared admin test kit batches writes.
  tenant.DB.batch = <T>(queries: D1PreparedStatement[]) => Promise.all(queries.map(q => q.all<T>()));
  const res = await app.request(`https://${domain}/lg/${slug}`, {}, tenant);
  expect(res.status, "public funnel").toBe(200);
  return res.text();
}

function frameClasses(html: string) {
  const document = miniDocument(html);
  const root = document.getElementById("lg-funnel-root");
  expect(root, "funnel root").toBeTruthy();
  return { wrapper: root!.className, slot: root!.querySelector(".lg-frame-slot")?.className ?? null };
}

async function openTab(fixture: Awaited<ReturnType<typeof seed>>, classic = false) {
  const pathname = `/admin/leadgen/quotes/${fixture.quote.public_id}/edit`;
  const res = await admin.request(pathname + (classic ? "?inspector=1" : ""), {}, bindings);
  expect(res.status).toBe(200);
  const document = miniDocument(await res.text());
  const script = document.querySelector('.lg-qpanel[data-panel="templates"] script')!.textContent;
  const canvas = document.getElementById("lg-tpl-canvas-iframe")!;
  const calls: Call[] = [];
  const previewUrl = `${api}/variants/${fixture.variant.public_id}/preview`;
  const previews = () => calls.filter(call => call.url === previewUrl && call.method === "POST");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  runInNewContext(script, {
    document,
    window: { location: { hash: "#tab=templates", pathname }, setTimeout, clearTimeout, addEventListener() {} },
    MutationObserver: class { observe() {} },
    fetch(url: string, init: RequestInit = {}) {
      calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined });
      return admin.request(url, init, bindings);
    },
  });
  // T125 starts Templates on Phone. Select Desktop before the first preview
  // request so the live-frame comparisons still exercise the same viewport.
  if (!classic) {
    document.querySelector('[data-panel="templates"] [data-builder-device="desktop"]')!.click();
    expect(canvas.getAttribute("data-builder-viewport")).toBe("desktop");
  }
  const drawn = () => canvas.getAttribute("srcdoc") ?? "";
  await vi.runAllTimersAsync();
  expect(drawn().includes('id="lg-funnel-root"'), "Templates canvas drew the preview response").toBe(true);
  return { document, calls, previews, drawn };
}

describe.skipIf(!hasSqlite)("A12 · Templates preview and the public page", () => {
  beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
  afterAll(() => {
    __resetDynamicRegistryForTests();
    vi.unstubAllGlobals();
  });
  beforeEach(() => {
    db = createDb();
    addSite(db, site, "Frame site", "finance");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, domain);
    const { kv, store } = makeKvStub();
    bindings = {
      ...env(db),
      CACHE: Object.assign(kv, {
        async getWithMetadata(key: string) { return { value: await kv.get(key), metadata: null }; },
        async list({ prefix = "" } = {}) {
          const keys = [...store.keys()].filter(name => name.startsWith(prefix)).map(name => ({ name }));
          return { keys, list_complete: true, cursor: "" };
        },
      }),
      LEADGEN_CONFIG_SIGNING_KEY: "frame-preview-test-key",
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    db.close();
  });

  it.each([
    ["theme preset", "minimal", "lg-frame-slot--bare"],
    ["quote default", "header-footer", "lg-frame-slot--w-l"],
    ["stored frame", "full-background", "lg-frame-slot--pad-l"],
    ["legacy", null, null],
  ] as const)("opening a %s funnel shows its served wrapper and slot without writing", async (kind, template, slot) => {
    const fixture = await seed(kind);
    const live = frameClasses(await publicPage());
    if (template !== null) {
      expect(live.wrapper.split(" ")).toContain("lg-frame--" + template);
      expect(live.slot?.split(" ")).toContain(slot);
    } else {
      expect(live.slot).toBeNull();
    }
    const writes = () => db.prepare("SELECT total_changes() AS n").get();
    const before = writes();
    const tab = await openTab(fixture);
    const bodies = tab.previews().map(call => call.body);
    expect(bodies.length).toBeGreaterThan(0);
    expect(frameClasses(tab.drawn()), "Templates request " + JSON.stringify(bodies[0])).toEqual(live);
    for (const body of bodies) {
      expect(body).toEqual({ mode: "section", viewport: "desktop", section_public_id: fixture.shared.public_id, site_id: site });
    }
    expect(tab.calls.filter(call => call.method !== "GET")).toEqual(tab.previews());
    expect(writes()).toEqual(before);
  });

  // T125 keeps the preview-only theme switcher in the classic toolbar.
  it("keeps the live frame when changing the classic preview theme and site", async () => {
    const fixture = await seed("theme preset");
    const tab = await openTab(fixture, true);
    const theme = tab.document.getElementById("lg-tpl-theme-select")!;
    theme.value = fixture.themeId;
    expect(theme.value).toBe(fixture.themeId);
    theme.fire("change");
    const siteSelect = tab.document.getElementById("lg-tpl-site-select")!;
    siteSelect.value = "";
    siteSelect.fire("change");
    tab.document.querySelector('[data-tplbox-pick="background"]')!.fire("click");
    await vi.runAllTimersAsync();
    expect(tab.previews().at(-1)?.body).toEqual({
      mode: "section", viewport: "desktop", section_public_id: fixture.shared.public_id, draft_theme: { theme_id: fixture.themeId },
    });
    expect(frameClasses(tab.drawn())).toEqual(frameClasses(await publicPage()));
    expect(tab.calls.filter(call => call.method !== "GET")).toEqual(tab.previews());
  });

  it("keeps the live frame when inspecting builder settings and changing the preview site", async () => {
    const fixture = await seed("theme preset");
    const tab = await openTab(fixture);
    const siteSelect = tab.document.getElementById("lg-tpl-site-select")!;
    siteSelect.value = "";
    siteSelect.fire("change");
    tab.document.querySelector('[data-tplbox-pick="background"]')!.fire("click");
    await vi.runAllTimersAsync();
    expect(tab.previews().at(-1)?.body).toEqual({
      mode: "section", viewport: "desktop", section_public_id: fixture.shared.public_id,
    });
    expect(frameClasses(tab.drawn())).toEqual(frameClasses(await publicPage()));
    const phone = tab.document.querySelector('[data-panel="templates"] [data-builder-device="mobile"]')!;
    phone.click();
    expect(phone.getAttribute("aria-pressed")).toBe("true");
    expect(tab.document.getElementById("lg-tpl-canvas-iframe")!.getAttribute("data-builder-viewport")).toBe("mobile");
    expect(tab.document.querySelector('[data-panel="templates"] [data-builder-device="desktop"]')!.getAttribute("aria-pressed")).toBe("false");
    expect(tab.calls.filter(call => call.method !== "GET")).toEqual(tab.previews());
  });

  it("previews an edit collected from the logo controls and returns to the saved frame when it is undone", async () => {
    const fixture = await seed("theme preset");
    const tab = await openTab(fixture);
    const live = frameClasses(await publicPage());
    const align = tab.document.querySelector("[data-bl-align]")!;
    const original = align.value;
    align.value = "right";
    align.fire("change");
    await vi.runAllTimersAsync();
    expect(tab.previews().at(-1)?.body?.draft_frame_config).toMatchObject({ brand_logos: { align: "right" } });
    expect(frameClasses(tab.drawn()).wrapper).toContain("lg-frame--centered");
    align.value = original;
    align.fire("change");
    await vi.runAllTimersAsync();
    expect(tab.previews().at(-1)?.body).not.toHaveProperty("draft_frame_config");
    expect(frameClasses(tab.drawn())).toEqual(live);
  });

  it("uses the target funnel's stored frame when switching away from an edited funnel", async () => {
    const fixture = await seed("theme preset");
    const other = await request<Id & { variants: Id[] }>("POST", `/quotes/${fixture.quote.public_id}/funnels`, {
      funnel_name: "Second funnel",
    }, 201);
    const tab = await openTab(fixture);
    const align = tab.document.querySelector("[data-bl-align]")!;
    align.value = "right";
    align.fire("change");
    await vi.runAllTimersAsync();
    expect(tab.previews().at(-1)?.body).toHaveProperty("draft_frame_config");

    const picker = tab.document.getElementById("lg-tpl-target-select")!;
    picker.value = other.public_id;
    picker.fire("change");
    await vi.runAllTimersAsync();
    const otherPreviews = tab.calls.filter(call => call.url === `${api}/variants/${other.variants[0]!.public_id}/preview`);
    expect(otherPreviews.length).toBeGreaterThan(0);
    for (const call of otherPreviews) expect(call.body).not.toHaveProperty("draft_frame_config");

    picker.value = fixture.funnel.public_id;
    picker.fire("change");
    await vi.runAllTimersAsync();
    expect(tab.previews().at(-1)?.body).not.toHaveProperty("draft_frame_config");
    expect(frameClasses(tab.drawn())).toEqual(frameClasses(await publicPage()));
  });

  it.each(["builder", "classic"])("%s sends the existing draft after a frame edit and saves the same frame with Save as template", async mode => {
    const fixture = await seed("theme preset");
    const classic = mode === "classic";
    const tab = await openTab(fixture, classic);
    const style = tab.document.querySelector('[data-tplbox-panel="background"] [data-frame-key="background.style"]')!;
    style.value = "brand_gradient";
    style.fire("change");
    await vi.runAllTimersAsync();
    const draft = tab.previews().at(-1)!.body!.draft_frame_config;
    // contract red line 8, L8b-INT6-1 — editing the background leaves an untouched footer out of the draft.
    expect(draft).toEqual({
      version: 1, template: "centered", background: { style: "brand_gradient", image_media_id: null },
      // T127 moved Progress to the builder inspector. Only classic collects its hidden media field here.
      ...(classic ? { progress: { icon_media_id: null } } : {}),
      cta_slots: [], disclosure: { entries: [] }, free_text: [],
      brand_logos: { enabled: false, layout: "row", items: [], slot: tab.document.querySelector("[data-bl-slot]")!.value, align: "left" },
      images: [],
    });
    expect(frameClasses(tab.drawn()).wrapper).toContain("lg-frame--centered");
    expect(frameClasses(await publicPage()).wrapper).toContain("lg-frame--minimal");
    const name = Object.assign(tab.document.getElementById("lg-tpl-new-name")!, { select: vi.fn() });
    tab.document.getElementById("lg-tpl-new-btn")!.fire("click");
    if (!classic) expect(name.select).toHaveBeenCalledOnce();
    name.value = "Edited layout";
    tab.document.getElementById("lg-tpl-new-save")!.fire("click");
    await vi.runAllTimersAsync();
    const saved = tab.calls.find(call => call.method === "POST" && call.url === api + "/frame-template-records");
    expect(saved?.body).toEqual({ name: "Edited layout", frame_json: draft });
    expect(tab.document.getElementById("lg-tpl-list")!.textContent).toContain("Edited layout");
  });
});
