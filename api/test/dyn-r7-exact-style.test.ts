import { existsSync, readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STYLE_TARGETS } from "../src/public/leadgen/dynamic/exact-style/targets";
import { target, type Registration } from "../src/public/leadgen/dynamic/exact-style/targets/define";
import admin from "../src/admin/router";
import { previewRequestBody } from "../src/admin/leadgen/studio/preview";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { resolveActivatedFunnelByVariant } from "../src/public/leadgen/resolver";
import { loadFunnelShellInputs, serveFunnelShell } from "../src/public/leadgen/serve";
import { openCatalogue } from "./helpers/catalogue-store";
import { sample, type Data } from "./helpers/catalogue-edits";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

let db: Awaited<ReturnType<typeof openCatalogue>>;
let browser: Browser, studio: Page, visitor: Page;
const writes: string[] = [];
let html = "";
const ink = { hex: "#3a7b5c", alpha: 60 };
const scripts = new Map(Object.values(LG_DYN_PACKS).map(p => [p.file, p.js]));
scripts.set(LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);
const chosen = (entry: string, values: Data) => ({ exact_style: { [entry]: values } });

async function draw(components: Data[], check: (view: Page, device: string, surface: string) => Promise<void>, exactStyle?: Data) {
  const { site_id, variant_public_id, funnel_public_id } = db.db.prepare(
    "SELECT sq.site_id, f.public_id AS funnel_public_id, v.public_id AS variant_public_id " +
    "FROM leadgen_site_quotes sq JOIN leadgen_funnels f ON f.quote_id=sq.quote_id JOIN leadgen_funnel_variants v ON v.funnel_id=f.id " +
    "WHERE sq.enabled=1 AND f.status='active' AND v.status='active' AND v.variant_label='A' ORDER BY f.id DESC LIMIT 1",
  ).get() as Data;
  const resolved = (await resolveActivatedFunnelByVariant(db.environment, site_id, variant_public_id))!;
  const draft = { public_id: db.section.public_id, headline_text: "Sample", subheadline_text: "Caption", continue_mode: "button" as const,
    content_json: JSON.stringify({ components }), design_overrides_json: JSON.stringify({ exactStyle }) };
  const first = resolved.sections[0]!;
  resolved.sections = [{ ...first, section: { ...first.section, ...draft } }];
  const shell = await loadFunnelShellInputs(db.environment, resolved);
  const response = await serveFunnelShell({
    env: db.environment, get: () => ({ siteId: site_id, hostname: "visitor.invalid" }), req: { header: () => undefined },
  } as unknown as Parameters<typeof serveFunnelShell>[0], null, { resolved, shell });
  expect(response.status).toBe(200);
  const publicHtml = await response.text();
  for (const viewport of ["mobile", "desktop"] as const) {
    await visitor.setViewportSize({ width: viewport === "mobile" ? 390 : 1280, height: 920 });
    const base = { ...draft, section_public_id: draft.public_id, design_overrides: { exactStyle } };
    const canvas = (await db.request("POST", "/sections/preview", { ...base, studio_canvas: true,
      ...previewRequestBody({ content: draft.content_json, viewport, funnelPublicId: funnel_public_id, variantPublicId: variant_public_id }) })).preview;
    const play = (await db.request("POST", "/sections/preview", { ...base, runtime: true, studio_play: true, viewport })).preview;
    for (const [surface, document] of Object.entries({ visitor: publicHtml, canvas: "<!doctype html><style>" + canvas.css + "</style>" + canvas.html, Play: play.events_html })) {
      html = document;
      await visitor.goto("https://visitor.invalid/");
      await check(visitor, viewport, surface);
    }
  }
}

function measured(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((el: any) => {
    const s = (globalThis as Data).getComputedStyle(el);
    const { width, height, x, right } = el.getBoundingClientRect();
    return { width, height, x, right, weight: s.fontWeight, line: s.lineHeight, size: s.fontSize, spacing: s.letterSpacing,
      fill: s.backgroundColor, ink: s.color, corners: s.borderRadius, gap: s.gap, position: s.position, top: s.marginTop,
      shadow: s.boxShadow, border: s.border, opacity: s.opacity, fit: s.objectFit, place: s.objectPosition, padding: s.padding, bottom: s.bottom };
  });
}

describe.skipIf(!existsSync(chromium.executablePath()))("exact controls in the served editor and browser", () => {
  beforeAll(async () => {
    db = await openCatalogue();
    db.store.set("lg-funnel-themes", readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"));
    browser = await chromium.launch({ args: ["--single-process"] });
    const context = await browser.newContext();
    studio = await context.newPage();
    visitor = await context.newPage();
    studio.setDefaultTimeout(4500);
    visitor.setDefaultTimeout(3000);
    await studio.setViewportSize({ width: 1440, height: 1000 });
    await studio.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== "https://editor.invalid" || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      if (["PATCH","POST","PUT","DELETE"].includes(req.method()) && !/\/(preview|check-save)$/.test(url.pathname)) writes.push(url.pathname);
      const tasks: Promise<unknown>[] = [];
      const result = await admin.request(url.pathname + url.search, {
        method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
      }, db.environment, {
        waitUntil: p => { tasks.push(p); }, passThroughOnException() {}, props: {},
        exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } },
      });
      await Promise.all(tasks);
      await route.fulfill({ status: result.status, contentType: result.headers.get("content-type") ?? "text/plain", body: Buffer.from(await result.arrayBuffer()) });
    });
    await visitor.route("**/*", req => {
      const path = new URL(req.request().url()).pathname;
      if (path === "/") return req.fulfill({ contentType: "text/html", body: html });
      const js = scripts.get(path.split("/").at(-1)!);
      return js ? req.fulfill({ contentType: "text/javascript", body: js }) : req.abort();
    });
  }, 20000);
  afterAll(async () => { await browser?.close(); db?.close(); });

  it("leaves opening, switching devices and Save clean, then persists a button's custom dimensions, colour and label", async () => {
    const node = sample("ContinueButton","part-button");
    node.props.label = "Continue";
    await db.save("part", node, "");
    const url = "/sections/" + db.section.public_id;
    await studio.goto("https://editor.invalid/admin/leadgen" + url + "/edit");
    const panel = studio.locator('[data-insp-entry="part-button"]');
    const tab = async () => {
      await studio.locator('[data-outline-path="components[0]"]:visible [data-outline-row]').first().click();
      await panel.locator('[data-insp-tab-btn="Style"]').click();
    };
    await tab();
    const save = studio.locator("#lg-section-save");
    const control = panel.locator('[data-insp-control="part-button/style/size"]');
    const dimensions = control.locator("[data-exact-property=dimensions]");
    const desktop = dimensions.getByText("Desktop", { exact: true });
    await control.getByText("Custom", { exact: true }).click();
    await desktop.click();
    await desktop.click();
    expect(await save.isDisabled()).toBe(true);
    await save.evaluate((el: any) => el.click());
    expect(writes).toEqual([]);
    await dimensions.getByLabel("Width", { exact: true }).fill("173");
    await dimensions.getByLabel("Height", { exact: true }).fill("63");
    const layout = await dimensions.evaluate((row: any) => {
      const boxes = [...row.querySelectorAll("input,select,button")].map(el => el.getBoundingClientRect());
      return { count: boxes.length, singleLine: boxes.every(b => b.top <= boxes[0].bottom && b.bottom >= boxes[0].top),
        fits: row.scrollWidth <= row.clientWidth && boxes.every(b => b.width > 25) };
    });
    expect(layout).toEqual({ count: 5, singleLine: true, fits: true });
    await desktop.click();
    await dimensions.getByLabel("Width", { exact: true }).fill("317");
    await dimensions.getByLabel("Height", { exact: true }).fill("71");
    const colour = panel.locator('[data-insp-control="part-button/style/colour"]');
    const weight = panel.locator('[data-insp-control="part-button/style/label-weight"]');
    await colour.locator("[data-insp-own] summary").click();
    await colour.locator("[data-insp-hex]").fill(ink.hex);
    await colour.getByLabel("Colour opacity").fill("60");
    await weight.getByText("Custom", { exact: true }).click();
    await weight.getByLabel("Weight", { exact: true }).fill("350");
    await weight.getByLabel("Weight", { exact: true }).blur();
    const customChip = control.locator("[data-exact-custom]");
    const styleOf = (el: any) => {
      const style = (globalThis as Data).getComputedStyle(el);
      return [style.fontSize, style.fontWeight, style.borderRadius, style.padding];
    };
    expect(await customChip.evaluate(styleOf)).toEqual(await control.locator("[data-insp-option]").first().evaluate(styleOf));
    const [response] = await Promise.all([studio.waitForResponse(r => r.request().method() === "PATCH"), studio.waitForEvent("load"), save.click()]);
    expect(response.status()).toBe(200);
    await tab();
    expect(writes).toEqual(["/api/admin/leadgen" + url]);
    expect(await save.isDisabled()).toBe(true);
    expect(await dimensions.getByLabel("Width", { exact: true }).inputValue()).toBe("173");
    const saved = (await db.request("GET", url)).content_json.components[0];
    expect(saved.props.dyn.exact_style["part-button"]).toEqual({
      root: { width: "173px", height: "63px", widthDesktop: "317px", heightDesktop: "71px", background: ink },
      buttonLabel: { weight: 350 },
    });
    await draw([saved], async (p, device, surface) => {
      const size = device === "desktop" ? { width: 317, height: 71 } : { width: 173, height: 63 };
      expect(await measured(p, ".lg-continue"), [device,surface].join(" ")).toMatchObject({ ...size, fill: "rgba(58, 123, 92, 0.6)" });
      expect((await measured(p, ".lg-btn-label")).weight).toBe("350");
    });
    await control.locator('[data-insp-option="Small"]').click();
    const draft = await studio.evaluate(() => (globalThis as Data).__LG_INSPECTOR__.studio.draftSection());
    expect(draft.content.components[0].props.dyn.exact_style["part-button"].root).toEqual({ background: ink });
  }, 40000);

  it("edits a Filled button in its original picker and switches back to theme without losing the label", async () => {
    const node = sample("ContinueButton", "part-button");
    node.props.dyn = { button_look: { look: "fill" } };
    await db.save("part", node, "");
    const url = "/sections/" + db.section.public_id;
    await studio.goto("https://editor.invalid/admin/leadgen" + url + "/edit");
    const panel = studio.locator('[data-insp-entry="part-button"]');
    const field = (name: string) => panel.locator('[data-insp-control="part-button/style/' + name + '"]');
    const show = async () => {
      await studio.locator('[data-outline-path="components[0]"]:visible [data-outline-row]').first().click();
      await panel.locator('[data-insp-tab-btn="Style"]').click();
    };
    await show();
    const colour = field("colour"), weight = field("label-weight");
    const size = field("label-size").locator("input");
    await size.focus();
    await size.pressSequentially("17.25");
    await colour.locator("[data-insp-own] summary").click();
    await colour.locator("[data-insp-hex]").fill(ink.hex);
    await colour.getByLabel("Colour opacity").fill("60");
    await weight.locator('[data-insp-option="Bold"]').click();
    await weight.getByText("Custom", { exact: true }).click();
    await weight.getByLabel("Weight", { exact: true }).fill("385");
    const [response] = await Promise.all([studio.waitForResponse(r => r.request().method() === "PATCH"),
      studio.waitForEvent("load"), studio.locator("#lg-section-save").click()]);
    expect(response.status()).toBe(200);
    await show();
    const saved = (await db.request("GET", url)).content_json.components[0];
    expect(saved.props.dyn.exact_style["part-button"]).toEqual({ root: { background: ink }, buttonLabel: { weight: 385, size: 17.25 } });
    expect(await size.inputValue()).toBe("17.25");
    expect(await weight.getByLabel("Weight", { exact: true }).inputValue()).toBe("385");
    expect(await colour.getByLabel("Colour opacity").inputValue()).toBe("60");
    await draw([saved], async (p, device, surface) => {
      expect((await measured(p, ".lg-continue")).fill, device + " " + surface).toBe("rgba(58, 123, 92, 0.6)");
      expect(await measured(p, ".lg-btn-label")).toMatchObject({ weight: "385", size: "17.25px" });
    });
    await colour.locator("select").first().selectOption({ index: 0 });
    await size.fill("19");
    const draft = await studio.evaluate(() => (globalThis as Data).__LG_INSPECTOR__.studio.draftSection());
    expect(draft.content.components[0].props.dyn.exact_style["part-button"]).toEqual({ buttonLabel: { weight: 385 } });
    expect(draft.content.components[0].props.dyn.button_look.label_px).toBe(19);
  }, 30000);

  it("saves the screen Continue and reopens it in the screen editor without a second write", async () => {
    const section = db.initial("section", "design_overrides.exactStyle");
    section.content_json.components.pop();
    await db.save("section", section, "");
    const url = "/sections/" + db.section.public_id;
    await studio.goto("https://editor.invalid/admin/leadgen" + url + "/edit");
    const panel = studio.locator('[data-insp-entry="screen-settings"]');
    const show = async () => {
      await studio.evaluate(() => (globalThis as Data).__LG_INSPECTOR__.screens.open("screen-settings"));
      const group = panel.locator('[data-insp-group$="/more-style"]');
      if (!(await group.evaluate((el: any) => el.open))) await group.locator(":scope > summary").click();
    };
    await show();
    const start = writes.length;
    const slot = panel.locator('[data-insp-widget-slot="exact-style"]');
    await slot.getByLabel("Element").selectOption("continue");
    await slot.getByLabel("Property").selectOption("height");
    await slot.getByLabel("Height", { exact: true }).fill("57");
    const save = studio.locator("#lg-section-save");
    const [response] = await Promise.all([studio.waitForResponse(r => r.request().method() === "PATCH"),
      studio.waitForEvent("load"), save.click()]);
    expect(response.status()).toBe(200);
    expect((await db.request("GET", url)).design_overrides_json.exactStyle["screen-settings"]).toEqual({ continue: { height: "57px" } });
    await show();
    expect(await slot.getByLabel("Height", { exact: true }).inputValue()).toBe("57");
    expect(await save.isDisabled()).toBe(true);
    expect(writes.slice(start)).toEqual(["/api/admin/leadgen" + url]);
  }, 30000);

  it("uses the existing answer presets and colour picker, and resets only the selected answer", async () => {
    const pair = sample("TwoButtonYesNo", "part-yes-no");
    await db.save("part", pair, "");
    const url = "/sections/" + db.section.public_id;
    await studio.goto("https://editor.invalid/admin/leadgen" + url + "/edit");
    const panel = studio.locator('[data-insp-entry="part-yes-no"]');
    const field = (name: string) => panel.locator('[data-insp-control="part-yes-no/style/' + name + '"]');
    const tab = async () => {
      await studio.locator('[data-outline-path="components[0]"]:visible [data-outline-row]').first().click();
      await panel.locator('[data-insp-tab-btn="Style"]').click();
      const no = panel.locator('[data-insp-group$="/no-button"]');
      if (!(await no.evaluate((el: any) => el.open))) await no.locator(":scope > summary").click();
    };
    await tab();
    const save = studio.locator("#lg-section-save");
    const yes = field("yes-button/size"), no = field("no-button/size");
    const colour = field("yes-button/colour");
    for (const row of [yes, no]) await row.getByText("Custom", { exact: true }).click();
    expect(await save.isDisabled()).toBe(true);
    await yes.getByLabel("Width unit").selectOption("%");
    await yes.getByLabel("Width", { exact: true }).fill("92.5");
    await yes.getByLabel("Height", { exact: true }).fill("51");
    await no.getByLabel("Height", { exact: true }).fill("57");
    await colour.locator("[data-insp-own] summary").click();
    await colour.locator("[data-insp-hex]").fill(ink.hex);
    await colour.getByLabel("Colour opacity").fill("60");
    await colour.getByLabel("Colour opacity").blur();
    const [response] = await Promise.all([studio.waitForResponse(r => r.request().method() === "PATCH"), studio.waitForEvent("load"), save.click()]);
    expect(response.status()).toBe(200);
    const saved = (await db.request("GET", url)).content_json.components[0];
    expect(saved.props.dyn.exact_style["part-yes-no"]).toEqual({
      yes: { width: "92.5%", height: "51px", background: ink }, no: { height: "57px" },
    });
    await tab();
    expect(await save.isDisabled()).toBe(true);
    expect(await yes.getByLabel("Width unit").inputValue()).toBe("%");
    expect(await no.getByLabel("Height", { exact: true }).inputValue()).toBe("57");
    expect(await colour.getByLabel("Colour opacity").inputValue()).toBe("60");
    await yes.locator('[data-insp-option="Medium"]').click();
    await colour.locator("select").first().selectOption({ index: 0 });
    const draft = await studio.evaluate(() => (globalThis as Data).__LG_INSPECTOR__.studio.draftSection());
    expect(draft.content.components[0].props.dyn.exact_style["part-yes-no"]).toEqual({ no: { height: "57px" } });
  }, 30000);

  const custom = {
    width: "137px", height: "53px", corners: 12.5, padding: 3.5, paddingLeft: 8,
    border: ink, borderStyle: "dashed", borderWidth: 2, background: ink,
    colour: { hex: "#6548bc", alpha: 75 }, weight: 375, spacing: -0.35, lineHeight: 21, size: 14.5,
    shadow: { ...ink, x: -3, y: 2, blur: 9, spread: 1, inset: true },
  };
  const box = {
    width: 137, height: 53, fill: "rgba(58, 123, 92, 0.6)", corners: "12.5px", padding: "3.5px 3.5px 3.5px 8px",
    shadow: "rgba(58, 123, 92, 0.6) -3px 2px 9px 1px inset", border: "2px dashed rgba(58, 123, 92, 0.6)",
  };
  const label = { weight: "375", ink: "rgba(101, 72, 188, 0.75)", line: "21px", spacing: "-0.35px", size: "14.5px" };

  it("keeps the two answers independent and applies selected styles last", async () => {
    const pair = sample("TwoButtonYesNo", "part-yes-no");
    pair.props.dyn = { ...chosen("part-yes-no", {
      picked: { background: { hex: "#673a4b", alpha: 100 } },
      yes: custom, no: { height: "47px", size: 12.5 }, root: { gap: 11.5 },
    }), binary_look: { yes_fill: "link", no_fill: "outline" } };
    const saved = await db.save("part", pair, "");
    await draw([saved], async (p, device, surface) => {
      const yes = '[data-lg-choice="true"]', no = '[data-lg-choice="false"]';
      const name = device + " " + surface;
      expect(await measured(p, ".lg-yesno"), name).toMatchObject({ gap: "11.5px" });
      expect(await measured(p, yes), name).toMatchObject({ ...box, ...label });
      expect(await measured(p, no), name).toMatchObject({ height: 47, size: "12.5px" });
      await p.locator(yes).first().evaluate(el => el.setAttribute("aria-checked", "true"));
      await expect.poll(async () => (await measured(p, yes)).fill, { message: name }).toBe("rgb(103, 58, 75)");
      expect((await measured(p, no)).fill, name).not.toBe("rgb(103, 58, 75)");
    });
  }, 20000);

  it.each(["rating", "store_badge", "button_look"])("styles both stores and the text link with %s", async look => {
    const stores = sample("GetApp", "part-get-app");
    Object.assign(stores.props, { badge_look: look, open_link_text: "Open", app_store_rating: "4.6",
      dyn: { button_action: { do: "link", links: { ios: "/store-one", android: "/store-two", other: "/open" } },
        ...chosen("part-get-app", { badge: { height: "49px" }, ios: custom, android: { size: 12.75 }, open: custom,
          icon: { width: "17px", height: "19px", colour: ink }, stars: { width: "10px", height: "11px", colour: ink } }) } });
    const saved = await db.save("part", stores, "");
    await draw([saved], async (p, device, surface) => {
      const ios = '[data-lg-get-app-store="ios"]', android = '[data-lg-get-app-store="android"]';
      const name = device + " " + surface;
      const caption = look === "button_look" ? " .lg-btn-label" : " .lg-get-app-name";
      expect(await measured(p, ios), name).toMatchObject(box);
      expect(await measured(p, ios + caption), name).toMatchObject(label);
      expect((await measured(p, android + caption)).size, name).toBe("12.75px");
      expect((await measured(p, android)).height, name).toBe(49);
      expect(await measured(p, "[data-lg-get-app-open]"), name).toMatchObject({ ...box, ...label });
      expect(await p.locator("[data-lg-get-app-open]").first().getAttribute("href")).toBe("/open");
      const icon = { width: 17, height: 19, ink: box.fill };
      expect(await measured(p, ios + " .lg-get-app-icon svg"), name).toMatchObject(icon);
      expect(await measured(p, android + " .lg-get-app-icon svg"), name).toMatchObject(icon);
      if (look === "rating") {
        expect(await measured(p, ".lg-get-app-stars svg"), name).toMatchObject({ width: 10, height: 11, ink: box.fill });
        const fill = await p.locator(android + " .lg-get-app-icon path").first().evaluate((el: any) => (globalThis as Data).getComputedStyle(el).fill);
        expect(fill, name).toBe(box.fill);
      }
    });
  }, 20000);

  it("keeps an exact Text link, its small line and disabled appearance on all three surfaces", async () => {
    const button = sample("ContinueButton", "part-button");
    button.props.dyn = { button_look: { look: "text_link", sub_line: "A < B", width: "full", letters: "caps_spaced" },
      ...chosen("part-button", { root: custom, small: { size: 11.5 }, disabled: { background: { hex: "#906442", alpha: 100 } } }) };
    const saved = await db.save("part", button, "");
    await draw([saved], async (p, device, surface) => {
      const name = device + " " + surface;
      expect(await measured(p, ".lg-continue"), name).toMatchObject(box);
      expect(await measured(p, ".lg-btn-label"), name).toMatchObject(label);
      expect(await measured(p, ".lg-l4-sub-line"), name).toMatchObject({ size: "11.5px" });
      expect(await p.locator(".lg-l4-sub-line").allTextContents()).toEqual(["A < B"]);
      await p.locator(".lg-continue").first().evaluate((el: any) => { el.disabled = true; });
      await expect.poll(async () => (await measured(p, ".lg-continue")).fill, { message: name }).toBe("rgb(144, 100, 66)");
    });
  }, 20000);

  it("gives a pinned area a responsive size and sticky placement without affecting the button inside", async () => {
    const area = sample("Stack?props.dyn.stick", "part-sticky");
    area.children = [{ type: "ContinueButton", question_id: "go", props: { label: "Next" } }];
    area.props.dyn = { stick: { to: "bottom" }, ...chosen("part-sticky", {
      root: { width: "283px", widthDesktop: "419px", height: "94px", background: ink, position: "stickyBottom", offset: 8, padding: 15 },
    }) };
    const saved = await db.save("part", area, "");
    await draw([saved], async (p, device, surface) => {
      const name = device + " " + surface;
      expect(await measured(p, ".lg-stack"), name).toMatchObject({ width: device === "desktop" ? 419 : 283, height: 94,
        position: "sticky", bottom: "8px", padding: "15px", fill: "rgba(58, 123, 92, 0.6)" });
      expect((await measured(p, ".lg-continue")).fill).not.toBe(box.fill);
    });
  }, 20000);
  it("lets the pinned button override screen defaults and keeps the part’s own colour", async () => {
    const button = sample("ContinueButton", "part-button");
    button.props.dyn = { stick: { to: "bottom" }, ...chosen("part-button", { root: { background: ink } }) };
    const record = db.initial("section", "design_overrides.exactStyle");
    record.content_json.components = [button];
    record.design_overrides = { exactStyle: { "screen-settings": {
      pinnedButton: { height: "63px", width: "271px", widthDesktop: "401px", background: { hex: "#ac2345", alpha: 100 }, weight: 385 },
      continue: { height: "49px", width: "207px", weight: 250, corners: 9.5 },
    } } };
    const saved = await db.save("section", record, "design_overrides.exactStyle");
    await draw(saved.content.components, async (p, device, surface) => {
      const name = device + " " + surface;
      expect(await measured(p, ".lg-continue"), name).toMatchObject({ width: device === "desktop" ? 401 : 271,
        height: 63, corners: "9.5px", fill: "rgba(58, 123, 92, 0.6)" });
      expect((await measured(p, ".lg-btn-label")).weight, name).toBe("385");
    }, saved.design_overrides.exactStyle);
  }, 20000);

  it("applies independent text, legal, field, answer, group and screen values without leaking to siblings", async ({ onTestFinished }) => {
    // Local extension fixtures exercise the registration contract before
    // other families ship. Keep all of their selectors out of production.
    const fixtures: Registration = {
      "part-subheadline": { root: target("Subtitle", "&", "text") },
      "part-legal": { root: target("Legal", "&", "text") },
      "part-email": {
        field: target("Input", "&.lg-input", "text"),
        label: target("Label", ".lg-field-boxed:has(&) > .lg-label", "text"),
      },
      "part-choice": {
        root: target("Choices"), answer: target("Answer", "button[data-lg-choice]"),
        answerLabel: { ...target("Answer label", "[data-exact-label]", "text"),
          partMarkup: html => html.replace(/(<button[^>]* data-lg-choice="[^"]*"[^>]*>)([^<]+)(?=<)/g, '$1<span data-exact-label>$2</span>') },
      },
      "part-group": { root: target("Group") },
      "screen-settings": { card: target("Card") },
    };
    for (const [entry, roles] of Object.entries(fixtures)) {
      const original = STYLE_TARGETS[entry];
      STYLE_TARGETS[entry] = { ...original, ...roles };
      onTestFinished(() => {
        if (original) STYLE_TARGETS[entry] = original;
        else delete STYLE_TARGETS[entry];
      });
    }
    const title = sample("Subheadline", "part-subheadline");
    title.props.dyn = chosen("part-subheadline", { root: { weight: 350, colour: ink, lineHeight: 21, spacing: -0.35 } });
    const legal = sample("TextBlock?props.role=legal", "part-legal");
    legal.props.dyn = chosen("part-legal", { root: { size: 11.5, above: 17 } });
    const email = sample("EmailInputQuestion", "part-email");
    email.props.label = "Your email";
    email.props.dyn = chosen("part-email", { field: { height: "57px", corners: 12.5 }, label: { size: 14.5 } });
    const choice = sample("ButtonAnswerGroup", "part-choice");
    choice.internal_field = "answer";
    choice.props.dyn = { ...choice.props.dyn, ...chosen("part-choice", {
      root: { gap: 13 }, answer: { height: "79px", background: ink }, answerLabel: { weight: 375, size: 14.5 },
    }) };
    const group = sample("Stack","part-group");
    group.props.dyn = chosen("part-group", { root: { gap: 12, padding: 8, paddingTop: 3 } });
    const items = [title, legal, email, choice, group].map((node, i) => ({ ...node, question_id: "part" + i }));
    await draw(items, async (p, device, surface) => {
      const name = device + " " + surface;
      expect(await measured(p, ".lg-subheadline"), name).toMatchObject({ weight: "350", ink: "rgba(58, 123, 92, 0.6)", line: "21px", spacing: "-0.35px" });
      expect(await measured(p, ".lg-legal"), name).toMatchObject({ size: "11.5px", top: "17px" });
      expect(await measured(p, ".lg-input"), name).toMatchObject({ height: 57, corners: "12.5px" });
      expect(await measured(p, ".lg-label"), name).toMatchObject({ size: "14.5px" });
      expect(await measured(p, ".lg-answer-group"), name).toMatchObject({ gap: "13px" });
      expect(await measured(p, "button[data-lg-choice]"), name).toMatchObject({ height: 79, fill: "rgba(58, 123, 92, 0.6)" });
      expect(await measured(p, "[data-exact-label]"), name).toMatchObject({ weight: "375", size: "14.5px" });
      expect(await measured(p, ".lg-stack"), name).toMatchObject({ gap: "12px", padding: "3px 8px 8px" });
      expect(await measured(p, ".lg-question-card"), name).toMatchObject({ corners: "17.5px" });
    }, { "screen-settings": { card: { corners: 17.5 } } });
  }, 20000);
});
