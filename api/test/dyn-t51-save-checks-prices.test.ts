import { chooseElement, openParents } from "./helpers/part-style";
import type { Page, Locator, Response as BrowserReply } from "playwright";
import { expect, it } from "vitest";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { API, EDITOR, VISITOR, WIDTHS, type Obj } from "./helpers/t02-nothing-lost";
import { next, words, setUp, type SetUp } from "./helpers/t37-set-up";
import { operator } from "./helpers/t37-operator";
import { mintTestToken, testVisitSecret } from "../src/public/leadgen/dynamic/shared/test-visit-server";

/*
 * One-line negative controls for the Chromium run. Paths start at src/admin/leadgen
 * unless marked public (src/public/leadgen). Rebuild browser assets for client changes.
 *
 * 1.1 looks-copy/here-panel.ts:60   clear the dot text
 * 1.2 ui-section-studio.ts:5698    send a stale If-Match for Second
 * 1.3 public/look/css.ts:233       force line-height to 1
 * 1.4 ui-section-studio.ts:6022    always return true and reload over later typing
 * 1.5 ui-section-studio.ts:22664   set saveBtn.disabled false while sending
 * 1.6 ui-section-studio.ts:5328    skip the scope question for Third
 * 1.7 sections-handlers.ts:1578    bypass the stale section check
 *
 * 2.1 dynamic/check/save-names.ts:24   suppress the warning
 * 2.2 dynamic/check/save-names.ts:19   always look up the earlier question by "count"
 * 2.3 dynamic/check/save-names.ts:6    empty SHARED_ON_PURPOSE
 * 2.4 public/dynamic/l2/media.ts:167   skip the missing-answer issue
 * 2.5 dynamic/check/panel.ts:85        omit focus
 * 2.6 dynamic/l2/media.ts:312          keep the leftover line after Remove
 * 2.7 dynamic/l2/media.ts:356          also delete the calm item from the draft
 * 2.8 public/components/content-schema.ts:4707  skip the duplicate field branch
 *
 * 3.1 offers-handlers.ts:1854   allow a newly missing price
 * 3.2 inspector/screen-host.ts:193   disable Save after a refusal
 * 3.3 ui-offers.ts:3189         send the previous 5 on clear
 * 3.4 offers-handlers.ts:966    consider paused offers active
 * 3.5 offers-handlers.ts:1847   use the old status on activation
 * 3.6 auctions-handlers.ts:1328 omit the offer name from the fixed-price error
 * 3.7 ui-auctions.ts:2635       send a bid even when empty
 * 3.8 auctions-handlers.ts:1329 omit the offer name from the partner-price error
 *
 * Under public/dynamic/
 * 4.1 l9/client/pack-memory.ts:166    return yes for both flags
 * 4.2 l7/client/triggers.ts:398       ignore exits through the top
 * 4.3 l4/client/nav.ts:183            leave the popup open
 * 4.4 l4/client/nav.ts:186            skip applying the price list
 * 4.5 l9/client/offer.ts:119          forget the applied list on reload
 * 4.6 l12/client/attribution.ts:128   leave the discount code lowercase
 * 4.7 l9/client/price.ts:134          round the percentage to nearest
 */
type Screen = Awaited<ReturnType<SetUp["screen"]>>;
type Room = SetUp & { width: number; open(): Promise<Page> };
function row(name: string, width: number, run: (r: Room) => Promise<void>) {
  it(`T51.${name} at ${width}`, async () => {
    const setup = await setUp({ seedOffers: false, usVisitor: true });
    setup.kit.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";
    try {
      await run({ ...setup, width, open: () => setup.kit.open(width, width === 390 ? 844 : 950) });
    } finally { await setup.close(); }
  }, 90_000);
}
const visible = (p: Page | Locator, text: string | RegExp) => p.getByText(text, { exact: typeof text === "string" }).filter({ visible: true });
const op = (p: Page) => operator(p, EDITOR);
const save = (p: Page) => p.locator("#lg-section-save");
async function accepted(reply: BrowserReply) {
  if (!reply.ok()) throw new Error(reply.status() + " " + await reply.text());
}
async function confirmSave(p: Page) {
  await save(p).click();
  await p.locator("[data-insp-save-all]:visible").click();
}
async function submit(p: Page, screen: Screen, live = true) {
  const [reply] = await Promise.all([
    p.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes("/sections/" + screen.public_id)),
    live ? confirmSave(p) : save(p).click(),
  ]);
  return reply;
}
async function edit(r: Room, s: Screen, quote: string) {
  const p = await r.open();
  await op(p).screen(s.public_id, quote);
  return p;
}
async function select(p: Page, id: string, tab: string) {
  await op(p).part(id);
  await op(p).tab(tab);
}
const textField = (p: Page) => p.locator('[data-insp-control="part-text/content/text"] textarea:visible');
async function changeText(p: Page, text: string) {
  await select(p, "t_words", "Content");
  await textField(p).fill(text);
}
async function spacing(p: Page) {
  await select(p, "t_words", "Style");
  const style = p.locator('[data-insp-entry="part-text"] [data-insp-tab="Style"]');
  await chooseElement(style, "body_text");
  const above = style.locator('[data-look-key="place.above"]');
  await above.waitFor({ state: "attached" });
  await openParents(above);
  await above.waitFor();
  if (!await above.locator("input[type=number]:visible").count()) {
    const px = above.getByRole("button", { name: "px", exact: true });
    if (await px.isVisible()) await px.click();
    else await above.getByLabel("Unit").selectOption({ label: "px" });
  }
  return p.locator('[data-look-key="place.above"] input[type=number]:visible').first();
}
async function assertSpace(p: Page, value: string) {
  const input = await spacing(p);
  expect(await input.inputValue()).toBe(value);
  expect(await p.locator('[data-look-key="place.above"] [data-here-dot]:visible').innerText()).toBe("●");
}
async function note(r: Room) {
  const part = { ...words("First"), props: { text: "First", role: "body" } };
  const s = await r.screen("Note", [part, next]);
  const q = await r.funnel("Notes", await r.plain("Welcome"), [s]);
  await r.kit.send("PATCH", "/sections/" + s.public_id, { content_json: { components: [
    { ...part, props: { ...part.props, dyn: { text_look: { line_height_pct: 190 } } }, design_overrides: { featureColor: "accent" } }, next,
  ] } });
  r.kit.live(q);
  const db = r.kit.database;
  db.exec(`CREATE TEMP TABLE writes(body TEXT);
    CREATE TEMP TRIGGER track_note AFTER UPDATE OF content_json ON leadgen_sections
    WHEN NEW.id = ${s.id} BEGIN INSERT INTO writes VALUES(NEW.content_json); END;`);
  const writes = () => db.prepare("SELECT body FROM writes").all().map((x: Obj) => JSON.parse(x.body).components[0]);
  return { s, open: () => edit(r, s, q.id), writes };
}
async function readNote(r: Room, value: string) {
  const p = await r.open();
  await p.goto(VISITOR + "/lg");
  await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor();
  await visible(p, "Continue").first().click();
  const style = await visible(p, value).first().evaluate((el: any) => {
    const w = el.ownerDocument.defaultView, css = w.getComputedStyle(el);
    const probe = el.ownerDocument.createElement("span");
    probe.style.color = "var(--lg-dyn-role-accent, transparent)";
    el.appendChild(probe);
    const accent = w.getComputedStyle(probe).color;
    probe.remove();
    return { color: css.color, accent, ratio: (parseFloat(css.lineHeight) / parseFloat(css.fontSize)).toFixed(2) };
  });
  expect(style.accent).not.toBe("rgba(0, 0, 0, 0)");
  expect(style.color).toBe(style.accent);
  expect(style.ratio).toBe("1.90");
  await p.context().close();
}

for (const width of WIDTHS) {
  row("1.1–3 save twice and visit after each", width, async r => {
    const { s, open, writes } = await note(r);
    const p = await open();
    const input = await spacing(p);
    expect(await input.inputValue()).toBe("");
    const start = r.kit.sent.length;
    expect(writes()).toHaveLength(0);
    await input.fill("24");
    await accepted(await submit(p, s));
    await op(p).settle();
    const activity = r.kit.sent.slice(start);
    expect(activity.some(x => x.path === API + "/looks/plan" && x.body?.changes?.["place.above"] !== undefined)).toBe(true);
    expect(activity.filter(x => x.method === "PATCH" && x.path.endsWith(s.public_id))).toHaveLength(1);
    expect(writes()).toHaveLength(1);
    await readNote(r, "First");
    await assertSpace(p, "24");
    await changeText(p, "Second");
    await accepted(await submit(p, s));
    await op(p).settle();
    expect(writes()).toHaveLength(2);
    await readNote(r, "Second");
    const fresh = await open();
    await assertSpace(fresh, "24");
    await select(fresh, "t_words", "Content");
    expect(await textField(fresh).inputValue()).toBe("Second");
  });
  row("1.4–6 edit during a five second save, then confirm again", width, async r => {
    const { s, open, writes } = await note(r);
    const p = await open();
    let count = 0, released = false, pressed = () => {};
    // The answer comes five seconds later, and never before the press below: a slow machine needs longer to get there.
    const pressDone = new Promise<void>(done => { pressed = done; });
    await p.route("**/sections/" + s.public_id, async route => {
      const req = route.request();
      if (req.method() !== "PATCH") return route.fallback();
      const n = ++count;
      const reply = await r.kit.ask(API + "/sections/" + s.public_id, { method: "PATCH", headers: req.headers(), body: req.postData() });
      const body = Buffer.from(await reply.arrayBuffer());
      if (n === 1) {
        await Promise.all([new Promise(done => setTimeout(done, 5000)), pressDone]);
        released = true;
      }
      await route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers), body });
    });
    await (await spacing(p)).fill("24");
    const answer = p.waitForResponse(res => res.request().method() === "PATCH" && res.url().includes(s.public_id));
    await confirmSave(p);
    await expect.poll(() => writes().length, { timeout: 8000 }).toBe(1);
    await changeText(p, "Third");
    expect(await save(p).isDisabled()).toBe(true);
    // A normal Playwright click would retry until Save comes back on.
    const button = save(p);
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!;
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    expect(released).toBe(false);
    expect(count).toBe(1);
    pressed();
    await accepted(await answer);
    await op(p).settle();
    expect(count).toBe(1);
    expect(writes()).toHaveLength(1);
    expect(writes()[0].props.text).toBe("First");
    await assertSpace(await open(), "24");
    expect(await textField(p).inputValue()).toBe("Third");
    await p.locator("[data-studio-dirty-indicator][data-dirty=true]:visible").waitFor();
    expect(await p.locator("[data-insp-save-all]:visible").count()).toBe(0);
    expect(count).toBe(1);
    expect(await save(p).isEnabled()).toBe(true);
    await accepted(await submit(p, s));
    await op(p).settle();
    expect(count).toBe(2);
    expect(writes().map((x: Obj) => x.props.text)).toEqual(["First", "Third"]);
    // A window of its own: the editor may still be loading its page after the save, and a reload would collide with that.
    const fresh = await open();
    await assertSpace(fresh, "24");
    await select(fresh, "t_words", "Content");
    expect(await textField(fresh).inputValue()).toBe("Third");
  });
  for (const [first, second] of [["12", "24"], ["24", "12"]] as const) {
    row(`1.7 stale window ${first} then ${second}`, width, async r => {
      const { s, open, writes } = await note(r);
      const a = await open(), b = await open();
      await (await spacing(a)).fill(first);
      await (await spacing(b)).fill(second);
      await accepted(await submit(a, s));
      const conflict = await submit(b, s);
      expect(conflict.status()).toBe(412);
      // T119: the sentence stands once, in the line under the bar.
      const said = visible(b, "Changed in another window. Copy your change, reload, then save again.");
      await said.waitFor();
      expect(await said.getAttribute("id")).toBe("lg-section-error");
      expect(writes()).toHaveLength(1);
      await b.reload();
      await op(b).settle();
      await assertSpace(b, first);
    });
  }
}

function question(name: string, key = "count", type = "FreeTextQuestion") {
  return { type, question_id: "q_" + name.toLowerCase(), question_key: name.toLowerCase(), internal_field: key,
    required: false, answer_type: type === "AddressAutocompleteQuestion" ? "object" : "string", props: { label: name } };
}
async function direct(p: Page, screen: Screen, components: Obj[]) {
  const result = await p.evaluate(async ({ url, components }) => {
    const res = await (globalThis as Obj).fetch(url, { method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ content_json: { components } }) });
    return { status: res.status, text: await res.text() };
  }, { url: API + "/sections/" + screen.public_id, components });
  expect(result.status, result.text).toBeGreaterThanOrEqual(400);
  expect(result.status, result.text).toBeLessThan(500);
  return result;
}
async function checks(p: Page) {
  await p.locator("[data-studio-validation-chip]:visible").click();
  const panel = p.locator("[data-studio-check-panel][data-mounted]:visible");
  await panel.waitFor();
  const [reply] = await Promise.all([
    p.waitForResponse(r => r.url().includes("/dyn/check/section/") && r.url().includes("scope=quotes")),
    panel.locator("[data-check-again]").click(),
  ]);
  await accepted(reply);
  await expect.poll(() => panel.locator("[data-check-status]").textContent(), { timeout: 8000 }).toBe("");
  return panel.locator("[data-check-rows] > li:visible");
}
async function noSharedWarning(p: Page) {
  const rows = await checks(p);
  expect(await rows.and(p.locator('[data-check-rule="same_save_name"]')).count()).toBe(0);
  expect(await rows.filter({ hasText: /share one answer|partners.*wrong (one|answer)/i }).count()).toBe(0);
}
async function pair(r: Room, key = "count", type = "FreeTextQuestion") {
  const create = (name: string) => r.screen(name, [words(name), question(name, key, type), next]);
  const bedrooms = await create("Bedrooms"), cars = await create("Cars");
  const q = await r.funnel("Pair", await r.plain("Welcome"), [bedrooms, cars]);
  return { cars, open: () => edit(r, cars, q.id) };
}
for (const width of WIDTHS) {
  row("2.1–2 warning across sections clears on renaming", width, async r => {
    const { cars, open } = await pair(r);
    const p = await open();
    const issues = await checks(p);
    const found = issues.filter({ hasText: /\bcount\b/ });
    expect(await found.count()).toBe(1);
    expect(await found.getAttribute("data-level")).toBe("warning");
    for (const word of [/Bedrooms/, /Cars/, /partners.*wrong (one|answer)/i]) expect(await found.innerText()).toMatch(word);
    await p.keyboard.press("Escape");
    await select(p, "q_cars", "Content");
    const field = p.locator('[data-insp-control$="/save-the-answer-as"] input:visible');
    expect(await field.inputValue()).toBe("count");
    await field.fill("cars");
    await accepted(await submit(p, cars, false));
    expect(r.kit.stored(cars.public_id)[1]!.internal_field).toBe("cars");
    await noSharedWarning(await open());
  });
  for (const [key, type] of [["email", "EmailInputQuestion"], ["address", "AddressAutocompleteQuestion"]] as const) {
    row("2.3 shared " + key, width, async r => {
      const { open } = await pair(r, key, type);
      await noSharedWarning(await open());
    });
  }
  row("2.4–7 Fix finds the leftover and Remove only changes the draft", width, async r => {
    const items = { calm: { kind: "emoji", emoji: "🍎" }, tired: { kind: "emoji", emoji: "🍐" } };
    const mood = { ...question("Mood", "mood", "MultiChoiceCardGroup"), answer_type: "array",
      choices: Object.keys(items).map(value => ({ label: value, value, analytics_id: value })),
      props: { label: "Mood", dyn: { answer_media: { place: "left", size: "s", items } } } };
    const s = await r.screen("Mood", [words("Mood"), mood, next]);
    const q = await r.funnel("Answers", await r.plain("Welcome"), [s]);
    const before = r.kit.stored(s.public_id);
    before[1]!.props.dyn.answer_media.items.mood_swings = { kind: "emoji", emoji: "😡" };
    r.kit.database.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(JSON.stringify({ components: before }), s.id);
    const open = () => edit(r, s, q.id);
    const p = await open();
    const refused = await direct(p, s, [words("Changed"), ...before.slice(1)]);
    expect(refused.text).toContain("mood_swings");
    expect(r.kit.stored(s.public_id)).toEqual(before);
    const issue = (await checks(p)).filter({ hasText: "mood_swings" });
    expect(await issue.getAttribute("data-level")).toBe("block");
    expect(await issue.innerText()).toMatch(/No answer has the saved value|missing|gone|no longer/i);
    await issue.locator("[data-check-fix]").click();
    await p.locator('[data-insp-tab-btn=Style][aria-selected=true]:visible').waitFor();
    await visible(p, "Answer pictures").first().waitFor();
    const place = p.locator('[data-insp-control$="/pictures-and-icons-on-the-answers/place"]:visible');
    // At 390 the page scrolls back up to the Checks button: S0:FIX-KEEPS-FOCUS on the list.
    if (r.width > 390) await expect.poll(() => place.evaluate((el: any) => {
      const box = el.getBoundingClientRect(), w = el.ownerDocument.defaultView;
      return box.top >= 0 && box.top < w.innerHeight - 60; // the control also holds each answer's row below Place
    }).catch(() => false), { timeout: 5000 }).toBe(true);
    const kept = p.locator("[data-media-left]:visible");
    expect(await kept.innerText()).toContain("Kept for an answer that is gone");
    expect(await kept.innerText()).toContain("mood_swings");
    const start = r.kit.sent.length;
    await kept.getByText("Remove").click();
    expect(await visible(p, /Kept for an answer that is gone/).count()).toBe(0);
    const draft = p.locator('[data-l2="media-row"]:visible');
    expect(await draft.count()).toBe(2);
    for (const [key, item] of Object.entries(items)) {
      expect(await p.locator('[data-l2=media-row][data-value="' + key + '"] [data-l2=media-emoji]:visible').inputValue()).toBe(item.emoji);
    }
    expect(r.kit.sent.slice(start).filter(x => x.method === "PATCH" && x.path.endsWith(s.public_id))).toEqual([]);
    expect(r.kit.stored(s.public_id)).toEqual(before);
    await accepted(await submit(p, s, false));
    const fresh = await open();
    expect((await (await checks(fresh)).allInnerTexts()).join(" ")).not.toContain("mood_swings");
    const saved = r.kit.stored(s.public_id)[1]!;
    expect(saved.choices).toMatchObject(mood.choices);
    expect(saved.props.dyn.answer_media.items).toEqual(items);
  });
  row("2.8 direct same-section duplicate", width, async r => {
    const { cars, open } = await pair(r);
    const p = await open(), before = r.kit.stored(cars.public_id);
    const result = await direct(p, cars, [words("Both"), question("Bedrooms"), question("Cars"), next]);
    expect(result.text).toMatch(/already uses.*count|duplicate_internal_field.*count/i);
    expect(r.kit.stored(cars.public_id)).toEqual(before);
  });
}

const missing = "This offer needs a price. Type a number, or change how it gets its price.";
async function oak(r: Room, classic = false) {
  const { send } = r.kit;
  const offer = await send("POST", "/offers", { offer_name: "Oak", provider: "Oak", activity: "Insurance", vertical: "Home",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["main"], calls_provider_api: false,
    bid_source: "static", static_bid_value: 5, static_bid_currency: "USD", cap_enabled: false, status: "active" });
  const path = "/offers/" + offer.id;
  const placement = (await send("GET", path)).placements[0].id;
  const q = await send("POST", "/quotes", { quote_name: "Home", funnel_name: "Home", activity: "Insurance", verticals: ["Home"], status: "active" });
  const funnel = q.funnels[0];
  const make = (name: string) => r.screen(name, [words(name), next], { activity: "Insurance", vertical: "Home" });
  const welcome = await make("Welcome");
  const shared = "/quotes/" + q.public_id + "/shared-page";
  await send((await send("GET", shared)).shared_page ? "PUT" : "POST", shared, { sections: [{ section_id: welcome.id }] });
  await r.pages(funnel.variants[0].public_id, [await make("Details")]);
  await r.newer(funnel.public_id);
  const split = await send("POST", "/auctions", { auction_name: "Split", quote_id: q.id, auction_type: "static", status: "active" });
  await send("PUT", "/auctions/" + split.id + "/offers", { offers: [{ offer_placement_id: placement, static_order: 0, enabled: true, static_bid_override: 7 }] });
  const editor = async (splitPage = false) => {
    const p = await r.open();
    await op(p).go(splitPage ? "/auction/" + split.public_id + "/edit" : "/offers/" + offer.public_id + "/edit" + (classic ? "?inspector=1" : ""));
    if (splitPage) await op(p).tab("Offers");
    else if (classic) await p.locator('[data-lg-tab-btn=static]').click();
    else await op(p).tab("Card");
    return p;
  };
  const price = (p: Page) => p.locator(classic ? "#lg-edit-bid-value" : '[data-insp-control="scr-lead-offer/card/fixed-price-bid"] input:visible');
  const statusChips = '[data-insp-control="scr-lead-offer/partner/status"]';
  const status = async (p: Page, label: string) => {
    await op(p).tab("Partner");
    await p.locator(statusChips).getByRole("button", { name: label, exact: true }).click();
  };
  const verify = async (amount: string, state: string) => {
    const fresh = await editor();
    expect(await fresh.locator(classic ? '#lg-edit-status' : statusChips + ' [aria-pressed=true]').count()).toBe(1);
    if (classic) expect(await fresh.locator('#lg-edit-status').inputValue()).toBe(state);
    else expect((await fresh.locator(statusChips + ' [aria-pressed=true]').getAttribute("data-insp-option"))?.toLowerCase()).toBe(state);
    const value = await price(fresh).inputValue();
    if (amount) expect(Number(value)).toBe(Number(amount));
    else expect(value).toBe("");
    await fresh.context().close();
  };
  const bid = (p: Page) => p.locator("[data-static-bid]:visible");
  const store = async (p: Page, error?: string, isSplit = false) => {
    const [reply] = await Promise.all([p.waitForResponse(x => x.request().method() === (isSplit ? "PUT" : "PATCH")
      && (isSplit ? /\/auctions\/[^/]+\/offers$/ : /\/offers\/[^/]+$/).test(x.url())), p.locator(classic ? "#lg-editor-save" : "[data-insp-host-save]").click()]);
    const body = reply.request().postDataJSON();
    if (error) {
      expect(reply.status()).toBeGreaterThanOrEqual(400);
      expect(reply.status()).toBeLessThan(500);
      const result = await reply.json();
      expect(result.fields[isSplit ? "offers.0.static_bid_override" : "static_bid_value"]).toContain(isSplit ? '"Oak" ' + error : error);
      // T312.2 translates the server's field error at the lead offer's fixed-price box.
      if (!classic && !isSplit) {
        const note = p.locator("#lg-insp-price-refusal");
        await note.waitFor();
        expect(await note.innerText()).toBe("Fixed price (bid): enter a price like 1299.00.");
      } else await visible(p, new RegExp(error.replace(/[.]/g, "\\."), "i")).first().waitFor();
    } else await accepted(reply);
    await op(p).settle();
    return body;
  };
  return { editor, price, status, verify, bid, store, storedOffer: () => send("GET", path) };
}
for (const width of WIDTHS) {
  for (const classic of [false, true]) row(classic ? "3.3 Classic empty" : "3.1–2 empty twice", width, async r => {
    const { editor, price, store, verify } = await oak(r, classic);
    const p = await editor();
    expect(Number(await price(p).inputValue())).toBe(5);
    await price(p).fill("");
    for (let i = 0; i < (classic ? 1 : 2); i++) {
      expect((await store(p, missing)).static_bid_value).toBeNull();
      await verify("5", "active");
    }
  });
  row("3.4–5 pause empty then try to activate", width, async r => {
    const { editor, price, status, store, verify } = await oak(r);
    const p = await editor();
    await price(p).fill("");
    await status(p, "Paused");
    await store(p);
    await verify("", "paused");
    const paused = await editor();
    await status(paused, "Active");
    await store(paused, missing);
    await verify("", "paused");
  });
  for (const [n, value, error] of [[6, "0", "needs a price above 0 here"], [7, "", undefined], [8, "0", "can't have a price of 0 here"]] as const) {
    row(`3.${n} split bid ${value || "empty"}`, width, async r => {
      const { editor, price, store, verify, bid, storedOffer } = await oak(r);
      if (n === 8) {
        const p = await editor();
        await price(p).fill("");
        await op(p).tab("Partner");
        await p.locator('label[for="lg-edit-mode-2"]').click();
        expect(await p.locator("#lg-edit-mode-2").isChecked()).toBe(true);
        await store(p);
        const saved = await storedOffer();
        expect(saved).toMatchObject({ bid_source: "response", static_bid_value: null, status: "active" });
        const fresh = await editor();
        expect(await price(fresh).inputValue()).toBe("");
        await op(fresh).tab("Partner");
        expect(await fresh.locator("#lg-edit-mode-2").isChecked()).toBe(true);
      }
      const p = await editor(true);
      expect(Number(await bid(p).inputValue())).toBe(7);
      await bid(p).fill(value);
      const body = await store(p, error, true);
      expect(body.offers).toHaveLength(1);
      if (error) {
        expect(body.offers[0].static_bid_override).toBe(0);
        expect(await p.locator("body").innerText()).toContain("Oak");
      } else expect(body.offers[0]).not.toHaveProperty("static_bid_override");
      const stored = await bid(await editor(true)).inputValue();
      if (error) expect(Number(stored)).toBe(7);
      else {
        expect(stored).toBe("");
        await verify("5", "active");
      }
    });
  }
}

const products = ["One", "Four", "Twelve"].map((name, i) => {
  const count = [1, 4, 12][i]!;
  return { name, key: "new_" + count, kind: "subscription", regular_cents: 1000 * 2 ** i, addon: false,
    interval: { unit: "week", count }, period: { unit: "week", count }, labels: [], provider_ref: "price_" + count,
    ...(count !== 4 && { renews_into: "new_4" }) };
});
function prices(name: string, key: string, kind: string, cents: number) {
  return { name, key, kind, items: products.map((p, i) => ({ product: p.key, price_cents: cents * 2 ** i, provider_ref: name.toLowerCase() + p.period.count })) };
}
async function spring(r: Room) {
  const { send, env } = r.kit;
  const { id } = await send("POST", "/dyn/l8/offers", { name: "Spring", provider: "stripe", mode: "test", status: "active", products,
    price_lists: [prices("Exit", "new_21", "extra", 310), prices("Blue", "new_22", "code", 795)],
    codes: { from_link: true, items: [{ code: "BLUE", kind: "discount", list: "new_22" }] },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] },
      labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } }, label_settings: { static: {} },
    payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } } });
  const offer = await send("GET", "/dyn/l8/offers/" + id);
  const card = (key: string, text: string, spans: Obj) => ({
    type: "CardPanel", question_id: key, props: {}, conditional: { when: "dyn:l9:" + key, op: "eq", value: "yes" },
    children: [{ type: "TextBlock", question_id: key + "_line", props: { role: "body", text, dyn: { vars: { spans } } } }],
  });
  const pay = await r.screen("Paywall", [words("Choose a plan"),
    card("exit_claimed", "Your {{v:p}}% discount is reserved\nExpires when the timer hits 0", { p: { var: "ready:discount_pct" } }),
    card("coupon_applied", "{{v:c}} – {{v:p}}% off applied", { c: { var: "ready:link_code" }, p: { var: "ready:discount_pct" } }),
    { type: "Checkout", question_id: "plans", props: { source: { offer: id }, mode: "buy", show: { plans: true, summary: false, payment: false, guarantee: false },
      plans_look: "theme", picked_first: offer.products[1].key, price_shown: "total" } }, next]);
  const button = (key: string, label: string, action: Obj) => ({ type: "ContinueButton", question_id: key, props: { label, dyn: { button_action: action } } });
  const popup = await r.screen("Exit", [words("Wait"), button("claim", "Claim", { do: "price_list", list: offer.price_lists[0].key }),
    button("decline", "No thanks", { do: "popup_close" })], { display_mode: "popup" });
  const q = await r.funnel("Spring", await r.plain("Welcome"), [pay, popup]);
  await send("PUT", "/dyn/l7/settings?quote=" + q.id, { rules: [{ id: "exit", popup: popup.public_id, trigger: { kind: "leave_pointer" }, where: [pay.public_id], once: false }] });
  await send("PUT", "/dyn/l12/flow?quote_id=" + q.id, { v: 1, codes: true });
  r.kit.live(q);
  const token = await mintTestToken((await testVisitSecret(env as never))!, q.num, { test: true, fresh: false }, Math.floor(Date.now() / 1000));
  return VISITOR + "/lg?lg_test=" + encodeURIComponent(token);
}
const plans = (p: Page) => p.locator("[data-l9-plan]:visible");
async function four(p: Page, amount: string) {
  await expect.poll(() => plans(p).count(), { timeout: 8000 }).toBe(3);
  const labels = await plans(p).allInnerTexts();
  for (const [i, item] of products.entries()) expect(labels[i]).toContain(item.name);
  expect(await plans(p).nth(1).getAttribute("aria-checked")).toBe("true");
  const today = plans(p).nth(1).locator("[data-l9-price]:visible");
  await expect.poll(async () => (await today.innerText()).trim().replace(/^\$20\.00$/, "$20")).toBe(amount);
}
async function banners(p: Page, which?: "exit" | "blue") {
  const card = (key: string) => p.locator('[data-lg-node="' + key + '"], [data-lg-question="' + key + '"]').first();
  for (const [key, kind] of [["exit_claimed", "exit"], ["coupon_applied", "blue"]] as const) {
    const box = card(key);
    await box.waitFor({ state: "attached" });
    expect(await box.isVisible(), key).toBe(which === kind);
  }
  const exit = visible(p, /discount is reserved/i);
  const timer = visible(p, /Expires when the timer hits 0/i);
  const blue = visible(p, /off applied/i);
  expect(await exit.count()).toBe(which === "exit" ? 1 : 0);
  expect(await timer.count()).toBe(which === "exit" ? 1 : 0);
  expect(await blue.count()).toBe(which === "blue" ? 1 : 0);
  if (!which) return;
  const banner = card(which === "exit" ? "exit_claimed" : "coupon_applied");
  const shown = (await banner.innerText()).replace(/\s+/g, " ");
  expect(shown).toContain(which === "exit" ? "Your 69% discount is reserved" : "BLUE – 20% off applied");
  if (which === "exit") expect(shown).toContain("Expires when the timer hits 0");
  const rect = (await banner.boundingBox())!;
  expect(rect.y + rect.height).toBeLessThanOrEqual((await plans(p).first().boundingBox())!.y);
}
async function enter(r: Room, code: string) {
  const url = await spring(r), p = await r.open();
  const requests: Obj[] = [];
  let release!: () => void;
  const wait = new Promise<void>(done => { release = done; });
  let held = false;
  // The test-visit receipt at ?reached=1 is not a price request.
  await p.route(VISITOR + "/lg/dyn/l8/offer", async route => {
    const req = route.request();
    requests.push(req.postDataJSON());
    if (code !== "blue") return route.fallback();
    // Run the same local visitor route as openKit, holding only the reply.
    const request = new Request(req.url(), { method: req.method(), headers: { ...await req.allHeaders(),
      "cf-connecting-ip": "192.0.2.1" }, body: req.postData() });
    Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
    const work: Promise<unknown>[] = [];
    const reply = await leadgenPublicRouter.request(request, undefined, { ...r.kit.env, EDGE_INNER: "1" } as never, {
      waitUntil(job: Promise<unknown>) { work.push(job); }, passThroughOnException() {},
    } as never);
    const body = Buffer.from(await reply.arrayBuffer());
    await Promise.all(work);
    held = true;
    await wait;
    await route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers), body }).catch(() => {});
  });
  try {
    await p.goto(url + (code ? "&coupon=" + code : ""));
    await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor();
    await visible(p, "Continue").first().click();
    await visible(p, "Choose a plan").first().waitFor();
    await expect.poll(() => requests.length, { timeout: 8000 }).toBeGreaterThan(0);
    if (code === "blue") await expect.poll(() => held, { timeout: 8000 }).toBe(true);
  } catch (e) { release(); throw e; }
  return { p, requests, release };
}
for (const code of ["", "MISS"]) row("4.1 ordinary prices " + (code || "without code"), 1280, async r => {
  const { p, requests } = await enter(r, code);
  if (code) expect(requests[0]?.codes?.discount).toBe(code);
  await four(p, "$20");
  await banners(p);
});
for (const action of ["No thanks", "reload", "Back"] as const) {
  row(action === "No thanks" ? "4.2–3 decline" : "4.4–5 claim and return by " + action, 1280, async r => {
    const { p, requests } = await enter(r, "");
    await four(p, "$20");
    const before = requests.length;
    await banners(p);
    await p.mouse.move(600, 360);
    await p.mouse.move(600, -4, { steps: 12 });
    await visible(p, "Claim").first().waitFor();
    await visible(p, "No thanks").first().waitFor();
    await banners(p);
    await visible(p, action === "No thanks" ? action : "Claim").first().click();
    await visible(p, "Claim").first().waitFor({ state: "hidden" });
    if (action === "No thanks") {
      await four(p, "$20");
      await banners(p);
      return;
    }
    await four(p, "$6.20");
    await banners(p, "exit");
    expect(requests.length).toBe(before);
    if (action === "reload") {
      await p.reload();
      await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor();
    } else {
      await p.getByRole("button", { name: "Back", exact: true }).first().click();
      await visible(p, "This is Welcome").first().waitFor();
    }
    if (await visible(p, "This is Welcome").count()) await visible(p, "Continue").first().click();
    await four(p, "$6.20");
    await banners(p, "exit");
  });
}
row("4.6–7 wait for the normalized code then truncate", 1280, async r => {
  const { p, requests, release } = await enter(r, "blue");
  try {
    expect(requests[0]?.codes?.discount).toBe("BLUE");
    await banners(p);
  } finally { release(); }
  await four(p, "$15.90");
  await banners(p, "blue");
});
