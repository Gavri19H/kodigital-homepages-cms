import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { WIDGET_ID } from "../src/admin/leadgen/inspector/widgets/frame";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { renderOverrideSwitch } from "../src/admin/leadgen/quotes-tabs/shared";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { takeCleared } from "../src/public/leadgen/look/write-through";
import { effectiveFrame, validateFrameConfig, type EffectiveFrameConfig, type StoredFrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import liveFrames from "./fixtures/fbc-8a-live-themes.json";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const definition = inspectorWidgets().find(widget => widget.id === WIDGET_ID)!;
if (definition.source.kind !== "script") throw new Error("Missing frame widget script");
const source = definition.source;
const key = (path: string) => `[data-frame-key="${path}"]`;
const phone = (size: string) => `[data-header-choice="mobile.logo_size"][value="${size}"]`;
const toggle = '[data-header-toggle="header.tagline"]';
const own = key("header.tagline");
const siteTagline = "From the walking club";
let tab: string;

// Native DOM properties used by the quote island when filling its row templates.
const nativeProperties: PropertyDescriptorMap = {
  firstElementChild: { get(this: MiniNode) { return this.children[0] ?? null; } },
  options: { get(this: MiniNode) { return this.querySelectorAll("option"); } },
  type: {
    get(this: MiniNode) { return this.getAttribute("type") ?? ""; },
    set(this: MiniNode, value: string) { this.setAttribute("type", value); },
  },
  dispatchEvent: { value(this: MiniNode, event: Event) { this.fire(event.type); } },
};
beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  tab = renderTemplatesTabPanel(true, []);
  for (const [name, descriptor] of Object.entries(nativeProperties)) {
    Object.defineProperty(MiniNode.prototype, name, { configurable: true, ...descriptor });
  }
});
afterAll(() => {
  for (const name of Object.keys(nativeProperties)) Reflect.deleteProperty(MiniNode.prototype, name);
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

function validated(record: StoredFrameConfig) {
  const result = validateFrameConfig(structuredClone(record));
  expect(result.problems.filter(p => p.severity === "error")).toEqual([]);
  expect(result.config).not.toBeNull();
  return result.config!;
}

function visitor(record: StoredFrameConfig, applied?: EffectiveFrameConfig) {
  return miniDocument(renderQuoteFrame({
    frame: effectiveFrame(validated(record), null, null, applied).frame,
    effectiveTokens: resolveTokens(getFunnelDesign()), sectionsHtml: "", sectionCount: 1,
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
    siteBranding: { site_name: "Walking Club", logo_url: "/media/logo.png", tagline: siteTagline, legal_links: [], trust_logos: null },
    bannersMountHtml: LG_BANNERS_MOUNT_HTML,
  }));
}

function controls(root: MiniNode) {
  function field(selector: string) {
    const el = root.querySelector(selector);
    if (!el) throw new Error("Missing control " + selector);
    return el;
  }
  function edit(selector: string, value: boolean | string) {
    const el = field(selector);
    expect(el.disabled).toBe(false);
    if (typeof value === "boolean") el.checked = value;
    else el.value = value;
    el.fire("input");
    el.fire("change");
  }
  return { field, edit };
}

type Widget = {
  mount(slot: MiniNode): void;
  populate(record: StoredFrameConfig, slot: MiniNode, ctx: { config?: { effective_frame: EffectiveFrameConfig } }): void;
  collect(record: StoredFrameConfig, slot: MiniNode): void;
};
function widget(record: StoredFrameConfig, applied?: EffectiveFrameConfig, markup = tab, withProjection = true) {
  const document = miniDocument('<div id="slot">' + markup + "</div>");
  const slot = document.getElementById("slot")!;
  let impl!: Widget;
  runInNewContext(source.script, { document, window: { __LG_INSPECTOR__: {
    widget(_id: string, implementation: Widget) { impl = implementation; },
  } } });
  impl.mount(slot);
  const config = withProjection ? { effective_frame: effectiveFrame(record, null, null, applied).frame } : undefined;
  impl.populate(record, slot, { config });
  return { ...controls(slot), save() {
    const scratch = structuredClone(record);
    impl.collect(scratch, slot);
    return scratch;
  } };
}

// The Templates canvas builds a template draft separately from the funnel PUT.
// Capture the actual requests from both shipped scripts, entirely in memory.
function quote(record: StoredFrameConfig, applied?: EffectiveFrameConfig, overrides?: StoredFrameConfig, unmatched?: string[]) {
  const boot = { funnel_public_id: "f", selected_variant: "v", selected_variant_is_control: !overrides, overrides,
    frame: { frame_config: record, effective_frame: effectiveFrame(record, null, null, applied).frame, ...(unmatched && { unmatched_presets: unmatched }) } };
  const html = '<div id="lg-quote-editor" data-variant-public-id="v"><button class="lg-qtab" data-tab="templates"></button>'
    + tab + (overrides ? renderOverrideSwitch("mobile", false) : "")
    + '<button id="lg-variant-save">Save</button></div><script id="lg-quote-data" type="application/json">'
    + JSON.stringify(boot).replace(/</g, "\\u003c") + "</script>";
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  const { field, edit } = controls(document.root);
  const frames: StoredFrameConfig[] = [], sent: StoredFrameConfig[] = [];
  const variants: StoredFrameConfig[] = [];
  const drafts: StoredFrameConfig[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    if (init?.method === "PUT" && url.endsWith("/frame")) {
      sent.push(structuredClone(body.frame_config_json));
      takeCleared(body.frame_config_json); // as the server does before it checks the frame
      frames.push(body.frame_config_json);
      return Response.json({ frame_config: body.frame_config_json, effective_frame: effectiveFrame(body.frame_config_json, null, null, applied).frame });
    }
    if (init?.method === "PUT" && url.endsWith("/variants/v")) variants.push(body.frame_overrides_json);
    if (init?.method === "POST" && url.endsWith("/frame-template-records")) drafts.push(body.frame_json);
    return Response.json({});
  };
  const window = { Event, addEventListener() {}, setTimeout: () => 1, clearTimeout() {}, location: { hash: "" } };
  const context = { document, window, fetch, setTimeout: window.setTimeout };
  runInNewContext(QUOTE_EDITOR_SCRIPT, context);
  runInNewContext(field('[data-panel="templates"] script').textContent, context);
  return { field, edit, variants, sent, async save() {
    const count = frames.length;
    field("#lg-variant-save").click();
    await settle();
    const saved = frames[count];
    return saved && validated(saved);
  }, draft() {
    field("#lg-tpl-new-name").value = "Header example";
    field("#lg-tpl-new-save").click();
    return validated(drafts.at(-1)!);
  } };
}

describe("header extras in the frame editor", () => {
  it.each(liveFrames)("opens F$id with the effective header and saves its original bytes", async live => {
    const raw = live.frame_config_json!;
    const record: StoredFrameConfig = JSON.parse(raw);
    const ui = widget(record);
    const editor = quote(record);
    const { header } = effectiveFrame(record).frame;
    for (const view of [ui, editor]) {
      expect(view.field(toggle).checked).toBe(false);
      expect(view.field(own).value).toBe("");
      expect(view.field(phone("")).checked).toBe(true);
      expect(view.field(key("header.sticky")).checked).toBe(header.sticky);
      expect(view.field(key("header.secure_badge.enabled")).checked).toBe(header.secure_badge.enabled);
    }
    expect(JSON.stringify(validated(ui.save()))).toBe(raw);
    expect(await editor.save()).toBeUndefined();
    expect(editor.draft().header).toEqual(record.header);
    expect(editor.draft().mobile).toBeUndefined();
  });

  it("edits the header controls in the Logo box and draws their saved values on the public page", async () => {
    const record: StoredFrameConfig = { header: { sticky: false, logo_size: "l" },
      disclosure: { enabled: true, text: "Terms apply", location: "footer" } };
    const ui = widget(record);
    const editor = quote(record);
    const logo = ui.field('[data-tplbox-panel="logo"]');
    const sizeGroup = logo.querySelector('[data-phone-logo] [role="radiogroup"]')!;
    expect(sizeGroup.getAttribute("aria-label")).toBe("Logo size on phones");
    expect(sizeGroup.querySelectorAll("label").map(el => el.textContent)).toEqual(["Same", "Small", "Medium", "Large"]);
    expect(logo.textContent).toContain("Header stays on top while scrolling");
    const extras = logo.querySelector("fieldset")!;
    for (const label of ["Extras", "Tagline under the logo", "Own tagline", "Secure badge", "Badge text", "Header call button", "Disclosure link in the header"]) {
      expect(extras.textContent).toContain(label);
    }
    for (const view of [ui, editor]) {
      view.edit(toggle, true);
      view.edit(own, "A plan for you & yours");
      view.edit(key("header.secure_badge.enabled"), true);
      view.edit(key("header.secure_badge.text"), "Private & secure");
      view.edit(key("header.sticky"), true);
      view.edit(phone("s"), true);
      view.edit(key("header.cta.label"), "Call the team");
      view.edit(key("header.cta.tel"), "+12025550124");
      view.edit(key("header.cta.enabled"), true);
      view.edit(key("header.disclosure_link"), true);
    }
    const saved = validated(ui.save());
    expect(await editor.save()).toEqual(saved);
    expect(editor.draft().header).toEqual(saved.header);
    expect(editor.draft().mobile).toEqual({ logo_size: "s" });
    const page = visitor(saved);
    expect(page.querySelector(".lg-frame-tagline")?.textContent).toBe("A plan for you & yours");
    expect(page.querySelector(".lg-secure-badge-text")?.textContent).toBe("Private & secure");
    expect(page.querySelector(".lg-frame-header--sticky.lg-frame-header--logo-l")).not.toBeNull();
    expect(page.querySelector("#lg-funnel-root")?.classList.contains("lg-frame--m-logo-s")).toBe(true);
    expect(page.querySelector(".lg-frame-header-disclosure")?.textContent).toContain("Advertising Disclosure");
    expect(page.querySelector(".lg-frame-header-cta")?.getAttribute("href")).toBe("tel:+12025550124");
    expect(page.querySelector(".lg-frame-header-cta")?.textContent).toBe("Call the team");
    for (const view of [ui, editor]) view.edit(key("header.cta.href"), "/contact");
    expect(visitor(ui.save()).querySelector(".lg-frame-header-cta")?.getAttribute("href")).toBe("/contact");
    expect(await editor.save()).toEqual(ui.save());
  });

  it.each(["built-in", "saved site tagline"] as const)("explicitly hides the %s tagline, then enables the site text with no own copy", async kind => {
    const record: StoredFrameConfig = kind === "built-in" ? { template: "header-footer", header: { tagline: "Original own copy" } } : {};
    const applied = kind === "built-in" ? undefined : effectiveFrame({ header: { tagline_source: "site" } }).frame;
    const ui = widget(record, applied);
    const editor = quote(record, applied);
    expect(visitor(record, applied).querySelector(".lg-frame-tagline")?.textContent).toBe(kind === "built-in" ? "Original own copy" : siteTagline);
    for (const view of [ui, editor]) {
      expect(view.field(toggle).checked).toBe(true);
      view.edit(toggle, false);
      expect(view.field(own).disabled).toBe(true);
    }
    const off = ui.save();
    expect(off.header).toEqual({ tagline: null, tagline_source: "own" });
    expect(await editor.save()).toEqual(off);
    expect(editor.draft().header).toEqual(off.header);
    expect(visitor(off, applied).querySelector(".lg-frame-tagline")).toBeNull();
    editor.edit(toggle, true);
    expect((await editor.save())?.header).toEqual({ tagline: null, tagline_source: "site" });
    const reopened = widget(off, applied);
    const reopenedQuote = quote(off, applied);
    for (const view of [reopened, reopenedQuote]) {
      expect(view.field(toggle).checked).toBe(false);
      view.edit(toggle, true);
    }
    expect(reopened.save().header).toEqual({ tagline: null, tagline_source: "site" });
    expect(await reopenedQuote.save()).toEqual(reopened.save());
    expect(visitor(reopened.save(), applied).querySelector(".lg-frame-tagline")?.textContent).toBe(siteTagline);
  });

  it("keeps stored own text verbatim when re-enabled and switches to the site when that text is cleared", async () => {
    const record = { header: { tagline: "  My own words  " } };
    const ui = widget(record, undefined, source.html());
    const editor = quote(record);
    for (const view of [ui, editor]) {
      view.edit(toggle, false);
      view.edit(toggle, true);
      expect(view.field(own).value).toBe(record.header.tagline);
    }
    expect(ui.save().header).toEqual({ ...record.header, tagline_source: "own" });
    expect(await editor.save()).toEqual(ui.save());
    expect(visitor(ui.save()).querySelector(".lg-frame-tagline")?.textContent).toBe(record.header.tagline);
    for (const view of [ui, editor]) view.edit(own, "");
    expect(ui.save().header).toEqual({ tagline: null, tagline_source: "site" });
    expect(await editor.save()).toEqual(ui.save());
    expect(visitor(ui.save()).querySelector(".lg-frame-tagline")?.textContent).toBe(siteTagline);
  });

  it("shows inherited header values and writes only the edited badge text", async () => {
    const applied = effectiveFrame({ header: { tagline_source: "site", tagline: "Saved own text", sticky: false,
      secure_badge: { enabled: true, text: "Template badge" },
      cta: { enabled: true, label: "Call", tel: "+12025550124", href: "/help" }, disclosure_link: true },
      mobile: { logo_size: "m" } }).frame;
    const ui = widget({}, applied);
    const editor = quote({}, applied);
    for (const view of [ui, editor]) {
      expect(view.field(toggle).checked).toBe(true);
      expect(view.field(own).value).toBe("Saved own text");
      expect(view.field(phone("m")).checked).toBe(true);
      expect(view.field(key("header.cta.enabled")).checked).toBe(true);
      expect(view.field(key("header.cta.label")).value).toBe("Call");
      expect(view.field(key("header.cta.tel")).value).toBe("+12025550124");
      expect(view.field(key("header.cta.href")).value).toBe("/help");
      expect(view.field(key("header.disclosure_link")).checked).toBe(true);
      expect(view.field(key("header.secure_badge.text")).value).toBe("Template badge");
      view.edit(key("header.secure_badge.text"), "Private");
    }
    expect(ui.save()).toEqual({ template: "centered", version: 1, header: { secure_badge: { text: "Private" } } });
    expect(await editor.save()).toEqual(ui.save());
    expect(visitor(ui.save(), applied).querySelector(".lg-secure-badge-text")?.textContent).toBe("Private");
  });

  it("uses built-in header and badge defaults when the standalone widget has no quote projection", () => {
    const record = { template: "header-footer" };
    const ui = widget(record, undefined, source.html(), false);
    expect(ui.field(key("header.sticky")).checked).toBe(true);
    expect(ui.field(key("header.secure_badge.enabled")).checked).toBe(true);
    expect(ui.field(key("header.secure_badge.text")).getAttribute("placeholder"))
      .toBe(visitor(record).querySelector(".lg-secure-badge-text")?.textContent);
    expect(ui.save()).toEqual(record);
  });

  it("removes just the phone size on Same in the widget, the funnel save and the template draft", async () => {
    const record = { mobile: { logo_size: "l", hide_footer: true } } as const;
    const ui = widget(record);
    const editor = quote(record);
    for (const size of ["m", "s", "l", ""] as const) {
      for (const view of [ui, editor]) view.edit(phone(size), true);
      const expected = size ? { hide_footer: true, logo_size: size } : { hide_footer: true };
      expect(ui.save().mobile).toEqual(expected);
      expect((await editor.save())?.mobile).toEqual(expected);
      expect(editor.draft().mobile).toEqual(expected);
    }
    editor.field('[data-tab="templates"]').click();
    expect(editor.field(phone("")).checked).toBe(true);
    expect(visitor(ui.save()).querySelector("#lg-funnel-root")?.className).not.toContain("lg-frame--m-logo-");
    expect(await editor.save()).toBeUndefined();
  });

  it("says that the phone size was taken back: the size is a look, and a field that is only missing is no reset", async () => {
    const editor = quote({ mobile: { logo_size: "l", hide_footer: true } });
    editor.edit(phone(""), true);
    await editor.save();
    expect(editor.sent.at(-1)!.mobile).toEqual({ logo_size: null, hide_footer: true });
  });

  it("presses no width while a fixed one of the funnel's own is in force, so Content can be picked", async () => {
    const width = (value: string) => `${key("progress.width")}[value="${value}"]`, record = { version: 1, template: "centered", progress: { style: "bar" } } as StoredFrameConfig;
    const plain = quote(record), fixed = quote(record, undefined, undefined, ["theme-progress/look/width"]);
    const pressed = (page: ReturnType<typeof quote>) => ["content", "full"].filter(value => page.field(width(value)).checked);
    expect.soft(pressed(plain)).toHaveLength(1);
    expect.soft(pressed(fixed)).toEqual([]);
    fixed.edit(width("content"), true);
    expect.soft((await fixed.save())!.progress).toEqual({ style: "bar", width: "content" });
  });

  it("leaves an unmatched phone size visible and intact until the operator chooses a chip", async () => {
    const record = { mobile: { logo_size: "older-size" } } as unknown as StoredFrameConfig;
    const ui = widget(record);
    const editor = quote(record);
    for (const view of [ui, editor]) {
      expect(view.field("[data-phone-logo-kept]").hidden).toBe(false);
      expect(view.field("[data-phone-logo-kept]").textContent).toContain("Custom (kept)");
      expect(view.field(phone("")).checked).toBe(false);
    }
    expect(ui.save()).toEqual(record);
    expect(await editor.save()).toBeUndefined();
    for (const view of [ui, editor]) {
      view.edit(phone(""), true);
      expect(view.field("[data-phone-logo-kept]").hidden).toBe(true);
    }
    expect(validated(ui.save())).toEqual({ template: "centered", version: 1 });
    expect(await editor.save()).toEqual(ui.save());
  });

  it("removes a variant's phone override without writing the funnel or its other mobile preferences", async () => {
    const record = { mobile: { logo_size: "l" } } as const;
    const editor = quote(record, undefined, { mobile: { logo_size: "s", hide_footer: true } });
    expect(editor.field(phone("s")).checked).toBe(true);
    editor.edit(phone(""), true);
    expect(await editor.save()).toBeUndefined();
    expect(editor.variants).toEqual([{ mobile: { hide_footer: true } }]);
    editor.field('[data-tab="templates"]').click();
    expect(editor.field(phone("l")).checked).toBe(true);
  });

  it("lets the saved template supply its phone size after the funnel override is removed", async () => {
    const applied = effectiveFrame({ mobile: { logo_size: "m" } }).frame;
    const record = { mobile: { logo_size: "s" } } as const;
    const ui = widget(record, applied);
    const editor = quote(record, applied);
    for (const view of [ui, editor]) view.edit(phone(""), true);
    const saved = ui.save();
    expect(saved.mobile).toBeUndefined();
    expect(await editor.save()).toEqual(saved);
    expect(visitor(saved, applied).querySelector("#lg-funnel-root")?.className).toContain("lg-frame--m-logo-m");
    editor.field('[data-tab="templates"]').click();
    expect(editor.field(phone("m")).checked).toBe(true);
    expect(widget(saved, applied).field(phone("m")).checked).toBe(true);
    expect(quote(saved, applied).field(phone("m")).checked).toBe(true);
  });

  it("preserves a cleared call-button label as text in both save paths", async () => {
    const record = { header: { cta: { label: "Call", enabled: false } } };
    const ui = widget(record);
    const editor = quote(record);
    for (const view of [ui, editor]) view.edit(key("header.cta.label"), "");
    expect(validated(ui.save()).header?.cta).toEqual({ label: "", enabled: false });
    expect(await editor.save()).toEqual(ui.save());
    expect(editor.draft().header).toEqual(ui.save().header);
  });
});
