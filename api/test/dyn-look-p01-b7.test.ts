// P01 B7, S0 2216–2217. Read the visitor's boxes and the planner's actual funnel PUT.
import { createHash } from "node:crypto";
import { chromium, type Browser, type Locator, type Page } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { load, VIEWPORTS, WIDTHS, type Width } from "../scripts/dyn-look/check7";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { lookSaveRequests, planLookSave, type Looks } from "../src/public/leadgen/look/index";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { setup, teardown, type Check7Harness } from "./helpers/dyn-look-check7-pages";

const TIMEOUT = 120_000;
const PARTS = ["name", "address", "amount", "dropdown", "email", "phone", "date",
  "button", "get-app", "card", "picture-answers"] as const;
const FIELDS = ["email", "free-text", "phone", "zip", "number", "date", "dropdown", "amount"] as const;
type Part = typeof PARTS[number] | typeof FIELDS[number];
type Overrides = LeadgenComponentNode["design_overrides"];
type FieldOptions = { inside?: boolean; props: Record<string, string> };

let browser: Promise<Browser> | undefined;
afterAll(async () => {
  await (await browser?.catch(() => undefined))?.close();
  await teardown();
}, TIMEOUT);

// Check 7 stores one Studio tile per section, preceded by a heading. Open just that
// section as the first screen so the visitor runtime decorates its actual controls.
function draw(h: Check7Harness, part: Part, looks?: Looks, overrides?: Overrides, field?: FieldOptions): string {
  const input = structuredClone(h.everyPart!.input);
  const screen = input.sections.find(s => s.section.section_name === `part-${part}`)!;
  input.sections = [{ ...screen, position: 0 }];
  delete input.pages;
  const content = JSON.parse(screen.section.content_json) as { components: LeadgenComponentNode[] };
  const node = content.components[1]!;
  if (overrides) {
    // B7-7 uses a part look on the original control, without the Number unit proxy.
    if (part === "number") delete node.props?.dyn;
    node.design_overrides = overrides;
    node.look = looks;
  } else if (part === "phone" || part === "date") {
    const dyn = part === "date" ? { input_look: { clear_button_box: true } }
      : { phone_country: { country: { picker: "flag_and_code", starts_in: "united_states",
        countries_offered: [{ iso: "US", pattern: "nanp" }, { iso: "IL", pattern: "il" }] } } };
    node.props = { ...node.props, dyn };
  }
  if (field) node.props = { ...node.props, ...field.props };
  if (field || overrides || part === "phone" || part === "date") {
    expect(validateSectionContent(content, "button").errors, part).toEqual([]);
    screen.section.content_json = JSON.stringify(content);
  }
  const record: ThemeRecord = {
    id: h.themeId, name: "Sample",
    roles: { brand_primary: "#284460", accent: "#294FB7", error: "#C53142", success: "#168248",
      page_bg: "#FFFFFF", card: "#FFFFFF", text: "#202030" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded", field_focus_role: "accent",
      ...(part === "email" && !overrides && !field && { field_look: "underline" }),
      ...(field?.inside && { field_label: "inside_field" }) },
  };
  input.funnel.theme_json = JSON.stringify({ theme_id: h.themeId, engine: "dyn", looks: overrides ? undefined : looks });
  return h.today.page(input, record);
}

// load serves the local engine and packs (including the country picker and date
// controls). All remaining requests stay offline, including fonts and pictures.
async function visit<T>(width: Width, part: Part, looks: Looks | undefined, read: (page: Page) => Promise<T>,
  overrides?: Overrides, field?: FieldOptions) {
  const html = draw(await setup(), part, looks, overrides, field);
  const page = await (await (browser ??= chromium.launch())).newPage({ viewport: VIEWPORTS[width] });
  try {
    page.setDefaultTimeout(5_000);
    await page.route("**/*", route => route.fulfill({ status: 404, body: "" }));
    await load(page, html, Object.keys(looks ?? {})[0] ?? "");
    return await read(page);
  } finally { await page.close(); }
}

async function visible(page: Page, selector: string) {
  const element = page.locator(`[data-lg-section] ${selector}`).first();
  await element.waitFor({ state: "visible" });
  return element;
}

// The API TypeScript project has no DOM lib. Read only resolved CSS on the visible element.
function style(element: Locator, ...properties: string[]): Promise<string[]> {
  return element.evaluate((el: any, names) => {
    const css = el.ownerDocument.defaultView.getComputedStyle(el);
    return names.map(name => css.getPropertyValue(name));
  }, properties);
}

const DROPDOWN = "select.lg-dropdown";
const AMOUNT = "input.lg-currency-input";
const CORNERS = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"];
const SPACE = { "place.above": 23, "place.below": 29 };

async function checkBorder(field: Locator) {
  await field.blur();
  const [rest] = await style(field, "border-color");
  await field.focus();
  expect(await field.evaluate((el: any) => el.matches(":focus"))).toBe(true);
  const [focus] = await style(field, "border-color");
  await field.blur();
  await field.evaluate((el: any) => el.setAttribute("aria-invalid", "true"));
  const [wrong] = await style(field, "border-color");
  expect({ rest, focus, wrong }).toEqual({
    rest: "rgb(120, 81, 169)", focus: "rgb(41, 79, 183)", wrong: "rgb(197, 49, 66)",
  });
}

for (const width of WIDTHS) {
  describe(`B7-1 · field border at ${width} (2208)`, () => {
    for (const [part, selector] of [
      ["name", ".lg-name-group input.lg-input"], ["address", ".lg-address input.lg-input"],
      ["amount", AMOUNT], ["dropdown", DROPDOWN],
    ] as const) {
      it(`${part} shows the pick at rest, then the focus and wrong-answer colours`, async () => {
        await visit(width, part, { input: { "box.border.colour": "#7851A9" } }, async page => {
          await checkBorder(await visible(page, selector));
        });
      }, TIMEOUT);
    }
  });

  describe(`B7-2 · field edges at ${width} (2215.2)`, () => {
    it("underline keeps square ends and only the bottom line", async () => {
      const input = { "box.corners.all": 19, "box.border.width": 3, "box.border.style": "solid" };
      await visit(width, "email", { input }, async page => {
        const field = await visible(page, 'input[type="email"].lg-input');
        const corners = await style(field, ...CORNERS);
        const sides = await style(field, "border-top-style", "border-right-style", "border-bottom-style", "border-left-style");
        const [line] = await style(field, "border-bottom-width");
        expect(parseFloat(line!)).toBeGreaterThan(0);
        expect({ corners, sides }).toEqual({
          corners: ["0px", "0px", "0px", "0px"], sides: ["none", "none", "solid", "none"],
        });
      });
    }, TIMEOUT);

    for (const [part, props, top, bottom] of [
      ["email", { label: "Email", icon: "lock" }, "22px", "4px"],
      ["name", {}, "22px", "4px"],
      ["dropdown", { label: "Choose" }, "22px", "4px"],
      ["email", {}, "5px", "5px"],
    ] as const) {
      it(`${part} with inside labels enabled keeps ${top} above and ${bottom} below`, async () => {
        await visit(width, part, { input: { "box.pad.top": 5, "box.pad.bottom": 5 } }, async page => {
          const field = await visible(page, part === "dropdown" ? DROPDOWN : "input.lg-input");
          expect(await style(field, "padding-top", "padding-bottom")).toEqual([top, bottom]);
        }, undefined, { inside: true, props });
      }, TIMEOUT);
    }

    for (const [icon, left] of [["lock", "42px"], ["none", "12px"]] as const) {
      it(`email with icon ${icon} keeps ${left} on the left`, async () => {
        await visit(width, "email", { input: { "box.pad.left": 12 } }, async page => {
          if (icon === "lock") await visible(page, ".lg-field-box > .lg-field-icon");
          expect(await style(await visible(page, "input.lg-input"), "padding-left")).toEqual([left]);
        }, undefined, { props: { icon } });
      }, TIMEOUT);
    }

    it("phone and its country picker have square corners along their shared edge", async () => {
      await visit(width, "phone", { input: { "box.corners.all": 19 } }, async page => {
        const country = await visible(page, ".l1-phone-country > select.lg-input");
        const number = await visible(page, ".l1-phone-country input.lg-input");
        expect({ country: await style(country, ...CORNERS), number: await style(number, ...CORNERS) }).toEqual({
          country: ["19px", "0px", "0px", "19px"], number: ["0px", "19px", "19px", "0px"],
        });
      });
    }, TIMEOUT);

    // The free side still takes the pick. The opposite side must clear the decoration.
    for (const [part, selector, detail, left, right] of [
      ["dropdown", DROPDOWN, "arrow", "5px", "40px"],
      ["amount", AMOUNT, "$ prefix", "32px", "5px"],
      ["date", ".l1-date-box > input.lg-input", "calendar and in-box button", "5px", "44px"],
    ] as const) {
      it(`${part} leaves room for the ${detail}`, async () => {
        await visit(width, part, { input: { "box.pad.left": 5, "box.pad.right": 5 } }, async page => {
          const field = await visible(page, selector);
          if (part === "date") {
            await field.fill("2000-01-01");
            await visible(page, ".l1-date-box > button");
          }
          if (part === "amount") expect(await (await visible(page, ".lg-currency-prefix")).textContent()).toBe("$");
          if (part === "dropdown") expect(await style(field, "background-image")).not.toEqual(["none"]);
          expect(await style(field, "padding-left", "padding-right")).toEqual([left, right]);
        });
      }, TIMEOUT);
    }
  });

  describe(`B7-3 · space above and below at ${width} (2208, 2210)`, () => {
    for (const [part, role, selector, padding, list] of [
      ["button", "button", "button.lg-continue", "14px", null],
      ["get-app", "button", ".lg-get-app-badge", "8px", ".lg-get-app"],
      ["card", "info_card", ".lg-card-panel", "24px", null],
      ["dropdown", "input", DROPDOWN, "15px", null],
    ] as const) {
      it(`${part} keeps its ${padding} top and bottom padding and its height`, async () => {
        const measure = (spaced: boolean) => visit(width, part, spaced ? { [role]: SPACE } : undefined, async page => {
          const box = await visible(page, selector);
          if (spaced) await checkSpace(page, box, list);
          return { padding: await style(box, "padding-top", "padding-bottom"),
            height: Math.round((await box.boundingBox())!.height) };
        });
        const before = await measure(false);
        const after = await measure(true);
        const height = before.height;
        const expected = { padding: [padding, padding], height };
        expect({ before, after }).toEqual({ before: expected, after: expected });
      }, TIMEOUT);
    }
  });

  it(`B7-4 · answer_card keeps its inner space and picture drawing at ${width}`, async () => {
    const measure = (spaced: boolean) => visit(width, "picture-answers", spaced ? { answer_card: SPACE } : undefined, async page => {
      const card = await visible(page, ".lg-card-grid > .lg-card");
      if (spaced) await checkSpace(page, card, ".lg-card-grid");
      const box = (await card.boundingBox())!;
      const inside = async (selector: string) => {
        const child = (await card.locator(selector).boundingBox())!;
        return [child.x - box.x, child.y - box.y, child.width, child.height];
      };
      return {
        padding: await style(card, "padding-top", "padding-right", "padding-bottom", "padding-left"),
        paint: await style(card, "border", "border-radius", "background-color", "box-shadow"),
        size: [box.width, box.height], picture: await inside(".lg-card-img"), label: await inside(".lg-card-title"),
      };
    });
    const before = await measure(false);
    expect(parseFloat(before.padding[0]!)).toBeGreaterThan(0);
    expect(parseFloat(before.padding[2]!)).toBeGreaterThan(0);
    expect(await measure(true)).toEqual(before);
  }, TIMEOUT);
}

// Listed elements put the space above on the list. Check both sides so dropping
// the whole look cannot pass an inner-space comparison.
async function checkSpace(page: Page, box: Locator, list: string | null) {
  const top = list ? await visible(page, list) : box;
  expect(await style(top, "margin-top")).toEqual(["23px"]);
  expect(await style(box, "margin-bottom")).toEqual(["29px"]);
}

describe("B7-5 · Part defaults / Buttons / Background (2213.1)", () => {
  function save(other: { padding_px?: number }) {
    const plan = planLookSave({
      scope: "funnel", targetId: "sample", rows: MAP_ROWS,
      current: { theme: { theme_id: "thm_x", button_defaults: { background_role: "accent", ...other } } },
      control: { id: "part-defaults/buttons/background", value: "accent" },
    });
    const requests = lookSaveRequests(plan);
    expect(requests.map(r => [r.method, r.url])).toEqual([["PUT", "/api/admin/leadgen/funnels/sample/theme"]]);
    return requests[0]!.body;
  }

  const looks = { button: { "box.fill.colour": "accent" } };
  it("sends button_defaults: null when the background was its last value", () => {
    expect(save({})).toStrictEqual({ theme_json: { theme_id: "thm_x", button_defaults: null, looks } });
  });

  it("keeps the group's remaining padding", () => {
    expect(save({ padding_px: 12 })).toStrictEqual({
      theme_json: { theme_id: "thm_x", button_defaults: { padding_px: 12 }, looks },
    });
  });
});

it("B7-6 · without a stored look the same parts emit byte-identical CSS", async () => {
  const h = await setup();
  const sheets = PARTS.map(part => {
    const html = draw(h, part);
    return [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(match => match[1]);
  });
  // Full, unnormalised visitor sheets on 83b999355. Preserve sheet and part boundaries.
  expect(createHash("sha256").update(JSON.stringify(sheets)).digest("hex"))
    .toBe("59afadd48f78315e271f3b2ae0d50ed35d89b2d8e004ab54bce02ba434ebef37");
}, TIMEOUT);

for (const width of WIDTHS) {
  describe(`B7-7 · part looks with old field settings at ${width}`, () => {
    for (const part of FIELDS) {
      for (const [setting, size, height] of [
        // Amount ignores old Height and uses the theme's medium minimum.
        ["Small", { height: "small" }, part === "amount" ? 52 : 44],
        ["Large", { height: "large" }, part === "amount" ? 52 : 60],
        ["cleared Small", {}, 44],
      ] as const) {
        it(`${part} with ${setting} draws 5px above and below at ${height}px high`, async () => {
          // Clearing Small moves its minimum to the part look and leaves size: {}.
          const input = { "box.pad.top": 5, "box.pad.bottom": 5,
            ...(!("height" in size) && { "size.min_height": 44 }) };
          await visit(width, part, { input }, async page => {
            const field = await visible(page, part === "dropdown" ? DROPDOWN : part === "amount" ? AMOUNT : "input.lg-input");
            expect({
              padding: await style(field, "padding-top", "padding-bottom"),
              height: Math.round((await field.boundingBox())!.height),
            }).toEqual({ padding: ["5px", "5px"], height });
          }, { size });
        }, TIMEOUT);
      }
    }

    it("dropdown with old pill corners draws four 9px corners", async () => {
      await visit(width, "dropdown", { input: { "box.corners.all": 9 } }, async page => {
        expect(await style(await visible(page, DROPDOWN), ...CORNERS)).toEqual(["9px", "9px", "9px", "9px"]);
      }, { corners: "pill" });
    }, TIMEOUT);

    it("email with Small keeps the rest, focus and wrong-answer colours", async () => {
      await visit(width, "email", { input: { "box.border.colour": "#7851A9" } }, async page => {
        await checkBorder(await visible(page, 'input[type="email"].lg-input'));
      }, { size: { height: "small" } });
    }, TIMEOUT);
  });
}
