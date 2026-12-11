import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { validateThemeBody } from "../src/admin/leadgen/themes-handlers";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, validateFrameConfig, type StoredFrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { contrastRatioAA, resolveTokens, validateTheme, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/", import.meta.url);
function snapshotRow<T>(file: string, fallback: T): T {
  const location = new URL(file, snapshot);
  return existsSync(location) ? JSON.parse(readFileSync(location, "utf8")) : fallback;
}
// Used in clean checkouts without the external evidence directory. These are the
// same F12 and Walk-fit fields, including the original full saved palette.
const funnels = snapshotRow<{ id: number; frame_config_json: string; theme_json: string }[]>("leadgen_funnels.json", [
  {"id":42,"frame_config_json":"{\"header\":{\"logo_source\":\"site\",\"logo_size\":\"m\",\"logo_align\":\"center\"},\"template\":\"centered\",\"version\":1,\"back\":{\"style\":\"round_icon\",\"position\":\"beside_progress\"},\"progress\":{\"style\":\"dyn_counter\",\"position\":\"top\"},\"footer\":{\"enabled\":false,\"blocks\":[]}}","theme_json":"{\"theme_id\":\"thm_new-theme-3\"}"},
  {"id":12,"frame_config_json":"{}","theme_json":"{\"palette\":{\"brand_secondary\":\"success\",\"accent\":\"#fce7de\",\"success\":\"success\",\"page_background\":\"button_primary_text\",\"card_background\":\"page_background\",\"border\":\"text_muted\",\"text_primary\":\"text_primary\"},\"typography\":{\"display\":\"poppins\",\"body\":\"poppins\",\"size\":\"m\"},\"button_defaults\":{\"fill\":\"fill\"},\"version\":1}"},
]);
const saved = snapshotRow<Record<string, ThemeRecord>>("kv/lg-funnel-themes.json", {
  "thm_new-theme-3": {"id":"thm_new-theme-3","name":"Walk-fit dark","roles":{"brand_primary":"#A00101","accent":"#389150","page_bg":"#1C1F2F","card":"#383A4B","text":"#FFFFFF","success":"#389150","error":"#BB2931"},"typography":{"headline_font":"Inter","body_font":"Inter","base_px":16,"headline_px":32,"headline_weight":700},"controls":{"field_height":"large","button_size":"l","corners":"rounded"},"extra_roles":{"brand_secondary":"#383A4B","surface_wash":"#2E3644","border":"#2E3644","text_muted":"#8696A6","button_primary_bg":"#A00101","button_primary_text":"#FFFFFF"},"button_style":{"fill":"fill","layout":"list"},"dyn":{"motion":{"speed":"quick","enter":"fade_up","screen":"fade","selected":"filled","reduce":true},"popups":{"shape":"sheet_card","corner":"large","shadow":"soft","backdrop":60,"toast_seconds":4},"visuals":{"line":"success","fill":"primary-wash","good":"success","mid":"accent","bad":"error","labels":"text","track":"border","highlight":"accent"},"checkout":{"plans":"list","selected":"outline","badge":"success","crossed":"strike_muted","crossed_colour":"error"}}},
});
const walkFit = funnels.find(row => Number(row.id) === 42)!;
const dark = saved[JSON.parse(walkFit.theme_json).theme_id]!;
const corners = "part-defaults/buttons/corners";
const socials = "theme-frame/footer/social-links-block-uses";
const preference = "theme-colours/readable/warn-me-while-i-pick-a-colour-same-check-as-the-publish-chec";
const suggestion = "theme-colours/readable/brand-as-link-text-is-hard-to-read-on-the-page-suggested-ff6";
type Owner = "frame" | "theme" | "funnel-theme";
interface Inspector {
  populate(entry: string, record: object, target: { owner: string }): void;
  records(name: string, provider: { label: string; read(): object; write(record: object, paths: string[]): void }): void;
  collect<T>(record: T): { changed: boolean; record: T };
  changes(): { path: string }[];
  collectOwners(): unknown[];
  saveOwners(): Promise<{ failed: unknown[] }>;
}

const scripts = new Map<Owner, Script>();
beforeAll(() => {
  for (const owner of ["theme", "funnel-theme"] as const) scripts.set(owner, new Script(themeScreenClientScript(owner)));
  Object.defineProperty(MiniNode.prototype, "dispatchEvent", {
    configurable: true,
    value(this: MiniNode, event: Event) { return !this.fire(event.type).defaultPrevented; },
  });
});
afterAll(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(MiniNode.prototype, "dispatchEvent"); });

function editor(entry: string, owner: Owner, storage = new Map<string, string>()) {
  const html = renderInspectorV2({ live: true, sectionPublicId: null, quoteId: 17 }, { entries: [entry] });
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  const window = { location: { hash: "", search: "" }, addEventListener() {}, setTimeout, clearTimeout,
    localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
  };
  scripts.get(owner === "frame" ? "funnel-theme" : owner)!.runInNewContext({ document, window, Event, FormData, setTimeout, clearTimeout, URLSearchParams });
  const client = (window as typeof window & { __LG_INSPECTOR__: Inspector }).__LG_INSPECTOR__;
  const field = (id: string) => document.querySelector('[data-insp-control="' + id + '"]')!;
  return { client, field, document, open: (record: object) => client.populate(entry, record, { owner }),
    press(id: string, label: string) {
      const button = field(id).querySelectorAll("button").find(b => b.textContent === label);
      expect(button, label).toBeDefined();
      expect(button!.disabled, label).toBe(false);
      button!.click();
    },
    untouched<T extends object>(record: T) {
      const before = JSON.stringify(record);
      expect(client.collect(record).changed).toBe(false);
      expect(JSON.stringify(client.collect(record).record)).toBe(before);
      expect(client.collectOwners()).toEqual([]);
      expect(client.changes()).toEqual([]);
    },
  };
}

it("saved button corners round-trip the selected step and only change buttons in the dynamic stylesheet", () => {
  expect(dark.dyn?.button_defaults).toBeUndefined();
  const ui = editor("part-defaults", "theme");
  ui.open(dark); ui.untouched(dark);
  ui.press(corners, "Pill");
  const record = { ...dark, dyn: { ...dark.dyn, button_defaults: { radius: "full" } } };
  expect(ui.client.collect(dark)).toEqual({ changed: true, record });
  expect(ui.client.changes().map(c => c.path)).toEqual(["dyn.button_defaults.radius"]);
  const reload = editor("part-defaults", "theme");
  reload.open(record);
  expect(reload.field(corners).querySelector('[aria-pressed="true"]')?.textContent).toBe("Pill");
  reload.untouched(record);
  expect(validateThemeBody({ dyn: { button_defaults: { radius: "full" } } }, dark).errors).toEqual({});
  expect(validateThemeBody({ dyn: { button_defaults: { radius: "2em" } } }, dark).errors).toHaveProperty(["dyn.button_defaults.radius"]);
  expect(dynThemeCss(record)).toContain("border-radius:var(--lg-radius-full)");
  expect(dynThemeCss(dark)).not.toContain("border-radius:var(--lg-radius-full)");
});

it("answer messages stay for the saved whole seconds, absent by default, validated and projected for the toast timer", () => {
  const staysFor = "part-defaults/short-messages/stays-for";
  expect(dark.dyn?.answer_messages).toBeUndefined();
  const ui = editor("part-defaults", "theme");
  ui.open(dark); ui.untouched(dark);
  const input = ui.field(staysFor).querySelector("input")!;
  expect(input.value).toBe("");
  input.value = "7"; input.fire("input");
  const record = { ...dark, dyn: { ...dark.dyn, answer_messages: { seconds: 7 } } };
  expect(ui.client.collect(dark)).toEqual({ changed: true, record });
  expect(ui.client.changes().map(c => c.path)).toEqual(["dyn.answer_messages.seconds"]);
  const reload = editor("part-defaults", "theme");
  reload.open(record);
  expect(reload.field(staysFor).querySelector("input")!.value).toBe("7");
  reload.untouched(record);
  // The pop-up toast timer (dyn.popups.toast_seconds = 4 on Walk-fit) is a different setting and stays untouched.
  expect((record.dyn as Record<string, unknown>).popups).toEqual((dark.dyn as Record<string, unknown>).popups);
  expect(validateThemeBody({ dyn: { answer_messages: { seconds: 7 } } }, dark).errors).toEqual({});
  for (const seconds of [1, 11, 2.5, "7"]) {
    expect(validateThemeBody({ dyn: { answer_messages: { seconds } } }, dark).errors, String(seconds)).toHaveProperty(["dyn.answer_messages.seconds"]);
  }
  expect(validateThemeBody({ dyn: { answer_messages: { delay: 7 } } }, dark).errors).toHaveProperty(["dyn.answer_messages.delay"]);
  expect(dynThemeCss(record)).toContain("--lg-dyn-answer-message-seconds:7");
  expect(dynThemeCss(dark)).not.toContain("--lg-dyn-answer-message-seconds");
});

it("inline button corners keep their own existing path and use its resolved scale", () => {
  const row = funnels.map(funnel => JSON.parse(funnel.theme_json || "null")).find(theme => theme && !theme.theme_id && theme.version === 1);
  expect(row).toBeTruthy();
  const record = { ...row, button_defaults: { ...row.button_defaults, radius: "sm" } };
  const ui = editor("part-defaults", "funnel-theme");
  ui.open(record); ui.untouched(record);
  expect(ui.field(corners).querySelector('[aria-pressed="true"]')?.textContent).toBe("Small");
  ui.press(corners, "Extra large");
  const edited = ui.client.collect(record).record;
  expect(edited).toEqual({ ...record, button_defaults: { ...record.button_defaults, radius: "xl" } });
  expect(validateTheme(edited).problems.filter(p => p.severity === "error")).toEqual([]);
  const { design } = resolveTokens(getFunnelDesign(), edited);
  expect(design.primaryButton.borderRadius).toBe(design.radius.xl);
});

it("selects a social block without touching the neighbouring blocks or its existing manual links", () => {
  const base: StoredFrameConfig = JSON.parse(walkFit.frame_config_json);
  const block = { type: "socials" as const, align: "center" as const, socials: [{ platform: "Facebook", url: "https://example.com/funnel" }] };
  const record = { ...base, footer: { ...base.footer, blocks: [{ type: "divider" as const }, block] } };
  const ui = editor("theme-frame", "frame");
  ui.open(record);
  ui.document.querySelectorAll('[data-footer-block-row] [data-frame-select-row]')[1]!.click();
  expect(ui.field(socials).querySelector('[aria-pressed="true"]')?.textContent).toBe("Different links for this funnel");
  ui.untouched(record);
  ui.press(socials, "Site social links (from Site settings)");
  const edited = ui.client.collect(record).record;
  expect(edited).toEqual({ ...record, footer: { ...record.footer, blocks: [record.footer.blocks[0], { ...block, socials_source: "site" }] } });
  expect(validateFrameConfig(edited).problems.filter(p => p.severity === "error")).toEqual([]);
  expect(effectiveFrame(edited).frame.footer.blocks?.[1]?.socials_source).toBe("site");
  const invalid = { ...record, footer: { blocks: [{ ...block, socials_source: "other" }] } };
  expect(validateFrameConfig(invalid).problems.some(p => p.severity === "error" && p.path.endsWith(".socials_source"))).toBe(true);
});

it("updates the live contrast warning on the palette tab while the operator edits", () => {
  const storage = new Map<string, string>();
  const ui = editor("theme-colours", "theme", storage);
  ui.open(dark);
  const output = ui.document.querySelector('[data-insp-tab="Main"]')!.querySelector('output[role="status"]');
  expect(output?.textContent).toContain("Brand as link text");
  ui.press(suggestion, "Use it");
  expect(output!.textContent).not.toContain("Brand as link text");
  expect([...storage]).toEqual([]);
});

it("shows the saved warning preference and changes only that preference", () => {
  const storage = new Map([["lg-theme.warn-readability", "off"]]);
  const ui = editor("theme-colours", "theme", storage);
  ui.open(dark); ui.untouched(dark);
  const toggle = ui.field(preference).querySelector("[data-insp-input]")!;
  expect(toggle.disabled).toBe(false);
  expect(toggle.checked).toBe(false);
  toggle.checked = true; toggle.fire("change");
  expect([...storage]).toEqual([["lg-theme.warn-readability", "on"]]);
  ui.untouched(dark);
  const reload = editor("theme-colours", "theme", storage);
  reload.open(dark);
  expect(reload.field(preference).querySelector("[data-insp-input]")!.checked).toBe(true);
});

it("uses the readable link suggestion on the actual dark Walk-fit palette, leaving its brand and button alone", () => {
  const ui = editor("theme-colours", "theme");
  ui.open(dark); ui.untouched(dark);
  ui.press(suggestion, "Use it for links only");
  const result = ui.client.collect(dark);
  expect(result.changed).toBe(true);
  const colour = result.record.dyn?.links?.colour;
  expect(colour).toMatch(/^#[0-9a-f]{6}$/i);
  expect(contrastRatioAA(String(colour), dark.roles.page_bg)?.passes).toBe(true);
  expect(ui.client.changes().map(c => c.path)).toEqual(["dyn.links.colour"]);
  expect(result.record).toEqual({ ...dark, dyn: { ...dark.dyn, links: { colour } } });
  expect(validateThemeBody(result.record).errors).toEqual({});
  expect(dynThemeCss(result.record)).toContain("{color:" + colour + "}");
});

it("applies Use it to the brand role without changing the Walk-fit button background", () => {
  const ui = editor("theme-colours", "theme");
  ui.open(dark);
  ui.press(suggestion, "Use it");
  const result = ui.client.collect(dark);
  const brand = result.record.roles.brand_primary;
  expect(brand).not.toBe(dark.roles.brand_primary);
  expect(contrastRatioAA(brand, dark.roles.page_bg)?.passes).toBe(true);
  expect(result.record).toEqual({ ...dark, roles: { ...dark.roles, brand_primary: brand } });
  expect(ui.client.changes().map(change => change.path)).toEqual(["roles.brand_primary"]);
});

it("ignores only this funnel and colour pair across reload with zero theme writes", () => {
  const storage = new Map<string, string>();
  const ui = editor("theme-colours", "theme", storage);
  ui.open(dark);
  ui.press(suggestion, "Ignore for this funnel");
  expect(ui.field(suggestion).hidden).toBe(true);
  expect([...storage.values()]).toEqual([(dark.roles.brand_primary + "/" + dark.roles.page_bg).toLowerCase()]);
  ui.untouched(dark);
  const reload = editor("theme-colours", "theme", storage);
  reload.open(dark);
  expect(reload.field(suggestion).hidden).toBe(true);
  reload.open({ ...dark, roles: { ...dark.roles, brand_primary: "#222222" } });
  expect(reload.field(suggestion).hidden).toBe(false);
});

it("stores No logo and its independent accessibility copy without losing the media choice or the rest of the header", () => {
  const base: StoredFrameConfig = JSON.parse(walkFit.frame_config_json);
  const record = { ...base, header: { ...base.header, enabled: true, logo_source: "manual" as const, logo_media_id: "logos/walk-fit.png", brand_name: "Walk-fit" } };
  const ui = editor("theme-header", "frame");
  const source = "theme-header/header/logo", alt = "theme-header/header/logo-description-for-screen-readers";
  ui.open(record); ui.untouched(record);
  expect(ui.field(source).querySelector('[aria-pressed="true"]')?.textContent).toBe("Another image from the Media library");
  ui.press(source, "No logo");
  const noLogo = ui.client.collect(record).record;
  expect(noLogo).toEqual({ ...record, header: { ...record.header, logo_source: "none" } });
  const render = (value: StoredFrameConfig) => renderQuoteFrame({
    effectiveTokens: resolveTokens(getFunnelDesign()), frame: effectiveFrame(value).frame,
    sectionCount: 1, sectionsHtml: "", bannersMountHtml: "", adminPreview: true,
    root: { funnelId: "lgf_walk", funnelVariantId: "lgn_walk", quoteId: "lgq_walk", contentVersion: 1 },
  });
  const absent = miniDocument(render(noLogo)).querySelector(".lg-frame-header")!;
  expect(absent.querySelector("img")).toBeNull(); expect(absent.textContent).toContain("Walk-fit");
  const next = editor("theme-header", "frame"); next.open(record);
  const input = next.field(alt).querySelector("input")!; input.value = "Walk-fit home"; input.fire("input");
  const labelled = next.client.collect(record).record;
  expect(labelled).toEqual({ ...record, header: { ...record.header, logo_alt: "Walk-fit home" } });
  expect(miniDocument(render(labelled)).querySelector(".lg-frame-header img")?.getAttribute("alt")).toBe("Walk-fit home");
  expect(validateFrameConfig(labelled).problems.filter(issue=>issue.severity==="error")).toEqual([]);
  expect(validateFrameConfig({ ...base, header: { logo_alt: 1 } }).problems.some(issue=>issue.severity==="error")).toBe(true);
});

it("edits only the selected footer logo destination and renders a safe link without changing its picture", () => {
  const base: StoredFrameConfig = JSON.parse(walkFit.frame_config_json);
  const block = { type: "logo" as const, logo_source: "manual" as const, logo_url: "/media/logos/walk-fit.png", logo_alt: "Brand" };
  const record = { ...base, footer: { ...base.footer, enabled: true, blocks: [{ type: "divider" as const }, block] } };
  const ui = editor("theme-frame", "frame");
  ui.open(record); ui.untouched(record);
  ui.document.querySelectorAll('[data-footer-block-row] [data-frame-select-row]')[1]!.click();
  const input = ui.field("theme-frame/footer/selected-block-logo/link").querySelector("input")!;
  input.value = "/home"; input.fire("input");
  const edited = ui.client.collect(record).record;
  expect(edited).toEqual({ ...record, footer: { ...record.footer, blocks: [record.footer.blocks[0], { ...block, logo_href: "/home" }] } });
  expect(validateFrameConfig(edited).problems.filter(issue=>issue.severity==="error")).toEqual([]);
  const html = renderQuoteFrame({ effectiveTokens: resolveTokens(getFunnelDesign()), frame: effectiveFrame(edited).frame,
    sectionCount: 1, sectionsHtml: "", bannersMountHtml: "", root: { funnelId: "lgf_walk", funnelVariantId: "lgn_walk", quoteId: "lgq_walk", contentVersion: 1 } });
  expect(miniDocument(html).querySelector('.lg-frame-footer2-logo a[href="/home"] img')?.getAttribute("alt")).toBe("Brand");
  expect(validateFrameConfig({ footer: { blocks: [{ ...block, logo_href: "bad url" }] } }).problems.some(issue=>issue.severity==="error")).toBe(true);
});

it("shows Edit row on every footer row as soon as the frame opens, before any click into the list (A3)", () => {
  const base: StoredFrameConfig = JSON.parse(walkFit.frame_config_json);
  const record = { ...base, footer: { ...base.footer, enabled: true, blocks: [{ type: "divider" as const }, { type: "logo" as const, logo_source: "site" as const }] } };
  const ui = editor("theme-frame", "frame");
  ui.open(record);
  const rows = ui.document.querySelectorAll("[data-footer-block-row]");
  expect(rows).toHaveLength(2);
  for (const row of rows) expect(row.querySelector("[data-frame-select-row]")?.textContent).toBe("Edit row");
  ui.untouched(record);
});
