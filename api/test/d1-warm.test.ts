import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tableBodies } from "../scripts/verify/worker-config";
import worker, { D1Warm, type WarmEnv } from "../src/d1-warm/index";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(readonly ctx: DurableObjectState, readonly env: WarmEnv) {}
  },
}));

function objectFixture() {
  const values = new Map<string, string>();
  let alarmAt: number | null = null;
  const storage = {
    get: async (key: string) => values.get(key),
    put: vi.fn(async (key: string, value: string) => { values.set(key, value); }),
    getAlarm: async () => alarmAt,
    setAlarm: vi.fn(async (time: number) => { alarmAt = time; }),
  };
  const run = vi.fn<() => Promise<{ meta: Partial<D1Meta> }>>().mockResolvedValue({ meta: {} });
  const prepare = vi.fn((_query: string) => ({ run }));
  const withSession = vi.fn((_constraint: string) => ({ prepare }));
  const state = { storage } as unknown as DurableObjectState;
  const env = { DB: { withSession } } as unknown as WarmEnv;
  return { newObject: () => new D1Warm(state, env), storage, withSession, prepare, run };
}

function events(): unknown[] {
  return vi.mocked(console.log).mock.calls.map(args => {
    expect(args).toHaveLength(1);
    return JSON.parse(args[0]);
  });
}

describe("regional D1 warming", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(Date, "now").mockReturnValue(1_000);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it.each([
    ["enam", "ENAM", false],
    ["wnam", "EEUR", true],
  ] as const)("does one first-unconstrained SELECT 1 from %s, records %s and re-arms after 30 s", async (hint, region, primary) => {
    const f = objectFixture();
    await f.newObject().fetch(new Request(`https://warm/ensure?hint=${hint}`));
    f.storage.setAlarm.mockClear();
    f.run.mockImplementationOnce(async () => {
      vi.mocked(Date.now).mockReturnValue(1_083);
      return { meta: { served_by_region: region, served_by_primary: primary } };
    });

    // A fresh instance must recover its hint from durable storage.
    await f.newObject().alarm();
    expect(f.withSession.mock.calls).toEqual([["first-unconstrained"]]);
    expect(f.prepare.mock.calls).toEqual([["SELECT 1"]]);
    expect(f.run.mock.calls).toEqual([[]]);
    expect(events()).toEqual([{ evt: "d1-warm", hint, served_by_region: region, served_by_primary: primary, ms: 83 }]);
    expect(f.storage.setAlarm.mock.calls).toEqual([[31_083]]);
  });

  it("logs up to 200 characters of a D1 error message and re-arms once", async () => {
    const f = objectFixture();
    await f.storage.put("hint", "enam");
    const message = "D1 replica unavailable: " + "retry later ".repeat(25);
    f.run.mockRejectedValueOnce(new Error(message));

    await expect(f.newObject().alarm()).resolves.toBeUndefined();
    expect(events()).toEqual([{ evt: "d1-warm-error", hint: "enam", operation: "read", message: message.slice(0, 200) }]);
    expect(f.run).toHaveBeenCalledTimes(1);
    expect(f.storage.setAlarm.mock.calls).toEqual([[31_000]]);
  });

  it("accepts missing D1 routing metadata and lets the next ensure recover a failed re-arm", async () => {
    const f = objectFixture();
    await f.storage.put("hint", "wnam");
    f.storage.setAlarm.mockRejectedValueOnce(new Error("alarm storage unavailable"));

    await expect(f.newObject().alarm()).resolves.toBeUndefined();
    expect(events()).toEqual([
      { evt: "d1-warm", hint: "wnam", ms: 0 },
      { evt: "d1-warm-error", hint: "wnam", operation: "rearm", message: "alarm storage unavailable" },
    ]);
    await f.newObject().fetch(new Request("https://warm/ensure?hint=wnam"));
    expect(f.storage.setAlarm.mock.calls).toEqual([[31_000], [1_000]]);
    expect(await f.storage.getAlarm()).toBe(1_000);
  });

  it("stores the hint and arms immediately only when the object has no alarm", async () => {
    const f = objectFixture();
    const request = new Request("https://warm/ensure?hint=wnam");
    expect((await f.newObject().fetch(request)).status).toBe(204);
    vi.mocked(Date.now).mockReturnValue(1_500);
    expect((await f.newObject().fetch(request)).status).toBe(204);

    expect(await f.storage.get("hint")).toBe("wnam");
    expect(f.storage.put.mock.calls).toEqual([["hint", "wnam"]]);
    expect(f.storage.setAlarm.mock.calls).toEqual([[1_000]]);
    expect(f.withSession).not.toHaveBeenCalled();
  });

  it.each(["success", "rejection", "503 response"])("ensures both named objects at their locations after an ENAM %s", async outcome => {
    const east = vi.fn(async () => new Response(null, { status: 204 }));
    const west = vi.fn(async () => new Response(null, { status: 204 }));
    if (outcome === "rejection") east.mockRejectedValueOnce(new Error("object unavailable"));
    if (outcome === "503 response") east.mockResolvedValueOnce(new Response(null, { status: 503, statusText: "Service Unavailable" }));
    const namespace = {
      idFromName: vi.fn((name: string) => ({ name })),
      get: vi.fn((id: { name: string }) => ({ fetch: id.name === "warm:enam" ? east : west })),
    };
    const env = { D1_WARM: namespace } as unknown as WarmEnv;
    await worker.scheduled({ cron: "* * * * *", scheduledTime: 1_000, noRetry() {} }, env);

    expect(namespace.idFromName.mock.calls).toEqual([["warm:enam"], ["warm:wnam"]]);
    expect(namespace.get.mock.calls).toEqual([
      [{ name: "warm:enam" }, { locationHint: "enam" }],
      [{ name: "warm:wnam" }, { locationHint: "wnam" }],
    ]);
    expect(east.mock.calls).toEqual([["https://warm/ensure?hint=enam"]]);
    expect(west.mock.calls).toEqual([["https://warm/ensure?hint=wnam"]]);
    expect(events()).toEqual(outcome === "success" ? [] : [{ evt: "d1-warm-error", hint: "enam", operation: "ensure",
      message: outcome === "rejection" ? "object unavailable" : "HTTP 503 Service Unavailable" }]);
  });

  it("returns 404 for public ensure requests and rejects unknown hints on the object", async () => {
    expect((await worker.fetch(new Request("https://warm/ensure?hint=enam"))).status).toBe(404);
    const f = objectFixture();
    expect((await f.newObject().fetch(new Request("https://warm/ensure?hint=unknown"))).status).toBe(404);
    expect(f.storage.setAlarm).not.toHaveBeenCalled();
  });
});

const warmConfig = readFileSync(new URL("../wrangler.d1-warm.toml", import.meta.url), "utf8");
const mainConfig = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");

// These tables use only single-line strings, booleans and arrays.
function settings(config: string, header: string): Record<string, unknown> | undefined {
  const [body, duplicate] = tableBodies(config, header);
  expect(duplicate, header).toBeUndefined();
  if (body === undefined) return undefined;
  const fields: Record<string, unknown> = {};
  for (const line of body.split("\n")) {
    const entry = /^\s*(\w+)\s*=\s*([^#]+?)(?:\s*#.*)?$/.exec(line);
    if (entry) fields[entry[1]!] = JSON.parse(entry[2]!);
  }
  return fields;
}

describe("standalone warmer deployment", () => {
  it("retries the warmer deploy up to four times for the selected environment", () => {
    const workflow = readFileSync(new URL("../../.github/workflows/deploy.yml", import.meta.url), "utf8");
    const step = workflow.match(/^ {6}- name: Deploy replica warmer\n {8}run: \|\n((?: {10}[^\n]*\n?|[ \t]*\n)+)/m)?.[1];
    expect(step).toMatch(/^\s*for attempt in 1 2 3 4; do$/m);
    expect(step).toMatch(/^ {12}if npx wrangler deploy -c wrangler\.d1-warm\.toml --env "\$TARGET_ENV"; then\n {14}exit 0\n {12}fi$/m);
    expect(step?.trimEnd()).toMatch(/\n {10}done\n {10}exit 1$/);
  });

  it.each(["default", "perfstage", "production"])("configures the %s Worker, cron, Durable Object and D1 database", target => {
    const prefix = target === "default" ? "" : `env.${target}.`;
    const env = settings(warmConfig, prefix ? `[env.${target}]` : "");
    const perfstage = target === "perfstage";
    expect(env?.name).toBe(perfstage ? "kodigital-cms-d1-warm-perfstage" : "kodigital-cms-d1-warm");
    expect({ ...settings(warmConfig, ""), ...env }).toMatchObject({
      main: "src/d1-warm/index.ts",
      compatibility_date: settings(mainConfig, "")?.compatibility_date,
      workers_dev: false,
      preview_urls: false,
    });
    expect(settings(warmConfig, `[${prefix}triggers]`) ?? settings(warmConfig, "[triggers]"))
      .toEqual({ crons: ["* * * * *"] });
    expect(settings(warmConfig, `[${prefix}observability]`) ?? settings(warmConfig, "[observability]"))
      .toMatchObject({ enabled: true });
    expect(settings(warmConfig, `[[${prefix}durable_objects.bindings]]`)).toEqual({ name: "D1_WARM", class_name: "D1Warm" });
    expect(settings(warmConfig, `[[${prefix}migrations]]`)).toEqual({ tag: "d1-warm-1", new_sqlite_classes: ["D1Warm"] });
    expect(settings(warmConfig, `[[${prefix}d1_databases]]`)).toEqual({
      binding: "DB",
      database_name: perfstage ? "kodigital-homepages-cms-perfstage" : "kodigital-homepages-cms-db",
      database_id: perfstage ? "a3fe7c6b-1bff-4b07-8a7c-a783401ab4ce" : "caa649b9-128e-4912-97c8-3e3d4a394800",
    });
  });

  it("has no Worker routes or D1 migrations directory", () => {
    expect(warmConfig).not.toMatch(/^\s*\[*(?:env\.[\w-]+\.)?(?:routes?|migrations_dir)\b/m);
  });

  it("keeps Durable Object bindings and migrations out of the main Worker's gradual release", () => {
    expect(mainConfig).not.toMatch(/^\s*\[*(?:env\.[\w-]+\.)?(?:durable_objects|migrations)\b/m);
  });
});
