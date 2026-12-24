// A part's own look on what stands beside the marked answers (S0-0122 causes 5 to 8, S0-0138): a car question drawn as a list takes the
// steps of its height as the older place does, and a theme's or a funnel's look draws on none of these as before.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import { ROLES } from "../src/public/leadgen/look/roles";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { partLookRows } from "../src/public/leadgen/look/write-through";
import type { Looks } from "../src/public/leadgen/look/index";
import { closePages, onPage, part, ROOT, WIDTHS } from "./helpers/dyn-look-p05-draw";
import { setup } from "./helpers/dyn-look-check7-pages";
import { lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
const TIMEOUT = 120_000;
let serial = 9400;
const STEPS = { small: 52, large: 96 } as const;
const height = (step: keyof typeof STEPS): Obj => ({ answer_card: { "size.min_height": STEPS[step], "size.box_sizing": "border" } });
const MAKE = { snapshot: "2026-10-05", make_id: 448, models: [{ model_id: "m_0123456789", name: "Corolla" }], years: [{ year: 2020, m: [0] }] };
/** The Make and the Year question a list of models waits for, on the same screen. */
const before = (): Obj[] => (["make", "year"] as const).map(asks => {
  const node = part("part-car", serial++), field = `car_${asks}`;
  Object.assign(node, { type: "DropdownQuestion", question_id: field, internal_field: field, question_key: field });
  Object.assign(node.props, { vehicle_asks: asks, ...(asks === "year" && { vehicle_make_field: "car_make" }) });
  return node;
});
const car = (kind: "make" | "model"): Obj => {
  const node = part("part-car", serial++);
  if (kind === "model") {
    Object.assign(node, { type: "ButtonAnswerGroup", answer_type: "enum", choices: [] });
    Object.assign(node.props, { vehicle_asks: "model", vehicle_make_field: "car_make", vehicle_year_field: "car_year" });
  }
  return node;
};

describe.each(["make", "model"] as const)("a car question about the %s, drawn as a list", kind => {
  beforeAll(async () => {
    const { today } = await setup() as any, page = today.page, vehicles = { snapshot: "2026-10-05", logos: {}, default_featured: [448, 474], sample: null,
      makes: [["Toyota", 448], ["Honda", 474]].map(([name, make_id]) => ({ make_id, name, slug: String(name).toLowerCase() })) };
    today.page = (a: any, b: any, c: any) => page(a, b, c, vehicles);
  }, 200_000);
  afterAll(closePages);

  it.each(WIDTHS)("Small and Large answer height draw as from the older place, at %i", async width => {
    const plain = car(kind), nodes = [plain];
    for (const step of ["small", "large"] as const) {
      nodes.push({ ...structuredClone(plain), question_id: `${plain.question_id}_old_${step}`, internal_field: `${plain.internal_field}_old_${step}`, design_overrides: { size: { height: step } } },
        { ...structuredClone(plain), question_id: `${plain.question_id}_look_${step}`, internal_field: `${plain.internal_field}_look_${step}`, look: height(step) });
    }
    const heights = await onPage([ROOT(plain.question_id)], lookFixture({ parts: kind === "model" ? [...before(), ...nodes] : nodes }), width, async page => {
      if (kind === "model") {
        await page.route("**/makes/448", route => route.fulfill({ contentType: "application/json", body: JSON.stringify(MAKE) }));
        await page.locator(`${ROOT("car_make")} >> select`).first().selectOption("448");
        await page.locator(`${ROOT("car_year")} >> select`).first().selectOption("2020");
        await page.locator(`${ROOT(plain.question_id)} >> select`).first().waitFor({ state: "visible" });
      }
      return page.evaluate(roots => roots.map(root => {
        const el = (globalThis as any).document.querySelector(root), list = el?.matches("select") ? el : el?.querySelector("select");
        return list?.getClientRects().length ? Math.round(list.getBoundingClientRect().height) : "no list to be seen";
      }), nodes.map(n => ROOT(n.question_id)));
    });
    // An untouched list has the height of the theme, which is Large here.
    const [none, oldSmall, small, oldLarge, large] = heights;
    expect(heights).not.toContain("no list to be seen");
    expect(oldSmall, String(heights)).toBeLessThan(oldLarge as number);
    expect([none, small, large]).toEqual([oldLarge, oldSmall, oldLarge]);
  }, TIMEOUT);
});

describe("which looks reach them", () => {
  const drawn = (node: Obj, looks: Looks) => markupRecord(node, looks, partLookRows(node as never)) as Obj;
  it("a list takes the height from its own look, not from a theme's or a funnel's", () => {
    const node = car("make"), own = { ...node, look: height("large") };
    expect(drawn(own, own.look as Looks).design_overrides?.size?.height).toBe("large");
    expect(drawn(node, height("large") as Looks)).toBe(node);
  });
  it("a list takes the steps of its own look's width as a field's, a dragged one as it is, and none of a theme's", () => {
    const wide = (width: string): Obj => ({ answer_list: { "size.width": width } });
    for (const kind of ["make", "model"] as const) {
      const node = car(kind), width = (value: string) => drawn({ ...node, look: wide(value) }, wide(value) as Looks).design_overrides?.size?.width;
      expect(["300px", "384px", "480px", "fill", "252px"].map(width)).toEqual(["s", "m", "l", "full", { custom_px: 252 }]);
      expect(drawn(node, wide("300px") as Looks)).toBe(node);
    }
    const cards = { ...car("make"), type: "ButtonAnswerGroup", look: wide("300px") };
    expect(drawn(cards, cards.look as Looks)).toBe(cards);
  });
  it("answers drawn as cards keep the height of the look", () => {
    const node = { ...car("make"), type: "ButtonAnswerGroup", look: height("large") };
    expect(drawn(node, node.look as Looks)).toBe(node);
  });
  it("plans come in one after another from the part's own look only", () => {
    const node = part("part-plan-cards", serial++) as Obj, look = { answer_list: { "motion.in.stagger_ms": 120 } } as unknown as Looks;
    expect(drawn({ ...node, look }, look).props.plan_cards_look?.plans_in).toBe("one_by_one");
    expect(drawn(node, look).props.plan_cards_look?.plans_in).toBeUndefined();
  });
  it("the roles a theme or a funnel draws name none of the new places", () => {
    const named = JSON.stringify(ROLES.map(role => role.elements));
    for (const place of ["data-lg-other-trigger", '[data-lg-choice] > .lg-l2-media']) expect(named).not.toContain(place);
    expect(ROLES.filter(role => role.partElements).map(role => role.id).sort()).toEqual(["answer_card", "answer_picture", "answer_text"]);
  });
});
