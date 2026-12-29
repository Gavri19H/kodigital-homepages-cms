import { afterEach, describe, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { check } from "./helpers/dyn-t454-cases";
import { FORMAT_DEFS, formatValue } from "../src/public/leadgen/dynamic/l1/formats";
import { L12_READY_VARIABLES } from "../src/public/leadgen/dynamic/l12/ready";
import { conditionMet } from "../src/public/leadgen/runtime/dependencies";
import { oldFieldOf } from "../src/public/leadgen/look/project";
import { popupThemeValues } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { sectionTiming } from "../src/public/leadgen/dynamic/l4/shared/timing-plan";
import { onDemandFonts } from "../src/public/leadgen/serve";

describe("piece 1", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  check(5, "Open Visit picker → Test visit says not verified", null, () => {
    expect(L12_READY_VARIABLES.find(v => v.id === "ready:test_visit")?.label).toMatch(/not verified/i);
  });

  check(6, "Compare Show when with visual has_any → one shared answer is enough", null, () => {
    vi.stubGlobal("__LG_DYN__", true);
    const examples = [
      [["rest", "walk"], true], [["rest"], false], ["walk", true], [[], false], [undefined, false]
    ] as const;
    for (const [goals, result] of examples) {
      const rule = { when: "goals", op: "has_any", values: ["run", "walk"] };
      expect(conditionMet(rule as Parameters<typeof conditionMet>[0], { goals }), JSON.stringify(goals)).toBe(result);
    }
  });

  check(7, "Serve Poppins Light beside Inter Black → only Poppins 300", null, () => {
    const design = { page: { fontFamily: "'Poppins', sans-serif", fontDisplay: "'Inter', sans-serif" } } as Parameters<typeof onDemandFonts>[0];
    const part = (font: string, weight: number) => ({
      type: "TextBlock", props: { role: "body", text: "Mixed families" },
      look: { body_text: { "text.font": font, "text.weight": weight } },
    });
    const css = (font: string) => onDemandFonts(design, [{ sections: [{ section: {
      content_json: JSON.stringify({ components: [part("Poppins", 300), part(font, 900)] }),
    } }] }]);
    const weights = (font: string) => [...new Set(Array.from(css(font).matchAll(/font-weight:\s*(\d+)/g), m => m[1]))].sort();
    expect(weights("Poppins")).toEqual(["300", "900"]);
    expect(weights("Inter")).toEqual(["300"]);
  });

  check(8, "Fail l12-nav load → rejection names the script and reason", null, async () => {
    const url = "/lg/runtime/dyn/l12-nav.12345678.js";
    const host: { __LG_DYN__?: { loadPack(url: string): Promise<void> } } = {};
    vi.stubGlobal("window", host);
    vi.stubGlobal("document", { createElement: () => ({}), head: {
      append: (script: { onerror(event: Event): void }) => script.onerror(new Event("error")),
    } });
    const path = "../src/public/leadgen/dynamic/client/registry";
    await import(path);
    const failure = await host.__LG_DYN__!.loadPack(url).then(() => "resolved", String);
    expect(failure).toContain(url);
    expect(failure).toMatch(/failed|cannot load|could not load|load error/i);
  });

  check(11, "Compose name and date formats → alex_dec26 and alex_jan07", null, () => {
    const ctx = { locale: "en-US" };
    const name = formatValue("Alex", "text_lower", ctx);
    const dates = FORMAT_DEFS.filter(d => d.for.includes("date"));
    const code = (date: string, id: string) => name + "_" + formatValue(date, id, ctx);
    const format = dates.find(d => code("2026-12-31", d.id) === "alex_dec26");
    expect(format, dates.map(d => code("2026-12-31", d.id)).join(", ")).toBeDefined();
    expect(code("2007-01-01", format!.id)).toBe("alex_jan07");
  });

  check(15, "Select Side drawer → project the stored theme shape into Look", null, () => {
    const rows = JSON.parse(readFileSync(new URL("../src/public/leadgen/look/map/theme-popups.json", import.meta.url), "utf8"));
    const shape = rows.find((r: {control: string}) => r.control === "theme-popups/pop-up-frame/shape");
    expect(shape.binding.valueMap).toContainEqual({ option: "Side drawer", stored: "side_drawer" });
    expect(popupThemeValues({ shape: "side_drawer" }).shape).toBe("side_drawer");
    const project = (value: string) => oldFieldOf(shape, { dyn: { popups: { shape: value } } })?.look;
    expect(Object.values(project("side_drawer") ?? {})).toContain("side_drawer");
    expect(project("card")).not.toEqual(project("side_drawer"));
  });

  check(17, "Open missing reward from rule → one warning naming missing section", null, async () => {
    vi.stubGlobal("window", { __LG_DYN__: {} });
    const path = "../src/public/leadgen/dynamic/l7/client/popup";
    const { popupHooks, open }: {
      popupHooks: { boot(api: { config: { sections: [] } }): void };
      open(id: string, source: string, rule: string): boolean;
    } = await import(path);
    popupHooks.boot({ config: { sections: [] } });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(open("reward_t454", "rule", "rule_t454")).toBe(false);
    expect(warn.mock.calls.flat().join(" ")).toMatch(/reward_t454.*not delivered/i);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  check(19, "Apply desktop width → accept 960 px and retain older widths", null, () => {
    for (const width_desktop of [280, 720, 960]) expect(popupThemeValues({ width_desktop }).width_desktop).toBe(width_desktop);
    expect(popupThemeValues({ width_desktop: 279 }).width_desktop).toBeUndefined();
  });

  check(20, "Read Continue timing → six seconds from the control", null, () => {
    for (const seconds of [6, 9]) {
      const continue_timing = { mode: "timer", seconds };
      expect(sectionTiming({ continue_timing })).toMatchObject(continue_timing);
    }
  });
});
