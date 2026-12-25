// B1, REQUESTS 2310. A refused batch must give back the design that was there
// before it started. Read SQLite independently of the editor's projected frame.
import { isDeepStrictEqual } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyProposal, lookSaveBuilder } from "../scripts/looks-copy/apply-proposal";
import { progressColours, stepLabelColours } from "../src/public/leadgen/dynamic/l6/progress-colours";
import type { LookChange, Looks, SaveLooksResult } from "../src/public/leadgen/look/foundation";
import { saveLooks } from "../src/public/leadgen/look/save";
import { todayRenderer } from "./helpers/dyn-look-base";
import { ADMIN, FUNNEL, routerFetch, SEC, seed, storedState } from "./helpers/dyn-look-s6-apply";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const root = "/api/admin/leadgen/funnels/" + FUNNEL;
const themePath = root + "/theme";
const framePath = root + "/frame";
const sectionPath = "/api/admin/leadgen/sections/" + SEC.c;
const fill = "box.fill.colour";
const size = "text.size";
const header = { header: { enabled: true, background_role: "own_315478" } };
const headline = { scope: "funnel", targetId: FUNNEL, role: "headline", changes: { [size]: 33 } } as const;
const recolour = { ...headline, role: "header_row", changes: { [fill]: "#872341" } };
const part = { ...headline, scope: "part", targetId: SEC.c, part: { partType: "QuestionHeadline", partIndex: 0 } } as const;

let db: SqliteDb;
let send: typeof fetch;
beforeEach(() => {
  db = seed();
  send = routerFetch(db);
});
afterEach(() => { db.close(); });

function start(fields: object, looks?: Looks) {
  const frame = { version: 1, template: "header-footer", ...fields };
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify(frame), looks ? JSON.stringify({ looks }) : null, FUNNEL);
  return records();
}

function funnel() {
  return db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as {
    id: number; quote_id: number; frame_config_json: string; theme_json: string | null;
  };
}

function records() {
  const row = funnel();
  return {
    frame: JSON.parse(row.frame_config_json) as Record<string, unknown>,
    theme: JSON.parse(row.theme_json ?? "null") as { looks?: Looks } | null,
  };
}

async function page() {
  const row = funnel();
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ?").get(row.id);
  const visitor = await todayRenderer();
  const input = await visitor.resolve(env(db).DB, {
    site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id,
  }, row, variant);
  return visitor.page(input, null);
}

// Read the visitor page as in save-entry. Follow the matching background
// rule, the step script's label paint or the mobile progress order rule.
function drawn(html: string, role: string, key: string) {
  const classes = /class="([^"]*\blg-frame-progress\b[^"]*)" data-frame-region="progress"/.exec(html)?.[1];
  let colour: string | undefined;
  if (role === "header_row") {
    expect(html).toMatch(/class="[^"]*\blg-frame-header(?: |")/);
    colour = /\.lg-frame-header(?![\w-])[^{<>}]*\{[^}]*background-color:([^!;}]+)/.exec(html)?.[1];
  } else if (role === "progress_fill") {
    expect(html).toMatch(/class="[^"]*\blg-progress-fill(?: |")/);
    const bar = /lg-frame-progress--role-([\w-]+)/.exec(classes!)?.[1];
    colour = /\.lg-progress-fill\{background-color:([^!;}]+)/.exec(html)?.[1]
      ?? html.split(".lg-frame-progress--role-" + bar + " .lg-progress-fill{background:")[1]?.split("!")[0];
  } else if (role === "progress_label") {
    expect(classes).toContain("lg-frame-progress--dyn_sections");
    const active = key === "state.picked.text_colour";
    const state = active ? "[data-lg-step-on]" : ":not([data-lg-step-on])";
    colour = html.split("[data-lg-progress-label]" + state + "{color:")[1]?.split("!")[0]
      ?? stepLabelColours(active, "currentColor", progressColours(classes!)).color;
  } else {
    expect(classes).toContain("lg-frame-progress--bar");
    const position = /class="[^"]*\blg-frame--m-progress-([\w-]+)/.exec(html)?.[1];
    const rule = html.split(".lg-frame--m-progress-" + position + " .lg-frame-progress")[1];
    return /^[^{]*\{order:(-?\d+)/.exec(rule ?? "")?.[1];
  }
  const token = /^var\((--[\w-]+)\)$/.exec(colour ?? "")?.[1];
  return token ? html.split(token + ":")[1]?.split(/[;}]/)[0] : colour;
}

// N1. Failed, unsent and restored edits are refused. A retained edit is reported in written.
function expectNamed(result: SaveLooksResult, edits: LookChange[]) {
  const names = result.refused.map(r => [r.scope, r.targetId, r.role, r.key, r.part]);
  const expected = edits.flatMap(e => Object.keys(e.changes).map(key => [e.scope, e.targetId, e.role, key, e.part]));
  expect.soft(names, "refused must name each unsaved edit once").toEqual(expect.arrayContaining(expected));
  expect.soft(names).toHaveLength(expected.length);
}

const scenarios = [
  { name: "header own colour", fields: header, role: "header_row", key: fill, value: "#315478" },
  { name: "header role", fields: { header: { enabled: true, background_role: "accent" } },
    role: "header_row", key: fill, value: "accent" },
  { name: "progress.color_role", fields: { progress: { style: "bar", color_role: "accent" } },
    role: "progress_fill", key: fill, value: "accent" },
  { name: "progress.label_active", fields: { progress: { style: "dyn_sections", label_active: "accent" } },
    role: "progress_label", key: "state.picked.text_colour", value: "accent" },
  { name: "progress.label_upcoming", fields: { progress: { style: "dyn_sections", label_upcoming: "accent" } },
    role: "progress_label", key: "state.upcoming.text_colour", value: "accent" },
  { name: "mobile.progress_position", fields: { header: { enabled: true }, progress: { style: "bar" },
    mobile: { progress_position: "top" } }, role: "progress_row", key: "place.region@phone", value: "top" },
] as const;

const failures = [500, 409, 412, "disconnect"] as const;
type Failure = typeof failures[number];

// Replay the actual revision from before the first PUT. The router itself
// rejects the stale write, without a concurrent change to the baseline.
function refusal(failure: Failure, url: string, init: RequestInit, opened: string | null) {
  if (failure === "disconnect") throw new TypeError("Connection lost");
  if (failure !== 412) return new Response(null, { status: failure });
  const headers = new Headers(init.headers);
  if (!opened) throw new Error("Expected a versioned theme read");
  headers.set("If-Match", opened);
  return send(url, { ...init, headers });
}

describe.each(scenarios)("B1 · $name", ({ fields, role, key, value }) => {
  // BASE red for a repeated value (the old field disappears), green for
  // a different one. Both must preserve the original setting after a fix.
  it.each(failures.flatMap(failure => [
    { failure, edit: "same", next: value },
    { failure, edit: "different", next: value === "top" ? "under_header" : "#872341" },
  ]))("$edit value, later theme $failure", async ({ failure, edit, next }) => {
    const before = start(fields);
    const initial = drawn(await page(), role, key);
    expect(initial).toBe(value === "top" ? "-2" : value === "accent" ? "#E85D26" : value);
    const changes = [{ ...headline, role, changes: { [key]: next } }, headline];
    let opened: string | null = null;
    let during: ReturnType<typeof records> | undefined;
    let refused: number | "disconnect" | undefined;
    const result = await saveLooks(changes, { scope: "funnel", admin: ADMIN, async fetch(url, init) {
      const theme = new URL(url).pathname === themePath;
      if (theme && init.method === "PUT" && !during && JSON.parse(String(init.body)).looks?.headline) {
        during = records();
        if (failure === "disconnect") refused = failure;
        const reply = await refusal(failure, url, init, opened);
        refused = reply.status;
        return reply;
      }
      const reply = await send(url, init);
      if (theme && init.method === "GET") opened ??= reply.headers.get("ETag");
      return reply;
    } });
    expect(refused).toBe(failure);
    if (failure === 412) expect(opened).toBeTruthy();
    expect(during?.theme?.looks?.[role]?.[key], "stored before the later refusal").toBe(next);
    expect(during?.frame).not.toEqual(before.frame);
    expect(result).toMatchObject({ ok: false, written: [] });
    expectNamed(result, changes);
    if (failure === 409 || failure === 412) {
      expect.soft(result.conflict).toEqual({ url: themePath, status: failure, restored: 2 });
    }
    const after = records();
    expect.soft(drawn(await page(), role, key), "visitor after refusal").toBe(initial);
    if (edit === "same" || isDeepStrictEqual(after, before)) {
      expect.soft(after, "the original frame and theme").toEqual(before);
    } else {
      // The different-value control can put the original setting back as a
      // single look. Upcoming labels also carry their explicit full opacity.
      const restored = { [key]: value, ...(key === "state.upcoming.text_colour" && { "state.upcoming.opacity": 1 }) };
      expect(after).toEqual({ frame: during!.frame, theme: { looks: { [role]: restored } } });
    }
  });
});

// BASE red for the repeated colour through the copy tool too. After a fix,
// retry still contains both edits and the old field is still the only source.
it("B1 · applyProposal preserves the repeated header and offers the whole batch for retry", async () => {
  const before = start(header);
  const same = { ...recolour, changes: { [fill]: "#315478" } };
  let failed = false;
  const result = await applyProposal({
    version: 1, funnel: FUNNEL, theme: { header_row: same.changes, headline: headline.changes },
    parts: [], unmapped: [], counts: { rules: 2, exceptions: 0, themeKeys: 2, partKeys: 0, unmapped: 0 },
  }, {
    admin: ADMIN, funnelId: FUNNEL, dryRun: false, build: lookSaveBuilder, log() {},
    async fetch(url, init) {
      if (!failed && init?.method === "PUT" && new URL(String(url)).pathname === themePath &&
          JSON.parse(String(init.body)).looks?.headline) {
        failed = true;
        return new Response(null, { status: 500 });
      }
      return send(url, init);
    },
  });
  expect(failed).toBe(true);
  expect(result).toMatchObject({ ok: false, skipped: [], retry: [same, headline] });
  expect.soft(drawn(await page(), same.role, fill), "visitor after refused proposal").toBe("#315478");
  expect(records()).toEqual(before);
});

// BASE and fixed green. A refusal on the first write has nothing to undo.
it("B1 · first write refused, zero restored", async () => {
  const before = start(header);
  let refused = false;
  const edits = [recolour, headline];
  const result = await saveLooks(edits, { scope: "funnel", admin: ADMIN, async fetch(url, init) {
    if (!refused && init.method === "PUT") {
      refused = true;
      return new Response(null, { status: 409 });
    }
    return send(url, init);
  } });
  expect(refused).toBe(true);
  expect(result).toMatchObject({ ok: false, conflict: { status: 409, restored: 0 }, written: [] });
  expectNamed(result, edits);
  expect(records()).toEqual(before);
});

// BASE red. The old frame colour overwrites #112233 and both records are
// counted as restored. After a fix the final store decides what can be counted.
it("B1 · cut frame undo body cannot conceal an unrestored record", async () => {
  const before = start(header, { header_row: { [fill]: "#112233" } });
  expect(drawn(await page(), recolour.role, fill)).toBe("#112233");
  let failed = false;
  let cut = false;
  const edits = [recolour, headline];
  const result = await saveLooks(edits, { scope: "funnel", admin: ADMIN, async fetch(url, init) {
    const path = new URL(url).pathname;
    if (!failed && path === themePath && init.method === "PUT" && JSON.parse(String(init.body)).looks?.headline) {
      failed = true;
      return new Response(null, { status: 409 });
    }
    const reply = await send(url, init);
    if (failed && !cut && path === framePath && init.method === "PUT" && reply.ok) {
      cut = true;
      return new Response(new ReadableStream({
        start(controller) { controller.error(new TypeError("Connection lost after headers")); },
      }), { status: reply.status, headers: reply.headers });
    }
    return reply;
  } });
  expect(cut).toBe(true);
  expect(result).toMatchObject({ ok: false, conflict: { status: 409, url: themePath } });
  const after = records();
  const missing = [];
  if (!isDeepStrictEqual(after.frame, before.frame)) missing.push(framePath);
  if (!isDeepStrictEqual(after.theme, before.theme)) missing.push(themePath);
  expect.soft(result.conflict?.restored, "count only records that came back").toBe(2 - missing.length);
  expect.soft(result.written.map(w => w.url).sort(), "name each unrestored record").toEqual(missing.sort());
  expectNamed(result, missing.length === 2 ? [headline] : edits);
  if (!missing.length) expect(drawn(await page(), recolour.role, fill)).toBe("#112233");
});

// BASE red. The frame never changed the headline but a subsequent theme
// frame undo still changes the header after the theme undo fails.
// REQUESTS 2393 keeps the header colour and headline size together.
it.each(["old field only", "stored twice"])("B1 · failed undo keeps both batch values and reports both records (%s)", async startWith => {
  const twice = startWith === "stored twice";
  start(header, { headline: { [size]: 27 }, ...(twice && { header_row: { [fill]: "#112233" } }) });
  const button = { ...headline, role: "button", changes: { "box.pad.top": 13 } };
  const edits = [headline, recolour, part, button];
  function columns() {
    const { frame_config_json, theme_json } = funnel();
    return { frame_config_json, theme_json };
  }
  async function visitorValues() {
    const html = await page();
    return {
      header: drawn(html, recolour.role, fill),
      headline: /h2\.lg-text-heading\{[^}]*font-size:([^!;}]+)/.exec(html)?.[1],
    };
  }
  let batch: ReturnType<typeof columns> | undefined;
  let visible: Awaited<ReturnType<typeof visitorValues>> | undefined;
  let failedUndo = false;
  const later: ReturnType<typeof columns>[] = [];
  const result = await saveLooks(edits, { scope: "funnel", admin: ADMIN, async fetch(url, init) {
    const path = new URL(url).pathname;
    if (!batch && path === sectionPath && init.method === "PATCH") {
      batch = columns();
      visible = await visitorValues();
      return new Response(null, { status: 409 });
    }
    const write = init.method && !["GET", "HEAD", "OPTIONS"].includes(init.method);
    if (batch && !failedUndo && write && (path === framePath || path === themePath)) {
      failedUndo = true;
      return new Response(null, { status: 500 });
    }
    const reply = await send(url, init);
    if (batch && write) later.push(columns());
    return reply;
  } });
  expect(failedUndo).toBe(true);
  expect(visible).toEqual({ header: "#872341", headline: "33px" });
  for (const stored of later) {
    expect.soft(stored, "later write changed the batch after failed undo").toEqual(batch);
  }
  expect.soft(columns(), "both raw columns must retain the batch").toEqual(batch);
  expect.soft(await visitorValues(), "visitor after failed undo").toEqual(visible);
  expect.soft(result).toMatchObject({ ok: false, conflict: { status: 409, url: sectionPath, restored: 0 } });
  expect.soft(new Set(result.written.map(w => w.url))).toEqual(new Set([framePath, themePath]));
  expectNamed(result, [part, button]);
});

// N7. BASE red: a successful write followed by a lost response disappears
// from written even though the change remains. A fix can restore or report it.
it.each([
  { name: "theme", path: themePath, edit: headline },
  { name: "section", path: sectionPath, edit: part },
  { name: "frame", path: framePath, edit: recolour },
])("B1 · N7 lost response after storing the $name", async ({ path, edit }) => {
  start(header, { headline: { [size]: 27 } });
  const snapshot = (): Record<string, unknown> => {
    const { frame, theme } = records();
    return { [themePath]: theme, [framePath]: frame, [sectionPath]: storedState(db, { versions: false }).sections };
  };
  const before = snapshot();
  let committed: ReturnType<typeof snapshot> | undefined;
  const result = await saveLooks([edit], { scope: "funnel", admin: ADMIN, async fetch(url, init) {
    const reply = await send(url, init);
    if (!committed && new URL(url).pathname === path && init.method !== "GET" && reply.ok) {
      committed = snapshot();
      throw new TypeError("Connection lost after commit");
    }
    return reply;
  } });
  expect(committed).toBeDefined();
  expect(committed![path], "the router actually stored the edit").not.toEqual(before[path]);
  const after = snapshot();
  const remaining = Object.keys(before).filter(url => !isDeepStrictEqual(before[url], after[url]));
  expect(result.ok).toBe(false);
  expect.soft(result.written.map(w => w.url).sort(), "committed changes must not disappear from written").toEqual(remaining.sort());
  // N1: the lost response makes this the failed step even when its record remains written.
  expectNamed(result, [edit]);
});

// B195. Two records in one press: the section is stored, the theme refused, and the answer of the section's undo is lost.
it.each([
  { name: "undo stored, its answer lost", stored: true, readable: true, back: true, listed: [] },
  { name: "undo stored, its answer and the look afterwards lost", stored: true, readable: false, back: true, listed: [0] },
  { name: "undo never arrived", stored: false, readable: true, back: false, listed: [200] },
  { name: "undo answered", stored: true, readable: true, answered: true, back: true, listed: [] },
])("B195 · $name", async ({ stored, readable, answered, back, listed }) => {
  start(header, { headline: { [size]: 27 } });
  const section = () => JSON.stringify(storedState(db, { versions: false }).sections);
  const before = section();
  let writes = 0, lost = false;
  const result = await saveLooks([part, headline], { scope: "funnel", admin: ADMIN, async fetch(url, init) {
    const path = new URL(url).pathname, get = init.method === "GET";
    if (path === themePath && !get) return new Response(null, { status: 500 });
    if (path !== sectionPath) return send(url, init);
    if (get) { if (lost && !readable) throw new TypeError("Connection lost"); return send(url, init); }
    if (++writes === 1 || answered) return send(url, init);
    lost = true;
    if (stored) expect((await send(url, init)).ok).toBe(true);
    throw new TypeError("Connection lost after commit");
  } });
  expect(writes).toBe(2);
  expect(section() === before).toBe(back);
  expect(result.ok).toBe(false);
  expect(result.written.filter(w => w.url === sectionPath).map(w => w.status)).toEqual(listed);
});
