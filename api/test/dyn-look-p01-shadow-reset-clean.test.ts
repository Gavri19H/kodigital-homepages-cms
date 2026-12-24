// P01 (P10's point 9, S0 row 3618): after Reset a funnel is as empty as before the edits, so its computer line follows
// the theme again. Release 1 (adc461aa) does this in every case here (run 24 Dec 09:42Z). Clicked, saved and drawn.
import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { lookPanelScript } from "../src/admin/leadgen/look-panel/panel";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { lookCss, mergeThemeLooks } from "../src/public/leadgen/look/css";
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
const single: [PickName, boolean][] = [[step, false], [colour, false], [blur, false], [y, false], [y, true], [colour, true]];
const several: [PickName, boolean][][] = [
  [[step, false], [y, false]], [[step, false], [y, true]], [[y, true], [step, false]], [[y, false], [y, true]],
  [[colour, false], [colour, true]], [["None", false], [blur, false]],
];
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

describe.each(Object.keys(lower))("theme with %s", label => {
  const base = lower[label]!;
  it.each(single.flatMap(one => [false, true].map(visit => ({ say: say([one]), one, visit }))))(
    "$say, Save, its own Reset (new visit: $visit): the funnel is empty again", async ({ one: [name, computer], visit }) => {
      const f = await setup("editor", base, {}), start = drawn(f.below, {});
      let p = await f.openKind();
      edit(p.card, name, false, computer);
      await p.save();
      if (visit) p = await f.openKind();
      edit(p.card, name, true, computer);
      const left = await p.save();
      expect.soft(drawn(f.below, left)).toEqual(start);
      expect(left).toEqual({});
    });
  it.each([...single.map(s => [s]), ...several].flatMap(list => [true, false].map(first => ({ say: say(list), list, first }))))(
    "$say, Save, every Reset (computer first: $first): the funnel is empty again", async ({ list, first }) => {
      const f = await setup("editor", base, {}), start = drawn(f.below, {});
      const p = await f.openKind();
      for (const [name, computer] of list) edit(p.card, name, false, computer);
      await p.save();
      const q = await f.openKind();
      resetEverything(q.card, first);
      const left = await q.save();
      expect.soft(drawn(f.below, left)).toEqual(start);
      expect(left).toEqual({});
    });
});

// A theme of release 1's own editor: a step and one computer number. Measured on adc461aa and on this base, 24 Dec 10:19Z.
// Untouched, after a shared step and after Reset the funnel draws and stores what release 1 does. A shared number or colour shows
// on the phone (release 1 hid it behind the step), so the whole shared line is stored; the computer goes along in the one field
// typed, as in release 1, unless the theme has that number, and keeps its other lengths. Only its colour is the shared line's.
const release1 = ["release 1: step, computer up-down", "release 1: step, computer blur"];
it.each(release1.flatMap(label => ([step, "None", x, y, blur, spread, colour] as PickName[]).map(name => [label, name] as const)))(
  "%s: a shared %s moves the computer only in that field, and its Reset leaves nothing", async (label, name) => {
    const f = await setup("editor", lower[label]!, {}), start = drawn(f.below, {});
    const theirs = label.endsWith("blur") ? blur : y;
    const lengths = theirs === blur ? { ...none, [blur]: 35 } : { ...none, [y]: 12 };
    expect.soft(start).toEqual({ phone: steps.sm, desktop: { ...lengths, [colour]: "currentColor" } });
    const p = await f.openKind();
    edit(p.card, name);
    const saved = await p.save(), now = drawn(f.below, saved);
    if (name === step) {
      expect.soft(saved).toEqual({ [step]: "lg" });
      expect.soft(now).toEqual({ phone: steps.lg, desktop: start.desktop });
    } else if (name === "None") {
      expect.soft(saved).toEqual(none);
      expect.soft(now).toEqual({ phone: none, desktop: { ...lengths, [colour]: none[colour] } });
    } else {
      const line = { ...steps.sm, [name]: picks[name] };
      expect.soft(now.phone).toEqual(line);
      expect.soft(now.desktop).toEqual({ ...lengths, [colour]: line[colour], ...(name !== theirs && { [name]: picks[name] }) });
      expect.soft(saved[colour + desk]).toBeUndefined();
      expect.soft(saved[name + desk]).toBeUndefined();
    }
    const q = await f.openKind();
    edit(q.card, name, true);
    const left = await q.save();
    expect.soft(drawn(f.below, left)).toEqual(start);
    expect(left).toEqual({});
  });

it("a computer value that differs from the theme's stays when the shared line is reset", async () => {
  const f = await setup("editor", lower["five numbers, computer blur"]!, {});
  const p = await f.openKind();
  edit(p.card, y, false, true);
  edit(p.card, step);
  await p.save();
  const q = await f.openKind();
  edit(q.card, step, true);
  const left = await q.save();
  expect(drawn(f.below, left).desktop).toEqual({ ...five, [blur]: 35, [y]: picks[y] });
  expect(left[y + desk]).toBe(picks[y]);
  expect(Object.keys(left).filter(k => !k.endsWith(desk))).toEqual([]);
});
