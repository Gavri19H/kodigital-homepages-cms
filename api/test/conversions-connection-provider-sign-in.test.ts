import { describe, expect, it } from "vitest";
import {
  beginProviderSignIn,
  completeProviderSignIn,
  isProviderSignInReturn,
  providerSignInAdapter,
  providerSignInRedirectUri,
} from "../src/admin/conversions/app/connection-provider-sign-in";

const CONNECTION = "0198f0aa-0000-7000-8000-0000000000d2";
const STATE = "0198f0aa-0000-7000-8000-0000000000d1";
const ORIGIN = "https://cms.example.test";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

describe("Connect with provider (OAuth sign-in)", () => {
  it("uses one fixed return address and offers sign-in only for provider sign-in adapters", () => {
    expect(providerSignInRedirectUri(ORIGIN)).toBe("https://cms.example.test/admin/conversions/connections");
    expect(providerSignInAdapter("microsoft_excel")).toBe(true);
    expect(providerSignInAdapter("google_sheets")).toBe(false);
  });

  it("starts sign-in, remembers the state in this tab, and finishes it on return", async () => {
    const storage = memoryStorage();
    const calls: Array<{ path: string; body: unknown }> = [];
    const request = async (_action: string, path: string, options: { body: unknown }) => {
      calls.push({ path, body: options.body });
      if (path.endsWith("/oauth/start")) {
        return { result: { state_id: STATE, authorization_url: `https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize?state=${STATE}`, expires_at: "x" } };
      }
      return { result: { connection_id: CONNECTION, connected: true } };
    };
    const address = await beginProviderSignIn(CONNECTION, { request, storage, origin: ORIGIN, now: () => 1_000 });
    expect(new URL(address).host).toBe("login.microsoftonline.com");
    expect(calls[0]).toEqual({
      path: `/api/admin/conversions/v1/connections/${CONNECTION}/oauth/start`,
      body: { redirect_uri: "https://cms.example.test/admin/conversions/connections" },
    });
    const search = `?code=${"c".repeat(1500)}&state=${STATE}&session_state=abc`;
    expect(isProviderSignInReturn(search)).toBe(true);
    const outcome = await completeProviderSignIn(search, { request, storage, origin: ORIGIN, now: () => 2_000 });
    expect(outcome).toEqual({ kind: "connected", connectionId: CONNECTION });
    expect(calls[1]).toEqual({
      path: `/api/admin/conversions/v1/connections/${CONNECTION}/oauth/complete`,
      body: { state_id: STATE, authorization_code: "c".repeat(1500), redirect_uri: "https://cms.example.test/admin/conversions/connections" },
    });
    expect(storage.values.size).toBe(0);
  });

  it("refuses a return this tab did not start, a refused sign-in, a stale one, and a non-provider start address", async () => {
    const request = async () => ({ result: { connected: true } });
    const none = await completeProviderSignIn(`?code=x&state=${STATE}`, { request, storage: memoryStorage(), origin: ORIGIN });
    expect(none.kind).toBe("failed");
    const pending = () => {
      const storage = memoryStorage();
      storage.setItem("ko-conversions-provider-sign-in", JSON.stringify({ connection_id: CONNECTION, state_id: STATE, started_at: 0 }));
      return storage;
    };
    const refused = await completeProviderSignIn(`?error=access_denied&state=${STATE}`, { request, storage: pending(), origin: ORIGIN, now: () => 1 });
    expect(refused).toMatchObject({ kind: "failed", connectionId: CONNECTION });
    const stale = await completeProviderSignIn(`?code=x&state=${STATE}`, { request, storage: pending(), origin: ORIGIN, now: () => 11 * 60_000 });
    expect(stale.kind).toBe("failed");
    expect(await completeProviderSignIn("?tab=1", { request, storage: pending(), origin: ORIGIN })).toEqual({ kind: "none" });
    await expect(beginProviderSignIn(CONNECTION, {
      request: async () => ({ result: { state_id: STATE, authorization_url: "https://evil.example/authorize" } }),
      storage: memoryStorage(), origin: ORIGIN,
    })).rejects.toThrow(/invalid sign-in start/u);
  });
});
