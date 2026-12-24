// The proof of the live-page layer, part 3: nothing leaves this machine, and nothing of the private copy is told.
// Run: cd api && npx vitest run test/dyn-look-live-safe.test.ts   (needs Chromium)
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import type { Code } from "./helpers/dyn-look-live-code";
import { causes, compare, safe } from "./helpers/dyn-look-live-compare";
import { entries, load, readFunnels, writeFunnels } from "./helpers/dyn-look-live-data";
import { older } from "./helpers/dyn-look-live-madeup";
import { closeBrowser, refusedOutsideVisits, startSide, type Drawn, type Trace } from "./helpers/dyn-look-live-walk";

const SECRET = "Zanzibarix"; // stands for any word of the private copy
const said: string[] = [], warn = console.warn;
console.warn = (...a: unknown[]) => { said.push(a.join(" ")); };
afterAll(async () => { console.warn = warn; await closeBrowser(); });

it("a page, its server and a call beside a visit reach no outside address", async () => {
  let reached = 0;
  const outside = createServer(socket => { reached++; socket.destroy(); });
  await new Promise<void>(r => outside.listen(0, "127.0.0.1", r));
  const at = `127.0.0.1:${(outside.address() as AddressInfo).port}`, page = `<!doctype html><html><head><link rel="preconnect" href="https://${at}"><link rel="dns-prefetch" href="https://${at}"><link rel="stylesheet" href="https://${at}/s.css"></head>
    <body><img src="https://${at}/i.png"><iframe src="https://${at}/frame"></iframe><script src="https://${at}/x.js"></script><script>
    fetch('https://${at}/fetch', { method: 'POST', body: 'a=1' }).catch(() => {}); navigator.sendBeacon('https://${at}/beacon', 'b'); new WebSocket('wss://${at}/socket'); new EventSource('https://${at}/events');
    navigator.serviceWorker?.register('/worker.js').catch(() => {}); window.open('https://${at}/window');</script></body></html>`;
  const code: Code = { free() {}, async fetch(url) {
    console.warn(`the server names ${SECRET}`);
    if (new URL(url).pathname.startsWith("/lg/")) await fetch(`https://${at}/offers`, { method: "POST", body: "{}" });
    return new Response(page, { headers: { "content-type": "text/html" } });
  } };
  const side = startSide(code, await older());
  try {
    const trace = await side.walk(entries(side.db)[0]!, 390), names = trace.sent.map(s => `${s.from}: ${s.name}`);
    console.log(`OUTSIDE: reached ${reached}; answered here ${names.filter(n => /outside address/.test(n)).length}, refused ${names.filter(n => /refused/.test(n)).length}; ${[...new Set(names)].join(" | ")}`);
    for (const kind of ["(stylesheet)", "(image)", "(document)", "(script)", "(fetch)", "(eventsource)"]) expect(names.filter(n => n.startsWith("page:") && n.includes(kind)).length, kind).toBeGreaterThan(0);
    expect(names).toContain("page: a web socket, refused");
    expect(names).toContain("server: POST an outside address");
    expect(trace.end, "a frame of another address is not the visitor leaving").not.toContain("left");
    await expect(fetch(`https://${at}/beside`)).rejects.toThrow("refused");
    expect(refusedOutsideVisits()).toBe(1);
    expect(reached, "connections at the outside address").toBe(0);
    expect(said.join(), "what the server's code says is held back").not.toContain(SECRET);
  } finally { await side.stop(); outside.close(); }
}, 120_000);

it("a difference is told without a word, name, id or address of the copy", () => {
  const id = "0a1b2c3d-0000-4000-8000-0123456789ab", drawn = (n: number): Drawn => ({ path: `body > div.lg-${SECRET} > button.lg-btn`, box: [0, 0, 10 * n, 10], words: `${SECRET} ${n}`, before: "", after: "",
    style: [["font-family", `"${SECRET} Sans ${n}"`], ["background-image", `url("https://${SECRET}.example/${n}.png")`], ["content", `"${SECRET}${n}"`], ["margin-top", `${n}px`], [`--lg-${SECRET}`, `${n}`]].map(p => p.join("\u0002")).join("\u0001"),
    attributes: { class: `lg-btn lg-${SECRET}-${n}`, href: `https://${SECRET}.example/${n}`, "data-lg-state": `${SECRET}${n}`, "aria-label": `${SECRET} ${n}`, [`data-${SECRET}`]: `${n}`, id: `${id}${n}` } });
  const trace = (n: number): Trace => ({ screens: 1, end: "it stays on its last screen", steps: [{ name: "screen 1", page: { wide: 390, tall: 800 }, drawn: [drawn(n)], moves: [`0 ms body > div.lg-${SECRET} lg-${SECRET} {"duration":${n},"frames":[{"backgroundImage":"url(https://${SECRET}.example)","fontFamily":"${SECRET}"}]}`] }],
    sent: [{ from: "page", name: "event section_view", body: { [`answers.${SECRET}`]: `${n}`, "answers.zip": `${SECRET}${n}`, address: `https://${SECRET}.example/${id}/${n}` } }, { from: "page", name: `event ${SECRET}${n}`, body: {} }] });
  const told = causes(compare(trace(1), trace(2)), 100);
  console.log(told);
  expect(told.toLowerCase()).not.toContain(SECRET.toLowerCase());
  expect(told).not.toContain(id);
  expect(told).not.toContain(".example");
  for (const still of ["margin-top", "1px", "2px", "button.lg-btn", "its words", "answers.zip", "box width"]) expect(told).toContain(still);
  expect(safe(`page.goto: Timeout 10000ms exceeded. navigating to "https://${SECRET}.example/lg/${SECRET}"`)).not.toContain(SECRET);
});

it("the folder of the private copy: themes beside the tables, and an address for a rule that waits for a campaign", async () => {
  const made = await older(), dir = mkdtempSync(join(tmpdir(), "live-funnel-")), db = load(made);
  db.prepare("INSERT INTO leadgen_quote_routing_rules (public_id, quote_id, rule_name, priority, status, conditions_json, conditions_hash) SELECT 'lgr_sample', id, 'Sample', 1, 'active', ?, 'h' FROM leadgen_quotes").run(JSON.stringify({ groups: [{ field: "utm_source", op: "eq", value: "sample" }] }));
  writeFunnels(dir, db, made.kv);
  db.close();
  writeFileSync(join(dir, "kv-lg-funnel-themes.json"), "{}");
  try {
    const read = readFunnels(dir), all = load(read);
    expect(read.kv.get("lg-funnel-themes")).toBe("{}");
    expect(entries(all).map(e => `${e.by} ${new URL(e.url).search}`)).toEqual(["address ", "rule ?utm_source=sample"]);
    all.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it("cards seen in another order are the same; a card at another place, or one less, is not", () => {
  const seen = (offer: string, place: number) => ({ from: "page" as const, name: "event carrier_impression", body: { offer_id: offer, carrier_position: String(place) } });
  const trace = (...sent: Trace["sent"]): Trace => ({ screens: 1, end: "it stays on its last screen", steps: [], sent: [{ from: "page", name: "event quote_complete", body: {} }, ...sent, { from: "tag", name: "what the tags were told", body: {} }] });
  const was = trace(seen("a", 1), seen("b", 2), seen("a", 3));
  expect(compare(was, trace(seen("b", 2), seen("a", 3), seen("a", 1)))).toEqual([]);
  // Two offers of equal bids that changed places.
  expect(compare(was, trace(seen("b", 1), seen("a", 2), seen("a", 3))).map(d => d.what)).toEqual(["field offer_id", "field offer_id"]);
  expect(compare(was, trace(seen("a", 1), seen("b", 2))).length).toBeGreaterThan(0);
  expect(compare(was, trace(seen("a", 1), seen("b", 2), seen("a", 3), seen("a", 3))).length).toBeGreaterThan(0);
});
