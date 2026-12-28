import { expect, vi } from "vitest";
import { loadRedirectLook, renderRedirectMarkup } from "../../src/public/leadgen/redirect/screen";

// T81 draws redirect corners on the live banner. Decorate just the two
// suites' fixture documents, leaving the shared drawing and probes intact.
export async function redirectPages() {
  const pages = await vi.importActual<typeof import("./dyn-look-check7-pages")>("./dyn-look-check7-pages");
  const drawPlace: typeof pages.drawPlace = async (...args) => {
    const [stage, , record, role] = args;
    const html = await pages.drawPlace(...args);
    const parity = !role && expect.getState().currentTestName?.includes("theme-frame/redirect/corners");
    if (!parity && role !== "info_card") return html;
    if (html.includes('data-lg-rd-live data-lg-rd-run="countdown"')) return html;

    const input = (stage.everyPart ?? stage).input;
    const saved = record?.funnel;
    const funnel = saved && typeof saved === "object" ? { ...input.funnel, ...saved } : input.funnel;
    const look = await loadRedirectLook(stage.env, { ...input, funnel });
    if (!look) throw new Error("Missing redirect look");
    const banner = renderRedirectMarkup({ display: "banner", seconds: 10, look, brand: "Sample",
      logo_url: null, cards_html: "", slot: 0, brid: "sample", faid: "sample", stay_mode: "none", stay_key: "" })
      .replace("data-lg-redirect", 'data-lg-rd-live data-lg-rd-run="countdown"');
    const fixture = `<div class="lg-preview">${banner}</div>`;
    return html.includes("</body>") ? html.replace("</body>", () => fixture + "</body>") : html + fixture;
  };
  return { ...pages, drawPlace };
}
