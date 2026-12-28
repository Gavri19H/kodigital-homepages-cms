// T327, reviewer 2: ONE window. An answer is lost, the operator goes on. The sentence about another window must never come.
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { hear, tab } from "./helpers/dyn-t312";
import { atDesk, fill, headline, LINE, lines, offer, placement, press, type Desk } from "./helpers/dyn-t327-offers";

const N = JSON.stringify, API = "/api/admin/leadgen", START = { static_headline: "Old" }, TOKEN = "tok-rev3272-secret";
const out = (s: string) => { process.stdout.write(`T327 | REV2 | ${s}\n`); };

/** The next `times` writes of the offer: the server gets the very request ("stored") or nothing ("not"); the page gets no answer. */
async function lose(d: Desk, method: string, how: "stored" | "not", times = 1) {
  const seen: { tag: string; bytes: number; status: number }[] = []; let left = times;
  await d.p.route(u => u.pathname.startsWith(`${API}/offers/`), async route => {
    const r = route.request(), at = new URL(r.url());
    if (r.method() !== method || left < 1) return route.fallback();
    left--; let status = 0;
    if (how === "stored") {
      const { "content-length": _, host: __, ...headers } = r.headers();
      const body = r.postData(), res: any = await d.w.kit.send(method, at.pathname.slice(API.length), (body ? JSON.parse(body) : undefined) as never, headers);
      status = res ? 1 : 0;
    }
    seen.push({ tag: r.headers()["if-match"] ? "tag" : "no tag", bytes: (r.postData() ?? "").length, status });
    return route.abort("internetdisconnected").catch(() => {});
  });
  return seen;
}
async function typeHeadline(d: Desk, words: string) {
  const it = d.p.locator('[data-insp-control$="/headline"] input').filter({ visible: true }).first();
  if (!await it.count()) await tab(d.p, "Card");
  const fold = d.p.locator("[data-insp-tab] details:not([open]) > summary").filter({ visible: true });
  for (let i = 0; i < 12 && !await it.count() && await fold.count(); i++) { await fold.first().click({ timeout: 4000 }); await d.p.waitForTimeout(200); }
  await it.fill(words); await it.blur(); await d.p.waitForTimeout(300);
}
const typeToken = (d: Desk, words: string) => d.p.evaluate(`(() => { const b = document.querySelector('[name="api_token_value"]'); if (!b) return "no box"; b.value = ${N(words)};
  b.dispatchEvent(new Event("input", { bubbles: true })); b.dispatchEvent(new Event("change", { bubbles: true })); return b.type; })()`);
async function tell(d: Desk, what: string, sent: string[], more: Record<string, unknown> = {}) {
  const line = await lines(d, LINE), says = (await hear(d, "", "Save")).said.filter(s => !/No question maps/.test(s));
  out(`${what} | wanted no sentence about another window | saw ${N({ line, sent, headline: headline(d), label: placement(d.w), status: offer(d.w).status, ...more, says }).slice(0, 700)} | ${line ? "WRONG" : "ok"}`);
}
const one = (name: string, body: (d: Desk) => Promise<void>) => it(name, { timeout: 165_000 }, async () => {
  try { await atDesk(1280, START, body); } catch (e) { out(`${name} | STOPPED | ${String((e as Error).message).split("\n")[0]}`); }
});

describe.skipIf(!hasSqlite)("T327 reviewer 2, one window", () => {
  one("0 control: Headline alone, then Placement label", async d => {
    await typeHeadline(d, "Mine"); await tell(d, "0 Headline alone", await press(d, "Save"));
    await fill(d, "Placement label", "Mine too"); await tell(d, "0 then Placement label", await press(d, "Save"));
  });
  one("1 a single setting's answer lost", async d => {
    await typeHeadline(d, "Mine"); const seen = await lose(d, "PATCH", "stored");
    await tell(d, "1 Headline alone, its answer lost", await press(d, "Save"), { seen });
    await tell(d, "1 Save again", await press(d, "Save"));
    await fill(d, "Placement label", "Mine too"); await tell(d, "1 then Placement label", await press(d, "Save"));
  });
  one("2 a pasted token's answer lost", async d => {
    const leaks: string[] = [];
    d.p.on("response", r => { if (r.url().includes("/offers")) void r.text().then(t => { if (t.includes(TOKEN)) leaks.push(r.url()); }).catch(() => {}); });
    const box = await typeToken(d, TOKEN); await fill(d, "Placement label", "Mine"); const seen = await lose(d, "PATCH", "stored");
    await tell(d, "2 token and label, the answer lost", await press(d, "Save"), { seen, box, sealed: !!offer(d.w).api_token_cipher });
    await tell(d, "2 Save again", await press(d, "Save"), { sealed: !!offer(d.w).api_token_cipher, leaks });
    await fill(d, "Placement label", "Mine later"); await tell(d, "2 another label", await press(d, "Save"), { leaks });
  });
  one("3 Archive's answer lost", async d => {
    const seen = await lose(d, "DELETE", "stored");
    const there = await d.p.evaluate(`(() => { const b = document.getElementById("lg-editor-archive"); if (b) setTimeout(() => b.click(), 0); return !!b; })()`); await d.p.waitForTimeout(2500);
    await tell(d, "3 Archive, its answer lost", [], { seen, there });
    await fill(d, "Placement label", "Mine"); await tell(d, "3 then Placement label", await press(d, "Save"));
  });
  one("4 eight Saves without a connection", async d => {
    await fill(d, "Placement label", "Mine"); const seen = await lose(d, "PATCH", "not", 8); let last: string[] = [];
    for (let i = 0; i < 8; i++) last = await press(d, "Save");
    await tell(d, "4 the eighth", last, { bytes: seen.map(s => s.bytes) });
    const from = Date.now(); await tell(d, "4 connected again", await press(d, "Save"), { ms: Date.now() - from });
  });
});
