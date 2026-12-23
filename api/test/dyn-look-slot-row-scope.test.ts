import { beforeAll, describe, expect, it } from "vitest";
import { panelKeyOffered, type LookPanelRole } from "../src/admin/leadgen/look-panel/model";
import type { LookScope } from "../src/public/leadgen/look/shape";
import { adminCall, THEMES_KEY } from "./helpers/dyn-look-b3";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env, hasSqlite } from "./helpers/x06-a2-sqlite";

const keys = ["place.row", "place.row@desktop", "place.row@phone"];
const targets = { theme: "sample", funnel: FUNNEL, part: SEC.a };

describe.skipIf(!hasSqlite)("POST /looks/plan for slot row placement", () => {
  let environment: ReturnType<typeof env>;
  beforeAll(() => {
    const db = seed();
    const { kv, store } = makeKvStub();
    environment = { ...env(db), CACHE: kv };
    const looks = { slot: Object.fromEntries(keys.map(key => [key, "own"])) };
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ looks }), FUNNEL);
    store.set(THEMES_KEY, JSON.stringify({ sample: {
      id: targets.theme, name: "Sample", looks,
      roles: { brand_primary: "#111", accent: "#456", page_bg: "#eee", card: "#fff", text: "#222", success: "#080", error: "#900" },
      typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
      controls: { field_height: "large", button_size: "l", corners: "rounded" },
    } }));
    return () => db.close();
  });

  async function plan(scope: LookScope, changes?: Record<string, string | null>) {
    const part = scope === "part" ? { partType: "QuestionHeadline", partIndex: 0 } : undefined;
    const { status, text } = await adminCall(environment, "POST", "/looks/plan", {
      scope, targetId: targets[scope], part, role: "slot", changes,
    });
    return { status, body: JSON.parse(text) };
  }

  for (const scope of ["theme", "funnel"] as const) {
    it.each(keys)(`${scope} refuses %s`, async key => {
      const reply = await plan(scope, { [key]: "with_next" });
      expect(reply.status).toBe(400);
      // Row placement is part-only. Identify both the field and the refused target.
      const reason = "Set row placement on the part itself.";
      expect(reply.body).toStrictEqual({
        error: reason,
        fields: { [`changes.${key}`]: reason },
        refused: [{ scope, targetId: targets[scope], role: "slot", key, reason }],
      });
    });

    it.each(keys)(`${scope} can clear a stored %s`, async key => {
      const { status, body } = await plan(scope, { [key]: null });
      expect(status).toBe(200);
      expect(body.requests).toMatchObject([{ body: { looks: { slot: { [key]: null } } } }]);
    });
  }

  it.each(["theme", "funnel", "part"] as const)("%s offers the row control only on a part", async scope => {
    const { status, body } = await plan(scope);
    expect(status).toBe(200);
    const offered = (body.model as LookPanelRole).tabs.flatMap(tab => tab.keys.map(item => item.key));
    expect(offered.includes("place.row")).toBe(scope === "part");
    for (const key of keys) expect(panelKeyOffered("slot", key, scope), key).toBe(scope === "part");
  });

  it("plans the join on the selected part", async () => {
    const { status, body } = await plan("part", { "place.row": "with_next" });
    expect(status).toBe(200);
    expect(body.requests).toMatchObject([{ method: "PATCH", url: `/api/admin/leadgen/sections/${SEC.a}` }]);
    expect(body.requests[0].body.content_json.components[0].look.slot).toEqual({ "place.row": "with_next" });
  });
});
