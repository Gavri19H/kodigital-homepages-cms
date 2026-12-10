// P09 (full editor): the visitor pack of the pop-up section's own settings (dynamic/r6-p09/client/pack.ts), bundled
// as the runtime builder bundles it, booted on the walk-fit pop-up config shape (quote 17 rule crvvvtxe opens
// lgs_01M9B070HTZ5X67TMQZZR5MCEV over screen lgs_01M9B02DRBMZ4VQ2PCVJHZFXV9).
import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { miniDocument } from "./helpers/mini-dom";

const popup = "lgs_01M9B070HTZ5X67TMQZZR5MCEV";
const screen = "lgs_01M9B02DRBMZ4VQ2PCVJHZFXV9";
let js = "";
beforeAll(async () => {
  const result = await build({ entryPoints: [new URL("../src/public/leadgen/dynamic/r6-p09/client/pack.ts", import.meta.url).pathname],
    bundle: true, format: "iife", target: "es2020", write: false, logLevel: "silent" });
  js = result.outputFiles[0]!.text;
}, 120_000);

function boot(part: Record<string, unknown> | undefined) {
  const document = miniDocument(`<head></head><div class="lg-dyn-popup-host"><section data-lg-section data-lg-section-id="${popup}"></section></div>`);
  const hooks: Record<string, (...args: unknown[]) => unknown> = {};
  const emitted: [string, Record<string, unknown>][] = [];
  const runtime = {
    register: (_lane: string, h: Record<string, (...args: unknown[]) => unknown>) => Object.assign(hooks, h),
    emit: (moment: string, props: Record<string, unknown>) => { emitted.push([moment, props]); },
  };
  const next = vi.fn();
  const config = { sections: [
    { section_public_id: screen, components: [] },
    { section_public_id: popup, display_mode: "popup", components: [], ...(part && { dyn: { popup_part: part } }) },
  ] };
  const window = { __LG_DYN__: runtime };
  runInNewContext(js, { window, document, CSS: { escape: (s: string) => s } });
  hooks.boot!({ config, next, answers: () => ({}), current: () => 0, sectionEl: () => null, goTo: vi.fn() });
  return { document, hooks, emitted, runtime, next, config };
}

it("draws the stored look on the open dialog's pop-up section, and nothing for an untouched pop-up", () => {
  const plain = boot(undefined);
  expect(plain.document.getElementById("lg-r6-p09")!.textContent).toBe("");
  const set = boot({ button_look: "outline", width: "s", appear: "pop", leave: "drop", close: "none" });
  const css = set.document.getElementById("lg-r6-p09")!.textContent;
  expect(css).toContain(`.lg-dyn-popup-host > [data-lg-section][data-lg-section-id="${popup}"]{max-width:min(320px`);
  expect(css).toContain("@keyframes lg-r6p09-pop");
  expect(css).toContain(`.lg-dyn-popup-closing > [data-lg-section][data-lg-section-id="${popup}"]{animation:lg-r6p09-drop`);
  expect(css).toContain("[data-lg-dyn-popup-x]{display:none!important}");
});

it("Use this look for every part of this kind: another pop-up without its own look takes it", () => {
  const document = boot({ funnel_look: true, button_look: "soft" });
  expect(document.document.getElementById("lg-r6-p09")!.textContent).toContain("color-mix(in srgb");
});

it("names the pop-up in its moments (Name in reports)", () => {
  const ui = boot({ name: "Loader question 1" });
  ui.runtime.emit("popup_shown", { popup, rule: "crvvvtxe", source: "time_on_screen" });
  ui.runtime.emit("popup_shown", { popup: "lgs_other_popup", source: "button" });
  expect(ui.emitted).toEqual([
    ["popup_shown", { popup, rule: "crvvvtxe", source: "time_on_screen", popup_name: "Loader question 1" }],
    ["popup_shown", { popup: "lgs_other_popup", source: "button" }],
  ]);
});

it("After an answer › Go to a screen: an answered pop-up continues to the chosen screen; a closed one does not", async () => {
  const ui = boot({ go_to: screen });
  ui.runtime.emit("popup_closed", { popup, reason: "x" });
  await Promise.resolve();
  expect(ui.next).not.toHaveBeenCalled();
  ui.runtime.emit("lg-dyn-popup-ended", { popup, reason: "answer" });
  // A Continue held behind the pop-up waits for the chosen screen.
  expect(ui.hooks.beforeNext!()).toBe(false);
  await Promise.resolve();
  expect(ui.next).toHaveBeenCalledWith(screen);
  expect(ui.hooks.beforeNext!()).toBeUndefined();
});

it("Close button › × top right adds the dialog's close control when the theme hides it, and removes it on leave", () => {
  const ui = boot({ close: "top_right" });
  const el = ui.document.querySelector(`[data-lg-section-id="${popup}"]`)!;
  const section = ui.config.sections[1]!;
  ui.hooks.screenEnter!(1, section, el);
  expect(el.querySelectorAll("[data-lg-dyn-popup-x]")).toHaveLength(1);
  ui.hooks.screenLeave!(1, section);
  expect(el.querySelectorAll("[data-lg-dyn-popup-x]")).toHaveLength(0);
});
