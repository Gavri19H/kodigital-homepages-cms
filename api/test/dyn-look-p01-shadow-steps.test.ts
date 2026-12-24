// The look panel shows what a shadow step draws. A funnel with its own shadow scale gets its own numbers, through the real plan route.
import { afterEach, beforeEach, expect, it } from "vitest";
import { shadowNumbers } from "../src/admin/leadgen/look-panel/model";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, type ThemeJson } from "../src/public/leadgen/designs/theme";
import { ADMIN, FUNNEL, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import type { SqliteDb } from "./helpers/x06-a2-sqlite";

const headers = { "Content-Type": "application/json" };
let db: SqliteDb;
let send: typeof fetch;
beforeEach(() => { db = seed(); send = routerFetch(db); });
afterEach(() => db.close());

function start(theme: object) {
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify(theme), FUNNEL);
}
async function plan() {
  const reply = await send(ADMIN + "/api/admin/leadgen/looks/plan", { method: "POST", headers,
    body: JSON.stringify({ scope: "funnel", targetId: FUNNEL, role: "progress_label", changes: { "state.upcoming.text_colour": "#634a81" } }) });
  expect(reply.status).toBe(200);
  return await reply.json() as {
    model: { drawn: Record<string, Record<string, object>>; levels: { own: object; below: object } };
    requests: { url: string; method: string; body: unknown }[];
  };
}

it.each(["none", "high"])("the plan gives the funnel's own shadow steps, before and after a save (%s)", async shadow => {
  const looks = { progress_label: { "text.size": 30 } };
  start({ looks });
  const usual = (await plan()).model.drawn;
  start({ looks, scales: { shadow } });
  const steps = shadowNumbers(resolveTokens(getFunnelDesign(null), { scales: { shadow } } as ThemeJson, null).design.shadow);
  const { model, requests } = await plan();
  expect(model.drawn).toEqual(steps);
  expect(model.drawn).not.toEqual(usual);
  expect(model.levels.own).toMatchObject({ "text.size": 30 });
  expect(model.levels.below).not.toHaveProperty(["text.size"], 30);
  expect(requests.length).toBeGreaterThan(0);
  for (const r of requests) expect((await send(ADMIN + r.url, { method: r.method, headers, body: JSON.stringify(r.body) })).status).toBe(200);
  const stored = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string };
  expect(JSON.parse(stored.theme_json)).toMatchObject({ scales: { shadow },
    looks: { progress_label: { "text.size": 30, "state.upcoming.text_colour": "#634a81" } } });
  expect((await plan()).model.drawn).toEqual(steps);
});
