// OM2-02 · The old controls of a theme on a newer-engine funnel. "Old theme controls on a newer-engine funnel neither write through to
// the look nor read it back." What must be true: "theme and funnel-theme rows write through and read back like part and frame rows."
// The values below are written by hand from the words of the controls, not read from the map. Everything goes through the real admin
// routes and the real visitor page; only the starting records are put into the store directly.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../src/index";
import { mintPublicId } from "../src/leadgen/ids";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { adminCall, b3Setup, openQuoteEditor, THEMES_KEY, type Row } from "./helpers/dyn-look-b3";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env as makeEnv, hasSqlite } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
type Case = [path: string, role: string, a: unknown, lookA: Obj, b: unknown, lookB: Obj];
const one = (key: string) => (value: unknown): Obj => ({ [key]: value });
const button = (fill: string, text: string, width: number, style: string) => ({
  "box.fill.colour": fill, "text.colour": text, "box.border.width": width, "box.border.style": style, "box.border.colour": "brand_primary",
  "box.corners.all": "md", "box.shadow.x": 0, "box.shadow.y": 0, "box.shadow.blur": 0, "box.shadow.spread": 0, "box.shadow.colour": "#00000000",
});
const pads = (n: number) => ({ "box.pad.top": n, "box.pad.right": n, "box.pad.bottom": n, "box.pad.left": n });
const field = (height: number, pad: number) => ({ "size.min_height": height, "box.pad.top": pad, "box.pad.bottom": pad });
const fill = one("box.fill.colour"), text = one("text.colour"), line = one("box.border.colour"), corners = one("box.corners.all"), height = one("size.min_height");
const shadow = (y: number, blur: number, colour: string) => ({ "box.shadow.x": 0, "box.shadow.y": y, "box.shadow.blur": blur, "box.shadow.spread": 0, "box.shadow.colour": colour });
const CASES: Case[] = [
  ["dyn.card_look.selected_tick", "answer_card", true, one("state.picked.tick")("show"), false, one("state.picked.tick")("hide")],
  ["typography.headline_weight", "headline", 500, one("text.weight")(500), 800, one("text.weight")(800)],
  ["typography.headline_px", "headline", 40, one("text.size")(40), 56, one("text.size")(56)],
  ["dyn.visuals.line", "chart_drawing", "primary", line("brand_primary"), "success", line("success")],
  ["dyn.visuals.fill", "chart_drawing", "accent", fill("accent"), "error", fill("error")],
  ["dyn.visuals.labels", "chart_label", "primary", text("brand_primary"), "accent", text("accent")],
  ["button_style.fill", "button", "fill", button("button_primary_bg", "button_primary_text", 0, "none"), "outline", button("#00000000", "brand_primary", 2, "solid")],
  ["button_defaults.background_role", "button", "accent", fill("accent"), "success", fill("success")],
  ["button_defaults.text_role", "button_text", "accent", text("accent"), "success", text("success")],
  ["dyn.button_defaults.radius", "button", "sm", corners("sm"), "full", corners("full")],
  ["button_defaults.min_height", "button", "s", height(44), "l", height(60)],
  ["controls.button_size", "button", "s", height(44), "l", height(60)],
  ["button_defaults.casing", "button_text", "none", one("text.case")("none"), "upper", one("text.case")("upper")],
  ["button_defaults.min_height_px", "button", 47, height(47), 71, height(71)],
  ["button_defaults.padding_px", "button", 9, pads(9), 21, pads(21)],
  ["button_defaults.gap_px", "answer_list", 7, one("place.gap")(7), 19, one("place.gap")(19)],
  ["button_defaults.border_width_px", "answer_card", 1, one("box.border.width")(1), 3, one("box.border.width")(3)],
  ["button_defaults.radius_px", "button", 5, corners(5), 23, corners(23)],
  ["controls.field_height", "input", "small", field(44, 11), "large", field(60, 19)],
  ["dyn.toast.corner", "popup", "pill", corners(999), "square", corners(4)],
  ["dyn.checkout.badge", "chip", "accent", fill("accent"), "success", fill("success")],
  ["dyn.motion.speed", "page", "calm", one("motion.in.duration_ms")(600), "quick", one("motion.in.duration_ms")(250)],
  ["dyn.motion.enter", "page", "slide", one("motion.in.type")("slide"), "pop", one("motion.in.type")("pop")],
  ["dyn.popups.shadow", "popup", "soft", shadow(4, 8, "#1B3A5C0F"), "strong", shadow(16, 48, "#1B3A5C1A")],
  ["dyn.popups.panel_colour", "popup", "#336699", fill("#336699"), "#AA5522", fill("#AA5522")],
];
const NEIGHBOUR = { headline: { "text.line_height": "1.3x" } };
const at = (o: unknown, path: string) => path.split(".").reduce<any>((v, k) => v?.[k], o);
const nest = (path: string, value: unknown): Obj => path.split(".").reduceRight<any>((v, k) => ({ [k]: v }), value);
const lay = (into: Obj, from: Obj): Obj => {
  for (const [k, v] of Object.entries(from)) into[k] = v && typeof v === "object" && !Array.isArray(v) ? lay({ ...into[k] }, v) : v;
  return into;
};
const copy = <T>(v: T): T => structuredClone(v);
// The body of a funnel's save brings its own key order; the content is what counts.
const sorted = (v: unknown): string => JSON.stringify(v, (_k, x) => x && typeof x === "object" && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);
const looksOf = (role: string, values: Obj) => lay(copy(NEIGHBOUR) as Obj, { [role]: values });

describe.skipIf(!hasSqlite)("OM2-02 · old theme controls and the look", () => {
  const db = createDb(), env = makeEnv(db), { kv, store } = makeKvStub();
  let funnel: string, second: string, quote: string, variant: string, themeId: string, plain: Obj;

  const call = async (method: string, path: string, body?: unknown) => {
    const r = await adminCall(env, method, path, body);
    return { status: r.status, body: JSON.parse(r.text) as Obj };
  };
  const ok = async (method: string, path: string, body?: unknown, status = 200) => {
    const r = await call(method, path, body);
    expect(r.status, `${method} ${path} ${JSON.stringify(r.body).slice(0, 500)}`).toBe(status);
    return r.body;
  };
  const theme = () => (JSON.parse(store.get(THEMES_KEY)!) as Obj)[themeId] as Obj;
  const own = (id = funnel) => JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(id) as Row).theme_json as string) as Obj;
  const putTheme = (record: Obj) => { store.clear(); store.set(THEMES_KEY, JSON.stringify({ [themeId]: record })); };
  const putFunnel = (value: Obj, id = funnel) => { db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?").run(JSON.stringify(value), id); };
  const page = async () => {
    const records = store.get(THEMES_KEY)!; store.clear(); store.set(THEMES_KEY, records);
    const r = await app.request("https://reader.example/lg/first", {}, env), html = await r.text();
    expect(r.status, html.slice(0, 200)).toBe(200);
    return html;
  };

  beforeAll(async () => {
    env.CACHE = Object.assign(kv, {
      async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
      async list(o?: { prefix?: string }) {
        return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
      },
    });
    env.LEADGEN_CONFIG_SIGNING_KEY = "reader-test-only";
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No external requests"));
    addSite(db, "reader", "Reader", "finance");
    db.prepare("INSERT INTO domains (site_id,hostname,status) VALUES ('reader','reader.example','active')").run();
    const q = await ok("POST", "/quotes", { quote_name: "Reader", activity: "quote_funnel", verticals: ["finance"] }, 201);
    quote = q.public_id; funnel = q.funnels[0].public_id; variant = q.funnels[0].variants[0].public_id;
    const content = (key: string) => JSON.stringify({ components: [
      { type: "QuestionHeadline", question_id: "title", bind: "section_headline", props: {} },
      { type: "TwoButtonYesNo", question_id: key, question_key: key + "_key", internal_field: key + "_field", answer_type: "boolean" },
      { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
    ] });
    const insert = db.prepare("INSERT INTO leadgen_sections (public_id,section_name,activity,vertical,headline_text,content_json,continue_mode,status) VALUES (?,?,'quote_funnel','finance','Question',?,'button','active')");
    const section = mintPublicId("section");
    insert.run(section, "Question", content("check"));
    await ok("PUT", "/variants/" + variant, { pages: [{ slots: [{ kind: "fixed", section_id: section }] }] });
    const first = insert.run(mintPublicId("section"), "First", content("start"));
    const shared = db.prepare("INSERT INTO leadgen_funnel_pages (public_id,quote_id,position) VALUES (?,?,0)").run(mintPublicId("funnel_page"), q.id);
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id,section_id,position,page_id) VALUES (?,?,0,?)").run(q.id, first.lastInsertRowid, shared.lastInsertRowid);
    await ok("PUT", `/quotes/${quote}/activation/reader`, { enabled: true, slug: "first" });
    const made = await ok("POST", `/quotes/${quote}/funnels`, { funnel_name: "Older funnel" }, 201);
    second = made.public_id;
    await ok("PUT", "/variants/" + made.variants[0].public_id, { pages: [{ slots: [{ kind: "fixed", section_id: section }] }] });
    themeId = (await ok("POST", "/themes", { name: "Reference", roles: { brand_primary: "#123456", accent: "#339966", page_bg: "#101820",
      card: "#262626", text: "#FFFFFF", success: "#0E7C3A", error: "#B23A2C" }, typography: { headline_font: "Poppins", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" } }, 201)).item.id;
    plain = theme();
  }, 60_000);
  afterAll(() => { db.close(); vi.restoreAllMocks(); });
  beforeEach(() => {
    putTheme(plain);
    putFunnel({ theme_id: themeId, engine: "dyn" });
    putFunnel({}, second);
  });

  it("covers every old theme control that the map ties to a look", () => {
    const mapped = MAP_ROWS.filter(r => r.kind === "look" && r.role && ["theme", "funnel-theme"].includes(r.binding?.owner)).map(r => r.binding.path);
    expect(CASES.map(c => c[0]).sort()).toEqual([...mapped].sort());
  });

  /** One home of the old controls: how it is seeded, read, saved and stored. */
  interface Home { seed(looks: Obj): void; stored(): Obj; shown(): Promise<Obj>; save(patch: Obj): Promise<unknown>; refused(patch: Obj): Promise<number> }
  const group = (path: string, shown: Obj, value: unknown) => {
    // A dyn group is sent whole, as the editor does.
    const [top, name] = path.split(".") as [string, string];
    const patch = top === "dyn" ? { dyn: { [name]: copy(shown.dyn?.[name] ?? {}) } } : {};
    return lay(patch, nest(path, value));
  };
  const strip = (patch: Obj): Obj => Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v && typeof v === "object" ? strip(v) : v]).filter(([, v]) => v !== null));
  // Beside theme_id the editor sends a group that holds nothing any more as null.
  const emptied = (patch: Obj): Obj => Object.fromEntries(Object.entries(patch).map(([k, v]) => {
    const kept = k === "dyn" ? Object.fromEntries(Object.entries(v as Obj).filter(([, g]) => Object.keys(g as Obj).length)) : v;
    return [k, Object.keys(kept as Obj).length ? kept : null];
  }));
  const homes: Record<string, Home> = {
    "a saved theme": {
      seed: looks => putTheme({ ...plain, looks }),
      stored: theme,
      shown: async () => (await ok("GET", "/themes/" + themeId)).item,
      save: patch => ok("PATCH", "/themes/" + themeId, patch),
      refused: async patch => (await call("PATCH", "/themes/" + themeId, patch)).status,
    },
    "a funnel's own values beside its saved theme": {
      seed: looks => putFunnel({ theme_id: themeId, engine: "dyn", looks }),
      stored: own,
      shown: async () => (await ok("GET", `/funnels/${funnel}/theme`)).own ?? {},
      save: async patch => ok("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: themeId, ...emptied(strip(lay(copy(await homes["a funnel's own values beside its saved theme"]!.shown()), patch))) } }),
      refused: async patch => (await call("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: themeId, ...patch } })).status,
    },
    "a funnel's own theme": {
      seed: looks => putFunnel({ version: 1, palette: { text_primary: "#623187" }, engine: "dyn", looks }),
      stored: own,
      shown: async () => (await ok("GET", `/funnels/${funnel}/theme`)).theme,
      save: async patch => ok("PUT", `/funnels/${funnel}/theme`, { theme_json: strip(lay(copy(await homes["a funnel's own theme"]!.shown()), patch)) }),
      refused: async patch => (await call("PUT", `/funnels/${funnel}/theme`, { theme_json: { version: 1, ...patch } })).status,
    },
  };

  for (const [name, home] of Object.entries(homes)) describe(name, () => {
    const cases = name === "a funnel's own theme" ? CASES.filter(([p]) => /^(dyn|button_defaults)\./.test(p)) : CASES;
    it.each(cases)("%s on %s: shown from the look, written to the look, drawn, taken back", async (path, role, a, lookA, b, lookB) => {
      home.seed(looksOf(role, lookA));
      const before = sorted(home.stored());
      // Reopened: the control shows the look.
      expect(at(await home.shown(), path)).toEqual(a);
      // The shown value sent back unchanged is no edit.
      await home.save(group(path, await home.shown(), a));
      expect(sorted(home.stored())).toBe(before);
      // An edit goes to the look, and nowhere else.
      await home.save(group(path, await home.shown(), b));
      expect(home.stored().looks).toEqual(looksOf(role, lookB));
      expect(at(home.stored(), path)).toBe(name === "a saved theme" ? at(plain, path) : undefined);
      expect(at(await home.shown(), path)).toEqual(b);
      const after = sorted(home.stored()), drawn = await page();
      // Saved twice: nothing moves.
      await home.save(group(path, await home.shown(), b));
      expect(sorted(home.stored())).toBe(after);
      // The visitor's page is the page of that look.
      home.seed(looksOf(role, lookB));
      expect(drawn).toBe(await page());
      // Undo: the value from before.
      await home.save(group(path, await home.shown(), a));
      expect(home.stored().looks).toEqual(looksOf(role, lookA));
      // Taken away: the look goes, its neighbour stays. A saved theme's button size and field height can't be empty.
      if (name === "a saved theme" && path.startsWith("controls.")) return;
      const shown = await home.shown();
      const gone = path.startsWith("dyn.") ? { dyn: { [path.split(".")[1]!]: { ...at(shown, path.split(".").slice(0, 2).join(".")), [path.split(".")[2]!]: null } } } : nest(path, null);
      await home.save(name === "a saved theme" && path.startsWith("dyn.") ? strip(gone) : gone);
      // Several controls can show one look value; the one taken away takes the value.
      expect(home.stored().looks).toEqual(NEIGHBOUR);
      expect(at(await home.shown(), path)).toBe(name === "a saved theme" ? at(plain, path) : undefined);
    });

    it("a refused value changes nothing", async () => {
      home.seed(looksOf("button", height(47)));
      const before = sorted(home.stored());
      expect(await home.refused({ button_defaults: { min_height_px: 100000 } })).toBe(400);
      expect(sorted(home.stored())).toBe(before);
    });

    it("a look sent in the same save wins over the old field", async () => {
      home.seed(looksOf("button", height(47)));
      const looks = looksOf("button", height(66));
      if (name === "a saved theme") await home.save({ looks, button_defaults: { min_height_px: 58 } });
      else await ok("PUT", `/funnels/${funnel}/theme`, { theme_json: { ...copy(own()), looks, button_defaults: { min_height_px: 58 } } });
      expect(home.stored().looks).toEqual(looks);
    });
  });

  it("a save that names other settings leaves a look and its control alone", async () => {
    homes["a saved theme"]!.seed(looksOf("button", height(60)));
    await ok("PATCH", "/themes/" + themeId, { typography: { base_px: 18 }, name: "Renamed" });
    expect(theme()).toEqual({ ...plain, name: "Renamed", typography: { ...plain.typography, base_px: 18 }, looks: looksOf("button", height(60)) });
  });

  it("a theme_json without the settings keeps the look, and another theme does too", async () => {
    homes["a funnel's own values beside its saved theme"]!.seed(looksOf("button", height(47)));
    await ok("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: themeId } });
    expect(own().looks).toEqual(looksOf("button", height(47)));
    const other = { ...plain, id: "thm_other", name: "Other" };
    store.set(THEMES_KEY, JSON.stringify({ [themeId]: plain, thm_other: other }));
    await ok("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: "thm_other", button_defaults: { casing: "upper" } } });
    expect(own().looks).toEqual(lay(looksOf("button", height(47)), { button_text: { "text.case": "upper" } }));
  });

  it("a funnel with only looks still has no theme of its own, and shows them beside it", async () => {
    putFunnel({ engine: "dyn", looks: looksOf("button", height(47)) });
    const body = await ok("GET", `/funnels/${funnel}/theme`);
    expect(body.theme).toBe(null);
    expect(body.shown.button_defaults.min_height_px).toBe(47);
    // A client that did not read `shown` sends only its own edit: no other look is lost.
    await ok("PUT", `/funnels/${funnel}/theme`, { theme_json: { version: 1, button_defaults: { casing: "upper" } } });
    expect(own().looks).toEqual(lay(looksOf("button", height(47)), { button_text: { "text.case": "upper" } }));
  });

  it("the funnel's own dyn settings go to its look as well", async () => {
    putFunnel({ version: 1, palette: { text_primary: "#623187" }, engine: "dyn", looks: looksOf("popup", corners(999)) });
    await ok("PUT", `/funnels/${funnel}/theme`, { dyn: { toast: { corner: "square" } } });
    expect(own().looks).toEqual(looksOf("popup", corners(4)));
  });

  it("the list and the answer of a save show the same values as the theme itself", async () => {
    homes["a saved theme"]!.seed(looksOf("button", height(60)));
    expect((await ok("GET", "/themes")).items[0].controls.button_size).toBe("l");
    const saved = await ok("PATCH", "/themes/" + themeId, { controls: { button_size: "s" } });
    expect([saved.item.controls.button_size, saved.items[0].controls.button_size]).toEqual(["s", "s"]);
    expect(theme().looks).toEqual(looksOf("button", height(44)));
  });

  it("a copy of a theme holds the look once", async () => {
    homes["a saved theme"]!.seed(looksOf("headline", one("text.size")(40)));
    const shown = (await ok("GET", "/themes/" + themeId)).item;
    expect(shown.typography.headline_px).toBe(40);
    const made = (await ok("POST", "/themes", { ...shown, name: "Copy" }, 201)).item;
    const record = (JSON.parse(store.get(THEMES_KEY)!) as Obj)[made.id];
    expect(record.looks).toEqual(theme().looks);
    expect(record.typography).toEqual(plain.typography);
    // Posted without the looks, the copy keeps the value in its field.
    const { looks: _, ...bare } = shown;
    const without = (await ok("POST", "/themes", { ...bare, name: "Without" }, 201)).item;
    expect(without.typography.headline_px).toBe(40);
  });

  it("the same look saved again stands, whatever the old field is reset to", async () => {
    homes["a saved theme"]!.seed(looksOf("button", height(60)));
    // The look panel's save clears the old field beside the look; a button size can only go back to its standard one.
    await ok("PATCH", "/themes/" + themeId, { looks: { button: height(60) }, controls: { button_size: "m" } });
    expect(theme().looks).toEqual(looksOf("button", height(60)));
  });

  it("a theme an older funnel uses too: the pick stays in its field and the look over it goes", async () => {
    putFunnel({ theme_id: themeId }, second);
    homes["a saved theme"]!.seed(looksOf("headline", one("text.size")(40)));
    await ok("PATCH", "/themes/" + themeId, { typography: { headline_px: 56 } });
    expect(theme().typography.headline_px).toBe(56);
    expect(theme().looks).toEqual(NEIGHBOUR);
    expect((await ok("GET", "/themes/" + themeId)).item.typography.headline_px).toBe(56);
  });

  // A funnel whose theme was made before the looks: what a person sees of it.
  const OLD: Obj = { typography: { headline_px: 40 }, button_defaults: { min_height: "m", min_height_px: 56, casing: "upper", padding_px: 12 } };
  it.each(["a funnel's own values beside its saved theme", "a saved theme"])("%s with old values: opened and saved untouched it stays, and so does its page; a changed one is shown again and drawn", async name => {
    const home = homes[name]!, saved = name === "a saved theme";
    const seed = (values: Obj) => saved ? putTheme(lay(copy(plain), values)) : putFunnel({ theme_id: themeId, engine: "dyn", ...values });
    const bare = await page();
    seed(OLD);
    // The page counts its saves.
    const uncounted = (html: string) => html.replace(/ data-content-version="\d+"/, "").replace(/"(content_version|config_signature|signature|version)":("[^"]*"|\d+)/g, '"$1":0');
    const before = sorted(home.stored()), drawn = await page();
    expect(drawn).not.toBe(bare);
    await home.save(copy(OLD));
    expect(sorted(home.stored())).toBe(before);
    expect(uncounted(await page())).toBe(uncounted(drawn));
    await home.save(lay(copy(OLD), { typography: { headline_px: 48 } }));
    expect(home.stored().looks).toEqual({ headline: { "text.size": 48 } });
    expect(home.stored().button_defaults).toEqual(OLD.button_defaults);
    expect((await home.shown()).typography.headline_px).toBe(48);
    const now = await page();
    expect(now).not.toBe(drawn);
    expect(now).toMatch(/h1\.lg-headline[^{}]*\{[^}]*font-size:48px!important/);
  });

  it("a step stored under an exact number comes back when the number is emptied, also after a new number was typed", async () => {
    const save = (button_defaults: Obj) => ok("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: themeId, button_defaults } });
    putFunnel({ theme_id: themeId, engine: "dyn", button_defaults: { min_height: "m" } });
    const step = await page();
    for (const min_height_px of [47, 56]) {
      await save({ min_height: "m", min_height_px });
      expect(own().looks.button["size.min_height"]).toBe(min_height_px);
      expect(await page()).not.toBe(step);
    }
    const shown = (await ok("GET", `/funnels/${funnel}/theme`)).own.button_defaults;
    expect(shown.min_height_px).toBe(56);
    const { min_height_px: _, ...rest } = shown;
    await ok("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: themeId, ...(Object.keys(rest).length && { button_defaults: rest }) } });
    expect((await ok("GET", `/funnels/${funnel}/theme`)).own?.button_defaults?.min_height).toBe("m");
    expect(own()).toEqual({ theme_id: themeId, engine: "dyn", button_defaults: { min_height: "m" } });
    // Picked and typed over in one save, before anything was stored.
    putFunnel({ theme_id: themeId, engine: "dyn" });
    await save({ min_height: "m", min_height_px: 56 });
    expect(own().button_defaults).toEqual({ min_height: "m" });
  });

  it("an older funnel reads only the old place: its own value and its saved theme's stay there and are drawn", async () => {
    putFunnel({ theme_id: themeId });
    const bare = await page();
    await ok("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: themeId, button_defaults: { min_height_px: 71 } } });
    expect(own()).toEqual({ theme_id: themeId, button_defaults: { min_height_px: 71 } });
    const drawn = await page();
    expect(drawn).not.toBe(bare);
    expect(drawn).toContain("min-height:71px");
    putFunnel({ theme_id: themeId });
    await ok("PATCH", "/themes/" + themeId, { typography: { headline_px: 56 } });
    expect(theme().looks).toBeUndefined();
    expect(await page()).toContain("font-size:56px");
  });

  it("a theme an older and a newer funnel share: the older one's page draws the pick from the old place", async () => {
    putFunnel({ theme_id: themeId });
    putFunnel({ theme_id: themeId, engine: "dyn" }, second);
    homes["a saved theme"]!.seed(looksOf("headline", one("text.size")(40)));
    await ok("PATCH", "/themes/" + themeId, { typography: { headline_px: 56 } });
    expect(theme().typography.headline_px).toBe(56);
    expect(await page()).toContain("font-size:56px");
  });

  it("a theme only older funnels use is saved as before", async () => {
    putFunnel({});
    putFunnel({ theme_id: themeId }, second);
    homes["a saved theme"]!.seed(looksOf("headline", one("text.size")(40)));
    expect((await ok("GET", "/themes/" + themeId)).item).toEqual(theme());
    await ok("PATCH", "/themes/" + themeId, { typography: { headline_px: 56 } });
    expect(theme()).toEqual({ ...plain, typography: { ...plain.typography, headline_px: 56 }, looks: looksOf("headline", one("text.size")(40)) });
  });
});

// The quote editor itself: the served page's own scripts, a click on an option, its Save, and the editor opened again.
describe.skipIf(!hasSqlite)("OM2-02 · in the quote editor", () => {
  const CASES = [
    { on: "a funnel on a saved theme", screen: "theme-fonts", control: "theme-fonts/fonts/heading-weight", role: "headline", key: "text.weight",
      first: ["Medium", 500], next: ["Bold", 700], none: "Theme default", base: (id: string): Obj => ({ theme_id: id }) },
    { on: "a funnel with only looks", screen: "part-defaults", control: "part-defaults/buttons/letters", role: "button_text", key: "text.case",
      first: ["As written", "none"], next: ["CAPITALS", "upper"], none: null, base: (): Obj => ({}) },
  ] as const;
  it.each(CASES)("$on: the option shows the look, a click changes it, reopened it shows the new one", async ({ screen, control, role, key, first, next, none, base }) => {
    const h = await b3Setup();
    h.reset();
    const write = (looks: Obj) => h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?").run(JSON.stringify({ ...base(h.themeId), engine: "dyn", looks }), h.a.id!);
    const looks = () => (h.themeJson(h.a) as Obj).looks;
    const shared = h.themesNow();
    write(looksOf(role, { [key]: first[1] }));
    const open = async () => {
      const editor = await openQuoteEditor({ ...h, reset: () => undefined });
      editor.inspector.screens.open(screen);
      await editor.settle();
      const options = () => editor.document.querySelector(`[data-insp-control="${control}"]`)!.querySelectorAll("[data-insp-option]");
      return { editor, pressed: () => options().filter(n => n.getAttribute("aria-pressed") === "true").map(n => n.getAttribute("data-insp-option")),
        click: (name: string) => options().find(n => n.getAttribute("data-insp-option") === name)!.click(),
        save: async () => { const { failed } = await editor.inspector.saveOwners(); await editor.settle(); expect(failed).toEqual([]); } };
    };
    let ed = await open();
    expect(ed.pressed()).toEqual([first[0]]);
    ed.click(next[0]);
    await ed.save();
    expect(looks()).toEqual(looksOf(role, { [key]: next[1] }));
    expect(ed.pressed()).toEqual([next[0]]);
    ed = await open();
    expect(ed.pressed()).toEqual([next[0]]);
    if (none) {
      ed.click(none);
      await ed.save();
      expect(looks()).toEqual(NEIGHBOUR);
    }
    // The saved theme other funnels use is not touched.
    expect(h.themesNow()).toBe(shared);
  }, 60_000);
});
