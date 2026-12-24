// U015 and U346 (funnel-cms-plan rows): "Use for whole funnel" left the colour of an answer message and of a pop-up behind, without a
// word. The colour becomes the funnel's own look for Pop-up, readable text with it, and the other values go where they went.
// The visitor's page is measured by the own-save proof (test/helpers/p05-own/views.ts wholeFunnel).
import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { lookHeldControls } from "../src/admin/leadgen/look-panel/model";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { lookCss, mergeThemeLooks } from "../src/public/leadgen/look/css";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
const GREEN = { "box.fill.colour": "#0A7B55", "text.colour": "#ffffff" };

it("a message takes the look through its own two variables, so its own colour counts; the pop-up box takes it directly", () => {
  const css = lookCss("#lg-funnel-root", { popup: GREEN } as never, { desktopMin: "768px" } as never, {});
  for (const place of ["inline", "top"]) expect(css).toContain(`[data-l2-toast=${place}]{--lg-dyn-toast-bg:#0A7B55;--lg-dyn-toast-fg:#ffffff}`);
  const named = lookCss("#lg-funnel-root", { popup: { "box.fill.colour": "accent" } } as never, { desktopMin: "768px" } as never, {});
  expect(named).toMatch(/\[data-l2-toast=top\]\{--lg-dyn-toast-bg:var\(--lg-dyn-role-accent\);--lg-dyn-toast-fg:var\(--lg-dyn-ink-on-accent,/);
  expect(named).toMatch(/> \[data-lg-section\]:where\(:not\(\[data-lg-dyn-panel\]\)\)\{background-color:var\(--lg-dyn-role-accent\)!important;color:var\(--lg-dyn-ink-on-accent,/);
  expect(css).toContain(".lg-dyn-popup-host > [data-lg-section]:where(:not([data-lg-dyn-panel])){background-color:#0A7B55!important;color:#ffffff!important}");
  expect(css.match(/toast[^{]*\{[^}]*important/), "nothing forced on a message").toBeNull();
  const two = lookCss("#lg-funnel-root", { popup: { ...GREEN, "box.fill.type": "gradient", "box.fill.colour2": "#112233" } } as never, { desktopMin: "768px" } as never, {});
  expect(two).toContain('[data-l2-toast=top]:where(:not([style*="--lg-dyn-toast-bg:"])){background-image:linear-gradient(');
});

it("a funnel's fill takes the place of the theme's whole colour, its text too; without a fill the theme's stays", () => {
  const theme = { popup: { "box.fill.colour": "#112233", "text.colour": "#ffffff", "box.fill.type": "gradient", "box.fill.colour2": "#000000", "box.fill.colour@phone": "#223344", "text.colour@desktop": "#eeeeee", "box.corners.all": 4 }, button: { "text.colour": "#ffffff", "box.fill.colour": "#111111" } };
  expect(mergeThemeLooks(theme as never, { popup: { "box.fill.colour": "accent" }, button: { "box.fill.colour": "accent" } } as never))
    .toEqual({ popup: { "box.fill.colour": "accent", "box.corners.all": 4 }, button: { "text.colour": "#ffffff", "box.fill.colour": "accent" } });
  // Set in the look panel, so without a text: on a colour of its own the dropped text gives way to the one that reads there.
  for (const [fill, text] of [["#222222", "#ffffff"], ["#FFE08A", "#000000"]]) {
    expect(mergeThemeLooks({ popup: { "box.fill.colour": "#111111", "text.colour": "#ffffff" } } as never, { popup: { "box.fill.colour": fill } } as never)).toEqual({ popup: { "box.fill.colour": fill, "text.colour": text } });
  }
  expect(mergeThemeLooks({ popup: { "box.fill.colour": "#111111" } } as never, { popup: { "box.fill.colour": "#222222" } } as never)).toEqual({ popup: { "box.fill.colour": "#222222" } });
  expect(mergeThemeLooks(undefined, { popup: { "box.fill.colour": "accent" } } as never)).toEqual({ popup: { "box.fill.colour": "accent" } });
  // The panel shows no value of the theme that the page has dropped.
  expect(effectiveLook("popup", { rows: [], savedTheme: theme, funnelTheme: { popup: { "box.fill.colour": "accent" } } } as never)).toEqual({ "box.fill.colour": "accent", "box.corners.all": 4 });
  expect(effectiveLook("popup", { rows: [], savedTheme: theme, funnelTheme: { popup: { "box.corners.all": 8 } } } as never)).toMatchObject({ "text.colour": "#ffffff", "box.fill.colour2": "#000000" });
  for (const own of [{ "box.corners.all": 8 }, { "box.fill.colour": "no colour" }]) expect(mergeThemeLooks(theme as never, { popup: own } as never).popup).toMatchObject({ "text.colour": "#ffffff", "box.fill.colour2": "#000000" });
});

it("a stored look for Pop-up hides no setting of a pop-up, an exit offer or a message; other kinds as before", () => {
  expect([...lookHeldControls(["popup"]).keys()]).toEqual([]);
  expect(lookHeldControls(["popup", "answer_card"])).toEqual(lookHeldControls(["answer_card"]));
  expect(lookHeldControls(["answer_card"]).size).toBeGreaterThan(20);
});

describe("U015: the answer message", () => {
  const client = new Script(inspectorClientScript());
  /** The press on a message with `toast`; `reply` is what the funnel's theme answers. */
  async function press(toast: Obj, reply: Obj, status = 200, button = "Use for whole funnel") { // 0: the answer is lost
    const node = { type: "IconCardAnswerGrid", question_id: "q", internal_field: "f", choices: [{ label: "A", value: "a", analytics_id: "a" }],
      props: { dyn: { after_answer: { then: "message_move", messages: { a: { text: "Well done." } } }, answer_toast: toast } } };
    const document = miniDocument(renderInspectorV2({ live: true, quoteId: 16, sectionPublicId: "lgs_x" }, { entries: ["part-answer-toast"] }));
    const asked: string[] = [], sent: [string, Obj][] = [];
    const window: Obj = { confirm: (text: string) => { asked.push(text); return true; } };
    const fetch = async (url: string, init?: RequestInit) => {
      if (init?.method !== "PUT") return Response.json(url.includes("looks=1") ? reply : { ...reply, looks: undefined }, { headers: { etag: '"1"' } });
      sent.push([url, JSON.parse(String(init.body))]);
      if (!status) throw new TypeError("Failed to fetch");
      return status === 200 ? Response.json({}) : Response.json({ error: "Someone else saved." }, { status });
    };
    client.runInNewContext({ document, window, fetch, Response });
    window.__LG_INSPECTOR__.funnelContext = async () => ({ public_id: "lgf_1", funnel_name: "Walk" });
    window.__LG_INSPECTOR__.populate("part-answer-toast", node);
    const row = document.querySelector('[data-insp-control="part-answer-toast/style/look-for-the-whole-funnel"]')!;
    row.querySelectorAll("button").find(b => b.textContent === button)!.click();
    const says = () => document.querySelector("[data-r6-toast-status]")!.textContent;
    await vi.waitFor(() => expect(says()).toMatch(/Saved for|Only on|first\.|Someone|No answer|Taken back|has no colour/));
    return { asked, sent, says: says() };
  }

  it("the colour alone goes along, beside the looks the funnel has", async () => {
    const looks = { button: { "text.size": 18 }, popup: { "box.corners.all": 4, "box.fill.colour": "#ffffff", "box.fill.type": "gradient", "box.fill.colour2": "#000000", "text.colour@phone": "#123456" } };
    const { sent, says, asked } = await press({ bar_colour: "own_0A7B55" }, { theme: {}, looks });
    expect(sent.map(([, body]) => body.theme_json.looks)).toEqual([{ button: looks.button, popup: { "box.corners.all": 4, ...GREEN } }]);
    expect(asked[0]).toContain("This also colours the pop-ups and exit offers of this funnel that have no colour of their own.");
    expect(says).toBe("Saved for the whole funnel.");
  });
  it("colour and corners are one save, and what stays is named", async () => {
    const { sent, says } = await press({ bar_colour: "accent", corners: "square", icon_colour: "accent", text_size_px: 20 }, { theme: { dyn: { toast: { style: "solid" } } }, looks: { popup: GREEN } });
    expect(sent.length).toBe(1);
    expect(sent[0]![1].theme_json).toEqual({ dyn: { toast: { style: "solid", corner: "square" } }, looks: { popup: { "box.fill.colour": "accent" } } });
    expect(says).toBe("Saved for the whole funnel. Only on this message: Icon colour, Text size.");
  });
  it("Take the colour back: only the colour of the funnel's look goes, and it says so when there is none", async () => {
    const back = await press({ corners: "square" }, { theme: {}, looks: { popup: { ...GREEN, "box.fill.colour@phone": "#000000", "box.corners.all": 4 } } }, 200, "Take the colour back");
    expect(back.sent.map(([, body]) => body)).toEqual([{ looks: { popup: { "box.fill.colour": null, "text.colour": null, "box.fill.colour@phone": null } } }]);
    expect(back.says).toBe("Taken back for the whole funnel.");
    const none = await press({ bar_colour: "accent" }, { theme: {}, looks: { popup: { "box.corners.all": 4 } } }, 200, "Take the colour back");
    expect([none.sent, none.says]).toEqual([[], "This funnel has no colour from this button."]);
    expect((await press({}, { theme: { dyn: { popups: { panel_colour: "#112233" } } }, looks: {} }, 200, "Take the colour back")).says).toBe("This funnel has no colour from this button. The Panel colour in its theme stays.");
    expect((await press({}, { theme: {}, looks: { popup: GREEN } }, 0, "Take the colour back")).says).toMatch(/^No answer came/);
  });
  it("without a colour the save is the one it was", async () => {
    const { sent, asked } = await press({ corners: "square" }, { theme: {}, looks: { popup: GREEN } });
    expect(sent[0]![1]).toEqual({ theme_json: { dyn: { toast: { corner: "square" } } } });
    expect(asked[0]).not.toContain("also colours");
  });
  it("only settings that stay: nothing is sent and they are named; a refusal is said", async () => {
    const stays = await press({ icon_colour: "accent" }, { theme: {} });
    expect([stays.sent, stays.says]).toEqual([[], "Pick a look, bar colour, corners, position or motion first. Only on this message: Icon colour."]);
    expect((await press({ bar_colour: "accent" }, { theme: {} }, 412)).says).toBe("Someone else saved.");
    expect((await press({ bar_colour: "accent" }, { theme: {} }, 0)).says).toBe("No answer came, so it may be saved or not. Reload the page before you press again.");
  });
});

const SNAP = new URL("./fixtures/prod-config-fixture/", import.meta.url);
const haveSnapshot = existsSync(new URL("leadgen_sections.json", SNAP));
describe.skipIf(!hasSqlite || !haveSnapshot)("U346: the pop-up's press, both stores or neither", () => {
  const url = "/api/admin/leadgen/dyn/r6-m02/popup-press?quote=16", outline = { "dyn.popup_part.button_look": "outline" };
  let db: SqliteDb;
  const read = (name: string): Obj[] => JSON.parse(readFileSync(new URL(name, SNAP), "utf8"));
  const insert = (table: string, rows: Obj[]) => {
    const columns = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(c => c.name));
    for (const row of rows) {
      const keys = Object.keys(row).filter(key => columns.has(key));
      db.prepare(`INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).run(...keys.map(key => row[key] as never));
    }
  };
  beforeEach(() => {
    ensureDynamicRegistered();
    db = createDb();
    db.prepare("PRAGMA foreign_keys = OFF").run();
    for (const table of ["leadgen_quotes", "leadgen_funnels", "leadgen_funnel_variants", "leadgen_funnel_pages", "leadgen_funnel_page_slots", "leadgen_sections", "leadgen_funnel_variant_sections", "leadgen_dyn_quote_settings"]) insert(table, read(table + ".json"));
  });
  const themes = () => (db.prepare("SELECT public_id, quote_id, theme_json FROM leadgen_funnels ORDER BY id").all() as Obj[]);
  const looks = () => (db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 16 AND area = 'part_looks'").get() as Obj | undefined)?.json;

  it("every funnel of the quote takes the colour, the rest goes to its old place, other quotes stay", async () => {
    const before = themes();
    expect((await call(db, "POST", url, { look: outline, colour: "own_0A7B55" })).status).toBe(200);
    for (const [i, row] of themes().entries()) {
      if (row.quote_id !== 16) expect(row).toEqual(before[i]);
      else expect(JSON.parse(row.theme_json).looks.popup).toEqual(GREEN);
    }
    expect(JSON.parse(looks())).toEqual({ "part-popup": outline });
  });
  it("the colour alone writes no old store, and a colour the funnel holds goes whole", async () => {
    const row = themes().find(r => r.quote_id === 16)!, theme = JSON.parse(row.theme_json ?? "{}");
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...theme, looks: { ...theme.looks, popup: { ...GREEN, "box.fill.colour@phone": "#ff0000", "box.corners.all": 4 } } }), row.public_id);
    expect((await call(db, "POST", url, { look: {}, colour: "accent" })).status).toBe(200);
    expect(looks()).toBeUndefined();
    expect(themes().filter(r => r.quote_id === 16).every(r => JSON.parse(r.theme_json).looks.popup["box.fill.colour"] === "accent")).toBe(true);
    expect(JSON.parse(themes().find(r => r.public_id === row.public_id)!.theme_json).looks.popup).toEqual({ "box.fill.colour": "accent", "box.corners.all": 4 });
  });
  it("colour null takes the colour back in every funnel of the quote and leaves the rest; none is said", async () => {
    const start = themes().map(r => r.theme_json && JSON.parse(r.theme_json));
    expect((await call(db, "POST", url, { look: outline, colour: "own_0A7B55" })).status).toBe(200);
    expect((await call(db, "POST", url, { look: {}, colour: null })).status).toBe(200);
    expect(themes().filter(r => r.quote_id === 16).some(r => JSON.parse(r.theme_json ?? "{}").looks?.popup)).toBe(false);
    expect(JSON.parse(looks())).toEqual({ "part-popup": outline });
    expect(themes().filter(r => r.quote_id !== 16).map(r => r.theme_json && JSON.parse(r.theme_json))).toEqual(start.filter((_, i) => themes()[i]!.quote_id !== 16));
    expect((await call(db, "POST", url, { look: {}, colour: null })).json).toEqual({ none: true });
    expect((await call(db, "POST", url, { look: outline, colour: null })).status).toBe(400);
  });
  it("a second funnel of the quote with another colour set by hand: replaced by the press, gone with Take the colour back", async () => {
    const first = db.prepare("SELECT * FROM leadgen_funnels WHERE quote_id = 16").get() as Obj;
    insert("leadgen_funnels", [{ ...first, id: 9001, public_id: "lgf_01M99DB8M0ZESNZDQ0RWRCEPP5", theme_json: JSON.stringify({ looks: { popup: { "box.fill.colour": "#ff0000", "box.corners.all": 4 } } }) }]);
    const colours = () => themes().filter(r => r.quote_id === 16).map(r => JSON.parse(r.theme_json ?? "{}").looks?.popup);
    const pressed = await call(db, "POST", url, { look: {}, colour: "own_0A7B55" });
    expect(pressed.status, JSON.stringify(pressed.json)).toBe(200);
    expect(colours()).toEqual([GREEN, { ...GREEN, "box.corners.all": 4 }]);
    expect((await call(db, "POST", url, { look: {}, colour: null })).status).toBe(200);
    expect(colours()).toEqual([undefined, { "box.corners.all": 4 }]);
  });
  it("a refused value stores nothing in either place", async () => {
    const before = JSON.stringify(themes());
    for (const body of [{ look: { "dyn.popup_part.button_look": "none such" }, colour: "accent" }, { look: outline, colour: "red" }, { look: [], colour: "accent" }, { look: outline }]) {
      expect((await call(db, "POST", url, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect([JSON.stringify(themes()), looks()]).toEqual([before, undefined]);
  });
  it("the second store fails: the first is put back, and the person is told", async () => {
    const before = themes().map(r => r.theme_json && JSON.parse(r.theme_json).looks);
    db.prepare("CREATE TRIGGER no_looks BEFORE INSERT ON leadgen_dyn_quote_settings WHEN NEW.area = 'part_looks' BEGIN SELECT RAISE(ABORT, 'no'); END").run();
    const reply = await call(db, "POST", url, { look: outline, colour: "own_0A7B55" });
    expect(reply.status).toBeGreaterThan(399);
    expect(looks()).toBeUndefined();
    expect(themes().map(r => r.theme_json && JSON.parse(r.theme_json).looks)).toEqual(before);
    expect(String(reply.json.error)).toMatch(/Could not save the changes/);
  });
});
