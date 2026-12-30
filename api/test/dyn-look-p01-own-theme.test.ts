// P01 reader. Inject future rows directly, since this release must never write one.
// Compare declarations in the actual served stylesheets. Computed layout needs the browser desk.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { LOOK_VERSION } from "../src/admin/leadgen/record-etag";
import admin from "../src/admin/router";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveFrameComposition } from "../src/public/leadgen/serve";
import app from "../src/index";
import { mintPublicId } from "../src/leadgen/ids";
import { winningThemeId } from "../src/public/leadgen/designs/theme";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { todayRenderer } from "./helpers/dyn-look-base";
import { API, adminCall, b3Setup, openQuoteEditor, THEMES_KEY, type Row } from "./helpers/dyn-look-b3";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { addSite, createDb, env as makeEnv } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, unknown>;
const db = createDb();
const env = makeEnv(db);
const { kv, store } = makeKvStub();
env.CACHE = Object.assign(kv, {
  async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
  async list(o?: { prefix?: string }) {
    return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
  },
});
env.LEADGEN_CONFIG_SIGNING_KEY = "reader-test-only";
let funnel: string, variant: string, quote: string, section: string;
const frame = { version: 1, template: "centered" };
const own = { version: 1, palette: { text_primary: "#623187" }, typography: { body: "manrope" } };
const content = { components: [
  { type: "QuestionHeadline", question_id: "title", bind: "section_headline", props: {} },
  { type: "TwoButtonYesNo", question_id: "check", question_key: "check_key", internal_field: "check_field", answer_type: "boolean" },
  { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
] };
async function request(method: string, path: string, body?: unknown, status = 200) {
  const r = await adminCall(env, method, path, body);
  expect(r.status, path + " " + r.text.slice(0, 350)).toBe(status);
  return JSON.parse(r.text);
}
function seed(theme: unknown) {
  db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?").run(JSON.stringify(theme), funnel);
  const records = store.get(THEMES_KEY);
  store.clear();
  if (records) store.set(THEMES_KEY, records);
}
const stored = () => (db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(funnel) as Row).theme_json;
const tokens = async () => (await request("GET", `/funnels/${funnel}/theme`)).effective_tokens;
async function page(theme: unknown) {
  seed(theme);
  const r = await app.request("https://reader.example/lg/first", {}, env);
  const html = await r.text();
  expect(r.status, html.slice(0, 160)).toBe(200);
  expect(html.includes('id="lg-config"')).toBe(true);
  return html;
}

beforeAll(async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No external requests"));
  addSite(db, "reader", "Reader", "finance");
  db.prepare("INSERT INTO domains (site_id,hostname,status) VALUES ('reader','reader.example','active')").run();
  const q = await request("POST", "/quotes", { quote_name: "Reader", activity: "quote_funnel", verticals: ["finance"] }, 201);
  quote = q.public_id;
  funnel = q.funnels[0].public_id;
  variant = q.funnels[0].variants[0].public_id;
  section = mintPublicId("section");
  const insert = db.prepare("INSERT INTO leadgen_sections (public_id,section_name,activity,vertical,headline_text,content_json,continue_mode,status) VALUES (?,?,'quote_funnel','finance','Question',?,'button','active')");
  insert.run(section, "Question", JSON.stringify(content));
  await request("PUT", "/variants/" + variant, { pages: [{ slots: [{ kind: "fixed", section_id: section }] }] });
  db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE public_id=?").run(JSON.stringify(frame), funnel);
  const first = insert.run(mintPublicId("section"), "First", JSON.stringify(content).replaceAll("check", "start"));
  const shared = db.prepare("INSERT INTO leadgen_funnel_pages (public_id,quote_id,position) VALUES (?,?,0)").run(mintPublicId("funnel_page"), q.id);
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id,section_id,position,page_id) VALUES (?,?,0,?)").run(q.id, first.lastInsertRowid, shared.lastInsertRowid);
  await request("PUT", `/quotes/${quote}/activation/reader`, { enabled: true, slug: "first" });
});
afterAll(() => { db.close(); vi.restoreAllMocks(); });

const cases = [
  ["controls", "button_size", "s", "Size", ".lg-btn", "min-height"],
  ["controls", "field_height", "large", "Field height", ".lg-input", "min-height"],
  ["controls", "field_look", "underline", "Field look", ".lg-input", "border-style"],
  ["controls", "field_label", "inside_field", "Label", ".lg-label:has(+ .lg-input)", "margin-bottom"],
  ["typography", "headline_weight", 500, "Heading weight", ".lg-headline", "font-weight"],
  ["typography", "base_px", 20.5, "Body text size, exact", ".lg-subheadline", "font-size"],
  ["typography", "headline_px", 48, "Heading size, exact", ".lg-headline", "font-size"],
  ["typography", "line_height", "airy", "Line height", ".lg-headline", "line-height"],
  ["typography", "small_labels", "as_written", "Small labels", ".lg-category", "text-transform"],
] as const;
const message = (label: string) => `To set ${label}, give this funnel a saved theme first (Themes tab).`;
function declarations(html: string, selector: string, property: string) {
  const sheet = html.includes("<style") ? [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("") : html;
  return [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors, rules]) =>
    selectors!.split(",").some(s => s.trim().endsWith(" " + selector))
      ? rules!.split(";").map(d => d.trim()).filter(d => d.startsWith(property + ":")) : []);
}
const all = { ...own, controls: {}, typography: { ...own.typography } };
for (const [group, key, value] of cases) Object.assign(all[group], { [key]: value });

async function saved(group: "controls" | "typography", key: string, value: unknown) {
  const body = { name: "Reference " + key, roles: { brand_primary: "#123456", accent: "#339966", page_bg: "#101820",
    card: "#262626", text: "#FFFFFF", success: "#0E7C3A", error: "#B23A2C" },
    typography: { headline_font: "Poppins", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" } };
  Object.assign(body[group], { [key]: value });
  return { theme_id: (await request("POST", "/themes", body, 201)).item.id };
}

for (const [group, key, value, label, selector, property] of cases) {
  const extra = (v: unknown) => ({ ...own, [group]: { ...(group === "typography" ? own.typography : {}), [key]: v } });
  it(`page draws ${key} as saved without changing palette or font`, async () => {
    const before = await page(own);
    const colours = await tokens();
    const read = (html: string) => declarations(html, selector, property);
    const expected = read(await page(await saved(group, key, value)));
    expect(expected.length).toBeGreaterThan(0);
    expect(expected).not.toEqual(read(before));
    const after = await page(extra(value));
    expect(read(after)).toEqual(expected);
    expect(await tokens()).toEqual(colours);
    expect(declarations(after, ".lg-subheadline", "font-family")).toEqual(declarations(before, ".lg-subheadline", "font-family"));
    expect(declarations(after, ".lg-headline", "font-family")).toEqual(declarations(before, ".lg-headline", "font-family"));
  });
  it(`store refuses ${key} once by its editor label`, async () => {
    seed(own);
    const r = await request("PUT", `/funnels/${funnel}/theme`, { theme_json: extra(value) }, 400);
    expect(r.problems.filter((p: Obj) => p.severity === "error").map((p: Obj) => p.message)).toEqual([message(label)]);
    expect(stored()).toBe(JSON.stringify(own));
  });
  it(`wrong ${key} invalidates the entire theme`, async () => {
    const invalid = { ...all, [group]: { ...all[group], [key]: "invalid" } };
    expect(styles(await page(invalid))).toEqual(styles(await page(null)));
  });
}
function styles(html: string) {
  return sha([...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]));
}
const sha = (values: unknown[]) => createHash("sha256").update(JSON.stringify(values)).digest("hex");

it("effective_tokens still projects the inline palette with all nine", async () => {
  seed(own);
  const before = await tokens();
  expect(before.text_primary).toBe(own.palette.text_primary);
  seed(all);
  expect(await tokens()).toEqual(before);
});

for (const group of ["top", "palette", "typography", "controls", "button_defaults", "card_defaults", "field_defaults", "scales"]) {
  it(`unknown key in ${group} falls away alone`, async () => {
    const future = { future: { deep: 1 } };
    const theme = group === "top" ? { ...own, ...future } : { ...own, [group]: { ...own[group as "palette" | "typography"], ...future } };
    const reference = styles(await page(own));
    expect(reference).not.toBe(styles(await page(null)));
    expect(styles(await page(theme))).toBe(reference);
    await request("PUT", `/funnels/${funnel}/theme`, { theme_json: theme }, 400);
  });
}
it("wrong value of a known key never falls away alone", async () => {
  const base = styles(await page(null));
  for (const bad of [{ version: 2 }, { typography: { body_follows_heading: 1 } }, { scales: { spacing: "wrong" } },
    { button_defaults: { fill: "wrong" } }, { controls: [] }, { palette: { text_primary: "#oops" } }]) {
    expect(styles(await page({ ...own, ...bad }))).toBe(base);
  }
});
it("unknown beside theme_id still loses the reference", async () => {
  const ref = await saved("typography", "headline_px", 56);
  const base = styles(await page(null));
  expect(styles(await page(ref))).not.toBe(base);
  expect(styles(await page({ ...ref, future: 1 }))).toBe(base);
});

let referenceId: string;
async function reference() {
  if (!referenceId) {
    const ref = await saved("typography", "base_px", 16);
    referenceId = ref.theme_id;
    await request("PATCH", "/themes/" + referenceId, { controls: all.controls,
      typography: Object.fromEntries(Object.entries(all.typography).filter(([key]) => key !== "body")) });
  }
  return { theme_id: referenceId };
}
const draft = { ...all, future: 42 };
for (const place of ["variant", "section", "canvas", "preview", "play"]) {
  for (const mode of ["stored", "draft"]) {
    it(`${place} ${mode} reads all nine and ignores an unknown key`, async () => {
      const expected = await page(await reference());
      // A draft is checked like a save, but for what the funnel already stores: the editor sends that back as it stands.
      seed(draft);
      const pending = mode === "draft" ? { draft_theme: draft } : {};
      const context = { funnel_public_id: funnel, variant_public_id: variant, ...pending };
      const { preview } = place === "variant"
        ? await request("POST", `/variants/${variant}/preview`, { mode: "section", ...pending })
        : await request("POST", "/sections/preview", {
          content_json: JSON.stringify(content), viewport: "mobile", section_public_id: section, headline: "Question",
          ...(place === "play" ? { studio_play: true, runtime: true, theme_from: context } :
            { frame_context: context, studio_canvas: place === "canvas", studio_preview: place === "preview", match_live: place !== "section" }),
        });
      const sheet = preview.events_html || preview.css;
      for (const [, key, , , selector, property] of cases) {
        expect(declarations(sheet, selector, property), key).toEqual(declarations(expected, selector, property));
      }
    });
  }
}

it.each(["variant", "section"])("%s preview refuses a new setting its save would refuse, and says why", async place => {
  const send = (theme: Obj, status: number) => place === "variant"
    ? request("POST", `/variants/${variant}/preview`, { mode: "section", draft_theme: theme }, status)
    : request("POST", "/sections/preview", { content_json: JSON.stringify(content), viewport: "mobile",
      frame_context: { funnel_public_id: funnel, variant_public_id: variant, draft_theme: theme } }, status);
  seed(own);
  expect(JSON.stringify(await send({ ...own, future: 1 }, 400))).toContain("'future' isn't a recognised theme setting.");
  expect(JSON.stringify(await send({ ...own, controls: { field_height: "large" } }, 400))).toContain(message("Field height"));
  await send(own, 200);
  seed({ ...own, future: 1 });
  await send({ ...own, future: 1 }, 200);
  expect(JSON.stringify(await send({ ...own, future: 1, other: 1 }, 400))).toContain("'other' isn't");
});

const badContrast = { palette: { page_background: "#ffffff", text_primary: "#ffffff", card_background: "#ffffff" } };
const strictTheme = { ...badContrast, future: true };
const checks = async () => (await request("GET", `/quotes/${quote}/activation`)).activation_preflight.problems as Obj[];
const lowContrast = (p: Obj) => String(p.message).includes("below the WCAG");
it("publish contrast ignores a theme with an unknown key", async () => {
  seed(badContrast);
  expect((await checks()).some(lowContrast)).toBe(true);
  seed(strictTheme);
  expect((await checks()).some(lowContrast)).toBe(false);
});
it("publish schema check refuses an unknown key", async () => {
  seed(strictTheme);
  expect(await checks()).toContainEqual(expect.objectContaining({ path: "theme.future", severity: "error" }));
});
for (const what of ["unknown", "nine"]) {
  const override = { theme: what === "unknown" ? strictTheme : all };
  it(`version save stays strict for ${what}`, async () => {
    seed(own);
    const r = await request("PUT", "/variants/" + variant, { frame_overrides_json: override }, 400);
    expect(JSON.stringify(r)).toContain("isn't a recognised theme setting");
  });
  it(`version preview stays strict for ${what}`, async () => {
    seed(own);
    const r = await request("POST", `/variants/${variant}/preview`, { mode: "section", draft_frame_overrides: override }, 400);
    expect(JSON.stringify(r)).toContain("isn't a recognised theme setting");
  });
  it(`version publish stays strict for ${what}`, async () => {
    seed(own);
    const update = db.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json=? WHERE public_id=?");
    update.run(JSON.stringify(override), variant);
    try {
      expect((await checks()).some(p => String(p.message).includes("isn't a recognised theme setting"))).toBe(true);
    } finally { update.run(null, variant); }
  });
}
for (const route of ["dyn", "looks", "frame", "funnel copy", "quote copy"]) {
  it(`${route} refuses all nine before storing theme_json`, async () => {
    const theme = { ...all, engine: "dyn" };
    seed(theme);
    const r = route.endsWith("copy")
      ? await request("POST", (route === "quote copy" ? "/quotes/" + quote : "/funnels/" + funnel) + "/duplicate", {}, 400)
      : route === "frame"
        ? await request("PUT", `/funnels/${funnel}/frame`, { frame_config_json: { ...frame, progress: { color_role: "own_123456" } } }, 400)
        : await request("PUT", `/funnels/${funnel}/theme`, { [route]: {} }, 400);
    expect(r.problems.filter((p: Obj) => p.severity === "error").map((p: Obj) => p.message).sort())
      .toEqual(cases.map(c => message(c[3])).sort());
    if (route.endsWith("copy")) expect(r.error).toBe(r.problems.filter((p: Obj) => p.severity === "error")
      .map((p: Obj) => p.message).join(" "));
    expect(stored()).toBe(JSON.stringify(theme));
  });
}

// Draws every version of every stored funnel; effective_tokens measured on 55b21c4a.
async function identity(dir: string) {
  const renderer = await todayRenderer();
  const source = createDb();
  try {
    (source.exec as (sql: string) => void)(snapshotToSql(dir));
    const e = makeEnv(source);
    const cache = makeKvStub();
    e.CACHE = cache.kv;
    cache.store.set(THEMES_KEY, JSON.stringify(themes));
    const roles: unknown[] = [];
    let versions = 0;
    const rows = source.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as Row[];
    let savedCount = 0;
    for (const row of rows) {
      const ref = JSON.parse(String(row.theme_json));
      const site = source.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC, site_id").get(row.quote_id)
        ?? { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id };
      const response = await adminCall(e, "GET", `/funnels/${row.public_id}/theme`);
      expect(response.status).toBe(200);
      roles.push(JSON.parse(response.text).effective_tokens);
      const variants = source.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY id").all(row.id) as Row[];
      expect(variants.length).toBeGreaterThan(0);
      if (ref?.theme_id) savedCount++;
      for (const v of variants) {
        const input = await renderer.resolve(e.DB, site, row, v);
        const id = winningThemeId(ref, JSON.parse(String(v.frame_overrides_json)));
        const record = id ? (themes as Record<string, unknown>)[id] : null;
        if (id) expect(record).toBeDefined();
        const html = renderer.page(input, record);
        expect(html).toContain('id="lg-config"');
        versions++;
      }
    }
    return { funnels: rows.length, savedCount, versions, tokens: sha(roles) };
  } finally { source.close(); }
}
it("committed funnels still draw every version and keep their effective_tokens", async () => {
  // Whole pages are not kept as a number here: script names and this file's name are part of them.
  expect(await identity(PROD_CONFIG_DIR)).toEqual({
    "funnels": 22,
    "savedCount": 2,
    "tokens": "f543157a4fbe207bd08e4555443b9726100b6da58a413a95412a1c26ac14cce8",
    "versions": 25,
  });
});

for (const source of ["own", "version"]) {
  it(`readable checker ignores invalid ${source} theme`, async () => {
    const update = db.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json=? WHERE public_id=?");
    async function findings(theme: Obj) {
      seed(source === "own" ? theme : null);
      update.run(source === "version" ? JSON.stringify({ theme }) : null, variant);
      return JSON.stringify(await request("GET", `/dyn/check/section/${section}?scope=quotes`));
    }
    try {
      expect(await findings(badContrast)).toContain("text_readable.");
      expect(await findings({ ...badContrast, controls: all.controls })).not.toContain("text_readable.");
    } finally { update.run(null, variant); }
  });
}
for (const kind of ["unassigned"]) {
  it(`editor explains ${kind} theme by the changed rows and keeps pending edits`, async () => {
    const h = await b3Setup();
    const initial = kind === "unassigned" ? own : { theme_id: "absent" };
    // The helper resets its first page to a saved theme. Reset to this case's row instead.
    function reset() {
      h.reset();
      h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?").run(JSON.stringify(initial), h.a.id);
    }
    reset();
    const editor = await openQuoteEditor({ ...h, reset });
    editor.inspector.screens.open("theme-fonts");
    await editor.settle();
    const row = (id: string) => editor.document.querySelector(`[data-insp-control="theme-fonts/${id}"]`)!;
    const weight = row("fonts/heading-weight"), height = row("sizes/line-height");
    const fields = [weight, height];
    // Only the unassigned funnel offers inline body size. It belongs to another save owner.
    if (kind === "unassigned") fields.push(row("sizes/body-text-size"));
    for (const field of fields) {
      field.querySelectorAll("[data-insp-option]").find(n => !n.disabled && n.getAttribute("aria-pressed") !== "true"
        && n.getAttribute("data-insp-option") !== "Theme default")!.click();
    }
    const pending = () => editor.inspector.collectOwners().flatMap(o => o.paths);
    const edits = pending();
    expect(edits).toEqual(expect.arrayContaining(["typography.headline_weight", "typography.line_height"]));
    if (kind === "unassigned") expect(edits).toContain("typography.size");
    const { failed } = await editor.inspector.saveOwners();
    await editor.settle();
    // S0, 24 Dec: what is allowed is stored, the rest stays pending, and the message names both.
    const held = edits.filter(path => path !== "typography.size");
    expect(pending()).toEqual(held);
    expect(editor.writes()).toHaveLength(kind === "unassigned" ? 1 : 0);
    const size = (h.themeJson(h.a) as { typography?: Obj }).typography?.size;
    expect(h.themeJson(h.a)).toEqual(kind === "unassigned" ? { ...own, typography: { ...own.typography, size } } : initial);
    if (kind === "unassigned") expect(size).toEqual(expect.any(String));
    expect(failed.map(f => f.message.startsWith("Saved: Body text size. Not saved: Heading weight, Line height. "))).toEqual([kind === "unassigned"]);
    expect(weight.textContent).toContain(message("Heading weight"));
    expect(height.textContent).toContain(message("Line height"));
  });
}

it("a controls-only page without a frame draws the saved button height", async () => {
  const change = db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE public_id=?");
  change.run(null, funnel);
  try {
    const read = (html: string) => declarations(html, ".lg-btn", "min-height");
    const expected = read(await page(await reference()));
    expect(expected).not.toEqual(read(await page(null)));
    expect(read(await page({ controls: { button_size: "s" } }))).toEqual(expected);
  } finally { change.run(JSON.stringify(frame), funnel); }
});
it("storage keeps existing diagnostics for unknown keys and malformed values", async () => {
  seed(own);
  const r = await request("PUT", `/funnels/${funnel}/theme`, {
    theme_json: { future: true, typography: { line_height: "bad" }, controls: { button_size: "bad" }, version: 2 },
  }, 400);
  expect(r.problems.map((p: Obj) => p.message)).toEqual(expect.arrayContaining([
    "'future' isn't a recognised theme setting.", "'controls' isn't a recognised theme setting.",
    "'line_height' isn't a recognised typography setting.", "Theme settings version must be 1.",
  ]));
  expect(stored()).toBe(JSON.stringify(own));
});

it("a small base_px keeps the saved theme's field font floor", async () => {
  const read = (html: string) => declarations(html, ".lg-input", "font-size");
  const reference = await saved("typography", "base_px", 12);
  const expected = read(await page(reference));
  expect(expected.length).toBeGreaterThan(0);
  expect(read(await page({ ...own, typography: { ...own.typography, base_px: 12 } }))).toEqual(expected);
});

// Release 2, lane 5: a deleted saved theme counts as none, so the funnel keeps its own values and the edit with them.
for (const beside of [{}, { palette: { text_primary: "#623187" } }] as Obj[]) {
  it(`editor stores edits of a funnel whose theme was deleted, ${Object.keys(beside).length ? "beside its own values" : "with none of its own"}`, async () => {
    const { h, editor } = await inlineEditor({ theme_id: "absent", ...beside });
    const typography: Obj = {};
    for (const [id, key] of [["fonts/heading-weight", "headline_weight"], ["sizes/line-height", "line_height"]] as const) {
      press(editor, id);
      expect((await editor.inspector.saveOwners()).failed).toEqual([]);
      await editor.settle();
      const stored = h.themeJson(h.a) as { typography: Obj };
      typography[key] = stored.typography[key];
      expect(typography[key]).toBeTruthy();
      expect(stored).toEqual({ ...beside, typography });
      expect(heldPaths(editor)).toEqual([]);
    }
    expect(editor.writes().map(w => w.status)).toEqual([200, 200]);
  });
}

async function inlineEditor(initial: Obj) {
  const h = await b3Setup();
  function reset() {
    h.reset();
    h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?").run(JSON.stringify(initial), h.a.id);
  }
  reset();
  const editor = await openQuoteEditor({ ...h, reset });
  editor.inspector.screens.open("theme-fonts");
  await editor.settle();
  return { h, editor };
}

for (const paired of [false, true]) {
  it(`editor clears heading weight${paired ? " and can retry after clearing the remaining heading size" : ""}`, async () => {
    const initial = { ...own, typography: { ...own.typography, headline_weight: 500, ...(paired && { headline_px: 48 }) } };
    const { h, editor } = await inlineEditor(initial);
    const weight = editor.document.querySelector('[data-insp-control="theme-fonts/fonts/heading-weight"]')!;
    weight.querySelector('[data-insp-option="Theme default"]')!.click();
    expect(weight.textContent).not.toContain(message("Heading weight"));
    await editor.inspector.saveOwners();
    await editor.settle();
    if (paired) {
      expect(editor.writes().map(w => w.status)).toEqual([400]);
      expect(JSON.parse(editor.writes()[0]!.reply).problems.filter((p: Obj) => p.severity === "error").map((p: Obj) => p.message))
        .toEqual([message("Heading size, exact")]);
      expect(h.themeJson(h.a)).toEqual(initial);
      const size = editor.document.querySelector('[data-insp-control="theme-fonts/sizes/heading-size-exact"]')!.querySelector("[data-insp-input]")!;
      size.value = "Theme default";
      size.fire("change");
      await editor.inspector.saveOwners();
      await editor.settle();
    }
    expect(editor.writes().at(-1)).toMatchObject({ method: "PUT", status: 200 });
    expect(h.themeJson(h.a)).toEqual(own);
  });
}

/** Presses a choice other than the pressed one; says which. */
function press(editor: Awaited<ReturnType<typeof inlineEditor>>["editor"], id: string): string {
  const button = editor.document.querySelector(`[data-insp-control="theme-fonts/${id}"]`)!.querySelectorAll("[data-insp-option]")
    .find(n => !n.disabled && n.getAttribute("aria-pressed") !== "true" && n.getAttribute("data-insp-option") !== "Theme default")!;
  button.click();
  return button.getAttribute("data-insp-option")!;
}
const heldPaths = (editor: Awaited<ReturnType<typeof inlineEditor>>["editor"]) => editor.inspector.collectOwners().flatMap(o => o.paths).sort();

it("a pop-up setting pressed beside a refused one is stored, twice, and is no change any more; its neighbours stay", async () => {
  const { h, editor } = await inlineEditor({ ...own, dyn: { popups: { shadow: "soft" } } });
  press(editor, "fonts/heading-weight");
  for (const [option, corner] of [["Square", "none"], ["Large", "large"]]) {
    editor.inspector.screens.open("theme-popups");
    await editor.settle();
    editor.document.querySelector('[data-insp-control="theme-popups/pop-up-frame/corners"]')!
      .querySelector(`[data-insp-option="${option}"]`)!.click();
    const { failed } = await editor.inspector.saveOwners();
    await editor.settle();
    expect(failed.map(f => f.message)).toEqual([expect.stringMatching(/^Saved: [^.]*orners[^.]*\. Not saved: Heading weight\. To set Heading weight,/)]);
    expect(h.themeJson(h.a)).toEqual({ ...own, dyn: { popups: { shadow: "soft", corner } } });
    expect(heldPaths(editor)).toEqual(["typography.headline_weight"]);
  }
  // Only the refused one is left: the refusal alone, and nothing is written.
  const writes = editor.writes().length;
  const { failed } = await editor.inspector.saveOwners();
  expect(failed.map(f => f.message)).toEqual([message("Heading weight")]);
  expect(editor.writes()).toHaveLength(writes);
});

it("a save the server refuses whole says nothing was saved and keeps every edit", async () => {
  const initial = { ...own, future: true };
  const { h, editor } = await inlineEditor(initial);
  press(editor, "sizes/body-text-size");
  press(editor, "fonts/heading-weight");
  const { failed } = await editor.inspector.saveOwners();
  await editor.settle();
  expect(editor.writes().map(w => w.status)).toEqual([400]);
  expect(failed.map(f => f.message)).toEqual(["Nothing was saved. 'future' isn't a recognised theme setting.", message("Heading weight")]);
  expect(h.themeJson(h.a)).toEqual(initial);
  expect(heldPaths(editor)).toEqual(["typography.headline_weight", "typography.size"]);
});

it("a size typed over while its save is under way stays a change and is stored by the next save", async () => {
  const { h, editor } = await inlineEditor(own);
  press(editor, "sizes/body-text-size");
  press(editor, "fonts/heading-weight");
  const saving = editor.inspector.saveOwners();
  while (!editor.writes().length) await new Promise(done => setTimeout(done, 1));
  const first = h.themeJson(h.a) as { typography: Obj };
  press(editor, "sizes/body-text-size");
  await saving;
  await editor.settle();
  expect(heldPaths(editor)).toEqual(["typography.headline_weight", "typography.size"]);
  await editor.inspector.saveOwners();
  await editor.settle();
  const second = h.themeJson(h.a) as { typography: Obj };
  expect(second.typography.size).not.toBe(first.typography.size);
  expect(second).toEqual({ ...own, typography: { ...own.typography, size: second.typography.size } });
  expect(heldPaths(editor)).toEqual(["typography.headline_weight"]);
});

type QuoteEditor = Awaited<ReturnType<typeof inlineEditor>>["editor"];
async function corners(editor: QuoteEditor, option: string) {
  editor.inspector.screens.open("theme-popups");
  await editor.settle();
  editor.document.querySelector('[data-insp-control="theme-popups/pop-up-frame/corners"]')!
    .querySelector(`[data-insp-option="${option}"]`)!.click();
}
const storedCorner = (h: { themeJson(f: Row): Obj | null; a: Row }) => (h.themeJson(h.a) as { dyn: { popups: Obj } }).dyn.popups.corner;

for (const during of ["Square", "Small"]) {
  it(`pop-up corners: ${during} pressed while a half-stored save runs, then Square, is stored by the next save`, async () => {
    const { h, editor } = await inlineEditor({ ...own, dyn: { popups: { corner: "none" } } });
    press(editor, "fonts/heading-weight");
    await corners(editor, "Large");
    const saving = editor.inspector.saveOwners();
    while (!editor.writes().length) await new Promise(done => setTimeout(done, 1));
    await corners(editor, during);
    const { failed } = await saving;
    await editor.settle();
    expect(failed.map(f => f.message)).toEqual([expect.stringMatching(/^Saved: Corners\. Not saved: Heading weight\. To set/)]);
    expect(storedCorner(h)).toBe("large");
    if (during === "Small") await corners(editor, "Square");
    expect(heldPaths(editor)).toEqual(["dyn.popups.corner", "typography.headline_weight"]);
    await editor.inspector.saveOwners();
    await editor.settle();
    expect(storedCorner(h)).toBe("none");
    expect(heldPaths(editor)).toEqual(["typography.headline_weight"]);
  });
}

it("a theme name put back after only the shared theme was stored is a change again", async () => {
  const h = await b3Setup();
  h.reset();
  const editor = await openQuoteEditor(h);
  const name = () => (JSON.parse(h.themesNow()) as Record<string, Obj>)[h.themeId]!.name;
  const before = String(name());
  async function rename(to: string) {
    editor.inspector.screens.open("theme-library");
    await editor.settle();
    const field = editor.document.querySelector('[data-insp-control="theme-library/library/theme-name"]')!.querySelector("[data-insp-input]")!;
    field.value = to;
    field.fire("input");
    field.fire("change");
  }
  await rename("Renamed");
  await corners(editor, "Square");
  h.db.prepare("CREATE TRIGGER lost BEFORE UPDATE ON leadgen_funnels BEGIN SELECT RAISE(ABORT, 'lost'); END").run();
  try {
    const { failed } = await editor.inspector.saveOwners();
    expect(failed.map(f => f.message)).toEqual([expect.stringMatching(/^The shared theme is saved\. The settings of this funnel only are not saved: /)]);
  } finally { h.db.prepare("DROP TRIGGER lost").run(); }
  await editor.settle();
  expect(name()).toBe("Renamed");
  expect(heldPaths(editor)).toEqual(["dyn.popups.corner"]);
  await rename(before);
  expect(heldPaths(editor)).toEqual(["dyn.popups.corner", "name"]);
  await editor.inspector.saveOwners();
  await editor.settle();
  expect(name()).toBe(before);
  expect(storedCorner(h)).toBe("none");
});

it("the quote editor can remove even settings whose choices have no default", async () => {
  const { h, editor } = await inlineEditor(all);
  const row = editor.document.querySelector('[data-insp-control="theme-fonts/sizes/body-text-size"]')!;
  row.querySelectorAll("[data-insp-option]").find(n => !n.disabled && n.getAttribute("aria-pressed") !== "true")!.click();
  const panel = editor.document.querySelector('[data-insp-entry="theme-fonts"]')!;
  panel.querySelectorAll("button").find(n => n.textContent === "Remove settings that need a saved theme")!.click();
  await editor.settle();
  expect(editor.writes().map(w => w.status)).toEqual([200]);
  expect(h.themeJson(h.a)).toEqual(own);
  expect(editor.inspector.collectOwners().flatMap(o => o.paths)).toEqual(["typography.size"]);
});

it("the theme provider removes all nine without leaving an empty controls group", async () => {
  const { h, editor } = await inlineEditor(all);
  const provider = editor.providers.get("theme")!;
  await provider.write(own, cases.map(([group, key]) => group + "." + key));
  expect(editor.writes().map(w => w.status)).toEqual([200]);
  expect(h.themeJson(h.a)).toEqual(own);
});

it("an explicit null clears a display-only inline setting just like an emptied field", async () => {
  const { h, editor } = await inlineEditor({ ...own, controls: { button_size: "s" } });
  await editor.providers.get("theme")!.write({ controls: { button_size: null } }, ["controls.button_size"]);
  expect(editor.writes().map(w => w.status)).toEqual([200]);
  expect(h.themeJson(h.a)).toEqual(own);
});

for (const [name, theme] of [["unknown key", { ...own, future: true }], ["wrong value", { version: 2 }], ["null", null]] as const) {
  for (const route of ["quote", "funnel"]) {
    it(`${route} copy preserves old theme text with ${name}`, async () => {
      seed(theme);
      const path = route === "quote" ? "/quotes/" + quote : "/funnels/" + funnel;
      const copy = await request("POST", path + "/duplicate", {}, 201);
      const id = route === "quote" ? copy.funnels[0].public_id : copy.public_id;
      const row = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(id) as Row;
      expect(row.theme_json).toBe(JSON.stringify(theme));
    });
  }
  it(`frame look saves over an old theme with ${name}`, async () => {
    const update = db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE public_id=?");
    const dynamic = { ...frame, progress: { style: "dyn_sections" } };
    update.run(JSON.stringify(dynamic), funnel);
    try {
      seed(theme);
      await request("PUT", `/funnels/${funnel}/frame`, { frame_config_json: {
        ...dynamic, progress: { ...dynamic.progress, color_role: "own_123456" },
      } });
      expect(JSON.parse(String(stored()))).toMatchObject({ ...theme, looks: { progress_fill: { "box.fill.colour": "#123456" } } });
    } finally { update.run(JSON.stringify(frame), funnel); }
  });
}

it("frame undo refuses a stored heading weight even with a matching revision", async () => {
  seed(own);
  const url = API + `/funnels/${funnel}/frame`;
  const opened = await admin.request(url, { headers: LOOK_VERSION }, env);
  expect(opened.status).toBe(200);
  const restore = { frame_config_json: JSON.stringify(frame), theme_json: JSON.stringify({ typography: { headline_weight: 500 } }) };
  const reply = await admin.request(url, { method: "PUT", body: JSON.stringify({ restore }),
    headers: { ...LOOK_VERSION, "If-Match": opened.headers.get("ETag")!, "Content-Type": "application/json" } }, env);
  expect(reply.status).toBe(400);
  expect(await reply.json()).toMatchObject({ problems: [{ message: message("Heading weight") }] });
  expect(stored()).toBe(JSON.stringify(own));
});

it("a field with its own width inherits the theme height", async () => {
  const update = db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?");
  const field = { type: "FreeTextQuestion", question_id: "field", question_key: "field_key", internal_field: "field_text",
    design_overrides: { size: { width: { custom_px: 384 } } } };
  update.run(JSON.stringify({ components: [field] }), section);
  try {
    const height = (html: string) => html.match(/style="width:384px;max-width:100%;min-height:(\d+px)/)?.[1];
    const expected = height(await page(await saved("controls", "field_height", "large")));
    expect(expected).toBeDefined();
    expect(height(await page(own))).not.toBe(expected);
    expect(height(await page({ ...own, controls: { field_height: "large" } }))).toBe(expected);
  } finally { update.run(JSON.stringify(content), section); }
});

it("button_defaults.min_height beats controls.button_size on the page and for parts", async () => {
  const defaults = { button_defaults: { min_height: "l" } };
  const controls = { controls: { button_size: "s" } };
  const both = { ...defaults, ...controls };
  const read = (html: string) => declarations(html, ".lg-btn", "min-height");
  const expected = read(await page(defaults));
  expect(read(await page(controls))).not.toEqual(expected);
  expect(read(await page(both))).toEqual(expected);
  const composition = resolveFrameComposition({ frame_config_json: JSON.stringify(frame), theme_json: String(stored()),
    frame_overrides_json: null }, getFunnelDesign());
  expect(composition?.effectiveTokens.theme_controls?.button_size).toBe("l");
});
