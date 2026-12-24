// Item 76 (REQUESTS.csv file line 2293, OM2-05): the look panel offers a tick only where an element names the label it is drawn after
// (look/roles.ts RoleElement.tick), and in the panel of one part only on that part. A stored one stays and no save refuses it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import admin from "../src/admin/router";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import { declareElements, ROLES } from "../src/public/leadgen/look/roles";
import { LOOK_ROLES } from "../src/public/leadgen/look/shape";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const keys = (role: string, entry?: string, scope: "part" | "theme" | "funnel" = "part") =>
  lookPanelRole(role, entry ? rowsFor(entry) : undefined, scope).tabs.flatMap(tab => tab.keys.map(k => k.key));
const ticks = (...args: Parameters<typeof keys>) => keys(...args).filter(key => key.endsWith(".tick"));

describe("the look panel", () => {
  it.each(["theme", "funnel", "part"] as const)("%s: a tick is offered on exactly the roles that draw one", scope => {
    const draws = LOOK_ROLES.filter(role => ROLES.some(def => def.id === role && def.elements.some(el => el.tick)));
    expect(draws).toEqual(["answer_card"]);
    expect(LOOK_ROLES.filter(role => ticks(role, undefined, scope).length)).toEqual(draws);
  });

  // S0, 24 Dec: the circle or check of these answers is a look of its own.
  it.each(["part-choice", "part-yes-no", "part-car", "part-multi-select", "part-plan-cards", "part-checkout"])("%s: offered on the answer tick, not on the answer card", entry => {
    expect(declareElements(entry).map(el => el.role)).toEqual(expect.arrayContaining(["answer_card", "answer_tick"]));
    expect(keys("answer_tick", entry)).toEqual(expect.arrayContaining(["state.picked.fill", "box.border.colour", "size.width"]));
    expect(keys("answer_card", entry)).toContain("state.picked.fill");
    expect(ticks("answer_card", entry)).toEqual([]);
  });

  it("picture answers keep it", () => expect(ticks("answer_card", "part-picture-answers")).toEqual(["state.picked.tick", "state.hover.tick"]));
});

describe("a stored tick that draws nothing stays and stops no save", () => {
  const THEMES = "/api/admin/leadgen/themes", LOOKS = { button: { "state.hover.tick": "show" }, answer_card: { "state.picked.tick": "show" } };
  const THEME = { name: "Orchard", roles: { brand_primary: "#281C45", accent: "#dd5500", page_bg: "#ECEBEA", card: "#ffffff", text: "#111111", success: "#008800", error: "#990000" },
    typography: { headline_font: "Fraunces", body_font: "Work Sans", base_px: 18 }, controls: { field_height: "large", button_size: "s", corners: "pill" } };
  let db: SqliteDb, bindings: Obj;
  beforeEach(() => { db = seed(); bindings = { ...env(db), CACHE: makeKvStub().kv }; });
  afterEach(() => db.close());
  async function send(method: string, path: string, body: Obj, status = 200): Promise<Obj> {
    const reply = await admin.request(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, bindings);
    expect(reply.status, `${method} ${path}: ${await reply.clone().text()}`).toBe(status);
    return reply.json() as Promise<Obj>;
  }

  it("on a saved theme: rename, another edit, undo, copy, the whole record", async () => {
    const { item } = await send("POST", THEMES, { ...THEME, looks: LOOKS }, 201), path = `${THEMES}/${item.id}`;
    expect(item.looks).toEqual(LOOKS);
    expect((await send("PATCH", path, { name: "Renamed" })).item.looks).toEqual(LOOKS);
    expect((await send("PATCH", path, { looks: { headline: { "text.size": 31 } } })).item.looks).toEqual({ ...LOOKS, headline: { "text.size": 31 } });
    expect((await send("PATCH", path, { looks: { headline: null } })).item.looks).toEqual(LOOKS);
    expect((await send("PATCH", path, { looks: { button: null } })).item.looks).toEqual({ answer_card: LOOKS.answer_card });
    const { item: back } = await send("PATCH", path, { looks: LOOKS });
    expect(back.looks).toEqual(LOOKS);
    expect((await send("PATCH", path, { ...back, id: undefined })).item.looks).toEqual(LOOKS);
    expect((await send("POST", THEMES, { ...back, name: "Copy" }, 201)).item.looks).toEqual(LOOKS);
  });

  it("on a funnel: another edit, undo, the whole theme from the form box, and as a new theme", async () => {
    const path = `/api/admin/leadgen/funnels/${FUNNEL}/theme`;
    const looks = () => JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string }).theme_json).looks;
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ engine: "dyn", looks: LOOKS }), FUNNEL);
    await send("PUT", path, { looks: { headline: { "text.size": 31 } } });
    expect(looks()).toEqual({ ...LOOKS, headline: { "text.size": 31 } });
    await send("PUT", path, { looks: { headline: null } });
    expect(looks()).toEqual(LOOKS);
    await send("PUT", path, { theme_json: { looks: LOOKS } });
    expect(looks()).toEqual(LOOKS);
    expect((await send("POST", THEMES, { ...THEME, name: "From the funnel", looks: looks() }, 201)).item.looks).toEqual(LOOKS);
  });

  it("on a part: rename, another edit, the part deleted and brought back", async () => {
    const path = `/api/admin/leadgen/sections/${SEC.b}`;
    const content = () => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.b) as { content_json: string }).content_json) as Obj;
    const plain = content(), before = { ...plain, components: [...plain.components, { type: "TextBlock", question_id: "q_tick", props: { role: "body", text: "Words" }, look: LOOKS }] };
    const save = async (body: Obj) => { await send("PATCH", path, body); return content().components.map((part: Obj) => part.look ?? null); };
    expect(await save({ content_json: before })).toEqual([null, LOOKS]);
    expect(await save({ section_name: "Renamed" })).toEqual([null, LOOKS]);
    expect(await save({ content_json: { ...before, components: before.components.map((part, i) => i ? part : { ...part, look: { headline: { "text.size": 31 } } }) } })).toEqual([{ headline: { "text.size": 31 } }, LOOKS]);
    expect(await save({ content_json: plain })).toEqual([null]);
    expect(await save({ content_json: before })).toEqual([null, LOOKS]);
  });
});
