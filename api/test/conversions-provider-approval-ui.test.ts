import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestConversionsApi } from "../src/admin/conversions/app/api-client";
import { credentialTypesForAdapter } from "../src/admin/conversions/app/connection-catalog";
import { approvalNeedsRenewal } from "../src/admin/conversions/app/meta-release-notice";
import { googleFrom, platformConfigBody, renewConfigBody, sameGoogleSettings } from "../src/admin/conversions/app/platform-sending-request";
import {
  META_STANDARD_EVENTS,
  isMetaStandardEvent,
  metaCustomEventProblem,
} from "../src/admin/conversions/app/meta-event-catalog";

// Part B (L8) screen helpers: Renew for every platform, the standard Facebook
// event list, Google sign-in only, and the local paths the screen may call.

const NOW = Date.UTC(2026, 10, 29);
const DAY = 86_400_000;

afterEach(() => { vi.unstubAllGlobals(); });

describe("sending approval screen helpers", () => {
  it("offers Renew from 30 days before a Live approval ends, and once any approval has ended", () => {
    const at = (days: number) => ({ expiresAt: Math.floor((NOW + days * DAY) / 1_000), ended: false });
    expect(approvalNeedsRenewal("live", at(31), NOW)).toBe(false);
    expect(approvalNeedsRenewal("live", at(30), NOW)).toBe(true);
    expect(approvalNeedsRenewal("live", at(-1), NOW)).toBe(true);
    expect(approvalNeedsRenewal("live", { ...at(200), ended: true }, NOW)).toBe(true);
    expect(approvalNeedsRenewal("live", null, NOW)).toBe(true);
    expect(approvalNeedsRenewal("test_only", at(0.5), NOW)).toBe(false);
    expect(approvalNeedsRenewal("test_only", at(-0.1), NOW)).toBe(true);
    expect(approvalNeedsRenewal("disabled", null, NOW)).toBe(false);
  });

  it("Renew sends the saved mode and saved settings, never unsaved form edits", () => {
    const savedSettings = {
      destination_reference: "purchase_action",
      operating_account: { account_id: "1234567890", account_type: "GOOGLE_ADS" },
      login_account: null, linked_account: null, product_destination_id: "987654321",
    };
    const saved = { configured: true, status: "live" as const, settings: savedSettings, headRowVersion: 4 };
    const edited = { ...googleFrom(savedSettings), operating_account: { account_id: "5555", account_type: "GOOGLE_ADS" } };
    expect(renewConfigBody("google_data_manager", saved)).toEqual({
      schema_version: "cms_provider_platform_config.v1", adapter_type: "google_data_manager", status: "live",
      settings: savedSettings, expected_head_row_version: 4,
    });
    // Save (not Renew) sends what is in the form.
    expect(platformConfigBody("google_data_manager", "test_only", edited, saved)).toMatchObject({ status: "test_only", settings: edited });
    expect(renewConfigBody("taboola", { ...saved, settings: {} })).toMatchObject({ adapter_type: "taboola", settings: {} });
    expect(sameGoogleSettings(googleFrom(savedSettings), googleFrom(savedSettings))).toBe(true);
    expect(sameGoogleSettings(edited, googleFrom(savedSettings))).toBe(false);
    const panel = readFileSync(new URL("../src/admin/conversions/app/platform-sending-panel.tsx", import.meta.url), "utf8");
    expect(panel).toContain("onClick={() => void save(renewConfigBody(props.adapter, view))}>Renew</button>");
    expect(panel).toContain("disabled={saving || !props.canManage || unsaved || renewMissing !== \"\"}");
  });

  it("lists the standard Facebook events and still allows a custom one", () => {
    expect(META_STANDARD_EVENTS.map((event) => event.value)).toEqual([
      "Purchase", "Lead", "CompleteRegistration", "Subscribe", "Contact", "SubmitApplication", "AddToCart", "InitiateCheckout",
    ]);
    expect(isMetaStandardEvent("Lead")).toBe(true);
    expect(isMetaStandardEvent("lead")).toBe(false);
    expect(metaCustomEventProblem("Purchase")).toBeNull();
    expect(metaCustomEventProblem("Qualified call")).toBeNull();
    expect(metaCustomEventProblem("")).toMatch(/custom event name/);
    expect(metaCustomEventProblem("bad<name>")).toMatch(/letters/);
    expect(metaCustomEventProblem("x".repeat(51))).toMatch(/letters/);
  });

  it("connects Google Data Manager only through sign-in (no pasted key)", () => {
    expect(credentialTypesForAdapter("google_data_manager")).toEqual([]);
    expect(credentialTypesForAdapter("google_sheets")).toEqual(["service_account"]);
    const source = readFileSync(new URL("../src/admin/conversions/app/connections.tsx", import.meta.url), "utf8");
    expect(source).toContain('const OAUTH_CALLBACK_PATH = "/admin/conversions/oauth/callback";');
    expect(source).toContain('"Sign in with Google"');
  });

  it("lets the screen read and save every platform's settings and read the health list, nothing else", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, method: String(init.method) });
      return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
    });
    const id = "0198f0aa-0000-7000-8000-000000000003";
    for (const adapter of ["google_data_manager", "taboola", "outbrain", "newsbreak", "generic_https"]) {
      const path = `/api/admin/conversions/provider-connections/${id}/platform/${adapter}`;
      await requestConversionsApi("read", path);
      await requestConversionsApi(`write:${adapter}`, path, { method: "PUT", body: {} });
    }
    await requestConversionsApi("health", "/api/admin/conversions/provider-approval-health");
    expect(calls).toHaveLength(11);
    await expect(requestConversionsApi("x", `/api/admin/conversions/provider-connections/${id}/platform/unknown`)).rejects.toThrow();
    await expect(requestConversionsApi("y", "/api/admin/conversions/provider-approval-health", { method: "POST", body: {} })).rejects.toThrow();
    await expect(requestConversionsApi("z", "/api/admin/conversions/v1/connections", { method: "PUT", body: {} })).rejects.toThrow();
    expect(calls).toHaveLength(11);
  });
});
