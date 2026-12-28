// T327, reviewer 3: ONE window. Archive got no answer (but was stored); later the operator chooses Active on purpose. And a lost price way that takes "send the lead only" with it.
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { hear, tab } from "./helpers/dyn-t312";
import { atDesk, fill, headline, LINE, lines, offer, placement, press, type Desk } from "./helpers/dyn-t327-offers";

const N = JSON.stringify, API = "/api/admin/leadgen", STATUS = '[data-insp-control="scr-lead-offer/partner/status"]';
const out = (s: string) => { process.stdout.write(`T327 | REV3 | ${s}\n`); };

/** The next write with this method reaches the server; the page gets no answer. */
async function lose(d: Desk, method: string) {
  const seen: string[] = []; let left = 1;
  await d.p.route(u => u.pathname.startsWith(`${API}/offers/`), async route => {
    const r = route.request(), at = new URL(r.url());
    if (r.method() !== method || left < 1) return route.fallback();
    left--;
    const { "content-length": _, host: __, ...headers } = r.headers(), body = r.postData();
    try { await d.w.kit.send(method, at.pathname.slice(API.length), (body ? JSON.parse(body) : undefined) as never, headers); seen.push("reached the server"); } catch (e) { seen.push(String(e).slice(0, 80)); }
    return route.abort("internetdisconnected").catch(() => {});
  });
  return seen;
}
async function typeHeadline(d: Desk, words: string) {
  await tab(d.p, "Card");
  const it = d.p.locator('[data-insp-control$="/headline"] input').filter({ visible: true }).first();
  const fold = d.p.locator("[data-insp-tab] details:not([open]) > summary").filter({ visible: true });
  for (let i = 0; i < 12 && !await it.count() && await fold.count(); i++) { await fold.first().click({ timeout: 4000 }); await d.p.waitForTimeout(200); }
  await it.fill(words); await it.blur(); await d.p.waitForTimeout(300);
}
const marked = async (d: Desk) => { await tab(d.p, "Partner"); return (await d.p.locator(`${STATUS} [aria-pressed="true"]`).allInnerTexts()).join("+"); };
const choose = async (d: Desk, name: string) => { await tab(d.p, "Partner"); await d.p.locator(STATUS).getByRole("button", { name, exact: true }).click({ timeout: 4000 }); await d.p.waitForTimeout(300); };
async function tell(d: Desk, what: string, wanted: string, ok: () => boolean, more: Record<string, unknown> = {}) {
  const line = await lines(d, LINE), says = (await hear(d, "", "Save")).said, o = offer(d.w);
  out(`${what} | wanted ${wanted}, no sentence | saw ${N({ line, status: o.status, headline: headline(d), label: placement(d.w), ...more, says }).slice(0, 700)} | ${!line && ok() ? "ok" : "WRONG"}`);
}
async function archiveLost(d: Desk) {
  const seen = await lose(d, "DELETE");
  await d.p.evaluate(`setTimeout(() => document.getElementById("lg-editor-archive").click(), 0)`); await d.p.waitForTimeout(2500);
  await tell(d, "Archive, its answer lost", "stored archived", () => offer(d.w).status === "archived", { seen, marked: await marked(d) });
  await typeHeadline(d, "Mine"); const sent = await press(d, "Save");
  await tell(d, "then Headline alone", "stored, still archived", () => headline(d) === "Mine" && offer(d.w).status === "archived", { sent, marked: await marked(d) });
}
const one = (name: string, row: Record<string, unknown>, body: (d: Desk) => Promise<void>) => it(name, { timeout: 165_000 }, async () => {
  try { await atDesk(1280, row as never, body); } catch (e) { out(`${name} | STOPPED | ${String((e as Error).message).split("\n")[0]}`); }
});

describe.skipIf(!hasSqlite)("T327 reviewer 3", () => {
  one("1 Active on purpose, with a form field", { static_headline: "Old" }, async d => {
    await archiveLost(d); await choose(d, "Active"); await fill(d, "Placement label", "Mine too"); const before = await marked(d), sent = await press(d, "Save");
    await tell(d, "1 Active and Placement label", "stored active", () => offer(d.w).status === "active" && placement(d.w) === "Mine too", { chosen: before, sent, marked: await marked(d) });
  });
  one("2 control: Active on purpose, alone", { static_headline: "Old" }, async d => {
    await archiveLost(d); await choose(d, "Active"); const before = await marked(d), sent = await press(d, "Save");
    await tell(d, "2 Active alone", "stored active", () => offer(d.w).status === "active", { chosen: before, sent, marked: await marked(d) });
  });
  one("3 a price way stored alone, its answer lost, then the form", { static_headline: "Old", calls_provider_api: 1, bid_source: "static", static_bid_value: 9, static_bid_currency: "USD", offer_type: "cpa",
    static_logo_url: "https://studio.test/logo.png", send_only_json: '{"display":"send_only","accept":{"kind":"any_ok"}}' }, async d => {
    const now = () => { const o = offer(d.w); return { bid_source: o.bid_source, send_only: o.send_only_json }; }, seen = await lose(d, "PATCH");
    // The panel's own way out for one setting (native-host.ts), as its Save calls it.
    const said = await d.p.evaluate(`window.__LG_INSPECTOR__.saveWithPageForm("lead-offer", { bid_source: "response" }, ["bid_source"]).then(() => "stored", e => e.message)`);
    await tell(d, "3 the price way alone, its answer lost", "stored response", () => offer(d.w).bid_source === "response", { seen, said, ...now() });
    await fill(d, "Placement label", "Mine"); const sent = await press(d, "Save");
    await tell(d, "3 then Placement label", "label stored", () => placement(d.w) === "Mine", { sent, ...now() });
  });
});
