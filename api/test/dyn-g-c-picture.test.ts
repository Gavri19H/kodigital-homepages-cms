import { afterEach, expect, it, vi } from "vitest";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

afterEach(() => vi.unstubAllGlobals());

it("layers the first authored picture behind all other parts without cloning them", async () => {
  ensureDynamicRegistered();
  const photo = { type: "ImageBlock" as const, question_id: "photo", props: { logoMediaId: "pictures/day.jpg" } };
  const node = { type: "Stack" as const, question_id: "hero", props: { dyn: { over_picture: { picture: "first" }, pull_up: { step: "lg" } } },
    children: [{ type: "TextBlock" as const, question_id: "intro", props: { text: "Morning" } },
      { ...photo, layout: { nudge_x: 3 } }, { ...photo, question_id: "badge" }] };
  const doc = miniDocument(`<html><head></head><body>${renderSectionComponents([node], getFunnelDesign())}</body></html>`);
  vi.stubGlobal("document", doc);
  function mount(el: MiniNode) {
    Object.defineProperty(el, "parentElement", { get: () => el.parentNode });
    return el;
  }
  doc.root.all().forEach(mount);
  const create = doc.createElement;
  doc.createElement = tag => mount(create(tag));
  const host = doc.querySelector('[data-question-id="hero"]')!;
  const background = doc.querySelector('[data-question-id="photo"]')!;
  const { pictureHooks } = await vi.importActual<{
    pictureHooks: { decorateComponent(comp: object, el: MiniNode): void };
  }>("../src/public/leadgen/dynamic/l3/client/picture");
  const hydrate = () => pictureHooks.decorateComponent(toPublicComponent(node), host);
  hydrate();
  hydrate();
  expect(host.getAttribute("style")).toContain("var(--lg-space-lg)");
  expect(background.closest("[data-lg-picture-background]")).toBeTruthy();
  expect(host.querySelectorAll("[data-lg-picture-content]")).toHaveLength(1);
  expect(host.querySelector("[data-lg-picture-content]")?.querySelectorAll("[data-question-id]").map(el => el.getAttribute("data-question-id")))
    .toEqual(["intro", "badge"]);
  expect(host.querySelectorAll("img")).toHaveLength(2);
});

it("saves Over picture alone and refuses it together with Slides or Collapsible", async () => {
  const { validateSectionContent } = await import("../src/public/leadgen/components/content-schema");
  ensureDynamicRegistered();
  const stack = (dyn: object) => ({ type: "Stack" as const, question_id: "hero", props: { dyn },
    children: [{ type: "TextBlock" as const, question_id: "intro", props: { text: "Morning" } }] });
  expect(validateSectionContent({ components: [stack({ over_picture: { picture: "first" } })] }).ok).toBe(true);
  expect(validateSectionContent({ components: [stack({ over_picture: { picture: "first" }, show_as: { mode: "slides" } })] }).ok)
    .toBe(false);
});
