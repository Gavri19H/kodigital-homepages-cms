import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openStage, type Stage, type Tab } from "./helpers/t39-stage";
import { choice, nameBox, NEW, OLD, pressSave, q, read, reads, same, saveAndLoad, say, step, stored, typeLabel, until, waitFor } from "./helpers/dyn-t303s";
import { again, archive, chips, field, FIRST, fixedPrice, isArchived, keeps, keepsFocus, LABEL, LOGO, old, PARTS, type Part, plant, save, type Set322, shot, shown, start, status, waits, without } from "./helpers/dyn-t322";

// T322: a lead offer keeps and shows exactly what is stored, after a Save stored by half and after Archive.
let s: Stage;
beforeAll(async () => { s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true }); }, 120_000);
afterAll(async () => { await s?.close?.(); });

for (const width of [390, 1280]) describe(`${width}px`, () => {
  const row = (name: string, body: (bad: string[], keep: (x: Set322) => Set322) => Promise<void>) => it(`${name} ${width}`, async () => {
    const bad: string[] = []; let p: Tab | undefined;
    try { await body(bad, x => { p = x.p; return x; }); } catch (e) { bad.push(`the case broke off: ${String(e).slice(0, 400)}`); }
    finally { for (const f of bad) say("ROWS.md", `${name} ${width} | ${f}`); await p?.context().close().catch(() => {}); }
    expect(bad.length, bad.join("\n")).toBe(0);
  }, 170_000);

  /** The part added, 'What it sends' changed, Save, 'What it sends' refused: the offer is stored with the part, the version isn't. */
  const half = async (bad: string[], set: Set322, part: Part) => {
    const { p, id, sw } = set; if (part.name === "price") await fixedPrice(s, set);
    const base = await field(s, id, part.field), page = await shown(p, part);
    await part.add(p); const one = (await read(p)).head; await typeLabel(p, LABEL); say("SAID.md", `head ${part.name} ${width} | the part added ${q(one)} | 'What it sends' too ${q((await read(p)).head)}`);
    await step(bad, "both changed", () => waits(p));
    sw.schema = true;
    await step(bad, "Save, refused", async () => {
      const { bad: no, sent } = await save(set);
      await waitFor(() => sw.schemaSeen > 0);
      // T327.1 gives a partial Save its own alert at the top Save.
      const message = "Offer saved. What it sends: Not saved. Try again.";
      const r = await until(p, r => r.said.includes(message), 6000);
      const alert = p.locator('[data-insp-host-status][role="alert"]:visible').and(p.getByText(message, { exact: true }));
      const red = await alert.evaluateAll(nodes => nodes.length === 1 &&
        (globalThis as any).getComputedStyle(nodes[0]).color === "rgb(192, 57, 43)");
      say("SAID.md", `half ${part.name} ${width} | sent ${q(sent)} | ${q(r.said)}`);
      return [...no, ...same(sw.schemaSeen, 1, "refused writings of 'What it sends'"),
        ...red && r.said.includes(message) ? [] : [`no red line '${message}', seen ${q(r.said)}`]];
    });
    await step(bad, "stored after the half Save", async () => { const now = await field(s, id, part.field); say("SAID.md", `stored ${part.name} ${width} | ${base} -> ${now}`);
      return [...now !== base && part.holds.test(now) ? [] : [`the database hasn't the ${part.name}: ${now}, before ${base}`], ...same((await stored(s, id)).label, FIRST, "the stored 'What it sends'")]; });
    sw.schema = false; return { base, page };
  };

  for (const part of PARTS) {
    const line = part.name === "region rule" ? "After 1" : "After 2";
    row(`${line} ${part.name}, taken away again`, async (bad, keep) => {
      const set = keep(await start(s, width)), { p, id } = set, { base, page } = await half(bad, set, part);
      await step(bad, `${part.name} taken away`, async () => { await part.go(p); await part.drop(p, page); return same(await shown(p, part), page, "the tab shows"); });
      await typeLabel(p, FIRST);
      await step(bad, "both put back, the part still stored", () => waits(p));
      if (part.name === "region rule") await shot(p, `lead-offer-half-${width}`);
      await step(bad, "Save", async () => { const { bad: no, sent } = await save(set); say("SAID.md", `second Save ${part.name} ${width} | ${q(sent)}`); return no; });
      await step(bad, "the head after Save", () => reads(p, OLD, false, "Active"));
      await step(bad, "after a reload", async () => { await again(p); return [...await without(s, set, part, page, base), ...same((await stored(s, id)).label, FIRST, "the stored 'What it sends'")]; });
    });
    row(`${line} ${part.name}, left, only 'What it sends' put back`, async (bad, keep) => {
      const set = keep(await start(s, width)), { p, asked } = set;
      await step(bad, "'What it sends' changed and put back before any Save", async () => { await typeLabel(p, LABEL); await typeLabel(p, FIRST); return reads(p, OLD, false, "Active"); });
      let older = false; // does a reload ask already now, before any Save?
      await step(bad, "a reload before any Save", async () => { const from = asked.length; await again(p); older = asked.slice(from).some(a => a.startsWith("beforeunload")); say("SAID.md", `reload before any Save ${part.name} ${width} | asks ${older}`); });
      await half(bad, set, part); const kept = await field(s, set.id, part.field);
      await typeLabel(p, FIRST);
      await step(bad, "nothing waits", () => reads(p, OLD, false, "Active"));
      const tabNow = await shown(p, part), before = asked.length;
      await step(bad, "a reload", async () => { await again(p); const leave = asked.slice(before).filter(a => a.startsWith("beforeunload"));
        if (leave.length && older) old(`${part.name} ${width} | after 'What it sends' was changed and put back a reload asks whether to leave, before any Save as well as after the half Save`);
        return [...leave.length && !older ? ["the browser asks whether to leave, right is that nothing waits"] : [], ...same(await field(s, set.id, part.field), kept, `the stored ${part.name}`), ...same(await shown(p, part), tabNow, "the tab shows"),
          ...part.name === "region rule" && !(await chips(p)).length ? ["the rule shows no chip with the country US"] : []]; });
    });
  }

  for (const pressed of [true, false]) row(`After 3 and 4, 'Active' ${pressed ? "pressed" : "never pressed"}`, async (bad, keep) => {
    const set = keep(await start(s, width, "paused")), { p, id } = set;
    if (pressed) await step(bad, "'Active' pressed", async () => { await choice(p, "Active").click(); return [...await reads(p, OLD, true, "Paused"), ...same(await status(p), "Active", "'Status' shows")]; });
    await step(bad, "Archive", () => archive(set));
    await step(bad, "stored after Archive", () => keeps(s, id, OLD, "archived"));
    await step(bad, "After 3, the page after staying", () => isArchived(p, OLD));
    if (pressed) await shot(p, `lead-offer-archived-${width}`);
    await step(bad, "After 4, the name changed", async () => { await nameBox(p).fill(NEW); return reads(p, NEW, true, "Archived"); });
    await step(bad, "After 4, Save", async () => { const { bad: no, sent } = await save(set); say("SAID.md", `Save after Archive ${width} ${pressed} | ${q(sent)}`); return [...no, ...await keeps(s, id, NEW, "archived")]; });
    await step(bad, "After 4, after a reload", async () => { set.sw.hold = false; await again(p); return [...await isArchived(p, NEW), ...await keeps(s, id, NEW, "archived")]; });
  });

  row("After 3 and 4, 'Active' and a new name waiting", async (bad, keep) => {
    const set = keep(await start(s, width, "paused")), { p, id } = set;
    await choice(p, "Active").click(); await nameBox(p).fill(NEW);
    await step(bad, "Archive", () => archive(set));
    await step(bad, "After 3, only the name waits", async () => [...await keeps(s, id, OLD, "archived"), ...await isArchived(p, NEW, true)]);
    await step(bad, "After 4, Save", async () => [...(await save(set)).bad, ...await keeps(s, id, NEW, "archived"), ...await reads(p, NEW, false, "Archived")]);
  });

  row("'Active' chosen on purpose after the archive", async (bad, keep) => {
    const set = keep(await start(s, width, "paused")), { p, id } = set;
    await choice(p, "Active").click(); await step(bad, "Archive", () => archive(set));
    await step(bad, "'Active' chosen", async () => { await choice(p, "Active").click(); return [...await reads(p, OLD, true, "Archived"), ...same(await status(p), "Active", "'Status' shows")]; });
    await step(bad, "Save", async () => [...(await save(set)).bad, ...await keeps(s, id, OLD, "active"), ...await reads(p, OLD, false, "Active")]);
  });

  for (const way of ["refused", "lost"] as const) row(way === "refused" ? "an archive that is refused" : "an archive whose answer is lost", async (bad, keep) => {
    const set = keep(await start(s, width, "paused")), { p, id, sw } = set;
    await choice(p, "Active").click(); sw.archive = way;
    await step(bad, "Archive", async () => { const found = await archive(set); say("SAID.md", `${way} ${width} | ${q(sw.archiveSeen)} | ${q((await read(p)).said)}`); return [...found, ...same(sw.archiveSeen.length, 1, "requests of the archive")]; });
    sw.archive = ""; await p.keyboard.press("Escape");
    await step(bad, "stored", () => keeps(s, id, OLD, way === "refused" ? "paused" : "archived"));
    await step(bad, "'Active' still waits", async () => [...await waits(p), ...same(await status(p), "Active", "'Status' shows"), ...way === "refused" ? await reads(p, OLD, true, "Paused") : []]);
    await step(bad, "Save", async () => [...(await save(set)).bad, ...await keeps(s, id, OLD, "active"), ...await reads(p, OLD, false, "Active")]);
  });

  row("the head after a half Save", async (bad, keep) => {
    const set = keep(await start(s, width)), { p, id, sw } = set;
    await choice(p, "Paused").click(); await nameBox(p).fill(NEW); await typeLabel(p, LABEL); sw.schema = true;
    await step(bad, "Save, refused", async () => { const { bad: no } = await save(set); await waitFor(() => sw.schemaSeen > 0); return [...no, ...await keeps(s, id, NEW, "paused")]; });
    await step(bad, "the stored name and state, the dot for the rest", () => reads(p, NEW, true, "Paused")); sw.schema = false;
    await step(bad, "'What it sends' put back", async () => { await typeLabel(p, FIRST); return reads(p, NEW, false, "Paused"); });
  });

  row("Archive with 'What it sends' waiting", async (bad, keep) => {
    const set = keep(await start(s, width, "paused")), { p, id } = set;
    await typeLabel(p, LABEL); await step(bad, "Archive", () => archive(set));
    await step(bad, "archived, 'What it sends' still waits", async () => [...await keeps(s, id, OLD, "archived"), ...await isArchived(p, OLD, true)]);
    await step(bad, "Save", async () => { const load = await saveAndLoad(p); return [...load, ...same(await stored(s, id), { name: OLD, status: "archived", label: LABEL }, "stored"), ...await isArchived(p, OLD)]; });
  });

  row("the focus after Save and Archive", async (bad, keep) => {
    const set = keep(await start(s, width, "paused")), { p, sw } = set;
    await step(bad, "a whole Save", async () => { await nameBox(p).fill(NEW); for (const f of await keepsFocus(p, "a whole Save", () => save(set))) old(`the focus ${width} | ${f}`); });
    await step(bad, "a half Save", async () => { await typeLabel(p, LABEL); await p.locator("button, a, [role=tab]").filter({ visible: true, hasText: /^\s*Partner\s*$/ }).first().click(); await nameBox(p).fill(OLD); sw.schema = true; const found = await keepsFocus(p, "a half Save", () => save(set)); sw.schema = false; return found; });
    await step(bad, "Archive", () => keepsFocus(p, "Archive", () => archive(set)));
  });

  row("a Save that is stored whole", async (bad, keep) => {
    const set = keep(await start(s, width)), { p, id } = set;
    const sent = (from: number) => p.sent.slice(from).filter(w => !["GET", "HEAD"].includes(w.method) && w.path.includes(id)).map(w => `${w.method} ${w.path.split(id)[1] || "offer"}`).sort();
    await nameBox(p).fill(NEW); await typeLabel(p, LABEL); let from = p.sent.length;
    await step(bad, "Save of both", async () => [...await saveAndLoad(p), ...same(sent(from).filter(w => w !== "POST /payload/sample-answers"), ["PATCH offer", "POST /payload-schemas"], "requests"), ...same(await stored(s, id), { name: NEW, status: "active", label: LABEL }, "stored"), ...await reads(p, NEW, false, "Active")]);
    from = p.sent.length;
    await step(bad, "Save of the name only", async () => { await nameBox(p).fill(OLD); await until(p, r => r.head.includes("DOT"), 2000); await pressSave(p); await waitFor(() => sent(from).length > 0); await p.waitForTimeout(1500);
      return [...same(sent(from).filter(w => w !== "POST /payload/sample-answers"), ["PATCH offer"], "requests"), ...same(await stored(s, id), { name: OLD, status: "active", label: LABEL }, "stored"), ...await reads(p, OLD, false, "Active")]; });
  });

  row("the planted faults", async (bad, keep) => {
    const set = keep(await start(s, width)), { p, id } = set, logo = PARTS.find(x => x.name === "Logo")!, patch = (body: Record<string, unknown>) => s.send("PATCH", `/offers/${id}`, body);
    await step(bad, "After 2", async () => { const base = await field(s, id, logo.field), page = await shown(p, logo);
      return plant("After 2", width, () => without(s, set, logo, page, base), async () => { await patch({ static_logo_url: LOGO }); await again(p); }, async () => { await patch({ static_logo_url: null }).catch(() => patch({ static_logo_url: "" })); await again(p); }, /still (holds|shows) the Logo/); });
    await step(bad, "After 1", async () => { await again(p); await nameBox(p).fill(NEW); const dot = (v: string) => p.evaluate(`for (const e of document.querySelectorAll('[title="Unsaved changes"]')) e.style.visibility='${v}'`);
      return plant("After 1", width, () => waits(p), () => dot("hidden"), () => dot(""), /the orange dot is gone/); });
    await step(bad, "After 3", async () => { await patch({ offer_name: NEW, status: "archived" }); await again(p);
      return plant("After 3", width, () => isArchived(p, NEW), () => choice(p, "Active").click(), () => choice(p, "Archived").click(), /the head reads|'Status' shows/); });
    await step(bad, "After 4", () => plant("After 4", width, () => keeps(s, id, NEW, "archived"), () => patch({ status: "active" }), () => patch({ status: "archived" }), /^stored: /));
  });
});
