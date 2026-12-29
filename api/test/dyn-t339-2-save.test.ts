// S0 browser run. Exercise the panel's shared Save through Slider's Width at both editor sizes.
import { describe, expect, it } from "vitest";
import { editor } from "./helpers/t41-stage";
import { world } from "./helpers/dyn-t226-page";
import { setup } from "./helpers/dyn-t309-table";
import { bodyOf, ELSEWHERE, REFUSED, SaveRow, UNSURE } from "./helpers/dyn-t337-save";
import { settle } from "./helpers/dyn-t247-pieces";
import { studioControl } from "./helpers/part-style";

const at = { part: "slider", name: "Width", control: "part-slider/style/width", kind: "words" } as const;
for (const width of [390, 1280]) describe(`panel-beside ${width}`, () => {
  const row = (n: number, name: string, run: (r: SaveRow, read: () => Promise<string>, shown: () => Promise<string[]>) => Promise<void>) =>
    it(`T339-save-panel-${n} ${name}`, async () => {
      const w = await world(["part-slider"]);
      try {
        const f = await setup(w, at.part), p = await editor(w.s, width);
        bodyOf(f.clean).design_overrides = { size: { height: "large", width: "l" } };
        const r = new SaveRow(w, at, f, p);
        await r.start();
        await r.wire();
        const read = async () => bodyOf(await f.read()).design_overrides.size.width;
        const control = studioControl(r.control);
        expect(await control.selected()).toEqual(["Large"]);
        await control.pick("Small");
        await settle(p);
        await expect.poll(control.selected).toEqual(["Small"]);
        await run(r, read, control.selected);
      } finally { await w.close(); }
    }, 150_000);

  row(1, "refusal keeps the draft for retry", async (r, read, shown) => {
    r.fault = "400";
    await r.hit();
    expect(await r.has(REFUSED)).toBe(true);
    expect(await read()).toBe("l");
    expect(await shown()).toEqual(["Small"]);
    r.fault = "";
    await r.hit();
    expect(await read()).toBe("s");
    expect(await r.has(REFUSED)).toBe(false);
  });
  row(2, "lost answer, retry reads the saved width once", async (r, read, shown) => {
    r.fault = "lost";
    await r.hit();
    expect(await read()).toBe("s");
    r.fault = "";
    if (await r.has(UNSURE)) await r.hit();
    expect(r.order()).toMatch(/^PATCH > GET/);
    expect(r.patches()).toHaveLength(1);
    expect((await r.rest()).ok).toBe(true);
    await r.reload();
    expect(await shown()).toEqual(["Small"]);
  });
  row(3, "another window changed Width", async (r, read, shown) => {
    const other = await r.f.read();
    bodyOf(other).design_overrides.size.width = "m";
    await r.seed(other);
    await r.hit();
    expect(await read()).toBe("m");
    expect(await r.has(ELSEWHERE)).toBe(true);
    expect(await shown()).toEqual(["Small"]);
  });
  row(4, "double press sends a single change", async (r, read, shown) => {
    await r.hit(button => button.dblclick());
    expect(r.patches()).toHaveLength(1);
    expect(await read()).toBe("s");
    await r.reload();
    expect(await shown()).toEqual(["Small"]);
  });
  row(5, "stay, then leave without saving", async (r, read, shown) => {
    const { p } = r, start = p.url();
    p.removeAllListeners("dialog");
    for (const leave of [false, true]) {
      const asked: string[] = [];
      p.once("dialog", async d => { asked.push(d.type()); await (leave ? d.accept() : d.dismiss()); });
      await p.locator(".studio-back:visible").first().click({ noWaitAfter: true });
      const dialog = p.locator('dialog:visible,[role=dialog]:visible,[role=alertdialog]:visible').first();
      await expect.poll(async () => asked.length > 0 || await dialog.isVisible()).toBe(true);
      if (!asked.length) await dialog.getByRole("button", { name: leave ? /leave|discard|without/i : /stay|cancel|keep/i }).first().click();
      if (leave) await expect.poll(() => p.url()).not.toBe(start);
      else {
        expect(p.url()).toBe(start);
        expect(await shown()).toEqual(["Small"]);
      }
      expect(await read()).toBe("l");
    }
  });
  row(6, "Duplicate and version B both keep Width", async (r, read) => {
    await r.hit();
    expect(await read()).toBe("s");
    const { w, f, p } = r;
    const line = p.locator(`[data-outline-qid="${f.q}"]`);
    await line.hover();
    await line.locator('summary[aria-label="Part actions"]').click();
    await line.locator('[data-outline-act="duplicate"]').click();
    await settle(p);
    const check = (parts: any[]) => {
      const sliders = parts.filter(x => x.type === "NumberRangeQuestion");
      expect(new Set(sliders.map(x => x.question_id)).size).toBe(2);
      expect(sliders.map(x => x.design_overrides.size.width)).toEqual(["s", "s"]);
    };
    check((await r.save(false)).content_json.components);
    const db = w.s.db;
    const source = db.prepare(`SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id=v.funnel_id
      WHERE f.public_id=? AND v.status='active'`).get(f.funnel) as { public_id: string };
    const b = await w.s.send("POST", "/variants/" + source.public_id + "/fork", { arm: { start: true, share_bp: 5000 } });
    expect(b.public_id).not.toBe(source.public_id);
    const copy = db.prepare(`SELECT s.content_json FROM leadgen_funnel_variants v
      JOIN leadgen_funnel_variant_sections vs ON vs.variant_id=v.id JOIN leadgen_sections s ON s.id=vs.section_id
      WHERE v.public_id=? ORDER BY vs.position LIMIT 1`).get(b.public_id) as { content_json: string };
    check(JSON.parse(copy.content_json).components);
  });
});
