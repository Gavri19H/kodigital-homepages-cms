// Beside a chart's area colour the panel says why the box around the chart stays painted, and only while it does (S0-0206).
// The sentence and the page's own rule (chartBox in look/css.ts) are compared for every case; the browser cases are in dyn-look-p01-chart-card.
import { runInNewContext } from "node:vm";
import { expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { lookPanelScript } from "../src/admin/leadgen/look-panel/panel";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { themeLookSheet } from "../src/public/leadgen/look/css";
import "./helpers/dyn-look-b3"; // gives the small DOM what the look panel needs
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { env } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const THEME = "The box stays because the theme sets a colour for chart labels.", OWN = "The box stays because the funnel sets a colour for chart labels.";
const TEXT = "The box stays because a text colour is set for the chart.", GRADIENT = "The box stays because the area is a gradient.";
const AREA = { "box.fill.colour": "#12AB34" }, WHITE = { "text.colour": "#FFFFFF" };
const labels = { visuals: { labels: "accent" } };
const theme = {
  id: "thm_sample", name: "Sample",
  roles: { brand_primary: "#335577", accent: "#568123", page_bg: "#FFFFFF", card: "#EEEEEE", text: "#222222", success: "#007700", error: "#990000" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

function editor(saved: Obj, own: Obj = {}) {
  const db = seed(), { kv, store } = makeKvStub();
  onTestFinished(() => db.close());
  Object.assign(kv, { async list({ prefix = "" }) {
    return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true };
  } });
  const bindings = { ...env(db), CACHE: kv };
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: { ...theme, ...saved } }));
  db.prepare("UPDATE leadgen_funnels SET theme_json = ?").run(JSON.stringify({ theme_id: theme.id, engine: "dyn", ...own }));
  const request = (url: string, init?: RequestInit) => admin.request(url, init ?? {}, bindings);
  /** What the page paints with everything stored now. */
  const painted = () => {
    const record = (JSON.parse(store.get(LEADGEN_THEMES_KV_KEY)!) as Obj)[theme.id], funnelTheme = JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels").get() as Obj).theme_json) as Obj;
    return /background-color:#12AB34/i.test(themeLookSheet(".page", { saved: record.looks, funnel: funnelTheme.looks, theme: record, funnelTheme }, { desktopMin: "1024px" }));
  };
  return { request, painted };
}
/** The panel open in the page, with the rows of one or more elements. */
async function panel(e: ReturnType<typeof editor>, ...roles: string[]) {
  const pick = (id: string) => `<div data-insp-control="theme-charts/charts/${id}"><select><option value="">Theme default</option><option value="accent">Accent</option></select></div>`;
  const doc = miniDocument(`<body><div data-insp-entry="part-defaults"><div data-insp-tab="Answers"></div></div><div data-insp-entry="theme-charts">${pick("fill-under-a-line")}${pick("labels")}</div></body>`);
  const inspector: Obj = { populate() {}, funnelContext: () => Promise.resolve({ public_id: FUNNEL }) };
  runInNewContext(lookPanelScript(), { window: { __LG_INSPECTOR__: inspector }, document: doc, fetch: e.request, console });
  if (roles.length) inspector.populate("part-defaults");
  const at = (role: string, selector: string) => doc.querySelector(`[data-look-kind="${role}"] ${selector}`)!;
  for (const role of roles) {
    await vi.waitFor(() => expect(at(role, "[data-look-kind-toggle]")).not.toBeNull());
    at(role, "[data-look-kind-toggle]").click();
    await vi.waitFor(() => expect(at(role, "[data-look-key]")).not.toBeNull());
  }
  return { doc, inspector, at, area: () => at("chart_drawing", '[data-look-key="box.fill.colour"]').textContent };
}

const CASES: [name: string, saved: Obj, own: Obj, sentence: string | null][] = [
  ["a theme without labels", { looks: { chart_drawing: AREA } }, {}, null],
  ["a theme with labels", { looks: { chart_drawing: AREA }, dyn: labels }, {}, THEME],
  ["a theme whose labels are a look", { looks: { chart_drawing: AREA, chart_label: WHITE } }, {}, THEME],
  ["labels on a computer only", { looks: { chart_drawing: AREA, chart_label: { "text.colour@desktop": "#FFFFFF" } } }, {}, THEME],
  ["another label setting", { looks: { chart_drawing: AREA, chart_label: { "text.size": 12 } } }, {}, null],
  ["the funnel's own area, the theme's labels", { dyn: labels }, { looks: { chart_drawing: AREA } }, THEME],
  ["the funnel's own labels", { looks: { chart_drawing: AREA } }, { looks: { chart_label: WHITE } }, OWN],
  ["the funnel's own older labels", { looks: { chart_drawing: AREA } }, { dyn: labels }, OWN],
  ["a text colour of the chart", { looks: { chart_drawing: { ...AREA, ...WHITE } } }, {}, TEXT],
  ["a gradient", { looks: { chart_drawing: AREA } }, { looks: { chart_drawing: { "box.fill.type": "gradient" } } }, GRADIENT],
  ["one colour chosen as such", { looks: { chart_drawing: { ...AREA, "box.fill.type": "solid" } } }, {}, null],
  ["a gradient of the theme under one colour of the funnel", { looks: { chart_drawing: { "box.fill.type": "gradient" } } }, { looks: { chart_drawing: { ...AREA, "box.fill.type": "solid" } } }, GRADIENT],
];
it.each(CASES)("%s: the sentence and the page agree", async (_name, saved, own, sentence) => {
  const e = editor(saved, own);
  expect(e.painted(), "the page").toBe(sentence !== null);
  const said = (await panel(e, "chart_drawing")).area();
  if (sentence) expect(said).toContain(sentence);
  expect(said.split("The box stays").length - 1).toBe(sentence ? 1 : 0);
});

it("without an area colour there is no box, and nothing is said", async () => {
  expect((await panel(editor({ dyn: labels }), "chart_drawing")).area()).not.toContain("The box stays");
});

it("labels emptied and saved: the sentence goes from the open row; a gradient picked there brings its own", async () => {
  const e = editor({ looks: { chart_drawing: AREA } }, { looks: { chart_label: WHITE } }), ui = await panel(e, "chart_drawing", "chart_label");
  expect(ui.area()).toContain(OWN);
  ui.at("chart_label", '[data-look-key="text.colour"] [data-look-reset]').click();
  ui.at("chart_label", "[data-look-save]").click();
  await vi.waitFor(() => expect(ui.area()).not.toContain("The box stays"));
  expect(e.painted()).toBe(false);
});

it("Theme > Charts: said while both colours are picked, not on the older engine", async () => {
  for (const engine of ["dyn", "classic"]) {
    const e = editor({}), request = e.request;
    // This store has no page to serve, so the route's answer about an older funnel is written here.
    if (engine === "classic") e.request = async () => new Response(JSON.stringify({ engine }));
    expect((await (await request("/api/admin/leadgen/looks/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope: "funnel", targetId: FUNNEL }) })).json() as Obj).engine).toBe("dyn");
    const ui = await panel(e);
    const row = (id: string) => ui.doc.querySelector(`[data-insp-control="theme-charts/charts/${id}"]`)!;
    const set = (id: string, value: string) => { row(id).querySelector("select")!.value = value; row(id).querySelector("select")!.fire("change"); };
    const said = () => row("fill-under-a-line").textContent.includes(THEME);
    ui.inspector.populate("theme-charts");
    set("fill-under-a-line", "accent");
    await new Promise(done => setTimeout(done, 20));
    expect(said()).toBe(false);
    set("labels", "accent");
    if (engine === "dyn") await vi.waitFor(() => expect(said()).toBe(true)); else await new Promise(done => setTimeout(done, 200));
    expect(said()).toBe(engine === "dyn");
    set("labels", "");
    expect(said()).toBe(false);
    set("labels", "accent");
    expect(said()).toBe(engine === "dyn");
    set("fill-under-a-line", "");
    expect(said()).toBe(false);
  }
});
