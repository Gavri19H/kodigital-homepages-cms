import { existsSync, readFileSync } from "node:fs";
import { setImmediate as nextTurn } from "node:timers/promises";
import { Script } from "node:vm";
import { afterAll, describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { allControlsOf, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { spec, themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import {
  FUNNEL_TOKEN_ROLES, isFunnelTokenRole, THEME_HEADLINE_PX_OPTIONS, THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE,
  THEME_RECORD_ROLE_TO_TOKEN_ROLE, validateTheme, type ThemeJson, type ThemeRecord,
} from "../src/public/leadgen/designs/theme";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, hasSqlite } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const screens = ["theme-colours", "theme-fonts"] as const;
type Screen = (typeof screens)[number];
type Owner = "theme" | "funnel-theme";
interface Inspector {
  populate(entry: Screen, record: object, target: { owner: Owner }): void;
  collect<T extends object>(record: T): { changed: boolean; record: T };
  collectOwners(): unknown[];
  changes(): { path: string }[];
}

function openInspector(owner: Owner, upload?: typeof fetch) {
  const document = miniDocument(renderInspectorV2(
    { live: true, sectionPublicId: null, quoteId: null }, { entries: screens },
  ));
  const window = {} as { __LG_INSPECTOR__: Inspector };
  new Script(themeScreenClientScript(owner)).runInNewContext({ document, window, Event, FormData, fetch: upload });
  const client = window.__LG_INSPECTOR__;
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  return {
    client, field,
    open: (screen: Screen, record: object) => client.populate(screen, record, { owner }),
    colour: (role: string) => document.querySelector(`[data-colour-role="${role}"]`)!,
    selected: (id: string) => field(id).querySelector('[data-insp-option][aria-pressed="true"]')?.textContent,
  };
}

function expectUntouched(client: Inspector, record: object, original: string) {
  const result = client.collect(record);
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(original);
  expect(JSON.stringify(record)).toBe(original);
  expect(client.changes()).toEqual([]);
  expect(client.collectOwners()).toEqual([]);
}

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/leadgen_funnels.json", import.meta.url);
const hasCopy = existsSync(liveCopy);
const skipCopy = !hasCopy && process.env.REQUIRE_LIVE_COPY !== "1";
const headingSelect = "theme-fonts/fonts/all-heading-fonts";
const bodySelect = "theme-fonts/fonts/body-font";
const headingWeight = "theme-fonts/fonts/heading-weight";
const headingSize = "theme-fonts/sizes/heading-size";
const ownFontControl = "theme-fonts/fonts/your-own-font";
const bodySize = "theme-fonts/sizes/body-text-size";

it.skipIf(skipCopy)("shows every copied palette, both fonts and the stored body size, with byte-identical untouched collects", () => {
  const funnels: { id: number; theme_json: string | null }[] = JSON.parse(readFileSync(liveCopy, "utf8"));
  const rows = funnels.flatMap(row => row.theme_json === null ? [] : [{ id: row.id, json: row.theme_json }]);
  expect(rows.map(row => row.id)).toEqual(expect.arrayContaining([12, 13, 15, 25, 30, 37, 38]));
  const ui = openInspector("funnel-theme");
  for (const { json } of rows) {
    const theme: ThemeJson = JSON.parse(json);
    ui.open("theme-colours", theme);
    for (const role of FUNNEL_TOKEN_ROLES) {
      const value = theme.palette?.[role];
      const shown = isFunnelTokenRole(value) ? "Follows " + ui.colour(value).getAttribute("data-role-label") : value ?? "";
      expect(ui.colour(role).querySelector("[data-colour-code]")!.value, role).toBe(shown);
    }
    expectUntouched(ui.client, theme, json);
    ui.open("theme-fonts", theme);
    expect(ui.field(headingSelect).querySelector("select")!.value).toBe(theme.typography?.display ?? "");
    expect(ui.field(bodySelect).querySelector("select")!.value).toBe(theme.typography?.body ?? "");
    const size = theme.typography?.size;
    expect(ui.selected(bodySize)).toBe(size && { s: "Small", m: "Medium", l: "Large" }[size]);
    expectUntouched(ui.client, theme, json);
  }
});

it("edits only the inline size tier and preserves an unmatched heading font", () => {
  const ui = openInspector("funnel-theme");
  const theme = { typography: { display: "old-family", body: "poppins", size: "m" }, palette: { border: "text_muted" } };
  ui.open("theme-fonts", theme);
  const kept = ui.field(headingSelect).querySelector("[data-insp-custom-kept]")!;
  expect(kept.textContent).toBe("Custom (kept)");
  expect(kept.getAttribute("title")).toBe("old-family");
  expect(kept.disabled).toBe(true);
  expectUntouched(ui.client, theme, JSON.stringify(theme));
  ui.field(bodySize).querySelector('[data-insp-option="Large"]')!.click();
  const edit = ui.client.collect(theme);
  expect(edit.changed).toBe(true);
  expect(edit.record).toEqual({ ...theme, typography: { ...theme.typography, size: "l" } });
  expect(ui.client.changes().map(change => change.path)).toEqual(["typography.size"]);
  expect(validateTheme({ typography: { size: edit.record.typography.size } }).problems).toEqual([]);
});

it("agrees with both pending lists for every colour and font control", () => {
  const bound = new Set(Object.entries(spec.bindings).flatMap(([id, binding]) =>
    binding.kind === "widget" ? [id, ...binding.covers] : [id]));
  for (const id of allControlsOf(screens)) {
    expect(spec.pending.includes(id), id).toBe(!bound.has(id));
    expect(Object.hasOwn(PENDING_CONTROLS, id), id).toBe(!bound.has(id));
    if (!bound.has(id)) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: /);
  }
});

// The Navy body from leadgen-v31-themes.test.ts, with a second record exercising the optional fields.
const navy = {
  name: "Navy",
  roles: {
    brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
} satisfies Omit<ThemeRecord, "id">;
const extended: Omit<ThemeRecord, "id"> = {
  ...navy, name: "Navy with typography",
  typography: {
    ...navy.typography, base_px: 17.5, display_size: "xl", headline_px: 36, headline_weight: 600,
    font_media: "/media/fonts/Brand.woff2", line_height: "airy", small_labels: "as_written",
  },
  extra_roles: { border: "#aBc", button_primary_bg: "#def" },
};

async function seedTheme(body: Omit<ThemeRecord, "id">) {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub();
  const bindings = { ...env(db), CACHE: kv, MEDIA: { put: vi.fn() } as unknown as R2Bucket };
  const route = "/api/admin/leadgen/themes";
  async function request(path: string, method: string, value: unknown, status: number) {
    const response = await admin.request(path, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(value),
    }, bindings);
    const json = await response.json() as { item: ThemeRecord };
    expect(response.status, JSON.stringify(json)).toBe(status);
    return json.item;
  }
  const { id } = await request(route, "POST", body, 201);
  const kvText = () => kv.get(LEADGEN_THEMES_KV_KEY);
  const stored = async (): Promise<ThemeRecord> => JSON.parse((await kvText())!)[id];
  const put = vi.spyOn(kv, "put");
  const upload: typeof fetch = async (input, init) => admin.request(String(input), init, bindings);
  return { record: await stored(), patch: (value: unknown) => request(route + "/" + id, "PATCH", value, 200), upload, kvText, put };
}

describe.skipIf(!hasSqlite)("saved theme bindings and the real theme save route", () => {
  it.each([navy, extended])("opens both screens of $name and re-saves with zero KV writes", async body => {
    const { record, patch, kvText, put } = await seedTheme(body);
    const before = (await kvText())!;
    const json = JSON.stringify(record);
    const ui = openInspector("theme");
    ui.open("theme-colours", record);
    for (const [key, role] of Object.entries(THEME_RECORD_ROLE_TO_TOKEN_ROLE)) {
      expect(ui.colour(role).querySelector("[data-colour-code]")!.value).toBe(record.roles[key as keyof typeof record.roles]);
    }
    for (const [key, role] of Object.entries(THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE)) {
      expect(ui.colour(role).querySelector("[data-colour-code]")!.value)
        .toBe(record.extra_roles?.[key as keyof typeof THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE] ?? "");
    }
    expectUntouched(ui.client, record, json);
    ui.open("theme-fonts", record);
    expect(ui.field(headingSelect).querySelector("select")!.value).toBe(record.typography.headline_font);
    expect(ui.field(bodySelect).querySelector("select")!.value).toBe(record.typography.body_font);
    expect(ui.field(ownFontControl).querySelector("output")!.textContent).toBe(record.typography.font_media ?? "");
    expect(ui.field("theme-fonts/sizes/body-text-size").querySelector("input")!.value).toBe(String(body.typography.base_px));
    expect(ui.selected(headingWeight)).toBe(record.typography.headline_weight === undefined ? "Theme default" : "Semi-bold");
    const size = ui.field(headingSize);
    const custom = size.querySelector("[data-exact-custom]")!;
    if (record.typography.headline_px === undefined) {
      expect(ui.selected(headingSize)).toBe(record.typography.display_size && "Extra large");
      custom.click();
    } else {
      expect(custom.getAttribute("aria-pressed")).toBe("true");
      expect(ui.client.collect(record).record.typography.display_size).toBe(record.typography.display_size);
    }
    expect(size.querySelector("select")!.value).toBe(String(record.typography.headline_px ?? ""));
    expect(ui.selected("theme-fonts/sizes/line-height")).toBe(record.typography.line_height && "Airy");
    expect(ui.selected("theme-fonts/sizes/small-labels")).toBe(record.typography.small_labels && "As written");
    expectUntouched(ui.client, record, json);
    const { id, ...collected } = ui.client.collect(record).record;
    expect((await patch(collected)).id).toBe(id);
    expect(put).not.toHaveBeenCalled();
    expect(await kvText()).toBe(before);
  });

  it("saves one edited colour and preserves the exact stored typography bytes, including all three extensions", async () => {
    const { record, patch, put, kvText } = await seedTheme(extended);
    const before = (await kvText())!;
    expect(record.typography).toMatchObject({
      font_media: "/media/fonts/Brand.woff2", line_height: "airy", small_labels: "as_written",
    });
    const ui = openInspector("theme");
    ui.open("theme-colours", record);
    const accent = ui.colour("accent").querySelector("[data-colour-code]")!;
    accent.value = "#312abc";
    accent.fire("input");
    const edit = ui.client.collect(record);
    const expected = { ...record, roles: { ...record.roles, accent: "#312abc" } };
    expect(edit.changed).toBe(true);
    expect(JSON.stringify(edit.record)).toBe(JSON.stringify(expected));
    expect(ui.client.changes().map(change => change.path)).toEqual(["roles.accent"]);
    const saved = await patch({ roles: { accent: edit.record.roles.accent } });
    expect(put).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(saved.typography)).toBe(JSON.stringify(record.typography));
    expect(before).toContain('"accent":"#F5C518"');
    expect(await kvText()).toBe(before.replace('"accent":"#F5C518"', '"accent":"#312abc"'));
  });

  it("clears a stored heading weight through its Theme default chip without changing either font", async () => {
    const { record } = await seedTheme(extended);
    const ui = openInspector("theme");
    ui.open("theme-fonts", record);
    ui.field(headingWeight).querySelectorAll("[data-insp-option]")
      .find(chip => chip.getAttribute("data-insp-option") === "Theme default")!.click();
    const { headline_weight, ...typography } = record.typography;
    expect(headline_weight).toBe(600);
    expect(ui.client.collect(record)).toEqual({ changed: true, record: { ...record, typography } });
    expect(ui.client.changes().map(change => change.path)).toEqual(["typography.headline_weight"]);
  });

  it.each([
    ["theme-fonts/sizes/line-height", "Normal", "line_height", "normal"],
    ["theme-fonts/sizes/small-labels", "CAPITALS, spaced", "small_labels", "capitals_spaced"],
  ] as const)("writes only the explicit choice at %s", async (id, label, key, stored) => {
    const { record, patch } = await seedTheme(navy);
    const ui = openInspector("theme");
    ui.open("theme-fonts", record);
    expect(ui.selected(id)).toBeUndefined();
    ui.field(id).querySelectorAll("[data-insp-option]").find(chip => chip.textContent === label)!.click();
    const edit = ui.client.collect(record);
    const expected = { ...record, typography: { ...record.typography, [key]: stored } };
    expect(edit).toEqual({ changed: true, record: expected });
    expect(ui.client.changes().map(change => change.path)).toEqual(["typography." + key]);
    expect(await patch({ typography: { [key]: edit.record.typography[key] } })).toEqual(expected);
  });

  it("offers every validated headline size, keeps an old size and saves a new pick as a number", async () => {
    const { record, patch } = await seedTheme(extended);
    const old = { ...record, typography: { ...record.typography, headline_px: 37 } };
    const ui = openInspector("theme");
    ui.open("theme-fonts", old);
    const select = ui.field(headingSize).querySelector("select")!;
    expect(select.querySelectorAll("option").filter(option => !option.disabled).map(option => option.textContent))
      .toEqual(["Theme default", ...THEME_HEADLINE_PX_OPTIONS.map(px => px + " px")]);
    const kept = select.querySelector("[data-insp-custom-kept]")!;
    expect(kept.textContent).toBe("37 px");
    expect(kept.getAttribute("title")).toBe("37");
    expect(kept.value).toBe(select.value);
    expectUntouched(ui.client, old, JSON.stringify(old));
    select.value = "48";
    select.fire("change");
    const edit = ui.client.collect(old);
    expect(edit).toEqual({ changed: true, record: { ...old, typography: { ...old.typography, headline_px: 48 } } });
    expect(ui.client.changes().map(change => change.path)).toEqual(["typography.headline_px"]);
    expect((await patch({ typography: { headline_px: edit.record.typography.headline_px } })).typography.headline_px).toBe(48);
  });

  it("keeps a rejected upload out of the theme and stages only the accepted CMS media reference", async () => {
    const { record, upload, patch, put } = await seedTheme(extended);
    const ui = openInspector("theme", upload);
    ui.open("theme-fonts", record);
    const field = ui.field(ownFontControl);
    const picker = field.querySelector('input[type="file"]')!;
    const ref = field.querySelector("[data-insp-media-key]")!;
    expect(ref.value).toBe(record.typography.font_media);
    // mini-dom's bubbling event API is fire(). The real upload writes to the widget's input.
    Object.assign(ref, { dispatchEvent: (event: Event) => !ref.fire(event.type).defaultPrevented });
    function choose(bytes: string) {
      Object.assign(picker, { files: [new File([bytes], "Brand.woff2")] });
      picker.fire("change");
    }
    choose("invalid font");
    await vi.waitFor(() => expect(field.querySelector('[role="status"]')!.textContent).toContain("Upload a WOFF2 or WOFF"));
    expectUntouched(ui.client, record, JSON.stringify(record));
    expect(put).not.toHaveBeenCalled();

    choose("wOF2test");
    await vi.waitFor(() => expect(ref.value).not.toBe(record.typography.font_media));
    expect(ref.value).toMatch(/\.woff2$/);
    const edit = ui.client.collect(record);
    expect(edit).toEqual({ changed: true, record: { ...record, typography: { ...record.typography, font_media: ref.value } } });
    expect(ui.client.changes().map(change => change.path)).toEqual(["typography.font_media"]);
    expect(await patch({ typography: { font_media: ref.value } })).toEqual(edit.record);
  });

  it("keeps a late font upload out of the next selected theme", async () => {
    const { record } = await seedTheme(extended);
    let finish!: (response: Response) => void;
    const request = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
    const ui = openInspector("theme", request);
    ui.open("theme-fonts", record);
    const field = ui.field(ownFontControl);
    const input = field.querySelector('input[type="file"]')!;
    Object.assign(input, { files: [new File(["wOF2test"], "First.woff2")] });
    input.fire("change");
    expect(request).toHaveBeenCalledTimes(1);
    const next = { ...navy, id: "thm_other" };
    ui.open("theme-fonts", next);
    finish(Response.json({ item: { storage_key: "fonts/First.woff2" } }, { status: 201 }));
    await nextTurn();
    expect(field.querySelector("[data-insp-media-key]")!.value).toBe("");
    expectUntouched(ui.client, next, JSON.stringify(next));
  });
});
