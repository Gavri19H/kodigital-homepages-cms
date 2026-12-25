// T31.2 (X120, X97 13): a table with a Save of its own is named by the page's Save, and leaving asks first.
// Written from the contract page alone. Everything about how the page is built sits in helpers/dyn-t31-funnel.ts.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { closeFunnelBench, openFunnelBench, startFunnelBench, type FunnelBench } from "./helpers/dyn-t31-funnel";

const LONG = 300_000; // the machine may be slow; every wait inside hangs on what happens

describe("T31.2 tables with a Save of their own", () => {
  let b: FunnelBench;
  beforeAll(startFunnelBench, LONG);
  afterAll(closeFunnelBench, LONG);
  afterEach(async () => { await b?.close(); });

  const named = (said: string, area: "Pop-up rules" | "Flow settings") => {
    expect(said, "what the page's Save says").toContain("Unsaved changes in");
    expect(said).toContain(area);
    expect(said).toContain("Save of their own");
    expect(said.trim(), "never 'Saved.' alone").not.toBe("Saved.");
  };
  /** Row 1: 'How often' of the rule changed in the table; nothing else pressed yet. */
  async function oftenChanged() {
    b = await openFunnelBench();
    await b.openPopups();
    const was = await b.often().inputValue();
    expect(was, "set-up: the rule's stored value").toBe(b.oftenBefore);
    await b.setOften(b.oftenAfter);
    return was;
  }

  it("set-up proof: after a real press the browser asks for a changed Name, and is silent when nothing changed", async () => {
    b = await openFunnelBench();
    await b.openPopups();
    expect(await b.reload(), "nothing changed").toBe(false);
    await b.typeName("Made up funnel two");
    expect(await b.reload(), "the Name changed").toBe(true);
  }, LONG);

  it("row 1: 'How often' changed, the page's Save: named, still in the table, not stored", async () => {
    await oftenChanged();
    named(await b.pressPageSave(), "Pop-up rules");
    expect(await b.often().inputValue(), "the change still stands in the table").toBe(b.oftenAfter);
    expect((await b.stored()).often, "not stored").toBe(b.oftenBefore);
  }, LONG);

  it("row 2: the Name changed too: the Name is stored, the table is named", async () => {
    await oftenChanged();
    await b.typeName("Made up funnel two");
    named(await b.pressPageSave(), "Pop-up rules");
    const stored = await b.stored();
    expect(stored.name).toBe("Made up funnel two");
    expect(stored.often).toBe(b.oftenBefore);
    await b.openPopups();
    expect(await b.often().inputValue(), "the change still stands in the table").toBe(b.oftenAfter);
  }, LONG);

  it("row 3a: a rule added, reloaded without a save: the browser asks first", async () => {
    b = await openFunnelBench();
    await b.openPopups();
    await b.addRule();
    expect(await b.ruleCount()).toBe(2);
    expect(await b.reload(), "the browser asks").toBe(true);
    expect((await b.stored()).rules, "nothing was stored").toBe(1);
  }, LONG);

  it("row 3b: the rule removed, reloaded without a save: the browser asks first", async () => {
    b = await openFunnelBench();
    await b.openPopups();
    await b.removeRule();
    expect(await b.ruleCount()).toBe(0);
    expect(await b.reload(), "the browser asks").toBe(true);
    expect((await b.stored()).rules, "nothing was stored").toBe(1);
  }, LONG);

  it("row 4a: Flow pressed first, 'Name in reports' changed, the page's Save: named, then the browser asks", async () => {
    b = await openFunnelBench();
    await b.openFlow();
    await b.typeReportName("Made up report name");
    named(await b.pressPageSave(), "Flow settings");
    expect((await b.stored()).reportName, "not stored").toBe(b.reportNameBefore);
    expect(await b.reload(), "the browser asks").toBe(true);
  }, LONG);

  it("row 4b: Flow pressed first, 'Name in reports' changed, reloaded without a save: the browser asks", async () => {
    b = await openFunnelBench();
    await b.openFlow();
    await b.typeReportName("Made up report name");
    expect(await b.reload(), "the browser asks").toBe(true);
    expect((await b.stored()).reportName, "not stored").toBe(b.reportNameBefore);
  }, LONG);

  it("row 5: the table's own Save, then the page's: 'Saved.', no question, the change stands", async () => {
    await oftenChanged();
    await b.pressTableSave();
    expect((await b.stored()).often, "stored by the table's own Save").toBe(b.oftenAfter);
    expect((await b.pressPageSave()).trim()).toBe("Saved.");
    expect(await b.reload(), "the browser asks").toBe(false);
    await b.openPopups();
    expect(await b.often().inputValue(), "after the reload").toBe(b.oftenAfter);
    expect((await b.stored()).often).toBe(b.oftenAfter);
  }, LONG);

  it("row 6: the change set back, the page's Save: 'Saved.', no question", async () => {
    const was = await oftenChanged();
    await b.setOften(was);
    expect((await b.pressPageSave()).trim()).toBe("Saved.");
    expect(await b.reload(), "the browser asks").toBe(false);
    expect((await b.stored()).often).toBe(b.oftenBefore);
  }, LONG);

  it("row 7: the table's Save refused with a 500: the browser still asks", async () => {
    await oftenChanged();
    await b.refuseTableSave();
    expect((await b.stored()).often, "nothing was stored").toBe(b.oftenBefore);
    expect(await b.often().inputValue(), "the change still stands in the table").toBe(b.oftenAfter);
    expect(await b.reload(), "the browser asks").toBe(true);
  }, LONG);
});
