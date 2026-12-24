import { require as requireTypeScript } from "tsx/cjs/api";
import { afterEach, expect, it, vi } from "vitest";
import { frameBackExtrasRules } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import type { ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-types";
import { lookCss } from "../src/public/leadgen/look/css";
import type { LookValues } from "../src/public/leadgen/look/shape";
import { baseTree } from "./helpers/dyn-look-base";
import { computedStyle, parseDom, rulesFor } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

afterEach(() => vi.unstubAllGlobals());

const classes = "lg-frame-region lg-frame-progress lg-frame-progress--with-back";
type Client = { progressHooks(): { boot(engine: object): void; screenEnter(): void } };

async function frame(kind: "dyn_sections" | "dyn_counter", values: LookValues, client?: Client, frameCss = "") {
  const ids = ["a", "b", "c"];
  const doc = miniDocument(`<html><head></head><body><main id="lg-funnel-root">
    <div data-frame-region="progress" class="${classes}">
      <div data-frame-region="back"><button class="lg-back" data-lg-back hidden></button></div>
      <div class="lg-frame-progress-main"><div data-lg-dyn-progress="${kind}"></div></div>
    </div>
    ${ids.map((id, i) => `<section data-lg-index="${i}"${i ? " hidden" : ""}>${id}</section>`).join("")}
  </main></body></html>`);
  const screens = doc.querySelectorAll("section");
  const row = doc.querySelector('[data-frame-region="progress"]')!;
  const wrapper = row.querySelector('[data-frame-region="back"]')!;
  const back = wrapper.querySelector(".lg-back")!;
  const scope = "#lg-funnel-root";
  const chrome = frameBackExtrasRules(scope, defaultFunnelDesign, { roundIcon: false, besideProgress: true });
  const sheet = lookCss(scope, { progress_row: values }, { desktopMin: "640px" });
  const rules = rulesFor([...chrome, frameCss, sheet.replaceAll("}", "}\n")].join("\n"), "desktop");
  const rowStyle = () => {
    const nodes = parseDom(doc.body!.innerHTML);
    const region = nodes.find(node => node.attrs.get("data-frame-region") === "progress")!;
    return computedStyle(rules, region, nodes);
  };
  const atBoot = rowStyle();

  vi.stubGlobal("window", { __LG_DYN__: {} });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => {
    if (el !== row) return { getPropertyValue: () => "" };
    const style = rowStyle();
    return {
      display: row.style.display || style.get("display")?.value,
      getPropertyValue: (key: string) => style.get(key)?.value ?? "",
    };
  });
  const { progressHooks } = client ?? await vi.importActual<Client>("../src/public/leadgen/dynamic/l6/client/progress");
  const sections = ids.map(section_public_id => ({ section_public_id }));
  const hide_on = ["b", "c"];
  const progress: ProgressSettings = kind === "dyn_sections"
    ? { sections: { segments: [{ label: "", screens: ids }], hide_on, hide_unmapped: false } }
    : { counter: { hide_on } };
  const flow = { screens: [{ section: "a", back_button: "hide" }, { section: "b", back_button: "hide" }] };
  const hooks = progressHooks();
  let current = 0;
  hooks.boot({ config: { sections, dyn: { quote: { progress, flow } } }, current: () => current });
  return {
    row, wrapper, back, css: doc.head!.textContent, doc, atBoot,
    async enter(index: number, hasHistory = true) {
      current = index;
      screens.forEach((screen, i) => { screen.hidden = i !== index; });
      hooks.screenEnter();
      back.hidden = !hasHistory; // The engine updates the button after screen entry.
      await Promise.resolve();
    },
  };
}

it.each(["dyn_sections", "dyn_counter"] as const)("%s collapses only when neither progress nor Back shows", async kind => {
  const { row, wrapper, back, enter } = await frame(kind, { "box.visible": false });
  await enter(1);
  expect(wrapper.hasAttribute("data-lg-screen-hidden")).toBe(true);
  expect(back.hidden).toBe(false);
  expect(row.hidden).toBe(true);
  expect(row.style.display).toBe("none");

  await enter(2);
  expect(wrapper.hasAttribute("data-lg-screen-hidden")).toBe(false);
  expect(row.hidden).toBe(true);
  expect(row.style.display).toBe("");

  wrapper.hidden = true;
  await enter(2);
  expect(row.style.display).toBe("none");
  wrapper.hidden = false;
  await enter(2, false);
  expect(row.style.display).toBe("none");

  await enter(0, false);
  expect(row.hidden).toBe(false);
  expect(row.style.display).toBe("");
  await enter(2);
  expect(row.style.display).toBe("");
});

// With progress and Back both hidden the row takes no space, with or without a look.
it.each(["dyn_sections", "dyn_counter"] as const)("%s matches 84d8e4667 on every no-look screen but the folded one, even when frame CSS hides the row at boot", async kind => {
  const base: Client = requireTypeScript(`${await baseTree("84d8e4667")}/api/src/public/leadgen/dynamic/l6/client/progress.ts`, import.meta.url);
  for (const css of ["", "#lg-funnel-root .lg-frame-progress:not([hidden]){display:none}"]) {
    async function visit(client?: Client) {
      const { doc, atBoot, row, wrapper, back, enter } = await frame(kind, {}, client, css);
      expect(atBoot.get("display")?.value).toBe(css ? "none" : "flex");
      expect(atBoot.has("--lg-look-off")).toBe(false);
      const snapshot = () => JSON.stringify([doc.root.innerHTML, doc.root.all().map(el => el.style)])
        .replaceAll(':not([data-frame-region=\\"back\\"]:is([hidden],[data-lg-screen-hidden]) .lg-back)', "");
      const states = [snapshot()];
      for (const index of [0, 1, 2, 1, 0]) {
        await enter(index, index !== 0);
        if (index === 1) {
          expect(wrapper.hasAttribute("data-lg-screen-hidden")).toBe(true);
          expect(back.hidden).toBe(false);
          expect(row.style.display).toBe(client ? "" : "none");
          row.style.display = ""; // the one difference
        }
        states.push(snapshot());
      }
      return states;
    }
    expect(await visit()).toEqual(await visit(base));
  }
});

it("keeps the flex row CSS scoped to visible Back buttons and hides the bars separately", async () => {
  const { css } = await frame("dyn_sections", { "box.visible": false });
  const row = '[data-frame-region="progress"][hidden]';
  const hiddenWrapper = '[data-frame-region="back"]:is([hidden],[data-lg-screen-hidden])';
  expect(css).toContain(row + ">.lg-frame-progress-main{display:none}");
  expect(css).toContain(`${row}:not(:has(.lg-back:not([hidden]):not(${hiddenWrapper} .lg-back))){display:none!important}`);
});

it.each(["dyn_sections", "dyn_counter"] as const)("%s without a hide look folds the row away only where progress and Back are both hidden", async kind => {
  const unchanged: LookValues[] = [{}, { "box.visible": true }, { "box.pad.top": 4 }];
  for (const values of unchanged) {
    const { row, wrapper, back, css, enter } = await frame(kind, values);
    expect(css).toBe('[data-lg-screen-hidden]{display:none!important}' +
      '[data-frame-region="progress"][hidden]>.lg-frame-progress-main{display:none}' +
      '[data-frame-region="progress"][hidden]:not(:has(.lg-back:not([hidden]):not([data-frame-region="back"]:is([hidden],[data-lg-screen-hidden]) .lg-back))){display:none!important}');
    for (const index of [0, 1, 2, 1, 0]) {
      await enter(index, index !== 0);
      expect(Object.fromEntries(row.attrs)).toEqual({
        "data-frame-region": "progress", class: classes, ...(index !== 0 && { hidden: "" }),
      });
      expect(row.style).toEqual({ width: "100%", display: index === 1 ? "none" : "" });
      expect(Object.fromEntries(wrapper.attrs)).toEqual({
        "data-frame-region": "back", ...(index !== 2 && { "data-lg-screen-hidden": "" }),
      });
      expect(back.hidden).toBe(index === 0);
      expect(row.children.map(child => child.className)).toEqual(["", "lg-frame-progress-main"]);
    }
    await enter(1, false);
    expect(row.style.display).toBe("none");
  }
});
