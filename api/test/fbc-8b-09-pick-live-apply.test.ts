import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { motionThemeTab } from "../src/admin/leadgen/dynamic/l5/theme-tab";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import { mintPublicId } from "../src/leadgen/ids";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniEvent, type MiniNode } from "./helpers/mini-dom";
import { addSite, createDb, env as sqliteEnv, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const theme: ThemeRecord = {
  id: "thm_pickers", name: "Site palette",
  roles: { brand_primary: "#AbC", accent: "#dabe51", page_bg: "#fbfbfb", card: "#fff",
    text: "#212121", success: "#00853a", error: "#b21b37" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const logoKey = "sites/palette/brand/logo.png";
const themePath = "/api/admin/leadgen/themes/" + theme.id;
const previewPath = "/api/admin/leadgen/sections/preview";

function assignLogo(db: SqliteDb, logo: string) {
  addSite(db, "palette", "Palette", "home");
  const quote = db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, 'Quote', 'quote_funnel', '[]')")
    .run(mintPublicId("quote")).lastInsertRowid;
  const funnel = db.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, theme_json, frame_config_json) VALUES (?, ?, 'Auto', 'active', ?, ?)")
    .run(mintPublicId("funnel"), quote, JSON.stringify({ theme_id: theme.id }),
      JSON.stringify({ version: 1, template: "centered", header: { enabled: true, logo_source: "site" } })).lastInsertRowid;
  db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id) VALUES (?, ?)").run(mintPublicId("funnel_variant"), funnel);
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('palette', ?, 1)").run(quote);
  db.prepare("INSERT INTO site_settings (site_id, key, value) VALUES ('palette', ?, ?)")
    .run(logo.startsWith("https:") ? "site_logo_url" : "logo_media_id", logo);
}

async function openEditor(windowApis: Record<string, unknown> = {}, logo?: string) {
  const db = createDb();
  const capture = ctxCapture();
  Object.assign(capture.ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } });
  onTestFinished(async () => { await Promise.all(capture.promises); db.close(); });
  if (logo) assignLogo(db, logo);
  const { kv, store } = makeKvStub();
  // An assigned theme evicts funnel cache keys. KV lists only matching keys.
  kv.list = async (options = {}) => ({
    keys: [...store.keys()].filter(key => key.startsWith(options.prefix ?? "")).map(name => ({ name })),
    list_complete: true, cacheStatus: null,
  });
  const env = { ...sqliteEnv(db), CACHE: kv };
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  const page = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + theme.id, {}, env);
  expect(page.status).toBe(200);
  const document = miniDocument(await page.text());
  const frame = document.querySelector(".tm-canvas-frame")!;
  const previewDocument = miniDocument(frame.getAttribute("srcdoc")!);
  Object.assign(frame, { contentDocument: previewDocument });
  const writes = vi.spyOn(frame, "setAttribute");
  const swaps = () => writes.mock.calls.filter(([name]) => name === "srcdoc");
  const reload = vi.fn();
  // Route fetch in process, including the real updateThemeHandler reply and
  // the renderer's response to the island's saved-theme preview request.
  const failedRequests: string[] = [];
  const request = async (path: string, init: RequestInit) => {
    const response = await admin.request(path, init, env, capture.ctx);
    if (!response.ok) failedRequests.push(path + " " + response.status + " " + await response.clone().text());
    return response;
  };
  const fetch = vi.fn(request);
  const script = document.querySelectorAll("script").map(node => node.textContent).find(js => js.includes(THEME_MGR_SCRIPT))!;
  expect(script).toContain(motionThemeTab.script);

  // mini-dom bubbles events. Run Motion's real document capture listener
  // before the form listener, as the browser does.
  let captureSubmit!: (event: MiniEvent) => void;
  const listen = document.addEventListener;
  document.addEventListener = (type, listener, capture?: boolean) => {
    if (type === "submit" && capture) captureSubmit = listener;
    else listen(type, listener);
  };
  for (const input of document.querySelectorAll("input")) {
    Object.assign(input, { dispatchEvent: (event: Event) => !input.fire(event.type).defaultPrevented });
  }
  runInNewContext(script.slice(script.indexOf(THEME_MGR_SCRIPT)), {
    document, fetch, Event, setTimeout,
    window: { location: { hash: "", reload }, setTimeout: vi.fn(), clearTimeout: vi.fn(), ...windowApis },
  });
  function submit(form: MiniNode) {
    const stopPropagation = vi.fn();
    captureSubmit({ type: "submit", target: form, defaultPrevented: false, preventDefault: vi.fn(), stopPropagation });
    if (!stopPropagation.mock.calls.length) form.fire("submit");
  }
  const find = (selector: string) => document.querySelector(selector)!;
  const tab = (name: string) => find("#tm-tab-" + name).click();
  const fold = find("#tm-adv-body");
  find("#tm-adv-toggle").click();
  async function oneSave(action: () => void) {
    const activeTab = find('[data-tm-tab][aria-selected="true"]');
    const first = fetch.mock.calls.length;
    const before = swaps().length;
    action();
    await vi.waitFor(() => {
      expect(failedRequests).toEqual([]);
      expect(find("#tm-error").textContent).toBe("");
      const previewError = find(".lg-theme-canvas-error");
      expect(previewError.hidden, previewError.textContent).toBe(true);
      expect(swaps()).toHaveLength(before + 1);
    });
    await nextTurn();
    const calls = fetch.mock.calls.slice(first);
    expect(calls.map(([path, init]) => [init.method, path])).toEqual([["PATCH", themePath], ["POST", previewPath]]);
    expect(calls[1]![1].body).toBe(frame.getAttribute("data-tm-preview-body"));
    expect(JSON.parse(String(calls[1]![1].body)).theme_id).toBe(theme.id);
    expect(swaps()).toHaveLength(before + 1);
    expect(frame.getAttribute("srcdoc")).toContain("<!doctype html>");
    expect(find(".tm-canvas-frame")).toBe(frame);
    expect(activeTab.getAttribute("aria-selected")).toBe("true");
    expect(fold.hidden).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    return JSON.parse(String(calls[0]![1].body));
  }
  return { document, previewDocument, frame, fetch, request, kv, reload, find, tab, submit, swaps, oneSave };
}

function change(input: MiniNode, value: string) {
  input.value = value;
  input.fire("change");
}

function chooseRadio(form: MiniNode, name: string, value: string) {
  for (const radio of form.querySelectorAll('input[name="' + name + '"]')) radio.checked = radio.value === value;
}

function toolsFor(input: MiniNode) {
  return (input.closest("[data-tm-colour-field]") ?? input.parentNode)!.querySelector(".tm-colour-tools")!;
}

function eyeReturning(value: string) {
  const open = vi.fn().mockResolvedValue({ sRGBHex: value });
  return { open, EyeDropper: class { open = open; } };
}

describe.skipIf(!hasSqlite)("C6 · pick colours and apply the saved theme in place", () => {
  beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
  afterAll(() => { vi.unstubAllGlobals(); });

  it.each([
    ["colours", '[data-tm-colour][data-role="brand_primary"]', "#b30078", { roles: { brand_primary: "#b30078" } }],
    ["colours", '[data-tm-hex][data-role="button_primary_bg"]', "#b23", { extra_roles: { button_primary_bg: "#b23" } }],
    ["type", "#tm-headline-font", "Manrope", { typography: { headline_font: "Manrope" } }],
    ["type", "#tm-body-font", "Work Sans", { typography: { body_font: "Work Sans" } }],
    ["type", "#tm-headline-px", "26", { typography: { headline_px: 26 } }],
    ["type", "#tm-headline-weight", "700", { typography: { headline_weight: 700 } }],
    ["colours", "#tm-theme-name", "New palette", { name: "New palette" }],
  ] as const)("refreshes once from %s control %s", async (tab, selector, value, patch) => {
    const editor = await openEditor();
    editor.tab(tab);
    expect(await editor.oneSave(() => change(editor.find(selector), value))).toEqual(patch);
  });

  it.each([
    ["type", "typography", "display_size", "xl"],
    ["shapes", "controls", "field_height", "large"], ["shapes", "controls", "button_size", "l"],
    ["shapes", "controls", "corners", "pill"], ["shapes", "button_style", "fill", "outline"],
    ["shapes", "button_style", "layout", "list"],
  ])("refreshes once from the %s %s.%s segment", async (tab, top, group, value) => {
    const editor = await openEditor();
    editor.tab(tab);
    const segment = editor.find('[data-tm-seg][data-group="' + group + '"][data-value="' + value + '"]');
    expect(await editor.oneSave(() => segment.click())).toEqual({ [top]: { [group]: value } });
  });

  it("saves a dynamic tab, then keeps Motion and Shapes in sync on the same page", async () => {
    const editor = await openEditor();
    editor.tab("popups");
    const popup = editor.find('form[data-tm-dyn="popups"]');
    change(popup.querySelector('[name="toast_seconds"]')!, "7");
    expect(await editor.oneSave(() => editor.submit(popup))).toMatchObject({ dyn: { popups: { toast_seconds: 7 } } });

    editor.tab("motion");
    const motion = editor.find('form[data-tm-dyn="motion"]');
    const style = motion.querySelector("[data-l5-button-selected]")!;
    chooseRadio(motion, "speed", "quick");
    chooseRadio(motion, "selected", "tick");
    const tick = await editor.oneSave(() => editor.submit(motion));
    expect(tick).toMatchObject({ dyn: { motion: { selected: "tick", speed: "quick" } }, button_style: { selected: "mark" } });
    expect(JSON.parse(motion.getAttribute("data-dyn-values")!)).toEqual(tick.dyn.motion);
    expect(style.getAttribute("data-l5-button-selected")).toBe("mark");
    expect(editor.find('[data-group="selected"][data-value="mark"]').getAttribute("style")).toContain("font-weight:700");
    chooseRadio(motion, "selected", "outline");
    expect(await editor.oneSave(() => editor.submit(motion))).toMatchObject({ button_style: { selected: "wash" } });
    chooseRadio(motion, "speed", "calm");
    const ordinary = await editor.oneSave(() => editor.submit(motion));
    expect(ordinary.dyn.motion).toMatchObject({ speed: "calm", selected: "outline" });
    expect(Object.keys(ordinary)).toEqual(["dyn"]);

    editor.tab("shapes");
    for (const [selected, expected] of [["mark", "tick"], ["wash", "outline"]]) {
      await editor.oneSave(() => editor.find('[data-group="selected"][data-value="' + selected + '"]').click());
      expect(style.getAttribute("data-l5-button-selected")).toBe(selected);
      expect(motion.querySelector('input[name="selected"][value="' + expected + '"]')!.checked).toBe(true);
    }
  });

  it("shows a Motion cache warning through the manager's existing warning path", async () => {
    const editor = await openEditor();
    editor.tab("motion");
    const form = editor.find('form[data-tm-dyn="motion"]');
    const warning = "Theme saved, but refreshing the live funnels that use it did not complete.";
    editor.fetch.mockImplementationOnce(async (path, init) => {
      const response = await editor.request(path, init);
      const data = await response.json() as { item: ThemeRecord; items: ThemeRecord[] };
      return Response.json({ ...data, cache_refresh_warning: warning });
    });
    chooseRadio(form, "selected", "tick");
    editor.submit(form);
    await vi.waitFor(() => expect(editor.find("#tm-error").textContent).toBe(warning));
    expect(editor.find("#tm-error").hidden).toBe(false);
    expect(form.querySelector("[data-l5-button-selected]")!.getAttribute("data-l5-button-selected")).toBe("mark");
    expect(editor.fetch).toHaveBeenCalledTimes(1);
    expect(editor.swaps()).toHaveLength(0);
    expect(editor.reload).not.toHaveBeenCalled();
  });

  it("rechecks the linked Motion style when two opposite edits are queued", async () => {
    const editor = await openEditor();
    const form = editor.find('form[data-tm-dyn="motion"]');
    chooseRadio(form, "selected", "tick");
    editor.submit(form);
    chooseRadio(form, "selected", "filled");
    editor.submit(form);
    await vi.waitFor(() => expect(editor.fetch).toHaveBeenCalledTimes(4));
    const patches = editor.fetch.mock.calls.filter(([, init]) => init.method === "PATCH").map(([, init]) => JSON.parse(String(init.body)));
    expect(patches.map(patch => patch.button_style.selected)).toEqual(["mark", "wash"]);
    expect(await getThemeRecord(editor.kv, theme.id)).toMatchObject({ button_style: { selected: "wash" }, dyn: { motion: { selected: "filled" } } });
    expect(editor.reload).not.toHaveBeenCalled();
  });

  it("offers both sources on every colour field and sends just the changed role", async () => {
    const eye = eyeReturning("#3085C7");
    const editor = await openEditor({ EyeDropper: eye.EyeDropper });
    for (const input of editor.document.querySelectorAll('input[type="color"], [data-tm-hex]')) {
      const tools = toolsFor(input);
      expect(tools.querySelector("[data-tm-pick-screen]")).toMatchObject({ hidden: false, textContent: "Pick from screen" });
      expect(tools.querySelector("[data-tm-pick-logo]")?.textContent).toBe("Pick from the logo");
    }
    const brand = editor.find('[data-tm-colour][data-role="brand_primary"]');
    const exact = editor.find('[data-tm-hex][data-role="brand_primary"]');
    const screen = toolsFor(brand).querySelector("[data-tm-pick-screen]")!;
    eye.open.mockRejectedValueOnce(Object.assign(new Error(), { name: "AbortError" }));
    screen.click();
    await nextTurn();
    expect(editor.find("#tm-error").hidden).toBe(true);
    eye.open.mockResolvedValueOnce({ sRGBHex: "#aabbcc" });
    toolsFor(exact).querySelector("[data-tm-pick-screen]")!.click();
    await nextTurn();
    expect(editor.fetch).not.toHaveBeenCalled();
    expect((await getThemeRecord(editor.kv, theme.id))?.roles.brand_primary).toBe("#AbC");
    expect(await editor.oneSave(() => screen.click())).toEqual({ roles: { brand_primary: "#3085c7" } });
    expect(brand.value).toBe("#3085c7");
    expect(exact.value).toBe("#3085c7");
    screen.click();
    await nextTurn();
    expect(editor.fetch).toHaveBeenCalledTimes(2);
    expect(eye.open).toHaveBeenCalledTimes(4);
  });

  it("stages a picked Visuals colour in its real field until the normal form save", async () => {
    const eye = eyeReturning("#316bac");
    const editor = await openEditor({ EyeDropper: eye.EyeDropper });
    editor.tab("visuals");
    const form = editor.find('form[data-tm-dyn="visuals"]');
    const select = form.querySelector('select[name="line"]')!;
    const picker = select.parentNode!.querySelector('input[type="color"]')!;
    toolsFor(picker).querySelector("[data-tm-pick-screen]")!.click();
    await nextTurn();
    expect(picker.value).toBe("#316bac");
    expect(select.value).toBe("#316bac");
    expect(editor.fetch).not.toHaveBeenCalled();
    expect(await editor.oneSave(() => editor.submit(form))).toMatchObject({ dyn: { visuals: { line: "#316bac" } } });
  });

  it("samples the real preview's uploaded logo, ignoring transparent pixels, and saves only a chosen swatch", async () => {
    const editor = await openEditor({}, logoKey);
    const image = editor.previewDocument.querySelector("img.lg-logo-img")!;
    expect(image.getAttribute("src")).toContain("/media/" + logoKey);
    expect(image.getAttribute("src")).toMatch(/^\/[^/]/);
    Object.assign(image, { complete: true, naturalWidth: 4, naturalHeight: 1 });
    const drawImage = vi.fn();
    const pixels = new Uint8ClampedArray([1, 2, 3, 0, 48, 88, 128, 255, 170, 187, 204, 255, 48, 88, 128, 255]);
    const create = editor.document.createElement;
    editor.document.createElement = tag => tag === "canvas"
      ? Object.assign(create(tag), { getContext: () => ({ drawImage, getImageData: () => ({ data: pixels }) }) })
      : create(tag);
    const brand = editor.find('[data-tm-colour][data-role="brand_primary"]');
    expect(toolsFor(brand).querySelector("[data-tm-pick-screen]")!.hidden).toBe(true);
    const logo = toolsFor(brand).querySelector("[data-tm-pick-logo]")!;
    logo.click();
    await nextTurn();
    const swatches = () => editor.document.querySelectorAll("#tm-logo-palette [data-tm-logo-swatch]");
    expect(drawImage).toHaveBeenCalledWith(image, 0, 0, 4, 1);
    expect(swatches().map(node => node.getAttribute("data-tm-logo-swatch"))).toEqual(["#305880", "#aabbcc"]);
    swatches()[1]!.click();
    await nextTurn();
    expect(editor.fetch).not.toHaveBeenCalled();
    logo.click();
    await nextTurn();
    expect(await editor.oneSave(() => swatches()[0]!.click())).toEqual({ roles: { brand_primary: "#305880" } });
    expect(brand.value).toBe("#305880");
    expect(editor.frame.getAttribute("srcdoc")?.toLowerCase()).toContain("#305880");
  });

  it("can sample a local copy when a remote logo disallows pixel reads", async () => {
    const remote = "https://brand.example/logo.png";
    const local = "blob:local-logo";
    const urls = { createObjectURL: vi.fn(() => local), revokeObjectURL: vi.fn() };
    const loads: string[][] = [];
    class LogoImage {
      naturalWidth = 1;
      naturalHeight = 1;
      crossOrigin = "";
      onload!: () => void;
      onerror!: () => void;
      set src(value: string) {
        loads.push([value, this.crossOrigin]);
        queueMicrotask(value === local ? this.onload : this.onerror);
      }
    }
    const editor = await openEditor({ Image: LogoImage, URL: urls }, remote);
    const shown = editor.previewDocument.querySelector("img.lg-logo-img")!;
    expect(shown.getAttribute("src")).toBe(remote);
    Object.assign(shown, { complete: true, naturalWidth: 1, naturalHeight: 1, currentSrc: remote });
    const create = editor.document.createElement;
    editor.document.createElement = tag => {
      const node = create(tag);
      if (tag !== "canvas") return node;
      let source: unknown;
      return Object.assign(node, { getContext: () => ({
        drawImage: (image: unknown) => { source = image; },
        getImageData: () => {
          if (source === shown) throw new DOMException("Image is cross-origin", "SecurityError");
          return { data: new Uint8ClampedArray([18, 52, 86, 255]) };
        },
      }) });
    };
    const exact = editor.find('[data-tm-hex][data-role="button_primary_text"]');
    toolsFor(exact).querySelector("[data-tm-pick-logo]")!.click();
    await nextTurn();
    expect(loads).toEqual([[remote, "anonymous"]]);
    const file = editor.find('#tm-logo-palette input[type="file"]');
    expect(file.closest("label")!.hidden).toBe(false);
    Object.assign(file, { files: [new Blob()] });
    file.fire("change");
    await nextTurn();
    expect(urls.revokeObjectURL).toHaveBeenCalledWith(local);
    expect(editor.fetch).not.toHaveBeenCalled();
    const swatch = editor.find('[data-tm-logo-swatch="#123456"]');
    expect(await editor.oneSave(() => swatch.click())).toEqual({ extra_roles: { button_primary_text: "#123456" } });
  });
});
