// P05 W01, W01c, OM-02: the draws-as-old proof must catch what it is there to catch. Each case plants ONE fault in one
// map row and asks the proof (test/helpers/dyn-look-p05-asold.ts) about that row; the same row without the fault passes.
// Rows are taken from the map by control id and changed here only: no map file is written.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";

interface Change { property: string; before: string; after: string; where: string }
interface Result {
  rows: { control: string; verdict: "proven" | "flagged" | "listed" | "refiled" | "unchanged" | "not measured"; changes: Change[]; unmoved?: string[] }[];
  red: string[]; p05_listed: number; p05_refiled: number;
}
interface Proof {
  proveRows(rows: readonly MapRow[]): Promise<Result>;
  editorLeg(rows: readonly MapRow[]): Promise<Result>;
  ratchetFaults(flagged: readonly string[], baseline: readonly string[]): string[];
  g1WithFile(file: string, rows: readonly MapRow[]): readonly string[];
  closeProof(): Promise<void>;
}
const TIMEOUT = 900_000, API = join(import.meta.dirname, ".."), HELPER = join(API, "test/helpers/dyn-look-p05-asold.ts");
const proof = async (): Promise<Proof> => {
  if (!existsSync(HELPER)) throw new Error("the draws-as-old proof is not built: test/helpers/dyn-look-p05-asold.ts");
  return import(HELPER) as Promise<Proof>;
};
afterAll(async () => { if (existsSync(HELPER)) await (await proof()).closeProof(); }, TIMEOUT);

const rowOf = (control: string): MapRow => {
  const row = MAP_ROWS.find(r => r.control === control);
  if (!row) throw new Error(`no map row ${control}`);
  return row;
};
/** The row as the map files hold a row that is not mapped yet. */
const unmapped = (row: MapRow) => ({ ...row, kind: "", role: "", look_kind: "", look: [], options: {}, why: "not mapped yet" }) as unknown as MapRow;
const verdicts = (r: Result) => r.rows.map(x => [x.control, x.verdict]);
/** `row` is the one red row of the run, with what differs. */
const expectFlagged = (r: Result, row: MapRow) => {
  expect(verdicts(r)).toEqual([[row.control, "flagged"]]);
  expect(r.rows[0]!.changes.length).toBeGreaterThan(0);
  for (const c of r.rows[0]!.changes) expect(c.before, c.property).not.toBe(c.after);
  expect(r.red).toHaveLength(1);
  expect(r.red[0]!.startsWith(row.control)).toBe(true);
};
const CORNERS = "part-choice/style/corners", BORDER = "part-email/style/border-colour", GUARDED = "part-headline/style/look", OPEN = "part-button/style/corners";

describe("W01: the proof flags a planted fault and passes the row without it", () => {
  it("two options swapped in one row → flagged", async () => {
    const { proveRows } = await proof(), row = rowOf(CORNERS), [a, ...rest] = Object.keys(row.options);
    const b = rest.find(k => JSON.stringify(row.options[k]) !== JSON.stringify(row.options[a!]))!;
    const good = await proveRows([row]);
    expect([verdicts(good), good.red]).toEqual([[[CORNERS, "proven"]], []]);
    expectFlagged(await proveRows([{ ...row, options: { ...row.options, [a!]: row.options[b]!, [b]: row.options[a!]! } }]), row);
  }, TIMEOUT);

  it("OM-02: a behaviour row that changes a colour, in a file outside the guarded ones → flagged", async () => {
    const { proveRows } = await proof(), row = rowOf(BORDER);
    expectFlagged(await proveRows([{ ...row, kind: "behaviour", look_kind: "", role: "", look: [], options: {}, why: "sets a value of the field" } as MapRow]), row);
  }, TIMEOUT);

  it("CRA-108: the headline's look filed as behaviour → flagged", async () => {
    const { proveRows } = await proof(), row = rowOf(GUARDED);
    expectFlagged(await proveRows([{ ...row, kind: "behaviour", look_kind: "", role: "", look: [], options: {}, why: "picks a headline style" } as MapRow]), row);
  }, TIMEOUT);

  it("a row whose old value and look value both draw nothing → red, never a pass", async () => {
    const { proveRows } = await proof(), row = rowOf(CORNERS), path = "props.dyn.p05_not_read";
    const planted = { ...row, options: Object.fromEntries(Object.keys(row.options).map(k => [k, {}])), look: [],
      binding: { ...row.binding, path, owns: undefined, valueMap: row.binding.valueMap.map(v => ({ ...v, path: "" })) } } as unknown as MapRow;
    const got = await proveRows([planted]);
    expect(got.rows.map(r => r.verdict)).not.toContain("proven");
    expect(got.red.map(line => line.startsWith(CORNERS))).toEqual([true]);
  }, TIMEOUT);

  it("an unmapped row → red in a guarded file, only counted in any other file", async () => {
    const { proveRows } = await proof();
    const guarded = await proveRows([unmapped(rowOf(CORNERS))]), open = await proveRows([unmapped(rowOf(OPEN))]);
    expect(guarded.red.map(line => line.startsWith(CORNERS))).toEqual([true]);
    expect([verdicts(open), open.red, open.p05_listed]).toEqual([[[OPEN, "listed"]], [], 1]);
  }, TIMEOUT);
});

/** What a control's own save stored, per option, as the proof reads it from P05_STATE/oldside-*.json. */
type Saves = Record<string, { owner: string; path: string; value: unknown }[]>;
const partWrites = (values: Record<string, unknown>) => Object.entries(values).map(([path, value]) => ({ owner: "part", path, value }));
/** Proves one row whose saves are exactly these. */
async function proveSaves(row: MapRow, saves: Saves): Promise<Result> {
  const { proveRows } = await proof(), before = process.env.P05_STATE, dir = mkdtempSync(join(tmpdir(), "p05-planted-"));
  writeFileSync(join(dir, "oldside-planted.json"), JSON.stringify({ [row.control]: saves }));
  process.env.P05_STATE = dir;
  try { return await proveRows([row]); } finally {
    if (before === undefined) delete process.env.P05_STATE; else process.env.P05_STATE = before;
    rmSync(dir, { recursive: true });
  }
}
/** A row of the Text part whose options each write a field of their own. */
const textRow = (options: Record<string, { path: string; stored: string | number; look: Record<string, unknown> }>): MapRow => {
  const row = rowOf("part-text/style/alignment"), all = Object.entries(options);
  return { ...row, look: [...new Set(all.flatMap(([, o]) => Object.keys(o.look)))], options: Object.fromEntries(all.map(([, o]) => [String(o.stored), o.look])),
    binding: { ...row.binding, path: all[0]![1].path, valueMap: all.map(([option, o]) => ({ option, stored: o.stored, path: o.path })) } } as unknown as MapRow;
};
const TEXT = "props.dyn.text_look.", CENTRE = { path: TEXT + "align", stored: "center", look: { "text.align": "center" } };
const savesOf = (row: MapRow): Saves => Object.fromEntries(row.binding.valueMap.map(v => [v.option, partWrites({ [v.path || row.binding.path]: v.stored })]));


/** One row as the proof's own drawing half leaves it, before a verdict is made of it. */
interface Drawing { changes: { where: string; property: string }[]; unmeasured: string[]; once?: string[]; inert: boolean }
type Draw = (row: MapRow) => Promise<Drawing>;
type Plant = (html: string, about: { place: string; look: boolean; copies: number; parts: { question_id: string }[] }) => string;
const passes = (d: Drawing) => !d.changes.length && !d.unmeasured.length && !d.once?.length && !d.inert;
/** The proof on pages with a fault planted into them: `plant` gets each finished drawing before the proof reads it. */
async function onPlantedPages(plant: Plant, use: (draw: Draw) => Promise<void>): Promise<void> {
  const PAGES = "./helpers/dyn-look-check7-pages";
  await (await proof()).closeProof();
  vi.resetModules();
  vi.doMock(PAGES, async original => {
    const real = await original<typeof import("./helpers/dyn-look-check7-pages")>();
    return { ...real, drawPlace: async (...args: Parameters<typeof real.drawPlace>) => {
      const stored = String(args[0].section.content_json);
      return plant(await real.drawPlace(...args), { place: args[1], look: /"look":\{/.test(stored), copies: new Set(stored.match(/_p\d+"/g)).size, parts: JSON.parse(stored).components });
    } };
  });
  try {
    const { openAsold } = await proof() as Proof & { openAsold(): Promise<{ prove(rows: MapRow[], saves: Record<string, Saves>): Promise<Drawing[]>; close(): Promise<void> }> };
    const own = await openAsold();
    try { await use(async row => (await own.prove([row], { [row.control]: savesOf(row) }))[0]!); } finally { await own.close(); }
  } finally {
    vi.doUnmock(PAGES);
    vi.resetModules();
  }
}
const css = (html: string, rules: string) => html.replace("</head>", () => `<style>${rules}</style></head>`);
/** A red line down the left edge of the page: it stands beside every part, and no style of a part changes. */
const LINE = `body::after{content:"";position:absolute;left:0;top:0;width:6px;height:100%;background:#c00}`;
/** Each change as "<option>: <property>", once. */
const said = (d: Drawing) => [...new Set(d.changes.map(c => `${c.where.split(",")[0]}: ${c.property}`))].sort();

describe("W01: the proof never gives up on a value in silence (review of 23c77f6a)", () => {
  it("1. a value for which no look is stored → not measured, and named", async () => {
    const row = rowOf("part-car/style/width"), width = "design_overrides.size.width";
    const got = await proveSaves(row, { "Custom (drag the edge)": partWrites({ [width]: { custom_px: 480 } }) });
    expect(verdicts(got)).toEqual([[row.control, "not measured"]]);
    expect(got.red.join("\n")).toContain("Custom (drag the edge)");
    expect(got.red.join("\n")).toContain("no look is stored");
  }, TIMEOUT);

  it("2. a look saved beside an old field that stays → flagged", async () => {
    // The control's save wrote two fields and the row names one of them: the other is still stored beside the look.
    const row = textRow({ Centre: CENTRE });
    expect(verdicts(await proveSaves(row, savesOf(row)))).toEqual([[row.control, "proven"]]);
    const got = await proveSaves(row, { Centre: partWrites({ [CENTRE.path]: "center", [TEXT + "line_height_pct"]: 150 }) });
    expect(verdicts(got)).toEqual([[row.control, "flagged"]]);
    expect(got.red.join("\n")).toContain("line_height_pct");
  }, TIMEOUT);

  it("3. a difference that only the plain part shows → flagged", async () => {
    // 16 px is a Text's own size, so on the plain part the old field draws nothing new; the planted look also centres it.
    // The fixture's full Text is Large and centred: there the old size shows, and both sides match.
    const row = textRow({ "16 px": { path: TEXT + "size_px", stored: 16, look: { "text.size": 16, "text.align": "center" } } });
    expectFlagged(await proveSaves(row, savesOf(row)), row);
  }, TIMEOUT);

  it("4. a value that never changes the drawing beside one that does → named as unmoved", async () => {
    const row = textRow({ Centre: CENTRE, Regular: { path: TEXT + "weight", stored: "regular", look: { "text.weight": 400 } } });
    expect((await proveSaves(row, savesOf(row))).rows[0]!.unmoved).toEqual(["Regular"]);
  }, TIMEOUT);

  it("4. a value that shows only on the full part is drawn there although another value moved before → its difference is flagged", async () => {
    const row = textRow({ Centre: CENTRE, Pill: { path: TEXT + "box_shape", stored: "pill", look: { "box.corners.all": 0 } } });
    const got = await proveSaves(row, savesOf(row));
    expectFlagged(got, row);
    expect(got.rows[0]!.changes.every(c => c.where.startsWith("Pill"))).toBe(true);
  }, TIMEOUT);

  it("5. alone on its screen, a difference only in the picture while the part stands in another place → flagged", async () => {
    // On the canvas the look side has the line and a longer part above it.
    const base = rowOf("part-text/style/more-placement/space-above-and-below-overrides-the-section-gap");
    const row = { ...base, binding: { ...base.binding, valueMap: base.binding.valueMap.filter(v => v.stored === "xl") } } as unknown as MapRow;
    let planted = false;
    await onPlantedPages((html, { place, look, parts }) => !planted || place !== "canvas" || !look ? html
      : css(html, `[data-question-id="${parts[0]!.question_id}"]{padding-bottom:20px!important}${LINE}`), async draw => {
      expect(await draw(row), "without the plant").toSatisfy(passes);
      planted = true;
      const got = await draw(row);
      expect(said(got).map(s => s.split(": ")[1]), "only the picture differs").toEqual(["picture"]);
      expect(got.changes.every(c => c.where.includes("canvas"))).toBe(true);
    });
  }, TIMEOUT);
});

describe("W01: a value whose picture alone differs beside other copies is judged by its drawing alone (9ca10426)", () => {
  // Two values of one row, so two copies of the part share a screen; both are proven while nothing is planted.
  const row = textRow({ Centre: CENTRE, "22 px": { path: TEXT + "size_px", stored: 22, look: { "text.size": 22 } } });
  /** Plants on the look side of the canvas only; `copies` = how many parts share that drawing. */
  const onLook = (plant: (html: string, copies: number) => string, use: (d: Drawing) => void) =>
    onPlantedPages((html, a) => a.place === "canvas" && a.look ? plant(html, a.copies) : html, async draw => use(await draw(row)));

  it("nothing planted → passes", () => onLook(html => html, d => expect(d).toSatisfy(passes)), TIMEOUT);

  it("(a) the picture differs beside others and alone → both values stay red", () =>
    onLook(html => css(html, LINE), d => expect(said(d)).toEqual(["22 px: picture", "Centre: picture"])), TIMEOUT);

  it("(b) the picture differs beside others only → passes, and nothing is noted", () =>
    onLook((html, copies) => copies > 1 ? css(html, LINE) : html, d => expect(d).toSatisfy(passes)), TIMEOUT);

  it("(c) a style differs too, beside others only → that value stays red, the other one passes", () =>
    onLook((html, copies) => copies > 1 ? css(html, `${LINE}:is([data-question-id$="_p0"],[data-question-id$="_p0"] *){letter-spacing:3px!important}`) : html, d => {
      expect(d.changes.some(c => c.property.startsWith("letter-spacing"))).toBe(true);
      expect([...new Set(d.changes.map(c => c.where.split(",")[0]))]).toEqual(["Centre"]);
    }), TIMEOUT);

  it("(d) it can't be drawn alone → the picture difference stays on the row, which does not pass", () =>
    onLook((html, copies) => { if (copies > 1) return css(html, LINE); throw new Error("planted: not drawable alone"); }, d => {
      expect(d).not.toSatisfy(passes);
      for (const option of ["Centre", "22 px"]) {
        expect(d.once?.some(t => t.startsWith(`beside other copies only: ${option}, canvas`) && t.includes("picture")), `${option}: its picture is named`).toBe(true);
        expect(d.unmeasured.some(t => t.startsWith(option)), `${option}: not measured`).toBe(true);
      }
    }), TIMEOUT);

  const at = (property: string) => ({ where: "Left, canvas 390", property, old: "a", look: "b" }), picture = at("picture"), once = ["Left, page 390, color: a / b"];
  it.each<[string, { changes: ReturnType<typeof at>[]; once?: string[]; missing?: string }, boolean]>([
    ["only the picture", { changes: [picture] }, true], ["the picture in two places", { changes: [picture, { ...picture, where: "Left, page 1280" }] }, true],
    ["an empty list of one-offs", { changes: [picture], once: [] }, true], ["no change", { changes: [] }, false],
    ["a style too", { changes: [picture, at("color on p.lg-text-body")] }, false], ["a style alone", { changes: [at("color on p.lg-text-body")] }, false],
    ["another number of elements", { changes: [picture, at("element count")] }, false], ["another animation", { changes: [picture, at("animations")] }, false],
    ["a one-off beside it", { changes: [picture], once }, false], ["not measured somewhere", { changes: [picture], missing: "its drawings do not repeat: picture" }, false],
  ])("may be drawn again alone: %s → %s", async (_name, seen, want) => {
    const { pictureOnly } = await proof() as Proof & { pictureOnly?: (v: unknown) => boolean };
    if (!pictureOnly) throw new Error("the proof has no pictureOnly()");
    expect(pictureOnly(seen)).toBe(want);
  });
});

type Pair = Map<string, [string, string]>;
describe("W01: an endless animation is read at its first moment, and a look that changes it is still seen (53c6feea)", () => {
  // Both sides move without end from the same first moment, so position, styles and picture are the same there.
  const centre = textRow({ Centre: CENTRE }), kinds = [["a motion row", { ...centre, look_kind: "motion" } as MapRow], [`a ${centre.look_kind} row`, centre]] as const;
  const endless = (far: string, time: string) => `@keyframes p05-endless{from{transform:translateX(0)}to{transform:translateX(${far})}}[data-question-id]{animation:p05-endless ${time} linear infinite!important}`;
  const prove = (row: MapRow, look: string, use: (d: Drawing) => void) =>
    onPlantedPages((html, a) => css(html, a.look ? look : endless("40px", "2s")), async draw => use(await draw(row)));

  describe.each(kinds)("%s", (_kind, row) => {
    it("(e) the same endless animation on both sides → passes", () => prove(row, endless("40px", "2s"), d => expect(d).toSatisfy(passes)), TIMEOUT);
    it.each([["another distance", endless("80px", "2s")], ["another time", endless("40px", "3s")]])("(e) the look gives it %s → flagged", (_what, look) =>
      prove(row, look, d => { expect(d.unmeasured).toEqual([]); expect(d.changes.length, "the changed animation is seen").toBeGreaterThan(0); }), TIMEOUT);
  });
});

describe("W01: a picture the browser does not return at all (GitHub run 51472869433)", () => {
  const row = textRow({ Centre: CENTRE });
  /** The part shows the page's own time, so a fresh page that skips a step of the clock is another drawing. */
  const clock = (html: string) => html.replace("</head>", () => `<script>setInterval(() => { for (const el of document.querySelectorAll("[data-question-id]")) el.style.paddingLeft = Math.round(performance.now() / 100) + "px"; }, 100)</script></head>`);
  /** One row's drawing in a browser that refuses the pictures `refuse` names (small: a frame on the way; n counts each kind), and the log lines about them. */
  async function refusing(refuse: (small: boolean, n: number) => boolean, look: string, use: (d: Drawing, log: string[]) => void): Promise<void> {
    const count = { small: 0, whole: 0 }, log: string[] = [];
    vi.doMock("playwright", async original => {
      const real = await original<typeof import("playwright")>(), chromium = Object.create(real.chromium) as typeof real.chromium;
      chromium.launch = async options => {
        const browser = await real.chromium.launch(options), context = browser.newContext.bind(browser);
        browser.newContext = async o => {
          const own = await context(o), page = own.newPage.bind(own);
          own.newPage = async () => {
            const p = await page(), shot = p.screenshot.bind(p);
            p.screenshot = async how => {
              const small = !how?.fullPage;
              if (refuse(small, ++count[small ? "small" : "whole"])) throw new Error("page.screenshot: planted: Protocol error (Page.captureScreenshot): Unable to capture screenshot");
              return shot(how);
            };
            return p;
          };
          return own;
        };
        return browser;
      };
      return { ...real, chromium };
    });
    const told = vi.spyOn(console, "log").mockImplementation((...line) => { log.push(line.join(" ")); });
    try { await onPlantedPages((html, a) => css(clock(html), a.look ? look : ""), async draw => use(await draw(row), log.filter(l => l.startsWith("no picture") && l.includes("planted: ")))); }
    finally { told.mockRestore(); vi.doUnmock("playwright"); vi.resetModules(); }
  }
  const DIFFERENT = "[data-question-id]{color:#c00!important}";

  it.each([["the picture that is compared", false], ["a frame on the way", true]])("%s comes on the second try → passes, with one line in the log", (_what, kind) =>
    refusing((small, n) => small === kind && n === 1, "", (d, log) => {
      expect(d).toSatisfy(passes);
      expect(log).toHaveLength(1);
      expect(log[0]).toMatch(/^no picture, try 1 of 3: \w+ side, \w+ 390: page\.screenshot: .*Unable to capture screenshot \(browser [1-9]\d* MB, free \d+ MB, page \d+ x \d+ px\)$/);
    }), TIMEOUT);
  it("it never comes → red with the words \"no picture\", after three tries", () => refusing(small => !small, "", (d, log) => {
    expect(d.unmeasured.join("\n")).toContain("no picture");
    expect(d).not.toSatisfy(passes);
    expect(new Set(log.map(l => l.slice(0, 24)))).toEqual(new Set(["no picture, try 1 of 3: ", "no picture, try 2 of 3: ", "no picture, try 3 of 3: "]));
  }), TIMEOUT);
  it.each([["every picture comes", 0], ["one picture comes on the second try", 1]])("a measured difference stays red: %s", (_what, refused) =>
    refusing((small, n) => !small && n <= refused, DIFFERENT, (d, log) => {
      expect(d.changes.length, "the difference is seen").toBeGreaterThan(0);
      expect(d.unmeasured).toEqual([]);
      expect(log, "no try because of a difference").toHaveLength(refused);
    }), TIMEOUT);
});

describe("W01: a short start animation is recorded in every drawing, on a row that isn't motion", () => {
  // As the progress bar draws itself: once, in 400 ms. It ends in the part's own state, so only the recorded animation tells two starts apart.
  const row = textRow({ Centre: CENTRE });
  const start = (from: string) => `@keyframes p05-start{from{clip-path:inset(0 calc(100% - ${from}) 0 0)}to{clip-path:inset(0 0 0 0)}}[data-question-id]{animation:p05-start 400ms ease-out 1!important}`;
  const onStart = (look: string, use: (draw: Draw) => Promise<void>) => onPlantedPages((html, a) => css(html, a.look ? look : start("2%")), use);

  it("(f) the same start on both sides → passes, five drawings in a row", () => onStart(start("2%"), async draw => {
    for (let n = 1; n <= 5; n++) expect(await draw(row), `drawing ${n}`).toSatisfy(passes);
  }), TIMEOUT);

  it("(f) the look starts from 40 % instead of 2 % → flagged", () => onStart(start("40%"), async draw => {
    const got = await draw(row);
    expect(got.unmeasured).toEqual([]);
    expect(got.changes.map(c => c.property), "the changed animation is seen").toContain("animations");
  }), TIMEOUT);
});

describe("W01: what two or three pairs of drawings say about one value (review of 73f0bb57)", () => {
  const pair = (...names: string[]): Pair => new Map(names.map(n => [n, ["was", "now"]]));
  const names = (found: Iterable<unknown>) => [...found].map(x => typeof x === "string" ? x.split(": ")[0]! : Array.isArray(x) ? x[0] as string : (x as Change).property).sort();
  const said = async (first: Pair, second: Pair, third: Pair | undefined, old: Pair) => {
    const { pairVerdict } = await proof() as Proof & { pairVerdict?: (...p: (Pair | undefined)[]) => Record<"changes" | "unsteady" | "once", Iterable<unknown>> };
    if (!pairVerdict) throw new Error("the proof has no pairVerdict()");
    const got = pairVerdict(first, second, third, old);
    return { changes: names(got.changes), unsteady: names(got.unsteady), once: names(got.once) };
  };
  const NONE = { changes: [], unsteady: [], once: [] };
  it.each([
    ["equal in every pair → nothing", pair(), pair(), undefined, pair(), {}],
    ["in both pairs → a change", pair("colour"), pair("colour"), undefined, pair(), { changes: ["colour"] }],
    ["in both pairs, and two drawings of the old side differ too → not measured", pair("colour"), pair("colour"), undefined, pair("colour"), { unsteady: ["colour"] }],
    ["in both pairs, the old side differs in something else → still a change", pair("colour"), pair("colour"), undefined, pair("picture"), { changes: ["colour"] }],
    ["only in the first, no third pair → not measured", pair("picture"), pair(), undefined, pair(), { unsteady: ["picture"] }],
    ["only in the first and the third → not measured", pair("picture"), pair(), pair("picture"), pair(), { unsteady: ["picture"] }],
    ["only in the first of three → listed as once", pair("picture"), pair(), pair(), pair(), { once: ["picture"] }],
    ["only in the second, no third pair → not measured", pair(), pair("picture"), undefined, pair(), { unsteady: ["picture"] }],
    ["only in the second and the third → not measured, never dropped", pair(), pair("picture"), pair("picture"), pair(), { unsteady: ["picture"] }],
    ["only in the second of three → listed as once", pair(), pair("picture"), pair(), pair(), { once: ["picture"] }],
    ["each property is judged for itself", pair("colour", "picture", "width"), pair("colour", "width"), pair("colour"), pair("width"), { changes: ["colour"], unsteady: ["width"], once: ["picture"] }],
  ] as const)("%s", async (_name, first, second, third, old, want) => {
    expect(await said(first, second, third, old)).toEqual({ ...NONE, ...want });
  });
});

describe("W01: what is seen beside other copies is never lost when the value is clean alone (review of bb015de1)", () => {
  // A flicker can't be planted in a real browser, so the decision is tested without one.
  interface Drawn { where: string; property: string; old: string; look: string }
  type Seen = { changes: Drawn[]; once?: string[]; missing?: string };
  const change = (where: string, property: string, look = "now"): Drawn => ({ where, property, old: "was", look });
  const width = change("p.lg-text-body", "width"), colour = change("p.lg-text-body", "color");
  const only = (...about: string[]) => ({ start: "beside other copies only: ", about }), also = (...about: string[]) => ({ start: "beside other copies: ", about });
  it.each<[string, Seen | undefined, { changes: Drawn[] } | undefined, { start: string; about: string[] }[]]>([
    ["a change that isn't there alone → named", { changes: [width] }, { changes: [] }, [only("p.lg-text-body", "width")]],
    ["the same change in both → nothing", { changes: [width] }, { changes: [width] }, []],
    ["the same place and property with another value → the same change", { changes: [width] }, { changes: [change("p.lg-text-body", "width", "other")] }, []],
    ["the same property in another place → named", { changes: [width] }, { changes: [change("button", "width")] }, [only("p.lg-text-body", "width")]],
    ["two changes, one of them alone too → only the other is named", { changes: [width, colour] }, { changes: [width] }, [only("p.lg-text-body", "color")]],
    ["a one-off, clean alone → named", { changes: [], once: ["Left, page 390, picture: a / b"] }, { changes: [] }, [also("Left, page 390, picture: a / b")]],
    ["a one-off, a change alone → still named", { changes: [], once: ["Left, page 390, picture: a / b"] }, { changes: [width] }, [also("Left, page 390, picture: a / b")]],
    ["unsteady, clean alone → named", { changes: [], missing: "its drawings do not repeat: picture" }, { changes: [] }, [also("its drawings do not repeat: picture")]],
    ["unsteady, a change alone → still named", { changes: [], missing: "its drawings do not repeat: picture" }, { changes: [width] }, [also("its drawings do not repeat: picture")]],
    ["missing for another reason → nothing", { changes: [], missing: "not shown" }, { changes: [] }, []],
    ["could not be drawn alone → every change is named", { changes: [width, colour] }, undefined, [only("p.lg-text-body", "width"), only("p.lg-text-body", "color")]],
    ["everything at once → each is named", { changes: [width], once: ["picture: a / b"], missing: "its drawings do not repeat: color" }, { changes: [] }, [only("width"), also("picture: a / b"), also("its drawings do not repeat: color")]],
    ["not seen beside others → nothing", undefined, { changes: [width] }, []],
  ])("%s", async (_name, seen, alone, want) => {
    const { besideOthers } = await proof() as Proof & { besideOthers?: (seen?: Seen, alone?: { changes: Drawn[] }) => string[] };
    if (!besideOthers) throw new Error("the proof has no besideOthers()");
    const got = besideOthers(seen, alone);
    expect(got, got.join("\n")).toHaveLength(want.length);
    for (const { start, about } of want) expect(got.filter(text => text.startsWith(start) && about.every(word => text.includes(word))), `${start}${about.join(", ")}`).toHaveLength(1);
  });
});

describe("W01: an earlier drawing run is used again only for the very same code and captures (review of 23c77f6a)", () => {
  // The second row has no saves here: it is never taken over and keeps the run going, since a run that draws nothing leaves no file.
  const CONTROL = "part-text/style/alignment", SECOND = "part-text/style/width", dir = mkdtempSync(join(tmpdir(), "p05-drawn-"));
  const mark = "drawn by the earlier run";
  /** One trial of the drawing half over the two rows: how many it took over, and the rows it left. */
  const trial = (run: string, extra: Record<string, string> = {}) => {
    const env: NodeJS.ProcessEnv = { ...process.env, P05_PROOFS: "1", P05_STATE: dir, P05_ROWS: `^(${CONTROL}|${SECOND})$`, P05_RUN: run, ...extra };
    for (const k of ["P05_DRAWN", "P05_DRAWN_ON"]) if (!(k in extra)) delete env[k];
    const done = spawnSync(process.execPath, [join(API, "node_modules/vitest/vitest.mjs"), "run", "test/dyn-look-p05-asold.test.ts", "-t", "draws as its old field", "--maxWorkers=1"], { cwd: API, env, encoding: "utf8" });
    const line = /asold_json (\{.*\})/.exec(done.stdout)?.[1], file = join(dir, `asold-${run}.json`);
    if (!line || !existsSync(file)) throw new Error(`the trial left no result: ${done.stdout.slice(-1500)}${done.stderr.slice(-500)}`);
    return { taken: JSON.parse(line).drawn_before as number, rows: JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>[] };
  };
  /** The first run's file with its row changed, so that a row taken over shows. */
  const earlier = (name: string, change: (row: Record<string, unknown>) => void) => {
    const rows = structuredClone(first.rows.filter(r => r.control === CONTROL)), file = join(dir, `earlier-${name}.json`);
    for (const row of rows) { row.unmeasured = [mark]; change(row); }
    writeFileSync(file, JSON.stringify(rows));
    return file;
  };
  const taken = (t: { taken: number; rows: Record<string, unknown>[] }) => [t.taken, JSON.stringify(t.rows).includes(mark)];
  const other = "000000000000 capture 000000000000";
  let first: ReturnType<typeof trial>;
  beforeAll(() => {
    writeFileSync(join(dir, "oldside-a.json"), JSON.stringify({ [CONTROL]: { Centre: partWrites({ [TEXT + "align"]: "center" }) } }));
    first = trial("first");
  }, TIMEOUT);
  afterAll(() => rmSync(dir, { recursive: true }));

  it("6. the same code and capture → taken over", () => {
    expect(first.rows.map(r => typeof r.on)).toEqual(["string", "string"]);
    expect(taken(trial("same", { P05_DRAWN: earlier("same", () => {}) }))).toEqual([1, true]);
  }, TIMEOUT);
  it("6. drawn on another commit → drawn again", () => {
    expect(taken(trial("commit", { P05_DRAWN: earlier("commit", r => { r.on = String(r.on).replace(/^\w+/, "000000000000"); }) }))).toEqual([0, false]);
  }, TIMEOUT);
  it("6. an earlier run that does not say where it was drawn → drawn again", () => {
    expect(taken(trial("silent", { P05_DRAWN: earlier("silent", r => { delete r.on; }) }))).toEqual([0, false]);
  }, TIMEOUT);
  it("6. P05_DRAWN_ON names exactly that code → taken over; another one → drawn again", () => {
    const file = earlier("named", r => { r.on = other; });
    expect(taken(trial("named", { P05_DRAWN: file, P05_DRAWN_ON: other }))).toEqual([1, true]);
    expect(taken(trial("misnamed", { P05_DRAWN: file, P05_DRAWN_ON: other.slice(0, 12) }))).toEqual([0, false]);
  }, TIMEOUT);
  it.each([["more than one option that changes nothing → held back from landing", { unmoved: ["Left", "Right"] }, true], ["a one-off difference → held back from landing", { once: ["picture"] }, true],
    ["one option that changes nothing → not held back", { unmoved: ["Left"] }, false]] as const)("%s", (_name, found, held) => {
    writeFileSync(join(dir, "check7-red.txt"), "");
    const run = `held-${Object.keys(found)[0]}-${Object.values(found)[0]!.length}`;
    expect(trial(run, { P05_DRAWN: earlier(run, row => { row.unmeasured = []; Object.assign(row, structuredClone(found)); }) }).taken).toBe(1);
    const failed = JSON.parse(readFileSync(join(dir, `failed-${run}.json`), "utf8")) as Record<string, { difference: string }>;
    if (held) expect(failed[CONTROL]?.difference).toMatch(/^held:/); else expect(failed[CONTROL]).toBeUndefined();
  }, TIMEOUT);
  it("6. drawn with another capture → drawn again", () => {
    const file = earlier("capture", () => {}), late = join(dir, "oldside-b.json");
    writeFileSync(late, JSON.stringify({ "part-text/style/width": {} }));
    try { expect(taken(trial("capture", { P05_DRAWN: file }))).toEqual([0, false]); } finally { rmSync(late); }
  }, TIMEOUT);
});

describe("W01: the carried rows still flagged may only become fewer", () => {
  const baseline = ["part-a/style/x", "part-b/style/y"];
  it("the same rows, or fewer → pass", async () => {
    const { ratchetFaults } = await proof();
    expect([ratchetFaults(baseline, baseline), ratchetFaults(["part-b/style/y"], baseline), ratchetFaults([], baseline)]).toEqual([[], [], []]);
  });
  it("a row the baseline did not name → red, also when the count is not higher", async () => {
    const { ratchetFaults } = await proof(), faults = ratchetFaults(["part-a/style/x", "part-c/style/z"], baseline);
    expect(faults.join("\n")).toContain("part-c/style/z");
    expect(faults.join("\n")).not.toContain("part-a/style/x");
  });
  it("one above the baseline's count → red", async () => {
    const { ratchetFaults } = await proof();
    expect(ratchetFaults([...baseline, "part-c/style/z"], baseline).length).toBeGreaterThan(0);
    expect(ratchetFaults([...baseline, "part-a/style/x"], baseline).length, "a row counted twice").toBeGreaterThan(0);
  });
});

describe("W01: a map file joins the guarded list only when every row has a kind", () => {
  it("one row with an empty kind → refused, by file and control", async () => {
    const { g1WithFile } = await proof(), rows = MAP_ROWS.filter(r => r.entry === "part-button").map(r => ({ ...r, kind: r.kind || "behaviour" }) as MapRow);
    expect(g1WithFile("part-button", rows)).toContain("part-button");
    const one = rows.map(r => r.control === OPEN ? unmapped(r) : r);
    expect(() => g1WithFile("part-button", one)).toThrow(OPEN);
    expect(() => g1WithFile("part-button", one)).toThrow("part-button");
  });
});

describe("W01c: the editor leg", () => {
  it("a row whose control still writes the old field → flagged; one that writes its look → passes", async () => {
    // T115: the shared proof still locates an inspector row then its option.
    // Select the part through its Layers row, including when Layers is folded. Keep the proof's
    // original click, Save, readback, reload and planted old-field verdict.
    await (await proof()).closeProof();
    vi.resetModules();
    vi.doMock("playwright", async original => {
      const real = await original<typeof import("playwright")>();
      const chromium = Object.create(real.chromium) as typeof real.chromium;
      chromium.launch = async options => {
        const browser = await real.chromium.launch(options);
        const context = browser.newContext.bind(browser);
        browser.newContext = async options => {
          const ctx = await context(options);
          ctx.on("page", page => {
            const locate = page.locator.bind(page);
            page.locator = (selector, settings) => {
              if (selector.startsWith('[data-outline-qid="')) {
                const part = locate(selector, settings).locator("[data-outline-row]").first();
                part.click = async () => {
                  await part.evaluate(el => (el as unknown as { click(): void }).click());
                  await locate('[data-insp-entry="part-choice"]:visible').first().waitFor();
                };
                return part;
              }
              if (selector !== `[data-insp-control="${CORNERS}"]`) return locate(selector, settings);
              const preset = locate(`[data-insp-entry="part-choice"] [data-look-preset="${CORNERS}"]`);
              const first = preset.first.bind(preset);
              preset.first = () => {
                const row = first(), child = row.locator.bind(row);
                row.locator = (option, settings) => child(typeof option === "string"
                  ? option.replace("[data-insp-option=", "[data-look-chip=") : option, settings);
                return row;
              };
              return preset;
            };
          });
          return ctx;
        };
        return browser;
      };
      return { ...real, chromium };
    });
    const { editorLeg, closeProof } = await proof(), row = rowOf(CORNERS);
    try {
      const old = MAP_ROWS.find(r => r.control === "part-choice/style/side-picture-width")!; // today it stores its old field
      expect(old.look).toEqual([]);
      expect(verdicts(await editorLeg([row]))).toEqual([[CORNERS, "proven"]]);
      const claimed = { ...old, kind: "look", look_kind: "value", role: "answer_picture", look: ["size.width"] } as unknown as MapRow;
      const flagged = await editorLeg([claimed]);
      expectFlagged(flagged, old);
      expect(flagged.red[0], "flagged for what it stores, not because the editor did not run").not.toContain("not driven");
    } finally { await closeProof(); vi.doUnmock("playwright"); vi.resetModules(); }
  }, TIMEOUT);
});

describe("W01: no browser is a failure, not a skip", () => {
  it("the parity file without Chromium → red", () => {
    const empty = mkdtempSync(join(tmpdir(), "p05-no-browser-"));
    try {
      const run = spawnSync(process.execPath, [join(API, "node_modules/vitest/vitest.mjs"), "run", "test/dyn-look-i5-parity.test.ts", "--maxWorkers=1", "-t", "draws as its old field|changes no look property"],
        { cwd: API, encoding: "utf8", timeout: 300_000, env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: empty } });
      const failed = Number(/Tests .*?(\d+) failed/.exec(run.stdout.replace(/\u001b\[[0-9;]*m/g, ""))?.[1] ?? 0);
      expect([run.status, failed > 0], run.stdout.slice(-1500)).toEqual([1, true]);
    } finally { rmSync(empty, { recursive: true }); }
  }, 320_000);
});
