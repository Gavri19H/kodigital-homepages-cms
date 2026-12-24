// B1b (REQUESTS 1771) / INT §10.1. A stale save must leave the other
// editor's design intact, including when the conflict ends a batch.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import admin from "../src/admin/router";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { saveLooks } from "../src/public/leadgen/look/save";
import { ADMIN, FUNNEL, SEC, routerFetch, seed, storedState } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const themePath = `${api}/funnels/${FUNNEL}/theme`;
const saved = {
  id: "sample", name: "Sample",
  roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

let db: SqliteDb;
let kv: KVNamespace;
beforeEach(() => {
  db = seed();
  const cache = makeKvStub();
  cache.store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [saved.id]: saved }));
  kv = cache.kv;
});
afterEach(() => { db.close(); });

function funnelRecord(column: "theme_json" | "frame_config_json") {
  const row = db.prepare("SELECT theme_json, frame_config_json FROM leadgen_funnels WHERE public_id = ?")
    .get(FUNNEL) as Record<typeof column, string | null>;
  return JSON.parse(row[column] ?? "null");
}

function write(method: string, body: unknown, tag?: string): RequestInit {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (tag !== undefined) headers.set("If-Match", tag);
  return { method, headers, body: JSON.stringify(body) };
}

describe.each([
  {
    name: "funnel theme", method: "PUT", path: themePath,
    edits: ["#315478", "#428159", "#753819"].map(brand_primary => {
      const record = { version: 1, palette: { brand_primary } };
      return { body: { theme_json: record }, record };
    }),
    stored: () => funnelRecord("theme_json"),
  },
  {
    name: "funnel frame", method: "PUT", path: `${api}/funnels/${FUNNEL}/frame`,
    edits: ["centered", "minimal", "header-footer"].map(template => {
      const record = { version: 1, template };
      return { body: { frame_config_json: record }, record };
    }),
    stored: () => funnelRecord("frame_config_json"),
  },
  {
    name: "saved theme", method: "PATCH", path: `${api}/themes/${saved.id}`,
    edits: [12, 17, 23].map(padding => {
      const body = { looks: { button: { "box.pad.top": padding } } };
      return { body, record: { ...saved, ...body } };
    }),
    stored: () => getThemeRecord(kv, saved.id),
  },
])("B1b · $method $name", ({ method, path, edits, stored }) => {
  const send = (init?: RequestInit) => admin.request(path, init, { ...env(db), CACHE: kv });
  // S0 ruling 1865 amends 1771. Only opted-in reads and writes participate in version checks.
  function sendVersioned(init?: RequestInit) {
    const headers = new Headers(init?.headers);
    headers.set("X-Look-Version", "1");
    return send({ ...init, headers });
  }

  async function readTag() {
    const read = await sendVersioned();
    expect(read.status).toBe(200);
    const tag = read.headers.get("ETag");
    expect.soft(tag, "GET ETag").toEqual(expect.stringMatching(/\S/));
    // Keep exercising If-Match on the red base even when GET omitted the tag.
    return tag ?? '"missing-etag"';
  }

  it("stores a matching edit and refuses a stale one with 412, preserving the concurrent record", async () => {
    const first = edits[0]!, concurrent = edits[1]!, stale = edits[2]!;
    const initial = await readTag();
    expect((await sendVersioned(write(method, first.body, initial))).status).toBe(200);
    expect(await stored()).toEqual(first.record);

    const opened = await readTag();
    expect((await sendVersioned(write(method, concurrent.body, opened))).status).toBe(200);
    expect(await stored()).toEqual(concurrent.record);
    const refused = await sendVersioned(write(method, stale.body, opened));
    expect.soft(refused.status, "stale If-Match").toBe(412);
    expect(await stored()).toEqual(concurrent.record);
  });

  it("still stores an edit without If-Match", async () => {
    const edit = edits[2]!;
    expect((await send(write(method, edit.body))).status).toBe(200);
    expect(await stored()).toEqual(edit.record);
  });

  it("without the opt-in, reads and writes are as today", async () => {
    const first = edits[0]!, edit = edits[1]!;
    const opened = await readTag();
    expect((await send(write(method, first.body))).status).toBe(200);
    expect(await stored()).toEqual(first.record);

    const read = await send();
    expect(read.status).toBe(200);
    expect.soft(read.headers.get("ETag")).toBeNull();
    const reply = await send(write(method, edit.body, opened));
    expect.soft(reply.status, "stale If-Match without opt-in").toBe(200);
    expect(await stored()).toEqual(edit.record);
  });
});

it("B1b · saveLooks restores both sections when another editor saves the funnel theme before PUT", async () => {
  const send = routerFetch(db);
  const before = storedState(db, { versions: false });
  const concurrent = { looks: { button: { "box.pad.top": 19 } } };
  const writes: number[] = [];
  let readTag: string | null | undefined;
  let sentTag: string | null | undefined;
  let during: number[] | undefined;
  let otherStatus: number | undefined;
  let otherRecord: unknown;
  const race = async (url: string, init: RequestInit) => {
    const theme = new URL(url).pathname === themePath;
    if (init.method === "GET") {
      const response = await send(url, init);
      if (theme) readTag = response.headers.get("ETag");
      return response;
    }
    // Interleave after the last read, even on clients that recheck just before sending.
    if (theme && init.method === "PUT" && otherStatus === undefined) {
      sentTag = new Headers(init.headers).get("If-Match");
      const { sections } = storedState(db);
      during = [SEC.b, SEC.c].map(id => {
        const row = sections.find(section => section.public_id === id);
        return JSON.parse(String(row?.content_json)).components[0].look?.headline?.["text.size"];
      });
      otherStatus = (await send(url, write("PUT", concurrent))).status;
      otherRecord = funnelRecord("theme_json");
    }
    const response = await send(url, init);
    writes.push(response.status);
    return response;
  };

  const part = { partType: "QuestionHeadline", partIndex: 0 };
  const result = await saveLooks([
    { scope: "part", targetId: SEC.b, role: "headline", changes: { "text.size": 31 }, part },
    { scope: "part", targetId: SEC.c, role: "headline", changes: { "text.size": 32 }, part },
    { scope: "funnel", targetId: FUNNEL, role: "button", changes: { "box.pad.top": 11 } },
  ], { scope: "funnel", admin: ADMIN, fetch: race });

  const after = storedState(db, { versions: false });
  expect(during).toEqual([31, 32]);
  expect(otherStatus).toBe(200);
  expect(otherRecord).toEqual(concurrent);
  expect.soft(readTag, "funnel theme GET with looks").toEqual(expect.stringMatching(/\S/));
  expect.soft(sentTag).toBe(readTag);
  expect.soft(writes).toEqual([200, 200, 412, 200, 200]);
  expect.soft(result).toMatchObject({ ok: false, conflict: { url: themePath, status: 412, restored: 2 } });
  expect.soft(funnelRecord("theme_json")).toEqual(concurrent);
  expect(after.sections).toEqual(before.sections);
});

it("Studio save on a funnel with a saved theme", async () => {
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ theme_id: saved.id }), FUNNEL);
  const environment = { ...env(db), CACHE: kv };
  const document = miniDocument(`<div id="lg-quote-editor" data-funnel-public-id="${FUNNEL}">
    <div data-insp-root data-insp-quote-id="61"></div></div>`);
  // Run Studio's own provider so it chooses both the read and write targets and their versions.
  type Provider = {
    read(): Promise<typeof saved>;
    write(record: typeof saved, paths: string[]): Promise<void>;
  };
  const providers = new Map<string, Provider>();
  const inspector = { records: (name: string, provider: Provider) => providers.set(name, provider) };
  const puts: { path: string; status: number }[] = [];
  async function fetch(path: string, init?: RequestInit) {
    const reply = await admin.request(path, init, environment);
    if (init?.method === "PUT") puts.push({ path, status: reply.status });
    return reply;
  }
  runInNewContext(studioRecordsScript(), { window: { __LG_INSPECTOR__: inspector }, document, fetch, URLSearchParams });
  const provider = providers.get("theme")!;
  const opened = await provider.read();
  expect(opened).toMatchObject({ id: saved.id, roles: { brand_primary: saved.roles.brand_primary } });
  const brand_primary = "#483167";
  const edit = { ...opened, roles: { ...opened.roles, brand_primary } };
  try {
    await provider.write(edit, ["roles.brand_primary"]);
  } finally {
    expect(puts).toEqual([{ path: themePath, status: 200 }]);
  }
  expect(funnelRecord("theme_json")).toMatchObject({ theme_id: saved.id, roles: { brand_primary } });
  expect(await getThemeRecord(kv, saved.id)).toEqual(saved);
});

it("theme setting in two windows, both orders: the warning comes again after a good save", async () => {
  type Provider = { read(): Promise<typeof saved>; write(record: typeof saved, paths: string[]): Promise<void> };
  const path = "roles.brand_primary", CLASH = "Someone else changed this setting. Save again to use yours.";
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ theme_id: saved.id }), FUNNEL);
  async function open() {
    const providers = new Map<string, Provider>();
    runInNewContext(studioRecordsScript(), {
      window: { __LG_INSPECTOR__: { records: (name: string, provider: Provider) => providers.set(name, provider) } },
      document: miniDocument(`<div id="lg-quote-editor" data-funnel-public-id="${FUNNEL}"><div data-insp-root data-insp-quote-id="61"></div></div>`),
      fetch: async (url: string, init?: RequestInit) => admin.request(url, init, { ...env(db), CACHE: kv }), URLSearchParams,
    });
    const provider = providers.get("theme")!, record = structuredClone(await provider.read());
    return (value: string) => { record.roles.brand_primary = value; return provider.write(structuredClone(record), [path]).then(() => "", (error: Error) => error.message); };
  }
  const now = () => funnelRecord("theme_json").roles.brand_primary;
  const a = await open(), b = await open();
  expect(await a("#111111")).toBe("");
  expect(await b("#222222")).toBe(CLASH);
  expect(now()).toBe("#111111");
  expect(await b("#222222")).toBe("");
  expect(await b("#232323")).toBe(""); // twice in a row
  expect(await a("#333333")).toBe(CLASH);
  expect(await a("#333333")).toBe("");
  expect(await a("#111111")).toBe(""); // the value b was once told about
  expect(await b("#444444")).toBe(CLASH);
  expect(now()).toBe("#111111");
});

const framePath = `${api}/funnels/${FUNNEL}/frame`;
const upcoming = "state.upcoming.text_colour";
const progressEdit = {
  scope: "funnel" as const, targetId: FUNNEL, role: "progress_label", changes: { [upcoming]: "#634a81" },
};

async function openProgressFrame() {
  const send = routerFetch(db);
  // The editor sees the colour on the frame even though the frame PUT stores it in the theme.
  const frame = { version: 1, template: "header-footer", progress: { style: "dyn_sections", label_upcoming: "own_513765" } };
  const response = await send(ADMIN + framePath, write("PUT", { frame_config_json: frame }));
  expect(response.status).toBe(200);
  expect(funnelRecord("theme_json").looks.progress_label[upcoming]).toBe("#513765");
  return send;
}

it("frame restore never overwrites another editor's theme value", async () => {
  const send = await openProgressFrame();
  const colour = "#786493";
  const concurrent = { looks: { progress_label: { [upcoming]: colour } } };
  const writes: { path: string; status: number }[] = [];
  let otherStatus: number | undefined;
  let beforeConflict: string | undefined;
  const race = async (url: string, init: RequestInit) => {
    if (init.method !== "PUT") return send(url, init);
    const path = new URL(url).pathname;
    // Both records have been saved. Interleave just before the next theme write, after any recheck.
    if (path === themePath && writes.some(w => w.path === framePath) && otherStatus === undefined) {
      beforeConflict = funnelRecord("theme_json").looks.progress_label[upcoming];
      otherStatus = (await send(url, write("PUT", concurrent))).status;
    }
    const response = await send(url, init);
    writes.push({ path, status: response.status });
    return response;
  };
  const result = await saveLooks([
    progressEdit,
    { scope: "funnel", targetId: FUNNEL, role: "button", changes: { "box.pad.top": 16 } },
  ], { scope: "funnel", admin: ADMIN, fetch: race });

  expect(writes.slice(0, 3)).toEqual([
    { path: themePath, status: 200 }, { path: framePath, status: 200 }, { path: themePath, status: 412 },
  ]);
  expect(beforeConflict).toBe(progressEdit.changes[upcoming]);
  expect(otherStatus).toBe(200);
  expect.soft(result).toMatchObject({ ok: false, conflict: { url: themePath, status: 412, restored: 0 } });
  expect(funnelRecord("theme_json").looks.progress_label[upcoming]).toBe(colour);
});

it("versions are per record", async () => {
  const send = await openProgressFrame();
  const options = { scope: "funnel" as const, admin: ADMIN, fetch: send };
  // Open through saveLooks so the reads follow the same version negotiation as a real save.
  const opened = new Map<string, string>();
  await saveLooks([progressEdit], { ...options, dryRun: true, async fetch(url, init) {
    const response = await send(url, init);
    opened.set(new URL(url).pathname, response.headers.get("ETag")!);
    return response;
  } });
  const theme = opened.get(themePath)!, frame = opened.get(framePath)!;
  const themeKey = `funnel:${FUNNEL}`, frameKey = `frame:${FUNNEL}`;
  // B1b m4: the theme and frame share an ID but each has its own ETag.
  const versions = { [themeKey]: theme, [frameKey]: frame };
  const result = await saveLooks([progressEdit], { ...options, versions });
  expect(result.conflict).toBeUndefined();
  expect(result).toMatchObject({ ok: true, refused: [], written: [
    { url: themePath, status: 200 }, { url: framePath, status: 200 },
  ] });
  expect(funnelRecord("theme_json").looks.progress_label[upcoming]).toBe(progressEdit.changes[upcoming]);

  // N3: supply both keys so only the record given the other's ETag conflicts.
  const read = { headers: { "X-Look-Version": "1" } };
  const currentTheme = (await send(ADMIN + themePath, read)).headers.get("ETag")!;
  const currentFrame = (await send(ADMIN + framePath, read)).headers.get("ETag")!;
  const next = { ...progressEdit, changes: { [upcoming]: "#836592" } };
  const current = { [themeKey]: currentTheme, [frameKey]: currentFrame };
  for (const [key, wrong, url] of [[themeKey, currentFrame, themePath], [frameKey, currentTheme, framePath]] as const) {
    const refused = await saveLooks([next], { ...options, versions: { ...current, [key]: wrong } });
    expect(refused).toMatchObject({ ok: false, conflict: { url, status: 412 } });
    expect(funnelRecord("theme_json").looks.progress_label[upcoming]).toBe(progressEdit.changes[upcoming]);
  }
});

it("B1b · an unknown versions key is refused", async () => {
  const send = routerFetch(db);
  const url = ADMIN + themePath;
  const opened = await send(url, { headers: { "X-Look-Version": "1" } });
  expect(opened.status).toBe(200);
  const tag = opened.headers.get("ETag");
  expect(tag).toBeTruthy();

  const concurrent = { looks: { button: { "box.pad.top": 22 } } };
  expect((await send(url, write("PUT", concurrent))).status).toBe(200);
  expect(funnelRecord("theme_json")).toEqual(concurrent);

  // The original INT §10.1 targetId alone cannot identify which record was opened.
  const versions: Record<string, string> = { [FUNNEL]: tag! };
  const result = await saveLooks([{
    scope: "funnel", targetId: FUNNEL, role: "button", changes: { "box.pad.top": 9 },
  }], { scope: "funnel", admin: ADMIN, fetch: send, versions });
  expect.soft(result).toMatchObject({ ok: false, written: [] });
  expect.soft(result.refused).toContainEqual(expect.objectContaining({ reason: expect.stringContaining(FUNNEL) }));
  expect(funnelRecord("theme_json")).toEqual(concurrent);
});
