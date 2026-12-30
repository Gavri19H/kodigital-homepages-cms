import { describe, expect, it, vi } from "vitest";
import { draw, slotless } from "./helpers/dyn-look-drawing";
import { ask, difference, DRAWN, F, inTheWorld, place, S, store, V, visitor, type Answer, type Row } from "./helpers/preview-world";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const page: Row = DRAWN["version A"]!;
const editor: Row = DRAWN["canvas, a saved look"]!;

describe.skipIf(!hasSqlite)("prepared section preview", () => {
  inTheWorld();

  it("section failure", async () => {
    const clean = await ask(editor);
    expect(clean.status).toBe(200);
    const retry = await draw(editor, { fail: ["section"], once: true });
    expect(retry.times("section")).toBe(2);
    expect(difference(retry.reply, clean)).toBe("");
    const failed = await draw(editor, { fail: ["section"] });
    expect(failed.times("section")).toBe(2);
    expect(failed.reply.status).toBe(500);
  });

  for (const missing of ["funnel", "version", "identity", "bundle", "shared rows", "own rows"] as const) {
    it("missing " + missing, async () => {
      const retry = await draw(page, { missing, once: true });
      expect(retry.times(missing)).toBe(2);
      expect(retry.reply.status).toBe(200);
      expect(difference(retry.reply, await ask(page))).toBe("");

      const absent = await draw(page, { missing });
      expect(absent.times(missing)).toBe(2);
      const required = missing === "funnel" || missing === "version" || missing === "identity";
      expect(absent.reply.status).toBe(required ? 404 : 200);
    });
  }

  it("foreign owner on the checkout page", async () => {
    const body: Row = visitor(place(F.by_version, V.most), { section_public_id: S.other });
    const clean: Answer = await ask(body);
    expect(clean.status).toBe(200);
    const prepare: typeof store.sdb.prepare = store.sdb.prepare.bind(store.sdb);
    let injected: boolean = false;
    vi.spyOn(store.sdb, "prepare").mockImplementation((sql: string) => {
      if (injected || !sql.includes("p.variant_id = i.value")) return prepare(sql);
      // Leave the first page with V.most so the missing-owner check passes.
      const changed: string = sql.replace("i.value AS owner", "CASE WHEN p.position = 1 THEN 13 ELSE i.value END AS owner");
      injected = changed !== sql;
      return prepare(changed);
    });
    expect(difference(await ask(body), clean)).toBe("");
    expect(injected).toBe(true);
  });

  it("failed read of directly placed sections", async () => {
    slotless(); // The header counter shows the position of V.old's directly placed section.
    const body: Row = visitor(place(F.old, V.old), { section_public_id: S.other });
    const clean: Answer = await ask(body);
    expect(clean.status).toBe(200);
    const retry: Awaited<ReturnType<typeof draw>> = await draw(body, { fail: ["own rows"], once: true });
    expect(difference(retry.reply, clean)).toBe("");
    expect(retry.times("own rows")).toBeGreaterThan(0);
  });

  it("slotless steps", async () => {
    slotless();
    const clean = await draw(page);
    expect(clean.reply.status).toBe(200);
    expect(clean.times("serial pages")).toBe(0);
    // The header numbers the current page. Its position must agree with the direct loader.
    expect(clean.reply.pieces.some(part => part.includes('<span class="lg-frame-header-counter'))).toBe(true);
    const retry = await draw(page, { missing: "shared rows" });
    expect(retry.times("direct")).toBe(1);
    expect(difference(retry.reply, clean.reply)).toBe("");
  });

  it("invalid context", async () => {
    const body = { ...editor, frame_context: { ...place(F.new, V.a), site_id: 0 } };
    const { reply, times } = await draw(body, { fail: ["funnel"] });
    expect(times("section")).toBe(2);
    expect(times("funnel")).toBe(1);
    expect(reply.status).toBe(400);
  });

  it("count before theme", async () => {
    const { reply, times } = await draw(page, { fail: ["count", "theme"] });
    expect(times("theme")).toBeGreaterThan(0);
    expect(reply.status).toBe(500);
    expect(String(vi.mocked(console.error).mock.calls[0]?.[0])).toContain("fault count");
  });

  it("default template", async () => {
    const body: Row = DRAWN["an archived version"]!;
    const clean = await ask(body);
    expect(clean.status).toBe(200);
    const retry = await draw(body, { fail: ["default"], once: true });
    expect(retry.times("default")).toBe(2);
    expect(difference(retry.reply, clean)).toBe("");
    const absent = await draw(body, { fail: ["default"] });
    expect(absent.reply.status).toBe(200);
    expect(absent.reply.whole).not.toBe(clean.whole);
  });

  it("unsaved draft", async () => {
    const { reply, times } = await draw({ ...editor, section_public_id: S.unknown });
    expect(times("section")).toBe(1);
    expect(times("serial pages")).toBe(0);
    expect(reply.status).toBe(200);
  });
});
