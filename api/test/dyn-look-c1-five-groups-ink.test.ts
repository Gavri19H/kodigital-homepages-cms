// Five groups: the words of a plan's badge stay readable on the colour a look gives it. By the CSS, no browser;
// dyn-look-c1-five-groups-ink-browser asks the drawn page.
import { expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import "../src/admin/router";
import { lookCss } from "../src/public/leadgen/look/css";
import { badgeColours } from "../src/public/leadgen/dynamic/l9/badge";

const AT = { mobileMax: 639, desktopMin: 1024 } as never, css = (looks: object, partScope?: string) => lookCss("#x", looks as never, AT, partScope ? { partScope } as never : {});
it("a badge filled with a theme colour takes the ink picked for that colour; an own colour black or white; a stored badge text colour wins", () => {
  const part = '[data-lg-look="q"]', ink = (fill: string) => /--lg-dyn-ink-checkout-badge:([^}]*)\}/.exec(css({ chip: { "box.fill.colour": fill } }, part))?.[1];
  expect(ink("accent")).toBe("var(--lg-dyn-own-badge-ink,var(--lg-dyn-ink-on-accent))");
  expect(ink("#FFFFFF")).toMatch(/^var\(--lg-dyn-own-badge-ink,#?\w+\)$/);
  expect(css({ chip: { "box.fill.colour": "accent", "text.colour": "error" } }, part)).not.toContain("--lg-dyn-ink-checkout-badge");
  expect(badgeColours({ badge_text_colour: "own_112233" }).find(([name]) => name === "--lg-dyn-own-badge-ink")?.[1]).toBe("#112233");
  expect(badgeColours({ badge_colour: "accent" }).find(([name]) => name === "--lg-dyn-own-badge-ink")?.[1]).toBeUndefined();
});
