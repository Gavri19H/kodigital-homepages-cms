import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderThemesTabPanel } from "../src/admin/leadgen/quotes-tabs/themes";
import { miniDocument } from "./helpers/mini-dom";

function bootRail(preset: Record<string, unknown>) {
  const document = miniDocument(`<body><div id="lg-quote-editor" data-funnel-public-id="fun_test">
    ${renderThemesTabPanel(true)}</div></body>`);
  const puts: unknown[] = [];
  const funnelTheme = "/api/admin/leadgen/funnels/fun_test/theme";
  const fetch = async (url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      puts.push({ url, body: JSON.parse(String(init.body)) });
      return Response.json({});
    }
    if (url === funnelTheme) return Response.json({ theme: { theme_id: "thm_test" } });
    if (url === "/api/admin/leadgen/themes/thm_test") return Response.json({ item: preset });
    if (url.startsWith("/api/admin/leadgen/sections?")) return Response.json({ items: [] });
    throw new Error("Unexpected request to " + url);
  };
  runInNewContext(document.querySelectorAll("script").at(-1)!.textContent, {
    document, window: { setTimeout, clearTimeout }, fetch,
  });
  return {
    document, puts, funnelTheme,
    async edit() {
      const shadow = document.querySelector('[data-theme-key="scales.shadow"]')!;
      shadow.value = "high";
      shadow.fire("change");
      await vi.advanceTimersByTimeAsync(350);
    },
  };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("first Theme rail edit of a saved theme", () => {
  it("names Base text size when it is the only loss and sends no PUT on Cancel", async () => {
    const { document, puts, edit } = bootRail({ typography: { base_px: 18 } });
    await edit();
    const dialog = document.querySelector("[data-theme-copy-confirm]")!;
    expect(dialog.classList.contains("lg-hidden")).toBe(false);
    expect(document.getElementById("lg-theme-copy-text")!.textContent)
      .toBe("Create a copy of this theme for this funnel without Base text size?");
    expect(puts).toEqual([]);
    dialog.querySelector("[data-theme-copy-cancel]")!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(dialog.classList.contains("lg-hidden")).toBe(true);
    expect(puts).toEqual([]);
  });

  it("copies carried settings and the edit in one PUT without asking", async () => {
    const { document, puts, edit, funnelTheme } = bootRail({
      roles: { brand_primary: "#123456" }, typography: { headline_font: "Poppins" },
      controls: { field_look: "filled" },
    });
    await edit();
    expect(document.querySelector("[data-theme-copy-confirm]")).toBeNull();
    expect(puts).toEqual([{ url: funnelTheme, body: { theme_json: {
      palette: { brand_primary: "#123456" }, typography: { display: "poppins" },
      field_defaults: { look: "filled" }, scales: { shadow: "high" },
    } } }]);
  });

  it("asks about Motion and saves the edit once on Continue", async () => {
    const { document, puts, edit, funnelTheme } = bootRail({ dyn: { motion: { speed: "quick" } } });
    await edit();
    expect(document.getElementById("lg-theme-copy-text")!.textContent)
      .toBe("Create a copy of this theme for this funnel without Motion?");
    expect(puts).toEqual([]);
    document.querySelector("[data-theme-copy-continue]")!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(puts).toEqual([{ url: funnelTheme, body: { theme_json: { scales: { shadow: "high" } } } }]);
  });

  it("refreshes the question with every loss in the currently saved record", async () => {
    const preset: Record<string, unknown> = { spacing: "roomy" };
    const { document, puts, edit } = bootRail(preset);
    await edit();
    expect(document.getElementById("lg-theme-copy-text")!.textContent).toContain("Spacing label");
    document.querySelector("[data-theme-copy-cancel]")!.click();
    await vi.advanceTimersByTimeAsync(0);

    delete preset.spacing;
    preset.typography = { font_media: "fonts/brand.woff2", body_font: "Inter" };
    preset.dyn = { shape: { radius_px: 8 } };
    await edit();
    expect(document.getElementById("lg-theme-copy-text")!.textContent)
      .toBe("Create a copy of this theme for this funnel without Uploaded font, Body font and Shapes?");
    expect(puts).toEqual([]);
  });
});
