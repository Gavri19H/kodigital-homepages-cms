// REQUESTS record 3162 (S0): the space, side, width and height of an input field act on the box the old setting acted on, so a value
// saved as a look puts the field where the old setting put it. Every value of the four settings, old beside look, in the four places at
// 390 and 1280. Compared is what a person sees: where the words and the fields stand, how large they are, and the way to the next part.
import { afterAll, describe, expect, it, onTestFinished } from "vitest";
import { resetVehicleStoreMemo } from "../src/leadgen/vehicles/store";
import { partLookSheet } from "../src/public/leadgen/look/css";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { effectiveLook, rowRoles } from "../src/public/leadgen/look/project";
import { mergedLooks, planLookSave } from "../src/public/leadgen/look/save";
import { ROOT, captures, closePages, measure, part, put, valuesOf, type Drawing } from "./helpers/dyn-look-p05-draw";
import { setup } from "./helpers/dyn-look-check7-pages";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
// The test's database holds no cars, and without a list a car draws one text box. With one it draws the make as a pick list or button.
const cars = { on: false };
const CARS: Obj = { "vehicles/live.json": { snapshot: "2026-01-01" }, "vehicles/2026-01-01/makes.json": { snapshot: "2026-01-01", makes: [
  { make_id: 460, name: "Example", slug: "example" }, { make_id: 474, name: "Sample", slug: "sample" }] } };
async function listOfCars(on: boolean) {
  cars.on = on;
  (await setup()).env.MEDIA = { get: async (key: string) => on && key in CARS ? { text: async () => JSON.stringify(CARS[key]), httpEtag: '"t"' } : null } as never;
  resetVehicleStoreMemo();
}
const entryOf = (name: string) => `part-${name.split(" ")[0]}`;
const field = (name: string, serial: number): Obj => {
  const node = part(entryOf(name), serial) as Obj;
  if (name.startsWith("car as buttons")) return { ...node, type: "ButtonAnswerGroup" };
  if (name.endsWith("an icon")) node.props = { ...node.props, icon: name.startsWith("phone") ? "phone" : "mail" };
  if (name.includes("country picker")) (node.props ??= {}).dyn = { ...node.props.dyn, phone_country: { country: { picker: "flag_and_code", starts_in: "united_states",
    countries_offered: [{ iso: "IL", pattern: "il" }, { iso: "US", pattern: "nanp" }] } } };
  if (name.startsWith("name ")) node.props.dyn = { ...node.props.dyn, input_look: { name_layout: name.slice(5).replaceAll(" ", "_") } };
  if (name === "number without a unit switch") delete node.props.dyn.units;
  return node;
};
const inSection = (node: Obj) => ({ section: { content_json: { components: [node] } }, nodePath: [0] });
/** The look the page and the editor read from an old value; empty when the value has no look and stays in its old field. */
const lookOf = (row: (typeof MAP_ROWS)[number], node: Obj): Obj => Object.fromEntries(rowRoles(row)
  .map(role => [role, effectiveLook(role, { rows: [row], old: { part: { node } } } as never)] as const).filter(([, look]) => Object.keys(look).length));
const PARTS = ["address", "amount", "car", "car with its list", "car as buttons", "car as buttons with its list", "date", "email", "email with an icon", "free-text",
  "name", "name side by side", "name stacked", "number", "number without a unit switch", "phone", "phone with a country picker",
  "phone with a country picker and an icon", "zip"];
const SETTINGS = /^part-[a-z-]+\/style\/(more-style\/space-above-and-below-overrides-the-section-gap|more-style\/alignment|width|box-height)$/;
/** Roots come as text, field, text, field, …, text. Per field: the free way to the text above and below, then left edge (from the card),
 *  width and height of every label and every field drawn in it. */
function placesInPage({ roots }: { roots: string[]; props: string[] }): (Drawing | null)[] {
  const w = globalThis as any, found = roots.map(root => w.document.querySelector(root)), box = (el: any) => el.getBoundingClientRect();
  const drawn = (el: any) => { const r = box(el); return r.width > 0 && r.height > 0 && w.getComputedStyle(el).visibility !== "hidden"; };
  return found.map((own, i) => {
    if (i % 2 === 0) { const card = own?.closest(".lg-question-card"); return card ? { right: [[String(Math.round((box(own).right - box(card).left) * 2) / 2)]] } as Drawing : null; }
    const card = own?.closest(".lg-question-card");
    if (!own || !card || !found[i - 1] || !found[i + 1]) return null;
    // Everything of the part stands after the text above it and before the text below it, with or without a box of its own.
    const after = (a: any, b: any) => !!(a.compareDocumentPosition(b) & 4);
    const seen = [...card.querySelectorAll(".lg-label,.lg-input,.lg-field-icon,.lg-card,.lg-btn-answer")].filter(el => after(found[i - 1], el) && after(el, found[i + 1]) && drawn(el));
    if (!seen.length) return null;
    const round = (n: number) => String(Math.round(n * 2) / 2);
    const top = Math.min(...seen.map(el => box(el).top)), bottom = Math.max(...seen.map(el => box(el).bottom));
    return { way: [[round(top - box(found[i - 1]).bottom), round(box(found[i + 1]).top - bottom)]],
      seen: seen.map(el => [el.className.split(" ").slice(0, 2).join("."), ...[box(el).left - box(card).left, box(el).width, box(el).height].map(round)]) };
  });
}

/** Per root: the left and right edge of all its fields, from the card. */
function edgesInPage({ roots }: { roots: string[]; props: string[] }): (Drawing | null)[] {
  const w = globalThis as any;
  return roots.map(root => {
    const own = w.document.querySelector(root), card = own?.closest(".lg-question-card"), seen = [...(own?.querySelectorAll(".lg-input") ?? []), ...(own?.matches(".lg-input") ? [own] : [])]
      .map(el => el.getBoundingClientRect()).filter(r => r.width > 0 && r.height > 0);
    if (!card || !seen.length) return null;
    const from = card.getBoundingClientRect().left;
    return { edges: [[String(Math.min(...seen.map(r => r.left)) - from), String(Math.max(...seen.map(r => r.right)) - from)]] };
  });
}

describe.skipIf(!hasSqlite)("a field stands where its old setting put it", () => {
  afterAll(closePages);
  it.each(PARTS)("%s", async name => {
    await listOfCars(name.includes("list"));
    onTestFinished(() => listOfCars(false));
    const captured = captures(), off: string[] = [];
    // The right edge of the place a field has, per page: a text part above it always fills that place.
    const room: Record<string, number> = {};
    // The editor's old pictures drew a space under 16 px as none at all; the look must show there what the visitor's page shows.
    const judge = (where: string, what: string, old: Record<string, (Drawing | null)[]>, look: Record<string, (Drawing | null)[]>, i: number) => {
      const [a, b, page] = [old[where], look[where], old[where.replace(/^\w+/, "page")]].map(d => d?.[i]), words = (d: Drawing | null | undefined) => d ? `${d.way} ${d.seen!.map(s => s.join("/")).join(" ")}` : "not drawn";
      // This test page draws a car's list in the canvas and Preview only, and a phone's country list only where the page's scripts run.
      // The other places are drawn by the real editor and page: dyn-look-b3-car-width, dyn-look-b3-country-picker-look.
      const visitor = /^(page|play) /.test(where), icon = name.endsWith("an icon");
      if (cars.on && !visitor && a?.seen!.some(([kind]) => kind!.includes("lg-vehicle-text"))) off.push(`${where} | the list of cars is not drawn`);
      const drawn = a?.seen!.map(([kind]) => kind!) ?? [];
      if (icon && !drawn.some(kind => kind.includes("lg-field-icon"))) off.push(`${where} | the icon is not drawn`);
      if (name.includes("country picker") && visitor && drawn.filter(kind => kind.includes("lg-input")).length < 2) off.push(`${where} | the country list is not drawn`);
      // On a field with an icon the older Box height and Alignment do nothing at all; the look does what it says.
      if (icon && /^box-height|^alignment|^together/.test(what)) {
        const fields = b?.seen!.filter(([kind]) => kind!.includes("lg-input")) ?? [], height = Number(fields.at(-1)?.[3]);
        const want = ({ Small: 44, Medium: 52, Large: 60 } as Obj)[what.split(" ")[1]!];
        if (!fields.length || (what.startsWith("box-height") && !(Math.abs(height - want) <= 1))) off.push(`${where} | ${what} | look ${words(b)}, wanted ${want} high`);
        return;
      }
      // A width of its own never makes a field wider than its place (31025d8a); the older one stuck out. Next to an icon the older setting
      // also writes a fixed 60 px where an untouched field is as high as its text asks: 61 with some fonts.
      const place = (d: Drawing | null | undefined) => JSON.stringify(d?.seen!.map(([kind, left, width, high]) =>
        [kind, left, String(Math.min(Number(width), room[where]! - Number(left))), icon && Math.abs(Number(high) - 60) <= 1 ? "60" : high]));
      const same = a && b && page && place(a) === place(b) && [a, page].some(d => String(d.way) === String(b.way));
      if (!same) off.push(`${where} | ${what} | old ${words(a)} | look ${words(b)}`);
    };
    for (const row of MAP_ROWS.filter(r => r.entry === entryOf(name) && r.kind === "look" && SETTINGS.test(r.control))) {
      const all = valuesOf(row, captured);
      if (typeof all === "string") throw new Error(`${row.control}: ${all}`);
      const values = all.map(v => {
        const node = field(name, 2);
        for (const w of v.writes) put(node, w.path, w.value);
        return { ...v, look: lookOf(row, node) };
      }).filter(v => Object.keys(v.look).length || console.log(`FIELD ${name}: ${row.control} ${v.option} has no look and stays in the old field`));
      const screen = (kind: "old" | "look") => values.flatMap((v, i) => {
        const node = field(name, 2 * i + 2);
        if (kind === "old") for (const w of v.writes) put(node, w.path, w.value);
        else node.look = v.look;
        return [node, structuredClone(part("part-text", 2 * i + 3))];
      });
      const draw = async (kind: "old" | "look") => {
        const parts = [structuredClone(part("part-text", 1)) as Obj, ...screen(kind)];
        return measure(parts.map(p => ROOT(p.question_id)), lookFixture({ parts }), placesInPage);
      };
      const old = await draw("old"), look = await draw("look");
      for (const where of Object.keys(old)) room[where] = Number(old[where]![0]!.right![0]![0]);
      for (const where of Object.keys(old)) values.forEach((v, i) => judge(where, `${row.control.replace(/^part-[a-z-]+\/style\/(more-style\/)?(\w+-?\w*).*/, "$2")} ${v.option}`, old, look, 2 * i + 1));
    }
    // Two settings on one part: a narrow field that also stands left or right, with space of its own.
    const rowOf = (setting: RegExp) => MAP_ROWS.find(r => r.entry === entryOf(name) && r.kind === "look" && SETTINGS.test(r.control) && setting.test(r.control));
    const width = rowOf(/width$/), side = rowOf(/alignment$/), space = rowOf(/space-above/);
    if (width && side && space) {
      const pairs = ["start", "end"].map(to => [[width, "s"], [side, to], [space, "m"]] as const);
      const draw = async (kind: "old" | "look") => {
        const parts = [structuredClone(part("part-text", 1)) as Obj, ...pairs.flatMap((pair, i) => {
          const node = field(name, 2 * i + 2);
          for (const [row, stored] of pair) {
            const values = valuesOf(row, captured);
            if (typeof values === "string") throw new Error(`${row.control}: ${values}`);
            const own = kind === "old" ? node : field(name, 2);
            for (const w of values.find(v => v.writes.some(x => x.value === stored))!.writes) put(own, w.path, w.value);
            if (kind === "look") for (const [role, look] of Object.entries(lookOf(row, own))) node.look = { ...node.look, [role]: { ...node.look?.[role], ...look } };
          }
          return [node, structuredClone(part("part-text", 2 * i + 3)) as Obj];
        })];
        return measure(parts.map(p => ROOT(p.question_id)), lookFixture({ parts }), placesInPage);
      };
      const old = await draw("old"), look = await draw("look");
      for (const where of Object.keys(old)) pairs.forEach((pair, i) => judge(where, `together: narrow, ${pair[1][1]}, medium space`, old, look, 2 * i + 1));
    }
    console.log(`FIELD ${name}\n${off.join("\n")}`);
    expect(off).toEqual([]);
  }, 300_000);

  // REQUESTS record 3171 (S0): an old height of a group's box never showed on its fields. It becomes a field height by a press on
  // height alone, not because somebody saves something else on the part.
  it.each(["name", "address", "amount"])("%s with an old height of large, something else saved: the fields stay as high as before", async name => {
    const old = () => { const node = field(name, 2); put(node, "design_overrides.size.height", "large"); return node; };
    const save = (id: string, value: unknown) => planLookSave({ scope: "part", targetId: "s_1", current: inSection(old()), rows: MAP_ROWS, control: { id, value } } as never);
    const inputOf = (plan: ReturnType<typeof save>) => (plan.looks as Obj).input as Obj | undefined;
    const captured = captures(), wrong: string[] = [], refused: string[] = [];
    let saved = 0, one: ReturnType<typeof save> | undefined;
    for (const row of MAP_ROWS.filter(r => r.entry === entryOf(name) && r.kind === "look" && !r.control.endsWith("/box-height"))) {
      const values = valuesOf(row, captured);
      if (typeof values === "string") { refused.push(`${row.control}: ${values}`); continue; }
      for (const { option, writes } of values) for (const w of writes.filter(x => x.value !== null && x.owner === "part")) {
        let plan;
        try { plan = save(row.control, w.value); } catch (e) { refused.push(`${row.control} ${option}: ${(e as Error).message}`); continue; }
        saved++;
        if (inputOf(plan) && !/width/.test(row.control)) one ??= plan;
        if (Object.keys(inputOf(plan) ?? {}).some(k => k.startsWith("size.min_height")) || plan.clear.some(c => c.path === "design_overrides.size.height")) wrong.push(`${row.control} ${option}`);
      }
    }
    console.log(`HEIGHT ${name}: ${saved} saves\n${refused.join("\n")}`);
    expect(saved).toBeGreaterThan(5);
    expect(wrong).toEqual([]);
    // The one press that means it.
    expect((save(`${entryOf(name)}/style/box-height`, "large").looks as Obj).input?.["size.min_height"]).toBe(60);
    const draw = async (look: Obj | undefined) => {
      const node = old(), parts = [part("part-text", 1), { ...node, ...(look && { look }) }, part("part-text", 3)].map(p => structuredClone(p) as Obj);
      const seen = await measure(parts.map(p => ROOT(p.question_id)), lookFixture({ parts }), placesInPage);
      return Object.fromEntries(Object.entries(seen).map(([where, d]) => [where, d[1]?.seen?.map(([kind, , , height]) => `${kind} ${height}`)]));
    };
    const before = await draw(undefined);
    expect(Object.values(before).every(x => x?.length)).toBe(true);
    expect(one, "a save to draw").toBeDefined();
    expect(await draw(mergedLooks(undefined, one!.looks) as Obj)).toEqual(before);
  }, 300_000);

  // Two settings, one field: what somebody did not touch stays stored as it was.
  it.each(["name", "address", "amount", "car", "email"])("%s with an old side of right, another width saved: the side is left alone", name => {
    const node = field(name, 2);
    put(node, "layout.align", "end");
    const plan = planLookSave({ scope: "part", targetId: "s_1", current: inSection(node), rows: MAP_ROWS, control: { id: `${entryOf(name)}/style/width`, value: "s" } } as never);
    expect(Object.keys(plan.looks)).toEqual(["input"]);
    expect(plan.clear.map(c => c.path)).not.toContain("layout.align");
  });

  // REQUESTS record 3691 (S0): Width changes only the width. A side somebody chose stays, whatever level it is stored on; a field where
  // nobody chose one stands in the middle. Every part whose Width is a look, side and width on the part and on the theme.
  it("another width leaves the field at the side it was sent to", async () => {
    await listOfCars(true);
    onTestFinished(() => listOfCars(false));
    const parts = MAP_ROWS.filter(r => r.kind === "look" && r.role === "input" && r.control.endsWith("/style/width")).map(r => r.entry.slice(5));
    expect([...parts].sort()).toEqual(["address", "amount", "car", "date", "email", "free-text", "name", "phone", "zip"]);
    const SIDES = { left: { "place.left": 0, "place.right": "auto" }, right: { "place.left": "auto", "place.right": 0 }, middle: {} } as const;
    type Side = keyof typeof SIDES;
    const nodeOf = (name: string, serial: number) => field(name === "car" ? "car with its list" : name, serial);
    const off: string[] = [];
    /** The part after a press on Width Small, with what was stored on it before. */
    const pressed = (name: string, serial: number, look: Obj) => {
      const node = { ...nodeOf(name, serial), ...(Object.keys(look).length && { look }) } as Obj;
      const plan = planLookSave({ scope: "part", targetId: "s_1", current: inSection(node), rows: MAP_ROWS, control: { id: `part-${name}/style/width`, value: "s" } } as never);
      const written = Object.entries(plan.looks as Obj).flatMap(([role, keys]) => Object.keys(keys).map(key => `${role} ${key}`));
      if (written.some(key => !/^input size\.(max_)?width$/.test(key) && !(look.answer_list && key === "answer_list size.width"))) off.push(`${name}: Width also saved ${written}`);
      return { ...node, look: mergedLooks(node.look, plan.looks) };
    };
    type Case = { name: string; want: Side | "whole"; what: string; node: Obj };
    const edges = async (cases: Case[], theme?: Obj) => {
      const seen = await measure(cases.map(c => ROOT(c.node.question_id)), lookFixture({ parts: cases.map(c => c.node), ...(theme && { theme: { looks: theme } }) }), edgesInPage);
      return Object.fromEntries(Object.entries(seen).map(([where, all]) => [where, all.map(d => d?.edges?.[0]?.map(Number))]));
    };
    let serial = 1;
    const plain = parts.map((name): Case => ({ name, want: "whole", what: "no look", node: nodeOf(name, ++serial) })), whole = await edges(plain);
    const judge = async (cases: Case[], theme?: Obj) => {
      for (const [where, all] of Object.entries(await edges(cases, theme))) cases.forEach((c, i) => {
        const [left, right] = all[i] ?? [], [L, R] = whole[where]![parts.indexOf(c.name)] ?? [];
        if ([left, right, L, R].some(x => x === undefined)) return off.push(`${where} | ${c.name} | ${c.what} | not drawn`);
        const near = (a: number, b: number) => Math.abs(a - b) <= 1, narrow = right! - left! < R! - L! - 20;
        const at = !narrow ? "whole" : near(left!, L!) ? "left" : near(right!, R!) ? "right" : near(left! + right!, L! + R!) ? "middle" : "elsewhere";
        if (at !== c.want) off.push(`${where} | ${c.name} | ${c.what} | stands ${at} (${left} to ${right} of ${L} to ${R}), not ${c.want}`);
      });
    };
    const each = (of: (name: string) => Omit<Case, "name">[]) => parts.flatMap(name => of(name).map(c => ({ name, ...c })));
    const boxed = (name: string, side: Side): Side => name === "name" || name === "car" ? "middle" : side; // as their old setting did
    await judge(each(name => (["left", "right"] as const).flatMap(side => [
      { want: side, what: `${side} on the field`, node: pressed(name, ++serial, { input: SIDES[side] }) },
      { want: boxed(name, side), what: `${side} on the part's box`, node: pressed(name, ++serial, { slot: SIDES[side] }) }])));
    await judge(each(name => [{ want: "middle", what: "no side anywhere", node: pressed(name, ++serial, {}) }]));
    // Release 1 saved the Width of a car list as the step of an answer card. The list never took it: it keeps its full width, as live
    // draws it (contract X71), until somebody presses Width again.
    await judge(["300px", "384px", "480px"].map(width => ({ name: "car", want: "whole", what: `release 1 stored ${width}`,
      node: { ...nodeOf("car", ++serial), look: { answer_list: { "size.width": width } } } })));
    await judge([{ name: "car", want: "middle", what: "release 1 stored 300px, Small pressed", node: pressed("car", ++serial, { answer_list: { "size.width": "300px" } }) }]);
    for (const side of ["left", "right", "middle"] as const) {
      await judge(each(name => [{ want: side, what: `theme: ${side}, part: width`, node: pressed(name, ++serial, {}) }]), { input: SIDES[side] });
      await judge(each(name => [{ want: side, what: `theme: ${side} and width`, node: nodeOf(name, ++serial) }]), { input: { "size.width": "200px", ...SIDES[side] } });
      await judge(each(name => [{ want: side, what: `theme: width, part: ${side}`, node: { ...nodeOf(name, ++serial), look: { input: SIDES[side] } } }]), { input: { "size.width": "200px" } });
    }
    console.log(`SIDES\n${off.join("\n")}`);
    expect(off).toEqual([]);
  }, 600_000);

  // REQUESTS record 3789 (S0): the car's Width is the list's own, and one press takes along what release 1 saved on the answers.
  it.each(["DropdownQuestion", "ButtonAnswerGroup"])("a car's Width as %s: 140, 200, 280, and nothing of it left on the answers", type => {
    for (const [value, px] of [["s", "140px"], ["m", "200px"], ["l", "280px"], ["full", "fill"]] as const) {
      const node = { ...field("car", 2), type, look: { answer_list: { "size.width": "300px", "place.gap": 12 } } } as Obj;
      put(node, "design_overrides.size.width", "l");
      const plan = planLookSave({ scope: "part", targetId: "s_1", current: inSection(node), rows: MAP_ROWS, control: { id: "part-car/style/width", value } } as never);
      expect(mergedLooks(node.look, plan.looks)).toEqual({ answer_list: { "place.gap": 12 }, input: { "size.width": px, "size.max_width": "100%" } });
      expect(plan.clear.map(c => c.path)).toEqual(["design_overrides.size.width"]);
    }
  });

  it("a field a look hides stays hidden when it gets a width, and a car's field still takes the other settings", () => {
    const sheet = (entry: string, input: Obj) => partLookSheet("#lg-funnel-root", [{ ...part(entry, 2) as Obj, look: { input } }], { desktopMin: "768px", mobileMax: "480px" } as never);
    expect(sheet("part-email", { "box.visible": false, "size.width@phone": "300px" })).toContain("--lg-field-display:none");
    expect(sheet("part-email", { "box.visible": false, "size.width": "300px" })).toContain("--lg-field-display:none");
    expect(sheet("part-car", { "box.corners.all": 20 })).toMatch(/\.lg-input[^{}]*\{[^{}]*radius/);
  });
});
