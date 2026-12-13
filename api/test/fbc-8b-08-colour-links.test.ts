import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { createControlRenderer } from "../src/admin/leadgen/inspector/render";
import { WIDGET_ID } from "../src/admin/leadgen/inspector/widgets/colour";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { FUNNEL_TOKEN_ROLES, resolveTokens, validateTheme, type ThemeJson, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import liveFunnels from "./fixtures/fbc-8a-live-themes.json";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, hasSqlite } from "./helpers/x06-a2-sqlite";

// THEME_RECORD_FIXTURE in leadgen-v31-themes.test.ts, including the absent button.
const navy: ThemeRecord = {
  id: "thm_navy", name: "Navy",
  roles: {
    brand_primary: "#0B5FFF", accent: "#AA3300", page_bg: "#F4F6F9", card: "#F9FAFC",
    text: "#101828", success: "#127A3B", error: "#B42318",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" }, spacing: "cozy",
};
const design = getFunnelDesign();
const f12: ThemeJson = JSON.parse(liveFunnels.find(row => row.id === 12)!.theme_json!);
// W0/live-copy/leadgen_funnels.json row 13 is outside the checked-in fixture.
const f13: ThemeJson = JSON.parse('{"palette":{"brand_primary":"border","brand_secondary":"success","accent":"#fce7de","success":"success","page_background":"button_primary_text","card_background":"page_background","border":"text_muted","text_primary":"text_primary"},"typography":{"display":"poppins","body":"poppins","size":"l"},"button_defaults":{"fill":"fill"},"version":1}');

function change(node: MiniNode, value: string, event = "change") {
  node.value = value;
  node.fire(event);
}

function clipboardStub() {
  return {
    writeText: vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined),
    readText: vi.fn<() => Promise<string>>().mockResolvedValue(""),
  };
}

function controls(root: MiniNode, clipboard: ReturnType<typeof clipboardStub>) {
  function find(selector: string) {
    const node = root.querySelector(selector);
    if (!node) throw new Error("Missing colour control " + selector);
    return node;
  }
  const one = find('[data-colour-pair="one"]'), separate = find('[data-colour-pair="separate"]');
  return {
    find, one, separate, clipboard,
    paired: () => one.getAttribute("aria-pressed") === "true",
    showLinks() {
      find("[data-colour-tabs]").querySelectorAll("button").find(button => button.textContent === "Links")!.click();
      expect(find("[data-colour-links]").closest("[hidden]")).toBeNull();
    },
    copy() {
      find("[data-colour-copy]").click();
      return clipboard.writeText.mock.calls.at(-1)![0];
    },
    paste(text: string) {
      find("[data-colour-paste]").click();
      change(find("[data-colour-transfer] textarea"), text, "input");
      return { preview: find("[data-colour-transfer] output").textContent, apply: find("[data-colour-transfer] button") };
    },
  };
}

async function manager(record = navy) {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub();
  const bindings = { ...env(db), CACHE: kv };
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [record.id]: record }));
  const page = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + record.id, {}, bindings);
  expect(page.status).toBe(200);
  const document = miniDocument(await page.text());
  const island = document.querySelectorAll("script").map(node => node.textContent).find(script => script.includes(THEME_MGR_SCRIPT))!;
  const start = island.indexOf(THEME_MGR_SCRIPT);
  const replies: { status: number; item: ThemeRecord }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const res = await admin.request(url, init, bindings);
    if (init.method === "PATCH") {
      const { item } = await res.clone().json() as { item: ThemeRecord };
      replies.push({ status: res.status, item });
    }
    return res;
  });
  const clipboard = clipboardStub();
  const reload = vi.fn();
  runInNewContext(island.slice(start, start + THEME_MGR_SCRIPT.length), {
    document, fetch, window: { location: { hash: "", reload }, navigator: { clipboard } },
  });
  const ui = controls(document.root, clipboard);
  return {
    ...ui, fetch, reload, replies, kv,
    picker: (key: string) => ui.find(`[data-tm-colour][data-role="${key}"]`),
    exact: (key: string) => ui.find(`[data-tm-hex][data-role="${key}"]`),
    async saved(...bodies: unknown[]) {
      await vi.waitFor(() => expect(replies).toHaveLength(bodies.length));
      await nextTurn();
      const patches = fetch.mock.calls.filter(([, init]) => init.method === "PATCH");
      expect(patches.map(([url]) => url)).toEqual(bodies.map(() => "/api/admin/leadgen/themes/" + record.id));
      expect(patches.map(([, init]) => JSON.parse(String(init.body)))).toEqual(bodies);
      expect(replies.map(reply => reply.status)).toEqual(bodies.map(() => 200));
      expect(reload).not.toHaveBeenCalled();
      const stored = await getThemeRecord(kv, record.id);
      expect(stored).toEqual(replies.at(-1)?.item ?? record);
      return stored!;
    },
  };
}

type Client = {
  mount(slot: MiniNode, ctx: object): void;
  populate(record: unknown, slot: MiniNode, ctx: object): void;
  collect(record: unknown, slot: MiniNode, ctx: object): void;
};

function widget(record: ThemeJson | ThemeRecord, kind: "inline" | "theme-record" = "inline", coveredFields = false) {
  const def = inspectorWidgets().find(item => item.id === WIDGET_ID)!;
  if (def.source.kind !== "script") throw new Error("Expected the registered colour island");
  const anchor = "theme-colours/main/page";
  const screen = CATALOGUE.find(entry => entry.id === "theme-colours")!;
  const covers = screen.controls.filter(control => control.tab !== "Readable")
    .flatMap(control => control.items ?? [control]).filter(control => control.t !== "note").map(control => control.id);
  const binding = { kind: "widget", widget: WIDGET_ID, covers, owns: def.owns } as const;
  const render = createControlRenderer({ [anchor]: binding });
  const panels = screen.tabs.map(tab => `<section data-insp-tab="${tab}">${screen.controls.filter(c => c.tab === tab).map(render).join("")}</section>`);
  const document = miniDocument(coveredFields ? panels.join("") : `<div data-insp-control="${anchor}"><div data-insp-widget-slot="colour"></div></div>`);
  const slot = document.querySelector('[data-insp-widget-slot="colour"]')!;
  slot.innerHTML = def.source.html();
  const ctx = { owner: "part", config: { record: kind }, quoteId: 12, live: true, controlId: anchor,
    covered: Object.fromEntries(document.querySelectorAll("[data-insp-covered-by]").map(field => [field.getAttribute("data-insp-control"), field])) };
  const clipboard = clipboardStub();
  let client!: Client;
  runInNewContext(def.source.script, {
    document, Event, window: { navigator: { clipboard }, __LG_INSPECTOR__: {
      widget(id: string, impl: Client) { expect(id).toBe(WIDGET_ID); client = impl; },
    } },
  });
  const state = load(record, ctx);
  // mini-dom bubbles native events with fire(). Button actions must touch the real binder too.
  Object.assign(slot, { dispatchEvent: (event: Event) => {
    expect(event.bubbles).toBe(true);
    return !slot.fire(event.type).defaultPrevented;
  } });
  for (const event of ["input", "change"]) document.addEventListener(event, ({ target }) => {
    touch(state, target.closest("[data-insp-control]")!.getAttribute("data-insp-control")!);
  });
  client.mount(slot, ctx);
  client.populate(record, slot, ctx);
  const ui = controls(document.root, clipboard);
  function bound() {
    const result = collect(state, { [anchor]: binding },
      () => undefined, (_id, scratch) => client.collect(scratch, slot, ctx));
    if (kind === "inline") expect(validateTheme(result.record).theme).toEqual(result.record);
    return result;
  }
  return {
    ...ui, bound,
    code: (role: string) => ui.find(`[data-colour-role="${role}"] [data-colour-code]`),
    source: (role: string) => change(ui.find("[data-colour-source]"), role),
    target: (role: string) => change(ui.find("[data-colour-target]"), role),
    patch() { const body = {}; client.collect(body, slot, ctx); return body; },
  };
}

describe.skipIf(!hasSqlite)("saved theme colours through the rendered manager and updateThemeHandler", () => {
  it("joins the absent button, saves a linked brand edit once, then splits only on the button edit", async () => {
    const ui = await manager();
    expect(ui.separate.getAttribute("aria-pressed")).toBe("true");
    ui.separate.click();
    ui.picker("brand_primary").fire("change");
    ui.exact("button_primary_bg").fire("change");
    await nextTurn();
    expect(ui.fetch).not.toHaveBeenCalled();
    expect(resolveTokens(design, { theme_id: navy.id }, null, navy).roles.button_primary_bg).toBe(design.primaryButton.background);

    ui.one.click();
    const join = { extra_roles: { button_primary_bg: "#0B5FFF" } };
    const stored = await ui.saved(join);
    expect(stored).toEqual({ ...navy, ...join });
    const resolved = resolveTokens(design, { theme_id: navy.id }, null, stored);
    expect(resolved.roles.button_primary_bg).toBe(resolved.roles.brand_primary);
    expect(resolved.design.primaryButton.background).toBe("#0B5FFF");
    expect(ui.paired()).toBe(true);
    expect(ui.exact("button_primary_bg").value).toBe("#0B5FFF");

    change(ui.exact("brand_primary"), "#AbC");
    const brand = { roles: { brand_primary: "#AbC" }, extra_roles: { button_primary_bg: "#AbC" } };
    await ui.saved(join, brand);
    expect(ui.picker("button_primary_bg").value).toBe("#aabbcc");
    ui.separate.click();
    expect(ui.paired()).toBe(false);
    await ui.saved(join, brand);
    change(ui.picker("button_primary_bg"), "#332211");
    const split = await ui.saved(join, brand, { extra_roles: { button_primary_bg: "#332211" } });
    expect(split).toEqual({ ...navy, roles: { ...navy.roles, brand_primary: "#AbC" }, extra_roles: { button_primary_bg: "#332211" } });
  });

  it("previews a 14-line copy from another record and saves only the differences in one PATCH", async () => {
    const source = await manager({ ...navy, id: "thm_source", roles: { ...navy.roles, brand_primary: "#123456" },
      extra_roles: { button_primary_bg: "#0b5fff", button_primary_text: "#eee" } });
    source.showLinks();
    const codes = source.copy();
    expect(codes.split("\n")).toHaveLength(14);
    expect(codes).toContain("Border: " + design.color.border);
    const dest = await manager({ ...navy, extra_roles: { button_primary_bg: "#0b5fff" } });
    expect(dest.paired()).toBe(true); // The saved-theme chip compares case-insensitively.
    dest.one.click();
    dest.showLinks();
    expect(dest.find("[data-colour-record-note]").textContent).toContain("kept on funnel themes");
    expect(dest.find("[data-colour-links]").querySelector("[data-colour-target]")).toBeNull();
    const invalid = dest.paste(codes.replace("#123456", "border"));
    expect(invalid.apply.disabled).toBe(true);
    expect(invalid.preview).toContain("hex colour");
    const { preview, apply } = dest.paste(codes);
    expect(preview.split("\n")).toEqual(["Brand: #0B5FFF → #123456", "Button text: " + design.primaryButton.color + " → #eee"]);
    await nextTurn();
    expect(dest.fetch).not.toHaveBeenCalled();
    apply.click();
    const patch = { roles: { brand_primary: "#123456" }, extra_roles: { button_primary_text: "#eee" } };
    const stored = await dest.saved(patch);
    expect(stored.extra_roles).toEqual({ button_primary_bg: "#0b5fff", button_primary_text: "#eee" });
    expect(stored.roles).toEqual({ ...navy.roles, brand_primary: "#123456" });
    expect(dest.paired()).toBe(false);
    expect(dest.paste(codes).apply.disabled).toBe(true);
    await dest.saved(patch);
  });

  it("keeps rapid mode and swatch changes in operator order while the first save is pending", async () => {
    const ui = await manager();
    ui.one.click();
    change(ui.picker("brand_primary"), "#aabbcc");
    ui.separate.click();
    change(ui.exact("button_primary_bg"), "#321");
    const stored = await ui.saved({ extra_roles: { button_primary_bg: "#0B5FFF" } },
      { roles: { brand_primary: "#aabbcc" }, extra_roles: { button_primary_bg: "#aabbcc" } }, { extra_roles: { button_primary_bg: "#321" } });
    expect(stored.extra_roles).toEqual({ button_primary_bg: "#321" });
    expect(ui.exact("brand_primary").value).toBe("#aabbcc");
    expect(ui.exact("button_primary_bg").value).toBe("#321");
  });

  it("collects a saved-record widget edit in the same sparse shape accepted by the route", async () => {
    const ui = widget(navy, "theme-record");
    ui.showLinks();
    expect(ui.find("[data-colour-selects]").hidden).toBe(true);
    expect(ui.find("[data-colour-link-actions]").hidden).toBe(true);
    expect(ui.patch()).toEqual({});
    ui.one.click();
    change(ui.code("brand_primary"), "#FED");
    const patch = ui.patch();
    expect(patch).toEqual({ roles: { brand_primary: "#FED" }, extra_roles: { button_primary_bg: "#FED" } });
    const editor = await manager();
    const response = await editor.fetch("/api/admin/leadgen/themes/" + navy.id, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch),
    });
    expect(response.status).toBe(200);
    expect((await response.json() as { item: ThemeRecord }).item).toEqual(ui.bound().record);
  });
});

describe("inline colour links through the registered widget, binder and validateTheme", () => {
  it("uses the bound Main and Links fields and collects the edits made in either tab", () => {
    const ui = widget(f12, "inline", true);
    expect(ui.one.closest("[data-insp-tab]")?.getAttribute("data-insp-tab")).toBe("Main");
    for (const selector of ["[data-colour-follow-table]", "[data-colour-target]", "[data-colour-break]", "[data-colour-copy]"]) {
      expect(ui.find(selector).closest("[data-insp-tab]")?.getAttribute("data-insp-tab")).toBe("Links");
    }
    const exact = ui.find("[data-colour-copy]").closest("details")!;
    expect(exact.querySelector("summary")!.textContent).toBe("Exact codes");
    expect(exact.querySelectorAll("[data-colour-exact]")).toHaveLength(14);
    ui.source("surface_wash");
    ui.target("accent");
    change(ui.code("accent"), "#345");
    expect(ui.bound().record).toEqual({ ...f12, palette: { ...f12.palette, surface_wash: "accent", accent: "#345" } });
  });

  it("lists every F12 alias, including its self-links, and an Accent edit preserves every other key", () => {
    const ui = widget(f12);
    ui.showLinks();
    const rows = ui.find("[data-colour-follow-table] tbody").children;
    expect(rows.map(row => row.getAttribute("aria-label"))).toEqual([
      "Brand secondary follows Success", "Success follows Success", "Page follows Button text",
      "Cards and pop-ups follows Page", "Border follows Muted text", "Text follows Text",
    ]);
    expect(ui.bound()).toEqual({ record: f12, paths: [], changed: false });
    for (const role of FUNNEL_TOKEN_ROLES) ui.find(`[data-colour-role="${role}"] [data-colour-picker]`).fire("change");
    expect(ui.bound()).toEqual({ record: f12, paths: [], changed: false });
    change(ui.code("accent"), "#0088Aa");
    expect(ui.patch()).toEqual({ palette: { accent: "#0088Aa" } });
    expect(ui.bound()).toEqual({ record: { ...f12, palette: { ...f12.palette, accent: "#0088Aa" } },
      paths: ["palette.accent"], changed: true });
  });

  it("makes, breaks and resets a single link against the actual base-design target", () => {
    const ui = widget(f12);
    ui.source("accent");
    expect(ui.bound().changed).toBe(false);
    ui.target("page_background");
    expect(ui.patch()).toEqual({ palette: { accent: "page_background" } });
    const linked = ui.bound().record as ThemeJson;
    const resolved = resolveTokens(design, linked).roles;
    expect(resolved.accent).toBe(design.page.backgroundColor);
    expect(resolved.page_background).not.toBe(resolved.accent);
    const accent = ui.find("[data-colour-follow-table] tbody").children.find(row => row.getAttribute("aria-label") === "Accent follows Page");
    expect(accent?.textContent).toContain(resolved.accent);
    ui.find("[data-colour-break]").click();
    expect(ui.patch()).toEqual({ palette: { accent: resolved.accent } });
    expect(ui.bound().paths).toEqual(["palette.accent"]);
    ui.find("[data-colour-reset]").click();
    const palette = { ...f12.palette };
    delete palette.accent;
    expect(ui.bound()).toEqual({ record: { ...f12, palette }, paths: ["palette.accent"], changed: true });
    ui.source("border");
    ui.find("[data-colour-break]").click();
    expect((ui.bound().record as ThemeJson).palette?.border).toBe(resolveTokens(design, f12).roles.border);
  });

  it("joins F13's button to the stored border alias and copies later brand edits to both keys", () => {
    const ui = widget(f13);
    expect(ui.paired()).toBe(false);
    ui.one.click();
    expect(ui.patch()).toEqual({ palette: { button_primary_bg: "border" } });
    const joined = ui.bound().record as ThemeJson;
    expect(joined).toEqual({ ...f13, palette: { ...f13.palette, button_primary_bg: "border" } });
    const roles = resolveTokens(design, joined).roles;
    expect(roles.brand_primary).toBe(roles.button_primary_bg);
    ui.source("brand_primary");
    ui.target("card_background");
    expect(ui.patch()).toEqual({ palette: { brand_primary: "card_background", button_primary_bg: "card_background" } });
    change(ui.code("brand_primary"), "#aBcd");
    expect(ui.patch()).toEqual({ palette: { brand_primary: "#aBcd", button_primary_bg: "#aBcd" } });
    const changed = ui.bound();
    ui.separate.click();
    expect(ui.bound()).toEqual(changed);
    change(ui.code("button_primary_bg"), "#fedc");
    expect((ui.bound().record as ThemeJson).palette).toEqual({ ...f13.palette, brand_primary: "#aBcd", button_primary_bg: "#fedc" });
  });

  it("joins an absent brand by its base role and infers the inline chip from exact stored strings", () => {
    const ui = widget({ palette: {} });
    expect(ui.paired()).toBe(false);
    ui.one.click();
    expect(ui.bound()).toEqual({ record: { palette: { button_primary_bg: "brand_primary" } }, paths: ["palette.button_primary_bg"], changed: true });
    const reopened = widget(ui.bound().record as ThemeJson);
    expect(reopened.paired()).toBe(true);
    expect(reopened.patch()).toEqual({});
    expect(widget({ palette: { brand_primary: "#abc", button_primary_bg: "#ABC" } }).paired()).toBe(false);
    expect(widget({ palette: { brand_primary: "#123", button_primary_bg: "brand_primary" } }).paired()).toBe(false);
  });

  it("copies raw alias names and previews a paste without resolving links or pairing unpasted values", () => {
    const ui = widget({ ...f12, palette: { ...f12.palette, brand_primary: "#abc", button_primary_bg: "#abc" } });
    ui.showLinks();
    const codes = ui.copy();
    const lines = codes.split("\n");
    expect(lines).toHaveLength(FUNNEL_TOKEN_ROLES.length);
    expect(lines).toContain("Cards and pop-ups: page_background");
    expect(lines).toContain("Page: button_primary_text");
    expect(lines).toContain("Success: success");
    expect(ui.paste(codes).apply.disabled).toBe(true);
    expect(ui.paste(codes + "\nAccent: #fff").preview).toContain("two lines for Accent");
    const edited = codes.replace("Brand: #abc", "Brand: border").replace("Accent: #fce7de", "Accent: #ABCD");
    const invalid = ui.paste(edited + "\nUnknown: #aaa");
    expect(invalid.apply.disabled).toBe(true);
    expect(ui.bound().changed).toBe(false);
    const paste = ui.paste(edited.replace(/\n/g, "\r\n"));
    expect(paste.preview.split("\n")).toEqual(["Brand: #abc → border", "Accent: #fce7de → #ABCD"]);
    expect(ui.bound().changed).toBe(false);
    ui.find("[data-colour-transfer]").querySelectorAll("button").find(button => button.textContent === "Cancel")!.click();
    expect(ui.bound().changed).toBe(false);
    ui.paste(edited).apply.click();
    expect(ui.patch()).toEqual({ palette: { brand_primary: "border", accent: "#ABCD" } });
    expect((ui.bound().record as ThemeJson).palette).toEqual({ ...f12.palette, brand_primary: "border", button_primary_bg: "#abc", accent: "#ABCD" });
  });

  it("reads the clipboard on Paste codes and keeps a newer manual paste until confirmation", async () => {
    const ui = widget(f12);
    ui.showLinks();
    ui.find("[data-colour-copy]").closest("details")!.setAttribute("open", "");
    ui.clipboard.readText.mockResolvedValue("Accent: border");
    ui.find("[data-colour-paste]").click();
    await nextTurn();
    expect(ui.find("[data-colour-transfer] output").textContent).toBe("Accent: #fce7de → border");
    expect(ui.bound().changed).toBe(false);
    const manual = ui.paste("Accent: #123");
    await nextTurn();
    expect(ui.find("[data-colour-transfer] textarea").value).toBe("Accent: #123");
    manual.apply.click();
    expect(ui.bound().record).toEqual({ ...f12, palette: { ...f12.palette, accent: "#123" } });
  });
});
