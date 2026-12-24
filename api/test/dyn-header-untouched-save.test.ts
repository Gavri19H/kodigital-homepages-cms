// The editor never writes a value nobody changed (press by press, through the real editor scripts and the real routes): opening the
// Header and Progress screens and saving writes nothing, and one changed setting stores that one setting and no other.
import { setImmediate as tick } from "node:timers/promises";
import { createContext, Script } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { mintPublicId } from "../src/leadgen/ids";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Client = {
  populate(screen: string, record: object, context: { owner: string }): void;
  collectOwners(): { owner: string; paths: string[] }[];
  saveOwners(): Promise<{ saved: string[]; failed: { owner: string; message: string }[] }>;
};
const api = "/api/admin/leadgen";
const funnel = mintPublicId("funnel");
const [one, two, three] = [mintPublicId("section"), mintPublicId("section"), mintPublicId("section")];
const header = "theme-header/header/";
const counterRow = header + "screen-counter-today-s-progress-counter-shown-in-the-header";
const full = { hide_on: [two], bar_hide_on: [three], place: "header", format: "number", side: "left", total: 52, start_offset: 3 };
const sections = { segments: [{ label: "First", screens: [one] }, { label: "Second", screens: [two, three] }],
  hide_on: [one], hide_unmapped: true, count_current: false };
const whole = { counter: full, sections, fill: { fills: "steps_passed" } };
const frame = { version: 1, template: "centered", header: { enabled: true, logo_align: "center", sticky: true },
  progress: { style: "dyn_counter", sticky: true }, mobile: { logo_size: "s" } };

let db: SqliteDb, environment: ReturnType<typeof env>;
beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  db = createDb();
  environment = env(db);
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Untouched', 'quote_funnel', '[]')").run(mintPublicId("quote"));
  db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, ?, 1, 'Untouched', 'active')").run(funnel);
  await markNewerEngine(db);
  db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)").run(mintPublicId("funnel_variant"));
  for (const [index, id] of [one, two, three].entries()) {
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, ?, ?, 'quote_funnel', 'life', 'Q', '{"components":[]}')`).run(index + 1, id, "Screen " + index);
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, ?, ?)").run(index + 1, index);
  }
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE id = 1").run(JSON.stringify(frame));
});
afterEach(() => { db.close(); });

const store = (settings: object) =>
  db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'progress', ?)").run(JSON.stringify(settings));
const progress = () =>
  (db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 1 AND area = 'progress'").get() as { json: string } | undefined)?.json;
const read = () => JSON.parse(progress()!);
const row = () => db.prepare("SELECT * FROM leadgen_funnels WHERE id = 1").get() as { frame_config_json: string };
const writes = () => (db.prepare("SELECT total_changes() AS n").get() as { n: number }).n;

async function open(screen: string) {
  const document = miniDocument("<html><head></head><body>"
    + renderInspectorV2({ quoteId: 1, sectionPublicId: null, live: true }, { entries: [screen] }) + "</body></html>");
  const location = { search: "?funnel=" + funnel, hash: "" };
  const sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const window = { location, sessionStorage, addEventListener() {}, setTimeout: () => 1, clearTimeout() {} } as unknown as { __LG_INSPECTOR__: Client };
  const puts: string[] = [], gets: string[] = [];
  let running = 0;
  const fetch = async (url: string, init: RequestInit = {}) => {
    running++;
    try {
      const reply = await admin.request(url, init, environment);
      (init.method && init.method !== "GET" ? puts : gets).push(url.split("?")[0]!.replace(api, "") + " " + reply.status);
      return reply;
    } finally { running--; }
  };
  const settled = async () => { do { await tick(); } while (running); await tick(); };
  const context = createContext({ document, window, location, sessionStorage, URLSearchParams, Event, FormData, fetch,
    setTimeout: () => 1, MutationObserver: class { observe() {} disconnect() {} } });
  new Script(themeScreenClientScript("theme")).runInContext(context);
  new Script(studioRecordsScript()).runInContext(context);
  const client = window.__LG_INSPECTOR__;
  client.populate(screen, {}, { owner: "section" });
  await settled();
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const input = (id: string) => field(id).querySelector("[data-insp-input]")!;
  const type = (id: string, value: string) => {
    expect(input(id).disabled, id).toBe(false);
    input(id).value = value;
    input(id).fire("input");
    input(id).fire("change");
  };
  // The choices in the order the screen shows them: Off, 5 / 52, Step 5 of 52; Left, Right.
  const press = (id: string, index: number) => field(id).querySelector('[role="group"]')!.querySelectorAll("button")[index]!.click();
  const save = async () => { const reply = await client.saveOwners(); await settled(); return reply; };
  return { client, input, type, press, save, puts, gets };
}

describe("opened and saved without a change", () => {
  const stored: [string, object | null][] = [
    ["nothing stored", null], ["an empty record", {}], ["only a hidden screen", { counter: { hide_on: [two] } }],
    ["the whole counter", { counter: full }], ["total and start without a place", { counter: { hide_on: [], total: 52, start_offset: 3 } }],
    ["start 0", { counter: { hide_on: [], place: "header", format: "step_words", start_offset: 0 } }],
    ["counter and named steps", whole],
  ];
  it.each(["theme-header", "theme-progress"].flatMap(screen => stored.map(([name, record]) => [screen, name, record] as const)))(
    "%s, %s: no request and not one byte", async (screen, _, record) => {
      if (record) store(record);
      const before = [progress(), row()], count = writes();
      const ui = await open(screen);
      expect(ui.gets).toContain("/dyn/l6/progress 200");
      expect(ui.client.collectOwners()).toEqual([]);
      expect(await ui.save()).toEqual({ saved: [], failed: [] });
      expect(await ui.save()).toEqual({ saved: [], failed: [] });
      expect(ui.puts).toEqual([]);
      expect([progress(), row()]).toEqual(before);
      expect(writes()).toBe(count);
    });
});

describe("one change stores that change only", () => {
  it("total, then start, then both typed back", async () => {
    store(whole);
    const ui = await open("theme-header");
    expect([ui.input(header + "counter-total").value, ui.input(header + "start-offset").value]).toEqual(["52", "3"]);
    ui.type(header + "counter-total", "60");
    expect(await ui.save()).toEqual({ saved: ["quote-area:progress"], failed: [] });
    expect(read()).toEqual({ ...whole, counter: { ...full, total: 60 } });
    ui.type(header + "start-offset", "0");
    await ui.save();
    expect(read()).toEqual({ ...whole, counter: { ...full, total: 60, start_offset: 0 } });
    ui.type(header + "counter-total", "52");
    ui.type(header + "start-offset", "3");
    await ui.save();
    expect(read()).toEqual(whole);
    expect(ui.puts).toEqual(Array(3).fill("/dyn/l6/progress 200"));
    expect(row().frame_config_json).toBe(JSON.stringify(frame));
  });

  it("the side, then the words, keep total, start and the hidden screens", async () => {
    store(whole);
    const ui = await open("theme-header");
    ui.press(header + "counter-side", 1);
    await ui.save();
    expect(read()).toEqual({ ...whole, counter: { ...full, side: "right" } });
    ui.press(counterRow, 2);
    await ui.save();
    expect(read()).toEqual({ ...whole, counter: { ...full, side: "right", format: "step_words" } });
  });

  it("the counter off, saved, opened again and on keeps total, start and the hidden screens", async () => {
    store(whole);
    const ui = await open("theme-header");
    ui.press(counterRow, 0);
    await ui.save();
    expect(read()).toEqual({ ...whole, counter: { hide_on: [two], bar_hide_on: [three], total: 52, start_offset: 3 } });
    const again = await open("theme-header");
    again.press(counterRow, 1);
    again.press(header + "counter-side", 0);
    await again.save();
    expect(read()).toEqual(whole);
  });

  it("a header setting writes the header only", async () => {
    store(whole);
    const before = progress();
    const ui = await open("theme-header");
    const box = ui.input(header + "header-stays-on-top-while-scrolling");
    box.checked = false;
    box.fire("change");
    expect((await ui.save()).failed).toEqual([]);
    expect(progress()).toBe(before);
    expect(ui.puts).toEqual([`/funnels/${funnel}/frame 200`]);
    expect(JSON.parse(row().frame_config_json)).toEqual({ ...frame, header: { ...frame.header, sticky: false } });
  });
});
