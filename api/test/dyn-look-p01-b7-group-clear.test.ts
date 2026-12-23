// B7-5 · Part defaults / Buttons and Cards / Background. Read the committed
// funnel after the real PUT, including the interval before a batch rolls back.
import { describe, expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { saveLooks } from "../src/public/leadgen/look/save";
import { ADMIN, FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

const theme = {
  id: "thm_x", name: "Sample",
  roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const button = { group: "button_defaults", role: "button", other: { card_defaults: { padding_px: 16 } } };
const card = { group: "card_defaults", role: "column", other: { button_defaults: { padding_px: 16 } } };
const target = { scope: "funnel", targetId: FUNNEL } as const;

function editor(saved: boolean, part = button as typeof button | typeof card, padding = false) {
  const db = seed();
  onTestFinished(() => db.close());
  const { store, kv } = makeKvStub();
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  const bindings = { ...env(db), CACHE: kv };
  const unchanged = { ...(saved ? { theme_id: theme.id } : { version: 1 }), ...part.other, engine: "dyn" };
  const rest = padding ? { padding_px: 12 } : {};
  const initial = { ...unchanged, [part.group]: { background_role: "accent", ...rest } };
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify(initial), FUNNEL);
  function read() {
    const row = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string };
    return row.theme_json;
  }
  const colour = { ...target, role: part.role, changes: { "box.fill.colour": "accent" } };
  const headline = { ...target, role: "headline", changes: { "text.size": 33 } };
  async function save(refuseSecond = false) {
    let opened: string | null = null;
    let during: string | undefined;
    let refusal: number | undefined;
    const result = await saveLooks(refuseSecond ? [colour, headline] : [colour], {
      ...target, admin: ADMIN, async fetch(url, init) {
        const { pathname, search } = new URL(url);
        const send = (options: RequestInit) => admin.request(pathname + search, options, bindings);
        if (pathname.endsWith("/theme") && init.method === "PUT" && JSON.parse(String(init.body)).looks?.headline) {
          during = read();
          if (!opened) throw new Error("Missing theme revision");
          const headers = new Headers(init.headers);
          headers.set("If-Match", opened);
          const response = await send({ ...init, headers });
          refusal = response.status;
          return response;
        }
        const response = await send(init);
        if (pathname.endsWith("/theme") && init.method === "GET") opened ??= response.headers.get("ETag");
        return response;
      },
    });
    if (refuseSecond) {
      expect(refusal).toBe(412);
      expect(result.ok).toBe(false);
      expect(read()).toBe(JSON.stringify(initial));
      return during!;
    }
    expect(result).toMatchObject({ ok: true, refused: [] });
    return read();
  }
  function check(raw: string) {
    const record = JSON.parse(raw);
    const expected = { ...unchanged, looks: { [part.role]: colour.changes } };
    // Inline themes may retain an empty object. A reference cannot.
    const keep = padding || (!saved && Object.hasOwn(record, part.group));
    expect(record, raw).toStrictEqual(keep ? { ...expected, [part.group]: rest } : expected);
    for (const [key, value] of Object.entries(unchanged)) {
      expect(JSON.stringify(record[key])).toBe(JSON.stringify(value));
    }
  }
  return { save, check };
}

describe.each(["saved", "inline"])("B7-5 · %s theme", kind => {
  const saved = kind === "saved";
  it("clears the last button background", async () => {
    const e = editor(saved);
    e.check(await e.save());
  });
  it("clears only the background beside button padding", async () => {
    const e = editor(saved, button, true);
    e.check(await e.save());
  });
  it("clears the last card background", async () => {
    const e = editor(saved, card);
    e.check(await e.save());
  });
  it("keeps the same bytes on a second save", async () => {
    const e = editor(saved);
    const first = await e.save();
    expect(await e.save()).toBe(first);
    e.check(first);
  });
  it("restores the exact original after a later refusal", async () => {
    const e = editor(saved);
    e.check(await e.save(true));
  });
});
