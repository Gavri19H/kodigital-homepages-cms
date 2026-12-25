// S0 rows 4142 and 4143 (24 Dec, 'MARK'): a shadow chip pressed or a shadow number typed in a funnel's look draws, also where the
// theme stores the shadow of that kind as a step. The funnel stores its numbers whole, with "own" in the step's place. The five
// cases of row 4138 included. Clicked in the real panel, saved by the real admin, drawn by the real sheet.
import { runInNewContext } from "node:vm";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { lookPanelScript } from "../src/admin/leadgen/look-panel/panel";
import { lookTabs } from "../src/admin/leadgen/look-panel/shell";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { lookCss, mergeThemeLooks } from "../src/public/leadgen/look/css";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { funnelLooksWithOldFields } from "../src/public/leadgen/look/precedence";
import { validateLook, type LookValues, type Looks } from "../src/public/leadgen/look/shape";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { fakeDocument, having, one, walk, type FakeNode } from "./helpers/dyn-look-s6-dom";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

const listed = vi.hoisted(() => [] as string[]);
vi.mock("../src/public/leadgen/look/funnel-look-roles.json", () => ({ default: listed }));
beforeEach(() => { listed.length = 0; });

const script = lookPanelScript(), step = "box.shadow.step", desk = "@desktop";
const [x, y, blur, spread, colour] = ["box.shadow.x", "box.shadow.y", "box.shadow.blur", "box.shadow.spread", "box.shadow.colour"] as const;
const keys = [x, y, blur, spread, colour];
const five = (...v: (number | string)[]) => Object.fromEntries(keys.map((k, i) => [k, v[i]!])) as LookValues;
/** The design's four steps, written out: the numbers of Small, Medium, Large and Extra large. */
const steps: Record<string, LookValues> = {
  sm: five(0, 1, 3, 0, "#1B3A5C0F"), md: five(0, 4, 8, 0, "#1B3A5C0F"), lg: five(0, 8, 24, 0, "#1B3A5C14"), xl: five(0, 16, 48, 0, "#1B3A5C1A"),
};
const own = { [step]: "own" };
const at = (values: LookValues, end = desk) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k + end, v])) as LookValues;
const picture = (v: LookValues) => keys.map(k => v[k]).join(" ");

interface Options { funnel?: LookValues; cards?: string; popups?: string; themePopups?: string }
async function setup(role: string, below: LookValues, { funnel, cards, popups, themePopups }: Options = {}) {
  const db = seed(), { kv, store } = makeKvStub();
  onTestFinished(() => db.close());
  Object.assign(kv, { list: async () => ({ keys: [], list_complete: true }) });
  const theme = (looks: LookValues) => ({
    id: "sample", name: "Sample",
    roles: { brand_primary: "#357", accent: "#568", page_bg: "#eee", card: "#fff", text: "#222", success: "#070", error: "#900" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" }, looks: { [role]: looks }, ...(themePopups && { dyn: { popups: { shadow: themePopups } } }),
  });
  const themeIs = (looks: LookValues) => { below = looks; store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: theme(looks) })); };
  themeIs(below);
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({
    theme_id: "sample", ...(funnel && { looks: { [role]: funnel } }), ...(cards && { card_defaults: { shadow: cards } }), ...(popups && { dyn: { popups: { shadow: popups } } }),
  }), FUNNEL);
  await markNewerEngine(db, FUNNEL);
  const bindings = { ...env(db), CACHE: kv };
  const stored = () => JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string }).theme_json);
  const record = (): LookValues => stored().looks?.[role] ?? {};
  async function call(method: string, path: string, body?: object) {
    const reply = await admin.request("http://localhost/api/admin/leadgen/" + path, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) }, bindings);
    const text = await reply.text();
    return { status: reply.status, body: text ? JSON.parse(text) : null };
  }
  /** "phone | computer", as the page's sheet draws this kind. */
  function drawn(): string {
    const all = stored(), css = lookCss(".page", mergeThemeLooks({ [role]: below }, funnelLooksWithOldFields(all.looks, { [role]: below }, all, null)), { desktopMin: "800px" });
    const line = (block: string) => {
      const text = /box-shadow:([^!;]+)/.exec(block)?.[1];
      const token = text && /^var\(--lg-shadow-(\w+)\)$/.exec(text)?.[1];
      return token ? steps[token] ? picture(steps[token]!) : token : text?.replace(/px/g, "");
    };
    const [phone, computer] = css.split("@container");
    return `${line(phone!) ?? "none"} | ${line(computer ?? "") ?? line(phone!) ?? "none"}`;
  }
  /** A new visit: the page opened again, this kind's panel open. */
  async function visit(themesPage = false) {
    const document = fakeDocument(), root = document.createElement("section");
    Object.assign(document, { querySelector: () => root });
    const inspector = { populate(_entry: string, _record: object) {}, openView() {}, funnelContext: async () => ({ public_id: FUNNEL }) };
    const pending: Promise<Response>[] = [];
    const net = { loseAnswer: false };
    const fetch = (url: string, init: RequestInit) => {
      const request = Promise.resolve(admin.request("http://localhost" + url, init, bindings));
      pending.push(request);
      if (!net.loseAnswer || init.method === "POST") return request;
      return request.then(() => { throw new TypeError("Failed to fetch"); }); // stored, but the browser never hears of it
    };
    const settle = async () => {
      do {
        await Promise.all(pending.splice(0));
        await new Promise<void>(resolve => setImmediate(resolve));
      } while (pending.length);
    };
    runInNewContext(script, { window: { __LG_INSPECTOR__: inspector, ...(themesPage && { __LG_THEME_FUNNELS__: [FUNNEL] }) }, document, fetch, console });
    inspector.populate("part-defaults", { id: "sample" });
    await settle();
    one(root, "data-look-kind-toggle", role).fire("click");
    await settle();
    const card = one(root, "data-look-kind", role), saveButton = one(card, "data-look-save"), status = one(card, "data-look-status");
    const chips = (control: string) => having(one(card, "data-look-preset", control), "data-look-chip");
    const row = (key: string) => one(card, "data-look-key", key.replace(desk, ""));
    function on<T>(key: string, act: (row: FakeNode) => T): T {
      const twin = key.endsWith(desk) ? one(row(key), "data-look-desktop") : undefined;
      twin?.fire("click");
      const out = act(row(key));
      twin?.fire("click");
      return out;
    }
    const field = (line: FakeNode, tag: string) => walk(line).find(n => n.tagName === tag)!;
    const tagOf = (key: string) => key.startsWith(step) ? "SELECT" : "INPUT";
    return {
      card, saveButton, status, chips, net, settle,
      press: (control: string, label: string) => chips(control).find(n => n.textContent === label)!.fire("click"),
      lit: (control: string) => chips(control).filter(n => n.getAttribute("aria-pressed") === "true").map(n => n.textContent),
      type: (key: string, value: unknown) => on(key, line => { const input = field(line, tagOf(key)); input.value = String(value); input.fire("change"); }),
      box: (key: string) => on(key, line => key.startsWith(colour) ? walk(line).filter(n => ["SELECT", "INPUT"].includes(n.tagName)).map(n => n.value).find(Boolean) ?? "" : field(line, tagOf(key)).value),
      reset: (key: string) => on(key, line => { const button = one(line, "data-look-reset"); if (!button.hidden) button.fire("click"); }),
      resetAll(this: { reset(key: string): void }) { for (const end of ["", desk]) for (const key of [step, ...keys]) this.reset(key + end); },
      async save() {
        if (!saveButton.disabled) { saveButton.fire("click"); await settle(); }
        return status.textContent;
      },
    };
  }
  const themeLook = () => JSON.parse(store.get(LEADGEN_THEMES_KV_KEY)!).sample.looks?.[role] ?? {};
  const themeRecord = () => JSON.parse(store.get(LEADGEN_THEMES_KV_KEY)!).sample;
  return { visit, record, themeRecord, themeLook, drawn, stored, call, themeIs, saved: async (v: Awaited<ReturnType<typeof visit>>) => { expect(await v.save()).toBe("Saved."); return record(); } };
}
type Visit = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["visit"]>>;

/** What the panel shows for a funnel's own numbers: the boxes filled, the list without a choice, the mark never as a word. */
function shows(v: Visit, values: LookValues, end = "") {
  expect.soft(keys.map(k => v.box(k + end)).join(" "), "the boxes").toBe(picture(values));
  expect.soft(v.box(step + end), "the list has no choice").toBe("");
  expect.soft(walk(v.card).filter(n => n.textContent === "own" || n.value === "own" || /\bown\b/.test(n.getAttribute("title") ?? "")), "the mark as a word").toEqual([]);
}

const roles = ["column", "info_card", "pinned_bar", "popup", "answer_card", "button"] as const;
const shadowChips = (role: string) => lookPanelRole(role, MAP_ROWS, "funnel").tabs.flatMap(t => t.presets)
  .find(p => p.options.every(o => Object.keys(o.values).length > 0 && Object.keys(o.values).every(k => keys.includes(k as never))))!;
const every = roles.flatMap(role => shadowChips(role).options.map(o => ({ role, control: shadowChips(role).control, label: o.label, values: o.values })));

it("the six kinds and their chips", () => {
  expect(roles.map(role => [role, shadowChips(role).options.map(o => o.label).join(", ")])).toEqual([
    ["column", "None, Small, Medium, Large, Extra large"], ["info_card", "None, Small, Medium, Large, Extra large"], ["pinned_bar", "None, Soft"],
    ["popup", "None, Soft, Strong"], ["answer_card", "None, Soft"], ["button", "None, Soft"],
  ]);
});

describe.each(["sm", "xl"])("a chip over the theme's step %s", below => {
  it.each(every)("$role, $label", async ({ role, control, label, values }) => {
    const f = await setup(role, { [step]: below }), start = f.drawn();
    expect(start).toBe(`${picture(steps[below]!)} | ${picture(steps[below]!)}`);
    let v = await f.visit();
    v.press(control, label);
    const whole = { ...steps[below], ...values };
    expect.soft(v.lit(control), "lit before Save").toEqual([label]);
    shows(v, whole);
    expect(await f.saved(v)).toEqual({ ...whole, ...own });
    expect.soft(f.drawn()).toBe(`${picture(whole)} | ${picture(whole)}`);
    expect.soft(v.lit(control), "lit after Save").toEqual([label]);
    v = await f.visit();
    expect.soft(v.lit(control), "lit in a new visit").toEqual([label]);
    shows(v, whole);
    v.resetAll();
    expect(await f.saved(v)).toEqual({});
    expect(f.stored()).not.toHaveProperty("looks");
    expect(f.drawn()).toBe(start);
  });
});

describe.each(roles)("%s: one typed number", role => {
  it.each([[x, 7], [y, 9], [blur, 35], [spread, 4], [colour, "#345678"]] as const)("%s over the theme's Small, its own Reset", async (key, value) => {
    const f = await setup(role, { [step]: "sm" }), start = f.drawn(), whole = { ...steps.sm, [key]: value };
    let v = await f.visit();
    v.type(key, value);
    shows(v, whole);
    expect(await f.saved(v)).toEqual({ ...whole, ...own });
    expect(f.drawn()).toBe(`${picture(whole)} | ${picture(whole)}`);
    v = await f.visit();
    shows(v, whole);
    v.reset(key);
    expect.soft(v.box(step), "the theme's step is in the list again").toBe("sm");
    expect(await f.saved(v)).toEqual({});
    expect(f.drawn()).toBe(start);
  });
  it("where the theme has no step, the typed number is stored with the others of the shadow in effect, without the mark", async () => {
    // S0 row 4344 (corners): one typed number moves the shadow that is there; with nothing chosen it is the kind's own (the column's, else Medium).
    const start = role === "column" ? five(0, 8, 28, 0, "#1420361A") : steps.md!;
    for (const [below, there] of [[{}, start], [five(1, 2, 3, 0, "#112233"), five(1, 2, 3, 0, "#112233")]] as const) {
      const f = await setup(role, below), v = await f.visit();
      v.type(blur, 35);
      expect(await f.saved(v)).toEqual({ ...there, [blur]: 35 });
    }
  });
});

const card = "part-card/style/shadow", LARGE = { ...steps.lg, ...own };
describe("the five cases of row 4138", () => {
  it.each(roles)("(1) neighbours stored: %s keeps its fill and its corner", async role => {
    const near = { "box.fill.colour": "#ABCDEF", "box.corners.all": 9, "box.corners.all@desktop": 11 } as LookValues;
    const f = await setup(role, { [step]: "sm" }, { funnel: near }), { control, options } = shadowChips(role);
    let v = await f.visit();
    v.press(control, options[1]!.label);
    expect(await f.saved(v)).toEqual({ ...near, ...steps.sm, ...options[1]!.values, ...own });
    v = await f.visit();
    v.resetAll();
    expect(await f.saved(v)).toEqual(near);
  });
  it.each([false, true])("(2) twice and back: Large, Small, Reset, a new visit each time: %s", async visits => {
    const f = await setup("info_card", { [step]: "xl" }), start = f.drawn();
    let v = await f.visit();
    const next = async (record: LookValues) => { if (visits) { expect(await f.saved(v)).toEqual(record); v = await f.visit(); } };
    v.press(card, "Large");
    await next(LARGE);
    v.press(card, "Small");
    expect(v.lit(card)).toEqual(["Small"]);
    await next({ ...steps.sm, ...own });
    v.resetAll();
    await next({});
    v.press(card, "Large");
    expect(await f.saved(v)).toEqual(LARGE);
    v = await f.visit();
    expect(v.lit(card)).toEqual(["Large"]);
    v.resetAll();
    expect(await f.saved(v)).toEqual({});
    expect(f.drawn()).toBe(start);
  });
  it("(2) one number typed and taken back in the same visit leaves nothing", async () => {
    const f = await setup("info_card", { [step]: "sm" }), v = await f.visit();
    v.type(blur, 35);
    v.reset(blur);
    expect(v.box(step)).toBe("sm");
    expect(await f.saved(v)).toEqual({});
  });
  it.each<[string, LookValues, LookValues, string]>([
    ["step Small", { [step]: "sm" }, LARGE, "lg lg"],
    ["step Extra large", { [step]: "xl" }, LARGE, "lg lg"],
    ["five numbers", steps.md!, steps.lg!, "lg lg"],
    ["step Small on a computer only", { [step + desk]: "sm" }, steps.lg!, "lg sm"],
    ["step Small, Medium on a computer", { [step]: "sm", [step + desk]: "md" }, LARGE, "lg md"],
  ])("(3) theme and funnel: Large over %s", async (_, below, record, pictures) => {
    const f = await setup("info_card", below), start = f.drawn(), v = await f.visit();
    v.press(card, "Large");
    expect(await f.saved(v)).toEqual(record);
    expect(f.drawn()).toBe(pictures.split(" ").map(name => picture(steps[name]!)).join(" | "));
    const w = await f.visit();
    expect(w.lit(card)).toEqual(["Large"]);
    w.resetAll();
    expect(await f.saved(w)).toEqual({});
    expect(f.drawn()).toBe(start);
  });
  it("(3) the theme's own look changes: the funnel's record and picture stay", async () => {
    const f = await setup("info_card", { [step]: "sm" }), v = await f.visit();
    v.press(card, "Large");
    await f.saved(v);
    const before = f.drawn();
    for (const theme of [{ [step]: "xl" }, {}, steps.md!, { [step]: "own", ...steps.md }]) {
      f.themeIs(theme);
      expect(f.record()).toEqual(LARGE);
      expect(f.drawn()).toBe(before);
    }
  });
  it("(4) an emptied box takes the theme's number, and the last one leaves nothing", async () => {
    const f = await setup("info_card", { [step]: "sm" });
    let v = await f.visit();
    v.type(blur, 35);
    v.type(y, 9);
    expect(await f.saved(v)).toEqual({ ...steps.sm, [blur]: 35, [y]: 9, ...own });
    v = await f.visit();
    v.type(y, "");
    shows(v, { ...steps.sm, [blur]: 35 });
    expect(await f.saved(v)).toEqual({ ...steps.sm, [blur]: 35, ...own });
    v.type(blur, "");
    expect(await f.saved(v)).toEqual({});
  });
  it("(4) a refused number stores nothing of the shadow, another setting is saved, and Save goes on working", async () => {
    const f = await setup("info_card", { [step]: "sm" }), start = f.drawn(), v = await f.visit();
    v.type(blur, 500);
    expect(await v.save()).toMatch(/Shadow blur must be a whole number from 0 to 200/);
    expect([f.record(), f.drawn(), v.saveButton.disabled]).toEqual([{}, start, false]);
    v.type("box.corners.all", "");
    v.type("box.border.width", 3);
    expect(await v.save()).toMatch(/^Not saved: Shadow blur must be .*The shadow stays as it was\. Your other changes are saved\.$/);
    expect([f.record(), f.drawn(), v.saveButton.disabled]).toEqual([{ "box.border.width": 3 }, start, false]);
    v.type(blur, 35);
    expect(await f.saved(v)).toEqual({ "box.border.width": 3, ...steps.sm, [blur]: 35, ...own });
    // Beside a shadow of its own a refused number leaves that shadow, and the other number is a plain edit.
    v.type(blur, 500);
    v.type(x, 7);
    expect(await v.save()).toMatch(/Shadow blur must be/);
    expect(f.record()).toEqual({ "box.border.width": 3, ...steps.sm, [x]: 7, [blur]: 35, ...own });
  });
});

describe("the computer switch", () => {
  it("a number typed for the computer: whole there, the phone keeps the theme's step", async () => {
    const f = await setup("info_card", { [step]: "sm" }), start = f.drawn();
    let v = await f.visit();
    v.type(blur + desk, 35);
    const whole = { ...steps.sm, [blur]: 35 };
    shows(v, whole, desk);
    expect(await f.saved(v)).toEqual(at({ ...whole, ...own }));
    expect(f.drawn()).toBe(`${picture(steps.sm!)} | ${picture(whole)}`);
    v = await f.visit();
    shows(v, whole, desk);
    v.reset(blur + desk);
    expect(await f.saved(v)).toEqual({});
    expect(f.drawn()).toBe(start);
  });
  it("over the theme's own computer step, and beside the funnel's Large", async () => {
    const f = await setup("info_card", { [step]: "sm", [step + desk]: "md" });
    let v = await f.visit();
    v.press(card, "Large");
    v.type(blur + desk, 35);
    const wide = { ...steps.md, [blur]: 35 };
    expect(await f.saved(v)).toEqual({ ...LARGE, ...at({ ...wide, ...own }) });
    expect(f.drawn()).toBe(`${picture(steps.lg!)} | ${picture(wide)}`);
    v = await f.visit();
    for (const key of keys) v.reset(key);
    expect(await f.saved(v)).toEqual(at({ ...wide, ...own }));
    expect(f.drawn()).toBe(`${picture(steps.sm!)} | ${picture(wide)}`);
  });
  it("the funnel's Large is the computer's too, and a number typed there changes only itself", async () => {
    const f = await setup("info_card", { [step]: "sm" }), v = await f.visit();
    v.press(card, "Large");
    v.type(blur + desk, 35);
    await f.saved(v);
    expect(f.drawn()).toBe(`${picture(steps.lg!)} | ${picture({ ...steps.lg, [blur]: 35 })}`);
  });
  it("over a theme of release 1 with a step and one computer number, nothing is black or empty", async () => {
    const f = await setup("info_card", { [step]: "sm", [y + desk]: 12 }), start = f.drawn();
    let v = await f.visit();
    v.type(blur + desk, 35);
    await f.saved(v);
    expect(f.drawn()).toBe(`${picture(steps.sm!)} | 0 12 35 0 #1B3A5C0F`);
    v = await f.visit();
    v.resetAll();
    expect(await f.saved(v)).toEqual({});
    expect(f.drawn()).toBe(start);
  });
});

describe("the list of the step", () => {
  it("offers the four steps; picking one replaces the mark and its numbers, and a number then replaces the step", async () => {
    const f = await setup("info_card", { [step]: "sm" });
    let v = await f.visit();
    expect(having(v.card, "data-look-key", step).flatMap(n => walk(n)).filter(n => n.tagName === "OPTION").map(n => n.value)).toEqual(["", "sm", "md", "lg", "xl"]);
    v.press(card, "Large");
    await f.saved(v);
    v.type(step, "md");
    expect(v.lit(card)).toEqual([]);
    expect(await f.saved(v)).toEqual({ [step]: "md" });
    expect(f.drawn()).toBe(`${picture(steps.md!)} | ${picture(steps.md!)}`);
    v = await f.visit();
    v.type(blur, 35);
    expect(await f.saved(v)).toEqual({ ...steps.md, [blur]: 35, ...own });
    // Chosen in this visit and never saved: Reset puts the stored shadow back (review of 6fe530d15).
    v.type(step, "xl");
    v.reset(step);
    expect(await f.saved(v)).toEqual({ ...steps.md, [blur]: 35, ...own });
  });
  it("a number typed over the funnel's own step and taken back in one visit gives that step back; so does a chip", async () => {
    const f = await setup("info_card", { [step]: "sm" }, { funnel: { [step]: "xl" } }), v = await f.visit();
    v.type(blur, 35);
    shows(v, { ...steps.xl, [blur]: 35 });
    v.reset(blur);
    expect(v.box(step)).toBe("xl");
    v.press(card, "None");
    for (const key of keys) v.reset(key);
    expect(await f.saved(v)).toEqual({ [step]: "xl" });
  });
  it("a refusal of another word lists the four steps only", () => {
    expect(validateLook({ info_card: { [step]: "tiny" } }, "funnel").map(i => i.message)).toEqual(['Theme shadow must be one of "sm", "md", "lg" or "xl".']);
  });
  it("on one part the funnel's numbers are grey, the mark is no word there", () => {
    const document = fakeDocument(), host = document.createElement("div");
    lookTabs(host, { role: "info_card", model: lookPanelRole("info_card"), values: {}, grey: LARGE, onChange() {} });
    const select = walk(one(host, "data-look-key", step)).find(n => n.tagName === "SELECT")!;
    expect(walk(select).find(n => n.tagName === "OPTION" && n.value === "")!.textContent).toBe("Not set");
    expect(walk(one(host, "data-look-key", step)).filter(n => /\bown\b/.test(n.textContent))).toEqual([]);
  });
});

describe("the funnel's own Cards shadow over a theme's Column step", () => {
  const cards = "part-defaults/cards/shadow";
  it("a Column chip counts, and its numbers taken back give the Cards shadow back", async () => {
    const f = await setup("column", { [step]: "sm" }, { cards: "xl" }), start = f.drawn();
    expect(start).toBe(`${picture(steps.xl!)} | ${picture(steps.xl!)}`);
    let v = await f.visit();
    v.press(cards, "Large");
    expect(await f.saved(v)).toEqual(LARGE);
    expect(f.drawn()).toBe(`${picture(steps.lg!)} | ${picture(steps.lg!)}`);
    v = await f.visit();
    expect(v.lit(cards)).toEqual(["Large"]);
    v.resetAll();
    expect(await f.saved(v)).toEqual({});
    expect([f.stored().card_defaults, f.drawn()]).toEqual([{ shadow: "xl" }, start]);
  });
  it("one typed number takes the other four from Cards", async () => {
    const f = await setup("column", { [step]: "sm" }, { cards: "xl" }), v = await f.visit();
    v.type(blur, 35);
    expect(await f.saved(v)).toEqual({ ...steps.xl, [blur]: 35, ...own });
    expect(f.drawn()).toBe(`${picture({ ...steps.xl, [blur]: 35 })} | ${picture({ ...steps.xl, [blur]: 35 })}`);
  });
});

it("a pop-up shadow the funnel stored in its old field moves into the look whole, with the mark", async () => {
  const f = await setup("popup", { [step]: "lg" }, { popups: "soft" }), v = await f.visit();
  expect(f.drawn()).toBe(`${picture(steps.lg!)} | ${picture(steps.lg!)}`);
  v.type(blur, 35);
  expect(await f.saved(v)).toEqual({ ...steps.md, [blur]: 35, ...own });
  expect(f.stored().dyn?.popups?.shadow).toBeUndefined();
});

describe("Themes, a pop-up with its older Shadow and numbers typed over it (N12)", () => {
  const older = { strong: steps.xl!, soft: steps.md! }, typed = five(3, 5, 30, 7, "#112233");
  type Old = keyof typeof older;
  /** What is stored now: the older choice and the look's shadow numbers. */
  const kept = (f: Awaited<ReturnType<typeof setup>>) => [f.themeRecord().dyn?.popups?.shadow, f.themeLook()];
  const boxes = (v: Visit) => Object.fromEntries(keys.map(key => [key, v.box(key)]));
  const text = (values: LookValues) => Object.fromEntries(keys.map(key => [key, String(values[key])]));

  it.each((["strong", "soft"] as Old[]).flatMap(old => [
    [old, "the softness alone", { [blur]: 30 }], [old, "all five, one of them its own", { ...older[old], [blur]: 30 }],
  ] as [Old, string, LookValues][]))("%s, stored with %s: Reset shows its own softness at once, Save keeps it alone", async (old, _name, numbers) => {
    const f = await setup("popup", numbers, { themePopups: old }), v = await f.visit(true);
    expect(v.box(blur)).toBe("30");
    v.reset(blur);
    expect(boxes(v)).toEqual(text(older[old]));
    expect(await v.save()).toBe("Saved.");
    expect(kept(f)).toEqual([old, {}]);
    expect(boxes(await f.visit(true))).toEqual(text(older[old]));
  });
  it.each(["strong", "soft"] as Old[])("%s under five other numbers: each Reset gives one back, the last leaves it alone", async old => {
    const f = await setup("popup", typed, { themePopups: old }), v = await f.visit(true), now = { ...typed };
    for (const key of keys) {
      v.reset(key);
      now[key] = older[old][key]!;
      expect(boxes(v)).toEqual(text(now));
    }
    expect(await v.save()).toBe("Saved.");
    expect(kept(f)).toEqual([old, {}]);
  });
  it("Reset of one of two typed numbers, saved: all five are stored, the other as typed", async () => {
    const f = await setup("popup", { ...steps.xl, [y]: 20, [blur]: 30 }, { themePopups: "strong" }), v = await f.visit(true);
    v.reset(blur);
    expect(v.box(blur)).toBe("48");
    expect(await v.save()).toBe("Saved.");
    expect(kept(f)).toEqual(["strong", { ...steps.xl, [y]: 20 }]);
  });
  it("a number typed and saved without a Reset keeps Strong's other numbers; typed and reset stores nothing", async () => {
    const f = await setup("popup", {}, { themePopups: "strong" });
    let v = await f.visit(true);
    v.type(blur, 30);
    v.reset(blur);
    expect(v.box(blur)).toBe("48");
    expect(await v.save()).toBe("Saved.");
    expect(kept(f)).toEqual(["strong", {}]);
    v = await f.visit(true);
    v.type(blur, 30);
    expect(await v.save()).toBe("Saved.");
    expect(kept(f)).toEqual(["strong", { ...steps.xl, [blur]: 30 }]);
  });
  it("without an older Shadow, a softness typed and reset stores nothing", async () => {
    const f = await setup("popup", {}), v = await f.visit(true);
    v.type(blur, 30);
    v.reset(blur);
    expect(v.box(blur)).toBe("");
    await v.save();
    expect(kept(f)).toEqual([undefined, {}]);
  });
});

describe("other ways a shadow reaches the funnel", () => {
  it("a copied look (the copy panel's save) draws over the theme's step; without a step it is stored as it came", async () => {
    const copied = five(1, 6, 20, 2, "#112233");
    for (const [below, record] of [[{ [step]: "sm" }, { ...copied, ...own }], [{}, copied]] as [LookValues, LookValues][]) {
      const f = await setup("info_card", below), plan = await f.call("POST", "looks/plan", { scope: "funnel", targetId: FUNNEL, role: "info_card", changes: copied });
      for (const q of plan.body.requests) expect((await f.call(q.method, q.url.replace("/api/admin/leadgen/", ""), q.body)).status).toBe(200);
      expect(f.record()).toEqual(record);
      expect(f.drawn()).toBe(`${picture(copied)} | ${picture(copied)}`);
    }
  });
  it("'Use for whole funnel': the funnel's numbers come with the mark, and the part gives its own up", async () => {
    listed.push("info_card");
    for (const below of [{ [step]: "sm" }, {}] as LookValues[]) {
      const f = await setup("info_card", below), node = { ...(makePart("part-card", 1) as object), question_id: "card", look: { info_card: steps.lg } };
      const put = await f.call("GET", `sections/${SEC.a}`);
      expect(put.status).toBe(200);
      expect((await f.call("PATCH", `sections/${SEC.a}`, { content_json: { components: [node] } })).status).toBe(200);
      const press = await f.call("POST", "dyn/r6-m02/funnel-look", { funnel: FUNNEL, section: SEC.a, entry: "part-card", question_id: "card", look: { "props.shadow": "lg" }, save: true });
      expect(press).toEqual({ status: 200, body: { ok: true } });
      expect(f.record()).toEqual(below[step] ? LARGE : steps.lg);
      expect(f.drawn()).toBe(`${picture(steps.lg!)} | ${picture(steps.lg!)}`);
    }
  });
  it("'Save as a new theme' takes both along, and that theme's last Reset leaves nothing", async () => {
    const f = await setup("info_card", { [step]: "sm" }, { funnel: LARGE });
    expect((await f.call("GET", `funnels/${FUNNEL}/theme`)).body.as_new_theme).toMatchObject({ looks: { info_card: LARGE }, left: [] });
    const made = await setup("info_card", LARGE), v = await made.visit(true);
    shows(v, steps.lg!);
    expect(v.lit(card)).toEqual(["Large"]);
    v.resetAll();
    expect(await v.save()).toBe("Saved.");
    expect(made.themeLook()).toEqual({});
  });
});

describe("the server", () => {
  const sentence = "Theme shadow has no shadow number beside it. Set a number too, or leave it out.";
  it.each<[string, LookValues, string[]]>([
    ["alone", own, [`info_card.${step}`]], ["beside a fill", { ...own, "box.fill.colour": "#ABCDEF" }, [`info_card.${step}`]],
    ["the computer's mark beside the phone's numbers", { ...steps.lg, ...at(own) }, [`info_card.${step + desk}`]],
    ["beside one number of its size", { ...at({ ...own, [blur]: 3 }) }, []], ["beside five", LARGE, []],
  ])("the mark %s", (_, values, paths) => {
    for (const where of ["theme", "funnel", "part"] as const) {
      const issues = validateLook({ info_card: values }, where);
      expect(issues.map(i => i.path)).toEqual(paths);
      for (const issue of issues) expect(issue.message.replace(" on desktop", "")).toBe(sentence);
    }
  });
  it("a save of the mark alone, or one that would leave it alone, is refused and stores nothing", async () => {
    const f = await setup("info_card", { [step]: "sm" });
    const put = (values: object) => f.call("PUT", `funnels/${FUNNEL}/theme`, { looks: { info_card: values } });
    expect(await put(own)).toMatchObject({ status: 400, body: { fields: { [`looks.info_card.${step}`]: sentence } } });
    expect(f.record()).toEqual({});
    expect((await put(LARGE)).status).toBe(200);
    expect((await put(Object.fromEntries(keys.map(k => [k, null])))).status).toBe(400);
    expect(f.record()).toEqual(LARGE);
    expect((await put({ [blur]: 30 })).status).toBe(200);
    expect(f.record()).toEqual({ ...LARGE, [blur]: 30 });
  });
});

it("a record stored earlier, without the mark, draws letter for letter as before", () => {
  const css = (below: LookValues, funnel: LookValues) =>
    [...lookCss(".page", mergeThemeLooks({ info_card: below } as Looks, { info_card: funnel } as Looks), { desktopMin: "800px" }).matchAll(/box-shadow:[^;}]+/g)].map(m => m[0]);
  expect(css({ [step]: "sm" }, steps.lg!)).toEqual(["box-shadow:var(--lg-shadow-sm)!important"]);
  expect(css({ [step]: "sm" }, { [blur]: 35 })).toEqual(["box-shadow:var(--lg-shadow-sm)!important"]);
  expect(css({ [step]: "sm" }, { [blur + desk]: 35 })).toEqual(["box-shadow:var(--lg-shadow-sm)!important", "box-shadow:0px 0px 35px 0px currentColor!important"]);
  expect(css({}, steps.lg!)).toEqual(["box-shadow:0px 8px 24px 0px #1B3A5C14!important"]);
  expect(css({ [step]: "sm" }, { ...steps.lg, [step]: "md" })).toEqual(["box-shadow:var(--lg-shadow-md)!important"]);
});

// Five points of a fresh reader on ebbefea3d (S0, 24 Dec): the funnel's own Cards shadow beside a Column that stores parts of one.
describe("the funnel's Cards shadow is drawn as a whole", () => {
  const cards = "part-defaults/cards/shadow", off = five(0, 0, 0, 0, "#00000000"), theirs = five(1, 2, 13, 0, "#224466");
  const drawnAs = (phone: LookValues, computer = phone) => `${picture(phone)} | ${picture(computer)}`;
  const whole: [string, LookValues][] = [["lg", steps.lg!], ["none", off]];

  describe.each(whole)("point 1, Cards %s: the theme's Column stores only", (choice, line) => {
    it.each([[{ [blur]: 13 }], [{ [colour]: "#224466" }], [{ [x]: 1, [y]: 2 }], [{ [x]: 1, [y]: 2, [blur]: 13, [spread]: 0 }]] as [LookValues][])("%j", async below => {
      const f = await setup("column", below, { cards: choice });
      expect.soft(f.drawn()).toBe(drawnAs(line));
      shows(await f.visit(), line);
    });
  });

  describe.each(whole)("point 2, Cards %s, on every width: the theme stores", (choice, line) => {
    it.each([[at(theirs)], [{ [blur + desk]: 13 }], [{ [step + desk]: "xl" }], [{ [step]: "sm", [step + desk]: "xl" }], [{ ...theirs, ...at(steps.md!) }]] as [LookValues][])("%j", async below => {
      const f = await setup("column", below, { cards: choice }), v = await f.visit();
      expect.soft(f.drawn()).toBe(drawnAs(line));
      const { values } = (await f.call("POST", "looks/plan", { scope: "funnel", targetId: FUNNEL, role: "column" })).body;
      expect.soft(values, "the panel").toEqual(line);
      v.type(blur + desk, 40);
      await f.saved(v);
      expect.soft(f.drawn(), "a computer number of the funnel").toBe(drawnAs(line, { ...line, [blur]: 40 }));
      const again = await f.visit();
      again.reset(blur + desk);
      expect.soft(await f.saved(again)).toEqual({});
      expect.soft(f.drawn()).toBe(drawnAs(line));
    });
  });
  it("point 2: a number typed for every width stays on every width, and its Reset gives Cards back", async () => {
    const f = await setup("column", { [step]: "sm", [step + desk]: "xl" }, { cards: "lg" });
    let v = await f.visit();
    v.type(blur, 35);
    await f.saved(v);
    expect.soft(f.drawn()).toBe(drawnAs({ ...steps.lg, [blur]: 35 }));
    v = await f.visit();
    v.reset(blur);
    expect.soft(await f.saved(v)).toEqual({});
    expect(f.drawn()).toBe(drawnAs(steps.lg!));
  });
  it("point 2: the theme's phone values too", () => {
    const saved = { column: { ...at(theirs, "@phone"), [step + desk]: "xl", "box.border.width@phone": 2 } } as Looks;
    const merged = mergeThemeLooks(saved, funnelLooksWithOldFields(undefined, saved, { card_defaults: { shadow: "lg" } }, null));
    expect(merged.column).toEqual({ ...steps.lg, "box.border.width@phone": 2 });
  });

  it.each([[{}], [{ [step]: "sm" }], [theirs], [{ [blur]: 13 }], [{ [step + desk]: "xl" }], [at(theirs)]] as [LookValues][])("point 3: Cards None and one typed number draw no shadow until a whole one is chosen, theme %j", async below => {
    const f = await setup("column", below, { cards: "none" }), v = await f.visit();
    v.type(blur, 35);
    await f.saved(v);
    expect.soft(f.drawn()).toBe(drawnAs({ ...off, [blur]: 35 }));
    const next = await f.visit();
    next.press(cards, "Large");
    await f.saved(next);
    expect.soft(f.drawn()).toBe(drawnAs(steps.lg!));
    const last = await f.visit();
    last.resetAll();
    expect.soft([await f.saved(last), f.stored().card_defaults]).toEqual([{}, { shadow: "none" }]);
  });

  describe.each([[{}, "none | none"], [theirs, drawnAs(theirs)]] as [LookValues, string][])("point 4: Reset of a number that Cards supplies, theme %j", (below, start) => {
    it.each([[{ [blur]: 40 }], [{ [blur]: 40, [colour]: "#345678" }], [{ [blur + desk]: 40 }], [{ [blur]: 40, [y + desk]: 3 }]] as [LookValues][])("beside %j", async funnel => {
      const f = await setup("column", below, { cards: "lg", funnel }), v = await f.visit();
      v.reset(x);
      expect.soft(await f.saved(v)).toEqual({});
      expect.soft(f.stored().card_defaults?.shadow).toBeUndefined();
      expect.soft(f.drawn()).toBe(start);
    });
    it("a whole computer shadow of the funnel stays", async () => {
      const f = await setup("column", below, { cards: "lg", funnel: { [blur]: 40, ...at(steps.md!) } }), v = await f.visit();
      v.reset(x);
      expect(await f.saved(v)).toEqual(at(steps.md!));
    });
    it("a number typed after that Reset is stored", async () => {
      const f = await setup("column", below, { cards: "lg", funnel: { [blur]: 40 } }), v = await f.visit();
      v.type(blur, 41);
      v.reset(x);
      v.type(blur, 42);
      expect(await f.saved(v)).toEqual({ [blur]: 42 });
    });
  });
  it("point 4: over the theme's step, Reset of the typed number gives Cards back whole", async () => {
    const f = await setup("column", { [step]: "sm" }, { cards: "xl" });
    let v = await f.visit();
    v.type(blur, 35);
    await f.saved(v);
    v = await f.visit();
    v.reset(blur);
    expect.soft(await f.saved(v)).toEqual({});
    expect.soft(f.drawn()).toBe(drawnAs(steps.xl!));
  });

  it.each([[{}], [{ [step]: "xl" }], [theirs], [{ [blur]: 13 }]] as [LookValues][])("point 5: with the funnel's own step the panel lists nothing of Cards, theme %j", async below => {
    const f = await setup("column", below, { cards: "lg", funnel: { [step]: "sm" } });
    expect.soft(f.drawn()).toBe(drawnAs(steps.sm!));
    const { values, notes } = (await f.call("POST", "looks/plan", { scope: "funnel", targetId: FUNNEL, role: "column" })).body;
    // The theme's own numbers are listed under a funnel's step as before (dyn-look-p01-exclusive-levels).
    expect.soft(values).toEqual({ ...below, [step]: "sm" });
    expect.soft(notes).toBeUndefined();
    const v = await f.visit();
    expect.soft(v.box(step)).toBe("sm");
    expect.soft(keys.map(k => v.box(k))).toEqual(keys.map(k => String(below[k] ?? "")));
    for (const key of keys) v.reset(key);
    await v.save();
    expect.soft(f.stored()).toMatchObject({ card_defaults: { shadow: "lg" }, looks: { column: { [step]: "sm" } } });
    expect.soft(f.drawn()).toBe(drawnAs(steps.sm!));
  });
  it("a page without a look keeps what it has", () => {
    for (const shadow of ["lg", "none"]) for (const saved of [undefined, {}, { column: { "box.border.width": 2 } }] as (Looks | undefined)[]) {
      expect(funnelLooksWithOldFields(undefined, saved, { card_defaults: { shadow } }, null)).toBeUndefined();
    }
  });
});

// Review of 6fe530d15, M1: what was typed or pressed in this visit and never saved is taken back, and nothing else goes with it.
describe("taken back in the same visit: everything is as it was stored before", () => {
  const cards = "part-defaults/cards/shadow", theirs = five(1, 2, 13, 0, "#224466");
  const CARDS = { shadow: "lg" };
  type F = Awaited<ReturnType<typeof setup>>;
  const now = (f: F) => ({ look: f.record(), cards: f.stored().card_defaults, drawn: f.drawn() });
  const themes: [string, LookValues][] = [["no theme shadow", {}], ["the theme's step", { [step]: "sm" }], ["the theme's numbers", theirs], ["the theme's computer step", { [step + desk]: "xl" }]];
  const records: [string, LookValues][] = [["nothing", {}], ["blur 40", { [blur]: 40 }], ["blur 40 on a computer", { [blur + desk]: 40 }], ["five with the mark", { ...steps.md, [blur]: 40, ...own }], ["its own step", { [step]: "xl" }]];
  /** Each gesture and how it is taken back. */
  const gestures: [string, (v: Visit) => void, (v: Visit, shown: string[]) => void][] = [
    ["x typed, Reset", v => v.type(x, 7), v => v.reset(x)],
    ["x typed, the box emptied", v => v.type(x, 7), v => v.type(x, "")],
    ["blur typed twice, Reset", v => { v.type(blur, 35); v.type(blur, 36); }, v => v.reset(blur)],
    ["x typed for a computer, Reset", v => v.type(x + desk, 7), v => v.reset(x + desk)],
    ["the chip Small, Reset of each number it changed", v => v.press(cards, "Small"), (v, shown) => { for (const key of keys) if (v.box(key) !== shown[keys.indexOf(key) + 1]) v.reset(key); }],
    ["the chip None, then x, Reset of each number it changed", v => { v.press(cards, "None"); v.type(x, 7); }, (v, shown) => { for (const key of keys) if (v.box(key) !== shown[keys.indexOf(key) + 1]) v.reset(key); }],
  ];
  describe.each(themes)("Cards Large over %s", (_, below) => {
    describe.each(records)("stored: %s", (_name, funnel) => {
      it.each(gestures)("%s", async (_say, act, back) => {
        const f = await setup("column", below, { cards: "lg", funnel: Object.keys(funnel).length ? funnel : undefined }), start = now(f);
        const v = await f.visit(), shown = [step, ...keys].map(key => v.box(key));
        act(v);
        back(v, shown);
        expect.soft([step, ...keys].map(key => v.box(key)), "the panel before Save").toEqual(shown);
        await v.save();
        expect.soft(now(f), "stored and drawn").toEqual(start);
        expect.soft(now(f).cards).toEqual(CARDS);
        const again = await f.visit();
        expect.soft([step, ...keys].map(key => again.box(key)), "a new visit").toEqual(shown);
      });
    });
  });
  it("a number typed beside it stays", async () => {
    const f = await setup("column", {}, { cards: "lg", funnel: { [blur]: 40 } }), v = await f.visit();
    v.type(x, 7);
    v.type(y, 9);
    v.reset(x);
    expect(await f.saved(v)).toEqual({ [blur]: 40, [y]: 9 });
    expect([f.stored().card_defaults, f.drawn()]).toEqual([CARDS, `${picture({ ...steps.lg, [blur]: 40, [y]: 9 })} | ${picture({ ...steps.lg, [blur]: 40, [y]: 9 })}`]);
  });
  it.each(themes)("a stored number changed and taken back is the stored one; a stored one that is Reset leaves Cards alone, over %s", async (_, below) => {
    const f = await setup("column", below, { cards: "lg", funnel: { [blur]: 40 } }), start = now(f);
    let v = await f.visit();
    v.type(blur, 50);
    v.reset(blur);
    expect.soft(v.box(blur)).toBe("40");
    await v.save();
    expect.soft(now(f)).toEqual(start);
    v = await f.visit();
    v.reset(blur);
    v.reset(blur); // a second press before Save
    expect.soft(await f.saved(v)).toEqual({});
    expect.soft(now(f)).toEqual(now(await setup("column", below, { cards: "lg" })));
  });
  it("another step chosen and taken back is the stored shadow", async () => {
    for (const funnel of [{ [step]: "xl" }, { ...steps.md, ...own }] as LookValues[]) {
      const f = await setup("info_card", { [step]: "sm" }, { funnel }), start = now(f), v = await f.visit();
      v.type(step, "lg");
      v.reset(step);
      await v.save();
      expect.soft(now(f)).toEqual(start);
    }
  });

  describe.each([["no theme shadow", {}], ["the theme's step", { [step]: "sm" }]] as [string, LookValues][])("over %s", (_, below) => {
    it.each(gestures)("Reset while the save of it runs: %s", async (_say, act, back) => {
      const f = await setup("column", below, { cards: "lg" }), start = now(f), v = await f.visit(), shown = [step, ...keys].map(key => v.box(key));
      act(v);
      v.saveButton.fire("click");
      back(v, shown);
      await v.settle();
      expect.soft(v.saveButton.disabled, "Save is free for the rest").toBe(false);
      await v.save();
      expect.soft(now(f)).toEqual(start);
    });
    it.each(gestures)("Reset after a lost answer: %s", async (_say, act, back) => {
      const f = await setup("column", below, { cards: "lg" }), start = now(f), v = await f.visit(), shown = [step, ...keys].map(key => v.box(key));
      act(v);
      v.net.loseAnswer = true;
      expect.soft(await v.save()).not.toBe("Saved.");
      v.net.loseAnswer = false;
      expect.soft(f.record(), "it was stored all the same").not.toEqual({});
      expect.soft(v.saveButton.disabled).toBe(false);
      back(v, shown);
      await v.save();
      expect.soft(now(f)).toEqual(start);
    });
  });
  it("a press while a save runs is stored whole after it", async () => {
    const f = await setup("column", { [step]: "sm" }, { cards: "lg" }), v = await f.visit();
    v.type(x, 7);
    v.saveButton.fire("click");
    v.press(cards, "Small");
    await v.settle();
    expect(await f.saved(v)).toEqual({ ...steps.sm, ...own });
    expect(now(f)).toMatchObject({ cards: CARDS, drawn: `${picture(steps.sm!)} | ${picture(steps.sm!)}` });
  });
  it.each([[{}], [{ [step]: "lg" }]] as [LookValues][])("a pop-up shadow in its old field: a number typed and taken back draws and shows as before, theme %j", async below => {
    const f = await setup("popup", below, { popups: "soft" }), v = await f.visit(), start = [f.stored(), f.drawn()], shown = [step, ...keys].map(key => v.box(key));
    v.type(blur, 35);
    v.reset(blur);
    expect.soft([step, ...keys].map(key => v.box(key))).toEqual(shown);
    expect(await v.save()).toBe("Saved.");
    expect.soft([f.stored(), f.drawn()]).toEqual(start);
    const again = await f.visit();
    expect.soft([step, ...keys].map(key => again.box(key)), JSON.stringify(f.stored())).toEqual(shown);
  });
  it("Reset of a number that a partly refused save has stored takes it away", async () => {
    const f = await setup("column", {}, { cards: "lg", funnel: { [blur]: 40 } }), start = now(f), v = await f.visit();
    v.type(x, 7);
    v.type("box.border.width", 99);
    expect(await v.save()).toMatch(/^Not saved: Border width .*Your other changes are saved\.$/);
    expect(f.record()).toEqual({ [blur]: 40, [x]: 7 });
    v.reset(x);
    v.type("box.border.width", "");
    await v.save();
    expect(now(f)).toEqual(start);
  });
  it("the older rule stays: Reset of Cards' own number, with its sentence in the row, removes the Cards setting", async () => {
    const f = await setup("column", { [step]: "sm" }, { cards: "lg" }), v = await f.visit();
    v.reset(x);
    await v.save();
    expect(now(f)).toEqual({ look: {}, cards: undefined, drawn: `${picture(steps.sm!)} | ${picture(steps.sm!)}` });
  });
});

// Second reading of the same review (cff388b49), M2: after the Reset of Cards' own number the panel still knows what is stored.
describe("Reset of Cards' number beside a shadow of the funnel's own for computers", () => {
  const themes: [string, LookValues][] = [["no theme shadow", {}], ["the theme's step", { [step]: "sm" }], ["the theme's numbers", five(1, 2, 13, 0, "#224466")]];
  const computers: [string, LookValues][] = [["a step", { [step + desk]: "xl" }], ["five with the mark", at({ ...steps.md, [blur]: 40, ...own })], ["five numbers", at({ ...steps.md, [blur]: 40 })], ["one number", { [blur + desk]: 40 }]];
  const all = (v: Visit) => { for (const key of [step, ...keys]) v.reset(key + desk); };
  type F = Awaited<ReturnType<typeof setup>>;
  const now = (f: F) => ({ look: f.record(), cards: f.stored().card_defaults, drawn: f.drawn() });
  const boxes = (v: Visit) => ["", desk].flatMap(end => [step, ...keys].map(key => v.box(key + end)));
  describe.each(themes)("over %s", (_, below) => {
    const bare = () => setup("column", below);
    it.each(computers.flatMap(([say, look]) => ([["x first", true], ["the computer first", false]] as const).map(([order, first]) => ({ say, look, order, first }))))("$say, $order: all gone", async ({ look, first }) => {
      const f = await setup("column", below, { cards: "lg", funnel: look }), v = await f.visit(), empty = await bare();
      if (first) { v.reset(x); all(v); } else { all(v); v.reset(x); }
      expect.soft(await v.save()).toBe("Saved.");
      expect.soft(now(f)).toEqual(now(empty));
      expect.soft(boxes(await f.visit())).toEqual(boxes(await empty.visit()));
    });
    it.each(computers.slice(0, 3))("%s: a computer number changed after it and taken back is the stored shadow", async (_say, look) => {
      const f = await setup("column", below, { cards: "lg", funnel: look }), v = await f.visit(), only = await setup("column", below, { funnel: look });
      v.reset(x);
      v.type(blur + desk, 50);
      v.reset(blur + desk);
      await v.save();
      expect.soft(now(f)).toEqual(now(only));
    });
    it.each([["x typed", (v: Visit) => v.type(x, 8)], ["the chip Small", (v: Visit) => v.press("part-defaults/cards/shadow", "Small")]] as const)("Reset x, then %s and taken back: Cards is gone, as pressed", async (_say, act) => {
      const f = await setup("column", below, { cards: "lg", funnel: { [blur]: 40 } }), v = await f.visit();
      v.reset(x);
      act(v);
      for (const key of keys) v.reset(key);
      await v.save();
      expect.soft(now(f)).toEqual(now(await bare()));
    });
  });
  it("Reset x, then another number in that box: Cards is gone and the number is stored", async () => {
    const f = await setup("column", {}, { cards: "lg", funnel: { [blur]: 40 } }), v = await f.visit();
    v.reset(x);
    v.type(x, 8);
    await v.save();
    expect(now(f)).toMatchObject({ look: { [x]: 8 }, cards: undefined });
  });
});
