// D-97 / RG-01. The theme supplies the design language. Reject one setting
// in preview, then save every accepted setting where edited, all or nothing.
import { parse } from "postcss";
import { progressColours, stepLabelColours } from "../src/public/leadgen/dynamic/l6/progress-colours";
import { todayRenderer } from "./helpers/dyn-look-base";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyProposal, lookSaveBuilder } from "../scripts/looks-copy/apply-proposal";
import type { LookValue, ProposalV1 } from "../src/admin/leadgen/looks-copy/types";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY, getThemeRecord } from "../src/public/leadgen/designs/theme-store";
import { saveLooks, type LookChanges } from "../src/public/leadgen/look/save";
import { validateLook } from "../src/public/leadgen/look/shape";
import shape from "../src/public/leadgen/look/shape.v2.json";
import { ADMIN, FUNNEL, SEC, routerFetch, seed, storedState } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

// Synthetic values, independent of the pre-check. All 30 belong to ONE role.
const accepted = {
  "box.fill.type": "solid", "box.fill.colour": "#315478",
  "box.border.width": 3, "box.border.colour": "#152839", "box.border.style": "dashed",
  "box.corners.all": 13,
  "box.shadow.x": 2, "box.shadow.y": 5, "box.shadow.blur": 7,
  "box.shadow.spread": 1, "box.shadow.colour": "#384961",
  "box.pad.top": 9, "box.pad.right": 17, "box.pad.bottom": 11, "box.pad.left": 19,
  "text.size": 17, "text.weight": 600, "text.colour": "#fafbfc",
  "text.letter_spacing": 0.3, "text.line_height": "23px",
  "size.width": "83%", "size.height": "59px", "size.min_height": 59, "size.max_width": 367,
  "place.above": 21, "place.below": 15, "place.left": 6, "place.right": 8, "place.align": "center",
} satisfies Partial<Record<keyof typeof shape.values, LookValue>>;
// S0-0004: an exact height and a different minimum height are two choices, so a save refuses them. The copy tool
// stores the same number for both.

function proposal(): ProposalV1 & { shape: string } {
  const button = { ...accepted, "place.layout": shape.values["place.layout"].enum[0]! };
  return {
    version: 1, funnel: FUNNEL, shape: "0".repeat(64), // measured against an earlier shape
    theme: { button }, parts: [], unmapped: [],
    counts: { rules: 30, exceptions: 0, themeKeys: 30, partKeys: 0, unmapped: 0 },
  };
}

let db: SqliteDb;
beforeEach(() => { db = seed(); });
afterEach(() => { db.close(); });

function funnelTheme() {
  const row = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?")
    .get(FUNNEL) as { theme_json: string | null };
  return JSON.parse(row.theme_json ?? "{}");
}

async function apply(dryRun: boolean) {
  const lines: Record<string, unknown>[] = [];
  const result = await applyProposal(proposal(), {
    admin: ADMIN, funnelId: FUNNEL, dryRun, build: lookSaveBuilder, fetch: routerFetch(db),
    log: line => lines.push(JSON.parse(JSON.stringify(line))),
  });
  return { result, lines };
}

function expectLayoutRefusal(lines: Record<string, unknown>[]) {
  // REQUESTS 1133: the pre-check flag and the named refusal share one JSONL line.
  expect(lines.filter(l => l.refused === true || l.skipped === true)).toEqual([
    expect.objectContaining({ refused: true, skipped: true, role: "button", key: "place.layout" }),
  ]);
}

describe("B1 · Save where edited, all or nothing", () => {
  it("RG-01 preview names just Layout and still plans the button without writing", async () => {
    const before = storedState(db);
    const { result, lines } = await apply(true);
    expect(storedState(db)).toEqual(before);
    expect(result).toMatchObject({ ok: true, sent: 0 });
    expectLayoutRefusal(lines);
    expect(lines.filter(l => l.dry === true && l.method === "PUT").map(l => l.body))
      .toEqual([{ looks: { button: accepted } }]);
  });

  it("RG-01 apply stores all 29 siblings and logs the one refused key", async () => {
    expect(Object.keys(accepted)).toHaveLength(29);
    expect(validateLook({ button: accepted }, "funnel")).toEqual([]);
    const { result, lines } = await apply(false);
    expect(funnelTheme().looks).toEqual({ button: accepted });
    expect(result.ok).toBe(true);
    expectLayoutRefusal(lines);
  });

  it("INT §10.1 returns the key and its reason to a dry-run caller without dropping the role", async () => {
    const before = storedState(db);
    const preview = await saveLooks([{
      scope: "funnel", targetId: FUNNEL, role: "button", changes: proposal().theme.button!,
    }], { scope: "funnel", admin: ADMIN, fetch: routerFetch(db), dryRun: true });
    expect(storedState(db)).toEqual(before);
    expect(preview.ok).toBe(true);
    expect(preview.written).toEqual([]);
    expect(preview.refused).toEqual([
      expect.objectContaining({ role: "button", key: "place.layout", reason: expect.stringMatching(/\S/) }),
    ]);
    expect(preview.requests).toContainEqual(expect.objectContaining({
      method: "PUT", body: { looks: { button: accepted } },
    }));
  });

  it("restores both earlier records on a stale third revision and keeps the concurrent edit", async () => {
    // Start with a stored look, so undo has to restore a value as well as remove a new one.
    db.prepare(`UPDATE leadgen_sections SET content_json = json_set(
      json_remove(content_json, '$.components[0].props.dyn'), '$.components[0].look',
      json('{"headline":{"text.size":27}}')) WHERE public_id = ?`).run(SEC.a);
    const send = routerFetch(db);
    const ids = [SEC.a, SEC.b, SEC.c];
    const section = (id: string) => `${ADMIN}/api/admin/leadgen/sections/${id}`;
    // B1b m4: a part edit uses the containing section's ETag.
    const versions: Record<`part:${string}`, string> = {};
    for (const id of ids) {
      const read = await send(section(id));
      expect(read.status).toBe(200);
      versions[`part:${id}`] = read.headers.get("ETag")!;
    }
    const before = storedState(db, { versions: false });
    const writes: number[] = [];
    const revisions = new Map(ids.map(id => [section(id), versions[`part:${id}`]]));
    let concurrent: unknown;
    const race = async (url: string, init: RequestInit) => {
      if (init.method !== "PATCH") return send(url, init);
      expect(new Headers(init.headers).get("If-Match")).toBe(revisions.get(url));
      if (url === section(SEC.c) && !concurrent) {
        const during = storedState(db, { versions: false });
        expect(during.sections.slice(0, 2).map(row =>
          JSON.parse(String(row.content_json)).components[0].look.headline["text.size"])).toEqual([31, 32]);
        const edit = await send(url, {
          method: "PATCH", headers: { "Content-Type": "application/json", "If-Match": versions[`part:${SEC.c}`]! },
          body: JSON.stringify({ content_json: { components: [{
            id: "sc1", question_id: "sc1", type: "QuestionHeadline", props: { text: "Edited elsewhere" },
          }] } }),
        });
        expect(edit.status).toBe(200);
        expect(edit.headers.get("ETag")).not.toBe(versions[`part:${SEC.c}`]);
        concurrent = storedState(db, { versions: false }).sections[2];
      }
      const response = await send(url, init);
      if (response.ok) revisions.set(url, response.headers.get("ETag")!);
      writes.push(response.status);
      return response;
    };
    const result = await saveLooks(ids.map((targetId, i) => ({
      scope: "part" as const, targetId, role: "headline", changes: { "text.size": 31 + i },
      part: { partType: "QuestionHeadline", partIndex: 0 },
    })), { scope: "part", admin: ADMIN, fetch: race, versions });

    const after = storedState(db, { versions: false });
    expect(after.funnels).toEqual(before.funnels);
    expect(after.sections).toEqual([before.sections[0], before.sections[1], concurrent, before.sections[3]]);
    expect(writes).toEqual([200, 200, 412, 200, 200]);
    expect(result).toMatchObject({ ok: false, conflict: { status: 412, restored: 2 } });
  });

  it("REQUESTS 1474 saves beside theme_id and never writes the shared theme", async () => {
    const { kv, store } = makeKvStub();
    const shared = {
      id: "sample", name: "Sample",
      roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
      typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      looks: { button: { "box.fill.colour": "#325679" } },
    };
    store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [shared.id]: shared }));
    expect(await getThemeRecord(kv, shared.id)).toEqual(shared);
    const put = vi.spyOn(kv, "put"), remove = vi.spyOn(kv, "delete");
    const context = { ...env(db), CACHE: kv };
    const local = async (url: string, init: RequestInit) => {
      const target = new URL(url);
      expect(target.origin).toBe(ADMIN);
      return admin.request(target.pathname + target.search, init, context);
    };
    const own = { "box.pad.top": 12 };
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
      .run(JSON.stringify({ theme_id: shared.id, looks: { button: own } }), FUNNEL);
    const changes = { "box.fill.colour": "#612748" };
    const result = await saveLooks([{ scope: "funnel", targetId: FUNNEL, role: "button", changes }],
      { scope: "funnel", admin: ADMIN, fetch: local });

    expect(funnelTheme()).toMatchObject({ theme_id: shared.id, looks: { button: { ...own, ...changes } } });
    expect(await getThemeRecord(kv, shared.id)).toEqual(shared);
    expect(put.mock.calls.map(([key]) => key)).not.toContain(LEADGEN_THEMES_KV_KEY);
    expect(remove.mock.calls.map(([key]) => key)).not.toContain(LEADGEN_THEMES_KV_KEY);
    expect(result).toMatchObject({ ok: true, refused: [] });
  });
});

describe("S0-0004 · one save never stores both forms of one choice", () => {
  const send = (...edits: LookChanges[]) => saveLooks(edits.map(changes =>
    ({ scope: "funnel" as const, targetId: FUNNEL, role: "button", changes })), { scope: "funnel", admin: ADMIN, fetch: routerFetch(db) });
  const refusal = (key: string) => expect.objectContaining({ role: "button", key, reason: expect.stringMatching(/^Choose either .+ or .+, not both\./) });

  it.each<[LookChanges, string[]]>([
    [{ "box.shadow.step": "lg", "box.shadow.blur": 40 }, ["box.shadow.step", "box.shadow.blur"]],
    [{ "text.size": 27, "text.scale": 1.1 }, ["text.size", "text.scale"]],
    [{ "size.height": "59px", "size.min_height": 47 }, ["size.height", "size.min_height"]],
    [{ "text.size@phone": 27, "text.scale@phone": 1.1 }, ["text.size@phone", "text.scale@phone"]],
  ])("one edit %j: neither is stored, the rest is", async (both, keys) => {
    const result = await send({ ...both, "text.weight": 600 });
    expect(result.refused).toHaveLength(2);
    expect(result.refused).toEqual(expect.arrayContaining(keys.map(refusal)));
    expect(funnelTheme().looks).toEqual({ button: { "text.weight": 600 } });
  });

  it.each<[LookChanges, LookChanges, string]>([
    [{ "box.shadow.step": "lg" }, { "box.shadow.blur": 40 }, "box.shadow.blur"],
    [{ "text.size": 27 }, { "text.scale": 1.1 }, "text.scale"],
  ])("two edits %j, %j: the second is refused", async (first, second, key) => {
    const result = await send(first, second);
    expect(result.refused).toEqual([refusal(key)]);
    expect(funnelTheme().looks).toEqual({ button: first });
  });

  it("a value taken back earlier in the save does not count", async () => {
    const result = await send({ "box.shadow.step": "lg" }, { "box.shadow.step": null }, { "box.shadow.blur": 40 });
    expect(result.refused).toEqual([]);
    expect(funnelTheme().looks).toEqual({ button: { "box.shadow.blur": 40 } });
  });

  it.each([59, 0])("an exact height keeps the minimum %i beside it, in one edit or two", async minimum => {
    const both = { "size.height": "59px", "size.min_height": minimum };
    expect((await send(both)).refused).toEqual([]);
    expect(funnelTheme().looks).toEqual({ button: both });
    expect((await send({ "size.height": "59px" }, { "size.min_height": minimum })).refused).toEqual([]);
    expect(funnelTheme().looks).toEqual({ button: both });
  });

  it("phone and desktop values are their own choices", async () => {
    const apart = { "text.size": 27, "text.scale@phone": 1.1 };
    expect((await send(apart)).refused).toEqual([]);
    expect(funnelTheme().looks).toEqual({ button: apart });
  });
});

it("B1 · a refused key names its part and target", async () => {
  const parts = [SEC.a, SEC.a, SEC.b, SEC.b, SEC.c].map((section, i) => ({
    card: section, section, partType: "ImageBlock", partIndex: i % 2,
    role: "picture", key: "size.width", value: "83%",
  }));
  const messages: string[] = [];
  const result = await applyProposal({
    ...proposal(), theme: {}, parts,
    counts: { rules: 0, exceptions: 5, themeKeys: 0, partKeys: 5, unmapped: 0 },
  }, {
    admin: ADMIN, funnelId: FUNNEL, dryRun: false, build: lookSaveBuilder, fetch: routerFetch(db),
    log(line) {
      if ("message" in line && typeof line.message === "string") messages.push(line.message);
    },
  });
  expect(result.skipped).toHaveLength(parts.length);
  // Read the re-check summary itself. The individual JSONL records already identify the parts.
  const summary = messages.find(message => message.includes("5 not copied:"));
  expect(summary).toBeDefined();
  const entries = summary!.split("5 not copied:")[1]!.split(",");
  expect(entries).toHaveLength(parts.length);
  const names = entries.map(entry => entry.match(/lgs_\w+|ImageBlock|\b\d+\b|picture\.size\.width/g)?.sort());
  expect(names).toEqual(expect.arrayContaining(parts.map(({ section, partType, partIndex }) =>
    [section, partType, String(partIndex), "picture.size.width"].sort())));
});

// REQUESTS 1761. A frame PUT can move an old colour into the funnel theme.
// Undo must preserve the visitor's colour and exactly one source for it.
const header = { field: "background_role", role: "header_row", key: "box.fill.colour", colour: "#315478" } as const;
const fill = { field: "color_role", role: "progress_fill", key: "box.fill.colour", colour: "#376251" } as const;
const labels = [
  { field: "label_upcoming", role: "progress_label", key: "state.upcoming.text_colour", colour: "#795381" },
  { field: "label_active", role: "progress_label", key: "state.picked.text_colour", colour: "#642986" },
] as const;
type FrameColour = typeof header | typeof fill | typeof labels[number];

async function visitorFrame(targetId: string) {
  const row = db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(targetId) as {
    id: number; quote_id: number; frame_config_json: string; theme_json: string | null;
  };
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ?").get(row.id);
  const visitor = await todayRenderer();
  const input = await visitor.resolve(env(db).DB, { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id }, row, variant);
  const html = visitor.page(input, null);
  return { html, row };
}

async function frameColour(targetId: string, { field, role, key }: FrameColour) {
  const { html, row } = await visitorFrame(targetId);
  const frame = JSON.parse(row.frame_config_json);
  const old = frame[field === "background_role" ? "header" : "progress"]?.[field];
  const look = JSON.parse(row.theme_json ?? "{}").looks?.[role]?.[key];
  const stored = [old?.replace(/^own_/, "#"), look].filter(value => value !== undefined);
  if (field === "background_role") {
    expect(html).toMatch(/class="[^"]*\blg-frame-header(?: |")/);
    const drawn = /\.lg-frame-header(?![\w-])[^{<>}]*\{[^}]*background-color:(#[\da-f]+)/.exec(html)?.[1];
    return { drawn, stored };
  }
  if (field === "color_role") {
    expect(html).toMatch(/class="[^"]*\blg-progress-fill(?: |")/);
    const drawn = /\.lg-progress-fill\{background-color:(#[\da-f]+)/.exec(html)?.[1];
    return { drawn, stored };
  }
  const classes = /class="([^"]*\blg-frame-progress--dyn_sections\b[^"]*)"/.exec(html)?.[1];
  expect(classes).toBeDefined();
  const drawn = stepLabelColours(field === "label_active", "currentColor", progressColours(classes!)).color;
  return { drawn, stored };
}

it.each([
  ...[header, fill, ...labels].map(item => ({ ...item, refusal: 412, second: false })),
  { ...header, refusal: 500, second: false },
  { ...header, refusal: "disconnect", second: false },
  { ...header, refusal: 412, second: true },
])("B1 · $field survives $refusal (second funnel $second)", async item => {
  const targets: { targetId: string; item: FrameColour }[] = [{ targetId: FUNNEL, item }];
  if (item.second) {
    const targetId = "lgf_" + "62".padStart(26, "0");
    db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status)
      VALUES (62, ?, 61, 'Second', 'active')`).run(targetId);
    db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp)
      VALUES (62, ?, 62, 'B', 10000)`).run("lgn_" + "62".padStart(26, "0"));
    db.prepare(`INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position)
      SELECT 62, section_id, position FROM leadgen_funnel_variant_sections WHERE variant_id = 61`).run();
    targets.push({ targetId, item: fill });
  }
  for (const { targetId, item: { field, colour } } of targets) {
    const value = colour.replace("#", "own_");
    const frame = { version: 1, template: "header-footer", ...(field === "background_role"
      ? { header: { enabled: true, background_role: value } }
      : { progress: { style: field === "color_role" ? "bar" : "dyn_sections", [field]: value } }) };
    db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?")
      .run(JSON.stringify(frame), targetId);
  }
  const read = () => Promise.all(targets.map(({ targetId, item }) => frameColour(targetId, item)));
  const before = await read();
  expect(before).toEqual(targets.map(({ item: { colour } }) => ({ drawn: colour, stored: [colour] })));

  const send = routerFetch(db);
  const section = ADMIN + "/api/admin/leadgen/sections/" + SEC.c;
  const writes: number[] = [];
  let during: Awaited<ReturnType<typeof read>> | undefined;
  const race = async (url: string, init: RequestInit) => {
    if (url !== section || init.method !== "PATCH") return send(url, init);
    during = await read();
    if (item.refusal === "disconnect") throw new TypeError("Connection lost");
    if (item.refusal === 500) return new Response(null, { status: 500 });
    const other = await send(url, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content_json: { components: [{
        id: "sc1", question_id: "sc1", type: "QuestionHeadline", props: { text: "Edited elsewhere" },
      }] } }),
    });
    writes.push(other.status);
    const response = await send(url, init);
    writes.push(response.status);
    return response;
  };
  const result = await saveLooks([
    ...targets.map(({ targetId, item: { role, key } }) => ({
      scope: "funnel" as const, targetId, role, changes: { [key]: "#872341" },
    })),
    { scope: "part", targetId: SEC.c, role: "headline", changes: { "text.size": 31 },
      part: { partType: "QuestionHeadline", partIndex: 0 } },
  ], { scope: "funnel", admin: ADMIN, fetch: race });
  expect(during).toEqual(targets.map(() => ({ drawn: "#872341", stored: ["#872341"] })));
  expect(result).toMatchObject({ ok: false, written: [] });
  if (item.refusal === 412) {
    expect(writes).toEqual([200, 412]);
    expect(result.conflict).toMatchObject({ status: 412, restored: targets.length * 2 });
  }
  expect(await read()).toEqual(before);
});

// S0 11:48Z. The visitor renderer returns a document, without a browser.
// Evaluate the frame's width rules (including the lg-page desktop container)
// over the inline colour the steps script assigns to each label state.
function visitorInk(html: string, field: FrameColour["field"], width: number) {
  const active = field === "label_active";
  const label = active || field === "label_upcoming";
  const target = label ? "[data-lg-progress-label]" :
    field === "background_role" ? ".lg-frame-header" : ".lg-progress-fill";
  let ink: string | undefined;
  if (label) {
    const classes = /class="([^"]*\blg-frame-progress--dyn_sections\b[^"]*)"/.exec(html)?.[1];
    expect(classes).toBeDefined();
    ink = stepLabelColours(active, "currentColor", progressColours(classes!)).color;
  } else {
    expect(html).toMatch(field === "background_role" ? /class="[^"]*\blg-frame-header(?: |")/ : /class="[^"]*\blg-progress-fill(?: |")/);
  }
  let important = false;
  for (const style of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)) {
    if (!style[1]!.includes(target)) continue;
    parse(style[1]!).walkRules(rule => {
      if (!rule.selectors.some(selector => selector.endsWith(target) ||
        (active && selector.endsWith(target + "[data-lg-step-on]")) ||
        (!active && label && selector.endsWith(target + ":not([data-lg-step-on])")))) return;
      for (let parent = rule.parent; parent?.type === "atrule"; parent = parent.parent) {
        if (!["media", "container"].includes(parent.name)) continue;
        for (const [, limit, px] of parent.params.matchAll(/(min|max)-width:\s*([\d.]+)px/g)) {
          if (limit === "min" ? width < Number(px) : width > Number(px)) return;
        }
      }
      rule.walkDecls(label ? "color" : "background-color", declaration => {
        if ((label || important) && !declaration.important) return;
        important = !!declaration.important;
        ink = declaration.value;
      });
    });
  }
  return ink;
}

it.each([
  ...[header, fill, ...labels].map(item => ({ ...item, failFrame: false })),
  { ...header, failFrame: true },
])("B1 · versioned $field at 390 and 1280 (frame undo fails $failFrame)", async item => {
  const { field, role, key, colour, failFrame } = item;
  const value = colour.replace("#", "own_");
  const frame = { version: 1, template: "header-footer", ...(item.role === "header_row"
    ? { header: { enabled: true, background_role: value } }
    : { progress: { style: field === "color_role" ? "bar" : "dyn_sections", [field]: value } }) };
  // Give the theme its own edit, independent of the frame colour's storage location.
  const theme = { looks: { headline: { "text.size": 27 } } };
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify(frame), JSON.stringify(theme), FUNNEL);
  const read = async () => {
    const { html, row } = await visitorFrame(FUNNEL);
    const raw = JSON.parse(row.frame_config_json);
    const looks = JSON.parse(row.theme_json ?? "{}").looks;
    const old = raw[field === "background_role" ? "header" : "progress"]?.[field];
    return {
      size: looks?.headline?.["text.size"],
      sources: [old?.replace(/^own_/, "#"), looks?.[role]?.[key]].filter(v => v !== undefined),
      at390: visitorInk(html, field, 390), at1280: visitorInk(html, field, 1280),
    };
  };
  const before = await read();
  expect(before).toEqual({ size: 27, sources: [colour], at390: colour, at1280: colour });

  const send = routerFetch(db);
  const root = "/api/admin/leadgen";
  const themePath = root + "/funnels/" + FUNNEL + "/theme";
  const framePath = root + "/funnels/" + FUNNEL + "/frame";
  const section = root + "/sections/" + SEC.c;
  const tag = async (path: string) => {
    const reply = await send(ADMIN + path + (path === themePath ? "?looks=1" : ""), {
      headers: { "X-Look-Version": "1" },
    });
    expect(reply.status).toBe(200);
    const etag = reply.headers.get("ETag");
    expect(etag).toBeTruthy();
    return etag!;
  };
  const versions = {
    [`funnel:${FUNNEL}`]: await tag(themePath),
    [`frame:${FUNNEL}`]: await tag(framePath),
    [`part:${SEC.c}`]: await tag(section),
  };
  let during: typeof before | undefined;
  // REQUESTS 2393. The versioned frame PUT owns both columns, even on refusal.
  const columns = () => db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL);
  let batch: ReturnType<typeof columns>;
  const undo: { path: string; status: number; movedPeer: boolean }[] = [];
  const race = async (url: string, init: RequestInit) => {
    if (init.method === "GET") return send(url, init);
    const path = new URL(url).pathname;
    const headers = new Headers(init.headers);
    expect.soft(headers.get("X-Look-Version")).toBe("1");
    expect.soft(headers.get("If-Match")).toBe(await tag(path));
    if (path === section) {
      during = await read();
      batch = columns();
      const other = await send(url, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content_json: { components: [{
          id: "sc1", question_id: "sc1", type: "QuestionHeadline", props: { text: "Edited elsewhere" },
        }] } }),
      });
      expect.soft(other.status).toBe(200);
      return send(url, init);
    }
    if (!during) return send(url, init);
    expect.soft(init.method).toBe("PUT");
    expect.soft(JSON.parse(String(init.body))).toEqual({
      restore: { frame_config_json: JSON.stringify(frame), theme_json: JSON.stringify(theme) },
    });
    const peer = path === framePath ? themePath : framePath;
    const previous = await tag(peer);
    const response = failFrame && path === framePath ? new Response(null, { status: 500 }) : await send(url, init);
    undo.push({ path, status: response.status, movedPeer: await tag(peer) !== previous });
    return response;
  };
  const result = await saveLooks([
    { scope: "funnel", targetId: FUNNEL, role: "headline", changes: { "text.size": 33 } },
    { scope: "funnel", targetId: FUNNEL, role, changes: { [key]: "#872341" } },
    { scope: "part", targetId: SEC.c, role: "headline", changes: { "text.size": 31 },
      part: { partType: "QuestionHeadline", partIndex: 0 } },
  ], { scope: "funnel", admin: ADMIN, fetch: race, versions });
  expect(during).toEqual({ size: 33, sources: ["#872341"], at390: "#872341", at1280: "#872341" });
  expect(undo).toEqual([
    { path: framePath, status: failFrame ? 500 : 200, movedPeer: !failFrame },
  ]);
  const after = await read();
  expect.soft(result.conflict).toEqual({ url: section, status: 412, restored: failFrame ? 0 : 2 });
  expect(result.ok).toBe(false);
  if (failFrame) {
    expect(columns()).toEqual(batch);
    expect(after).toEqual(during);
    expect(new Set(result.written.map(w => w.url))).toEqual(new Set([themePath, framePath]));
    expect(result.written.every(w => w.status === 200)).toBe(true);
    expect(result.refused.map(r => [r.targetId, r.role, r.key])).toEqual([[SEC.c, "headline", "text.size"]]);
  } else {
    expect(result.written).toEqual([]);
    expect(after).toEqual(before);
  }
});

// frameColour reads explicit hex overrides. With no override, read the
// header background or the !important rule matching the rendered bar.
async function paint(item: typeof header | typeof fill) {
  const { drawn } = await frameColour(FUNNEL, item);
  if (drawn !== undefined) return drawn;
  const { html } = await visitorFrame(FUNNEL);
  if (item.role === header.role) return /\.lg-header\{background-color:([^;}]+)/.exec(html)?.[1];
  const bar = /\.lg-progress-fill\{background-color:var\(--lg-dyn-role-([\w-]+)/.exec(html)?.[1]
    ?? /class="[^"]*\blg-frame-progress--role-([\w-]+)\b/.exec(html)?.[1];
  const rule = html.split(".lg-frame-progress--role-" + bar + " .lg-progress-fill{background:")[1];
  return rule?.match(/^(#[\da-f]+)!important/i)?.[1];
}

// B1w · A frame saved before the engine move can still carry an older
// colour beside the funnel's own look. Preserve both the drawing and the look.
type Refusal = 412 | 409 | 500 | "disconnect";
type UndoScenario = "both stored" | "restore refused" | "another session" | "frame only";

async function refusedColour(item: typeof header | typeof fill, refusal: Refusal, scenario: UndoScenario) {
  const { role, key, field } = item;
  const other = role === header.role ? fill : header;
  const original = "#112233", changed = "#872341", concurrent = "#527193";
  const frameOnly = scenario === "frame only";
  const frame = {
    version: 1, template: "header-footer",
    header: { enabled: true, background_role: header.colour.replace("#", "own_") },
    ...(!frameOnly && { progress: { style: "bar", color_role: role === fill.role ? "accent" : fill.colour.replace("#", "own_") } }),
  };
  const theme = { looks: { [role]: { [key]: original }, headline: { "text.size": 27 } } };
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify(frame), frameOnly ? null : JSON.stringify(theme), FUNNEL);
  // S0 12:06Z. An old own-hex bar wins with !important until undo moves
  // it into the theme. Use a role so the stored look paints the bar throughout.
  const read = async () => {
    if (role === fill.role) return paint(item);
    const { html } = await visitorFrame(FUNNEL);
    return [390, 1280].map(width => visitorInk(html, field, width));
  };
  const before = await read();
  if (role === fill.role) {
    expect(before).toBe(original);
    expect((await frameColour(FUNNEL, item)).stored).toEqual(["accent", original]);
  } else {
    const initial = frameOnly ? item.colour : original;
    expect(before).toEqual([initial, initial]);
    expect((await frameColour(FUNNEL, item)).stored).toEqual(frameOnly ? [item.colour] : [item.colour, original]);
  }
  if (!frameOnly) expect(await frameColour(FUNNEL, other)).toEqual({ drawn: other.colour, stored: [other.colour] });

  const send = routerFetch(db);
  const root = "/api/admin/leadgen";
  const themePath = root + "/funnels/" + FUNNEL + "/theme";
  const framePath = root + "/funnels/" + FUNNEL + "/frame";
  const section = root + "/sections/" + SEC.c;
  const tag = async (path: string) => {
    const reply = await send(ADMIN + path + (path === themePath ? "?looks=1" : ""), {
      headers: { "X-Look-Version": "1" },
    });
    expect.soft(reply.status).toBe(200);
    const etag = reply.headers.get("ETag");
    expect.soft(etag).toBeTruthy();
    return etag!;
  };
  const versions = {
    [`funnel:${FUNNEL}`]: await tag(themePath),
    [`frame:${FUNNEL}`]: await tag(framePath),
    [`part:${SEC.c}`]: await tag(section),
  };
  const colourEdit = (value: string) => ({ scope: "funnel" as const, targetId: FUNNEL, role, changes: { [key]: value } });
  const requests: string[] = [];
  const undo: string[] = [];
  const columns = () => db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL);
  let batch: ReturnType<typeof columns>;
  let during: typeof before | undefined;
  let frameRestored = false;
  let lastOwnTag: string | undefined;
  const race = async (url: string, init: RequestInit) => {
    const { pathname: path, search } = new URL(url);
    requests.push(init.method + " " + path + search);
    if (init.method === "GET") return send(url, init);
    const headers = new Headers(init.headers);
    expect.soft(headers.get("X-Look-Version")).toBe("1");
    // After the other session saves, only our last acknowledged tag is safe.
    expect.soft(headers.get("If-Match")).toBe(lastOwnTag ?? await tag(path));
    if (path === section) {
      during = await read();
      batch = columns();
      if (refusal === "disconnect") throw new TypeError("Connection lost");
      if (refusal !== 412) return new Response(null, { status: refusal });
      const edit = await send(url, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content_json: { components: [{
          id: "sc1", question_id: "sc1", type: "QuestionHeadline", props: { text: "Edited elsewhere" },
        }] } }),
      });
      expect.soft(edit.status).toBe(200);
      const stale = await send(url, init);
      expect.soft(stale.status).toBe(412);
      return stale;
    }
    if (!during) return send(url, init);
    expect.soft(init.method).toBe("PUT");
    undo.push(path);
    if (scenario === "restore refused" && path === framePath) {
      expect.soft(JSON.parse(String(init.body))).toEqual({
        restore: { frame_config_json: JSON.stringify(frame), theme_json: JSON.stringify(theme) },
      });
      return new Response(null, { status: 412 });
    }
    const response = await send(url, init);
    if (lastOwnTag) expect.soft(response.status).toBe(412);
    if (path === framePath && response.ok) {
      frameRestored = true;
      if (scenario === "another session") {
        lastOwnTag = await tag(themePath);
        const peer = await saveLooks([colourEdit(concurrent)], { scope: "funnel", admin: ADMIN, fetch: send });
        expect.soft(peer.ok).toBe(true);
        expect.soft(await tag(themePath)).not.toBe(lastOwnTag);
      }
    }
    return response;
  };
  const result = await saveLooks([
    colourEdit(changed),
    { scope: "part", targetId: SEC.c, role: "headline", changes: { "text.size": 31 },
      part: { partType: "QuestionHeadline", partIndex: 0 } },
  ], { scope: "funnel", admin: ADMIN, fetch: race, versions });
  expect(during).toEqual(role === fill.role ? changed : [changed, changed]);
  expect(result.ok).toBe(false);
  expect(frameRestored).toBe(scenario !== "restore refused");
  if (!frameOnly) {
    expect(funnelTheme().looks?.headline).toEqual({ "text.size": 27 });
    expect(await frameColour(FUNNEL, other)).toEqual({ drawn: other.colour, stored: [other.colour] });
  }
  if (scenario === "another session") {
    expect(await read()).toEqual(role === fill.role ? concurrent : [concurrent, concurrent]);
    expect(funnelTheme().looks[role][key]).toBe(concurrent);
    return;
  }
  // REQUESTS 2393. Count records restored, independently of the single PUT.
  expect(undo).toEqual([framePath]);
  if (scenario === "restore refused") {
    expect(columns()).toEqual(batch);
    expect(await read()).toEqual(during);
    expect(result.written.map(w => w.url).sort()).toEqual([framePath, themePath]);
    expect(result.conflict).toEqual({ url: section, status: 412, restored: 0 });
    expect(result.refused.map(r => [r.targetId, r.role, r.key])).toEqual([[SEC.c, "headline", "text.size"]]);
    return;
  }
  if (frameOnly) {
    expect(requests).toEqual([
      "GET " + themePath + "?looks=1", "GET " + framePath, "GET " + section,
      "PUT " + themePath, "PUT " + framePath, "PATCH " + section,
      "PUT " + framePath,
    ]);
  }
  expect(result.written).toEqual([]);
  if (refusal === 409 || refusal === 412) {
    expect(result.conflict).toEqual({ url: section, status: refusal, restored: 2 });
  }
  expect.soft(await read()).toEqual(before);
  if (!frameOnly) expect(funnelTheme().looks?.[role]?.[key]).toBe(original);
}

it.each([header, fill].flatMap(item =>
  ([412, 409, 500, "disconnect"] as const).map(refusal => ({ ...item, refusal })),
))("B1 · both stored $field survives $refusal", async item => {
  await refusedColour(item, item.refusal, "both stored");
});

it.each([header, fill])("B1 · both stored $field reports a refused restore", async item => {
  await refusedColour(item, 412, "restore refused");
});

it.each([header, fill])("B1 · both stored $field keeps another session's colour after frame undo", async item => {
  await refusedColour(item, 412, "another session");
});

it("B1 · frame only background_role survives 412 with the original requests", async () => {
  await refusedColour(header, 412, "frame only");
});

it.each(["stored twice", "old field only"].flatMap(start =>
  ([500, "disconnect"] as const).map(refusal => ({ start, refusal })),
))("B1 · applyProposal header from $start survives second theme $refusal", async ({ start, refusal }) => {
  const twice = start === "stored twice";
  const original = "#112233";
  const frame = { version: 1, template: "header-footer", header: { enabled: true, background_role: "own_315478" } };
  const theme = { looks: { [header.role]: { [header.key]: original } } };
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify(frame), twice ? JSON.stringify(theme) : null, FUNNEL);
  const before = await paint(header);
  expect(before).toBe(twice ? original : header.colour);

  const send = routerFetch(db);
  const writes: string[] = [];
  const undoFailures: object[] = [];
  let during: string | undefined;
  const result = await applyProposal({
    ...proposal(),
    theme: { [header.role]: { [header.key]: "#872341" }, headline: { "text.size": 33 } },
    counts: { rules: 2, exceptions: 0, themeKeys: 2, partKeys: 0, unmapped: 0 },
  }, {
    admin: ADMIN, funnelId: FUNNEL, dryRun: false, build: lookSaveBuilder,
    async fetch(url, init) {
      if (init?.method === "PUT") {
        const path = new URL(String(url)).pathname;
        writes.push(path);
        if (writes.length === 3 && path.endsWith("/theme")) {
          during = await paint(header);
          if (refusal === "disconnect") throw new TypeError("Connection lost");
          return new Response(null, { status: refusal });
        }
      }
      return send(url, init);
    },
    log(line) {
      if ("undo_failed" in line) undoFailures.push(line);
    },
  });
  const root = "/api/admin/leadgen/funnels/" + FUNNEL;
  expect(writes.slice(0, 3)).toEqual([root + "/theme", root + "/frame", root + "/theme"]);
  expect(during).toBe("#872341");
  expect(result.ok).toBe(false);
  expect(undoFailures).toEqual([]);
  expect.soft(await paint(header)).toBe(before);
  if (twice) expect(funnelTheme().looks?.[header.role]?.[header.key]).toBe(original);
});

// B1w3 · Later part 412 for header old-only and both-different is covered by
// "B1 · frame only background_role survives 412 with the original requests"
// and "B1 · both stored background_role survives 412", respectively.
const starts = ["look only", "old field only", "both different", "both equal", "neither"] as const;
const frameStarts = ["both different", "old field only"] as const;
it.each([
  ...(["look only", "both equal", "neither"] as const).map(start => ({ ...header, start, refuse: "part" })),
  ...starts.map(start => ({ ...fill, start, refuse: "part" })),
  ...[header, fill].flatMap(item => frameStarts.map(start => ({ ...item, start, refuse: "frame" }))),
])("B1 · $field from $start after $refuse 412", async item => {
  const { role, field, key, start, refuse } = item;
  // The old bar's own_376251 changes paint even at base, so use a role for progress.
  const old = role === fill.role ? "accent" : header.colour.replace("#", "own_");
  const hasOld = start !== "look only" && start !== "neither";
  const look = start === "both equal" ? old.replace(/^own_/, "#")
    : start === "both different" || start === "look only" ? "#112233" : undefined;
  const frame = { version: 1, template: "header-footer", ...(role === header.role
    ? { header: { enabled: true, [field]: hasOld ? old : undefined } }
    : { progress: { style: "bar", [field]: hasOld ? old : undefined } }) };
  const theme = { looks: { headline: { "text.size": 27 }, ...(look && { [role]: { [key]: look } }) } };
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify(frame), JSON.stringify(theme), FUNNEL);
  const before = await paint(item);
  expect(before).toBeTruthy();

  const root = "/api/admin/leadgen";
  const themePath = root + "/funnels/" + FUNNEL + "/theme";
  const framePath = root + "/funnels/" + FUNNEL + "/frame";
  const partPath = root + "/sections/" + SEC.c;
  const target = refuse === "frame" ? framePath : partPath;
  const send = routerFetch(db);
  const requests: string[] = [];
  const undo: string[] = [];
  const undoBodies: unknown[] = [];
  let initialFrameTag: string | null = null;
  let refused = false;
  const race = async (url: string, init: RequestInit) => {
    const { pathname: path, search } = new URL(url);
    requests.push(init.method + " " + path + search);
    if (init.method === "GET") {
      const reply = await send(url, init);
      if (path === framePath) initialFrameTag = reply.headers.get("ETag");
      return reply;
    }
    if (!refused && path === target) {
      expect.soft(funnelTheme().looks?.[role]?.[key]).toBe("#872341");
      if (refuse === "frame") {
        // Replay the revision read before the theme PUT advanced the frame tag.
        const headers = new Headers(init.headers);
        expect.soft(initialFrameTag).toBeTruthy();
        expect.soft(headers.get("If-Match")).not.toBe(initialFrameTag);
        headers.set("If-Match", initialFrameTag!);
        init = { ...init, headers };
      } else {
        const edit = await send(url, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content_json: { components: [{
            id: "sc1", question_id: "sc1", type: "QuestionHeadline", props: { text: "Edited elsewhere" },
          }] } }),
        });
        expect.soft(edit.status).toBe(200);
      }
      const stale = await send(url, init);
      expect.soft(stale.status).toBe(412);
      refused = true;
      return stale;
    }
    const reply = await send(url, init);
    expect.soft(reply.status).toBe(200);
    if (refused) {
      undo.push(init.method + " " + path);
      undoBodies.push(JSON.parse(String(init.body)));
    }
    return reply;
  };
  const result = await saveLooks([
    { scope: "funnel", targetId: FUNNEL, role, changes: { [key]: "#872341" } },
    { scope: "part", targetId: SEC.c, role: "headline", changes: { "text.size": 31 },
      part: { partType: "QuestionHeadline", partIndex: 0 } },
  ], { scope: "funnel", admin: ADMIN, fetch: race });
  const undoFrame = refuse === "part" && start !== "neither";
  // Clause A (m-2). Even a theme-only write must restore both original texts in one PUT.
  const undoRequest = "PUT " + framePath;
  expect(undo).toEqual([undoRequest]);
  if (!undoFrame) expect(undoBodies).toEqual([{
    restore: { frame_config_json: JSON.stringify(frame), theme_json: JSON.stringify(theme) },
  }]);
  if (start !== "both different") {
    expect(requests).toEqual([
      "GET " + themePath + "?looks=1", "GET " + framePath, "GET " + partPath,
      "PUT " + themePath,
      ...(start === "neither" ? [] : ["PUT " + framePath]),
      ...(refuse === "part" ? ["PATCH " + partPath] : []),
      undoRequest,
    ]);
  }
  expect(result.ok).toBe(false);
  expect(result.written).toEqual([]);
  expect(result.conflict).toEqual({ url: target, status: 412, restored: undoFrame ? 2 : 1 });
  expect.soft(await paint(item)).toBe(before);
  if (look) expect(funnelTheme().looks?.[role]?.[key]).toBe(look);
});
