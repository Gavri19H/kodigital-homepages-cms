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
let carList = true; // false: the list can't be loaded
/** A visitor page without the list of cars draws the car question as a box to type in, so the page is given one. */
beforeAll(async () => {
  const { today } = await setup() as any, page = today.page, vehicles = { snapshot: "2026-10-05", logos: {}, default_featured: [448, 474], sample: null,
    makes: [...CARS, { label: "Ford", value: "460" }].map(c => ({ make_id: Number(c.value), name: c.label, slug: c.label.toLowerCase() })) };
  today.page = (a: any, b: any, c: any) => page(a, b, c, carList ? vehicles : null);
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
/** The editor puts its own box around the chosen part (ui-section-studio.ts ensureSelectionWrap). Runs in the page. */
const choose = (roots: string[]) => { for (const root of roots) {
  const d = (globalThis as any).document, el = d.querySelector(root), wrap = d.createElement("span");
  wrap.setAttribute("data-selection-wrap", "1"); wrap.style.cssText = "position:relative;display:inline-block;width:100%;vertical-align:top";
  el.parentNode.insertBefore(wrap, el); wrap.appendChild(el);
} };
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
  const drawn = async (role: "field_label" | "error_text", kinds: string[], chosen = false) => {
    const nodes = kinds.map(kind => { const n = part(`part-${kind}`, serial++); n.required = true; (n.props ??= {}).label = `Label of ${n.question_id}`; n.look = { [role]: { "text.size": 37 } }; return n; });
    const sizes = await onPage([ROOT(nodes[0]!.question_id)], lookFixture({ parts: nodes }), width, async page => {
      if (role === "error_text") await page.evaluate(() => { (globalThis as any).p05Engine.next(); }); // nothing is answered: every question shows its error
      if (chosen) await page.evaluate(choose, nodes.map(n => ROOT(n.question_id)));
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
  it("the label colour of an email question", async () => {
    const n = part("part-email", serial++); put(n, "props.label", "Your email"); n.look = { field_label: { "text.colour": "#EA580C" } };
    expect(await onPage([ROOT(n.question_id)], lookFixture({ parts: [n] }), width, page => page.evaluate(() => {
      const w = globalThis as any; return w.getComputedStyle([...w.document.querySelectorAll(".lg-label")].find((e: any) => e.textContent === "Your email")).color;
    }))).toBe("rgb(234, 88, 12)");
  }, TIMEOUT);
  it("the label of a question chosen in the editor", async () => expect(await drawn("field_label", LABEL, true)).toEqual(all(LABEL)), TIMEOUT);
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

// The older place is a part's own setting. A part's, the funnel's and the theme's look draw the same space as that one.
// A choice question's own space is its slot's: a funnel or a theme has no slot to draw on, unless the part is placed.
describe.each(WIDTHS)("space above and below stands around the label, the box and the help line, at %i", width => {
  const FIELDS = [["email", "input"], ["zip", "input"], ["amount", "input"]] as const, OWN = [...FIELDS, ["choice", "slot"], ["car", "answer_list"]] as const;
  /** Per kind: from the part above to its words, from its words to its box, from its box to the part below. */
  async function gaps(words: string[], size: "xs" | "xl", level: "older" | "older fields" | "part" | "funnel" | "theme") {
    const between = () => part("part-text", serial++), look = (role: string) => ({ [role]: { "place.above": size, "place.below": size } });
    const KINDS = level === "part" || level === "older" ? OWN : FIELDS;
    const kinds = KINDS.map(([kind, role]) => {
      const n = part(`part-${kind}`, serial++); delete n.props?.label; for (const word of words) put(n, `props.${word}`, `Words of ${word}`);
      if (level.startsWith("older")) put(n, "props.dyn.spacing.space_above_below", size); else if (level === "part") n.look = look(role);
      return n;
    });
    const parts = [between(), ...kinds.flatMap(n => [n, between()])], looks = Object.assign({}, ...KINDS.map(([, role]) => look(role)));
    const fixture = lookFixture({ parts, ...(level === "funnel" ? { funnelLooks: looks } : level === "theme" ? { theme: { looks } } : {}) });
    const all = await onPage([ROOT(parts[0]!.question_id)], fixture, width, page => page.evaluate(ids => ids.map(([above, root, below]) => {
      const d = (globalThis as any).document, box = (e: any) => e.getBoundingClientRect(), el = d.querySelector(root);
      const near = (sel: string) => [...(el.closest(".lg-field-boxed,.lg-el") ?? el.parentNode).querySelectorAll(sel)]
        .find((e: any) => e.getClientRects().length && e.textContent.startsWith("Words of") && (el.closest(".lg-field-boxed,.lg-el") || (sel === ".lg-label" ? e.nextElementSibling === el : e.previousElementSibling === el)));
      const label = near(".lg-label"), help = near(".lg-field-help"), first = label ?? el, last = help ?? el;
      return [box(first).top - box(d.querySelector(above)).bottom, label ? box(el).top - box(label).bottom : 0, help ? box(help).top - box(el).bottom : 0,
        box(d.querySelector(below)).top - box(last).bottom].map(Math.round).join(" ");
    }), kinds.map((n, i) => [parts[2 * i]!, n, parts[2 * i + 2]!].map(p => ROOT(p.question_id)) as [string, string, string])));
    return Object.fromEntries(KINDS.map(([kind], i) => [kind, all[i]]));
  }
  for (const words of [[], ["label"], ["label", "helper"]]) for (const size of ["xs", "xl"] as const) {
    const older: Record<string, ReturnType<typeof gaps>> = {};
    it.each(["part", "funnel", "theme"] as const)(`${words.join(" and ") || "no words"}, ${size}, %s`, async level => {
      const was = level === "part" ? "older" : "older fields";
      expect(await gaps(words, size, level)).toEqual(await (older[was] ??= gaps(words, size, was)));
    }, TIMEOUT);
  }
});

// The dropdown's own control stores its slot, "Different here > Input field" its input.
describe.each([[390, 12], [1280, 18]] as const)("a dropdown keeps the gap between its label and its box, at %i", (width, gap) => {
  it.each([["slot", true], ["input", true], ["slot", false]] as const)("space from its %s, label %s", async (role, label) => {
    const parts = ["part-text", "part-dropdown", "part-text"].map(entry => part(entry, serial++)), n = parts[1]!;
    delete n.props?.label; if (label) put(n, "props.label", "Words of label");
    n.look = { [role]: { "place.above": "xl", "place.below": "xl" } };
    expect(await onPage([ROOT(n.question_id)], lookFixture({ parts }), width, page => page.evaluate(ids => {
      const d = (globalThis as any).document, [above, el, below] = ids.map(id => d.querySelector(id).getBoundingClientRect());
      const words = [...d.querySelectorAll(".lg-label")].find((e: any) => e.textContent === "Words of label")?.getBoundingClientRect();
      return [(words ?? el).top - above.bottom, ...words ? [el.top - words.bottom] : [], below.top - el.bottom].map(Math.round).join(" / ");
    }, parts.map(p => ROOT(p.question_id))))).toBe(label ? `32 / ${gap} / 32` : "32 / 32");
  }, TIMEOUT);
});

// A car question drawn as a drop-down: three places can store its space, and more than one never doubles it.
describe.each([[390, 12], [1280, 18]] as const)("a car drop-down's own space goes around its label and its box, at %i", (width, gap) => {
  it.each([["answer_list"], ["input"], ["slot"], ["answer_list", "input", "slot"], ["answer_list", "input"], ["input", "slot"]])("set on %s %s %s", async (...roles) => {
    const parts = ["part-text", "part-car", "part-text"].map(entry => part(entry, serial++)), n = parts[1]!;
    put(n, "props.label", "Words of label");
    n.look = Object.fromEntries(roles.filter(role => typeof role === "string").map(role => [role, { "place.above": "xl", "place.below": "xl" }]));
    expect(await onPage([ROOT(n.question_id)], lookFixture({ parts }), width, page => page.evaluate(ids => {
      const d = (globalThis as any).document, [above, el, below] = ids.map(id => d.querySelector(id));
      const box = (e: any) => e.getBoundingClientRect(), field = box(el.querySelector("select") ?? el);
      const words = box([...d.querySelectorAll(".lg-label")].find((e: any) => e.textContent === "Words of label"));
      return [words.top - box(above).bottom, field.top - words.bottom, box(below).top - field.bottom].map(Math.round).join(" / ");
    }, parts.map(p => ROOT(p.question_id))))).toBe(`32 / ${gap} / 32`);
  }, TIMEOUT);
});

// A funnel's look for the same setting is the wider one: a part's own space wins, from its look and from its older place.
describe.each(WIDTHS)("a yes/no question's own space wins over the funnel's look, at %i", width => {
  const FUNNEL = { "place.above": 60, "place.below": 60 };
  async function around(own: "look" | "older", funnelLooks?: Obj) {
    const parts = ["part-text", "part-yes-no", "part-text"].map(entry => part(entry, serial++)), n = parts[1]!;
    if (own === "older") put(n, "props.dyn.spacing.space_above_below", "xs"); else n.look = { slot: { "place.above": "xs", "place.below": "xs" } };
    return onPage([ROOT(n.question_id)], lookFixture({ parts, funnelLooks }), width, page => page.evaluate(ids => {
      const [above, el, below] = ids.map(id => (globalThis as any).document.querySelector(id).getBoundingClientRect());
      return [el.top - above.bottom, el.height, below.top - el.bottom].map(Math.round).join(" ");
    }, parts.map(p => ROOT(p.question_id))));
  }
  it.each(["look", "older"] as const)("own space from its %s", async own =>
    expect(await around(own, { slot: FUNNEL })).toBe(await around(own)), TIMEOUT);
});

type Case = { name: string; entry: string; on?: (n: Obj) => void; old: [path: string, value: unknown]; look: Obj; selector: string; css: string; prices?: true; only?: Width; readable?: true };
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
  { name: "plan cards, Badge colour changes its words too", entry: "part-plan-cards", on: badge, old: ["props.plan_cards_look.badge_colour", "accent"], look: { chip: { "box.fill.colour": "accent" } }, selector: "[data-l9-badge]", css: "color", prices: true, readable: true },
  { name: "plan cards, Side by side on a computer", entry: "part-plan-cards", on: n => put(n, "props.plans_look", "cards"), old: ["props.plan_cards_look.columns_desktop", "side_side"], look: { answer_list: { "place.layout@desktop": "row" } }, selector: ".l9-plans", css: "grid-auto-flow", prices: true, only: 1280 },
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
        return [...await read(page, ids, c.selector, c.css), ...c.readable ? await read(page, ids, c.selector, "background-color") : []];
      });
    })();
    it(`from its older place it shows, at ${width}`, async () => { const [plain, old] = await three(); expect(old).not.toBe("not on the page"); expect(old).not.toBe(plain); }, TIMEOUT);
    if (c.readable) it(`from the look its words are at least 4.5:1 where the theme works the colour out, at ${width}`, async () => {
      const all = await three(), light = (css: string) => css.match(/[\d.]+/g)!.slice(0, 3).map(v => Number(v) / 255)
        .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
      const [dark, bright] = [light(all[2]!), light(all[5]!)].sort((a, b) => a - b) as [number, number];
      expect((bright + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(4.5);
    }, TIMEOUT);
    else it(`from the look it shows the same, at ${width}`, async () => { const [, old, look] = await three(); expect(old).not.toBe("not on the page"); expect(look === old ? "the same" : c.css === "pixels" ? "another picture" : `${look}, older place ${old}`).toBe("the same"); }, TIMEOUT);
  }
});

it("plan cards, Side by side on a computer leaves the phone as it is, at 390", async () => {
  const drawn = async (edit: (n: Obj) => void) => {
    const n = part("part-plan-cards", serial++); withPlans["part-plan-cards"]!(n); edit(n);
    return onPage([ROOT(n.question_id)], lookFixture({ parts: [n] }), 390, async page => {
      await withPrices(page, n.question_id, n);
      return [await read(page, [n.question_id], "[data-l9-plan]:nth-of-type(1)", "width"), await read(page, [n.question_id], "[data-l9-plan]:nth-of-type(2)", "left")].flat().join(" ");
    });
  };
  const old = await drawn(n => put(n, "props.plan_cards_look.columns_desktop", "side_side"));
  expect({ desktop: await drawn(n => { n.look = { answer_list: { "place.layout@desktop": "row" } }; }), every: await drawn(n => { n.look = { answer_list: { "place.layout": "row" } }; }) }).toEqual({ desktop: old, every: old });
}, TIMEOUT);

// The plain list is no row of equal columns: it keeps the flowing row that the setting always drew there.
it.each(["row", "row@desktop"])("plans as a plain list, Side by side (%s), stay a row that wraps its lines, at 1280", async key => {
  const n = part("part-plan-cards", serial++); withPlans["part-plan-cards"]!(n); n.props.plans_look = "list"; delete n.props.plan_cards_look;
  const plain = structuredClone(n); n.look = { answer_list: { [key === "row" ? "place.layout" : "place.layout@desktop"]: "row" } };
  const sizes = (node: Obj, css: string) => onPage([ROOT(node.question_id)], lookFixture({ parts: [node] }), 1280, async page => {
    await withPrices(page, node.question_id, node);
    if (css) await page.addStyleTag({ content: css });
    return page.evaluate(root => { const d = (globalThis as any).document; return [d.querySelector(root + " .l9-plans").className, ...[...d.querySelectorAll(root + " [data-l9-plan]")]
      .map((e: any) => { const b = e.getBoundingClientRect(); return `${Math.round(b.width)}x${Math.round(b.height)}`; })].join(" "); }, ROOT(node.question_id));
  });
  const drawn = await sizes(n, "");
  expect(drawn).not.toContain("l9-cards");
  expect(drawn).toBe(await sizes(plain, ".l9-plans{display:flex!important;flex-direction:row!important}"));
}, TIMEOUT);

// The distance between a question's label and its box is the question's own: a space around the question leaves it as it is.
describe.each(WIDTHS)("a space around a question leaves the distance between its label and its box, at %i", width => {
  const asCars = (type: string) => (n: Obj) => { carButtons(n); n.type = type; };
  const plain = (n: Obj) => { n.props = {}; }, CARD_GAP = width === 390 ? 12 : 18; // the fixture's number has a unit switch; a plain one is meant
  const KINDS: [name: string, entry: string, role: string, on?: (n: Obj) => void][] = [
    ...["date", "number", "email", "phone", "zip", "free-text", "amount"].map((kind): [string, string, string, typeof plain] => [kind, `part-${kind}`, "input", plain]),
    ["car, drop-down", "part-car", "answer_list"], ["car, buttons", "part-car", "answer_list", asCars("ButtonAnswerGroup")], ["car, cards", "part-car", "answer_list", asCars("IconCardAnswerGrid")],
    ["car model, drop-down", "part-car", "answer_list", n => put(n, "props.vehicle_asks", "model")], ["car model, field", "part-car", "input", n => put(n, "props.vehicle_asks", "model")],
  ];
  it.each(KINDS)("%s", async (name, entry, role, on) => {
    const drawn = async (place: "none" | "older" | "look") => {
      const parts = ["part-text", entry, "part-text"].map(e => part(e, serial++)), n = parts[1]!;
      on?.(n); put(n, "props.label", "Words of label");
      if (place === "older") put(n, "props.dyn.spacing.space_above_below", "xl");
      if (place === "look") n.look = { [role]: { "place.above": "xl", "place.below": "xl" } };
      return onPage([ROOT(n.question_id)], lookFixture({ parts }), width, page => page.evaluate(ids => {
        const d = (globalThis as any).document, [above, el, below] = ids.map(id => d.querySelector(id)), box = (e: any) => e.getBoundingClientRect();
        const words = [...d.querySelectorAll(".lg-label")].find((e: any) => e.textContent === "Words of label" && e.getClientRects().length);
        if (!words) return ["no label"];
        const inner = box([...el.querySelectorAll("select,input,.lg-answer-group,.lg-card-grid")].find((e: any) => box(e).height > 1) ?? el);
        return [box(words).top - box(above).bottom, inner.top - box(words).bottom, box(below).top - inner.bottom].map(Math.round);
      }, parts.map(p => ROOT(p.question_id))));
    };
    const none = await drawn("none"), own = [32, /^(?:car|amount)/.test(name) ? CARD_GAP : 4, 32];
    expect(none[1], "without a space").toBe(own[1]);
    expect({ none, older: await drawn("older"), look: await drawn("look") }).toEqual({ none, older: own, look: own });
  }, TIMEOUT);
});

describe.each(WIDTHS)("a car question as buttons stands from its look as from its older place, at %i", width => {
  it.each([["no words", []], ["a label and a help line", ["label", "helper"]]] as [string, string[]][])("%s", async (_name, words) => {
    const drawn = async (place: "older" | "look") => {
      const parts = ["part-text", "part-car", "part-text"].map(e => part(e, serial++)), n = parts[1]!;
      carButtons(n); delete n.props.label; for (const word of words) put(n, `props.${word}`, `Words of ${word}`);
      if (place === "older") put(n, "props.dyn.spacing.space_above_below", "xl"); else n.look = { answer_list: { "place.above": "xl", "place.below": "xl" } };
      return onPage([ROOT(n.question_id)], lookFixture({ parts }), width, page => page.evaluate(ids => {
        const [above, el, below] = ids.map(id => (globalThis as any).document.querySelector(id).getBoundingClientRect());
        return [el.top - above.bottom, below.top - el.bottom].map(Math.round);
      }, parts.map(p => ROOT(p.question_id))));
    };
    const older = await drawn("older");
    if (!words.length) expect(older).toEqual([32, 32]);
    expect(await drawn("look")).toEqual(older);
  }, TIMEOUT);
});

describe.each([[390, 12], [1280, 18]] as const)("a car question to type in (no list of cars): its own space goes around its label and its box, at %i", (width, gap) => {
  const spaces = (...roles: string[]) => (n: Obj) => { n.look = Object.fromEntries(roles.map(role => [role, { "place.above": "xl", "place.below": "xl" }])); };
  const older = (n: Obj) => put(n, "props.dyn.spacing.space_above_below", "xl");
  it.each<[string, (n: Obj) => void, boolean?]>([["older place", older], ["input", spaces("input")], ["answer list", spaces("answer_list")], ["both", spaces("input", "answer_list")], ["slot", spaces("slot")],
    ["buttons, older place", older, true], ["buttons, answer list", spaces("answer_list"), true]])("%s", async (_name, set, buttons) => {
    const parts = ["part-text", "part-car", "part-text"].map(entry => part(entry, serial++)), n = parts[1]!;
    if (buttons) carButtons(n);
    put(n, "props.label", "Words of label"); set(n);
    carList = false;
    try {
      expect(await onPage([ROOT(n.question_id)], lookFixture({ parts }), width, page => page.evaluate(ids => {
        const d = (globalThis as any).document, [above, el, below] = ids.map(id => d.querySelector(id)), box = (e: any) => e.getBoundingClientRect();
        const field = box(el.querySelector("[data-lg-vtext]") ?? el), words = box([...d.querySelectorAll(".lg-label")].find((e: any) => e.textContent === "Words of label"));
        return [el.querySelectorAll("select").length, ...[words.top - box(above).bottom, field.top - words.bottom, box(below).top - field.bottom].map(Math.round)].join(" / ");
      }, parts.map(p => ROOT(p.question_id))))).toBe(`0 / 32 / ${gap} / 32`);
    } finally { carList = true; }
  }, TIMEOUT);
});
