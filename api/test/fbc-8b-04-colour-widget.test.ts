import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { WIDGET_ID } from "../src/admin/leadgen/inspector/widgets/colour";
import {
  FUNNEL_TOKEN_ROLES, THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE, THEME_RECORD_ROLE_TO_TOKEN_ROLE,
  isFunnelTokenRole, validateTheme, type ThemeJson, type ThemeRecord,
} from "../src/public/leadgen/designs/theme";
import { getThemeRecord } from "../src/public/leadgen/designs/theme-store";
import liveFunnels from "./fixtures/fbc-8a-live-themes.json";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, hasSqlite } from "./helpers/x06-a2-sqlite";

type RecordKind = "theme-record" | "inline";
const anchor = "theme-colours/main/page";
type Context = { owner: "part"; controlId: string; live: boolean; quoteId: number; config: { record: RecordKind } };
type Client = {
  mount(slot: MiniNode, ctx: Context): void;
  populate(record: unknown, slot: MiniNode, ctx: Context): void;
  collect(scratch: unknown, slot: MiniNode, ctx: Context): void;
};

function openColours(kind: RecordKind, record: unknown) {
  const def = inspectorWidgets().find(widget => widget.id === WIDGET_ID)!;
  if (def.source.kind !== "script") throw new Error("Expected the colour widget script");
  const document = miniDocument(`<div data-insp-widget-slot="colour">${def.source.html()}</div>`);
  const slot = document.querySelector('[data-insp-widget-slot="colour"]')!;
  let client!: Client;
  const window = { __LG_INSPECTOR__: { widget(id: string, impl: Client) {
    expect(id).toBe("colour");
    client = impl;
  } } };
  runInNewContext(def.source.script, { window, document });
  const ctx: Context = { owner: "part", controlId: anchor, live: true, quoteId: 12, config: { record: kind } };
  const onEdit = vi.fn();
  slot.addEventListener("input", onEdit);
  slot.addEventListener("change", onEdit);
  client.mount(slot, ctx);
  client.populate(record, slot, ctx);

  const row = (role: string) => slot.querySelector(`[data-colour-role="${role}"]`)!;
  return {
    def, slot, row, onEdit,
    code: (role: string) => row(role).querySelector("[data-colour-code]")!,
    picker: (role: string) => row(role).querySelector("[data-colour-picker]")!,
    kept: (role: string) => row(role).querySelector("[data-insp-custom-kept]")!,
    populate(next: unknown, nextKind = kind) {
      ctx.config.record = nextKind;
      client.populate(next, slot, ctx);
    },
    collect<T>(scratch: T): T {
      client.collect(scratch, slot, ctx);
      return scratch;
    },
  };
}

function edit(input: MiniNode, value: string, event = "input"): void {
  input.value = value;
  input.fire(event);
}

// The in-repo fixture contains six of W0/live-copy/leadgen_funnels.json's seven
// non-null theme_json strings. F13 is the remaining row, verbatim from that copy.
const liveThemes = [
  ...liveFunnels.flatMap(({ id, theme_json }) => theme_json === null ? [] : [{ id, theme_json }]),
  { id: 13, theme_json: '{"palette":{"brand_primary":"border","brand_secondary":"success","accent":"#fce7de","success":"success","page_background":"button_primary_text","card_background":"page_background","border":"text_muted","text_primary":"text_primary"},"typography":{"display":"poppins","body":"poppins","size":"l"},"button_defaults":{"fill":"fill"},"version":1}' },
];
const f12 = liveThemes.find(row => row.id === 12)!.theme_json;

describe("theme-colours widget", () => {
  it("places the 14 colour fields under their catalogue captions and declares their literal storage paths", () => {
    const { def, slot, row } = openColours("inline", {});
    const captions = (node: MiniNode) => node.querySelectorAll("label").map(label => label.textContent.trim());
    const more = slot.querySelector("details")!;
    const extra = ["Accent", "Error", "Brand secondary", "Soft fill", "Border", "Button", "Button text", "Secondary button"];
    expect(more.querySelector("summary")!.textContent).toBe("More colours (8)");
    expect(more.hasAttribute("open")).toBe(true);
    expect(captions(more)).toEqual(extra);
    expect(captions(slot)).toEqual(["Page", "Cards and pop-ups", "Text", "Muted text", "Brand and buttons", "Success", ...extra]);
    const exactCodes = CATALOGUE.find(entry => entry.id === "theme-colours")!.controls
      .find(control => control.label === "Exact codes")!.items!.find(control => control.label === "All 14 colours")!;
    const { rows } = exactCodes.drawn as { rows: [string, string][] };
    expect(FUNNEL_TOKEN_ROLES.map(role => row(role).getAttribute("data-role-label"))).toEqual(rows.map(([name]) => name));
    expect(def.owns.slice().sort()).toEqual([
      ...Object.keys(THEME_RECORD_ROLE_TO_TOKEN_ROLE).map(key => "roles." + key),
      ...Object.keys(THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE).map(key => "extra_roles." + key),
      ...FUNNEL_TOKEN_ROLES.map(role => "palette." + role),
    ].sort());
  });

  it.each(liveThemes)("shows F$id's stored values and round-trips its exact JSON without an edit", ({ theme_json }) => {
    const theme: ThemeJson = JSON.parse(theme_json);
    const ui = openColours("inline", theme);
    for (const role of FUNNEL_TOKEN_ROLES) {
      const value = theme.palette?.[role];
      // contract §4, L8b-04: link text uses the target's Exact codes name.
      const shown = isFunnelTokenRole(value) ? "Follows " + ui.row(value).getAttribute("data-role-label") : value ?? "";
      expect(ui.code(role).value, role).toBe(shown);
      expect(ui.kept(role).hidden, role).toBe(true);
    }
    expect(ui.onEdit).not.toHaveBeenCalled();
    expect(JSON.stringify(theme)).toBe(theme_json);
    expect(ui.collect({})).toEqual({});
    const saved = ui.collect(structuredClone(theme));
    expect(JSON.stringify(saved)).toBe(theme_json);
    expect(validateTheme(saved).theme).toEqual(theme);
  });

  it("shows F12's links with the catalogue names of their targets", () => {
    const ui = openColours("inline", JSON.parse(f12));
    expect(ui.code("page_background").value).toBe("Follows Button text");
    expect(ui.code("card_background").value).toBe("Follows Page");
    expect(ui.code("border").value).toBe("Follows Muted text");
    expect(ui.code("brand_secondary").value).toBe("Follows Success");
    expect(ui.code("success").value).toBe("Follows Success");
    expect(ui.code("text_primary").value).toBe("Follows Text");
  });

  it("collects exactly the touched leaf through the binder and the inline validator", () => {
    const theme: ThemeJson = JSON.parse(f12);
    const ui = openColours("inline", theme);
    const state = load(theme, { live: true });
    ui.slot.addEventListener("change", () => touch(state, anchor));
    ui.code("border").value = "#ffffff"; // A DOM value without an operator event.
    edit(ui.code("accent"), "#aBCd", "change");
    const result = collect(state, {
      [anchor]: { kind: "widget", widget: WIDGET_ID, covers: [anchor], owns: ui.def.owns },
    }, () => undefined, (_id, scratch) => ui.collect(scratch));
    const expected = { ...theme, palette: { ...theme.palette, accent: "#aBCd" } };
    expect(result).toEqual({ changed: true, paths: ["palette.accent"], record: expected });
    expect(ui.collect({})).toEqual({ palette: { accent: "#aBCd" } });
    expect(validateTheme(result.record).theme).toEqual(expected);
  });

  it("keeps unrecognised values selected and disabled until their own colour is replaced", () => {
    const theme = { palette: { accent: "old rose", border: null, surface_wash: "", error: { original: 1 } } };
    const ui = openColours("inline", theme);
    for (const role of Object.keys(theme.palette)) {
      const chip = ui.kept(role);
      expect(chip.textContent).toBe("Custom (kept)");
      expect(chip.hidden).toBe(false);
      expect(chip.hasAttribute("disabled")).toBe(true);
      expect(chip.getAttribute("aria-pressed")).toBe("true");
      expect(ui.code(role).value).toBe("");
    }
    expect(ui.collect(structuredClone(theme))).toEqual(theme);
    edit(ui.picker("accent"), "#abcdef", "change");
    expect(ui.kept("accent").hidden).toBe(true);
    expect(ui.kept("border").hidden).toBe(false);
    expect(ui.collect(structuredClone(theme))).toEqual({ palette: { ...theme.palette, accent: "#abcdef" } });
  });

  it("preserves exact hex spelling and alpha when the native RGB picker reports the same colour", () => {
    const theme = { palette: { card_background: "#aBc", text_primary: "#AbCd", button_primary_text: "#Aa00bb88" } };
    const ui = openColours("inline", theme);
    for (const [role, raw] of Object.entries(theme.palette)) {
      expect(ui.code(role).value).toBe(raw);
      expect(ui.row(role).querySelector("[data-colour-swatch]")!.style.backgroundColor).toBe(raw);
      ui.picker(role).fire("change");
    }
    expect(ui.collect({})).toEqual({});
    edit(ui.picker("button_primary_text"), "#123456");
    expect(ui.collect({})).toEqual({ palette: { button_primary_text: "#123456" } });
    edit(ui.picker("button_primary_text"), "#aa00bb");
    expect(ui.code("button_primary_text").value).toBe("#Aa00bb88");
    expect(ui.collect({})).toEqual({});
    edit(ui.code("text_primary"), "#aabbccdd");
    expect(ui.collect({})).toEqual({});
    edit(ui.code("text_primary"), "#aabbccee");
    expect(ui.collect({})).toEqual({ palette: { text_primary: "#aabbccee" } });
  });

  it("uses the binding's record kind and clears edits and kept chips when the slot is repopulated", () => {
    const record = { roles: { card: "success" }, palette: { card_background: "success" } };
    const ui = openColours("theme-record", record);
    expect(ui.kept("card_background").hidden).toBe(false);
    edit(ui.code("card_background"), "#AbC");
    expect(ui.collect({})).toEqual({ roles: { card: "#AbC" } });
    ui.populate(record, "inline");
    expect(ui.code("card_background").value).toBe("Follows Success"); // contract §4, L8b-04
    expect(ui.kept("card_background").hidden).toBe(true);
    expect(ui.collect({})).toEqual({});
    edit(ui.code("card_background"), "#123456");
    expect(ui.collect({})).toEqual({ palette: { card_background: "#123456" } });
    ui.populate({}, "inline");
    expect(ui.code("card_background").value).toBe("");
    expect(ui.collect({})).toEqual({});
    edit(ui.code("button_secondary_bg"), "#456");
    expect(validateTheme(ui.collect({})).theme).toEqual({ palette: { button_secondary_bg: "#456" } });
  });
});

// VALID_THEME_BODY from leadgen-v31-themes.test.ts. POST seeds the actual KV
// record that is populated below, and the PATCH goes through updateThemeHandler.
const navy = {
  name: "Navy",
  roles: {
    brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
} satisfies Omit<ThemeRecord, "id">;

describe.skipIf(!hasSqlite)("colour widget on saved themes", () => {
  it.each([
    { fixture: "original seven", extras: undefined, role: "surface_wash", group: "extra_roles", key: "surface_wash" },
    { fixture: "all fourteen", extras: {
      brand_secondary: "#123", surface_wash: "#456", border: "#789", text_muted: "#ABC",
      button_primary_bg: "#def", button_primary_text: "#FED", button_secondary_bg: "#cba",
    }, role: "page_background", group: "roles", key: "page_bg" },
  ] as const)("round-trips the $fixture and persists one collected PATCH leaf", async ({ extras, role, group, key }) => {
    const db = createDb();
    onTestFinished(() => db.close());
    const bindings = { ...env(db), CACHE: makeKvStub().kv };
    const path = "/api/admin/leadgen/themes";
    const request = (method: string, url: string, body: unknown) => admin.request(url, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    }, bindings);
    const created = await request("POST", path, extras ? { ...navy, extra_roles: extras } : navy);
    expect(created.status).toBe(201);
    const { item } = await created.json() as { item: ThemeRecord };
    const before = JSON.stringify(item);
    const ui = openColours("theme-record", item);
    for (const [key, token] of Object.entries(THEME_RECORD_ROLE_TO_TOKEN_ROLE)) {
      expect(ui.code(token).value).toBe(item.roles[key as keyof ThemeRecord["roles"]]);
    }
    for (const [key, token] of Object.entries(THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE)) {
      expect(ui.code(token).value).toBe(item.extra_roles?.[key as keyof typeof THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE] ?? "");
    }
    expect(ui.onEdit).not.toHaveBeenCalled();
    expect(JSON.stringify(ui.collect(structuredClone(item)))).toBe(before);
    expect(ui.collect({})).toEqual({});

    edit(ui.code("card_background"), "#abc");
    edit(ui.code("error"), "#12ABef80");
    const incomplete = {};
    expect(() => ui.collect(incomplete)).toThrow(/hex colour/);
    expect(incomplete).toEqual({});
    edit(ui.code("error"), item.roles.error);
    edit(ui.code("card_background"), item.roles.card);
    edit(ui.code(role), "#12ABef");
    const patch = ui.collect({});
    expect(patch).toEqual({ [group]: { [key]: "#12ABef" } });
    const updated = await request("PATCH", path + "/" + item.id, patch);
    expect(updated.status).toBe(200);
    const expected = { ...item, [group]: { ...item[group], [key]: "#12ABef" } };
    expect(await updated.json()).toMatchObject({ item: expected });
    expect(await getThemeRecord(bindings.CACHE, item.id)).toEqual(expected);
    expect(JSON.stringify(item)).toBe(before);
  });
});
