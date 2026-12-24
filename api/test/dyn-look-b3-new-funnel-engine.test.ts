// A new, empty funnel is born on the newer engine: every route that makes one stores theme_json.engine = "dyn", so the
// first section with a newer part is not refused by the engine guard ("This save would switch the funnel's engine").
// A funnel stored before that, without the marker, keeps the older engine and its guard; a copy keeps its source's.
// Real admin router over a local database with every migration; all names are made up.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { funnelEngines } from "../src/public/leadgen/look/engine-guard";
import { readEngineMarker } from "../src/public/leadgen/look/engine";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const API = "/api/admin/leadgen";
const NEXT = { type: "ContinueButton", question_id: "next" };
const BIG_NUMBER = { type: "BigNumber", question_id: "figure", props: { number: { num: 150 } } };
type Funnel = { id: number; quote_id: number; public_id: string; theme_json: unknown; variants: { public_id: string }[] };
let db: SqliteDb;

const send = (method: string, path: string, body?: unknown) => call(db, method, API + path, body);
async function ok<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const reply = await send(method, path, body);
  expect(reply.status, `${method} ${path} ${JSON.stringify(reply.json).slice(0, 400)}`).toBe(status);
  return reply.json as T;
}
const newQuote = () => ok<{ public_id: string; funnels: Funnel[] }>("POST", "/quotes",
  { quote_name: "Harbour", activity: "quote_funnel", verticals: ["life"] }, 201);
const section = async (...components: object[]) => (await ok<{ public_id: string }>("POST", "/sections", {
  section_name: "Harbour figures", headline_text: "Figures", activity: "quote_funnel", vertical: "life",
  continue_mode: "button", content_json: { components } }, 201)).public_id;
const place = async (funnel: Funnel, id: string) => send("PUT", "/variants/" + funnel.variants[0]!.public_id,
  { pages: [{ slots: [{ kind: "fixed", section_id: id }] }] });
const stored = (funnel: Funnel) => (db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?")
  .get(funnel.public_id) as { theme_json: string | null }).theme_json;
const engine = async (funnel: Funnel) =>
  (await funnelEngines(env(db).DB, { CACHE: makeKvStub().kv }, [funnel.id])).get(funnel.public_id);
/** A funnel as it was stored before new ones got the marker. */
const older = (funnel: Funnel) => markOlderEngine(db, funnel.public_id);

const CREATE: [string, () => Promise<Funnel>][] = [
  ["POST /quotes", async () => (await newQuote()).funnels[0]!],
  ["POST /quotes/:id/funnels", async () =>
    ok<Funnel>("POST", `/quotes/${(await newQuote()).public_id}/funnels`, { funnel_name: "Harbour B" }, 201)],
];

describe.skipIf(!hasSqlite)("a new, empty funnel is on the newer engine", () => {
  beforeEach(() => { db = createDb(); });
  afterEach(() => db.close());

  describe.each(CREATE)("%s", (_route, create) => {
    it("accepts a section with a newer part, placed or added to a placed section, and shows it after a reload", async () => {
      const funnel = await create();
      const figures = await section(BIG_NUMBER, NEXT);
      const board = await place(funnel, figures);
      expect(board.status, JSON.stringify(board.json)).toBe(200);
      const reloaded = miniDocument(await page(db, `/admin/leadgen/quotes/${funnel.quote_id}/edit?inspector=1`));
      expect(reloaded.querySelectorAll("[data-sec-chip]").map(chip => chip.getAttribute("data-section-public-id"))).toEqual([figures]);
      expect(JSON.stringify(await ok("GET", "/sections/" + figures))).toContain('"num":150');
      expect(await engine(funnel)).toBe("dyn");

      const library = await send("POST", `/funnels/${(await create()).public_id}/place-section`,
        { section_id: await section(BIG_NUMBER, NEXT), page: "new", as: "same" });
      expect(library.status, JSON.stringify(library.json)).toBe(200);

      const plain = await section(NEXT);
      expect((await place(await create(), plain)).status).toBe(200);
      const edited = await send("PATCH", "/sections/" + plain, { content_json: { components: [BIG_NUMBER, NEXT] } });
      expect(edited.status, JSON.stringify(edited.json)).toBe(200);
    });

    it("is answered dyn while empty and with a plain section, and shows no theme of its own", async () => {
      const funnel = await create();
      expect(await engine(funnel)).toBe("dyn");
      expect(await ok("GET", `/funnels/${funnel.public_id}/engine`)).toEqual({ dyn_engine: true });
      expect(funnel.theme_json).toBeNull();
      expect((await place(funnel, await section(NEXT))).status).toBe(200);
      expect(await engine(funnel)).toBe("dyn");
    });
  });

  it("leaves a funnel stored without the marker on the older engine, and its guard still refuses", async () => {
    const funnel = (await newQuote()).funnels[0]!;
    await older(funnel);
    expect((await place(funnel, await section(NEXT))).status).toBe(200);
    expect(await engine(funnel)).toBe("classic");
    const refused = await place(funnel, await section(BIG_NUMBER, NEXT));
    expect(refused.status).toBe(409);
    const { name } = db.prepare("SELECT funnel_name AS name FROM leadgen_funnels WHERE public_id = ?").get(funnel.public_id) as { name: string };
    expect(refused.json).toMatchObject({ error: `This save would switch the funnel's engine: "Harbour · ${name}" still runs the older engine, so press Move to the new engine there first`
      + " (Templates › Settings › Part and motion defaults › Answers).", funnels: [funnel.public_id] });
    expect(stored(funnel)).toBeNull();
  });

  it("changes no stored funnel when a new one is made, in its own quote or beside older ones", async () => {
    const quote = await newQuote();
    await older(quote.funnels[0]!);
    const rows = () => db.prepare("SELECT * FROM leadgen_funnels WHERE id <= ? ORDER BY id").all(quote.funnels[0]!.id);
    const before = rows();
    const beside = await ok<Funnel>("POST", `/quotes/${quote.public_id}/funnels`, { funnel_name: "Harbour B" }, 201);
    await newQuote();
    expect(rows()).toEqual(before);
    expect([await engine(quote.funnels[0]!), await engine(beside)]).toEqual(["classic", "dyn"]);
  });

  it.each([["older", "classic"], ["new", "dyn"]] as const)("copies of a funnel stay as it is: %s, %s", async (age, expected) => {
    const quote = await newQuote();
    const source = quote.funnels[0]!;
    if (age === "older") await older(source);
    expect((await place(source, await section(NEXT))).status).toBe(200);
    const copies = [
      await ok<Funnel>("POST", `/funnels/${source.public_id}/duplicate`, {}, 201),
      (await ok<{ funnels: Funnel[] }>("POST", `/quotes/${quote.public_id}/duplicate`, {}, 201)).funnels[0]!,
    ];
    for (const copy of copies) {
      expect(stored(copy)).toBe(stored(source));
      expect(await engine(copy)).toBe(expected);
    }
  });

  it("keeps the marker through every save of the funnel's theme and frame", async () => {
    const funnel = (await newQuote()).funnels[0]!;
    const theme = `/funnels/${funnel.public_id}/theme`;
    for (const [path, body] of [
      [theme, { theme_json: { palette: { brand_primary: "#112233" } } }],
      [theme, { looks: { headline: { "text.size": 24 } } }],
      [theme, { looks: { headline: null } }],
      [theme, { dyn: { popups: { toast_seconds: 9 } } }],
      [theme, { dyn: { popups: null } }],
      [`/funnels/${funnel.public_id}/frame`, { frame_config_json: { version: 1, template: "centered" } }],
    ] as const) {
      await ok("PUT", path, body);
      expect(readEngineMarker(stored(funnel)), JSON.stringify(body)).toBe(true);
    }
    expect(await engine(funnel)).toBe("dyn");
  });
});
