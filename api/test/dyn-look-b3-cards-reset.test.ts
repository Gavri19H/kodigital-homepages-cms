// A funnel's Cards setting that counts over the saved theme's Column value: the panel names it, Reset clears it as a whole,
// and the two panels follow each other. The whole way through the real routes: shown, reset or typed, saved, read again.
// What the page and the preview draw: dyn-look-p01-cards-reset.
import { runInNewContext } from "node:vm";
import { expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { lookPanelScript } from "../src/admin/leadgen/look-panel/panel";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import "./helpers/dyn-look-b3"; // gives the small DOM what the look panel needs
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { env } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const NOTE = "From this funnel's Cards setting. Reset removes it there too.";
const theme = {
  id: "thm_sample", name: "Sample",
  roles: { brand_primary: "#335577", accent: "#568123", page_bg: "#FFFFFF", card: "#EEEEEE", text: "#222222", success: "#007700", error: "#990000" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const own = { background_role: "accent", border_role: "error", radius: "xl", shadow: "lg", padding_px: 23, margin_px: 17, border_width_px: 5, radius_px: 21 };
const column: Obj = {
  "box.fill.colour": "#326478", "box.border.width": 3, "box.border.style": "solid", "box.border.colour": "#486273", "box.corners.all": 11,
  "box.shadow.x": 1, "box.shadow.y": 2, "box.shadow.blur": 13, "box.shadow.spread": 0, "box.shadow.colour": "#224466",
  "box.pad.top": 19, "box.pad.right": 18, "box.pad.bottom": 16, "box.pad.left": 14, "place.above": 9, "place.below": 8,
};
/** Each Column value and the Cards setting behind it. */
const behind: [key: string, goes: string[]][] = [
  ["box.fill.colour", ["background_role"]], ["box.border.colour", ["border_role"]], ["box.border.width", ["border_width_px"]],
  ["box.corners.all", ["radius", "radius_px"]], ["box.shadow.x", ["shadow"]], ["box.shadow.colour", ["shadow"]],
  ["box.pad.top", ["padding_px"]], ["box.pad.left", ["padding_px"]], ["place.above", ["margin_px"]], ["place.below", ["margin_px"]],
];
const without = (...goes: string[]) => Object.fromEntries(Object.entries(own).filter(([key]) => !goes.includes(key)));

function editor(cards: Obj | undefined, looks?: Obj, themeColumn: Obj | undefined = column) {
  const db = seed(), { kv, store } = makeKvStub();
  onTestFinished(() => db.close());
  Object.assign(kv, { async list({ prefix = "" }) {
    return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true };
  } });
  const bindings = { ...env(db), CACHE: kv };
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: { ...theme, ...(themeColumn && { looks: { column: themeColumn } }) } }));
  db.prepare("UPDATE leadgen_funnels SET theme_json = ?, frame_config_json = ?").run(
    JSON.stringify({ theme_id: theme.id, engine: "dyn", ...(cards && { card_defaults: cards }), ...(looks && { looks: { column: looks } }) }),
    JSON.stringify({ version: 1, template: "centered", section_slot: { card: "card" } }));
  const request = (url: string, init?: RequestInit) => admin.request(url, init ?? {}, bindings);
  const send = async (url: string, method: string, body: unknown): Promise<Obj> => {
    const reply = await request(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    expect(reply.status, await reply.clone().text()).toBe(200);
    return reply.json();
  };
  const plan = (changes?: Obj) => send("/api/admin/leadgen/looks/plan", "POST", { scope: "funnel", targetId: FUNNEL, role: "column", ...(changes && { changes }) });
  return {
    request, plan,
    cards: (card_defaults: Obj) => send("/api/admin/leadgen/funnels/" + FUNNEL + "/theme", "PUT", { theme_json: { theme_id: theme.id, card_defaults } }),
    stored: () => JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels").get() as Obj).theme_json) as Obj,
    async save(changes: Obj) { const reply = await plan(changes); for (const q of reply.requests) await send(q.url, q.method, q.body); return reply; },
  };
}

it.each(behind)("%s: the row says where it comes from; Reset takes that setting and nothing else", async (key, goes) => {
  const e = editor(own), shown = await e.plan();
  expect(shown.notes[key]).toBe(NOTE);
  expect(shown.values[key]).not.toEqual(column[key]);
  await e.save({ [key]: null });
  expect(e.stored()).toEqual({ theme_id: theme.id, engine: "dyn", card_defaults: without(...goes) });
  const after = await e.plan();
  expect(after.values[key], "the theme's value").toEqual(column[key]);
  expect(after.sources[key]).toEqual({ from: "theme" });
  expect(after.notes).not.toHaveProperty([key]);
});

it("only values a Cards setting supplies carry the sentence", async () => {
  expect(Object.keys((await editor(own).plan()).notes).sort()).toEqual(Object.keys(column).filter(key => key !== "box.border.style").sort());
  for (const e of [editor(undefined), editor(own, undefined, {}), editor(undefined, { "box.pad.top": 5 })]) expect(await e.plan()).not.toHaveProperty("notes");
});

it("the funnel's own Column value beside a Cards setting: the first Reset takes the value, the second the setting", async () => {
  const e = editor(own, { "box.pad.top": 5 });
  expect((await e.plan()).notes).not.toHaveProperty(["box.pad.top"]);
  await e.save({ "box.pad.top": null });
  expect(e.stored()).toEqual({ theme_id: theme.id, engine: "dyn", card_defaults: own });
  const shown = await e.plan();
  expect([shown.values["box.pad.top"], shown.notes["box.pad.top"]]).toEqual([23, NOTE]);
  await e.save({ "box.pad.top": null });
  expect(e.stored().card_defaults).toEqual(without("padding_px"));
});

it("several resets, a reset beside a typed value, and typing alone", async () => {
  const two = editor(own);
  await two.save({ "box.pad.top": null, "box.pad.left": null, "place.above": null });
  expect(two.stored()).toEqual({ theme_id: theme.id, engine: "dyn", card_defaults: without("padding_px", "margin_px") });
  const mixed = editor(own);
  await mixed.save({ "box.pad.top": null, "box.fill.colour": "#123456" });
  expect(mixed.stored()).toEqual({ theme_id: theme.id, engine: "dyn", card_defaults: without("padding_px"), looks: { column: { "box.fill.colour": "#123456" } } });
  const typed = editor(own);
  await typed.save({ "box.pad.top": 7 });
  expect(typed.stored()).toEqual({ theme_id: theme.id, engine: "dyn", card_defaults: own, looks: { column: { "box.pad.top": 7 } } });
  const last = editor({ padding_px: 23 });
  await last.save({ "box.pad.top": null });
  expect(last.stored(), "no empty group stays").toEqual({ theme_id: theme.id, engine: "dyn" });
});

it("the open panels follow each other: Reset here, a value typed again there", async () => {
  const e = editor(own), rereadTheme = vi.fn();
  let report = { saved: ["frame"], failed: [] };
  const doc = miniDocument('<body><div data-insp-entry="part-defaults"><div data-insp-tab="Answers"></div></div></body>');
  const inspector: Obj = { populate() {}, funnelContext: () => Promise.resolve({ public_id: FUNNEL }), rereadTheme, saveOwners: async () => report };
  const plans = vi.fn(e.request);
  runInNewContext(lookPanelScript(), { window: { __LG_INSPECTOR__: inspector }, document: doc, fetch: plans, console });
  inspector.populate("part-defaults");
  const at = (selector: string) => doc.querySelector(`[data-look-kind="column"] ${selector}`);
  const row = (key: string) => at(`[data-look-key="${key}"]`)!;
  const field = (key: string) => row(key).querySelector("input")!;
  await vi.waitFor(() => expect(at("[data-look-kind-toggle]")).not.toBeNull());
  at("[data-look-kind-toggle]")!.click();
  await vi.waitFor(() => expect(row("box.border.width")?.textContent).toContain(NOTE));
  row("box.border.width").querySelector("[data-look-reset]")!.click();
  expect(row("box.border.width").textContent, "nothing left to say once it is taken away").not.toContain(NOTE);
  expect(rereadTheme).not.toHaveBeenCalled();
  at("[data-look-save]")!.click();
  await vi.waitFor(() => expect(at("[data-look-status]")!.textContent).toBe("Saved."));
  expect(e.stored().card_defaults).toEqual(without("border_width_px"));
  expect(rereadTheme, "the Cards rows of the page read the funnel again").toHaveBeenCalledOnce();
  expect(field("box.border.width").value, "the theme's value").toBe("3");

  // Typed here and not saved yet, then a value saved in the Cards panel.
  field("box.pad.top").value = "7";
  for (const type of ["input", "change"]) field("box.pad.top").fire(type);
  await e.cards({ ...without("border_width_px"), border_width_px: 6 });
  const asked = plans.mock.calls.length;
  await inspector.saveOwners();
  expect(plans.mock.calls.length, "another record was saved").toBe(asked);
  report = { saved: ["funnel-theme"], failed: [] };
  expect(await inspector.saveOwners(), "the save's own answer goes through").toBe(report);
  await vi.waitFor(() => expect(field("box.border.width").value).toBe("6"));
  expect(row("box.border.width").textContent).toContain(NOTE);
  expect(field("box.pad.top").value, "what is typed here stays").toBe("7");
  expect(row("box.pad.top").textContent).not.toContain(NOTE);
  at("[data-look-save]")!.click();
  await vi.waitFor(() => expect(e.stored().looks).toEqual({ column: { "box.pad.top": 7 } }));
  expect(e.stored().card_defaults, "typing never clears a Cards setting").toEqual({ ...own, border_width_px: 6 });
  expect(rereadTheme).toHaveBeenCalledOnce();
});
