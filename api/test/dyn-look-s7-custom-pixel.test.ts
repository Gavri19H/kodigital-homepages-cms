import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Cell, CellField, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsArea, validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";

function id(n: number): string {
  return "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
}

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value) ?? "undefined", "utf8").digest("hex");

function picked(name: string, ref: string, options: Pick<CellField, "group" | "transforms"> = {}): CellField {
  return { name, source: { template: "{{v:s1}}", spans: { s1: { var: ref } } }, ...options };
}

function cell(key: string, connector: Connector, event: string, options: Partial<Cell> = {}): Cell {
  const fields: CellField[] = [];
  if (connector.kind === "google_ads") fields.push({ name: "transaction_id", source: { event: "event_id" } });
  return { key, connector_id: connector.id, event, rules: {}, ...options, fields: fields.concat(options.fields ?? []) };
}

// Same connector fixtures as test/dyn-l11-model.test.ts (all addresses are fixtures).
const partners = {
  amplitude: {
    id: id(1), name: "Amplitude", kind: "web", preset: "amplitude",
    web: { method: "POST", url: "https://amplitude.example/2/httpapi", headers: [], body: "json" },
  },
  facebook: {
    id: id(2), name: "Facebook", kind: "facebook", preset: "facebook_server",
    facebook: { pixel_ids: ["123456", "654321"], browser: true, server: true, api_version: "v20.0" },
  },
  ga4: {
    id: id(3), name: "Google Analytics", kind: "web", preset: "ga4_server",
    web: { method: "GET", url: "https://analytics.example/g/collect", headers: [], body: "query" },
  },
  loops: {
    id: id(4), name: "Loops", kind: "web", preset: "loops",
    web: {
      method: "POST", url: "https://loops.example/events/send", body: "json",
      headers: [{ name: "Authorization", vault: "loops_key" }], test_addresses_only: true,
      test_address_pattern: "@(example|test)\\.com$",
    },
  },
  ads: { id: id(5), name: "Google Ads", kind: "google_ads", google_ads: { tag_id: "AW-123456" } },
  applovin: { id: id(6), name: "AppLovin", kind: "applovin", applovin: { event_key: "walk-events" } },
  account: {
    id: id(7), name: "App account", kind: "app_account", preset: "app_account",
    app_account: { base_url: "https://account.example/api" },
  },
} satisfies Record<string, Connector>;
const { amplitude, facebook, ga4, loops, ads, applovin, account } = partners;

function one(connector: Connector, options: Partial<Cell> = {}): ConnectorsArea {
  return { v: 1, connectors: [connector], plan: [{ moment: "screen_seen", cells: [cell("seen", connector, "ScreenSeen", options)] }] };
}

// The walk event map from test/dyn-l11-model.test.ts.
const walk: ConnectorsArea = {
  v: 1, connectors: Object.values(partners), secret_answers: ["account_password"],
  plan: [
    { moment: "screen_seen", cells: [cell("amp-view", amplitude, "screen_view", {
      fields: [picked("device_id", "ready:device_id"), { name: "time", source: { event: "ts_ms" } }],
    })] },
    { moment: "answer", cells: [cell("amp-answer", amplitude, "question_answered", { fields: [picked("goal", "answer:primary_goal")] })] },
    { moment: "button_tapped", cells: [cell("button", amplitude, "tap", { rules: { parts: ["continue"] } })] },
    { moment: "popup_shown", cells: [cell("popup", amplitude, "offer_presented")] },
    { moment: "email_given", cells: [
      cell("register", account, "register", { op: "register", fields: [picked("email", "answer:email")], rules: { on_existing: "reset_password" } }),
      cell("identify", amplitude, "$identify", { op: "identify", fields: [picked("email", "answer:email", { group: "set", transforms: ["trim", "lower"] })] }),
      cell("loops-lead", loops, "lead_captured", { fields: [picked("email", "answer:email", { group: "contact" })], rules: { new_accounts_only: true } }),
    ] },
    { moment: "paywall_seen", cells: [cell("al-view", applovin, "view_item", { fields: [
      picked("value", "ready:price"), picked("currency", "ready:currency"), picked("items[0].item_id", "ready:plan_id"),
    ] })] },
    { moment: "checkout_opened", cells: [
      cell("ga-checkout", ga4, "begin_checkout", { fields: [{ name: "tid", source: { const: "G-WALK" } }] }),
      cell("app-checkout", account, "checkoutOpened", { op: "checkout_opened" }),
    ] },
    { moment: "purchase", cells: [
      cell("fb-purchase", facebook, "Purchase", {
        fields: [picked("value", "ready:predicted_value", { group: "custom", transforms: ["number"] })],
        rules: { first_purchase_only: true, only_if_browser_fired: true },
      }),
      cell("ads-purchase", ads, "conversion", { fields: [picked("value", "ready:m_actual_amount")], rules: { first_purchase_only: true, plans_only: true } }),
    ] },
    { moment: "addon_accepted", cells: [cell("loops-addon", loops, "coachingPurchased")] },
    { moment: "account_made", cells: [cell("set-password", account, "save", { op: "set_password", fields: [picked("password", "answer:account_password")] })] },
    { moment: "app_link_opened", cells: [cell("app-link", amplitude, "store_link_tapped")] },
  ],
};

// Combined Facebook cell with a vault field (dyn-l11-model "keeps vault fields on the server leg …").
const combinedFacebook: ConnectorsArea = one(facebook, {
  fields: [{ name: "em", source: { vault: "fb_email" }, group: "user_data" }, picked("value", "ready:price")],
  rules: { require: ["em"] },
});
// The build test's web connector (dyn-l11-build.test.ts `connector()`).
const buildWeb: ConnectorsArea = one({
  id: "11111111-1111-4111-8111-111111111111", name: "Partner", kind: "web",
  web: { method: "POST", url: "https://partner.example/events", body: "json", headers: [] },
}, { fields: [{ name: "event_id", source: { event: "event_id" } }] });

const tiktok: Connector = {
  id: id(20), name: "TikTok", kind: "pixel",
  pixel: {
    preset: "tiktok", script_url: "https://analytics.tiktok.example/i18n/pixel/events.js?sdkid={id}", pixel_id: "C4AB1",
    call: { global: "ttq", style: "method", init: "load", track: "track" },
  },
};
const bing: Connector = {
  id: id(21), name: "Bing", kind: "pixel",
  pixel: {
    preset: "bing", script_url: "https://bat.bing.example/bat.js", pixel_id: "343000001",
    call: { global: "uetq", style: "push", init: "UET", track: "event", id_key: "ti" },
  },
};

describe("custom pixel connection", () => {
  it("two pixel connections of different platforms coexist", () => {
    const area: ConnectorsArea = {
      v: 1, connectors: [tiktok, bing, ads, facebook],
      plan: [
        { moment: "screen_seen", cells: [
          cell("tt-view", tiktok, "ViewContent"),
          cell("bing-view", bing, "page_view", { fields: [{ name: "page_path", source: { event: "page_url" } }] }),
        ] },
        { moment: "email_given", cells: [cell("tt-lead", tiktok, "SubmitForm", { fields: [picked("email", "answer:email")] })] },
        { moment: "purchase", cells: [
          cell("bing-buy", bing, "purchase", { fields: [picked("revenue_value", "ready:price")], rules: { first_purchase_only: true } }),
          cell("ads-purchase", ads, "conversion", { fields: [picked("value", "ready:price")] }),
          cell("fb-purchase", facebook, "Purchase", { fields: [picked("value", "ready:price", { group: "custom" })] }),
        ] },
      ],
    };
    expect(validateConnectorsArea(area)).toEqual([]);
    expect(validateConnectorsForSave(area)).toEqual([]);
    const plan = projectConnectorsArea(area);
    expect(plan).toBeDefined();
    expect(plan!.px).toEqual([
      { c: tiktok.id, u: "https://analytics.tiktok.example/i18n/pixel/events.js?sdkid=C4AB1", id: "C4AB1", call: tiktok.pixel!.call },
      { c: bing.id, u: "https://bat.bing.example/bat.js", id: "343000001", call: bing.pixel!.call },
    ]);
    expect(plan!.m.screen_seen).toEqual([
      { k: "tt-view", c: "px", x: tiktok.id, e: "ViewContent", f: [], r: {} },
      { k: "bing-view", c: "px", x: bing.id, e: "page_view", f: [{ n: "page_path", s: { event: "page_url" } }], r: {} },
    ]);
    expect(plan!.m.email_given).toEqual([{
      k: "tt-lead", c: "px", x: tiktok.id, e: "SubmitForm",
      f: [{ n: "email", s: { template: "{{v:s1}}", spans: { s1: { var: "answer:email" } } } }], r: {},
    }]);
    const purchase = plan!.m.purchase!;
    expect(purchase[0]).toEqual({
      k: "bing-buy", c: "px", x: bing.id, e: "purchase",
      f: [{ n: "revenue_value", s: { template: "{{v:s1}}", spans: { s1: { var: "ready:price" } } } }], r: { first_purchase_only: true },
    });
    expect(purchase.map(c => c.c)).toEqual(["px", "gads", "fb", "s"]);
    expect(plan!.gads).toEqual({ tag_id: "AW-123456" });
    expect(plan!.fb).toEqual({ pixel_ids: ["123456", "654321"] });
  });

  it("script address must be https (localhost http allowed), global name and verbs from a closed pattern", () => {
    const withPixel = (change: (spec: Record<string, any>) => void): ConnectorsArea => {
      const spec = JSON.parse(JSON.stringify(bing.pixel));
      change(spec);
      return one({ ...bing, pixel: spec });
    };
    const refused: Array<[string, (spec: Record<string, any>) => void]> = [
      ["javascript address", s => { s.script_url = "javascript:alert(1)//{id}"; }],
      ["data address", s => { s.script_url = "data:text/javascript,alert(1)"; }],
      ["plain http address", s => { s.script_url = "http://example.com/bat.js"; }],
      ["global window", s => { s.call.global = "window"; }],
      ["global __proto__", s => { s.call.global = "__proto__"; }],
      ["global a-b", s => { s.call.global = "a-b"; }],
      ["global of 33 characters", s => { s.call.global = "a".repeat(33); }],
      ["track with a space", s => { s.call.track = "a b"; }],
      ["style eval", s => { s.call.style = "eval"; }],
      ["pixel id with a space", s => { s.pixel_id = "12 34"; }],
      ["unknown preset", s => { s.preset = "myspace"; }],
      ["unknown pixel setting", s => { s.extra = "x"; }],
      ["unknown call setting", s => { s.call.extra = "x"; }],
      ["missing call", s => { delete s.call; }],
    ];
    for (const field of ["script_url", "pixel_id", "preset"]) {
      refused.push([`vault in ${field}`, s => { s[field] = field === "script_url" ? "https://bat.bing.example/{{vault:x}}" : "{{vault:x}}"; }]);
    }
    for (const field of ["global", "style", "init", "track", "dispatch", "queue", "version", "id_key"]) {
      refused.push([`vault in call.${field}`, s => { s.call[field] = "{{vault:x}}"; }]);
    }
    for (const [label, change] of refused) {
      expect(validateConnectorsArea(withPixel(change)), label).not.toEqual([]);
    }
    expect(validateConnectorsArea(withPixel(s => { s.script_url = "https://bat.bing.example/bat.js?ti={id}"; }))).toEqual([]);
    expect(validateConnectorsArea(withPixel(s => { s.script_url = "http://localhost:9792/bat.js"; }))).toEqual([]);
    expect(validateConnectorsArea(one(tiktok))).toEqual([]);
    expect(validateConnectorsArea(withPixel(s => {
      s.call = { global: "fbq_like", style: "fn", init: "init", track: "track", dispatch: "callMethod", queue: "queue", version: "2.0" };
    }))).toEqual([]);
    // A pixel cell needs a non-empty event.
    expect(validateConnectorsArea(one(bing, { event: "" }))).not.toEqual([]);
  });

  it("plans without a pixel connection are unchanged", () => {
    // Digests of JSON.stringify(projectConnectorsArea(fixture)) taken at base 8f862743, before this slice.
    const before: Record<string, string> = {
      walk: "fd31fa9bb898a78b5a6850d598ddd8e32d9625a4df8d7200f3e97fbc5e6c196e",
      facebook: "df68290a4e4a15345b247fce92919f79fad886664891da8a6bc5b11438637da4",
      account: "9923dd65cabf80c7ec98ef464235e458efef623ad863ebfd89ded5c23c286fcc",
      ads: "47b5ee5387d134bdf4d2d7e250623d1c54abebdf6d99656d95b5bf6e2ee870e5",
      combinedFacebook: "eb94f676f78ace69c02c365f51f2bb8d23d9271c01b891cfb26869c102af6e69",
      buildWeb: "e4696ae57f855d8f6a4d2a750e502de1e1e5cb8c05d55dda0d8d11effc5829ff",
    };
    const fixtures: Record<string, ConnectorsArea> = {
      walk, facebook: one(facebook), account: one(account, { op: "profile" }), ads: one(ads), combinedFacebook, buildWeb,
    };
    const after = Object.fromEntries(Object.entries(fixtures).map(([name, area]) => [name, digest(projectConnectorsArea(area))]));
    expect(after).toEqual(before);
    for (const area of Object.values(fixtures)) expect(projectConnectorsArea(area)).not.toHaveProperty("px");
  });

  it("the public plan never carries a vault reference", () => {
    const area = one(bing, {
      fields: [
        { name: "user_key", source: { vault: "bing_user_key" } },
        { name: "inline", source: { const: "{{vault:bing_inline}}" } },
        { name: "templated", source: { template: "x{{vault:bing_tpl}}", spans: {} } },
        { name: "fallback", source: { event: "event_id" }, transforms: [{ default: "{{vault:bing_default}}" }] },
        { name: "plain", source: { const: "ok" } },
      ],
    });
    const plan = projectConnectorsArea(area)!;
    expect(plan.m.screen_seen).toEqual([{ k: "seen", c: "px", x: bing.id, e: "ScreenSeen", f: [{ n: "plain", s: { const: "ok" } }], r: {} }]);
    expect(JSON.stringify(plan)).not.toContain("vault");
    // Validation refuses saved keys in a browser-only pixel cell.
    expect(validateConnectorsArea(area).map(i => i.code)).toContain("browser_vault");
    // A stored pixel spec that carries a vault reference never reaches the browser.
    const leaked = one({ ...bing, pixel: { ...bing.pixel!, pixel_id: "{{vault:bing_id}}" } });
    expect(JSON.stringify(projectConnectorsArea(leaked) ?? {})).not.toContain("vault");
  });
});
