// P01: only a desktop line with its own numbers keeps its picture when the phone changes.
// Run the served script through the admin router and read both widths of the visitor's CSS.
import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { lookPanelScript } from "../src/admin/leadgen/look-panel/panel";
import { shadowNumbers } from "../src/admin/leadgen/look-panel/model";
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
const steps = shadowNumbers(defaultFunnelDesign.shadow)[step]!;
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

function check(own: LookValues, picture: ReturnType<typeof drawn>) {
  for (const end of ["", desk]) {
    if (step + end in own) expect(keys.some(k => k + end in own)).toBe(false);
  }
  for (const line of [picture.phone, picture.desktop]) if (line) {
    if (line[x] || line[y]) expect(line[blur]).toBeGreaterThan(0);
    if (keys.slice(0, 4).some(k => line[k])) expect(line[colour]).toMatch(/^#/);
  }
}

const bases: [string, LookValues][] = [
  ["nothing", {}], ["Small", { [step]: "sm" }], ["Large", { [step]: "lg" }], ["five numbers", five],
  ["desktop numbers only", full], ["desktop step only", { [step + desk]: "sm" }],
];
const cases = bases.flatMap(([label, base]) => (["empty", "one", "four", "five"] as const)
  .map(line => ({ label, base, line })));

describe.each(["themes", "editor"] as const)("%s shadow", page => {
  it("Large, Save, Reset, Save keeps 6% in the desktop line", async () => {
    const f = await setup(page, five, four);
    const first = await f.openKind();
    edit(first.card, step);
    const large = await first.save();
    const next = await f.openKind();
    edit(next.card, step, true);
    const reset = await next.save();
    const kept = { ...four, [colour + desk]: five[colour] };
    expect([large, reset]).toEqual([{ [step]: "lg", ...kept }, kept]);
    for (const own of [large, reset]) expect(drawn(f.below, own).desktop).toEqual(drawn({}, { ...five, ...four }).desktop);
  });

  // Older records can have a step and just four desktop numbers. The old step is
  // the colour source when completing them, even if the phone is switching steps.
  it.each(["sm", "lg"])("four uncoloured desktop numbers over %s use the old step", async size => {
    const f = await setup(page, { [step]: size }, four);
    const p = await f.openKind();
    const action = size === "sm" ? step : "None";
    edit(p.card, action);
    const stored = await p.save();
    expect(stored[colour + desk]).toBe(steps[size]![colour]);
    const original = drawn({}, { ...steps[size], ...four });
    expect(drawn(f.below, stored).desktop).toEqual(original.desktop);
    const next = await f.openKind();
    edit(next.card, action, true);
    expect(drawn(f.below, await next.save()).desktop).toEqual(original.desktop);
  });

  it.each([false, true])("different and repeated phone edits with a visit between = %s", async visit => {
    const f = await setup(page, five, {});
    let p = await f.openKind();
    edit(p.card, blur, false, true);
    const start = drawn(f.below, await p.save());
    p = await f.openKind();
    // Read the current fields before Save as well, including the desktop switches.
    for (const name of [spread, spread, colour, step, "None"] as const) {
      edit(p.card, name);
      const shown: LookValues = {};
      for (const key of [step, ...keys]) {
        const row = one(p.card, "data-look-key", key), twin = one(row, "data-look-desktop");
        for (const end of ["", desk]) {
          const field = walk(row).find(n => n.tagName === (key === step ? "SELECT" : "INPUT"))!;
          if (field.value) shown[key + end] = key === colour || key === step ? field.value : Number(field.value);
          twin.fire("click");
        }
      }
      const picture = drawn({}, shown);
      check(shown, picture);
      expect(picture.desktop, name).toEqual(start.desktop);
      if (name === step || name === "None") expect(picture.phone).toEqual(name === step ? steps.lg : none);
      else expect(picture.phone?.[name]).toBe(picks[name]);
      if (visit) {
        expect(drawn(f.below, await p.save())).toEqual(picture);
        p = await f.openKind();
      }
    }
    edit(p.card, "None", true);
    expect(drawn(f.below, await p.save()).desktop).toEqual(start.desktop);
  });

  it.each([step, x, y, blur, spread, colour] as const)("desktop %s and Reset leave the phone alone", async name => {
    const f = await setup(page, five, four);
    const p = await f.openKind();
    edit(p.card, name, false, true);
    const own = await p.save(), picture = drawn(f.below, own);
    check(own, picture);
    expect(picture.phone).toEqual(five);
    if (name === step) expect(picture.desktop).toEqual(steps.lg);
    else expect(picture.desktop?.[name]).toBe(picks[name]);
    const next = await f.openKind();
    edit(next.card, name, true, true);
    const reset = await next.save();
    check(reset, drawn(f.below, reset));
    expect(drawn(f.below, reset).phone).toEqual(five);
  });

  describe.each(cases)("$line over $label", ({ base, line }) => {
    it.each(Object.keys(picks) as PickName[])("phone %s twice, Save, visit, Reset", async name => {
      // Only seed the open colour where it has backing. Else type the sizes and let the
      // panel supply the missing values, just as it does for one number over a step.
      const seeded = line === "four" && base === five ? four : line === "five" && !base[step + desk] ? full : undefined;
      const f = await setup(page, base, seeded ?? {});
      let p = await f.openKind();
      if (!seeded && line !== "empty") {
        const fields = line === "one" ? [blur] as const : line === "four" ? [blur, x, y, spread] as const : keys;
        for (const key of fields) edit(p.card, key, false, true);
        await p.save();
        p = await f.openKind();
      }
      let previous = await f.own();
      const start = drawn(f.below, previous);
      check(previous, start);
      if (line === "one") {
        expect(start.desktop?.[blur]).toBe(picks[blur]);
        if (base === five) expect(Object.keys(previous).filter(k => k.endsWith(desk))).toEqual([blur + desk]);
      }
      const independent = Object.keys(previous).some(k => k.endsWith(desk));
      async function verify(afterReset = false) {
        const own = await p.save(), picture = drawn(f.below, own);
        check(own, picture);
        if (independent) expect(picture.desktop).toEqual(start.desktop);
        else expect(picture.desktop).toEqual(Object.keys(base).some(k => k.endsWith(desk)) ? start.desktop : picture.phone);
        // The last shared Reset removes the duplicate desktop shadow because the theme draws it unchanged.
        if (afterReset && page === "editor" && line === "five" && base === full) {
          expect(deskKeys(own)).toEqual([]);
          return picture.phone;
        }
        for (const key of [step, ...keys].map(k => k + desk)) {
          if (!independent || key in previous) expect(own[key], key).toEqual(previous[key]);
          else if (key in own) {
            const without = { ...own };
            delete without[key];
            expect(drawn(f.below, without).desktop, key).not.toEqual(start.desktop);
          }
        }
        previous = own;
        return picture.phone;
      }
      edit(p.card, name);
      edit(p.card, name);
      const phone = await verify();
      if (name === step || name === "None") expect(phone).toEqual(name === step ? steps.lg : none);
      else expect(phone?.[name]).toBe(picks[name]);
      p = await f.openKind();
      edit(p.card, name, true);
      const reset = await verify(true);
      expect(reset).toEqual(page === "editor" ? start.phone : undefined);
    });
  });
});
// Once the last of its four sizes is reset, the computer has no shadow of its own: the colour written with it goes too.
const deskBases: [string, LookValues][] = [["five", five], ["nothing", {}], ["Small", { [step]: "sm" }], ["Large", { [step]: "lg" }]];
const typed = { one: [blur], four: [x, y, blur, spread] } as const;
const between = ["nothing", step, "None", blur, colour, "reset"] as const;
const deskKeys = (own: LookValues) => Object.keys(own).filter(k => k.endsWith(desk));
describe.each(["themes", "editor"] as const)("%s: Reset of the computer's own line", page => {
  describe.each(deskBases)("over %s", (_, base) => {
    describe.each(Object.keys(typed) as (keyof typeof typed)[])("%s typed", count => {
      describe.each(between)("then on the shared line: %s", act => {
        it.each([false, true])("visits between = %s", async visit => {
          const f = await setup(page, base, {});
          let p = await f.openKind();
          const next = async () => { if (visit) { const own = await p.save(); p = await f.openKind(); return own; } };
          for (const name of typed[count]) edit(p.card, name, false, true);
          await next();
          if (act === "reset") { edit(p.card, step); await next(); edit(p.card, step, true); }
          else if (act !== "nothing") edit(p.card, act);
          const whole = await next();
          if (whole) expect(drawn(f.below, whole).desktop?.[blur], "typed blur").toBe(picks[blur]);
          // every size number at the computer is reset, the colour isn't touched: the whole goes
          for (const name of [x, y, blur, spread]) {
            const row = one(p.card, "data-look-key", name), twin = one(row, "data-look-desktop");
            twin.fire("click");
            const button = one(row, "data-look-reset");
            if (!button.hidden) button.fire("click");
            twin.fire("click");
          }
          const own = await p.save(), picture = drawn(f.below, own);
          check(own, picture);
          expect({ left: deskKeys(own), desktop: picture.desktop }).toEqual({ left: [], desktop: picture.phone });
        });
      });
    });
  });
  it("drive: computer blur 30, shared Small, Reset shared blur, the 30 stays", async () => {
    for (const base of [{}, five]) {
      const f = await setup(page, base, {});
      let p = await f.openKind();
      edit(p.card, blur, false, true);
      const start = drawn(f.below, await p.save()).desktop;
      p = await f.openKind();
      const input = walk(one(p.card, "data-look-key", step)).find(n => n.tagName === "SELECT")!;
      input.value = "sm"; input.fire("change");
      expect(drawn(f.below, await p.save()).desktop).toEqual(start);
      p = await f.openKind();
      const button = one(one(p.card, "data-look-key", blur), "data-look-reset");
      if (!button.hidden) button.fire("click");
      const again = one(one(p.card, "data-look-key", step), "data-look-reset");
      if (!again.hidden) again.fire("click");
      expect(drawn(f.below, await p.save()).desktop).toEqual(start);
    }
  });
});

it.each([step, "None", y, colour] as const)("F1: editor %s, Save, visit, Reset keeps the theme's desktop shadow", async name => {
  for (const numbers of [{ [blur + desk]: 35 }, four]) {
    const f = await setup("editor", { ...five, ...numbers }, {});
    const start = drawn(f.below, await f.own());
    const first = await f.openKind();
    edit(first.card, name);
    const own = await first.save(), picture = drawn(f.below, own);
    const next = await f.openKind();
    edit(next.card, name, true);
    const reset = await next.save();
    const label = JSON.stringify(numbers);
    expect.soft(picture.desktop, label).toEqual(start.desktop);
    expect.soft(drawn(f.below, reset), label).toEqual(start);
    expect(picture.phone).toEqual(name === step ? steps.lg : name === "None" ? none : { ...five, [name]: picks[name] });
    for (const key of deskKeys(own)) {
      const without = { ...own };
      delete without[key];
      expect(drawn(f.below, without).desktop, key).not.toEqual(start.desktop);
    }
  }
});

it.each([{ [blur + desk]: 35 }, four])("F1: Reset a saved editor colour with only theme desktop numbers %j", async numbers => {
  const f = await setup("editor", { ...five, ...numbers }, { [colour]: picks[colour] });
  const start = drawn(f.below, await f.own());
  const p = await f.openKind();
  edit(p.card, colour, true);
  const own = await p.save();
  // The last shared Reset restores the theme at both widths without copying the discarded colour to desktop.
  expect(drawn(f.below, own)).toEqual({ phone: five, desktop: { ...start.desktop, [colour]: five[colour] } });
  expect(own).toEqual({});
});

function shadowField(card: FakeNode, key: typeof x | typeof blur | typeof step, value: number | string, desktop = false) {
  const row = one(card, "data-look-key", key), twin = one(row, "data-look-desktop");
  if (desktop) twin.fire("click");
  const input = walk(row).find(n => n.tagName === (key === step ? "SELECT" : "INPUT"))!;
  input.value = String(value);
  input.fire("change");
  if (desktop) twin.fire("click");
}

const hardEdge = { ...five, [x]: 4, [y]: 0, [blur]: 0 };
describe.each(["themes", "editor"] as const)("%s: desktop lengths", page => {
  describe.each(["typed zero", "missing"] as const)("F2: blur is %s", mode => {
    it.each(["xl", "Reset"])("shared Small, Save, visit, %s keeps the hard edge", async action => {
      const f = await setup(page, {}, mode === "missing" ? { [x + desk]: 4, [colour + desk]: five[colour] } : {});
      const first = await f.openKind();
      if (mode === "typed zero") {
        shadowField(first.card, x, 4, true);
        shadowField(first.card, blur, 0, true);
      }
      shadowField(first.card, step, "sm");
      const small = await first.save();
      const next = await f.openKind();
      if (action === "Reset") edit(next.card, step, true);
      else shadowField(next.card, step, action);
      const after = await next.save();
      expect(drawn(f.below, small)).toEqual({ phone: steps.sm, desktop: hardEdge });
      expect(drawn(f.below, after)).toEqual({ phone: action === "Reset" ? undefined : steps.xl, desktop: hardEdge });
      for (const own of [small, after]) {
        expect(own[y + desk]).toBeUndefined();
        expect(own[blur + desk]).toBe(mode === "missing" ? undefined : 0);
      }
    });
  });

  it.each([x, y, blur, spread] as const)("G1: after shared Large, Reset desktop %s keeps the other sizes and colour", async name => {
    const f = await setup(page, five, {});
    const first = await f.openKind();
    const other = name === blur ? x : blur;
    for (const key of name === blur ? [other, name] as const : [name, other] as const) edit(first.card, key, false, true);
    const start = { ...five, [other]: picks[other], [name]: picks[name] };
    expect(drawn(f.below, await first.save())).toEqual({ phone: five, desktop: start });
    const next = await f.openKind();
    edit(next.card, step);
    expect(drawn(f.below, await next.save())).toEqual({ phone: steps.lg, desktop: start });
    const last = await f.openKind();
    edit(last.card, name, true, true);
    const reset = await last.save();
    expect(drawn(f.below, reset)).toEqual({ phone: steps.lg, desktop: { ...start, [name]: steps.lg![name] } });
  });

  it("G1: Reset desktop x after shared Large leaves a missing y at zero", async () => {
    const f = await setup(page, {}, {});
    const first = await f.openKind();
    edit(first.card, x, false, true);
    edit(first.card, blur, false, true);
    edit(first.card, step);
    const start = drawn(f.below, await first.save());
    expect(start.desktop).toEqual({ ...five, [x]: 7, [y]: 0, [blur]: 35 });
    const next = await f.openKind();
    edit(next.card, x, true, true);
    const reset = await next.save();
    expect(drawn(f.below, reset)).toEqual({ phone: steps.lg, desktop: { ...start.desktop, [x]: 0 } });
    expect(deskKeys(reset).sort()).toEqual([blur + desk, colour + desk]);
  });

  it("desktop blur 30, shared Small chip, Reset shared blur keeps 30", async () => {
    const f = await setup(page, {}, {});
    const first = await f.openKind();
    shadowField(first.card, blur, 30, true);
    const start = drawn(f.below, await first.save()).desktop;
    expect(start?.[blur]).toBe(30);
    const next = await f.openKind();
    one(one(next.card, "data-look-preset", "part-card/style/shadow"), "data-look-chip", "Small").fire("click");
    expect(drawn(f.below, await next.save())).toEqual({ phone: steps.sm, desktop: start });
    const last = await f.openKind();
    edit(last.card, blur, true);
    expect(drawn(f.below, await last.save()).desktop).toEqual(start);
  });
});

it("F3: typing x 4 and blur 0 in either order keeps zero on either line in both panels", async () => {
  for (const page of ["themes", "editor"] as const) for (const desktop of [false, true]) {
    for (const order of [[x, blur], [blur, x]] as const) {
      const f = await setup(page, {}, {});
      const p = await f.openKind();
      for (const key of order) shadowField(p.card, key, hardEdge[key], desktop);
      const own = await p.save(), line = desktop ? "desktop" : "phone";
      expect(drawn(f.below, own)[line], [page, line, ...order].join(" ")).toEqual(hardEdge);
      expect(own[blur + (desktop ? desk : "")]).toBe(0);
    }
  }
});
