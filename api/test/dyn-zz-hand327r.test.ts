// @ts-nocheck
// T327R, use by hand: one lead offer's page used like an operator, after answers that got lost. Nothing is judged here:
// HAND | way | width | what was pressed | what the page says and shows | what went out | what is stored
import { it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { hear } from "./helpers/dyn-t312";
import { EDITOR } from "./helpers/t39-stage";
import { atDesk, box, headline, offer, placement, second, T } from "./helpers/dyn-t327-offers";

const API = "/api/admin/leadgen", nap = ms => new Promise(r => setTimeout(r, ms)), tidy = s => String(s ?? "").replace(/\s+/g, " ").trim();
const WAY = { static_no_request: "fixed price, no request", request_static_bid: "fixed price, sends the lead", request_dynamic_bid: "asks the partner for a price" };
const stored = d => { const o = offer(d.w); return `Status ${o.status}, Placement label '${placement(d.w)}', Headline '${headline(d)}', price way '${WAY[!o.calls_provider_api ? "static_no_request" : o.bid_source === "response" ? "request_dynamic_bid" : "request_static_bid"]}', price ${o.static_bid_value ?? "none"}, 'send the lead only' ${o.send_only_json ? "set" : "empty"}`; };
/** What a write carries: a single setting whole, of the form the settings these ways touch. */
const carried = r => { let b; try { b = JSON.parse(r.postData() ?? "null"); } catch { return "no JSON"; } if (!b) return r.method() === "DELETE" ? "Archive" : "nothing";
  if (!("placements" in b)) return "alone " + JSON.stringify(b).slice(0, 200);
  return "the form {" + ["status", "static_headline", "bid_source", "calls_provider_api", "static_bid_value", "send_only_json"].filter(k => k in b).map(k => `${k}: ${JSON.stringify(b[k])?.slice(0, 40)}`).join(", ") + `, label: ${JSON.stringify(b.placements?.[0]?.label)}}`; };
const SNAP = `(() => { const one = t => (t || "").replace(/\\s+/g, " ").trim(), L = document.body.innerText.split("\\n").map(one).filter(Boolean);
  for (const e of document.querySelectorAll('[aria-pressed="true"],[aria-selected="true"],[aria-checked="true"]')) if (e.checkVisibility()) L.push("{picked: " + one(e.innerText || e.getAttribute("aria-label")).slice(0, 40) + "}"); return L; })()`;
const KEY = `(() => { const a = document.activeElement, one = t => (t || "").replace(/\\s+/g, " ").trim(); return !a || a === document.body ? "nowhere" : a.tagName.toLowerCase() + " '" + one(a.getAttribute("aria-label") || a.innerText || a.labels?.[0]?.innerText || a.name).slice(0, 40) + "'"; })()`;
const YES = /^\s*(Reactivate|Activate|Set to Active|Archive|Use|Save anyway)\s*$/;

/** One window under one hand: touch at 390, the mouse at 1280, the keyboard for every letter. */
async function hand(way, width, d, who = "") {
  const { p } = d, h = { d, p }, touch = width === 390 ? await p.context().newCDPSession(p) : null, out = [], asked = []; let shown = 0, reads = 0, was = [];
  if (touch) await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  const of = new Map();
  p.on("request", r => { const u = new URL(r.url()); if (!u.pathname.startsWith(`${API}/offers`) || /preview|sample-answers/.test(u.pathname)) return; if (r.method() === "GET") { reads++; return; }
    const e = { words: `${r.method()} ${u.pathname.replace(API, "").replace(d.w.id, "<offer>")} ${carried(r)}`, end: "" }; out.push(e); of.set(r, e); });
  p.on("response", r => { const e = of.get(r.request()); if (e) e.end = String(r.status()); }); p.on("requestfailed", r => { const e = of.get(r); if (e) e.end = "ANSWER LOST"; });
  p.removeAllListeners("dialog"); p.on("dialog", q => { asked.push(`QUESTION of the browser (${q.type()}) '${tidy(q.message())}', answered yes`); q.accept().catch(() => {}); });
  p.on("pageerror", e => asked.push("PAGE ERROR " + String(e).slice(0, 160)));
  h.line = (what, page) => { const sent = out.slice(shown).map(e => `${e.words} -> ${e.end || "no end yet"}`).join(" ; ") || "nothing"; shown = out.length; const n = reads; reads = 0;
    process.stdout.write(`HAND | ${way}${who} | ${width} | ${what} | ${[...asked.splice(0), page].join("; ")} | ${sent}${n ? ` (and ${n} readings)` : ""} | ${stored(d)}`.replace(/lg[a-z]{1,4}_\w+/g, "<id>").replace(/\s*\n\s*/g, " ") + "\n"); };
  /** At rest: every write has its end and 1.3 seconds were quiet. */
  h.rest = async () => { for (let quiet = Date.now(), end = quiet + 12_000, n = -1; Date.now() < end && Date.now() - quiet < 1300; await nap(50)) { const now = out.length * 100 + out.filter(e => e.end).length; if (now !== n || out.some(e => !e.end)) { if (now !== n) n = now; quiet = Date.now(); } } await p.waitForLoadState("load").catch(() => {}); };
  /** What the page says: its state in the head, its sentences, and what came and went. */
  h.says = async () => { const s = await p.evaluate(`(() => { const s = document.querySelector(".offer-head .offer-state"), u = document.querySelector(".offer-head .studio-unsaved"); return (s ? "head '" + s.innerText.trim() + "'" : "no state in the head") + (u && u.checkVisibility() ? ", '" + u.innerText.trim() + "'" : ""); })()`).catch(() => "no head");
    const t = (await hear(d, "", "Save").catch(() => ({ said: ["can't be read"] }))).said, now = await p.evaluate(SNAP).catch(() => []), a = [...now]; for (const x of was) { const i = a.indexOf(x); if (i >= 0) a.splice(i, 1); } was = now;
    return `${s}; says ${t.length ? t.map(x => `'${tidy(x).slice(0, 160)}'`).join(" + ") : "nothing"}; new on the page: ${a.join(" / ").slice(0, 200) || "nothing"}; keyboard: ${await p.evaluate(KEY).catch(() => "?")}`; };
  h.tap = async (L, times = 1) => { const e = L.first(); await e.waitFor({ state: "visible", timeout: 5000 }); await e.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {}); await nap(200); const b = await e.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
    const over = await e.evaluate((el, [x, y]) => { const t = document.elementFromPoint(x, y); return !t ? "out of the window" : el.contains(t) || t.contains(el) || t.closest("label")?.contains(el) ? "" : "COVERED by " + t.tagName + " " + (t.innerText || "").slice(0, 40); }, [x, y]), off = await e.isDisabled().catch(() => false);
    if (touch) for (let i = 0; i < times; i++) { await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
    else if (times === 2) await p.mouse.dblclick(x, y); else await p.mouse.click(x, y);
    await nap(300); return (over ? " (" + over + ")" : "") + (off ? " (the control is closed)" : ""); };
  h.menu = async (menu, words) => { const m = p.locator(`.offer-head ${menu}`), e = m.locator(".builder-pop").locator("button, a, [role=menuitem]").filter({ hasText: words, visible: true }); if (!await e.count()) await h.tap(m.locator("summary")); return h.tap(e); };
  h.tab = async name => { const words = new RegExp(`^\\s*${name}\\s*$`), row = p.locator("[data-insp-tab-btn]").filter({ hasText: words, visible: true }); if (await row.count()) await h.tap(row); else await h.menu(".builder-menu", words); };
  h.reach = async (css, name) => { const e = p.locator(css).filter({ visible: true }); if (await e.count()) return e.first(); await h.tab(name); const fold = p.locator("[data-insp-tab] details:not([open]) > summary").filter({ visible: true });
    for (let i = 0; i < 12 && !await e.count() && await fold.count(); i++) await h.tap(fold); if (!await e.count()) throw new Error(`no ${css} on the tab ${name}`); return e.first(); };
  h.field = async name => { if (name === "Headline") return h.reach('[data-insp-control$="/headline"] input', "Card"); await h.tab(name === "Placement label" ? "Partner" : "Card"); return box(d, name); };
  const status = () => h.reach('[data-insp-control="scr-lead-offer/partner/status"]', "Partner");
  h.status = async () => (await status()).evaluate(e => { const l = e.querySelector("select"); return l ? l.selectedOptions[0]?.textContent.trim() : [...e.querySelectorAll('[aria-pressed="true"]')].map(x => x.innerText.trim()).join("+") || "none picked"; });
  /** Every setting these ways touch, read on its own tab. */
  h.look = async (price = false) => { const say = async (n, f) => `${n} ${await f().catch(e => "CAN'T BE SEEN: " + tidy(e.message).slice(0, 90))}`, L = [];
    L.push(await say("Status", h.status), await say("price way", async () => { await h.reach("fieldset:has(#lg-edit-mode-0)", "Partner"); const v = await p.evaluate(`document.querySelector('[id^="lg-edit-mode-"]:checked')?.value ?? "none"`); return `'${WAY[v] ?? v}'`; }));
    for (const n of ["Placement label", "Headline", ...price ? ["Fixed price (bid)"] : []]) L.push(await say(n, async () => `'${await (await h.field(n)).inputValue()}'`)); was = await p.evaluate(SNAP); return "SHOWS " + L.join(", "); };
  h.step = async (what, run) => { try { const more = await run(); h.line(what + (typeof more === "string" ? more : ""), await h.says()); return true; } catch (e) { h.line(`${what}: DID NOT WORK`, tidy(e?.message ?? e).slice(0, 300)); return false; } };
  h.type = (name, words, enter = false) => h.step(`${words} typed in ${name}${enter ? ", then Enter in the box" : ""}`, async () => { const e = await h.field(name); await h.tap(e); await p.keyboard.press("Control+A"); await p.keyboard.type(words); if (enter) { await p.keyboard.press("Enter"); await nap(400); await h.rest(); } });
  h.choose = name => h.step(`Status ${name}`, async () => { const row = await status(), l = row.locator("select"); if (await l.count()) { await l.first().selectOption({ label: name }); await nap(300); return " (in the list; a test can't open a phone's own list, it is set)"; } return h.tap(row.getByRole("button", { name, exact: true })); });
  h.radio = n => h.step("How the price comes: 'asks the partner for a price'", async () => { await h.reach("fieldset:has(#lg-edit-mode-0)", "Partner"); const r = p.locator(`#lg-edit-mode-${n}`), l = p.locator(`label[for="lg-edit-mode-${n}"]`), s = await h.tap(await l.count() ? l : r); return s + (await r.isChecked() ? "" : " (NOT marked after it)"); });
  h.archive = (what = "Archive in the menu") => h.step(what, async () => { const s = await h.menu(".builder-context", /^\s*Archive\s*$/); await answer(); await h.rest(); return s; });
  const answer = async () => { const q = p.locator("dialog[open] button, [role=dialog] button, [role=alertdialog] button").filter({ visible: true, hasText: YES }); if (await q.count()) { asked.push(`QUESTION of the page '${tidy(await q.first().locator("xpath=ancestor::*[self::dialog or @role][1]").innerText()).slice(0, 160)}', pressed '${tidy(await q.first().innerText())}'`); await h.tap(q); } };
  h.save = async (note = "", times = 1, price = false) => { await h.step(`Save${times === 2 ? " twice, quickly" : ""}${note}`, async () => { const s = await h.tap(p.locator("[data-insp-host-save]").filter({ visible: true }), times); await answer(); await h.rest(); return s; }); h.line("(looked at the tabs)", await h.look(price)); };
  h.ready = async () => { await p.waitForLoadState("load"); await p.locator("[data-insp-host-save]").filter({ visible: true }).first().waitFor({ timeout: 15_000 }); await nap(900); };
  h.reload = async (price = false) => { await h.step("the page loaded again", async () => { await p.reload(); await h.ready(); }); h.line("(looked at the tabs after the reload)", await h.look(price)); };
  was = await p.evaluate(SNAP); return h;
}

/** The next write of this kind. "lost": the server gets and stores it, the page never hears. 409: the server never gets it and the page hears a refusal. */
async function next(d, method, how) {
  let left = 1;
  await d.p.route(u => u.pathname === `${API}/offers/${d.w.id}`, async route => {
    const r = route.request(); if (r.method() !== method || !left) return route.fallback(); left = 0;
    if (how !== "lost") return route.fulfill({ status: how, contentType: "application/json", body: JSON.stringify({ error: "Refused by the server" }) }).catch(() => {});
    const { "content-length": _, host: __, ...headers } = r.headers(), body = r.postData();
    await d.w.kit.send(method, `/offers/${d.w.id}`, body ? JSON.parse(body) : undefined, headers).catch(e => process.stdout.write(`HAND | - | ${d.width} | (the lost write) | the server itself refused it: ${tidy(e.message).slice(0, 200)} | - | ${stored(d)}\n`));
    return route.abort("internetdisconnected").catch(() => {});
  });
}
const LOST = ", its answer lost";
const OLD = { static_headline: "Old", status: "active" };
const PRICE = { ...OLD, calls_provider_api: 1, bid_source: "static", static_bid_value: 9, static_bid_currency: "USD", offer_type: "cpa", static_logo_url: "https://studio.test/logo.png", banner_url_template: "https://partner.example/c?cid={click_id}" };
const SENDS = { ...PRICE, send_only_json: '{"display":"send_only","accept":{"kind":"any_ok"}}' };

for (const width of [390, 1280]) {
  const way = (name, row, run) => it.skipIf(!hasSqlite)(`HANDR ${name} ${width}`, { timeout: T }, async () => {
    const threw = e => process.stdout.write(`HAND | ${name} | ${width} | THREW | ${tidy(e?.message ?? e).slice(0, 400)} | - | -\n`);
    await atDesk(width, row, async d => { try { const h = await hand(name, width, d); h.line("(the page as it opens)", await h.look(name.startsWith("5"))); await run(h, d); } catch (e) { threw(e); } }).catch(threw);
  });
  const goOn = async h => { await h.type("Headline", "Mine"); await h.save(); await h.choose("Active"); await h.type("Placement label", "Mine too"); await h.save(" (Active and Placement label together)"); await h.reload(); };

  way("1-archive-lost", OLD, async (h, d) => { await next(d, "DELETE", "lost"); await h.archive("Archive in the menu" + LOST); await goOn(h); });
  way("2-archive-refused", OLD, async (h, d) => { await next(d, "DELETE", 409); await h.archive("Archive in the menu, refused (409)"); await goOn(h); });
  // The server has no refusal of its own for Archive; here its database refuses the write, so the server itself answers.
  way("2b-archive-fails", OLD, async (h, d) => { const db = d.w.kit.database; db.exec("CREATE TRIGGER hand_no BEFORE UPDATE OF status ON leadgen_offers WHEN NEW.status = 'archived' BEGIN SELECT RAISE(ABORT, 'refused'); END");
    await h.archive("Archive in the menu, the server's database refuses it"); db.exec("DROP TRIGGER hand_no"); await goOn(h); });
  way("3-price-way-lost", SENDS, async (h, d) => { await next(d, "PATCH", "lost"); await h.radio(2); await h.save(LOST); await h.type("Placement label", "Mine"); await h.save(); await h.reload(); });
  way("4-headline-back", OLD, async (h, d) => { await next(d, "PATCH", "lost"); await h.type("Headline", "Mine"); await h.save(LOST); await h.type("Headline", "Old"); await h.choose("Paused"); await h.save(); await h.reload(); });
  way("5-price-enter", PRICE, async (h, d) => { const was = await (await h.field("Fixed price (bid)")).inputValue(); await next(d, "PATCH", "lost"); await h.type("Fixed price (bid)", "12", true); h.line("(looked at the tabs, that answer was lost)", await h.look(true));
    await h.type("Fixed price (bid)", was || "9", true); h.line("(looked at the tabs)", await h.look(true)); await h.reload(true); });
  way("6-twice", OLD, async (h, d) => { await next(d, "PATCH", "lost"); await h.type("Headline", "Mine"); await h.save(LOST); await h.save(" (nothing changed since)", 2); await h.type("Placement label", "Mine too"); await h.save("", 2); await h.reload(); });

  // A real second window stores between the lost Save and the next one. After the sentence Save is pressed once more: it must not run over the other one either.
  const two = (name, mine, theirs) => way(name, OLD, async (h, d) => {
    await next(d, "PATCH", "lost"); await h.type(mine, "Mine"); await h.save(LOST);
    const o = await second(d), k = await hand(name, width, o, " (second window)"); await o.p.bringToFront(); await k.type(theirs, "There"); await k.step("Save", async () => { const s = await k.tap(o.p.locator("[data-insp-host-save]").filter({ visible: true })); await k.rest(); return s; });
    await d.p.bringToFront(); await h.type(mine, "Mine two"); await h.save(" (after the other window)"); await h.save(" (once more, nothing typed since)"); await h.reload(); });
  two("7a-same-headline", "Headline", "Headline");
  two("7b-same-label", "Placement label", "Placement label");
  two("7c-other-headline-then-label", "Headline", "Placement label");
  two("7d-other-label-then-headline", "Placement label", "Headline");

  // Opened from the list, as an operator does; left by the browser's Back or by the page's own way to the list.
  const LIST = `${EDITOR}/admin/leadgen/offers`;
  const back = (name, words, leave) => way(name, OLD, async (h, d) => {
    const { p } = h, link = () => p.locator(`a[href*="/offers/${d.w.id}"]`).filter({ visible: true });
    const from = async what => h.step(what, async () => { if (!await link().count()) return ": THE OFFER IS NOT IN THE LIST"; const s = await h.tap(link()); await p.waitForURL(u => u.pathname.includes(d.w.id), { timeout: 8000 }); if (!/\/edit$/.test(new URL(p.url()).pathname)) { await h.tap(p.locator('a[href$="/edit"]').filter({ visible: true })); await p.waitForURL(/\/edit$/, { timeout: 8000 }); } await h.ready(); return s; });
    await h.step("the list of offers opened", async () => { await p.goto(LIST); await nap(900); }); await from("the offer pressed in the list");
    if (!p.url().endsWith("/edit")) await h.step("(no way from the list: the address typed)", async () => { await p.goto(`${LIST}/${d.w.id}/edit`); await h.ready(); });
    await next(d, "DELETE", "lost"); await h.archive("Archive in the menu" + LOST);
    await h.step(words, async () => { await leave(h); await p.waitForURL(u => !u.pathname.endsWith("/edit"), { timeout: 8000 }); await nap(900); });
    await h.step("(the list: the offer's row)", async () => { const l = link(); return ": " + (await l.count() ? tidy(await l.first().locator("xpath=ancestor::*[self::tr or self::li or self::article][1]").innerText({ timeout: 2000 }).catch(() => l.first().innerText())).slice(0, 160) : "not there"); });
    if (!p.url().endsWith("/edit")) await from("the offer pressed in the list again");
    if (!p.url().endsWith("/edit")) await h.step("the browser's Forward, as the list doesn't show it", async () => { await p.goForward(); await h.ready(); });
    h.line("(looked at the tabs)", await h.look()); await h.reload(); });
  back("8a-browser-back", "the browser's Back", async h => { await h.p.goBack(); });
  back("8b-page-back", "the page's own way back to the list", async h => { await h.tap(h.p.locator('a[href$="/admin/leadgen/offers"], a[href*="/admin/leadgen/offers?"]').filter({ visible: true })); });
}
