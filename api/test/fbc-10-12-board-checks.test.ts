import { runInNewContext } from "node:vm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dialogs } from "./helpers/answer-dialog";
import { createUuidV7 } from "../src/admin/conversions/actor-envelope";
import type { PixelWarning } from "../src/admin/conversions/native-routes";
import { CONNECTORS_SCRIPT } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import type { QuoteActivationPreflight } from "../src/admin/leadgen/quotes-handlers";
import { withFrameDefaultOn } from "../src/admin/leadgen/quotes-tabs/templates";
import { PUBLISH_EDITOR_SCRIPT, QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import admin from "../src/admin/router";
import type { AccessAuthVariables } from "../src/auth/access-auth";
import type { Env } from "../src/env";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { MiniNode, miniDocument } from "./helpers/mini-dom";
import { addSite, call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const checkPath = "/api/admin/conversions/double-count-check";
type Row = { id: number; public_id: string };
type Funnel = Row & { variants: Row[] };
let db: SqliteDb;
let quote: Row;
let funnel: Funnel;
let variant: Row;
let quotePath: string;
let editorPath: string;

async function save(method: string, path: string, body: unknown) {
  const response = await call(db, method, path, body);
  expect(response.status, path + " " + JSON.stringify(response.json)).toBeLessThan(300);
  return response.json;
}
beforeEach(async () => {
  db = createDb();
  const created = await save("POST", api + "/quotes", {
    quote_name: "Coverage", activity: "quote_funnel", verticals: ["life"],
  });
  quote = created as Row;
  funnel = (created.funnels as Funnel[])[0]!;
  variant = funnel.variants[0]!;
  quotePath = api + "/quotes/" + quote.public_id;
  editorPath = "/admin/leadgen/quotes/" + quote.public_id + "/edit";
});
afterEach(() => db.close());

// The same Access identity reaches the real Conversions permission check and
// its workspace-scoped dataset lookup. Every request stays inside this router.
const router = new Hono<{ Bindings: Env; Variables: AccessAuthVariables }>();
router.use("*", async (c, next) => {
  c.set("access", { mode: "identity", email: "builder@example.com", sub: "cf-builder", claims: {} });
  await next();
});
router.route("/", admin);
async function request(path: string, init: RequestInit) {
  const { ctx, promises } = ctxCapture();
  const res = await router.request(path, init, { ...env(db), CONVERSIONS_UI_ENABLED: "true" }, ctx);
  await Promise.all(promises);
  return res;
}

async function openEditor() {
  const html = await page(db, editorPath + "?inspector=1");
  const document = miniDocument(html);
  // contract fn-publish, L10-47: exercise the island served with this editor.
  const script = withFrameDefaultOn(document.getElementById("lg-publish-status") ? PUBLISH_EDITOR_SCRIPT : QUOTE_EDITOR_SCRIPT);
  expect(html.includes(script)).toBe(true);
  // The board uses native menu containment and field-alert sibling insertion.
  for (const menu of document.querySelectorAll("[data-board-menu]")) {
    Object.assign(menu, { contains: (node: MiniNode) => node === menu || menu.all().includes(node) });
  }
  const pixel = document.getElementById("lg-funnel-meta-pixel")!;
  const group = pixel.parentNode!;
  Object.defineProperty(pixel, "nextSibling", { get: () => group.childNodes[group.childNodes.indexOf(pixel) + 1] });
  Object.assign(group, { insertBefore(node: MiniNode, ref: MiniNode | null) {
    if (!ref) return group.appendChild(node);
    group.childNodes.splice(group.childNodes.indexOf(ref), 0, node);
    node.parentNode = group;
    return node;
  } });
  const warnings: PixelWarning[] = [];
  const fetch = vi.fn(async (path: string, init: RequestInit) => {
    const res = await request(path, init);
    if (path === checkPath && res.ok) {
      const reply = await res.clone().json<{ warnings: PixelWarning[] }>();
      warnings.push(...reply.warnings);
    }
    return res;
  });
  const window = Object.assign(new MiniNode("window"), {
    location: { href: editorPath, reload: vi.fn() },
    confirm: vi.fn((_message: string) => true), innerWidth: 1280, innerHeight: 800,
  });
  runInNewContext(script, { document, window, fetch });
  // Themes and frame templates warm their pickers as the editor starts.
  const bootCalls = fetch.mock.calls.length;
  for (const [path, init] of fetch.mock.calls) {
    expect(init.method ?? "GET").toBe("GET");
    expect([api + "/themes", api + "/frame-template-records"]).toContain(path);
  }
  function openSettings(funnelId = funnel.public_id) {
    document.querySelector('[data-funnel-public-id="' + funnelId + '"] [data-funnel-kebab]')!.click();
    document.querySelector('[data-menu-action="funnel-settings"]')!.click();
    expect(document.querySelector("[data-funnel-settings]")!.classList.contains("lg-hidden")).toBe(false);
    return {
      pixel,
      headline: document.getElementById("lg-lander-headline")!,
      saveButton: document.querySelector("[data-funnel-settings-save]")!,
    };
  }
  const requests = () => fetch.mock.calls.slice(bootCalls).map(([path, init]) => ({
    path, method: init.method, body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
  }));
  const writes = () => requests().filter(r => r.method === "PUT" || r.method === "PATCH");
  const repaint = (verdict: QuoteActivationPreflight) =>
    (window as typeof window & { __lgRenderPreflight(v: QuoteActivationPreflight): void }).__lgRenderPreflight(verdict);
  return { document, window, fetch, warnings, requests, writes, openSettings, repaint };
}

async function section(name: string) {
  return await save("POST", api + "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life", status: "active",
    content_json: { components: [{ type: "ContinueButton", question_id: "continue" }] },
  }) as Row;
}
const fixed = (s: Row) => ({ kind: "fixed", section_id: s.id });
const boardPage = (...slots: unknown[]) => ({ slots });
async function preflight() {
  const result = await call(db, "GET", quotePath + "/activation");
  expect(result.status).toBe(200);
  return result.json.activation_preflight as QuoteActivationPreflight;
}
const overlap = (p: { path: string }) => p.path.startsWith("activation.section_overlap.");

// INT-F11a ruling: the public page skips a fixed repeat on page 1, so a visitor
// sees the section once. The pin used to demand an error + 409 that encoded a
// false "visitors would see it twice" claim; a stored repeat is now a warning
// ("stored twice … visitors see it once … tidy it up") and never blocks.
it.each(["primary", "secondary"])("lists each stored fixed repeat in the %s arm once as a warning, never blocks, and opens its owning column", async armKind => {
  const first = await section("Location <city>");
  const second = await section("Age");
  const other = await section("Start");
  const affected = await save("POST", quotePath + "/funnels", { funnel_name: "Family cover" }) as Funnel;
  const primary = affected.variants[0]!;
  await save("PUT", quotePath + "/shared-page", { slots: [fixed(first), fixed(second)] });
  await save("PUT", api + "/variants/" + variant.public_id, { pages: [boardPage(fixed(other))] });
  await save("PUT", api + "/variants/" + primary.public_id, { pages: [boardPage(fixed(other)), boardPage(fixed(first))] });
  let arm = primary;
  if (armKind === "secondary") {
    const experiment = await save("POST", api + "/funnels/" + affected.public_id + "/experiments", {});
    await save("POST", api + "/experiments/" + experiment.public_id + "/start", {});
    arm = await save("POST", api + "/variants/" + primary.public_id + "/fork", {}) as Row;
  }
  const before = await preflight();
  expect(before.problems.filter(overlap)).toEqual([]);
  addSite(db, "board-test", "Board test", "health");
  const siteActivation = quotePath + "/activation/board-test";
  await save("PUT", siteActivation, { enabled: true });
  await save("PUT", siteActivation, { enabled: false });

  // The current save guard rejects this layout. Insert the old placements directly.
  const pageId = (db.prepare("SELECT id FROM leadgen_funnel_pages WHERE variant_id=? AND position=0").get(arm.id) as { id: number }).id;
  const slot = db.prepare("INSERT INTO leadgen_funnel_page_slots (page_id,position) VALUES (?,?)");
  const placement = db.prepare(`INSERT INTO leadgen_funnel_variant_sections
    (variant_id,section_id,position,page_id,slot_id) VALUES (?,?,?,?,?)`);
  for (const [i, s] of [first, second, first].entries()) {
    const id = slot.run(pageId, 1 + i).lastInsertRowid;
    placement.run(arm.id, s.id, 2 + i, pageId, id);
  }
  const verdict = await preflight();
  const rows = verdict.problems.filter(overlap);
  expect(verdict.problems.filter(p => !overlap(p))).toEqual(before.problems);
  expect(rows).toHaveLength(2);
  const path = "activation.section_overlap." + arm.public_id;
  for (const name of ["Location <city>", "Age"]) {
    const row = rows.find(p => p.message.includes(name));
    expect(row).toMatchObject({ path, severity: "warning", fix_url: editorPath });
    for (const part of ["Family cover", "Shared first page", "page 1", "stored twice", "Visitors see it once", "Tidy it up"]) {
      expect(row!.message).toContain(part);
    }
  }
  const enabled = await call(db, "PUT", siteActivation, { enabled: true });
  expect(enabled.status).toBe(200);
  await save("PUT", siteActivation, { enabled: false });

  const ui = await openEditor();
  ui.repaint(verdict);
  // A warning is not a reason the funnel is blocked: no head-bar reason, no blocked note.
  expect(ui.document.querySelectorAll("[data-publish-reason]").filter(el => el.textContent.includes("Location <city>"))).toEqual([]);
  expect(ui.document.querySelectorAll('[data-col-block="section-overlap"]')).toEqual([]);
  const line = ui.document.querySelectorAll('[data-problem-path="' + path + '"]').find(el => el.textContent.includes("Location <city>"))!;
  expect(line.getAttribute("data-problem-severity")).toBe("warning");
  ui.document.querySelector('[data-tab="activation"]')!.click();
  line.querySelector("button,a")!.click();
  const target = ui.document.querySelector("[data-publish-fix-flash]")!;
  expect(target.closest("[data-funnel-col]")?.getAttribute("data-funnel-public-id")).toBe(affected.public_id);
  expect(target.focused && target.scrolled).toBe(true);
  expect(ui.document.querySelector('[data-tab="builder"]')!.classList.contains("active")).toBe(true);
  if (armKind === "primary") {
    const firstPage = target.closest("[data-page-card]")!;
    expect(firstPage.getAttribute("data-page-index")).toBe("0");
    expect(firstPage.querySelector('[data-section-public-id="' + first.public_id + '"]')).toBeTruthy();
  }
});

it.each(["A/B", "ruled"])("permits %s candidates on either side and a fixed repeat on page 2", async kind => {
  const first = await section("First");
  const second = await section("Second");
  const candidate = (s: Row) => kind === "A/B" ? { kind: "ab", allocations: [{ section_id: s.id, bp: 10000 }] } : {
    kind: "ruled", cases: [{ conditions: { groups: [{ field: "state", op: "eq", value: "CA" }] }, section_id: s.id }],
    default_section_id: s.id,
  };
  await save("PUT", quotePath + "/shared-page", { slots: [fixed(first), candidate(second)] });
  await save("PUT", api + "/variants/" + variant.public_id, {
    pages: [boardPage(candidate(first), fixed(second)), boardPage(fixed(first))],
  });
  expect((await preflight()).problems.filter(overlap)).toEqual([]);
  addSite(db, "conditional", "Conditional pages", "health");
  await save("PUT", quotePath + "/activation/conditional", { enabled: true });
});

it("recognizes a legacy flat page 1 and drops its row when the variant is archived", async () => {
  const s = await section("Postcode");
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id,section_id,position) VALUES (?,?,0)").run(quote.id, s.id);
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id,section_id,position) VALUES (?,?,0)").run(variant.id, s.id);
  expect((await preflight()).problems.filter(overlap)).toEqual([expect.objectContaining({
    path: "activation.section_overlap." + variant.public_id, message: expect.stringContaining("Postcode"),
  })]);
  db.prepare("UPDATE leadgen_funnel_variants SET status='archived' WHERE id=?").run(variant.id);
  expect((await preflight()).problems.filter(overlap)).toEqual([]);
});

describe("Facebook pixel changes in Funnel settings", () => {
  const oldPixel = "11111111", newPixel = "22222222", connectionPixel = "77777777";
  const stored = () => db.prepare("SELECT meta_pixel_id FROM leadgen_funnels WHERE id=?").get(funnel.id);
  const changes = () => db.prepare("SELECT total_changes() AS writes").get();

  beforeEach(async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    ensureDynamicRegistered();
    const owner = createUuidV7(), workspace = createUuidV7();
    db.prepare(`INSERT INTO conversion_admin_principals
      (principal_id,canonical_email,access_subject,display_name,status,is_accountable_owner,created_at,updated_at)
      VALUES (?,'builder@example.com','cf-builder','Builder','active',1,0,0)`).run(owner);
    db.prepare(`INSERT INTO conversion_workspaces
      (workspace_id,workspace_name,status,reporting_currency,time_zone,accountable_owner_principal_id,created_at,updated_at)
      VALUES (?,'Board','active','USD','UTC',?,0,0)`).run(workspace, owner);
    db.prepare(`INSERT INTO conversion_workspace_memberships
      (principal_id,workspace_id,role,status,capabilities_json,account_scope_json,created_at,updated_at)
      VALUES (?,?,'accountable_owner','active','["conversions.view","connections.manage"]','[]',0,0)`).run(owner, workspace);
    await save("PATCH", api + "/funnels/" + funnel.public_id, { meta_pixel_id: oldPixel });
  });
  afterEach(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

  async function connect(pixels: string[]) {
    await save("PUT", api + "/dyn/l11/quotes/" + quote.public_id + "/connectors", {
      v: 1, connectors: [{ id: crypto.randomUUID(), name: "Facebook connection", kind: "facebook",
        facebook: { pixel_ids: pixels, browser: true, server: false, api_version: "v20.0" } }], plan: [],
    });
    await save("POST", api + "/media-platforms", { platform: "facebook", enabled: true,
      postback_url_template: "https://www.facebook.com/tr?id=" + connectionPixel + "&ev={event_name}" });
  }

  it("shows every real warning across six-ID batches before confirming the pixel-only PATCH", async () => {
    const pixels = [oldPixel, "33333", "44444", "55555", "66666", connectionPixel];
    await connect(pixels);
    const sibling = await save("POST", quotePath + "/funnels", { funnel_name: "Different audience" });
    await save("PATCH", api + "/funnels/" + sibling.public_id, { meta_pixel_id: "88888888" });
    const dest = createUuidV7();
    const setup = await request("/api/admin/conversions/provider-connections/" + dest + "/meta", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        schema_version: "cms_meta_provider_config.v1", dataset_id: newPixel, status: "test_only",
        action_source: "other", test_event_code: "TEST42", expected_head_row_version: null,
      }),
    });
    expect(setup.status, await setup.text()).toBe(200);
    const ui = await openEditor();
    const { pixel, saveButton } = ui.openSettings();
    const before = changes();
    let atConfirmation: unknown;
    ui.window.confirm.mockImplementation(() => {
      atConfirmation = { writes: ui.writes(), db: changes(), warnings: ui.warnings.map(w => w.message) };
      return true;
    });
    pixel.value = " " + newPixel + " ";
    saveButton.click();
    saveButton.click();
    await vi.waitFor(() => expect(stored()).toEqual({ meta_pixel_id: newPixel }));
    const checks = ui.requests().filter(r => r.path === checkPath);
    expect(checks).toHaveLength(2);
    for (const check of checks) {
      expect(check).toMatchObject({ method: "POST", body: {
        destination_connection_ids: [], offer_scope: { type: "all", value: "all" }, product_scope: "leadgen",
      } });
      expect(check.body.pixel_ids.length).toBeLessThanOrEqual(6);
    }
    expect(checks.flatMap(r => r.body.pixel_ids).sort()).toEqual([...pixels, newPixel].sort());
    expect(ui.warnings.map(w => w.source).sort()).toEqual(["facebook_postback", "meta_destination"]);
    expect(atConfirmation).toEqual({ writes: [], db: before, warnings: ui.warnings.map(w => w.message) });
    expect(ui.window.confirm).toHaveBeenCalledOnce();
    const [message] = ui.window.confirm.mock.calls[0]!;
    for (const warning of ui.warnings) expect(message).toContain(warning.message);
    expect(message).toMatch(/\?\s*$/);
    expect(ui.writes()).toEqual([{ path: api + "/funnels/" + funnel.public_id, method: "PATCH", body: { meta_pixel_id: newPixel } }]);
  });

  it("warns about a saved Facebook connection even after the operator removes it from an unsaved draft", async () => {
    await connect([connectionPixel]);
    const ui = await openEditor();
    ui.document.querySelector('[data-tab="dyn-connectors"]')!.click();
    runInNewContext(CONNECTORS_SCRIPT, { document: ui.document, window: ui.window, fetch: ui.fetch, crypto });
    const asked = dialogs(ui.document), remove = () => ui.document.querySelector("[data-l11-list] [data-l11-remove]")!.click();
    remove();
    const [title, body] = await asked.answer(false);
    expect(title).toMatch(/^Remove “.+” from this funnel\?$/);
    expect(body).toContain("It stops with the next Save. Its keys are then gone for good, unless another funnel uses them.");
    expect(ui.document.querySelector("[data-l11-status]")!.textContent).not.toBe("Unsaved changes");
    remove();
    await asked.answer(true);
    expect(ui.document.querySelector("[data-l11-status]")!.textContent).toBe("Unsaved changes");
    ui.document.querySelector('[data-tab="builder"]')!.click();
    const { pixel, saveButton } = ui.openSettings();
    ui.window.confirm.mockReturnValueOnce(false);
    pixel.value = "";
    saveButton.click();
    await vi.waitFor(() => expect(pixel.value).toBe(oldPixel));
    const areaPath = api + "/dyn/l11/quotes/" + quote.public_id + "/connectors";
    expect(ui.requests().map(r => [r.method ?? "GET", r.path])).toEqual([["GET", areaPath], ["POST", checkPath]]);
    expect(ui.warnings).toEqual([expect.objectContaining({ source: "facebook_postback", dataset_id: connectionPixel })]);
    expect(ui.window.confirm.mock.calls[0]![0]).toContain(ui.warnings[0]!.message);
    expect(stored()).toEqual({ meta_pixel_id: oldPixel });
  });

  it("cancels a clear without sending the pixel but saves the headline, then saves a null pixel on confirmation", async () => {
    await connect([connectionPixel]);
    const ui = await openEditor();
    const { pixel, headline, saveButton } = ui.openSettings();
    const before = changes();
    headline.value = "New headline";
    pixel.value = "";
    ui.window.confirm.mockReturnValueOnce(false);
    saveButton.click();
    await vi.waitFor(() => expect(pixel.value).toBe(oldPixel));
    expect(ui.warnings).toEqual([expect.objectContaining({ source: "facebook_postback", dataset_id: connectionPixel })]);
    const [question] = ui.window.confirm.mock.calls[0]!;
    expect(question).toContain(ui.warnings[0]!.message);
    expect(question).toMatch(/Funnel connections/i);
    expect(question).toMatch(/\?\s*$/);
    await vi.waitFor(() => expect(ui.writes()).toEqual([
      { path: api + "/variants/" + variant.public_id, method: "PUT", body: { lander_headline: "New headline" } },
    ]));
    expect(stored()).toEqual({ meta_pixel_id: oldPixel });
    expect(headline.value).toBe("New headline");
    await vi.waitFor(() => expect(saveButton.disabled).toBe(false));
    pixel.value = "";
    saveButton.click();
    await vi.waitFor(() => expect(stored()).toEqual({ meta_pixel_id: null }));
    expect(ui.window.confirm).toHaveBeenCalledTimes(2);
    expect(ui.requests().filter(r => r.path === checkPath).map(r => r.body.pixel_ids.sort())).toEqual([
      [oldPixel, connectionPixel], [oldPixel, connectionPixel],
    ]);
    expect(ui.writes()).toEqual([
      { path: api + "/variants/" + variant.public_id, method: "PUT", body: { lander_headline: "New headline" } },
      { path: api + "/funnels/" + funnel.public_id, method: "PATCH", body: { meta_pixel_id: null } },
    ]);
    expect(db.prepare("SELECT lander_headline FROM leadgen_funnel_variants WHERE id=?").get(variant.id))
      .toEqual({ lander_headline: "New headline" });
  });

  it("does no work for an unchanged pixel and saves an unrelated edit without checking the pixel", async () => {
    const ui = await openEditor();
    let form = ui.openSettings();
    const before = changes();
    form.pixel.value = " " + oldPixel + " ";
    form.saveButton.click();
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(ui.requests()).toEqual([]);
    expect(changes()).toEqual(before);
    form = ui.openSettings();
    form.headline.value = "Only this changes";
    form.saveButton.click();
    await vi.waitFor(() => expect(db.prepare("SELECT lander_headline FROM leadgen_funnel_variants WHERE id=?").get(variant.id))
      .toEqual({ lander_headline: "Only this changes" }));
    expect(ui.requests()).toEqual([{ path: api + "/variants/" + variant.public_id, method: "PUT", body: { lander_headline: "Only this changes" } }]);
    expect(ui.window.confirm).not.toHaveBeenCalled();
  });

  it("saves a sibling funnel's headline when its pixel is cancelled and keeps the header Save off it", async () => {
    const sibling = await save("POST", quotePath + "/funnels", { funnel_name: "Family" }) as Funnel;
    await save("PATCH", api + "/funnels/" + sibling.public_id, { meta_pixel_id: connectionPixel });
    await save("PUT", api + "/variants/" + variant.public_id, { lander_headline: "Individual coverage" });
    await save("PUT", api + "/variants/" + sibling.variants[0]!.public_id, { lander_headline: "Family coverage" });
    const ui = await openEditor();
    expect(ui.document.getElementById("lg-quote-editor")!.getAttribute("data-variant-public-id")).toBe(variant.public_id);
    const { pixel, headline, saveButton } = ui.openSettings(sibling.public_id);
    const before = changes();
    expect(headline.value).toBe("Family coverage");
    headline.value = "Unsaved family headline";
    headline.fire("input");
    headline.fire("change");
    pixel.value = newPixel;
    pixel.fire("input");
    pixel.fire("change");
    ui.window.confirm.mockReturnValueOnce(false);
    saveButton.click();
    await vi.waitFor(() => expect(pixel.value).toBe(connectionPixel));
    await vi.waitFor(() => expect(ui.writes()).toEqual([
      { path: api + "/variants/" + sibling.variants[0]!.public_id, method: "PUT", body: { lander_headline: "Unsaved family headline" } },
    ]));
    expect(headline.value).toBe("Unsaved family headline");
    ui.document.querySelector("[data-funnel-settings-close]")!.click();
    const headerSave = ui.document.getElementById("lg-variant-save")!;
    headerSave.click();
    await vi.waitFor(() => expect(headerSave.disabled).toBe(false));
    expect(ui.requests().map(r => [r.method, r.path])).toEqual([["POST", checkPath], ["PUT", "/api/admin/leadgen/variants/" + sibling.variants[0]!.public_id]]);
    expect(db.prepare("SELECT meta_pixel_id FROM leadgen_funnels WHERE id=?").get(sibling.id)).toEqual({ meta_pixel_id: connectionPixel });
    expect(db.prepare("SELECT lander_headline FROM leadgen_funnel_variants ORDER BY id").all())
      .toEqual([{ lander_headline: "Individual coverage" }, { lander_headline: "Unsaved family headline" }]);
  });

  it("still asks before adding a first pixel when Conversions returns no warnings", async () => {
    await save("PATCH", api + "/funnels/" + funnel.public_id, { meta_pixel_id: null });
    const ui = await openEditor();
    const { pixel, saveButton } = ui.openSettings();
    expect(pixel.value).toBe("");
    const before = changes();
    ui.window.confirm.mockReturnValueOnce(false);
    pixel.value = newPixel;
    saveButton.click();
    await vi.waitFor(() => expect(ui.window.confirm).toHaveBeenCalledOnce());
    expect(ui.warnings).toEqual([]);
    expect(ui.requests()).toEqual([expect.objectContaining({ path: checkPath, body: expect.objectContaining({ pixel_ids: [newPixel] }) })]);
    expect(ui.window.confirm.mock.calls[0]![0]).toMatch(/\?\s*$/);
    expect(pixel.value).toBe("");
    expect(changes()).toEqual(before);
  });

  it("ignores a late warning reply after cancelling the dialog and opening another edit", async () => {
    const ui = await openEditor();
    const send = ui.fetch.getMockImplementation()!;
    let replyReady!: () => void, release!: () => void;
    const ready = new Promise<void>(resolve => { replyReady = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    ui.fetch.mockImplementationOnce(async (path, init) => {
      const reply = await send(path, init);
      replyReady();
      await held;
      return reply;
    });
    const first = ui.openSettings();
    first.pixel.value = newPixel;
    first.saveButton.click();
    await ready;
    ui.document.querySelector("[data-funnel-settings-close]")!.click();
    const second = ui.openSettings();
    const replacement = "99999999";
    second.pixel.value = replacement;
    release();
    second.saveButton.click();
    await vi.waitFor(() => expect(stored()).toEqual({ meta_pixel_id: replacement }));
    expect(ui.window.confirm).toHaveBeenCalledOnce();
    expect(ui.window.confirm.mock.calls[0]![0]).toContain(replacement);
    expect(ui.writes()).toEqual([{ path: api + "/funnels/" + funnel.public_id, method: "PATCH", body: { meta_pixel_id: replacement } }]);
  });

  it("keeps the edits available and writes nothing when Conversions refuses the check", async () => {
    const ui = await openEditor();
    const { pixel, headline, saveButton } = ui.openSettings();
    db.prepare("UPDATE conversion_workspace_memberships SET capabilities_json='[]'").run();
    const before = changes();
    pixel.value = newPixel;
    headline.value = "Try again";
    saveButton.click();
    await vi.waitFor(() => expect(saveButton.disabled).toBe(false));
    expect(ui.requests().map(r => [r.method, r.path])).toEqual([["POST", checkPath]]);
    expect(ui.window.confirm).not.toHaveBeenCalled();
    expect(pixel.parentNode!.querySelector('[role="alert"]')?.textContent).toMatch(/Conversions/i);
    expect(changes()).toEqual(before);
    expect(stored()).toEqual({ meta_pixel_id: oldPixel });
    expect(pixel.value).toBe(newPixel);
    expect(headline.value).toBe("Try again");
  });
});
