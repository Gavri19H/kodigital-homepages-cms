import { afterEach, describe, expect, it, vi } from "vitest";

import { RECIPIENT_CODE_EMAIL_FAILED, requestConversionsApi } from "../src/admin/conversions/app/api-client";

const reply = (status: number, error: Record<string, unknown>) => vi.fn(async () => new Response(
  JSON.stringify({ error }), { status, headers: { "content-type": "application/json" } },
));

describe("report recipient code messages", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("says the code is locked after too many wrong guesses (403 recipient_code_locked)", async () => {
    vi.stubGlobal("fetch", reply(403, { code: "forbidden", message: "Forbidden", reason: "recipient_code_locked" }));
    await expect(requestConversionsApi("recipient.verify:r1:123456", "/api/admin/conversions/v1/report-recipients/r1/verify", {
      method: "POST", body: { verification_code: "123456" },
    })).rejects.toThrow("Too many wrong codes. This code is locked: send a new code, then type the newest one.");
  });

  it("says the confirmation email failed only when the service names that reason (503 recipient_code_email_failed)", async () => {
    vi.stubGlobal("fetch", reply(503, { code: "dependency_unavailable", message: "A required dependency is unavailable.", reason: "recipient_code_email_failed" }));
    await expect(requestConversionsApi("recipient.create:r1:person@kodigital.io:1", "/api/admin/conversions/v1/report-recipients", {
      method: "POST", body: { recipient_id: "r1", email_address: "person@kodigital.io" },
    })).rejects.toThrow(RECIPIENT_CODE_EMAIL_FAILED);
  });

  it("keeps the general text for any other 503 on add or re-send (N6)", async () => {
    vi.stubGlobal("fetch", reply(503, { code: "dependency_unavailable", message: "A required dependency is unavailable." }));
    const refusal = requestConversionsApi("recipient.create:r1:person@kodigital.io:2", "/api/admin/conversions/v1/report-recipients", {
      method: "POST", body: { recipient_id: "r1", email_address: "person@kodigital.io" },
    });
    await expect(refusal).rejects.toThrow("A required dependency is unavailable.");
    await expect(refusal).rejects.not.toThrow(RECIPIENT_CODE_EMAIL_FAILED);
  });

  it("keeps the general 403 text for other refusals", async () => {
    vi.stubGlobal("fetch", reply(403, { code: "forbidden", message: "Forbidden" }));
    await expect(requestConversionsApi("recipient.verify:r1:1", "/api/admin/conversions/v1/report-recipients/r1/verify", {
      method: "POST", body: { verification_code: "111111" },
    })).rejects.toThrow("You do not have permission for this action. Ask the accountable owner.");
  });
});
