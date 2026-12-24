// Five groups, points 3 to 5: words stay readable where a look colours what stands behind them. By the CSS and the drawers' own marks, no browser;
// dyn-look-c1-five-groups-ink-browser asks the drawn page.
import { expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import "../src/admin/router";
import { lookCss } from "../src/public/leadgen/look/css";
import { badgeColours } from "../src/public/leadgen/dynamic/l9/badge";

const AT = { mobileMax: 639, desktopMin: 1024 } as never, css = (looks: object, partScope?: string) => lookCss("#x", looks as never, AT, partScope ? { partScope } as never : {});
/** What the rules say for the chart's box, by property. */
const box = (sheet: string) => Object.fromEntries([...sheet.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, sel]) => /div\.lg-dyn-visual--line/.test(sel!) && !/ svg|\[data-lg|> div/.test(sel!.split(",")[0]!))
  .flatMap(([, , body]) => body!.split(";").map(d => { const i = d.indexOf(":", d.startsWith("--") ? 2 : 0); return [d.slice(0, i), d.slice(i + 1).replace("!important", "")]; })));
const DARK = "#101820", WHITE = "#FFFFFF";

it("3: a fill alone colours the drawing, never the box; beside a label colour the box is painted as it was on the live page", () => {
  const alone = box(css({ chart_drawing: { "box.fill.colour": DARK } }));
  expect(alone["--lg-dyn-visuals-fill"]).toBe(DARK);
  expect([alone["background-color"], alone["background-image"], alone.background]).toEqual([undefined, undefined, undefined]);
  const both = box(css({ chart_drawing: { "box.fill.colour": DARK }, chart_label: { "text.colour": WHITE } }));
  expect(both.background).toBe("var(--lg-dyn-chart-box,none)");
  expect(both["--lg-dyn-chart-box"]).toBe(DARK);
});
it("3: a gradient paints the box beside a label colour only", () => {
  const fill = { "box.fill.type": "gradient", "box.fill.colour": DARK, "box.fill.colour2": "#203040", "box.fill.angle": 90 };
  const alone = box(css({ chart_drawing: fill }));
  expect([alone["background-image"], alone.background]).toEqual([undefined, undefined]);
  expect(box(css({ chart_drawing: fill, chart_label: { "text.colour": WHITE } }))["--lg-dyn-chart-box"]).toBe(`linear-gradient(90deg, ${DARK}, #203040)`);
  expect(css({ info_card: fill }), "every other box keeps its gradient").toContain("background-image:linear-gradient(");
});
it("4: a badge filled with a theme colour takes the ink picked for that colour; an own colour black or white; a stored badge text colour wins", () => {
  const part = '[data-lg-look="q"]', ink = (fill: string) => /--lg-dyn-ink-checkout-badge:([^}]*)\}/.exec(css({ chip: { "box.fill.colour": fill } }, part))?.[1];
  expect(ink("accent")).toBe("var(--lg-dyn-own-badge-ink,var(--lg-dyn-ink-on-accent))");
  expect(ink("#FFFFFF")).toMatch(/^var\(--lg-dyn-own-badge-ink,#?\w+\)$/);
  expect(css({ chip: { "box.fill.colour": "accent", "text.colour": "error" } }, part)).not.toContain("--lg-dyn-ink-checkout-badge");
  expect(badgeColours({ badge_text_colour: "own_112233" }).find(([name]) => name === "--lg-dyn-own-badge-ink")?.[1]).toBe("#112233");
  expect(badgeColours({ badge_colour: "accent" }).find(([name]) => name === "--lg-dyn-own-badge-ink")?.[1]).toBeUndefined();
});
it("5: the marker's words without a bubble take the label colour, those on a bubble keep its ink", () => {
  const sheet = css({ chart_label: { "text.colour": WHITE, "text.size": 20 } }), rules = [...sheet.matchAll(/([^{}]*)\{([^{}]*)\}/g)];
  const of = (mark: RegExp) => rules.filter(([, sel]) => sel!.split(",").some(s => mark.test(s))).map(([, , body]) => body).join(";");
  expect(of(/\[data-lg-dyn-scale-pill\]\[data-lg-dyn-scale-plain\]$/)).toMatch(/(^|;)color:#FFFFFF/);
  expect(of(/\[data-lg-dyn-scale-pill\]$/)).not.toMatch(/(^|;)color:/);
  expect(of(/\[data-lg-dyn-scale-pill\]$/)).toContain("font-size:20px");
});
