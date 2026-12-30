// LASTING: POST /api/admin/leadgen/sections/preview (the editor asks for it after every change) may not wait for its reads more often than
// it does, a failing read may not pass for a fine drawing, the first refusal wins, and nothing is kept from the request before.
// No recorded drawing here: every answer is held against the same request's own healthy answer.
import { describe, expect, it } from "vitest";
import { ask, changes, difference, DRAWN, envWith, FAILING, FAILING_REFUSED, failAlways, failNth, HOW, inTheWorld, kinds, MINUTES, pause,
  readsOf, REFUSED, store, WITHOUT, type Answer, type Read } from "./helpers/preview-world";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

// THE LIMITS: the most rounds of reads, one after another, that one drawing may wait for. All three are the numbers of 51cf033e4, the
// starting point. Whoever puts the reads together lowers them to what the repair reaches; they never go up.
const MOST_WAITS_SMALL = 17; // the small quotes
const MOST_WAITS_LARGE = 17; // the large quote (43 sections, 5 Checkouts, 2 versions)
const MOST_WAITS_SAVED_LOOK = 26; // both, on the canvas with a part whose look is saved: first the section's engine is looked up in every funnel
/** The rounds of 51cf033e4, request by request: none may wait more often than it did. A line may only be raised on
 *  purpose, when a repair makes the large quote faster and this short request a round longer. */
const WAITS_TODAY: Record<string, number> = {
  "large, visitor, version A": 14, "large, visitor, version B with a site": 13, "large, visitor, version A with a site": 17,
  "large, visitor, no version named": 11, "large, match_live off, version A": 10, "large, match_live off, no version named": 8,
  "large, canvas, Checkout, version B": 15, "large, canvas, a saved look, no version named": 23, "alone": 0,
  "alone, a draft as an object, design named": 0, "alone, with a theme": 1, "alone, engine dyn": 0, "alone, canvas": 0,
  "alone, canvas, a saved look and a logo": 12, "alone, canvas, a look in a section no funnel uses": 4, "alone, an unknown section": 2,
  "default frame": 0, "default frame with a theme": 1, "version A": 14, "version B: a theme, a template and overrides of its own": 10,
  "no version named": 11, "version A, the section not named": 13, "version A, match_live off": 10, "version A with a site": 17,
  "version B with the other site": 13, "version A, desktop": 14, "the shared first page": 14, "the last page, a site": 17,
  "dynamic only by its shared page": 11, "dynamic only by the version most visitors get, none named": 9,
  "the version few visitors get, not dynamic": 11, "classic funnel": 10, "classic funnel, no version named, a site": 11,
  "classic funnel, engine dyn": 10, "new funnel, engine classic": 14, "only the quote's default template": 6,
  "only the default template, engine dyn": 6, "an archived version": 11, "the funnel's theme is deleted": 12, "canvas, version A": 14,
  "canvas, version B with a site": 13, "canvas, a saved look": 26, "canvas, classic funnel": 14, "another theme picked": 15,
  "canvas, the funnel's own theme picked": 15, "a theme not saved yet": 14, "a theme not saved yet, with looks": 14, "pop-up": 13,
  "pop-up, canvas": 13, "pop-up, canvas, two buttons, mode not sent": 14, "header being edited": 13, "header being edited, canvas, a site": 14,
  "registration": 14, "registration, canvas": 14, "Checkout": 14, "Checkout, canvas": 16, "Checkout, canvas, an unknown offer": 16,
  "Checkout, alone, canvas": 1, "Play, version A": 9, "Play, version B, Checkout": 11, "Play, classic funnel": 9, "Play, no funnel": 0,
  "Play, a theme picked": 1, "sample answers hide a part": 14, "a chosen state": 10,
};


/** The first refusal wins: its status and the fields it names. */
const REFUSAL: Record<string, [status: number, ...fields: string[]]> = {
  "not JSON": [400],
  "no content": [400, "content_json"],
  "content is not JSON": [400, "content_json"],
  "design before theme": [400, "design_id"],
  "missing theme before viewport": [400, "theme_id"],
  "theme is no text": [400, "theme_id"],
  "viewport before sim": [400, "viewport"],
  "sim before engine": [400, "sim.state"],
  "engine before frame": [400, "engine"],
  "missing theme before missing funnel": [400, "theme_id"],
  "frame is no object": [400, "frame_context"],
  "frame fields": [400, "frame_context.funnel_public_id", "frame_context.variant_public_id", "frame_context.site_id", "frame_context.draft_theme"],
  "missing funnel": [404],
  "missing funnel, all else missing": [404],
  "missing version": [404],
  "missing version and site": [404],
  "a version of another funnel": [404],
  "missing quote": [404],
  "missing quote and site": [404],
  "missing site": [404],
  "missing site, no version named": [404],
  "a wrong unsaved theme before a missing version": [400, "frame_context.draft_theme"],
  "a missing funnel before a wrong unsaved theme": [404],
  "a missing theme, canvas": [400, "theme_id"],
  "Play, missing funnel": [404],
  "Play, missing version": [404],
  "Play, frame fields": [400, "frame_context.funnel_public_id"],
};

// ---- failing reads. Two rules, for a read that fails at once, late, or with "no such table":
// ONCE: one read fails and the next of its kind answers. The reply is the healthy one, letter for letter (the read was asked again), or
//   exactly what the starting point replies to that failure: the refusal, or for a part a drawing may do without (WITHOUT) the drawing
//   without that part, the same as when that read always fails. Never a third one, such as a drawing without the part whose read failed.
// ALWAYS: every read of a table fails, however often it is asked. The reply is exactly the one of the starting point.
// A request that is refused even when nothing fails may end in that refusal or in the one of the failed read, never in a drawing.
/** The refusal of a failed read. */
const REFUSES = { status: 500, message: "Internal Server Error" };
const refuses = (got: Answer) => got.status === REFUSES.status && got.pieces.at(-1) === `text ${REFUSES.message}`;
/** ALWAYS, measured on 57e39b09b, table by table ("leadgen_" left out, "KV" is the key of the themes). When every read of the table fails:
 *  `refused`: the refusal above. `older`: the same, but on "no such table" the drawing of an older database (`old` below).
 *  `without`: the drawing in which the table is empty. `asSent`: the look is drawn as the editor sent it, as on an older database.
 *  `whole`: the healthy reply. A table that isn't named was not read: the healthy reply. */
const ALWAYS: Record<string, { refused?: string; older?: string; without?: string; asSent?: string; whole?: string }> = {
  "large, visitor, version A with a site": { refused: "KV funnel_variant_sections funnel_variants funnels quotes sites", older: "dyn_quote_settings funnel_page_slots funnel_pages sections", without: "site_settings", whole: "frame_templates quote_default_template" },
  "large, canvas, a saved look, no version named": { refused: "KV funnel_pages funnel_variant_sections funnel_variants funnels quotes sections site_quotes", older: "dyn_quote_settings funnel_page_slots", without: "site_settings", whole: "frame_templates quote_default_template sites" },
  "alone, with a theme": { refused: "KV" },
  "alone, canvas, a saved look and a logo": { refused: "funnel_pages funnel_variant_sections funnel_variants funnels sections site_quotes", older: "dyn_quote_settings funnel_page_slots quotes", without: "site_settings", asSent: "KV frame_templates", whole: "quote_default_template sites" },
  "version A": { refused: "KV funnel_variant_sections funnel_variants funnels quotes", older: "dyn_quote_settings funnel_page_slots funnel_pages sections", whole: "frame_templates quote_default_template" },
  "version B with the other site": { refused: "KV frame_templates funnel_variant_sections funnel_variants funnels quotes sites", older: "dyn_quote_settings funnel_page_slots funnel_pages sections", without: "site_settings" },
  "no version named": { refused: "KV funnels quotes", older: "dyn_quote_settings funnel_page_slots funnel_pages funnel_variant_sections funnel_variants sections", whole: "frame_templates quote_default_template" },
  "classic funnel, no version named, a site": { refused: "KV frame_templates funnels quotes sites", older: "dyn_quote_settings funnel_pages funnel_variant_sections funnel_variants sections", without: "site_settings", whole: "funnel_page_slots" },
  "only the quote's default template": { refused: "funnels quotes", older: "dyn_quote_settings funnel_variants", without: "frame_templates quote_default_template", whole: "funnel_pages funnel_variant_sections sections" },
  "another theme picked": { refused: "KV funnel_variant_sections funnel_variants funnels quotes", older: "dyn_quote_settings funnel_page_slots funnel_pages sections", whole: "frame_templates quote_default_template" },
  "pop-up, canvas, two buttons, mode not sent": { refused: "KV funnel_variant_sections funnel_variants funnels quotes sections", older: "dyn_quote_settings funnel_page_slots funnel_pages", whole: "frame_templates quote_default_template" },
  "header being edited, canvas, a site": { refused: "KV frame_templates funnel_variant_sections funnel_variants funnels quotes sections sites", older: "dyn_quote_settings funnel_page_slots funnel_pages", whole: "site_settings" },
  "Checkout, canvas": { refused: "KV dyn_codes dyn_price_list_items dyn_price_lists dyn_product_offers dyn_products funnel_variant_sections funnel_variants funnels quotes", older: "dyn_quote_settings funnel_page_slots funnel_pages sections", whole: "frame_templates quote_default_template" },
  "Play, version B, Checkout": { refused: "KV dyn_codes dyn_price_list_items dyn_price_lists dyn_product_offers dyn_products frame_templates funnel_variant_sections funnel_variants funnels quotes", older: "dyn_quote_settings funnel_page_slots funnel_pages sections" },
  "dynamic only by its shared page": { refused: "funnel_variant_sections funnel_variants funnels quotes", older: "dyn_quote_settings funnel_page_slots funnel_pages sections", whole: "frame_templates quote_default_template" },
  "dynamic only by the version most visitors get, none named": { refused: "funnels quotes", older: "dyn_quote_settings funnel_page_slots funnel_pages funnel_variant_sections funnel_variants sections", whole: "frame_templates quote_default_template" },
  "missing theme before missing funnel": { refused: "KV" },
  "missing funnel, all else missing": { refused: "funnels" },
  "missing version and site": { refused: "funnel_variants funnels" },
  "missing quote and site": { refused: "funnels quotes" },
  "missing site": { refused: "funnel_variant_sections funnel_variants funnels quotes sites", older: "dyn_quote_settings funnel_page_slots funnel_pages sections", whole: "frame_templates quote_default_template" },
  "a wrong unsaved theme before a missing version": { refused: "funnels" },
};
/** On the canvas with a saved look the section's engine is looked up first, with the themes and templates of every funnel that uses it: one of
 *  these reads that fails (LOOKED_UP) either refuses or draws the look as the editor sent it. */
const LOOKED_UP = ({ tables }: Read) => /^(KV .*|leadgen_frame_templates)$/.test(tables.join());
/** An older database: these reads may also find no table. Then the page draws without its stored pages, settings and progress. */
const OLDER = ({ tables, words }: Read) => tables.length > 0 && (tables.every(one => /^leadgen_(funnel_pages|funnel_page_slots|dyn_quote_settings)$/.test(one)) ||
  tables.includes("leadgen_dyn_quote_settings") || (tables.includes("leadgen_sections") && tables.includes("leadgen_funnel_variant_sections")) ||
  (tables.join() === "leadgen_funnel_variants" && !/public_id = \?/.test(words)) || tables.join() === "leadgen_funnel_variants,leadgen_funnels,leadgen_quotes");
const listed = (list: string | undefined, table: string) => list?.split(" ").includes(table.startsWith("KV ") ? "KV" : table.replace("leadgen_", "")) === true;
/** What an older database lacks. A drawing on it is the one in which these find nothing. */
const SETTINGS = ({ tables }: Read) => tables.includes("leadgen_dyn_quote_settings");
const PAGES = ({ tables }: Read) => tables.some(one => /^leadgen_funnel_(pages|page_slots)$/.test(one));
/** The lookup of the funnels that use a section: when it finds none, a saved look is drawn as the editor sent it. */
const USED_BY = ({ tables }: Read) => tables.join() === "leadgen_funnel_variant_sections,leadgen_funnel_variants";
// ---- the count of waits
/** Every trip is held until the drawing can start no other, then all held ones are let go together: one such round is one wait. */
async function rounds(body: unknown): Promise<string[][]> {
  const waits: string[][] = [];
  let waiting: { words: string; go: () => void }[] = [];
  let done = false;
  await ask(body); // uncounted: parts of the program that load late are there
  const trip = (words: string) => new Promise<void>(go => { waiting.push({ words: words.slice(0, 110), go }); });
  const answer = ask(body, { trip }).finally(() => { done = true; });
  answer.catch(() => {});
  while (!done) {
    for (let quiet = 0, seen = waiting.length; quiet < 25 && !done; quiet++) {
      await new Promise(resolve => setImmediate(resolve));
      if (waiting.length !== seen) { quiet = 0; seen = waiting.length; }
    }
    const together = waiting;
    waiting = [];
    if (together.length) waits.push(together.map(one => one.words));
    together.forEach(one => one.go());
  }
  expect((await answer).status).toBe(200);
  return waits;
}

describe.skipIf(!hasSqlite)("a section's drawing: its waits, its refusals and its failing reads", () => {
  inTheWorld();

  it.each(Object.keys(DRAWN))("waits: %s", async name => {
    const waits = await rounds(DRAWN[name]!);
    const told = `${waits.length} rounds, ${waits.flat().length} reads:\n${waits.map((round, i) => `${i + 1}. ${round.join("\n   ")}`).join("\n")}`;
    if (process.env["PREVIEW_WAITS"]) process.stdout.write(`WAITS ${JSON.stringify(name)}: ${waits.length}, // ${waits.flat().length} reads\n${name.startsWith("large, visitor, version A with") ? told + "\n" : ""}`);
    expect(WAITS_TODAY[name], "no number written down").toBeDefined();
    expect(waits.length, told).toBeLessThanOrEqual(Math.min(WAITS_TODAY[name]!,
      name.includes("a saved look") ? MOST_WAITS_SAVED_LOOK : name.startsWith("large") ? MOST_WAITS_LARGE : MOST_WAITS_SMALL));
  }, MINUTES);

  it.each(Object.entries(REFUSAL))("the first refusal wins: %s", async (name, [status, ...fields]) => {
    const healthy = await ask(REFUSED[name]!);
    expect([healthy.status, ...healthy.pieces.flatMap(one => /^body\.fields\.(.*?)(?::$| = )/.exec(one)?.[1] ?? [])]).toEqual([status, ...fields]);
    let turn = 0;
    expect(difference(await ask(REFUSED[name]!, { gate: () => pause([6, 1, 4, 0, 3][turn++ % 5]!) }), healthy), "the reads answer in another order").toBe("");
  }, MINUTES);
  it("every refusal has its line above", () => { expect(Object.keys(REFUSAL)).toEqual(Object.keys(REFUSED)); });

  /** The request's own replies: healthy, on an older database, and without each part a drawing may do without. */
  async function replies(name: string, body: unknown) {
    const emptied = (is: (read: Read) => boolean) => ask(body, { empty: is });
    const healthy = await ask(body), noSettings = await emptied(SETTINGS), noPages = await emptied(PAGES), asSent = await emptied(USED_BY);
    // With a saved look an older database gives way in the lookup of the engine only; the pages are drawn.
    const old = name.includes("a saved look") ? noSettings : await emptied(read => SETTINGS(read) || PAGES(read));
    const without: Record<string, Answer> = {};
    for (const [what, { is, whole }] of Object.entries(WITHOUT)) without[what] = whole ? healthy : await emptied(is);
    return { healthy, old, noSettings, noPages, asSent, without, emptied };
  }
  it.each([...FAILING, ...FAILING_REFUSED])("every read failing once, in turn: %s", async name => {
    const body = DRAWN[name] ?? REFUSED[name]!;
    const { healthy, noSettings, noPages, asSent, without } = await replies(name, body);
    const count = (await readsOf(body)).length;
    const saved = name.includes("a saved look");
    const wrong: string[] = [];
    for (const [how, way] of Object.entries(HOW)) for (let n = 0; n < count; n++) {
      const failed = await failNth(body, n, way);
      if (!failed) continue;
      const { read, got, env } = failed;
      if (how === "at once" && difference(await ask(body, undefined, env), healthy)) wrong.push(`read ${n + 1} failed once: the next request is not whole again: ${read.words.slice(0, 160)}`);
      if (REFUSED[name] && got.status >= 500) continue; // refused anyway: today's refusal or that of the failed read, never a drawing
      const older = how === "no such table" && (saved || OLDER(read)), what = Object.keys(WITHOUT).find(one => WITHOUT[one]!.is(read));
      const may: [string, Answer][] = [["the healthy reply", healthy]];
      if (what) may.push([`the drawing without ${what}`, without[what]!]);
      else if (older) may.push(["without the header", without["the header"]!], ["without the quote's settings", noSettings], ["without the stored pages", noPages]);
      if (saved && (older || LOOKED_UP(read))) may.push(["the look as the editor sent it", asSent]);
      const mayRefuse = !what && (saved || !older) && read.tables.some(table => listed(`${ALWAYS[name]!.refused} ${ALWAYS[name]!.older}`, table));
      if ((mayRefuse && refuses(got)) || may.some(([, one]) => !difference(got, one))) continue;
      wrong.push(`read ${n + 1} fails once (${how}): ${read.words.slice(0, 160)}\n  may be ${may.map(([told]) => told).join(", ")}${mayRefuse ? ", refused" : ""}; now ${got.status}, ${difference(got, healthy)}`);
    }
    expect(wrong.slice(0, 4).join("\n\n"), `${wrong.length} failing reads end otherwise`).toBe("");
    expect(difference(await ask(body), healthy), "the next request is whole again").toBe("");
  }, 3 * MINUTES);
  it.each([...FAILING, ...FAILING_REFUSED])("a read that fails always: %s", async name => {
    const body = DRAWN[name] ?? REFUSED[name]!;
    const { healthy, old, without, emptied } = await replies(name, body);
    const today = ALWAYS[name]!;
    const wrong: string[] = [];
    for (const [kind, is] of await kinds(body)) for (const [how, way] of Object.entries(HOW)) {
      const got = await failAlways(body, is, way);
      if (!got || (REFUSED[name] && got.status >= 500)) continue; // refused anyway: never a drawing
      const told = (what: string, off: string) => { if (off) wrong.push(`every read of ${kind} fails (${how}): ${what}, now ${got.status}; ${off}`); };
      if (WITHOUT[kind]) told("the drawing without it", difference(got, without[kind]!));
      else if (listed(today.refused, kind) || (listed(today.older, kind) && how !== "no such table")) told("must be refused", refuses(got) ? "" : difference(got, healthy) || "the healthy reply");
      else if (listed(today.older, kind) || listed(today.asSent, kind)) told("the drawing of an older database", difference(got, old));
      else if (listed(today.without, kind)) told("the drawing with the table empty", difference(got, await emptied(is)));
      else told("the healthy reply", difference(got, healthy));
    }
    expect(wrong.slice(0, 4).join("\n\n"), `${wrong.length} tables end otherwise`).toBe("");
    expect(difference(await ask(body), healthy), "the next request is whole again").toBe("");
  }, 3 * MINUTES);
  it("every failing request has its line above", () => { expect(Object.keys(ALWAYS)).toEqual([...FAILING, ...FAILING_REFUSED]); });
  it.each(FAILING)("in any order, and when every read fails: %s", async name => {
    const healthy = await ask(DRAWN[name]!);
    expect(healthy.status).toBe(200);
    for (const times of [[6, 1, 4, 0, 3], [0, 5, 1, 7]]) {
      let turn = 0;
      expect(difference(await ask(DRAWN[name]!, { gate: () => pause(times[turn++ % times.length]!) }), healthy), "the reads answer in another order").toBe("");
    }
    expect((await ask(DRAWN[name]!, { gate: async () => { throw new Error("D1_ERROR: this read fails"); } })).status, "every read fails").toBeGreaterThanOrEqual(500);
  }, MINUTES);

  it("the drawing shows the made-up data: the steps, the first page, the version's own theme, the site's name", async () => {
    const drawn = async (name: string) => (await ask(DRAWN[name]!)).pieces.join("\n");
    const a = await drawn("version A"), b = await drawn("version B: a theme, a template and overrides of its own");
    expect(b, "one shared page and two of its own").toContain("Step 1 of 3");
    expect(await drawn("large, visitor, version B with a site"), "one shared page and 42 of its own").toContain("Step 1 of 43");
    expect(await drawn("the shared first page"), "nothing to go back to").toContain(".lg-frame-back{display:none}");
    expect(a, "the shared page comes before it").not.toContain(".lg-frame-back{display:none}");
    expect([a.includes("#B00020"), a.includes("#6A1BD1"), b.includes("#B00020"), b.includes("#6A1BD1")]).toEqual([true, false, false, true]);
    expect(await drawn("version A with a site")).toContain("Example one shown");
  }, MINUTES);
  it("nothing is kept between two requests: a change of the stored data is in the next drawing", async () => {
    for (const [name, request, { now, back }] of changes()) {
      const before = await ask(request);
      now();
      try {
        const after = await ask(request);
        expect(difference(after, before), name + ": the change is seen").not.toBe("");
        const { env } = store;
        store.env = { ...env }; // as another visitor of the program would get it
        expect(difference(after, await ask(request)), name).toBe("");
        store.env = env;
      } finally { back(); }
      expect(difference(await ask(request), before), name + ": put back").toBe("");
    }
  }, MINUTES);
  it("two drawings at the same time don't mix", async () => {
    const names = ["version A", "version B with the other site", "classic funnel", "only the quote's default template", "another theme picked", "Checkout"];
    let turn = 0;
    const env = envWith({ gate: () => pause([3, 0, 2, 1][turn++ % 4]!) }); // one for all, as in the program
    const alone: Answer[] = [];
    for (const name of names) alone.push(await ask(DRAWN[name]!, undefined, env));
    const got = await Promise.all(names.map(name => ask(DRAWN[name]!, undefined, env)));
    names.forEach((name, i) => expect(difference(got[i]!, alone[i]!), name).toBe(""));
  }, MINUTES);
});
