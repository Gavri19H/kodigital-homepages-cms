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

const pin = (fade: boolean) => [390, 1280].flatMap(width => [
  measure("part-button › button", "pin.width", width === 390 ? "350px" : "448px", "300px", width),
  measure("part-button › button", "pin.bottom", "16px", "10px", width),
  measure("part-button › button", "pin.fade", String(fade), String(!fade), width),
].map(row => ({ ...row, section: SEC.b, partType: "ContinueButton", partIndex: 0 })));
function addButton(db: SqliteDb, fade: boolean) {
  const button = { type: "ContinueButton", question_id: "next", props: {
    label: "Next", dyn: { stick: { to: "bottom" }, button_look: { fade, width: "full" } },
  } };
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components: [button] }), SEC.b);
}
function content(db: SqliteDb, section: string = SEC.b) {
  return JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
    .get(section) as { content_json: string }).content_json);
}

it.each([true, false])("saves the measured pinned bounds and fade %s in both consumers without altering other settings", async fade => {
  const p = proposal(pin(fade));
  const studio = target(), operator = target();
  for (const { db } of [studio, operator]) addButton(db, !fade);
  const before = content(studio.db);
  const root = await load(p, studio.request, FUNNEL, SEC.b);
  expect(having(root, "data-copy-button")).toHaveLength(1);
  expect(content(studio.db)).toEqual(before);
  await save(root);
  expect(await apply(p, operator.request)).toMatchObject({ ok: true, skipped: [], sent: 1 });
  Object.assign(before.components[0].props.dyn.button_look, { inset_px: 20, bottom_px: 16, max_width_px: 448, fade });
  expect(content(studio.db)).toEqual(before);
  expect(content(operator.db)).toEqual(before);
});

it("refuses unrelated fields in a pinned suggestion before either consumer writes", async () => {
  const p = JSON.parse(JSON.stringify(proposal(pin(true))));
  p.buttonSettings[0].button_look.sub_line = "Unmeasured copy";
  const { db, request } = target();
  addButton(db, false);
  const before = content(db);
  expect(one(await load(p, request), "data-copy-message").textContent).toMatch(/buttonSettings/);
  await expect(apply(p, request)).rejects.toThrow(/buttonSettings/);
  expect(content(db)).toEqual(before);
});

it("reports a pin refused by the section planner without writing it", async () => {
  const { request } = target();
  const result = await apply(proposal(pin(false)), request);
  expect(result.sent).toBe(0);
  expect(result.skipped).toMatchObject([{ change: { targetId: SEC.b }, reason: expect.stringContaining("pinned Continue") }]);
});

async function duplicate() {
  const { db, request } = target();
  addButton(db, false);
  const response = await request(ADMIN + "/api/admin/leadgen/quotes/61/duplicate", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ copy_sections: true }),
  });
  expect(response.status).toBe(201);
  const { funnels } = await response.json() as { funnels: { public_id: string }[] };
  const id = funnels[0]!.public_id;
  const { cards } = await (await request(ADMIN + "/api/admin/leadgen/dyn/looks-move/" + id + "/compare")).json() as
    { cards: { section_public_id: string }[] };
  const screens = cards.map(c => c.section_public_id);
  expect(screens).toHaveLength(4);
  expect(screens).not.toContain(SEC.a);
  const p = proposal([
    ...pin(true),
    ...[SEC.a, SEC.c].map((section, i) => ({
      ...measure("part-headline › headline", "text.size", i ? "20px" : "28px", "18px"),
      origCard: String(i), section, partType: "QuestionHeadline", partIndex: i ? 0 : 1,
    })),
  ]);
  expect(p.parts).toMatchObject([{ section: SEC.a, partIndex: 1 }]);
  return { db, request, id, screens, p };
}

it.each(["Studio", "operator"])("%s maps an unedited sparse proposal and a pinned button onto a quote duplicate", async client => {
  const { db, request, id, screens, p } = await duplicate();
  const original = [content(db, SEC.a), content(db, SEC.b)];
  if (client === "Studio") await save(await load(p, request, id, screens[0]!));
  else expect(await apply(p, request, id)).toMatchObject({ ok: true, skipped: [] });
  const headings = content(db, screens[0]!).components;
  expect(headings[0].look).toBeUndefined();
  expect(headings[1].look.headline["text.size"]).toBe(28);
  expect(content(db, screens[1]!).components[0].props.dyn.button_look).toMatchObject({ fade: true, max_width_px: 448 });
  expect([content(db, SEC.a), content(db, SEC.b)]).toEqual(original);
});

it("rejects a structural difference on a screen with no exceptions before saving even the theme", async () => {
  const { db, request, id, screens, p } = await duplicate();
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify(content(db, SEC.a)), screens[2]!);
  const writes: string[] = [];
  const recording = (async (path: string, init?: RequestInit) => {
    if (init?.method === "PUT" || init?.method === "PATCH") writes.push(path);
    return request(path, init);
  }) as typeof fetch;
  await expect(apply(p, recording, id)).rejects.toMatchObject({ name: "CopyStructureMismatch" });
  const root = await load(p, recording, id, screens[0]!);
  expect(one(root, "data-copy-message").textContent).toMatch(/structure mismatch.*Screen 3/);
  expect(writes).toEqual([]);
});

it("refuses a duplicate with a different screen count", async () => {
  const { db, request, id, screens, p } = await duplicate();
  db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE section_id = (SELECT id FROM leadgen_sections WHERE public_id = ?)")
    .run(screens.at(-1));
  await expect(apply(p, request, id)).rejects.toMatchObject({ name: "CopyStructureMismatch" });
  expect(one(await load(p, request, id, screens[0]!), "data-copy-message").textContent).toMatch(/different numbers of screens/);
});
