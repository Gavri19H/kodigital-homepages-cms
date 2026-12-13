// Gap-fix task G, row 3 (funnel-cms-plan/lanes/B/gap-fix-plan.md §3): the
// Theme manager's Type tab gains "Headline size (px)" and "Headline weight",
// PICKED from closed lists. A theme record carrying them paints the question
// headline at exactly that size and weight (the walk's 26 px / 800). Records
// without them resolve byte-identically.

import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import {
  readRecordHeadlineType,
  resolveTokens,
  THEME_HEADLINE_PX_OPTIONS,
  THEME_HEADLINE_WEIGHTS,
  type ThemeRecord,
} from "../src/public/leadgen/designs/theme";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import { createDb, env as sqliteEnv, hasSqlite } from "./helpers/x06-a2-sqlite";
import admin from "../src/admin/router";

const RECORD: ThemeRecord = {
  id: "thm_gapg_walk",
  name: "Walk",
  roles: {
    brand_primary: "#0F1F3D",
    accent: "#369FFF",
    page_bg: "#EDF4FB",
    card: "#FFFFFF",
    text: "#0F1F3D",
    success: "#4ADE80",
    error: "#E8604A",
  },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "large", button_size: "l", corners: "rounded" },
};

function withType(extra: Record<string, unknown>): ThemeRecord {
  return { ...RECORD, typography: { ...RECORD.typography, ...extra } as ThemeRecord["typography"] };
}

function design(record: ThemeRecord) {
  return resolveTokens(getFunnelDesign(), null, null, record).design;
}

describe("row 3 - the record's headline size and weight reach the painted headline", () => {
  it("26 px / Extra bold: both headline size tokens become 26px and the weight 800", () => {
    const d = design(withType({ headline_px: 26, headline_weight: 800 }));
    expect(d.headline.fontSizeDesktop).toBe("26px");
    expect(d.headline.fontSizeMobile).toBe("26px");
    expect(d.headline.fontWeight).toBe("800");
  });

  it("the picked size wins over the display ramp (applied last)", () => {
    const d = design(withType({ display_size: "xl", headline_px: 26 }));
    expect(d.headline.fontSizeDesktop).toBe("26px");
  });

  it("the stylesheet paints it on .lg-headline, desktop and phone", () => {
    const scope = '[data-funnel-design="default-funnel"]';
    const css = funnelChromeCss(design(withType({ headline_px: 26, headline_weight: 800 })), scope, { frameRegions: true });
    expect(css).toContain(`${scope} .lg-headline{`);
    const desktop = css.slice(css.indexOf(`${scope} .lg-headline{`));
    expect(desktop.slice(0, desktop.indexOf("}"))).toContain("font-size:26px;font-weight:800");
    expect(css).toContain(`${scope} .lg-headline{font-size:26px}`);
  });

  it("a record without the two fields resolves exactly as before (byte-identical stylesheet)", () => {
    const scope = '[data-funnel-design="default-funnel"]';
    const before = funnelChromeCss(design(RECORD), scope, { frameRegions: true });
    const weightOnlyOff = funnelChromeCss(design(withType({ headline_px: undefined })), scope, { frameRegions: true });
    expect(weightOnlyOff).toBe(before);
  });

  it("off-list values in a hand-edited record are ignored (defense in depth)", () => {
    const plain = design(RECORD);
    const odd = design(withType({ headline_px: 27, headline_weight: 850 }));
    expect(odd.headline.fontSizeDesktop).toBe(plain.headline.fontSizeDesktop);
    expect(odd.headline.fontWeight).toBe(plain.headline.fontWeight);
  });
});

describe("row 3 - write-time reading for the theme save handler", () => {
  it("accepts picks, treats null as Theme default, refuses anything off the lists in operator words", () => {
    expect(readRecordHeadlineType({ headline_px: 26, headline_weight: 800 })).toEqual({
      value: { headline_px: 26, headline_weight: 800 },
      errors: {},
    });
    expect(readRecordHeadlineType({ headline_px: null, headline_weight: null })).toEqual({ value: {}, errors: {} });
    const bad = readRecordHeadlineType({ headline_px: 27, headline_weight: "800" });
    expect(bad.value).toEqual({});
    expect(bad.errors["typography.headline_px"]).toContain("26 px");
    expect(bad.errors["typography.headline_weight"]).toContain("Extra bold");
  });

  it("the pick lists are closed and contain the walk's values", () => {
    expect(THEME_HEADLINE_PX_OPTIONS).toContain(26);
    expect(THEME_HEADLINE_WEIGHTS).toEqual([400, 500, 600, 700, 800]);
  });
});

describe("row 3 - the Type tab offers the two pickers and saves numbers", () => {
  it("the manager script sends a NUMBER for a pick and null for Theme default", () => {
    const sent: unknown[] = [];
    const listeners: Record<string, (ev?: unknown) => void> = {};
    const select = (id: string, field: string) => ({
      id,
      value: "",
      getAttribute: (n: string) => (n === "data-theme-id" ? "thm_gapg_walk" : n === "data-tm-headline-field" ? field : null),
      addEventListener: (kind: string, fn: () => void) => { listeners[`${id}:${kind}`] = fn; },
    });
    const px = select("tm-headline-px", "headline_px");
    const weight = select("tm-headline-weight", "headline_weight");
    const inert = { addEventListener() {}, getAttribute: () => null, setAttribute() {}, style: {}, value: "", textContent: "" };
    const document = {
      getElementById: (id: string) => (id === "tm-headline-px" ? px : id === "tm-headline-weight" ? weight : null),
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener() {},
      createElement: () => inert,
      body: inert,
      readyState: "complete",
    };
    const fetchShim = (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body));
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    };
    runInNewContext(THEME_MGR_SCRIPT, {
      document,
      window: { location: { reload() {}, href: "", search: "" }, addEventListener() {}, setTimeout() {}, history: {} },
      fetch: fetchShim,
      JSON, Object, String, Number, Promise, encodeURIComponent,
    });
    px.value = "26";
    listeners["tm-headline-px:change"]!();
    weight.value = "";
    listeners["tm-headline-weight:change"]!();
    expect(sent).toEqual([{ typography: { headline_px: 26 } }, { typography: { headline_weight: null } }]);
  });

  it.skipIf(!hasSqlite)("the Type tab renders both pickers with the stored value selected", async () => {
    const sdb = createDb();
    const store = new Map<string, string>([["lg-funnel-themes", JSON.stringify({ thm_gapg_walk: withType({ headline_px: 26, headline_weight: 800 }) })]]);
    const kv = {
      async get(k: string) { return store.get(k) ?? null; },
      async put(k: string, v: string) { store.set(k, v); },
      async delete(k: string) { store.delete(k); },
      async list() { return { keys: [], list_complete: true, cursor: "" }; },
    } as unknown as KVNamespace;
    const res = await admin.request("/admin/leadgen/themes?inspector=1&theme=thm_gapg_walk", { method: "GET" }, { ...sqliteEnv(sdb), CACHE: kv });
    expect(res.status).toBe(200);
    const html = await res.text();
    const typePanel = html.slice(html.indexOf('id="tm-panel-type"'), html.indexOf('id="tm-panel-shapes"'));
    expect(typePanel).toContain("Headline size (px)");
    expect(typePanel).toContain("Headline weight");
    expect(typePanel).toContain('data-tm-headline-field="headline_px"');
    expect(typePanel).toContain('<option value="26" selected>26 px</option>');
    expect(typePanel).toContain('<option value="800" selected>Extra bold</option>');
    expect(typePanel).toContain('<option value="">Theme default</option>');
    sdb.close();
  });
});
