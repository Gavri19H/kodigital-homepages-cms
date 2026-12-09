import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished } from "vitest";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { WIDGET_ID } from "../src/admin/leadgen/inspector/widgets/font";
import admin from "../src/admin/router";
import {
  THEME_FONT_IDS, THEME_RECORD_FONT_NAMES, validateTheme, type ThemeJson, type ThemeRecord,
} from "../src/public/leadgen/designs/theme";
import liveFunnels from "./fixtures/fbc-8a-live-themes.json";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, hasSqlite } from "./helpers/x06-a2-sqlite";

const font = inspectorWidgets().find(def => def.id === WIDGET_ID)!;
const anchor = "theme-fonts/fonts/heading-font";
const headingId = "theme-fonts/fonts/all-heading-fonts";
const bodyId = "theme-fonts/fonts/body-font";
const covers = [anchor, headingId, bodyId];
type RecordKind = "inline" | "theme-record";
interface Widget {
  mount(slot: MiniNode, ctx: object): void;
  populate(record: unknown, slot: MiniNode, ctx: object): void;
  collect(scratch: unknown, slot: MiniNode, ctx: object): void;
}

function mountFonts(kind: RecordKind, record: unknown, withCoveredFields = false) {
  if (font.source.kind !== "script") throw new Error("Expected the font widget script");
  const rows = withCoveredFields ? [headingId, bodyId].map(id =>
    `<div data-insp-control="${id}" data-insp-covered-by="${anchor}"><select data-insp-input></select></div>`).join("") : "";
  const document = miniDocument(`<div data-insp-control="${anchor}"><div data-insp-widget-slot="font">${font.source.html()}</div></div>${rows}`);
  const slot = document.querySelector('[data-insp-widget-slot="font"]')!;
  const covered = Object.fromEntries(document.querySelectorAll("[data-insp-covered-by]").map(row =>
    [row.getAttribute("data-insp-control")!, row]));
  const heading = covered[headingId]?.querySelector("select") ?? slot.querySelector('[data-font-field="heading"]')!;
  const body = covered[bodyId]?.querySelector("select") ?? slot.querySelector('[data-font-field="body"]')!;
  const pictures = slot.querySelectorAll("[data-font-picture]");
  const picture = (name: string) => pictures.find(button => button.getAttribute("data-font-picture") === name)!;
  // mini-dom supplies bubbling via fire(). The picture's change event must reach the anchor.
  Object.assign(heading, { dispatchEvent: (event: Event) => {
    expect(event.bubbles).toBe(true);
    return !heading.fire(event.type).defaultPrevented;
  } });
  let widget!: Widget;
  runInNewContext(font.source.script, { document, Event, window: { __LG_INSPECTOR__: {
    widget(id: string, impl: Widget) { expect(id).toBe("font"); widget = impl; },
  } } });
  const ctx = { owner: "part", quoteId: 12, live: true, controlId: anchor, config: { record: kind },
    ...(withCoveredFields && { covered }) };
  let state = load(record, ctx);
  for (const event of ["input", "change"]) {
    document.addEventListener(event, ({ target }) => {
      const field = target.closest("[data-insp-control]")!;
      touch(state, field.getAttribute("data-insp-covered-by") ?? field.getAttribute("data-insp-control")!);
    });
  }
  widget.mount(slot, ctx);
  widget.populate(record, slot, ctx);

  function read<T>(scratch: T): T {
    widget.collect(scratch, slot, ctx);
    return scratch;
  }
  function bound() {
    return collect(state, { [anchor]: { kind: "widget", widget: WIDGET_ID, covers, owns: font.owns } },
      () => undefined, (_id, scratch) => read(scratch));
  }
  function populate(next: unknown) {
    state = load(next, ctx);
    widget.populate(next, slot, ctx);
  }
  return { slot, heading, body, pictures, picture, read, bound, populate, touched: () => state.touched.size };
}

function pick(select: MiniNode, value: string, event = "change") {
  select.value = value;
  expect(select.value).toBe(value);
  select.fire(event);
}

function selected(select: MiniNode) {
  return select.querySelectorAll("option").find(option => option.value === select.value);
}

// W0/live-copy/leadgen_funnels.json, row 13. The checked-in fixture supplies the other six.
const liveThemes = liveFunnels.flatMap(row => row.theme_json === null ? [] : [{ id: row.id, json: row.theme_json }]);
liveThemes.push({ id: 13, json: '{"palette":{"brand_primary":"border","brand_secondary":"success","accent":"#fce7de","success":"success",'
  + '"page_background":"button_primary_text","card_background":"page_background","border":"text_muted","text_primary":"text_primary"},'
  + '"typography":{"display":"poppins","body":"poppins","size":"l"},"button_defaults":{"fill":"fill"},"version":1}' });

describe("theme font widget", () => {
  it("owns four font leaves and offers the catalogue pictures and the two format-specific lists", () => {
    expect(font).toMatchObject({ id: "font", lane: "8b", source: { kind: "script" }, owns: [
      "typography.headline_font", "typography.body_font", "typography.display", "typography.body",
    ] });
    for (const kind of ["theme-record", "inline"] as const) {
      const ui = mountFonts(kind, {});
      expect(ui.slot.querySelector('[role="group"]')!.getAttribute("aria-label")).toBe("Heading font");
      expect(ui.pictures.map(button => button.getAttribute("data-font-picture"))).toEqual(["Roboto", "Poppins", "Inter", "Space Grotesk"]);
      expect(ui.heading.closest("label")!.querySelector(".form-label")!.textContent).toBe("All heading fonts");
      expect(ui.body.closest("label")!.querySelector(".form-label")!.textContent).toBe("Body font");
      const choices = kind === "theme-record" ? THEME_RECORD_FONT_NAMES : THEME_FONT_IDS;
      for (const select of [ui.heading, ui.body]) {
        expect(select.querySelectorAll("option").map(option => option.value).sort()).toEqual([...choices].sort());
      }
      expect(ui.picture("Inter").disabled).toBe(kind === "inline");
    }
  });

  it.each(liveThemes)("keeps F$id byte-identical on populate and untouched collect", ({ json }) => {
    const record = JSON.parse(json) as ThemeJson;
    const ui = mountFonts("inline", record);
    expect(ui.heading.value).toBe(record.typography?.display ?? "");
    expect(ui.body.value).toBe(record.typography?.body ?? "");
    expect(ui.picture("Poppins").getAttribute("aria-pressed")).toBe(String(record.typography?.display === "poppins"));
    expect(ui.touched()).toBe(0);
    expect(JSON.stringify(record)).toBe(json);
    expect(JSON.stringify(ui.read(structuredClone(record)))).toBe(json);
    expect(ui.read({})).toEqual({});
    const result = ui.bound();
    expect(result).toMatchObject({ paths: [], changed: false });
    expect(JSON.stringify(result.record)).toBe(json);
    expect(validateTheme(result.record).theme).toEqual(record);
  });

  it("keeps off-picture selections, synchronizes both heading controls, and collects reversible picks independently", () => {
    const record = { typography: { display: "playfair", body: "sora", size: "m" } };
    const ui = mountFonts("inline", record);
    expect(selected(ui.heading)?.textContent).toBe("Playfair Display");
    expect(selected(ui.body)?.textContent).toBe("Sora");
    expect(ui.pictures.every(button => button.getAttribute("aria-pressed") === "false")).toBe(true);

    ui.picture("Space Grotesk").querySelector("[data-insp-drawing]")!.click();
    expect(ui.heading.value).toBe("space_grotesk");
    expect(ui.picture("Space Grotesk").getAttribute("aria-pressed")).toBe("true");
    expect(ui.body.value).toBe("sora");
    expect(ui.read({})).toEqual({ typography: { display: "space_grotesk" } });
    expect(ui.bound().paths).toEqual(["typography.display"]);
    pick(ui.body, "space_grotesk", "input");
    const both = ui.bound();
    expect(both.paths).toEqual(["typography.body", "typography.display"]);
    expect(validateTheme(both.record).theme).toEqual({ typography: { display: "space_grotesk", body: "space_grotesk", size: "m" } });

    pick(ui.heading, "playfair");
    expect(ui.picture("Space Grotesk").getAttribute("aria-pressed")).toBe("false");
    expect(ui.read({})).toEqual({ typography: { body: "space_grotesk" } });
    pick(ui.body, "sora");
    expect(ui.read({})).toEqual({});
    expect(ui.bound()).toEqual({ record, paths: [], changed: false });
  });

  it("can restore a font after a save rebases the scratch without remounting the controls", () => {
    const record = { typography: { display: "playfair", body: "manrope" } };
    const ui = mountFonts("inline", record);
    pick(ui.body, "roboto");
    const saved = ui.read(structuredClone(record));
    expect(saved.typography.body).toBe("roboto");
    saved.typography.display = "poppins";

    pick(ui.body, "manrope");
    expect(validateTheme(ui.read(saved)).theme).toEqual({ typography: { display: "poppins", body: "manrope" } });
  });

  it("adds only the touched inline field when typography is absent", () => {
    const record = { palette: {} };
    const ui = mountFonts("inline", record);
    ui.picture("Inter").click();
    expect(ui.touched()).toBe(0);
    ui.heading.value = "roboto"; // A programmatic change is not an operator pick.
    pick(ui.body, "dm_sans");
    const result = ui.bound();
    expect(result.paths).toEqual(["typography.body"]);
    expect(validateTheme(result.record).theme).toEqual({ palette: {}, typography: { body: "dm_sans" } });
    expect(record).toEqual({ palette: {} });
  });

  it.each(["inline", "theme-record"] as const)("keeps unmatched %s values until their own field is replaced", kind => {
    const [headingKey, bodyKey, newBody] = kind === "inline"
      ? ["display", "body", "lexend"] as const : ["headline_font", "body_font", "Lexend"] as const;
    const typography = { [headingKey]: "Old heading", [bodyKey]: "Old body" };
    const record = { typography };
    const before = JSON.stringify(record);
    const ui = mountFonts(kind, record);
    for (const [select, value] of [[ui.heading, "Old heading"], [ui.body, "Old body"]] as const) {
      const kept = selected(select)!;
      expect(kept.textContent).toBe("Custom (kept)");
      expect(kept.disabled).toBe(true);
      expect(kept.getAttribute("title")).toBe(value);
    }
    expect(JSON.stringify(ui.read(structuredClone(record)))).toBe(before);
    pick(ui.body, newBody);
    expect(ui.body.querySelector("[data-insp-custom-kept]")).toBeNull();
    expect(selected(ui.heading)?.textContent).toBe("Custom (kept)");
    expect(ui.bound().record).toEqual({ typography: { ...typography, [bodyKey]: newBody } });
    expect(ui.read({})).toEqual({ typography: { [bodyKey]: newBody } });

    ui.populate({ typography: { [headingKey]: newBody } });
    expect(selected(ui.heading)?.textContent).toBe("Lexend");
    expect(ui.body.value).toBe("");
    expect(ui.slot.querySelector("[data-insp-custom-kept]")).toBeNull();
    expect(ui.read({})).toEqual({});
  });
});

// The Navy seed and in-process POST/PATCH/GET flow of leadgen-v31-themes.test.ts.
const navy = {
  name: "Navy",
  roles: { brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
} satisfies Omit<ThemeRecord, "id">;

it.skipIf(!hasSqlite)("round-trips the saved record and persists each single-font PATCH through updateThemeHandler", async () => {
  const db = createDb();
  onTestFinished(() => db.close());
  const bindings = { ...env(db), CACHE: makeKvStub().kv };
  async function request(method: string, suffix: string, body?: unknown) {
    const res = await admin.request("/api/admin/leadgen/themes" + suffix, {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }, bindings);
    const reply = await res.json() as { item: ThemeRecord };
    expect(res.status, JSON.stringify(reply)).toBe(method === "POST" ? 201 : 200);
    return reply.item;
  }
  const seed = await request("POST", "", navy);
  const path = "/" + seed.id;
  const json = JSON.stringify(seed);
  const ui = mountFonts("theme-record", seed, true);
  expect(ui.slot.querySelector("select")).toBeNull();
  expect(selected(ui.heading)?.textContent).toBe("Newsreader");
  expect(selected(ui.body)?.textContent).toBe("Inter");
  expect(ui.touched()).toBe(0);
  expect(JSON.stringify(ui.read(structuredClone(seed)))).toBe(json);
  expect(JSON.stringify(ui.bound().record)).toBe(json);
  expect(ui.read({})).toEqual({});

  pick(ui.body, "Work Sans");
  const bodyPatch = ui.read({});
  expect(bodyPatch).toEqual({ typography: { body_font: "Work Sans" } });
  expect(ui.bound().paths).toEqual(["typography.body_font"]);
  await request("PATCH", path, bodyPatch);
  const saved = await request("GET", path);
  expect(saved).toEqual({ ...seed, typography: { ...seed.typography, body_font: "Work Sans" } });

  ui.populate(saved);
  expect(ui.heading.value).toBe("Newsreader");
  expect(ui.body.value).toBe("Work Sans");
  ui.picture("Inter").click();
  const headingPatch = ui.read({});
  expect(headingPatch).toEqual({ typography: { headline_font: "Inter" } });
  expect(ui.bound().paths).toEqual(["typography.headline_font"]);
  await request("PATCH", path, headingPatch);
  expect(await request("GET", path)).toEqual({ ...saved, typography: { ...saved.typography, headline_font: "Inter" } });
  expect(JSON.stringify(seed)).toBe(json);
});
