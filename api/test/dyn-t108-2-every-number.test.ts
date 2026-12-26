// T108, second round: EVERY number under the Scale stands on one line at its own place on the bar, also one just below the
// highest, in the canvas, the Preview and Play as on the visitor's page. A real Chromium over the real admin and visitor
// routers and one store (T41's stage); no stand-ins. Neighbouring numbers may touch where the visitor's do: seen.txt says where.
import { appendFileSync, mkdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canvas, eyes, go_on, openStage, pick, picture, play, stored, tab, text, visitor, type Frame, type Obj, type Page, type Stage, type Tab } from "./helpers/t41-stage";
import { editSection, go } from "./helpers/t39-stage";
import { gaps, round, settled, unlike, wrong, type Drawn, type Expected } from "./helpers/dyn-t108-scale";

const PHONE = 390, DESKTOP = 1280, SLOW = 90_000;
const CONTENT = "part-scale/content/", ZONE_LABELS = "part-scale/style/zone-labels";
const CANVAS = "#lg-studio-canvas-frame", SHEET = { [PHONE]: '[data-overlay-page="phone"] iframe', [DESKTOP]: '[data-overlay-page="desktop"] iframe' } as Record<number, string>;
interface Case { near: string; highest: string; value: string; says: string; presses: number; expected: NonNullable<Expected> }
const CASES: Case[] = [
  { near: "97", highest: "100", value: "50", says: "Your first result.", presses: 1, expected: [["0", "left", 0], ["97", "centre", 97], ["100", "right", 100]] },
  { near: "1180", highest: "1200", value: "600", says: "Your second result.", presses: 2, expected: [["0", "left", 0], ["1180", "centre", 1180 / 12], ["1200", "right", 100]] },
];
let s: Stage, quote: string, funnel: string;
const section: Record<string, string> = {};

const whole = (d: Drawn) => JSON.stringify(d, (_, v) => typeof v === "number" ? round(v) : v);
const control = (p: Page, name: string) => p.locator(`[data-insp-control="${name}"]`).filter({ visible: true }).first();
const field = (p: Page, name: string, label: string) => control(p, CONTENT + name).locator(`input[aria-label="${label}"]`).first();
const numbersSwitch = (p: Page) => control(p, CONTENT + "numbers-under-the-zone-edges").locator("input[type=checkbox]").first();
const fields = (c: Case): [string, string, string][] => [["value", "Value", c.value], ["lowest", "Lowest", "0"], ["highest", "Highest", c.highest],
  ["zones-2-to-6", "Up to 1", c.near], ["zones-2-to-6", "Label 1", "Low"], ["zones-2-to-6", "Up to 2", c.highest], ["zones-2-to-6", "Label 2", "High"]];
async function editor(c: Case) { const p = await s.open(1280, 1000) as Tab; await go(p, editSection(section[c.near]!, quote)); return p; }

/** A new Scale from the Add list, its values entered by hand, saved for all; then opened afresh: it holds them. */
async function enter(c: Case) {
  let p = await editor(c);
  const piece = p.locator('[data-part-id="part-scale"]').filter({ visible: true }).first();
  for (let i = 0; i < 25 && !await piece.count(); i++) { await p.locator('[data-rail-tab="add"]').click(); await p.waitForTimeout(250); }
  await piece.click();
  await control(p, CONTENT + "highest").waitFor();
  for (const [name, label, value] of fields(c)) { const f = field(p, name, label); await f.fill(value); await f.press("Tab"); await p.waitForTimeout(200); }
  if (!await numbersSwitch(p).isChecked()) await numbersSwitch(p).setChecked(true, { force: true });
  await tab(p, "Style");
  await control(p, ZONE_LABELS).getByRole("button", { name: "Under the scale", exact: true }).click();
  await p.waitForTimeout(300);
  const from = p.sent.length, all = eyes(p, "[data-insp-save-all]");
  await p.locator("#lg-section-save").click();
  await all.waitFor({ timeout: 10_000 }); await all.click();
  const patch = () => p.sent.slice(from).find(x => x.method === "PATCH" && /\/sections\/lgs_\w+$/.test(x.path) && x.status);
  for (let i = 0; i < 60 && !patch(); i++) await p.waitForTimeout(200);
  if (patch()?.status !== 200) throw new Error(`SET-UP: the save: ${JSON.stringify(p.sent.slice(from).map(x => [x.method, x.path, x.status]))}`);
  await p.waitForTimeout(1200);
  await p.context().close();
  p = await editor(c);
  await pick(p, String(stored(s, section[c.near]!).components.find((x: Obj) => x.type === "Visual")?.question_id)); await tab(p, "Content");
  const got: string[] = [];
  for (const [name, label] of fields(c)) got.push(await field(p, name, label).inputValue());
  const on = await numbersSwitch(p).isChecked();
  await p.context().close();
  if (!on || got.join() !== fields(c).map(f => f[2]).join()) throw new Error(`SET-UP: the saved controls: ${JSON.stringify(got)}, numbers ${on}`);
}

beforeAll(async () => {
  s = await openStage({ usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
  const start = await s.section("Start", [text("t_start", "Welcome."), go_on("b_start")]), end = await s.section("End", [text("t_end", "Goodbye."), go_on("b_end")]);
  for (const c of CASES) section[c.near] = await s.section(`Result ${c.near}`, [text(`t_${c.near}`, c.says), go_on(`b_${c.near}`)]);
  ({ id: quote, funnel } = await s.funnel("Scales", start, [...CASES.map(c => section[c.near]!), end]));
  await s.send("PUT", `/funnels/${funnel}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" } } });
  s.link("one", quote, "scales");
  for (const c of CASES) await enter(c);
}, 240_000);
afterAll(async () => { await s?.close(); }, 60_000);

/** The visitor's page, walked to by Continue, measured once per width. */
const theirs: Record<string, Drawn> = {};
async function visit(c: Case, width: number): Promise<Drawn> {
  const p = await visitor(s, "scales", width);
  try {
    for (let i = 0; i < c.presses; i++) {
      await p.getByRole("button", { name: "Continue", exact: true }).filter({ visible: true }).first().click();
      await p.getByText(CASES[i]!.says, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15_000 });
    }
    const d = await settled(async () => p.mainFrame());
    await picture(p, `${c.near}-visitor-${width}`);
    return theirs[c.near + width] = d;
  } finally { await p.context().close(); }
}
function judge(c: Case, view: string, width: number, d: Drawn, page?: Drawn) {
  const bad = [...wrong(d, c.expected, width), ...page ? unlike(d, page, c.expected) : []];
  const line = `${c.near} of ${c.highest} | ${view} | ${width} | bar ${round((d.bar.right - d.bar.x) / d.scale)} px | ${gaps(d)} | ${bad.join(" | ") || "right"}`;
  console.log(line);
  if (process.env.HAND_PICTURES) { mkdirSync(process.env.HAND_PICTURES, { recursive: true }); appendFileSync(`${process.env.HAND_PICTURES}/seen.txt`, line + "\n"); }
  expect(bad, `${line} || seen: ${whole(d)}`).toEqual([]);
}

for (const c of CASES) describe(`Up to ${c.near}, Highest ${c.highest}`, () => {
  for (const width of [PHONE, DESKTOP]) {
    const page = async () => theirs[c.near + width] ?? await visit(c, width);
    const inEditor = (view: string, show: (p: Tab) => Promise<() => Promise<Frame>>) => it(`T108.1 every number | ${view} | ${width}`, async () => {
      const like = await page(), p = await editor(c);
      try {
        const at = await show(p);
        await settled(at);
        await (await at()).locator("[data-lg-dyn-scale-bar]").first().evaluate((bar: any) => bar.scrollIntoView({ block: "center" }));
        const d = await settled(at);
        await picture(p, `${c.near}-${view}-${width}`);
        judge(c, view, width, d, like);
      } finally { await p.context().close(); }
    }, SLOW);
    const frameOf = (p: Page, css: string) => async (): Promise<Frame> => { const f = await (await p.locator(css).first().elementHandle({ timeout: 5000 }))?.contentFrame(); if (!f) throw new Error("no document in " + css); return f; };

    it(`T108.1 every number | visitor | ${width}`, async () => { judge(c, "visitor", width, await visit(c, width)); }, SLOW);
    inEditor("canvas", async p => { await canvas(p, width); return frameOf(p, CANVAS); });
    inEditor("preview", async p => { await eyes(p, "[data-preview-show]").click(); return frameOf(p, SHEET[width]!); });
    inEditor("play", async p => { const { frame } = await play(p, section[c.near]!, quote, funnel, width); return async () => frame; });
  }
});
