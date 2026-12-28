// T335.2. Story slides, Full-screen photo: the canvas's copy of the choice of shade and ink against the visitor's own pack.
import { afterEach, expect, it, vi } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { photoColours, storyPhotoCss } from "../src/public/leadgen/dynamic/story/photo-colours";
import { miniDocument } from "./helpers/mini-dom";

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

const palettes: Record<string, Record<string, string>> = {
  light: { page_background: "#f5f7fa", text_primary: "#192836" },
  dark: { page_background: "#101820", text_primary: "#f4f6f8" },
  "low contrast": { page_background: "#777777", text_primary: "#888888" },
  "low contrast, clearer card and border": { page_background: "#cdd2d3", text_primary: "#d2d5d6", card_background: "#ffffff", border: "#000000" },
  "low contrast, dark": { page_background: "#202020", text_primary: "#303030", accent: "#ffee00", brand_primary: "#000011" },
};
const rolesOf = (palette: Record<string, string>) => resolveTokens(getFunnelDesign(), { version: 1, palette }).roles;

async function visitorsChoice(roles: Record<string, string>) {
  const doc = miniDocument('<html><head></head><body><div data-lg-dyn="Story"><div data-lg-story-slide><img src="/a.png"><p data-lg-story-text>A</p></div></div></body></html>');
  const host = doc.querySelector('[data-lg-dyn="Story"]')!;
  Object.assign(host.style, { setProperty(name: string, value: string) { host.style[name] = value; } });
  const browser = { addEventListener: vi.fn(),
    getComputedStyle: () => ({ getPropertyValue: (name: string) => roles[name.replace("--lg-dyn-role-", "")] ?? "" }) };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/story/client/pack");
  const runtime = (browser as typeof browser & { __LG_DYN__: { c(name: string, ...args: unknown[]): unknown } }).__LG_DYN__;
  const part = { type: "Story", question_id: "s", props: { slides: [{ text: "A", picture: "a.png", time: 3 }], look: "full_screen_photo" } };
  expect(runtime.c("renderComponent", part, host)).toBe(true);
  return { shade: host.style["--lg-story-photo-shade"], ink: host.style["--lg-story-photo-ink"] };
}

it.each(Object.keys(palettes))("%s: the same shade and ink as the visitor's pack", async name => {
  const roles = rolesOf(palettes[name]!), visitor = await visitorsChoice(roles);
  expect(visitor.shade).toMatch(/^var\(--lg-dyn-role-/);
  expect(photoColours(roles)).toEqual(visitor);
});

it("writes the two colours only for Story slides with a full-screen photo", () => {
  const roles = rolesOf(palettes.dark!), slides = [{ text: "A", picture: "a.png" }];
  const css = (type: string, props: unknown) => storyPhotoCss([{ type, props }], roles);
  expect(css("Story", { look: "full_screen_photo", slides })).toBe(":root{--lg-story-canvas-shade:var(--lg-dyn-role-page_background,var(--lg-role-page_background));" +
    "--lg-story-canvas-ink:var(--lg-dyn-role-text_primary,var(--lg-role-text_primary))}");
  for (const props of [{ look: "card", slides }, { slides }, { look: "full_screen_photo", slides: [{ text: "A" }] }, { look: "full_screen_photo" }, undefined]) expect(css("Story", props)).toBe("");
  expect(css("Visual", { look: "full_screen_photo", slides })).toBe("");
});
