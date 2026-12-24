// A setting saved as the part's own look (role + key) shows on the visitor page what the same setting shows from its older place, at 390 and
// 1280. The page marks the part's root and the rules of a look reach that element and what it holds, so a label or an error text beside the
// root, the wrapper around a field and an answer the role does not name stay as they were. Every case also draws the older place, or a part
// whose words stand inside the marked element: those draw today and must stay green.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import type { Page } from "playwright";
import { closePages, onPage, part, put, ROOT, WIDTHS } from "./helpers/dyn-look-p05-draw";
import { setup } from "./helpers/dyn-look-check7-pages";
import { parts as withPlans } from "./helpers/dyn-look-check7-surfaces";
import { lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
type Width = (typeof WIDTHS)[number];
const TIMEOUT = 120_000;
const CARS = [{ label: "Toyota", value: "448", analytics_id: "448" }, { label: "Honda", value: "474", analytics_id: "474" }];
/** A visitor page without the list of cars draws the car question as a box to type in, so the page is given one. */
beforeAll(async () => {
  const { today } = await setup() as any, page = today.page, vehicles = { snapshot: "2026-10-05", logos: {}, default_featured: [448, 474], sample: null,
    makes: [...CARS, { label: "Ford", value: "460" }].map(c => ({ make_id: Number(c.value), name: c.label, slug: c.label.toLowerCase() })) };
  today.page = (a: any, b: any, c: any) => page(a, b, c, vehicles);
}, 200_000);
afterAll(closePages);
let serial = 8000;

/** Reads one thing off the element `selector` of every part: its root, or the first one the root holds.
 *  "left", "width" and "height" are measured on screen, "pixels" is its picture, anything else a computed value. */
async function read(page: Page, ids: string[], selector: string, css: string): Promise<string[]> {
  const out: string[] = [];
  for (const id of ids) {
    const el = await page.locator(ROOT(id)).first().evaluateHandle((r: any, sel) => r.matches(sel) ? r : r.querySelector(sel), selector).then(found => found.asElement());
    if (!el || !await el.boundingBox()) { out.push("not on the page"); continue; }
    if (css === "pixels") { out.push((await el.screenshot()).toString("base64")); continue; }
    out.push(await el.evaluate((e: any, css) => ["left", "width", "height"].includes(css) ? `${Math.round(e.getBoundingClientRect()[css])}px`
      : (globalThis as any).getComputedStyle(e).getPropertyValue(css), css));
  }
  return out;
}
/** The plans and the add-on are drawn when the price reply is there: it is given here, and the page opened again. */
async function withPrices(page: Page, id: string, node: Obj) {
  const products = (node.props.products as string[]).map((key, i) => ({ key, id: key, name: key, kind: "subscription", addon: node.type === "AddonOffer",
    regular_cents: 4000 + i * 1000, interval: { unit: "week", count: 4 * (i + 1) } }));
  await page.route("**/lg/dyn/l8/offer", route => route.fulfill({ contentType: "application/json", body: JSON.stringify({
    offer: { id: node.props.source.offer, name: "Offer", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
    currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, products, price_lists: [], applied: {}, arm: "fixed", ticket: "fixture" }) }));
  try {
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(400);
    await page.evaluate(root => {
      const w = globalThis as any, e = w.p05Engine, el = w.document.querySelector(root);
      e.goTo(e.config.sections.findIndex((_: unknown, i: number) => e.sectionEl(i)?.contains(el)));
    }, ROOT(id));
    await page.locator(ROOT(id)).locator("button").first().waitFor();
    await page.waitForTimeout(1_100); // the plans have come in
  } finally { await page.unroute("**/lg/dyn/l8/offer"); }
}

describe.each(WIDTHS)("words beside the marked element take the part's own look, at %i", width => {
  const drawn = async (role: "field_label" | "error_text", kinds: string[]) => {
    const nodes = kinds.map(kind => { const n = part(`part-${kind}`, serial++); n.required = true; (n.props ??= {}).label = `Label of ${n.question_id}`; n.look = { [role]: { "text.size": 37 } }; return n; });
    const sizes = await onPage([ROOT(nodes[0]!.question_id)], lookFixture({ parts: nodes }), width, async page => {
      if (role === "error_text") await page.evaluate(() => { (globalThis as any).p05Engine.next(); }); // nothing is answered: every question shows its error
      return page.evaluate(parts => parts.map(({ root, field, label }) => {
        const w = globalThis as any, shown = (all: any) => [...all].find((e: any) => e.getClientRects().length);
        const el = label ? shown([...w.document.querySelectorAll(".lg-label")].filter((e: any) => e.textContent.includes(label)))
          : shown(w.document.querySelector(root).querySelectorAll("p.lg-error")) ?? shown(w.document.querySelectorAll(`[data-lg-error-for="${field}"]`));
        return el ? w.getComputedStyle(el).fontSize as string : "not on the page";
      }), nodes.map(n => ({ root: ROOT(n.question_id), field: n.internal_field as string, label: role === "field_label" ? n.props.label as string : "" })));
    });
    return Object.fromEntries(kinds.map((kind, i) => [kind, sizes[i]]));
  };
  const all = (kinds: string[]) => Object.fromEntries(kinds.map(kind => [kind, "37px"]));
  const LABEL = "address amount car choice date dropdown email free-text multi-select number phone picture-answers slider tick-box yes-no zip".split(" ");
  const ERROR = "date dropdown email free-text number phone zip".split(" "), INSIDE = "address amount car choice multi-select name picture-answers yes-no".split(" ");
  it("the label of a question", async () => expect(await drawn("field_label", LABEL)).toEqual(all(LABEL)), TIMEOUT);
  it("the error text of a question", async () => expect(await drawn("error_text", ERROR)).toEqual(all(ERROR)), TIMEOUT);
  it("the error text inside the marked element (draws today)", async () => expect(await drawn("error_text", INSIDE)).toEqual(all(INSIDE)), TIMEOUT);
});

describe.each(WIDTHS)("space above and below goes around the whole part, at %i", width => {
  it.each([["email", "draws today"], ["name", "went around each box inside"], ["address", "went around each box inside"], ["amount", "went around the box inside"]])("%s (%s)", async kind => {
    const old = part(`part-${kind}`, serial++), look = part(`part-${kind}`, serial++);
    put(old, "props.dyn.spacing.space_above_below", "xl"); look.look = { input: { "place.above": "xl", "place.below": "xl" } };
    const ids = [old.question_id, look.question_id] as string[];
    const [was, is] = await onPage([ROOT(ids[0]!)], lookFixture({ parts: [old, look] }), width, page => read(page, ids, "[data-component-type]", "height"));
    expect(is).toBe(was);
  }, TIMEOUT);
});

type Case = { name: string; entry: string; on?: (n: Obj) => void; old: [path: string, value: unknown]; look: Obj; selector: string; css: string; prices?: true; only?: Width };
const small = (n: Obj) => put(n, "design_overrides.size.width", "s");
const RIGHT: [string, unknown] = ["layout.align", "end"], TO_THE_RIGHT = { input: { "place.left": "auto", "place.right": 0 } };
const WIDE_S: [string, unknown] = ["design_overrides.size.width", "s"];
const carButtons = (n: Obj) => { Object.assign(n, { type: "ButtonAnswerGroup", answer_type: "enum", choices: CARS }); n.props.vehicle_featured_makes = [448, 474]; };
const other = (n: Obj) => { n.props.other = { enabled: true, label: "Other", choices: [{ label: "More", value: "more", analytics_id: "more" }] }; };
const checkIcons = (n: Obj) => { n.props.dyn = { answer_media: { place: "left", size: "m", items: Object.fromEntries(n.choices.map((c: Obj) => [c.value, { kind: "icon", icon: "check" }])) } }; };
const badge = (n: Obj) => { for (const key of n.props.products as string[]) put(n, `props.items.${key}.badge`, "Popular"); };
const CASES: Case[] = [
  // The wrapper around the box: the look moves the inner box only.
  ...[["address", ".lg-address"], ["amount", ".lg-currency"]].map(([kind, selector]): Case => ({ name: `${kind}, Alignment Right`, entry: `part-${kind}`, on: small, old: RIGHT, look: TO_THE_RIGHT, selector: selector!, css: "left" })),
  // An inline box: the look gives it a width, but side margins of "auto" do not place it.
  ...["email", "free-text", "phone", "zip", "date"].map((kind): Case => ({ name: `${kind}, Width Small stands in the middle`, entry: `part-${kind}`, old: WIDE_S, look: { input: { "size.width": "300px" } }, selector: ".lg-input", css: "left" })),
  // The same width where another box carries it: the fields' own box, the box of an icon, the row of the country picker; and beside an older Alignment.
  ...([["address", undefined], ["amount", undefined], ["name", undefined], ["email with an icon", n => put(n, "props.icon", "mail")],
    ["phone with a country picker", n => put(n, "props.dyn.phone_country", { country: { picker: "flag_and_code", starts_in: "united_states", countries_offered: [{ iso: "US", pattern: "nanp" }, { iso: "IL", pattern: "il" }] } })],
    ["zip with an older Alignment Right", n => put(n, "layout.align", "end")]] as [string, Case["on"]][]).map(([name, on]): Case =>
    ({ name: `${name}, Width Small stands as before`, entry: `part-${name.split(" ")[0]}`, on, old: WIDE_S, look: { input: { "size.width": "300px" } }, selector: name === "name" ? ".lg-name-group" : name === "amount" ? ".lg-currency" : name === "address" ? ".lg-address" : ".lg-input", css: "left" })),
  { name: "add-on offer, Button width stands in the middle", entry: "part-addon-offer", old: ["props.addon_look.button_width_px", 120], look: { button: { "size.width": "fill", "size.box_sizing": "border", "place.left": "auto", "place.right": "auto", "size.max_width": 120 } }, selector: "button.lg-btn", css: "left", prices: true },
  { name: "car as a list, Width Small", entry: "part-car", old: WIDE_S, look: { answer_list: { "size.width": "300px" } }, selector: ".lg-vehicle-dropdown", css: "width" },
  { name: "tick box, Ticked colour", entry: "part-tick-box", old: ["props.dyn.binary_look.tick_role", "accent"], look: { answer_tick: { "state.picked.fill": "accent" } }, selector: "[data-l2-tick]", css: "pixels" },
  { name: "choice with icons on the answers, Icon colour", entry: "part-choice", on: checkIcons, old: ["design_overrides.iconColor", "accent"], look: { answer_picture: { "text.colour": "accent" } }, selector: ".lg-l2-media", css: "color" },
  // The "Other" answer is no [data-lg-choice].
  ...([["car", carButtons], ["choice", undefined], ["picture-answers", undefined]] as const).map(([kind, first]): Case => ({ name: `${kind}, Card colour on the Other answer`, entry: `part-${kind}`, on: n => { first?.(n); other(n); }, old: ["props.dyn.choice_look.card_colour", "accent"], look: { answer_card: { "box.fill.colour": "accent" } }, selector: "[data-lg-other-trigger]", css: "background-color" })),
  { name: "plan cards, Plans come in one after another", entry: "part-plan-cards", old: ["props.plan_cards_look.plans_in", "one_by_one"], look: { answer_list: { "motion.in.stagger_ms": 120 } }, selector: "[data-l9-plan]:nth-of-type(2)", css: "animation-delay", prices: true },
  { name: "plan cards, Badge colour changes its words too", entry: "part-plan-cards", on: badge, old: ["props.plan_cards_look.badge_colour", "accent"], look: { chip: { "box.fill.colour": "accent" } }, selector: "[data-l9-badge]", css: "color", prices: true },
  { name: "plan cards, Side by side on a computer", entry: "part-plan-cards", old: ["props.plan_cards_look.columns_desktop", "side_side"], look: { answer_list: { "place.layout@desktop": "row" } }, selector: "[data-l9-plan]:nth-of-type(2)", css: "left", prices: true, only: 1280 },
];
describe.each(CASES)("$name", c => {
  for (const width of c.only ? [c.only] : WIDTHS) {
    let drawing: Promise<string[]> | undefined;
    /** Without the value, from its older place, from the look. */
    const three = () => drawing ??= (async () => {
      const plain = part(c.entry, serial++); if (c.prices) withPlans[c.entry]!(plain); c.on?.(plain);
      const old = { ...structuredClone(plain), question_id: `${plain.question_id}_old`, internal_field: `${plain.internal_field}_old` }; put(old, ...c.old);
      const look = { ...structuredClone(plain), question_id: `${plain.question_id}_look`, internal_field: `${plain.internal_field}_look`, look: c.look };
      const nodes: Obj[] = [plain, old, look], ids = nodes.map(n => n.question_id as string);
      return onPage([ROOT(ids[0]!)], lookFixture({ parts: nodes }), width, async page => {
        if (c.prices) await withPrices(page, ids[0]!, plain);
        return read(page, ids, c.selector, c.css);
      });
    })();
    it(`from its older place it shows, at ${width}`, async () => { const [plain, old] = await three(); expect(old).not.toBe("not on the page"); expect(old).not.toBe(plain); }, TIMEOUT);
    it(`from the look it shows the same, at ${width}`, async () => { const [, old, look] = await three(); expect(old).not.toBe("not on the page"); expect(look === old ? "the same" : c.css === "pixels" ? "another picture" : `${look}, older place ${old}`).toBe("the same"); }, TIMEOUT);
  }
});
