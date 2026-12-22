import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { applyProposal, lookSaveBuilder } from "../scripts/looks-copy/apply-proposal";
import { buildProposalV1 } from "../scripts/looks-copy/to-v1";
import { copyLookModule } from "../src/admin/leadgen/looks-copy/studio";
import type { LookShape, Observation, ProposalV1 } from "../src/admin/leadgen/looks-copy/types";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { LOOK_SHAPE } from "../src/public/leadgen/look/shape";
import { ADMIN, FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { fakeDocument, having, one } from "./helpers/dyn-look-s6-dom";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const databases: SqliteDb[] = [];
afterEach(() => { while (databases.length) databases.pop()!.close(); });
function target() {
  const db = seed();
  databases.push(db);
  const { kv, store } = makeKvStub();
  const context = { ...env(db), CACHE: kv };
  const request = (async (path: string, init?: RequestInit) => {
    const url = new URL(path, ADMIN);
    return admin.request(url.pathname + url.search, init, context);
  }) as typeof fetch;
  const theme = () => JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?")
    .get(FUNNEL) as { theme_json: string }).theme_json);
  return { db, store, request, theme };
}

function measure(role: string, prop: string, orig: string, ours: string, width = 390): Observation {
  return { funnel: "sample", origCard: "one", oursCard: "one", part: role.split(" › ")[0]!, el: role.split(" › ")[1]!, state: "settled",
    role, prop, orig, ours, width };
}
function proposal(rows: Observation[]) {
  const { v1, issues } = buildProposalV1(rows, { funnel: "sample", shape: LOOK_SHAPE as unknown as LookShape, visible: () => true });
  expect(issues).toEqual([]);
  return v1;
}

// Run the embedded panel and the operator against independent copies of the real admin router.
async function load(p: ProposalV1, request: typeof fetch, funnel = FUNNEL, section: string = SEC.a) {
  const doc = fakeDocument(), root = doc.createElement("div");
  const current = await (await request(ADMIN + "/api/admin/leadgen/sections/" + section)).json() as { content_json: unknown };
  const window = { fetch: request, __LG_INSPECTOR__: {
    funnelContext: async () => ({ public_id: funnel }),
    module: (_key: string, panel: { mount(root: unknown, studio: unknown): void }) =>
      panel.mount(root, { state: () => ({ public_id: section, content: current.content_json }), draftSection: () => ({}) }),
  } };
  runInNewContext(copyLookModule.script, { window, document: doc });
  const input = one(root, "data-copy-file");
  Object.assign(input, { files: [{ name: "proposal.json", text: async () => JSON.stringify(p) }] });
  input.fire("change");
  await vi.waitFor(() => expect(one(root, "data-copy-message").textContent).not.toMatch(/^Reading/));
  return root;
}
async function save(root: Awaited<ReturnType<typeof load>>) {
  expect(one(root, "data-copy-message").textContent).toBe("");
  const button = one(root, "data-copy-save");
  expect(button.disabled).toBe(false);
  button.fire("click");
  await vi.waitFor(() => expect(one(root, "data-copy-status").textContent).toMatch(/^Saved/));
}
function apply(p: ProposalV1, request: typeof fetch, funnelId = FUNNEL) {
  return applyProposal(p, { admin: ADMIN, funnelId, dryRun: false, build: lookSaveBuilder, fetch: request, log() {} });
}

it("F3 saves all eight equal values projected from a linked theme in both copies", async () => {
  const p = proposal([
    measure("part-button › button", "box.border", "none", "1px solid #112233"),
    measure("part-button › button", "box.shadow", "none", "#112233 1px 2px 3px 4px"),
    measure("part-headline › headline", "text.size", "26px", "20px"),
    measure("part-headline › headline", "text.weight", "800", "400"),
  ]);
  expect(p.counts.themeKeys).toBe(8);
  const studio = target(), operator = target();
  for (const { db, store } of [studio, operator]) {
    store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: {
      id: "sample", name: "Sample", button_style: { fill: "fill" },
      roles: { brand_primary: "#123", accent: "#456", page_bg: "#fff", card: "#fff", text: "#111", success: "#080", error: "#900" },
      typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16, headline_px: 26, headline_weight: 800 },
      controls: { field_height: "large", button_size: "l", corners: "rounded" },
    } }));
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ theme_id: "sample" }), FUNNEL);
  }
  for (const [role, values] of Object.entries(p.theme)) {
    const result = await studio.request(ADMIN + "/api/admin/leadgen/looks/plan", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope: "funnel", targetId: FUNNEL, role }),
    });
    const before = await result.json() as { values: unknown; sources: Record<string, { from: string }> };
    expect(before.values).toMatchObject(values);
    for (const key of Object.keys(values)) expect(before.sources[key]?.from).toBe("old");
  }
  const root = await load(p, studio.request);
  expect(having(root, "data-copy-compare", "change")).toHaveLength(8);
  expect(studio.theme().looks).toBeUndefined();
  await save(root);
  expect(await apply(p, operator.request)).toMatchObject({ ok: true, skipped: [] });
  expect(operator.theme().looks).toEqual(p.theme);
  expect(studio.theme()).toEqual(operator.theme());
  const reloaded = await load(p, studio.request);
  expect(having(reloaded, "data-copy-compare", "same")).toHaveLength(8);
  expect(one(reloaded, "data-copy-save").disabled).toBe(true);
});
