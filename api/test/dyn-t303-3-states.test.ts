import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openStage, type Stage, type Tab } from "./helpers/t39-stage";
import { choice, LABEL, nameBox, NEW, offerPath, OLD, open, opener, picture, plantLine, pressSave, q, reads, refusal, same, saveAndLoad, say, step, stored, typeLabel, until, waitFor } from "./helpers/dyn-t303s";

// T303: the state in the head is the stored one, also after a Save stored by half and after Archive with the page kept; the red line between the widths.
let s: Stage;
beforeAll(async () => { s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true }); }, 120_000);
afterAll(async () => { await s?.close?.(); });
const BETWEEN = [1100, 1018, 950, 901, 900, 800, 769, 768, 700, 641, 640];

for (const width of [390, 1280]) describe(`${width}px`, () => {
  const row = (name: string, body: (bad: string[]) => Promise<Tab | void>, limit = 170_000) => it(`${name} ${width}`, async () => {
    const bad: string[] = []; let p: Tab | void = undefined;
    try { p = await body(bad); } finally { for (const f of bad) say("ROWS.md", `${name} ${width} | ${f}`); await p?.context().close(); }
    expect(bad.length, bad.join("\n")).toBe(0);
  }, limit);

  row("a half-stored Save", async bad => {
    const partial = "Offer saved. What it sends: Not saved. Try again.";
    let refuse = false, refused = 0;
    const { p, id } = await open(s, width, p => p.route(u => /\/payload-schemas$/.test(u.pathname), route => {
      if (!refuse || route.request().method() !== "POST") return route.fallback();
      refused++; return route.fulfill({ status: 400, contentType: "application/json", body: '{"error":"schema refused"}' }); }));
    await step(bad, "the three changes", async () => { await choice(p, "Paused").click(); await nameBox(p).fill(NEW); await typeLabel(p, LABEL); return reads(p, NEW, true, "Active"); });
    refuse = true;
    const red = async () => {
      const line = p.getByText(partial, { exact: true }).filter({ visible: true });
      await line.waitFor({ timeout: 6000 });
      return same(await line.evaluate(e => (globalThis as any).getComputedStyle(e).color), "rgb(192, 57, 43)", "half Save refusal in red");
    };
    await step(bad, "Save, the version refused", async () => {
      await pressSave(p); await waitFor(() => refused > 0);
      return [...same(refused, 1, "refused writings of the version"), ...await red()];
    });
    await step(bad, "stored after the half Save", async () => same(await stored(s, id), { name: NEW, status: "paused", label: "" }, "stored"));
    await step(bad, "the head after the half Save", () => reads(p, NEW, true, "Paused"));
    await step(bad, "the red line stands", async () => { await p.waitForTimeout(500); return red(); });
    await picture(p, `half-${width}`); refuse = false;
    await step(bad, "the next Save", async () => { const load = await saveAndLoad(p); return [...load, ...same(await stored(s, id), { name: NEW, status: "paused", label: LABEL }, "stored")]; });
    await step(bad, "after the next Save", async () => { await until(p, r => !r.said.includes(partial) && !r.red.length && !r.head.includes("DOT"), 8000); const found = [...await reads(p, NEW, false, "Paused"), ...same(await p.getByText(partial, { exact: true }).count(), 0, "half Save refusal after retry")], r = await until(p, r => !r.red.length, 1000); return [...found, ...r.red.length ? [`the red line still stands: ${q(r.red)}`] : []]; });
    return p;
  });

  row("Archive, and staying", async bad => {
    const { p, id } = await open(s, width), asked: string[] = []; let stay = 0;
    p.removeAllListeners("dialog"); p.on("dialog", d => { asked.push(`${d.type()}: ${d.message()}`); if (d.type() === "beforeunload") { stay++; d.dismiss().catch(() => {}); } else d.accept().catch(() => {}); });
    await p.evaluate("window.__t303stay = 1");
    await step(bad, "a typed name", async () => { await nameBox(p).fill(NEW); return reads(p, NEW, true, "Active"); });
    await step(bad, "Archive", async () => { await opener(p).click();
      await p.locator("button, a, [role=menuitem]").filter({ visible: true, hasText: /^\s*Archive\s*$/ }).last().click({ noWaitAfter: true }); await p.waitForTimeout(400);
      const yes = p.locator("[role=dialog], dialog").filter({ visible: true }).locator("button").filter({ visible: true, hasText: /^\s*(Yes|OK|Archive)\b/i }).last(); if (await yes.count()) { asked.push(`window: ${await yes.innerText()}`); await yes.click({ noWaitAfter: true }); }
      await waitFor(() => asked.length > 0); await p.waitForTimeout(700); say("SAID.md", `archive ${width} | asked ${q(asked)}`);
      return [...same(stay, 0, "no reload while the name is dirty"), ...same(asked.length, 1, "one Archive confirmation"), ...await p.evaluate("window.__t303stay === 1") ? [] : ["the page was loaded anew, right is that it stays"]]; });
    await step(bad, "stored after Archive", async () => same(await stored(s, id), { name: OLD, status: "archived", label: "" }, "stored"));
    await step(bad, "the head after staying", () => reads(p, NEW, true, "Archived"));
    await step(bad, "the box Offer name", async () => same(await nameBox(p).inputValue(), NEW, "it holds"));
    await picture(p, `archived-${width}`);
    await step(bad, "Save", async () => { if (await p.getByRole("button", { name: /^Duplicate/ }).filter({ visible: true }).count()) await p.keyboard.press("Escape"); const from = p.sent.length; await pressSave(p);
      const done = () => p.sent.slice(from).filter(w => w.method === "PATCH" && w.path === offerPath(id)); await waitFor(() => done().some(w => w.status === 200));
      return [...same(done().map(w => w.status), [412, 200], "stale revision after Archive, then one successful retry"), ...same(await stored(s, id), { name: NEW, status: "archived", label: "" }, "stored")]; });
    await step(bad, "the head after Save", () => reads(p, NEW, false, "Archived"));
    return p;
  });

  if (width === 1280) row("a refusal between the widths", async bad => {
    for (const wide of BETWEEN) await step(bad, `${wide} px`, async () => { const { p } = await open(s, wide);
      try { await nameBox(p).fill(""); await until(p, r => r.head.includes("DOT"), 1500); await pressSave(p); const r = await until(p, r => r.red.length > 0, 6000); say("SAID.md", `refused ${wide} | ${q(r.said)}`); await p.waitForTimeout(300);
        const found = await refusal(p); if (found.length || wide === 1100) await picture(p, `refused-${wide}`); if (wide === 1100) found.push(...await plantLine(p)); return found;
      } finally { await p.context().close(); } });
  }, 300_000);
});
