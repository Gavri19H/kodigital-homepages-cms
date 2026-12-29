import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderThemesTabPanel } from "../../src/admin/leadgen/quotes-tabs/themes";
import { miniDocument } from "./mini-dom";

function bootRail(preset: Record<string, unknown>,width:number) {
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
    document, window: { innerWidth:width, setTimeout, clearTimeout }, fetch,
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


export async function fork(width:number) {
  vi.useFakeTimers();
  try{
    const {document,puts,edit}=bootRail({dyn:{motion:{speed:"quick"}}},width);
    await edit();
    expect(document.getElementById("lg-theme-copy-text")?.textContent).toContain("without Motion?");
    expect(puts,"no loss before confirmation").toEqual([]);
    document.querySelector("[data-theme-copy-continue]")!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(puts).toMatchObject([{body:{theme_json:{scales:{shadow:"high"}}}}]);
  } finally { vi.useRealTimers(); }
}
