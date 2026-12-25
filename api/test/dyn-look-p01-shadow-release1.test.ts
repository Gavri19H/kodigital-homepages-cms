// P01 (S0 rows 3808 and 3831, 24 Dec): the panel's shadow draws what release 1 draws. The pictures in the fixture were recorded on
// adc461aa by the same clicks (24 Dec, 11:16Z): one press, and every ordered pair of presses, over each theme; then a new visit with
// Reset of the last field, then a new visit with every Reset. Release 1 leaves nothing stored after that in any of the 1,196.
import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { lookPanelScript } from "../src/admin/leadgen/look-panel/panel";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { lookCss, mergeThemeLooks } from "../src/public/leadgen/look/css";
import recorded from "./fixtures/dyn-look/shadow-release1.json";
import recordedStored from "./fixtures/dyn-look/shadow-release1-stored.json";
import type { LookValues } from "../src/public/leadgen/look/shape";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { fakeDocument, one, walk, type FakeNode } from "./helpers/dyn-look-s6-dom";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

const script = lookPanelScript();
const step = "box.shadow.step", desk = "@desktop";
const [x, y, blur, spread, colour] = ["box.shadow.x", "box.shadow.y", "box.shadow.blur", "box.shadow.spread", "box.shadow.colour"] as const;
const keys = [x, y, blur, spread, colour];
const hex = (v: string) => /^rgba?\(/.test(v)
  ? "#" + v.match(/[\d.]+/g)!.map((n, i) => Math.round(i === 3 ? Number(n) * 255 : Number(n)).toString(16).padStart(2, "0")).join("").toUpperCase() : v;
/** The design's own steps, read here so this file also runs on release 1. */
const steps: Record<string, LookValues> = Object.fromEntries(Object.entries(defaultFunnelDesign.shadow as Record<string, string>).flatMap(([name, text]) => {
  const m = /^(\S+) (\S+) (\S+)(?: (\d\S*))? (rgba?\([^)]*\)|#\w+)/.exec(text);
  return m ? [[name, { [x]: parseFloat(m[1]!), [y]: parseFloat(m[2]!), [blur]: parseFloat(m[3]!), [spread]: parseFloat(m[4] ?? "0"), [colour]: hex(m[5]!) }]] : [];
}));
const five = { [x]: 0, [y]: 1, [blur]: 3, [spread]: 0, [colour]: "#1B3A5C0F" };
const four = { [x + desk]: 11, [y + desk]: 12, [blur + desk]: 13, [spread + desk]: 0 };
const full = { ...four, [colour + desk]: "#112233" };
const none = { [x]: 0, [y]: 0, [blur]: 0, [spread]: 0, [colour]: "#00000000" };
const picks = { [step]: "lg", None: null, [x]: 7, [y]: 9, [blur]: 35, [spread]: 4, [colour]: "#345678" };
type PickName = keyof typeof picks;
type Page = "themes" | "editor";

async function setup(page: Page, base: LookValues, desktop: LookValues) {
  const db = seed(), { kv, store } = makeKvStub();
  onTestFinished(() => db.close());
  Object.assign(kv, { list: async () => ({ keys: [], list_complete: true }) });
  const theme = {
    id: "sample", name: "Sample",
    roles: { brand_primary: "#357", accent: "#568", page_bg: "#eee", card: "#fff", text: "#222", success: "#070", error: "#900" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    looks: { info_card: page === "themes" ? { ...base, ...desktop } : base },
  };
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: theme }));
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({
    theme_id: theme.id, ...(page === "editor" && { looks: { info_card: desktop } }),
  }), FUNNEL);
  await markNewerEngine(db, FUNNEL);
  const looks = async () => (await getThemeRecord(kv, theme.id))!.looks?.info_card ?? {};
  const storedFunnelTheme = () => JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?")
    .get(FUNNEL) as { theme_json: string }).theme_json);
  const own = async (): Promise<LookValues> => page === "themes" ? looks() : storedFunnelTheme().looks?.info_card ?? {};
  const below = page === "themes" ? {} : base;
  const bindings = { ...env(db), CACHE: kv };
  async function bootPanel() {
    const document = fakeDocument(), root = document.createElement("section");
    Object.assign(document, { querySelector: () => root });
    const inspector = { populate(_entry: string, _record: object) {}, openView() {}, funnelContext: async () => ({ public_id: FUNNEL }) };
    const window = { __LG_INSPECTOR__: inspector, ...(page === "themes" && { __LG_THEME_FUNNELS__: [FUNNEL] }) };
    const pending: Promise<Response>[] = [];
    const fetch = (url: string, init: RequestInit) => {
      const request = Promise.resolve(admin.request("http://localhost" + url, init, bindings));
      pending.push(request);
      return request;
    };
    async function settle() {
      do {
        await Promise.all(pending.splice(0));
        await new Promise<void>(resolve => setImmediate(resolve));
      } while (pending.length);
    }
    runInNewContext(script, { window, document, fetch, console });
    inspector.populate("part-defaults", theme);
    await settle();
    return { root, settle };
  }
  async function openKind() {
    const p = await bootPanel();
    one(p.root, "data-look-kind-toggle", "info_card").fire("click");
    await p.settle();
    const card = one(p.root, "data-look-kind", "info_card");
    async function save() {
      const button = one(card, "data-look-save");
      if (!button.disabled) {
        button.fire("click");
        await p.settle();
        expect(one(card, "data-look-status").textContent).toBe("Saved.");
      }
      if (page === "editor") expect(await looks()).toEqual(base);
      return own();
    }
    return { card, save };
  }
  return { openKind, own, below };
}

function edit(card: FakeNode, name: PickName, reset = false, desktop = false) {
  if (name === "None" && !reset) {
    one(one(card, "data-look-preset", "part-card/style/shadow"), "data-look-chip", "None").fire("click");
    return;
  }
  const row = one(card, "data-look-key", name === "None" ? blur : name);
  const twin = one(row, "data-look-desktop");
  if (desktop) twin.fire("click");
  if (reset) {
    const button = one(row, "data-look-reset");
    expect(button.hidden).toBe(false);
    button.fire("click");
  } else {
    const input = walk(row).find(n => n.tagName === (name === step ? "SELECT" : "INPUT"))!;
    input.value = String(picks[name]);
    input.fire("change");
  }
  if (desktop) twin.fire("click");
}

function drawn(below: LookValues, own: LookValues) {
  const merged = mergeThemeLooks({ info_card: below }, { info_card: own });
  const css = lookCss(".page", merged, { desktopMin: "800px" });
  function shadow(block: string): LookValues | undefined {
    const text = /box-shadow:([^!]+)/.exec(block)?.[1];
    if (!text) return;
    const token = /^var\(--lg-shadow-(\w+)\)$/.exec(text)?.[1];
    if (token) return steps[token]!;
    const parts = text.split(" ");
    return Object.fromEntries(keys.map((k, i) => [k, k === colour ? parts[i]! : parseFloat(parts[i]!)]));
  }
  const [base, override] = css.split("@container");
  const phone = shadow(base!);
  return { phone, desktop: shadow(override ?? "") ?? phone };
}

/** Themes a person can have: made in today's editor, or in release 1's, which stored a step and one computer number. */
const lower: Record<string, LookValues> = {
  nothing: {}, "step Small": { [step]: "sm" }, "five numbers": five,
  "five numbers, computer blur": { ...five, [blur + desk]: 35 },
  "five numbers, computer up-down": { ...five, [x]: 1, [y]: 2, [y + desk]: 12 },
  "release 1: step, computer up-down": { [step]: "sm", [y + desk]: 12 },
  "release 1: step, computer blur": { [step]: "sm", [blur + desk]: 35 },
};
const names = [step, ...keys] as PickName[];
const say = (list: [PickName, boolean][]) => list.map(([n, d]) => (d ? "computer " : "") + String(n).replace("box.shadow.", "")).join(", ");

function resetEverything(card: FakeNode, computerFirst: boolean) {
  for (const computer of [computerFirst, !computerFirst]) for (const name of names) {
    const row = one(card, "data-look-key", name), twin = one(row, "data-look-desktop");
    if (computer) twin.fire("click");
    const button = one(row, "data-look-reset");
    if (!button.hidden) button.fire("click");
    if (computer) twin.fire("click");
  }
}


type Press = [PickName, boolean];
const text = (d: LookValues | undefined) => d ? keys.map(k => d[k] ?? "-").join(" ") : "none";
const picture = (d: { phone?: LookValues; desktop?: LookValues }) => text(d.phone) + " | " + text(d.desktop);
const press = (word: string): Press => {
  const desktop = word.startsWith("computer "), name = word.replace("computer ", "");
  return [(name === "None" ? name : "box.shadow." + name) as PickName, desktop];
};

// S0 row 4143 (24 Dec, 'MARK') changes what the editor draws over a theme's shadow step, on purpose: a funnel's own numbers count.
// For those pages only, the pictures are worked out here from that rule; every other one is release 1's as recorded.
const overStep = (page: string, below: LookValues) => page === "editor" && !!(below[step] ?? below[step + desk]);
const lineOf = (from: LookValues, end: string) => Object.fromEntries(keys.flatMap(k => from[k + end] === undefined ? [] : [[k, from[k + end]!]])) as LookValues;
const put = (line: LookValues, end: string) => Object.fromEntries(Object.entries(line).map(([k, v]) => [k + end, v])) as LookValues;
const without = (from: LookValues, end: string) => Object.fromEntries(Object.entries(from).filter(([k]) => k.includes(desk) !== !!end)) as LookValues;
const real = (from: LookValues, end: string) => steps[String(from[step + end])];
/** The shadow at one width when the funnel stores nothing for that width. */
function lent(below: LookValues, own: LookValues, end: string): LookValues {
  if (real(below, end) || !end) return real(below, end) ?? {};
  return { ...(own[step] === "own" ? lineOf(own, "") : real(own, "") ?? lent(below, own, "")), ...lineOf(below, end) };
}
function pressed(below: LookValues, own: LookValues, [name, desktop]: Press): LookValues {
  const end = desktop && name !== "None" ? desk : "", typed = name === "None" ? none : { [name]: picks[name] } as LookValues;
  const rest = own[step + end] === "own" ? without(own, end) : own;
  if (name === step) return { ...rest, ...put(typed, end) };
  // A step below reaches this width: the numbers are stored whole. Else a number is stored as it is typed.
  // Row 4344: stored with the others of the card's own shadow, when a step below reaches computers only.
  if (!real(below, end) && !real(below, "")) return { ...own, ...put({ ...inEffect(below, own, end), ...lineOf(own, end), ...typed }, end) };
  return { ...without(own, end), ...put({ ...(real(own, end) ?? lent(below, own, end)), ...lineOf(own, end), ...typed, [step]: "own" }, end) };
}
function takenBack(below: LookValues, own: LookValues, [field, desktop]: Press): LookValues {
  const end = desktop && field !== "None" ? desk : "", name = field === "None" ? blur : field;
  const { [name + end]: _gone, ...rest } = own;
  if (name !== step && own[step + end] !== "own" && whole(lineOf(own, end))) return ruled(below, own, [[field, desktop]], true).own; // no mark, row 4344
  if (name === step || own[step + end] !== "own") return rest;
  const from = lent(below, own, end), line = { ...lineOf(own, end), [name]: from[name]! };
  return keys.every(k => line[k] === from[k]) ? without(own, end) : { ...own, ...put(line, end) };
}
/** Row 4344 over a step below: a computer number that lay on this level's whole shadow gets the others of the shadow in effect when that goes. */
function takenBackWhole(below: LookValues, own: LookValues, press: Press): LookValues {
  const left = takenBack(below, own, press), line = lineOf(left, desk);
  if (!Object.keys(line).length || whole(line) || left[step + desk] || whole(lineAt(left, "")) || !whole(lineAt(own, ""))) return left;
  return { ...left, ...put({ ...inEffect(below, left, desk), ...line }, desk) };
}
const paint = (below: LookValues, own: LookValues) => picture(drawn(below, own));

// S0 row 4344 (corners, fcd11b15f): ONE typed number moves the shadow that is there. Release 1 drew it alone, as a hard dark bar: that was the
// fault. The save takes the numbers nobody typed from the shadow in effect, over none from the card's own (Medium); Reset brings back
// what was. Only a list of presses with such a number is worked out here from the ruling; every other picture stays as recorded.
const whole = (line: LookValues) => keys.every(k => line[k] !== undefined);
const ends = ["", desk];
/** Every width's shadow without what this level stores for that width. */
const inEffect = (below: LookValues, own: LookValues, end: string): LookValues => ({
  ...steps["md"], ...(real(below, "") ?? lineOf(below, "")), ...(end && (real(own, "") ?? lineOf(own, ""))), ...(end && (real(below, end) ?? lineOf(below, end))),
});
const lineAt = (own: LookValues, end: string) => real(own, end) ?? lineOf(own, end);
/** One save: the presses (or one Reset), then each width whose numbers would stand alone gets the others of the shadow in effect.
 *  `moved` says whether the ruling had a part in it. A step and a number of one width stay as release 1 has them: the step is drawn. */
function ruled(below: LookValues, before: LookValues, list: Press[], back = false, again = false): { own: LookValues; moved: boolean } {
  let own = { ...before }, moved = false;
  // The number that is there, typed again, is no change on the funnel page: nothing is saved. The Themes page saves it (`again`).
  if (!back && !again && list.every(([name, desktop]) => name !== "None" && before[name + (desktop ? desk : "")] === picks[name])) return { own, moved };
  for (const [field, desktop] of list) {
    const end = desktop && field !== "None" ? desk : "", name = back && field === "None" ? blur : field;
    if (!back) { own = { ...own, ...put(name === "None" ? none : { [name]: picks[name] } as LookValues, end) }; continue; }
    const { [name + end]: _gone, ...rest } = own, line = lineOf(own, end), from = inEffect(below, own, end);
    // Numbers for computers that nobody typed came from this step: they go with it, and the typed one moves the shadow then in effect.
    const lent = name === step && !end ? steps[String(own[step])] : undefined;
    own = lent ? Object.fromEntries(Object.entries(rest).filter(([k, v]) => !k.endsWith(desk) || lent[k.replace(desk, "") as typeof x] !== v)) as LookValues : rest;
    if (name === step || !whole(line) || real(own, end)) continue;
    const next = { ...line, [name]: from[name]! };
    own = { ...without(own, end), ...(keys.some(k => next[k] !== from[k]) && put(next, end)) };
    moved = true;
  }
  const touched = (end: string) => list.some(([name, desktop]) => name !== step && (desktop && name !== "None" ? desk : "") === end);
  for (const end of ["", desk]) {
    const line = lineOf(own, end), left = !!end && whole(lineAt(before, "")) && !whole(lineAt(own, ""));
    if (!Object.keys(line).length || whole(line) || real(own, end) || end && whole(lineOf(own, "")) && !real(own, "") || !touched(end) && !left) continue;
    own = { ...own, ...put({ ...inEffect(below, own, end), ...line }, end) };
    moved = true;
  }
  return { own, moved };
}
/** The pictures of a list of presses and of the Reset of its last one: from the ruling where it has a part, else as recorded. */
function wanted(below: LookValues, before: LookValues, list: Press[], after: string, back: string, again = false) {
  const held = ruled(below, before, list, false, again), taken = ruled(below, held.own, [list.at(-1)!], true);
  return [held.moved ? paint(below, held.own) : after, held.moved || taken.moved ? paint(below, taken.own) : back];
}
/** Two shadows without any ink are one picture. */
const seen = (picture: string) => picture.replace(/[^|]*#[0-9a-fA-F]{6}00(?= |$)/g, m => (m.startsWith(" ") ? " " : "") + "no ink");

for (const [page, themes] of Object.entries(recorded)) for (const [label, { start, presses }] of Object.entries(themes)) {
  describe(`${page}, theme with ${label}`, () => {
    it.each(Object.entries(presses).map(([say, [after, back]]) => ({ say, after, back })))("$say", async ({ say, after, back }) => {
      const f = await setup(page as Page, lower[label]!, {}), list = say.split(", ").map(press);
      if (overStep(page, lower[label]!)) {
        const held = list.reduce((own, one) => pressed(lower[label]!, own, one), {} as LookValues);
        [after, back] = [paint(lower[label]!, held), paint(lower[label]!, takenBackWhole(lower[label]!, held, list.at(-1)!))];
      } else [after, back] = wanted(page === "themes" ? {} : lower[label]!, {}, list, after!, back!) as [string, string];
      expect(picture(drawn(f.below, await f.own()))).toBe(start);
      let p = await f.openKind();
      for (const [name, desktop] of list) edit(p.card, name, false, desktop);
      expect.soft(seen(picture(drawn(f.below, await p.save()))), "while the change holds").toBe(seen(after));
      p = await f.openKind();
      const [name, desktop] = list.at(-1)!;
      edit(p.card, name, true, desktop);
      expect.soft(seen(picture(drawn(f.below, await p.save()))), "the last field Reset").toBe(seen(back));
      p = await f.openKind();
      resetEverything(p.card, true);
      const left = await p.save();
      expect.soft(seen(picture(drawn(f.below, left))), "every field Reset").toBe(seen(start));
      expect(left).toEqual({});
    });
  });
}

// The same clicks over values the edited level already holds (recorded 24 Dec, 11:37Z): one press, the same press again in a
// new visit, Reset of that field, every Reset. This replaces dyn-look-p01-shadow-lean, whose starting states these are.
const storedValues: Record<string, LookValues> = {
  "one computer number": { [blur + desk]: 35 }, "four computer numbers": four, "five computer numbers": full, "step Small": { [step]: "sm" },
};
const storedThemes: Record<string, LookValues> = {
  "nothing": {}, "step Small": { [step]: "sm" }, "step Large": { [step]: "lg" }, "five numbers": lower["five numbers"]!, "five computer numbers": full,
  "computer step Small": { [step + desk]: "sm" },
};
for (const [page, themes] of Object.entries(recordedStored)) for (const [label, levels] of Object.entries(themes)) for (const [stored, { start, presses }] of Object.entries(levels)) {
  describe(`${page}, theme with ${label}, stored: ${stored}`, () => {
    it.each(Object.entries(presses).map(([say, [after, back]]) => ({ say, after, back })))("$say", async ({ say, after, back }) => {
      const f = await setup(page as Page, storedThemes[label]!, storedValues[stored]!), [name, desktop] = press(say);
      if (overStep(page, storedThemes[label]!)) {
        const held = pressed(storedThemes[label]!, storedValues[stored]!, press(say));
        [after, back] = [paint(storedThemes[label]!, held), paint(storedThemes[label]!, takenBackWhole(storedThemes[label]!, held, press(say)))];
      } else if (page === "editor") [after, back] = wanted(storedThemes[label]!, storedValues[stored]!, [press(say)], after!, back!) as [string, string];
      else [after, back] = wanted({}, { ...storedThemes[label]!, ...storedValues[stored]! }, [press(say)], after!, back!, true) as [string, string];
      expect(picture(drawn(f.below, await f.own()))).toBe(start);
      for (const visit of ["the first press", "the same press again"]) {
        const p = await f.openKind();
        edit(p.card, name, false, desktop);
        expect.soft(seen(picture(drawn(f.below, await p.save()))), visit).toBe(seen(after));
      }
      let p = await f.openKind();
      edit(p.card, name, true, desktop);
      expect.soft(seen(picture(drawn(f.below, await p.save()))), "that field Reset").toBe(seen(back));
      p = await f.openKind();
      resetEverything(p.card, true);
      expect(await p.save(), "every field Reset").toEqual({});
    });
  });
}
