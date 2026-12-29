import { require as requireTypeScript } from "tsx/cjs/api";
import { afterEach, expect, it, vi } from "vitest";
import { frameBackExtrasRules } from "../../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../../src/public/leadgen/designs/default-funnel/tokens";
import type { ProgressSettings } from "../../src/public/leadgen/dynamic/l6/progress-types";
import { lookCss } from "../../src/public/leadgen/look/css";
import type { LookValues } from "../../src/public/leadgen/look/shape";
import { baseTree } from "./dyn-look-base";
import { computedStyle, parseDom, rulesFor } from "./leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./mini-dom";

afterEach(() => vi.unstubAllGlobals());

const classes = "lg-frame-region lg-frame-progress lg-frame-progress--with-back";
type Client = { progressHooks(): { boot(engine: object): void; screenEnter(): void } };

export async function frame(kind: "dyn_sections" | "dyn_counter", values: LookValues, client?: Client, frameCss = "", width = 390) {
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
  const rules = rulesFor([...chrome, frameCss, sheet.replaceAll("}", "}\n")].join("\n"), width < 640 ? "mobile" : "desktop");
  const rowStyle = () => {
    const nodes = parseDom(doc.body!.innerHTML);
    const region = nodes.find(node => node.attrs.get("data-frame-region") === "progress")!;
    return computedStyle(rules, region, nodes);
  };
  const atBoot = rowStyle();

  vi.stubGlobal("window", { __LG_DYN__: {} });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("matchMedia", () => ({ matches: width >= 640 }));
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => {
    if (el !== row) return { getPropertyValue: () => "" };
    const style = rowStyle();
    return {
      display: row.style.display || style.get("display")?.value,
      getPropertyValue: (key: string) => style.get(key)?.value ?? "",
    };
  });
  const { progressHooks } = client ?? await vi.importActual<Client>("../../src/public/leadgen/dynamic/l6/client/progress");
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

