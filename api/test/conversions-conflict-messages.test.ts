import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConversionsApiError, requestConversionsApi } from "../src/admin/conversions/app/api-client";

// R4 round 2 N1: a 409 that is not "this item changed" gets its own text, and
// the sending panel reloads (wiping edits) only for resource_changed.
const PATH = "/api/admin/conversions/provider-connections/0198f0aa-0000-7000-8000-0000000000a1/platform/google_data_manager";
const conflict = (code: string) => vi.fn(async () => new Response(
  JSON.stringify({ error: { code, message: "server text" } }), { status: 409, headers: { "content-type": "application/json" } },
));
async function saveError(code: string): Promise<ConversionsApiError> {
  vi.stubGlobal("fetch", conflict(code));
  try {
    await requestConversionsApi(`platform.settings.write:x:${code}`, PATH, { method: "PUT", body: {} });
  } catch (error) {
    return error as ConversionsApiError;
  }
  throw new Error("expected a refusal");
}

describe("409 reason codes on a sending-settings save", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks the person to sign in with Google first (sign_in_required)", async () => {
    const error = await saveError("sign_in_required");
    expect(error.message).toBe("Sign in with Google first, then save again.");
    expect(error.code).toBe("sign_in_required");
  });

  it("says the saved sign-in is switched off (credential_alias_inactive)", async () => {
    expect((await saveError("credential_alias_inactive")).message)
      .toBe("The saved sign-in or key for this platform is switched off. Turn it back on, then save again.");
  });

  it("keeps 'this item changed' for resource_changed and other 409s", async () => {
    expect((await saveError("resource_changed")).message).toBe("This item changed. Refresh it before trying again.");
    expect((await saveError("something_else")).message).toBe("This item changed. Refresh it before trying again.");
  });

  it("reloads the form only for resource_changed, so other refusals keep the user's edits (platform and Facebook panels)", () => {
    for (const file of ["platform-sending-panel.tsx", "connections.tsx"]) {
      const panel = readFileSync(new URL(`../src/admin/conversions/app/${file}`, import.meta.url), "utf8");
      expect(panel, file).toContain('if (error instanceof ConversionsApiError && error.code === "resource_changed") void load();');
      expect(panel, file).not.toContain("error.status === 409) void load()");
    }
  });
});
