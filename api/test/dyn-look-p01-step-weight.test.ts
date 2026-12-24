import { recordedPage } from "./helpers/recorded-page";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { mergeThemeLooks, themeLookSheet } from "../src/public/leadgen/look/css";
import { saveLooks } from "../src/public/leadgen/look/save";
import { LOOK_ROLES, lookKeyOffered, type Looks } from "../src/public/leadgen/look/shape";
import { todayRenderer } from "./helpers/dyn-look-base";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { env } from "./helpers/x06-a2-sqlite";

const picked = "state.picked.text_weight", upcoming = "state.upcoming.text_weight";
const role = "progress_label";
const label = (values: Record<string, number | string>) => ({ [role]: values });
const refused = (changes: Record<string, number | string>, target = role) =>
  saveLooks([{ scope: "funnel", targetId: FUNNEL, role: target, changes }], { scope: "funnel", dryRun: true }).refused;

it.each([picked, upcoming])("accepts each hundred for %s only on progress labels", key => {
  for (let n = 100; n <= 900; n += 100) expect(refused({ [key]: n })).toEqual([]);
  expect(LOOK_ROLES.filter(r => lookKeyOffered(r, key))).toEqual([role]);
});

it("accepts both weights together, leaving the general weight closed", () => {
  expect(refused({ [picked]: 800, [upcoming]: 300 })).toEqual([]);
  expect(refused({ "text.weight": 400 })).toMatchObject([{ reason: expect.stringContaining("not offered") }]);
});

it.each([450, 0, "bold"])("refuses %s with the weight range", value => {
  for (const key of [picked, upcoming]) {
    expect(refused({ [key]: value })).toMatchObject([{ key, reason: expect.stringMatching(/whole number from 100 to 900.*100/) }]);
  }
});

it.each(["hover", "no_step"])("refuses the %s state", state => {
  const key = `state.${state}.text_weight`;
  expect(refused({ [key]: 600 })).toMatchObject([{ key, reason: expect.stringContaining("not a known look setting") }]);
});

it.each(["answer_text", "button"])("refuses step weights on %s", other => {
  for (const key of [picked, upcoming]) {
    expect(refused({ [key]: 600 }, other)).toMatchObject([{ key, reason: expect.stringContaining("text weight is not offered") }]);
  }
});

const sheet = (saved?: Looks, funnel?: Looks) => themeLookSheet("#page", { saved, funnel }, { desktopMin: "640px" });
const row = '#page :where(.lg-frame-region.lg-frame-progress[data-frame-region="progress"])';
const selectors = `${row} .lg-progress-label[data-lg-step-on],${row} [data-lg-progress-label][data-lg-step-on]`;
const rule = (n: number) => `${selectors}{font-weight:${n}!important}`;

it("overrides inline weight only on picked labels on phones and desktop", () => {
  expect(sheet(label({ [picked]: 400, [picked + "@desktop"]: 800, [upcoming]: 200 }))).toBe(
    rule(400) + "body:has(#page){container:lg-page / inline-size!important}@container lg-page (min-width: 640px){" + rule(800) + "}");
});

it("picked alone draws one rule and upcoming alone draws nothing", () => {
  expect(sheet(label({ [picked]: 600 }))).toBe(rule(600));
  expect(sheet(label({ [upcoming]: 300, [upcoming + "@desktop"]: 500 }))).toBe("");
});

it("funnel weights override theme weights until removed", () => {
  const saved = label({ [picked]: 300, [upcoming]: 400 });
  const funnel = label({ [picked]: 800, [upcoming]: 200 });
  expect(mergeThemeLooks(saved, funnel)).toEqual(funnel);
  expect(sheet(saved, funnel)).toBe(rule(800));
  expect(mergeThemeLooks(saved, {})).toEqual(saved);
  expect(sheet(saved, {})).toBe(rule(300));
});

it("lists only the declared picked state in the progress label panel", () => {
  const keys = lookPanelRole(role).tabs.flatMap(t => t.keys.map(k => k.key));
  expect(keys.filter(k => k.endsWith("text_weight"))).toEqual([picked]);
  expect(keys).not.toContain("text.weight");
});

// Full visitor HTML and sheet, equal to release 1 (adc461aa) but for the file names of the scripts l1, l6-text and l6-progress, with the renderer's pinned clock and ids.
it("preserves page and sheet bytes with no looks and with step colours alone", async () => {
  const db = seed();
  try {
    const renderer = await todayRenderer();
    const frame = { version: 1, template: "header-footer", progress: { style: "dyn_sections" } };
    db.prepare("UPDATE leadgen_funnels SET frame_config_json=?").run(JSON.stringify(frame));
    const version = db.prepare("SELECT * FROM leadgen_funnel_variants").get();
    const colours = label({ "state.picked.text_colour": "#123456", "state.upcoming.text_colour": "#789ABC" });
    const hashes = [];
    for (const looks of [undefined, colours]) {
      db.prepare("UPDATE leadgen_funnels SET theme_json=?").run(looks ? JSON.stringify({ looks }) : null);
      const funnel = db.prepare("SELECT * FROM leadgen_funnels").get();
      const input = await renderer.resolve(env(db).DB, { site_id: "example", settings_overrides_json: null, quote_id: 61 }, funnel, version);
      const html = renderer.page(input, null);
      if (looks) expect(html).toContain("#123456");
      expect(sheet(looks)).toBe(looks ? selectors + "{color:#123456!important}" : "");
      hashes.push(createHash("sha256").update(recordedPage(html)).digest("hex"));
    }
    expect(hashes).toEqual([
      "0cb514e98e5ab40f878d7f573fcfda7d7bb4c1fa89f00e06c1453cea77dd515e",
      "6f284eea63c515f740065b931ccc536babdcfbd357d5a805f6ce4f42ddab3389",
    ]);
  } finally { db.close(); }
});
