// Release review MINOR-8: App account answers save, "Existing accounts: send only
// these fields". An existing account receives exactly the ticked fields: the
// visit's first-touch UTMs and the Meta browser ids go only when ticked, and
// nothing ticked sends nothing.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectedCell, PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL, GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
const quote = "lgq_z1acct";
const ads = {
  first: { source: "facebook", click_ids: { fbclid: "abc" }, at: "2026-12-01T00:00:00Z", utm: { utm_source: "fb", utm_campaign: "walk" } },
  fbp: "fb.1.1.111", fbc: "fb.1.1.abc",
};

class Browser extends EventTarget {
  sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  [GLOBAL_ACCOUNT]?: { accessToken: string; userId: string; email: string; isReturning: boolean };
  [DYN_READY_GLOBAL]: Fields = {};
  [DYN_ADS_GLOBAL]?: unknown = ads;
}

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

async function run(cell: ProjectedCell, isReturning: boolean) {
  const win = new Browser();
  win[GLOBAL_ACCOUNT] = { accessToken: "token", userId: "u1", email: "a@example.com", isReturning };
  const fetch = vi.fn(async (_url: string, _init: { body: string }) => new Response(JSON.stringify({ success: true }), { status: 200 }));
  vi.stubGlobal("window", win);
  const doc = miniDocument('<script type="application/json" id="lg-config"></script>');
  doc.getElementById("lg-config")!.textContent = JSON.stringify({ quote_id: quote, sections: [{ components: [] }] });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("fetch", fetch);
  const modulePath = "../src/public/leadgen/dynamic/l11/client/account";
  const { runAccountCell } = await import(modulePath) as { runAccountCell(cell: ProjectedCell, ctx: unknown): Promise<void> };
  await runAccountCell(cell, {
    plan: { app: { base_url: "https://account.example" }, m: {} } as PublicConnectorsPlan, quotePublicId: quote, props: {},
    values: () => undefined, answers: () => ({}), emit: vi.fn(),
  });
  return fetch.mock.calls.map(([url, init]) => [url, JSON.parse(init.body)]);
}

const ready = (ref: string) => ({ template: "{{v:a}}", spans: { a: { var: ref } } });
// The preset's profile fields: a fixed source, the first-touch UTMs and the Meta browser ids.
const fields: NonNullable<ProjectedCell["f"]> = [
  { n: "funnelSource", s: { const: "Join-funnel" } },
  { n: "utm_source", s: ready("ready:ad_first_source") }, { n: "utm_campaign", s: ready("ready:ad_first_campaign") },
  { n: "metaFbp", s: ready("ready:fbp") }, { n: "metaFbc", s: ready("ready:fbc") },
];
const profile = (existing_fields: string[]): ProjectedCell => ({ k: "p", c: "app", op: "profile", f: fields, r: { existing_fields } });

describe("existing accounts: send only these fields", () => {
  it("sends nothing when no field is ticked", async () => {
    expect(await run(profile([]), true)).toEqual([]);
  });

  it("sends only the ticked field, without the visit UTMs or Meta ids", async () => {
    expect(await run(profile(["funnelSource"]), true)).toEqual([["https://account.example/users/profile", { funnelSource: "Join-funnel" }]]);
  });

  it("sends the visit UTMs and Meta ids when they are ticked", async () => {
    expect(await run(profile(["funnelSource", "utm_source", "metaFbp", "metaFbc"]), true)).toEqual([["https://account.example/users/profile",
      { funnelSource: "Join-funnel", utm_source: "fb", metaFbp: ads.fbp, metaFbc: ads.fbc }]]);
  });

  it("a new account still receives every field with the visit UTMs and Meta ids", async () => {
    expect(await run(profile([]), false)).toEqual([["https://account.example/users/profile",
      { funnelSource: "Join-funnel", utm_source: "fb", utm_campaign: "walk", metaFbp: ads.fbp, metaFbc: ads.fbc }]]);
  });
});
