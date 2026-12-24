// Order 20: two settings of the line chart, pressed in the real editor, saved, loaded again and seen on the visitor's page at 390 and 1280.
//   Start colour: the colour at the START of a line that changes colour. Its end stays as it is.
//   Running value size: the size of the running value alone. Point labels, callout, note, counter and message keep theirs.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Page } from "playwright";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { openAsold, parse, rootOf, WIDTHS, type Obj, type Stored } from "./helpers/dyn-look-p05-asold";

const ENTRY = "part-line-chart", row = (name: string) => MAP_ROWS.find(r => r.control === `${ENTRY}/style/${name}`)!;
const START = { row: row("start-colour"), value: "accent" }, SIZE = { row: row("running-value-size"), value: 40 };
type Setting = typeof START | typeof SIZE;
let proof: Awaited<ReturnType<typeof openAsold>>;
beforeAll(async () => { proof = await openAsold(); }, 120_000);
afterAll(() => proof?.close());

/** A line that changes colour from start to end and has every kind of word a line can have. Neither setting is stored. */
const line = (gradient: boolean): Obj => ({ kind: "line", fill: { mode: "value", seconds: 1, show: "number", messages: ["Message"] }, start: { num: 0 }, end: { num: 100 }, note_under_chart: "Note",
  line: { shape: "straight", points: 4, labels: "every", area: false, gradient, point_labels: "bubble", callout: { point: 2, text: "Callout" }, running_value: true } });

interface Drawn { words: Record<string, number>; start: string; end: string; accent: string }
/** In the page: the size of every word of the chart, and the colours of the line's two ends (a plain line has one). */
const LOOK = (root: string) => `(() => { const host = document.querySelector(${JSON.stringify(root)}), words = {}, size = e => parseFloat(getComputedStyle(e).fontSize);
  if (!host) throw new Error("the chart is not on the page");
  const add = (name, all) => { all = [...all].filter(e => e.textContent.trim()); if (!all.length && name !== "counter") throw new Error("the line shows no " + name); all.forEach((e, i) => words[name + (i ? " " + (i + 1) : "")] = size(e)); };
  add("point label", host.querySelectorAll("svg text"));
  for (const [name, mark] of [["callout", "line-callout"], ["note", "line-note"], ["counter", "count"], ["message", "message"], ["running value", "line-running"]]) add(name, host.querySelectorAll("[data-lg-dyn-" + mark + "]"));
  const path = [...host.querySelectorAll("svg path")].find(e => e.hasAttribute("stroke-dashoffset"));
  if (!path) throw new Error("no line is drawn");
  const id = /url\\(["']?[^#"')]*#([^"')]+)/.exec(path.getAttribute("stroke") || ""), stops = id ? [...document.getElementById(id[1]).querySelectorAll("stop")] : [];
  const colour = stops.length ? e => getComputedStyle(e).stopColor : () => getComputedStyle(path).stroke;
  const probe = host.appendChild(document.createElement("i"));
  probe.style.color = "var(--lg-dyn-role-accent, var(--lg-accent))"; // the theme's Accent, as every part takes it
  const accent = getComputedStyle(probe).color;
  probe.remove();
  return { words, start: colour(stops[0]), end: colour(stops[stops.length - 1]), accent }; })()`;

/** The line as the visitor sees it, with what is stored for this funnel. */
async function drawn(s: Stored, qid: string, width: number): Promise<Drawn> {
  const page = await proof.cam.open((await proof.world.draw(ENTRY, s)).page, width, false);
  try { return await page.evaluate(LOOK(rootOf(qid))) as Drawn; } finally { await page.context().close(); }
}
/** Runs `use` with this line stored; `more`: what the part and the funnel hold beside it. */
async function withLine(gradient: boolean, more: { look?: Obj; funnelLooks?: Obj }, use: (qid: string) => Promise<void>): Promise<void> {
  const w = proof.world, full = structuredClone(w.read(ENTRY)), content = parse(full.section.content_json), node = (content.components as Obj[]).find(n => n.props?.kind === "line")!;
  node.props = line(gradient);
  delete node.look;
  delete node.design_overrides;
  if (more.look) node.look = more.look;
  const funnelTheme = more.funnelLooks ? { ...full.funnelTheme, looks: more.funnelLooks } : full.funnelTheme;
  await w.stored(ENTRY, { ...full, funnelTheme, section: { ...full.section, content_json: JSON.stringify(content) } }, () => use(String(node.question_id)));
}
const saved = (qid: string): Obj => (parse(proof.world.read(ENTRY).section.content_json).components as Obj[]).find(n => n.question_id === qid)!;
/** Sets the value as a person does ("" clears it), saves, and reads the panel again after the reload. */
async function press(set: Setting, value: string | number, qid: string, width: number): Promise<void> {
  const { press: p, world: w } = proof, page: Page = await p.openControl(set.row, w.read(ENTRY), qid);
  await page.setViewportSize({ width, height: 2000 });
  let shows: (() => Promise<string | null>) | null;
  if (value === "") {
    const at = p.rowOn(page, set.row.control), field = set === SIZE ? at.locator("input:visible").first() : at.locator("select").first();
    const theme = set === SIZE ? "" : await field.locator("option").evaluateAll(all => (all as unknown as { value: string; textContent: string }[]).find(o => o.textContent.startsWith("Theme"))!.value);
    if (set === SIZE) { await field.fill(""); await field.press("Tab"); } else await field.selectOption(theme);
    shows = async () => { const now = await field.inputValue(); return now === theme ? null : `it shows ${now}`; };
  } else shows = await p.setValue(page, set.row, { option: String(value), value, writes: [] });
  expect(shows, "the panel took the value").not.toBeNull();
  const loaded = page.waitForEvent("load"); // a good save opens the section again
  loaded.catch(() => {});
  const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), page.locator("#lg-section-save").first().click()]);
  expect(reply.status(), await reply.text().catch(() => "")).toBe(200);
  await loaded;
  await p.openControl(set.row, w.read(ENTRY), qid);
  expect(await shows!(), "the panel after a reload").toBeNull();
}
const chart = (node: Obj): Obj => node.props.dyn?.chart ?? {};

it.each(WIDTHS)("Start colour at %i: a line that changes colour starts in it, its end and its words stay; cleared, it is as before", async width => {
  await withLine(true, {}, async qid => {
    const w = proof.world, before = await drawn(w.read(ENTRY), qid, width);
    expect(before.start, "the line really changes colour").not.toBe(before.end);
    await press(START, START.value, qid, width);
    const after = await drawn(w.read(ENTRY), qid, width);
    console.log(`start colour ${width}: ${before.start} to ${before.end}, then ${after.start} to ${after.end}; stored ${JSON.stringify([saved(qid).look, chart(saved(qid))])}`);
    expect(before.start, "it did not start in Accent").not.toBe(before.accent);
    expect(after).toEqual({ ...before, start: before.accent });
    await press(START, "", qid, width);
    expect(await drawn(w.read(ENTRY), qid, width), "cleared").toEqual(before);
  });
}, 240_000);

it.each(WIDTHS)("Start colour at %i: a line of one colour is drawn in it", async width => {
  await withLine(false, {}, async qid => {
    await press(START, START.value, qid, width);
    const after = await drawn(proof.world.read(ENTRY), qid, width);
    expect([after.start, after.end]).toEqual([after.accent, after.accent]);
  });
}, 240_000);

it.each(WIDTHS)("Running value size at %i: only the running value changes; another size, then cleared", async width => {
  await withLine(true, {}, async qid => {
    const w = proof.world, before = await drawn(w.read(ENTRY), qid, width);
    await press(SIZE, 40, qid, width);
    const after = await drawn(w.read(ENTRY), qid, width), changed = Object.keys(before.words).filter(k => before.words[k] !== after.words[k]);
    console.log(`running value size ${width}: ${changed.map(k => `${k} ${before.words[k]} to ${after.words[k]}`).join(", ")}; stored ${JSON.stringify([saved(qid).look, chart(saved(qid))])}`);
    expect(after).toEqual({ ...before, words: { ...before.words, "running value": 40 } });
    await press(SIZE, 30, qid, width);
    expect((await drawn(w.read(ENTRY), qid, width)).words).toEqual({ ...before.words, "running value": 30 });
    await press(SIZE, "", qid, width);
    expect(await drawn(w.read(ENTRY), qid, width), "cleared").toEqual(before);
  });
}, 300_000);

it.each(WIDTHS)("at %i the part's own values win over a chart label size and a line colour set for the whole funnel, which keep the rest", async width => {
  await withLine(false, { funnelLooks: { chart_label: { "text.size": 22 }, chart_drawing: { "box.border.colour": "#AA0000" } } }, async qid => {
    const w = proof.world, before = await drawn(w.read(ENTRY), qid, width);
    expect([before.words["note"], before.start], "the funnel's looks reach the line").toEqual([22, "rgb(170, 0, 0)"]);
    await press(SIZE, 40, qid, width);
    await press(START, START.value, qid, width);
    expect(await drawn(w.read(ENTRY), qid, width)).toEqual({ words: { ...before.words, "running value": 40 }, start: before.accent, end: before.accent, accent: before.accent });
  });
}, 300_000);

it.each(WIDTHS)("at %i a line colour stored as a look on the part: the panel names it, Theme takes it back", async width => {
  await withLine(false, { look: { chart_drawing: { "box.border.colour": "#AA0000" } } }, async qid => {
    const w = proof.world, { press: p } = proof, page = await p.openControl(START.row, w.read(ENTRY), qid), at = p.rowOn(page, START.row.control);
    await page.setViewportSize({ width, height: 2000 });
    expect((await drawn(w.read(ENTRY), qid, width)).start).toBe("rgb(170, 0, 0)");
    expect(await at.locator("select option:checked").textContent()).toBe("#AA0000");
    expect(await at.locator("[data-insp-taken]").textContent()).toContain("#AA0000 now");
    await press(START, "", qid, width);
    expect(saved(qid).look).toBeUndefined();
    expect((await drawn(w.read(ENTRY), qid, width)).start).not.toBe("rgb(170, 0, 0)");
  });
}, 300_000);

it.each(WIDTHS)("at %i a value stored as a look before is drawn on, also beside a new press", async width => {
  await withLine(false, { look: { chart_label: { "text.size": 22 }, chart_drawing: { "box.border.colour": "#AA0000" } } }, async qid => {
    const w = proof.world, before = await drawn(w.read(ENTRY), qid, width);
    expect([before.words["note"], before.words["running value"], before.start]).toEqual([22, 22, "rgb(170, 0, 0)"]);
    await press(SIZE, 40, qid, width);
    expect(await drawn(w.read(ENTRY), qid, width)).toEqual({ ...before, words: { ...before.words, "running value": 40 } });
  });
}, 300_000);
