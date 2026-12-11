// R5-C, live hand build B2-4: walk 32 (Choice "Picture on the right" drew no pictures in the main Studio
// preview), walks 34/35 (Trust badges Pills and Centre alignment drew nothing).
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { TRUST_PILLS_CSS } from "../src/public/leadgen/dynamic/trust/preview-css";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { parseHtml } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const API = "/api/admin/leadgen";

// Walk 32 as read back after the R4 build: a Choice with look Picture on the right, place right and 4 pictures.
const rewards = {
  type: "ButtonAnswerGroup", question_id: "q_reward", internal_field: "rewardPreference", answer_type: "enum", required: true,
  choices: [["Starbucks", "starbucks"], ["Amazon", "amazon"], ["Nike", "nike"], ["Surprise me!", "surprise"]]
    .map(([label, value]) => ({ label, value, analytics_id: value })),
  props: {
    label: "Reward preference",
    dyn: {
      choice_look: { label: "hidden", look: "picture_right" },
      answer_media: {
        place: "right", size: "m", items: {
          starbucks: { kind: "picture", media: "2026/12/07/339c063b-56f4-4770-bd07-d6581d857a1f.png", alt: "Starbucks" },
          amazon: { kind: "picture", media: "2026/12/07/c10e7c84-0368-40d0-b525-402628187fee.png", alt: "Amazon" },
          nike: { kind: "picture", media: "2026/12/07/8f0668fe-8192-4223-a6ad-c042bc865e6b.png", alt: "Nike" },
          surprise: { kind: "picture", media: "2026/12/07/1a19c15d-f3d6-44e8-a25e-dcced85f45e5.png", alt: "Surprise" },
        },
      },
    },
  },
};

// Walk 35's offer badge (prod section 105) with Alignment Centre stored, as walks 41/42 store it.
const offer = (layout?: Record<string, unknown>) => ({
  type: "TextBlock", question_id: "q_mxdxx72w_fzw4", props: { role: "reassurance", text: "Limited-time offer", icon: "🎁" },
  ...(layout && { layout }),
});

const pillsBar = {
  type: "TrustBar", question_id: "q_badges",
  props: { items: [{ icon: "🎁", text: "Limited-time offer" }], dyn: { trust_look: { badges_look: "pills" } } },
};

function stubEnv(): Env {
  return {
    DB: {} as D1Database, CACHE: {} as KVNamespace, MEDIA: {} as R2Bucket, APP_ENV: "test",
    ADMIN_HOST: "cms.kodigital.app", ADMIN_BASE_URL: "https://cms.kodigital.app", ADMIN_BASE_PATH: "/admin",
    DEV_BYPASS_AUTH: "true", LEADGEN_CONFIG_SIGNING_KEY: "test-only-signing-key",
  } as unknown as Env;
}

// The body the main Studio preview sends (studio/preview.ts draw, previewRequestBody without a funnel frame).
async function mainPreview(components: unknown[]) {
  const res = await admin.request(`${API}/sections/preview`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ content_json: JSON.stringify({ components }), viewport: "mobile", headline: "Pick", subheadline: "" }),
  }, stubEnv());
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { preview: { css: string; html: string } }).preview;
}

describe("walk 32: answer pictures in the script-free Studio preview", () => {
  it("draws each answer's picture at the right end of its button", async () => {
    const shown = await mainPreview([rewards]);
    const buttons = parseHtml(shown.html).querySelectorAll("button[data-lg-choice]");
    expect(buttons.map(button => button.getAttribute("data-lg-choice"))).toEqual(["starbucks", "amazon", "nike", "surprise"]);
    for (const button of buttons) {
      const last = button.childNodes[button.childNodes.length - 1]!;
      expect(last.getAttribute?.("class"), button.getAttribute("data-lg-choice")!).toBe("lg-l2-media");
      const img = last.querySelector("img")!;
      expect(img.getAttribute("src")).toMatch(/^\/media\/2026\/12\/07\/[0-9a-f-]+\.png$/);
      expect(img.getAttribute("width")).toBe("32");
    }
    expect(buttons[0]!.querySelector("img")!.getAttribute("alt")).toBe("Starbucks");
  });

  it("leaves the visitor markup to the l2-media pack, unchanged", () => {
    const design = getFunnelDesign("default");
    const visitor = renderComponent(rewards as never, design);
    expect(visitor).not.toContain("lg-l2-media");
    const plain = { ...rewards, props: { label: "Reward preference" } };
    expect(withPlainMediaUrls(() => renderComponent(plain as never, design))).toBe(renderComponent(plain as never, design));
  });
});

describe("walks 34 and 35: Trust badges", () => {
  it("adds the pack's pill rule to the script-free preview only when a Trust badges part stores Pills", async () => {
    const pack = readFileSync(new URL("../src/public/leadgen/dynamic/trust/client/pack.ts", import.meta.url), "utf8");
    expect(pack).toContain(TRUST_PILLS_CSS);
    const shown = await mainPreview([pillsBar]);
    expect(shown.css).toContain(TRUST_PILLS_CSS);
    const bar = parseHtml(shown.html).querySelector(".lg-trustbar")!;
    expect(bar.getAttribute("data-lg-trust-badges-look")).toBe("pills");
    expect(bar.querySelectorAll(".lg-trustbar-item")).toHaveLength(1);
    const plain = await mainPreview([{ ...pillsBar, props: { items: pillsBar.props.items } }]);
    expect(plain.css).not.toContain("data-lg-trust-badges-look");
  });

  it("centres a badge whose Alignment is Centre on visitor pages and previews, and leaves others byte-identical", () => {
    const design = getFunnelDesign("default");
    const before = renderComponent(offer() as never, design);
    expect(renderComponent(offer({ align: "start" }) as never, design)).toBe(before);
    const centred = parseHtml(renderComponent(offer({ align: "center" }) as never, design)).querySelector(".lg-badge")!;
    expect(centred.getAttribute("style")).toContain("display:flex;width:fit-content;max-width:100%;margin-left:auto;margin-right:auto");
    const right = parseHtml(renderComponent(offer({ align: "end" }) as never, design)).querySelector(".lg-badge")!;
    expect(right.getAttribute("style")).toContain("margin-left:auto");
    expect(right.getAttribute("style")).not.toContain("margin-right");
    const secure = { type: "TextBlock", question_id: "q_secure", props: { role: "secure_badge", text: "Secure" } };
    const secureBefore = renderComponent(secure as never, design);
    expect(renderComponent({ ...secure, layout: { align: "center" } } as never, design)).not.toBe(secureBefore);
    expect(parseHtml(renderComponent({ ...secure, layout: { align: "center" } } as never, design))
      .querySelector(".lg-secure-badge")!.getAttribute("style")).toContain("margin-left:auto;margin-right:auto");
  });
});
