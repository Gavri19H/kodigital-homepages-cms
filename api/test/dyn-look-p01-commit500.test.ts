// M-2. A funnel refresh runs after the row commits. A section PATCH uses a single batch.
import { afterEach, beforeEach, expect, it } from "vitest";
import { saveLooks, type LookChange, type SaveLooksOptions } from "../src/public/leadgen/look/save";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import type { SqliteDb } from "./helpers/x06-a2-sqlite";

const root = "/api/admin/leadgen/funnels/" + FUNNEL;
const theme = root + "/theme";
const frame = root + "/frame";
const section = "/api/admin/leadgen/sections/" + SEC.c;
const original = {
  version: 1, template: "centered", section_slot: { padding: "s", card: "bare" },
  header: { enabled: true, background_role: "own_315478" },
};
const headline: LookChange = { scope: "funnel", targetId: FUNNEL, role: "headline", changes: { "text.size": 31 } };
const colour: LookChange = { ...headline, role: "header_row", changes: { "box.fill.colour": "#872341" } };
const part: LookChange = { ...headline, scope: "part", targetId: SEC.c,
  part: { partType: "QuestionHeadline", partIndex: 0 }, changes: { "text.size": 33 } };

let db: SqliteDb;
beforeEach(() => {
  db = seed();
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = NULL WHERE public_id = ?")
    .run(JSON.stringify(original), FUNNEL);
});
afterEach(() => db.close());

function pair() {
  return db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?")
    .get(FUNNEL) as { frame_config_json: string; theme_json: string | null };
}
const content = () => db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.c);
const looks = () => JSON.parse(pair().theme_json!).looks;

const refresh = "BEFORE UPDATE OF content_version ON leadgen_funnel_variants";
const beforeStore = "BEFORE UPDATE ON leadgen_funnels";
const sectionBatch = "AFTER UPDATE OF content_json ON leadgen_sections";
type Fault = typeof refresh | typeof beforeStore | typeof sectionBatch | 400 | 412 | 503;

async function run(edits: LookChange[], faults: Map<string, Fault>, clearOld?: SaveLooksOptions["clearOld"],
  afterFailure?: () => Promise<void>) {
  const send = routerFetch(db);
  const writes: [string, number][] = [];
  const reads: string[] = [];
  const result = await saveLooks(edits, {
    scope: "funnel", admin: ADMIN, clearOld,
    async fetch(url, init) {
      const path = new URL(url).pathname;
      if (init.method === "GET") {
        if (writes.length) reads.push(path);
        return send(url, init);
      }
      const fault = faults.get(path);
      faults.delete(path);
      if (fault === 412) {
        const headers = new Headers(init.headers);
        headers.set("If-Match", '"stale"');
        init = { ...init, headers };
      } else if (fault === 400) init = { ...init, body: "{}" };
      // Limit the SQLite failure to this request so a later undo can succeed.
      if (typeof fault === "string") db.prepare(`CREATE TEMP TRIGGER fail_once ${fault}
        BEGIN SELECT RAISE(FAIL, 'M-2 simulated database failure'); END`).run();
      let reply: Response;
      try {
        reply = await send(url, init);
      } finally {
        if (typeof fault === "string") db.prepare("DROP TRIGGER fail_once").run();
      }
      if (fault === 503 && reply.ok) reply = new Response(null, { status: 503 });
      writes.push([path, reply.status]);
      if (reply.status >= 500) await afterFailure?.();
      return reply;
    },
  });
  expect(result.ok).toBe(false);
  expect(result.refused.length).toBeGreaterThan(0);
  const status = writes.find(([, code]) => code >= 400)![1];
  expect(result.refused[0]!.reason).toBe(`Could not save the changes (${status}). Reload and retry.`);
  return { result, writes, reads, retained: result.written.map(w => w.url).sort() };
}

it("reports both columns after the frame PUT commits and refresh fails", async () => {
  const { writes, retained } = await run([colour, headline], new Map([[frame, refresh]]));
  expect(looks()).toEqual({ header_row: colour.changes });
  expect(JSON.parse(pair().frame_config_json)).toEqual({ ...original, header: { enabled: true } });
  expect(retained).toEqual([frame, theme]);
  expect(writes).toEqual([[theme, 200], [frame, 500]]);
});

it.each([500, 503] as const)("reports the theme stored before a %i reply", async status => {
  const { writes, retained } = await run([headline], new Map([[theme, status === 500 ? refresh : 503]]));
  expect(writes).toEqual([[theme, status]]);
  expect(looks()).toEqual({ headline: headline.changes });
  expect(retained).toEqual([theme]);
});

it("reports the stored theme and leaves clearOld unsent after a 500", async () => {
  const before = { "part-headline": { "props.dyn.title_appearance.size_px": 28 } };
  db.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json, updated_at)
    VALUES (61, 'part_looks', ?, 'fixture')`).run(JSON.stringify(before));
  const { writes, retained } = await run([headline], new Map([[theme, refresh]]), { quoteId: 61, before, after: {} });
  expect(writes).toEqual([[theme, 500]]);
  expect(looks()).toEqual({ headline: headline.changes });
  expect(db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 61 AND area = 'part_looks'").get())
    .toEqual({ json: JSON.stringify(before) });
  expect(retained).toEqual([theme]);
});

it.each([frame, theme])("undoes earlier writes on a 500 before storage at %s", async path => {
  const before = pair(), oldContent = content();
  const { writes, retained } = await run([part, colour], new Map([[path, beforeStore]]));
  expect(writes).toEqual(path === frame
    ? [[section, 200], [theme, 200], [frame, 500], [frame, 200], [section, 200]]
    : [[section, 200], [theme, 500], [section, 200]]);
  expect(pair()).toEqual(before);
  expect(content()).toEqual(oldContent);
  expect(retained).toEqual([]);
});

it("undoes an independent earlier section when the later theme commits despite a 500", async () => {
  const before = content();
  const { writes, retained } = await run([part, headline], new Map([[theme, refresh]]));
  expect(writes).toEqual([[section, 200], [theme, 500], [section, 200]]);
  expect(content()).toEqual(before);
  expect(looks()).toEqual({ headline: headline.changes });
  expect(retained).toEqual([theme]);
});

it("counts an undo that restored both texts before its refresh returned 500", async () => {
  const before = pair();
  const { writes, result, retained } = await run([headline, part], new Map<string, Fault>([[section, 412], [frame, refresh]]));
  expect(writes).toEqual([[theme, 200], [section, 412], [frame, 500]]);
  expect(pair()).toEqual(before);
  expect(retained).toEqual([]);
  expect(result.conflict).toEqual({ url: section, status: 412, restored: 1 });
});

async function editorPut(path: string, body: object) {
  const reply = await routerFetch(db)(ADMIN + path, { method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body) });
  expect(reply.status).toBe(200);
}

it("reports both records when another editor changes a different role and frame value after a frame 500", async () => {
  let other: ReturnType<typeof pair> | undefined;
  const { writes, result } = await run([colour], new Map([[frame, refresh]]), undefined, async () => {
    await editorPut(theme, { looks: { ...looks(), headline: headline.changes } });
    await editorPut(frame, { frame_config_json: { ...JSON.parse(pair().frame_config_json),
      section_slot: { padding: "m", card: "bare" } } });
    other = pair();
  });
  expect(pair()).toEqual(other);
  expect(looks()).toEqual({ header_row: colour.changes, headline: headline.changes });
  expect(JSON.parse(pair().frame_config_json)).toEqual({ ...original, header: { enabled: true },
    section_slot: { padding: "m", card: "bare" } });
  expect(writes).toEqual([[theme, 200], [frame, 500]]);
  expect(result.written).toEqual([{ url: theme, status: 200 }, { url: frame, status: 0 }]);
});

it("reports the theme when another editor changes a different role after a theme 500", async () => {
  // Clearing the legacy background sends the whole theme, including its looks.
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ button_defaults: { background_role: "own_315478" } }), FUNNEL);
  let other: ReturnType<typeof pair> | undefined;
  const { writes, result } = await run([{ ...colour, role: "button" }], new Map([[theme, refresh]]), undefined, async () => {
    await editorPut(theme, { looks: { ...looks(), headline: headline.changes } });
    other = pair();
  });
  expect(pair()).toEqual(other);
  expect(looks()).toEqual({ button: colour.changes, headline: headline.changes });
  expect(writes).toEqual([[theme, 500]]);
  expect(result.written).toEqual([{ url: theme, status: 0 }]);
});

// A changed record may hold our write even when the editor replaced the entire value.
it("reports the uncertain theme without overwriting another editor's replacement between the 500 and GET", async () => {
  let otherStatus: number | undefined;
  const { writes, reads, result } = await run([headline], new Map([[theme, refresh]]), undefined, async () => {
    otherStatus = (await routerFetch(db)(ADMIN + theme, { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ looks: { headline: { "text.size": 42 } } }) })).status;
  });
  expect(otherStatus).toBe(200);
  expect(looks()).toEqual({ headline: { "text.size": 42 } });
  expect(writes).toEqual([[theme, 500]]);
  expect(result.written).toEqual([{ url: theme, status: 0 }]);
  expect(reads).toEqual([theme]);
});

it.each([frame, theme])("reports both records when another editor replaces %s after a frame 500", async path => {
  const body = path === frame
    ? { frame_config_json: { ...original, section_slot: { padding: "m", card: "bare" }, header: { enabled: true } } }
    : { looks: { header_row: { "box.fill.colour": "#112233" } } };
  let otherStatus: number | undefined;
  let other: ReturnType<typeof pair> | undefined;
  const { writes, result } = await run([colour], new Map([[frame, refresh]]), undefined, async () => {
    otherStatus = (await routerFetch(db)(ADMIN + path, { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body) })).status;
    other = pair();
  });
  expect(otherStatus).toBe(200);
  expect(pair()).toEqual(other);
  expect(writes).toEqual([[theme, 200], [frame, 500]]);
  expect(result.written).toEqual([{ url: theme, status: 200 }, { url: frame, status: 0 }]);
});

it("reports no section after a 500 rolls back the PATCH batch", async () => {
  const before = content();
  const { writes, retained } = await run([part], new Map([[section, sectionBatch]]));
  expect(writes).toEqual([[section, 500]]);
  expect(content()).toEqual(before);
  expect(retained).toEqual([]);
});

it.each([412, 400] as const)("keeps the %i refusal without a read-back", async status => {
  const before = pair();
  const { writes, reads, result, retained } = await run([colour], new Map([[frame, status]]));
  expect(writes).toEqual([[theme, 200], [frame, status], [frame, 200]]);
  expect(reads).toEqual([]);
  expect(pair()).toEqual(before);
  expect(retained).toEqual([]);
  expect(result.conflict).toEqual(status === 412 ? { url: frame, status, restored: 1 } : undefined);
});
