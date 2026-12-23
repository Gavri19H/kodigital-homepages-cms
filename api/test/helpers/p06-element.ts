// P06 TA-1: recipe ELEMENT (PLAN-P06 §5.0) on P01's check-7 pages. One offered value is saved the way the look panel
// saves it (POST /looks/plan, then exactly the requests it returns), the place is drawn again by the real renderers,
// and the named CSS property is read on that element in Chromium. A selector match is never the proof: the element
// must be there and shown before the save (else the test fails with "not drawn"), must not already have the expected
// value, and must have it after.
import { chromium, type Browser, type Page } from "playwright";
import sharp from "sharp";
// The dynamic options register themselves when the look module loads; the part validators need them.
import "../../src/public/leadgen/look/index";
import { VIEWPORTS, WIDTHS, load, type Width } from "../../scripts/dyn-look/check7";
import { validateSectionContent, type LeadgenComponentNode } from "../../src/public/leadgen/components/content-schema";
import { PUBLIC_ID_PREFIXES, ULID_LENGTH } from "../../src/leadgen/ids";
import { studioDrawing } from "../../src/admin/leadgen/studio/dynamic-preview";
import { studioOffersScript } from "../../src/admin/leadgen/studio/play";

import { loadVehicleRenderData } from "../../src/leadgen/vehicles/store";
import { validateFrameConfig } from "../../src/public/leadgen/designs/frames";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { call } from "./dyn-look-editor-save";
import { PLACES, drawPlace, setup, teardown, type Check7Harness, type Place } from "./dyn-look-check7-pages";

export { PLACES, WIDTHS, type Place, type Width };
export type Obj = Record<string, unknown>;
export type Look = string | number | boolean;
export interface Element {
  role: string; part: string; node: string; key: string; value: Look;
  /** The CSS property read on the node; "pixel" = a pixel of the colour in the node's picture; "tick" = the check sign after it (S0, REQUESTS line 2262); "first font" = the first family. */
  property: string;
  want: string;
  /** Reaches the element as a visitor does (opens the pop-up, answers the question); runs before every reading. */
  open?: (page: Page) => Promise<void>;
  /** What the same save must leave alone (another element, or this one's other property): compared before and after. */
  unchanged?: readonly { node: string; property: string }[];
  /** Places that draw this element today; default: all four. */
  places?: readonly Place[];
}
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const THEMES_KEY = "lg-funnel-themes";
const LG = "/api/admin/leadgen";

/** `#RRGGBB` as Chromium computes it. */
export const rgb = (hex: string): string => `rgb(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

/** The every-part funnel with `frame` over its frame and `parts[id]` run on that part's node, both through the
 *  product's own validators, then resolved again as the visitor page resolves it. */
export async function dressed(frame: Obj, parts: Readonly<Record<string, (node: Obj, content: Obj) => void>> = {},
  extra: readonly { name: string; mode: "header" | "popup" | "page"; components: Obj[]; dyn?: Obj }[] = []): Promise<Check7Harness> {
  const h = await setup(), stage = h.everyPart!, popups: (typeof stage.section)[] = [];
  const merge = (a: Obj, b: Obj): Obj => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map(k =>
    [k, isObj(a[k]) && isObj(b[k]) ? merge(a[k], b[k]) : k in b ? b[k] : a[k]]));
  const next = merge(JSON.parse(String(stage.funnel.frame_config_json)) as Obj, frame);
  const errors = validateFrameConfig(next).problems.filter(p => p.severity === "error");
  if (errors.length) throw new Error(`the dressed frame is not valid: ${JSON.stringify(errors)}`);
  stage.funnel.frame_config_json = JSON.stringify(next);
  h.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(stage.funnel.frame_config_json, stage.funnel.id);
  for (const [id, edit] of Object.entries(parts)) {
    const section = stage.sections.find(s => s.section_name === id);
    if (!section) throw new Error(`no section for ${id}`);
    const content = JSON.parse(String(section.content_json)) as { components: Obj[] };
    edit(content.components[1]!, content);
    const issues = validateSectionContent(content, "button").errors;
    if (issues.length) throw new Error(`the dressed ${id} is not valid: ${JSON.stringify(issues)}`);
    section.content_json = JSON.stringify(content);
    h.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(section.content_json, section.id);
  }
  for (const { name, mode, components, dyn } of extra) {
    const issues = validateSectionContent({ components }, "button").errors;
    if (issues.length) throw new Error(`the ${name} section is not valid: ${JSON.stringify(issues)}`);
    const { id: _id, ...row } = stage.sections[0]!;
    const next = { ...row, public_id: PUBLIC_ID_PREFIXES.section + name.toUpperCase().replace(/[^A-Z]/g, "").padStart(ULID_LENGTH, "0"),
      section_name: name, display_mode: mode === "page" ? null : mode, content_json: JSON.stringify({ components }), dyn_json: dyn ? JSON.stringify(dyn) : null };
    h.db.prepare(`INSERT INTO leadgen_sections (${Object.keys(next).join(",")}) VALUES (${Object.keys(next).map(() => "?").join(",")})`)
      .run(...Object.values(next));
    const section = h.db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(next.public_id) as typeof stage.section;
    if (mode === "header") {
      h.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)").run(stage.funnel.quote_id, "header",
        JSON.stringify({ section: next.public_id, slots: ["left", "centre", "right"] }));
    } else if (mode === "popup") popups.push(section);
    else {
      h.db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, quote_id, section_id, position, page_id, slot_id) VALUES (?, NULL, ?, ?, NULL, NULL)")
        .run(stage.variant.id, section.id, stage.sections.length);
      stage.sections.push(section);
    }
  }
  const site = h.db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=?").get(stage.funnel.quote_id);
  stage.input = await h.today.resolve(h.env.DB, site, stage.funnel, stage.variant);
  // Resolved pop-ups are sections outside the ordered page plan (resolver.ts), as check 7 adds its own.
  if (popups.length) stage.input.popups = popups.map((section, i) => ({ position: stage.input.sections.length + i, section })) as never;
  stage.sections.push(...popups);
  return h;
}

/** Saves the rows' looks on the theme as the look panel does, one after the other. A refused row is listed with its
 *  reason (it never counts as a red) and does not stop the others. */
export async function saveLooks(h: Check7Harness, rows: readonly Element[]): Promise<{ record: Obj; refused: Map<Element, Error> }> {
  h.store.set(THEMES_KEY, h.themesJson);
  const refused = new Map<Element, Error>();
  let record = h.record;
  for (const row of rows) {
    try { record = await saveRole(h, row.role, { [row.key]: row.value }); } catch (e) { refused.set(row, e as Error); }
  }
  return { record, refused };
}
/** One save of the look panel: the plan route, then exactly the requests it returns. */
export async function savePlan(h: Check7Harness, target: Obj, role: string, changes: Obj): Promise<void> {
  const plan = await call(h, "POST", "/looks/plan", { ...target, role, changes });
  if (plan.status !== 200) throw new Error(`REFUSED (not a red): ${role} ${JSON.stringify(changes)}: ${plan.text.slice(0, 200)}`);
  for (const { method, url, body } of (JSON.parse(plan.text) as { requests: { method: string; url: string; body: unknown }[] }).requests) {
    const res = await call(h, method, url.slice(LG.length), body);
    if (res.status !== 200) throw new Error(`REFUSED (not a red): ${method} ${url} ${res.status} ${res.text.slice(0, 200)}`);
  }
}
async function saveRole(h: Check7Harness, role: string, changes: Obj): Promise<Obj> {
  await savePlan(h, { scope: "theme", targetId: h.themeId }, role, changes);
  const record = (JSON.parse(h.store.get(THEMES_KEY)!) as Record<string, Obj>)[h.themeId]!;
  const stored = (record.looks as Record<string, Obj> | undefined)?.[role];
  for (const [key, value] of Object.entries(changes)) {
    if (stored?.[key] !== value) throw new Error(`REFUSED (not a red): the theme kept ${role} ${key} = ${JSON.stringify(stored?.[key])}`);
  }
  return record;
}

export async function draw(h: Check7Harness, place: Place, part: string, record: Obj): Promise<string> {
  const stage = h.everyPart!;
  if (place === "page") {
    for (const key of [...h.store.keys()]) if (key !== THEMES_KEY) h.store.delete(key);
    // The car list comes from the product's own loader, as in serve.ts.
    const nodes = stage.input.sections.flatMap(r => (JSON.parse(String(r.section.content_json)) as { components: LeadgenComponentNode[] }).components);
    const html = h.today.page(stage.input, record, undefined, await loadVehicleRenderData(h.env, nodes)), own = stage.sections.find(s => s.section_name === part);
    if (!own) return html;
    // Plans, prices and add-ons are built from the offers' local prices, the same ones Play uses.
    const { components } = JSON.parse(String(own.content_json)) as { components: LeadgenComponentNode[] };
    const { offers } = await studioDrawing(h.env.DB, components, {}, stage.funnel.public_id, stage.variant.public_id);
    const prices = studioOffersScript(offers);
    return html.replace("</head>", () => prices + "</head>");
  }
  stage.section = stage.sections.find(s => s.section_name === part) ?? stage.sections[0]!;
  const html = await drawPlace(h, place, { ...record, funnel: {} });
  if (place !== "play") return html;
  // The editor's Play adds the funnel's saved timers to the page in the browser (studio/play.ts quoteVariables).
  // The test's database stores timers for one funnel only.
  const row = h.db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE area='variables'").get() as { json: string } | undefined;
  if (!row) return html;
  const timers = (JSON.parse(row.json) as { timers: Obj[] }).timers.map(({ id, start, seconds }) => ({ id, start, seconds }));
  return html.replace(/(<script[^>]*id="lg-config"[^>]*>)([^<]*)/, (_all, open: string, json: string) => {
    const config = JSON.parse(json) as { dyn?: { quote?: Obj } };
    config.dyn = { ...config.dyn, quote: { ...config.dyn?.quote, variables: { timers } } };
    return open + JSON.stringify(config).replace(/</g, "\\u003c");
  });
}

/** The visitor page starts on screen 1: go to the part's own screen with the page's own engine. */
export async function goTo(page: Page, node: string): Promise<void> {
  await page.evaluate<void>(`(() => {
    const el = document.querySelector(${JSON.stringify(node)}), screen = el && el.closest("[data-lg-section]");
    if (!screen || !screen.hidden || !window.__LG_DYN__) return;
    let engine;
    window.__LG_DYN__.register("p06", { boot(api) { engine = api; } });
    engine.goTo(Number(screen.dataset.lgIndex));
  })()`);
}

const PSEUDO = /::(before|after)$/;
/** On the visitor page every screen is in one document: a part's row reads only its own screen. */
async function read(page: Page, h: Check7Harness, place: Place, el: Element): Promise<string> {
  const pseudo = PSEUDO.exec(el.node)?.[0] ?? "", node = el.node.replace(PSEUDO, "");
  // The frame, a pop-up and an answer message are drawn beside the screens, not in one.
  const own = place === "page" && !/popup|toast|lg-frame-/.test(node) && h.everyPart!.sections.find(s => s.section_name === el.part);
  const scope = own ? `[data-lg-section-id="${String(own.public_id)}"]` : "";
  await goTo(page, scope || node);
  await el.open?.(page);
  // A short wait for entrances: a redirect ring runs for the whole countdown.
  await page.evaluate<void>(`Promise.race([new Promise(done => setTimeout(done, 1500)), Promise.all(document.getAnimations()
    .filter(a => a.effect.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => {})))])`);
  if (el.property === "pixel" || el.property === "pixel above") {
    const shown = (scope ? page.locator(scope).locator(node) : page.locator(node)).filter({ visible: true }).first();
    if (!await shown.count()) return "not drawn";
    const box = (await shown.boundingBox())!;
    const { data, info } = await sharp(await (el.property === "pixel" ? shown.screenshot()
      : page.screenshot({ clip: { x: box.x + box.width / 2 - 4, y: box.y - 6, width: 8, height: 4 } }))).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const [r, g, b] = [1, 3, 5].map(i => parseInt(el.want.slice(i, i + 2), 16)) as [number, number, number];
    for (let i = 0; i < data.length; i += info.channels) {
      if (Math.abs(data[i]! - r) + Math.abs(data[i + 1]! - g) + Math.abs(data[i + 2]! - b) <= 12) return el.want;
    }
    return "no such pixel";
  }
  return page.evaluate<string>(`(() => {
    const all = [...document.querySelectorAll(${JSON.stringify(node)})].filter(e => !${JSON.stringify(scope)} || e.closest(${JSON.stringify(scope)}));
    const hides = ${JSON.stringify(el.property === "display")};
    const el = all.find(e => e.getClientRects().length) || (hides ? all[0] : undefined);
    if (el && ${JSON.stringify(el.property === "tick")}) {
      return getComputedStyle(el, "::after").content.includes("\u2713") ? "tick" : "no tick";
    }
    if (el && ${JSON.stringify(el.property === "first font")}) {
      return '"' + getComputedStyle(el).fontFamily.split(",")[0].replace(/["']/g, "").trim() + '"';
    }
    return el ? getComputedStyle(el, ${JSON.stringify(pseudo || null)}).getPropertyValue(${JSON.stringify(el.property)}) : "not drawn";
  })()`);
}

let browser: Promise<Browser> | undefined;
export async function close(): Promise<void> {
  await (await browser?.catch(() => undefined))?.close();
  browser = undefined;
  await teardown();
}

/** Rows whose looks can be saved together: one value per role and key, and a hidden element never beside another row. */
export function batches(rows: readonly Element[]): Element[][] {
  const out: { rows: Element[]; values: Map<string, Look>; alone: boolean }[] = [];
  for (const row of rows) {
    const id = `${row.role} ${row.key}`, alone = row.value === false || !!row.unchanged;
    let at = alone ? undefined : out.find(b => !b.alone && (!b.values.has(id) || b.values.get(id) === row.value));
    if (!at) out.push(at = { rows: [], values: new Map(), alone });
    at.rows.push(row);
    at.values.set(id, row.value);
  }
  return out.map(b => b.rows);
}

type Kept = { node: string; property: string };
const loads = new Map<string, Promise<Map<Element | Kept, string | Error>>>();
/** Every row of `part` read in one drawing (one page load per part, place, width and set of looks). */
function readings(h: Check7Harness, name: string, rows: readonly Element[], place: Place, width: Width,
  look: () => Promise<{ record: Obj; refused?: Map<Element, Error> }>) {
  const id = `${name} ${rows[0]!.part} ${place} ${width}`;
  let pending = loads.get(id);
  if (!pending) loads.set(id, pending = (async () => {
    const found = new Map<Element | Kept, string | Error>();
    const page = await (await (browser ??= chromium.launch())).newPage({ viewport: VIEWPORTS[width] });
    try {
      await page.route("**/*", route => route.fulfill({ status: 404, body: "" }));
      await page.route("**/lg/dyn/l8/offer*", async route => {
        const res = await leadgenPublicRouter.request("/lg/dyn/l8/offer", { method: "POST",
          headers: { "content-type": "application/json" }, body: route.request().postData() ?? "" }, h.env);
        await route.fulfill({ status: res.status, contentType: "application/json", body: await res.text() });
      });
      const { record, refused } = await look();
      await load(page, await draw(h, place, rows[0]!.part, record), "page");
      for (const row of rows) {
        found.set(row, refused?.get(row) ?? await read(page, h, place, row).catch((e: Error) => e));
        for (const other of row.unchanged ?? []) found.set(other, await read(page, h, place, { ...row, ...other }).catch((e: Error) => e));
      }
    } finally { await page.close(); }
    return found;
  })());
  return pending;
}

let queue: Promise<unknown> = Promise.resolve();
/** ELEMENT for `el` of `rows` in one place at one width: the reading after its look is saved. Before the save the
 *  element is drawn there and does not have the value yet; anything else throws, and is not a red. */
export function element(h: Check7Harness, rows: readonly Element[], el: Element, place: Place, width: Width): Promise<string> {
  const next = queue.then(async () => {
    const sets = batches(rows), n = sets.findIndex(set => set.includes(el));
    const drawnIn = (set: readonly Element[]) => set.filter(r => r.part === el.part && (r.places ?? PLACES).includes(place));
    const base = async () => { h.store.set(THEMES_KEY, h.themesJson); return { record: h.record }; };
    const first = await readings(h, "before", drawnIn(rows), place, width, base), before = first.get(el);
    if (before instanceof Error) throw before;
    if (before === "not drawn") throw new Error(`NOT DRAWN (not a red): ${el.node} in ${place} at ${width}`);
    if (before === el.want) throw new Error(`NO CONTRAST (not a red): ${el.node} already has ${el.property} ${el.want}`);
    // A row with an `unchanged` list is saved alone (see batches), so nothing else can have moved it.
    const then = await readings(h, `set ${n}`, drawnIn(sets[n]!), place, width, () => saveLooks(h, drawnIn(sets[n]!))), after = then.get(el);
    if (after instanceof Error) throw after;
    for (const other of el.unchanged ?? []) {
      const was = first.get(other), is = then.get(other);
      if (was instanceof Error || was === "not drawn") throw new Error(`NOT DRAWN (not a red): ${other.node} in ${place} at ${width}`);
      if (was !== is) throw new Error(`CHANGED: ${other.node} ${other.property} was ${was}, is ${String(is)} after the save`);
    }
    return after!;
  });
  queue = next.catch(() => undefined);
  return next;
}

/** Puts the elements of `selector` in a state by its own attribute: canvas and Preview run no script that would set it. */
export const mark = (selector: string, attribute: string) => async (page: Page): Promise<void> => {
  await page.evaluate<void>(`document.querySelectorAll(${JSON.stringify(selector)}).forEach(e => e.setAttribute(${JSON.stringify(attribute)}, "true"))`);
};
/** Answers the question whose reply shows the answer message (check 7's "part-group" screen). */
export async function openToast(page: Page): Promise<void> {
  if (await page.locator("[data-l2-toast]").filter({ hasText: /\S/ }).count()) return;
  await page.evaluate<void>(`(() => {
    const screen = document.querySelector('[data-lg-question$="_toast"]').closest("[data-lg-section]");
    let engine;
    window.__LG_DYN__.register("p06-toast", { boot(api) { engine = api; } });
    if (screen.hidden) engine.goTo(Number(screen.dataset.lgIndex));
  })()`);
  await page.locator('[data-lg-question$="_toast"] button[data-lg-choice]').first().click({ timeout: 3000 });
  await page.locator("[data-l2-toast]").filter({ hasText: /\S/ }).first().waitFor({ timeout: 3000 });
}

/** A fresh browser page at `width` with `markup` loaded and settled; the caller closes it. */
export async function opened(markup: string, width: Width): Promise<Page> {
  const page = await (await (browser ??= chromium.launch())).newPage({ viewport: VIEWPORTS[width] });
  // Every picture is a real one (4:1), so its drawn height is the page's own rule and not a broken-picture box.
  const picture = await sharp({ create: { width: 640, height: 160, channels: 3, background: "#224466" } }).png().toBuffer();
  await page.route("**/*", route => route.fulfill(route.request().resourceType() === "image"
    ? { contentType: "image/png", body: picture } : { status: 404, body: "" }));
  await load(page, markup, "page");
  return page;
}
/** The drawn document of one place, as the readings see it (used to find an element's node). */
export async function dump(h: Check7Harness, place: Place, part: string): Promise<string> {
  h.store.set(THEMES_KEY, h.themesJson);
  const page = await opened(await draw(h, place, part, h.record), WIDTHS[0]!);
  try { return await page.content(); } finally { await page.close(); }
}
/** The place's own markup, before any browser. */
export const html = (h: Check7Harness, place: Place, part: string): Promise<string> => draw(h, place, part, h.record);
