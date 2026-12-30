// T455.2, cases 7, 8, 11: a press is answered at once. The account screen says that it runs and why a password was refused;
// Continue pressed before the page's script runs shows that it was taken until it is carried out.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { chromium, type Browser } from "playwright";
import admin from "../src/admin/router";
import { startRig, type Rig } from "./helpers/dyn-t11-rig";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { AFTER_ACCOUNT, BUYER, closeBrowser, hasBrowser, MAKE, openShop, type Shop } from "./helpers/t28-shop";
import { at, AT_ONCE, came, Checks, Eye, fresh, inColour, ink, inkAround, pixels, settled, sleep, space, stands, until, watchInks, type Ink, type Obj, type Seen } from "./helpers/dyn-t455-c";

const WIDTHS = [390, 1280], LIMIT = 220_000;

/* ---------- 7 and 8: the account screen ---------- */

const PASSWORD = "Tamberlyn-quay-77", RAW = "PASSWORD_POLICY_E42", SPACE = 8;
const LONG = "We could not make your account with this password. Please choose a longer one with letters and numbers, then press the button again, or write to our support team.";
const REQUIRED = "This field is required.", LONGER = "This is taking longer than usual. Please try again.";
interface Answer { status?: number; after?: number; never?: boolean }
interface Ask { at: number; answered?: number; password: string }
let shop: Shop | undefined;

/** The plan is bought, the account screen filled in; the app account answers the password as told, then takes it.
 *  With `colours` the empty screen is pressed first: the page's own "This field is required." is measured where it stands. */
async function account(width: number, answers: Answer[], colours = false) {
  const it = shop = await openShop({ registers: true, account: true, width, moments: { email_given: ["email"], account_made: ["email"], paywall_seen: [] } });
  const page = it.page, asks: Ask[] = [];
  await page.route(url => url.origin === it.side.home, async route => {
    const request = route.request(), body = request.postData() ?? "";
    if (request.method() !== "PUT" || !/"password"/.test(body)) return route.fallback();
    const answer = answers.shift() ?? {}, ask: Ask = { at: Date.now(), password: JSON.parse(body).password };
    asks.push(ask);
    if (answer.never) return;
    if (answer.after) await sleep(answer.after);
    ask.answered = Date.now();
    if (!answer.status) return route.fallback();
    return route.fulfill({ status: answer.status, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, contentType: "application/json",
      body: JSON.stringify({ success: false, error: { code: RAW, message: RAW } }) }).catch(() => {});
  });
  await it.toCheckout();
  await it.buy();
  await page.getByRole("button", { name: MAKE }).waitFor();
  await it.quiet(1500);
  let required: Ink | null = null;
  if (colours) {
    // The button waits for a password (aria-disabled), but a person can tap it: a finger or the mouse on its middle.
    const button = page.getByRole("button", { name: MAKE }).filter({ visible: true }).first();
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!, middle = [box.x + box.width / 2, box.y + box.height / 2] as const;
    if (width < 768) await page.touchscreen.tap(...middle); else await page.mouse.click(...middle);
    if (!await came(async () => required = await ink(page, REQUIRED), 10_000))
      throw new Error(`SET-UP: no "${REQUIRED}" after a press on the empty screen; the page shows ${JSON.stringify((await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 400))}`);
  }
  await page.locator("input:visible:not([type=password])").first().pressSequentially("Wexcombe", { delay: 10 });
  for (const box of await page.locator("input[type=password]:visible").all()) await box.pressSequentially(PASSWORD, { delay: 10 });
  if (colours) await until(`the end of "${REQUIRED}" on the filled screen`, async () => !await ink(page, REQUIRED));
  const eye = await Eye.on(page, MAKE, width < 768), ordinary = await inkAround(page);
  if (colours) await watchInks(page);
  expect(asks, "SET-UP: no password sent before the press").toEqual([]);
  return { it, page, asks, eye, ordinary, required: required as Ink | null };
}
type Account = Awaited<ReturnType<typeof account>>;
async function spaces(c: Checks, a: Account, sentences: string[]) {
  for (const [what, long] of [["the sentence", undefined], ["a long sentence of 160 letters", LONG]] as const) {
    const s = await space(a.page, sentences, long);
    c.say(`${what}: space to the button`, `${SPACE} px or more, clearly apart`, s ? `${s.gap} px, ${s.lines} line(s); boxes and button on this screen stand ${s.neighbours.join(", ")} px apart` : "no sentence", !!s && s.gap >= SPACE);
    c.say(`${what}: nothing cut or covered`, "nothing", s ? s.cut : "no sentence", !!s && !s.cut.length);
  }
}
const letters = (i: Ink | null) => i && [i.size, i.weight, i.line];
/** A refusal has the colour of the page's own "This field is required."; its letters are those of the place it stands in. */
async function likeRequired(c: Checks, a: Account, when: string, sentences: string[]) {
  c.say(`${when}: "${REQUIRED}" has a colour of its own`, `not ${a.ordinary.color}`, a.required!.color, a.required!.color !== a.ordinary.color);
  for (const sentence of sentences) {
    const i = await ink(a.page, sentence);
    c.same(`${when}: the refusal's colour is that of "${REQUIRED}"`, a.required!.color, i?.color ?? "no sentence");
    c.say(`${when}: the refusal's colour is not the ordinary text's`, `not ${a.ordinary.color}`, i?.color ?? "no sentence", !!i && i.color !== a.ordinary.color);
    c.same(`${when}: size, weight and line height of the place, as before`, letters(a.ordinary), letters(i));
  }
}
/** A sentence that is no refusal of what was typed keeps the ordinary text's colour and letters. */
async function ordinaryInk(c: Checks, a: Account, what: string, sentences: string[]) {
  for (const sentence of sentences.length ? sentences : [LONGER]) {
    const i = await ink(a.page, sentence);
    c.same(`${what}: the ordinary text's colour`, a.ordinary.color, i?.color ?? "no sentence");
    c.same(`${what}: size, weight and line height of the place, as before`, letters(a.ordinary), letters(i));
  }
}
/** The last press goes through: the next screen, one 'Account made', nothing more told than in an ordinary visit. */
async function goesThrough(c: Checks, a: Account, presses: number, reason: string[] = []) {
  const on = await came(async () => (await a.page.locator("body").innerText()).includes(AFTER_ACCOUNT), 10_000);
  c.say("the password is taken: the next screen comes", AFTER_ACCOUNT, on ? AFTER_ACCOUNT : (await a.eye.read()).log.at(-1)?.words ?? "", on);
  await a.it.quiet(1500);
  const left = (await a.page.locator("body").innerText()).split("\n").filter(w => reason.includes(w.trim()));
  c.same("no old sentence on the next screen", [], left);
  c.same("password requests, one for each press that counts", Array(presses).fill(PASSWORD), a.asks.map(x => x.password));
  c.same("told to the partner, as in an ordinary visit", [{ moment: "email_given", email: BUYER }, { moment: "paywall_seen" }, { moment: "account_made", email: BUYER }], a.it.told());
  c.same("the partner never gets the password", 0, a.it.raw().filter(x => x.includes(PASSWORD)).length);
  c.same("page errors", [], a.it.errors.filter(x => /page error|crashed/.test(x)));
}
const running = (seen: Seen, t: number) => { const f = at(seen, t); return f ? [...(f.on ? ["the button's sign"] : []), ...fresh(seen, f)] : []; };

async function refused(name: string, width: number, answer: Answer, twice = false) {
  const c = new Checks(name, width), a = await account(width, [answer], true);
  await a.eye.press();
  if (twice) { await sleep(1000); await a.eye.press(); }
  await until("the refused request", () => a.asks[0]?.answered, 12_000);
  const answered = a.asks[0]!.answered!;
  await sleep(1300);
  let seen = await a.eye.read();
  const tap = seen.taps[0]!, before = fresh(seen, at(seen, answered)), told = seen.log.find(f => f.t >= answered && fresh(seen, f, before).length);
  const reason = fresh(seen, seen.log.at(-1), before);
  c.say("the refusal is told at once", "a sentence within 1000 ms of the answer", told ? `after ${told.t - answered} ms` : `nothing new in ${Date.now() - answered} ms`, !!told && told.t - answered <= 1000);
  c.say("its reason in the visitor's words", "a sentence, no code, not 'taking longer'", reason, reason.length > 0 && reason.join(" ").split(/\s+/).length >= 3
    && !new RegExp(`${RAW}|E42|\\b[45]\\d\\d\\b|\\w_\\w|undefined|null|[{}]|longer than usual`, "i").test(reason.join(" ")));
  c.same("nothing says any more that it runs", false, !!seen.log.at(-1)?.on || seen.log.at(-1)?.marks.includes("true"));
  if ((answer.after ?? 0) > 500) stands(c, "while it runs", seen, tap, answered);
  if (twice) c.same("pressed twice while it runs: requests", 1, a.asks.length);
  if (reason.length) await spaces(c, a, reason);
  await likeRequired(c, a, "refused", reason);
  await sleep(1000);
  await likeRequired(c, a, "1 s later", reason);
  const count = a.asks.length;
  await a.eye.press();
  const again = await came(() => a.asks.length > count, 1000);
  c.say("pressed again at once: the next request goes out", "within 1000 ms", again ? "yes" : "no request", again);
  if (!again) { // The start version frees the button only when its own wait is over.
    await came(async () => (await a.eye.read()).log.at(-1)!.words.some(w => /longer than usual/.test(w)), 20_000);
    seen = await a.eye.read();
    c.say("when it can be pressed again", "at once", `${Date.now() - tap} ms after the first press, words ${JSON.stringify(fresh(seen, seen.log.at(-1)))}`, false);
    await a.eye.press();
  }
  await goesThrough(c, a, 2, reason);
  c.done();
}

/** Refused, typed on, refused again, then no answer in time: the colour goes with the refusal's sentence and with nothing else. */
async function refusedTwice(name: string, width: number, open: (work: () => Promise<Account>) => Promise<Account>, own?: string) {
  const c = new Checks(name, width), a = await open(() => account(width, [{ status: 400 }, { status: 400, after: 1500 }, { never: true }], true));
  if (own) expect(a.required!.color, `SET-UP: "${REQUIRED}" has the funnel's own error colour`).toBe(own);
  const refusal = async (n: number) => {
    await until(`refused request ${n + 1}`, () => a.asks[n]?.answered, 12_000); await sleep(1300);
    const seen = await a.eye.read(), words = fresh(seen, seen.log.at(-1));
    c.say(`refusal ${n + 1}: a sentence`, "a sentence", words, words.length > 0);
    return words;
  };
  await a.eye.press();
  const reason = await refusal(0);
  await likeRequired(c, a, "first refusal", reason);
  const colours = [a.required!.color, ...await Promise.all(reason.map(async w => (await ink(a.page, w))?.color ?? ""))].filter(x => x && x !== a.ordinary.color);
  // What has this colour before any press (a mark beside a label, say) is no refusal.
  const first = (await a.eye.read()).taps[0]!, atRest = await inColour(a.page, colours, first - 1, first - 1);
  const red = async (from: number, to: number) => (await inColour(a.page, colours, from, to)).filter(w => !atRest.includes(w));
  if (atRest.length) process.stdout.write(`T455 | ${name} | in the refusal's colour before any press ${width} | ${JSON.stringify(atRest)}\n`);
  const box = a.page.locator("input[type=password]:visible").first();
  await box.press("End"); await box.pressSequentially("x");
  await sleep(300);
  await likeRequired(c, a, "a letter typed in the password box", reason);
  await box.press("Backspace");
  await sleep(1000);
  await likeRequired(c, a, "1 s after typing", reason);

  await a.eye.press();
  const again = await refusal(1), second = (await a.eye.read()).taps[1]!;
  c.same("while the button runs again: no text in the refusal's colour", [], await red(second + AT_ONCE, a.asks[1]!.answered! - 50));
  await likeRequired(c, a, "second refusal", again);

  await a.eye.press();
  const over = await came(() => ink(a.page, LONGER), 22_000), third = (await a.eye.read()).taps[2]!;
  c.say("no answer after two refusals: the sentence of the long wait", LONGER, over ? LONGER : "not in 22 s", over);
  await sleep(500);
  await ordinaryInk(c, a, "the long wait's sentence after two refusals", [LONGER]);
  c.same("from the third press on: no text in the refusal's colour", [], await red(third + AT_ONCE, Date.now()));
  await a.eye.press();
  await goesThrough(c, a, 4, [...reason, ...again, LONGER]);
  c.done();
}
/** The funnel gives errors a colour no other part of the page has, saved as the editor saves it: the theme's error colour,
 *  or the look "Error text", which recolours the page's own refusals (p.lg-error) and leaves the theme's colour alone. */
const THEME = { body: { theme_json: { version: 1, palette: { error: "#7A1FA2" } } }, rgb: "rgb(122, 31, 162)" };
const LOOK = { body: { looks: { error_text: { "text.colour": "own_00695C" } } }, rgb: "rgb(0, 105, 92)" };
const withErrorColour = (body: Obj) => async <T>(work: () => Promise<T>): Promise<T> => {
  let put = 0; const send = admin.fetch.bind(admin) as (...a: any[]) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const spy = vi.spyOn(admin, "fetch").mockImplementation((async (request: Request, ...rest: unknown[]) => {
    const made: Response = await send(request, ...rest), url = new URL(request.url);
    if (request.method !== "POST" || !/\/leadgen\/quotes$/.test(url.pathname) || !made.ok) return made;
    const funnel = (await made.clone().json() as Obj).funnels[0].public_id;
    const saved: Response = await send(new Request(new URL(`/api/admin/leadgen/funnels/${funnel}/theme`, url), { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), ...rest);
    if (!saved.ok) throw new Error(`SET-UP: the error colour: ${saved.status} ${(await saved.text()).slice(0, 400)}`);
    put++;
    return made;
  }) as never);
  try { const out = await work(); expect(put, "SET-UP: the error colour is saved").toBe(1); return out; } finally { spy.mockRestore(); }
};

/** The author's own "Sign-up failed" sentence on the step that makes the account, put into the shop's settings as they are saved. */
const AUTHOR = "Sorry, that sign-up did not work out. Our team will write to you.";
async function withAuthorText<T>(work: () => Promise<T>): Promise<T> {
  let put = 0; const send = admin.fetch.bind(admin) as (...a: any[]) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const spy = vi.spyOn(admin, "fetch").mockImplementation(((request: Request, ...rest: unknown[]) => {
    if (request.method !== "PUT" || !/\/connectors$/.test(new URL(request.url).pathname)) return send(request, ...rest);
    return request.clone().json().then((body: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      for (const row of body.plan) for (const cell of row.cells) if (cell.op === "register") { cell.messages = { signup_failed: AUTHOR }; put++; }
      return send(new Request(request.url, { method: "PUT", headers: request.headers, body: JSON.stringify(body) }), ...rest);
    });
  }) as never);
  try { const out = await work(); expect(put, "SET-UP: the author's text is saved").toBeGreaterThan(0); return out; } finally { spy.mockRestore(); }
}

describe.skipIf(!hasBrowser)("T455.2 account screen", () => {
  afterEach(async () => { await shop?.close(); shop = undefined; }, 30_000);
  afterAll(closeBrowser, 30_000);
  for (const width of WIDTHS) {
    it(`T455.2-7 author's sign-up text, password refused ${width}`, async () => {
      const c = new Checks("T455.2-7 author's text", width), a = await withAuthorText(() => account(width, [{ status: 400 }]));
      await a.eye.press(); await until("the refused request", () => a.asks[0]?.answered, 12_000); await sleep(1300);
      const seen = await a.eye.read(), words = fresh(seen, seen.log.at(-1)), all = seen.log.flatMap(f => fresh(seen, f));
      c.say("refused password: a sentence about the password", "the word password", words, /password/i.test(words.join(" ")));
      c.same("refused password: the author's sign-up sentence never stands there", false, all.some(w => w.includes(AUTHOR.slice(0, 30))));
      c.done();
    }, LIMIT);
    it(`T455.2-7 author's sign-up text, sign-up refused ${width}`, async () => {
      const c = new Checks("T455.2-7 author's text", width);
      const it = shop = await withAuthorText(() => openShop({ registers: true, account: true, width, moments: { email_given: ["email"], account_made: ["email"], paywall_seen: [] } }));
      let asked = 0, told = false;
      await it.page.route(url => url.origin === it.side.home && url.pathname === "/auth/register", route => { asked++; return route.fulfill({ status: 400, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, contentType: "application/json", body: JSON.stringify({ success: false, error: { code: RAW } }) }); });
      const look = async () => told ||= (await it.page.locator("body").innerText().catch(() => "")).includes(AUTHOR);
      // The visitor goes on as far as the page lets him; the sentence may stand on the email screen or on the one after it.
      const way = it.toCheckout().then(() => it.buy()).then(() => "through", e => String(e).split("\n")[0]!);
      await came(look, 25_000);
      c.same("set-up: the sign-up was asked for and refused", true, asked > 0);
      c.say("refused sign-up: the author's own sentence", AUTHOR, told ? AUTHOR : `not there; ${(await it.page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 200)}`, told);
      await it.close(); shop = undefined; await way;
      c.done();
    }, LIMIT);
    it(`T455.2-7 refused at once ${width}`, () => refused("T455.2-7", width, { status: 400 }), LIMIT);
    it(`T455.2-7 refused after 3 s, pressed twice ${width}`, () => refused("T455.2-7", width, { status: 400, after: 3000 }, true), LIMIT);
    it(`T455.2-7 server error 500 ${width}`, () => refused("T455.2-7", width, { status: 500 }), LIMIT);
    it(`T455.2-7 refused twice, colour of the sentence ${width}`, () => refusedTwice("T455.2-7 colour", width, work => work()), LIMIT);
    it(`T455.2-7 refused twice, colour of the sentence, a theme with its own error colour ${width}`, () => refusedTwice("T455.2-7 colour, own theme", width, withErrorColour(THEME.body), THEME.rgb), LIMIT);
    it(`T455.2-7 refused twice, a look with its own Error text colour ${width}`, () => refusedTwice("T455.2-7 colour, own look", width, withErrorColour(LOOK.body), LOOK.rgb), LIMIT);
    it(`T455.2-8 taken after 3 s, pressed twice ${width}`, async () => {
      const c = new Checks("T455.2-8", width), a = await account(width, [{ after: 3000 }]);
      await a.eye.press(); await sleep(1000); await a.eye.press();
      await until("the answer", () => a.asks[0]?.answered, 12_000);
      const seen = await a.eye.read();
      stands(c, "while the account is made", seen, seen.taps[0]!, a.asks[0]!.answered!);
      const words = fresh(seen, at(seen, a.asks[0]!.answered!));
      c.say("what the visitor sees while it runs", "something", running(seen, seen.taps[0]! + 1500), running(seen, seen.taps[0]! + 1500).length > 0);
      c.same("the button keeps its size and place while it runs", seen.log[0]!.box, at(seen, a.asks[0]!.answered!)!.box);
      await goesThrough(c, a, 1, words);
      c.done();
    }, LIMIT);
    it(`T455.2-8 no answer at all ${width}`, async () => {
      const c = new Checks("T455.2-8", width), a = await account(width, [{ never: true }]);
      await a.eye.press();
      await until("the request", () => a.asks.length, 5000);
      await sleep(1000);
      let seen = await a.eye.read();
      const tap = seen.taps[0]!, waiting = fresh(seen, seen.log.at(-1));
      if (waiting.length) { process.stdout.write(`T455 | T455.2-8 | waiting words ${width} | ${JSON.stringify(waiting)}\n`); await spaces(c, a, waiting); }
      const over = await came(async () => { const s = await a.eye.read(); return fresh(s, s.log.at(-1), waiting).length > 0; }, 22_000);
      seen = await a.eye.read();
      const end = seen.log.find(f => f.t > tap && fresh(seen, f, waiting).length), message = fresh(seen, seen.log.at(-1), waiting);
      c.say("the wait ends as today", "a message 14 to 17 s after the press", over ? `${end!.t - tap} ms: ${JSON.stringify(message)}` : "no message in 22 s", over && end!.t - tap >= 14_000 && end!.t - tap <= 17_000);
      stands(c, "while no answer comes", seen, tap, end?.t ?? Date.now());
      c.same("no sign that it still runs beside the message", false, !!seen.log.at(-1)?.on);
      await spaces(c, a, message);
      await ordinaryInk(c, a, "the long wait's sentence", message);
      await a.eye.press();
      c.same("another try sends the next request", true, await came(() => a.asks.length === 2, 2000));
      await goesThrough(c, a, 2, message);
      c.done();
    }, LIMIT);
    it(`T455.2-8 taken at once ${width}`, async () => {
      const c = new Checks("T455.2-8", width), a = await account(width, []);
      await a.eye.press();
      await goesThrough(c, a, 1);
      const seen = await a.eye.read(), words = [...new Set(seen.log.flatMap(f => fresh(seen, f)))];
      c.say("no sentence of a refusal or a long wait", "none", words, !words.some(w => /longer than usual|failed|try again/i.test(w)));
      c.done();
    }, LIMIT);
  }
  it("T455.2-8 older engine 390", async () => {
    const asked: string[] = [];
    const it = shop = await openShop({ moments: {}, beforeVisit: async page => { page.on("request", r => { asked.push(new URL(r.url()).pathname); }); }, buildQuote: async (sqlite, api) => {
      const screen = (name: string, components: Obj[]) => api("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name, status: "active", continue_mode: "button", content_json: { components } });
      const go = { type: "ContinueButton", question_id: "make", props: { label: MAKE } };
      const one = await screen("Account", [{ type: "FreeTextQuestion", question_id: "password", question_key: "password", internal_field: "password", answer_type: "string", required: false, props: { label: "Password", dyn: { secret: true, hidden_typing: { min_length: 8 } } } }, go]);
      const two = await screen("End", [{ type: "TextBlock", question_id: "end", props: { role: "body", text: AFTER_ACCOUNT } }]);
      const quote = await api("POST", "/quotes", { quote_name: "Older", activity: "quote_funnel", verticals: ["life"] }), funnel = quote.funnels[0];
      await api("PUT", "/variants/" + funnel.variants[0].public_id, { sections: [{ section_id: two.id, position: 0 }] });
      await api("PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: one.id, position: 0 }] });
      await markOlderEngine(sqlite as never, funnel.public_id);
      return quote.public_id;
    } });
    const box = it.page.locator("input:visible").first();
    await box.waitFor();
    const older = () => asked.filter(x => /^\/lg\/runtime\/\d+\.js$/.test(x)).length, newer = () => asked.filter(x => x.includes("/lg/runtime/dyn/engine.")).length;
    await until("any engine's script", () => older() + newer());
    await it.quiet(1000);
    const type = await box.getAttribute("type");
    await box.pressSequentially(PASSWORD, { delay: 10 });
    await it.press(MAKE);
    await it.sees(AFTER_ACCOUNT);
    await it.quiet(1500);
    process.stdout.write(`T455 | T455.2-7 and T455.2-8 | older engine 390 | NOT HERE: ${newer() ? "a page with the hidden Password box loads the newer engine's script though its funnel has no newer mark, so no account screen runs on the older engine" : "the older engine only goes on"} (scripts asked for: older ${older()}, newer ${newer()}; the box is type=${type}; requests to the app account ${it.side.app28.length})\n`);
    if (newer()) expect(older(), "only the newer engine's script").toBe(0);
    expect(it.side.app28).toEqual([]);
  }, LIMIT);
});

/* ---------- 11: Continue before the script ---------- */

type Engine = "older" | "newer";
type Next = "text box" | "list";
const MAIN: Record<Engine, RegExp> = { older: /^\/lg\/runtime\/\d+\.js$/, newer: /^\/lg\/runtime\/dyn\/engine\.[^/]+\.js$/ };
const APPLE: Record<number, string> = {
  390: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  1280: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
};
/** The name alone doesn't make this browser an Apple one for the page: it also answers a style question as Safari does. */
const AS_APPLE = `(() => { const ask = CSS.supports.bind(CSS); CSS.supports = (...a) => /-webkit-touch-callout|-apple-system/.test(a.join(" ")) || ask(...a);
  Object.defineProperty(Navigator.prototype, "vendor", { get: () => "Apple Computer, Inc." }); })()`;

describe("T455.2 Continue before the script", () => {
  let rig: Rig, browser: Browser, made = 0;
  const slugs: Record<string, Promise<string>> = {};
  beforeAll(async () => { rig = await startRig(); browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] }); }, 120_000);
  afterAll(async () => { await browser?.close(); await rig?.stop(); }, 60_000);

  async function api(method: string, path: string, body?: unknown): Promise<Obj> {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, rig.bindings, ctx);
    await Promise.all(promises);
    const text = await res.text();
    if (!res.ok) throw new Error(`SET-UP ${method} ${path}: ${res.status} ${text.slice(0, 500)}`);
    return text ? JSON.parse(text) : {};
  }
  async function make(engine: Engine, next: Next) {
    const slug = `t455-w${++made}`;
    const question = (type: string, key: string, answer_type: string, required: boolean, label: string, more: Obj = {}) => ({ type, question_id: "q_" + key, question_key: key, internal_field: key, answer_type, required, props: { label }, ...more });
    const screen = (no: number, components: Obj[]) => api("POST", "/sections", { section_name: `${slug} ${no}`, activity: "quote_funnel", vertical: "life", status: "active", headline_text: "Page " + no, continue_mode: "button",
      content_json: { components: [...components, { type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } }] } });
    const one = await screen(1, [question("ZIPInputQuestion", "zip", "string", true, "Your ZIP")]);
    const two = await screen(2, [next === "text box" ? question("FreeTextQuestion", "two", "string", true, "Your town")
      : question("DropdownQuestion", "two", "enum", true, "Your view", { choices: [["Harbor view", "kestrel"], ["Meadow view", "bramble"]].map(([label, value]) => ({ label, value, analytics_id: value })) }),
    { type: "TextBlock", question_id: "t_two", props: { role: "body", text: "SCREEN 2" } }]);
    const q = await api("POST", "/quotes", { quote_name: slug, activity: "quote_funnel", verticals: ["life"] }), f = q.funnels[0];
    await api("PUT", "/variants/" + f.variants[0].public_id, { sections: [{ section_id: two.id, position: 0 }] });
    await api("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
    await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: [{ section_id: one.id }] });
    if (engine === "older") await markOlderEngine(rig.bindings.DB, f.public_id);
    await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug });
    return slug;
  }

  interface Way { engine: Engine; width: number; next?: Next; hold: number; typed?: string; presses: 0 | 1 | 2; apple?: boolean }
  /** One visit: the ZIP is typed and the cursor stays in its box, Continue is pressed; hold 0 is the ordinary visit. */
  async function visit(o: Way) {
    const next = o.next ?? "text box", slug = await (slugs[o.engine + next] ??= make(o.engine, next)), phone = o.width < 768;
    const ctx = await browser.newContext({ viewport: { width: o.width, height: phone ? 844 : 900 }, hasTouch: phone, isMobile: phone, ...(o.apple && { userAgent: APPLE[o.width] }) });
    try {
      const page = await ctx.newPage(), events: Obj[] = [], requests: string[] = [], errors: string[] = [];
      let last = Date.now(), asked = 0, open = () => {};
      const gate = new Promise<void>(done => { open = done; });
      page.setDefaultTimeout(8000);
      if (o.apple) await ctx.addInitScript(AS_APPLE);
      page.on("pageerror", e => errors.push(String(e)));
      page.on("request", r => {
        const path = new URL(r.url()).pathname;
        if (path !== "/lg/track") { requests.push(r.method() + " " + path); return; }
        last = Date.now();
        try { events.push(...JSON.parse(r.postData() ?? "{}").events); } catch { errors.push("a /lg/track nobody can read"); }
      });
      await page.route("**/lg/runtime/**", async route => {
        if (MAIN[o.engine].test(new URL(route.request().url()).pathname)) { asked++; if (o.hold) await gate; }
        await route.fallback();
      });
      const answer = await page.goto(`${rig.origin}/lg/${slug}`, { waitUntil: "commit" });
      if (answer?.status() !== 200) throw new Error("SET-UP: visitor page " + answer?.status());
      const box = page.locator(`[data-lg-field="zip"]:is(input), [data-lg-field="zip"] input`).first();
      await box.waitFor();
      await until("the main script's request", () => asked);
      if (!o.hold) { await until("the script's first word", () => events.some(e => e.event_type === "section_view")); }
      await sleep(400);
      const eye = await Eye.on(page, "Continue", phone);
      if (o.typed) { if (phone) await box.tap(); else await box.click(); await page.keyboard.type(o.typed, { delay: 25 }); }
      const from = Date.now();
      if (o.presses) await eye.press();
      if (o.presses === 2) { await sleep(1000); await eye.press(); }
      if (o.hold) {
        await sleep(Math.max(0, from + o.hold - Date.now()));
        if (events.length) throw new Error("SET-UP: the script ran though it is held");
      }
      const release = Date.now();
      open();
      const goesOn = !!o.typed && o.presses > 0;
      await came(async () => { const s = await eye.read(); return goesOn ? s.log.at(-1)!.words.includes("SCREEN 2") : o.presses ? s.log.some(f => f.t >= release - (o.hold ? 0 : 5000) && fresh(s, f).length) : events.length; }, 8000);
      const calm = Date.now();
      while (Date.now() - calm < 10_000 && (Date.now() - calm < 1500 || Date.now() - last < 1200)) await sleep(50);
      const seen = await eye.read();
      const stored = await page.evaluate(`(() => { const out = {}; for (const k of Object.keys(sessionStorage)) try { for (const [n, a] of Object.entries(JSON.parse(sessionStorage[k]).answers ?? {})) out[n] = a.value + " " + a.answer_source; } catch {} return out; })()`);
      const signs = () => page.evaluate(`[...document.querySelectorAll("[aria-busy=true],[data-loading=true]")].filter(e => e.checkVisibility()).length`) as Promise<number>;
      const result = { seen, release, from, stored, errors, look: await eye.look(), rest: await page.evaluate("window.__t455.rests.includes(window.__t455.look())") as boolean, picture: undefined as Buffer | undefined, requests: [...requests].sort(), left: await signs(), words: seen.log.at(-1)!.words,
        events: events.map(e => [e.event_type, e.internal_field, e.answer_value_normalized, e.answer_source ?? e.validation_error_type].filter(x => x !== undefined && x !== "").join(" ")).sort(), back: undefined as string | undefined };
      if (goesOn) {
        const back = page.locator("[data-lg-back]:visible").first();
        if (phone) await back.tap(); else await back.click();
        await came(async () => !(await eye.read()).log.at(-1)!.gone, 5000);
        await sleep(700);
        const f = (await eye.read()).log.at(-1)!;
        result.back = f.gone ? "screen 1 did not come" : f.on || await signs() ? "a sign on Continue" : "no sign";
      }
      // Screen 1 at rest: after Back, or with the hold sentence on it.
      if (o.presses) result.picture = await settled(page, phone);
      return result;
    } finally { await ctx.close(); }
  }
  type Result = Awaited<ReturnType<typeof visit>>;

  async function judge(c: Checks, what: string, held: Result, ordinary: Result, goesOn: boolean) {
    const seen = held.seen, sentence = goesOn ? [] : fresh(ordinary.seen, ordinary.seen.log.at(-1)), tap = seen.taps[0];
    if (!goesOn) c.say(`${what}: the ordinary visit's hold sentence`, "one", sentence, sentence.length === 1);
    if (tap === undefined) throw new Error("SET-UP: the press did not land on Continue");
    const done = seen.log.find(f => f.t >= held.release && (goesOn ? f.words.includes("SCREEN 2") : sentence.some(w => f.words.includes(w))));
    c.say(`${what}: carried out when the script runs`, goesOn ? "screen 2" : sentence, done ? `${done.t - held.release} ms after the script was let go` : held.words, !!done);
    stands(c, what, seen, tap, done?.t ?? held.release, [...sentence, "SCREEN 2"]);
    c.same(`${what}: Continue keeps its size and place under the sign`, seen.log[0]!.box, at(seen, held.release)!.box);
    const gone = goesOn || held.rest || held.look === ordinary.look;
    c.say(`${what}: then the sign goes`, "Continue as in the ordinary visit, no mark left", gone && !held.left ? "the same" : `${held.left} marks, ${held.look.slice(0, 160)} beside ${ordinary.look.slice(0, 160)}`, gone && !held.left);
    if (goesOn) c.same(`${what}: Back to screen 1`, "no sign", held.back);
    const differ = await pixels(browser, held.picture!, ordinary.picture!);
    c.say(`${what}: screen 1 at rest looks as in the ordinary visit`, "0 pixels differ", `${differ} pixels`, differ === 0);
    c.same(`${what}: words at the end as in the ordinary visit`, ordinary.words, held.words);
    c.same(`${what}: stored as in the ordinary visit`, ordinary.stored, held.stored);
    c.same(`${what}: events as in the ordinary visit`, ordinary.events, held.events);
    const rest = [...ordinary.requests], more = held.requests.filter(r => { const i = rest.indexOf(r); if (i >= 0) rest.splice(i, 1); return i < 0; });
    c.same(`${what}: requests more than in the ordinary visit`, [], more);
    c.same(`${what}: page errors`, [], held.errors);
  }

  for (const engine of ["older", "newer"] as const) for (const width of WIDTHS) {
    const all = { engine, width }, zip = { typed: "10001", presses: 1 } as const, none = { presses: 1 } as const;
    it(`T455.2-11 held 3 s ${engine} ${width}`, async () => {
      const c = new Checks("T455.2-11 " + engine, width);
      for (const next of ["text box", "list"] as const)
        await judge(c, `valid, cursor in the box, then a ${next}`, await visit({ ...all, ...zip, next, hold: 3000 }), await visit({ ...all, ...zip, next, hold: 0 }), true);
      await judge(c, "no answer", await visit({ ...all, ...none, hold: 3000 }), await visit({ ...all, ...none, hold: 0 }), false);
      const still = await visit({ ...all, typed: "10001", presses: 0, hold: 3000 });
      c.same("no press: no sign, no new words", [], [...new Set(still.seen.log.flatMap(f => [...(f.on ? ["a sign"] : []), ...fresh(still.seen, f)]))]);
      c.same("no press: nothing left or sent of a press", [], still.events.filter(e => /continue|validation/.test(e)));
      c.done();
    }, LIMIT);
    it(`T455.2-11 pressed twice, and an Apple browser ${engine} ${width}`, async () => {
      const c = new Checks("T455.2-11 " + engine, width), once = await visit({ ...all, ...zip, hold: 0 });
      await judge(c, "pressed twice", await visit({ ...all, ...zip, presses: 2, hold: 3000 }), once, true);
      await judge(c, "Apple browser, valid", await visit({ ...all, ...zip, apple: true, hold: 3000 }), await visit({ ...all, ...zip, apple: true, hold: 0 }), true);
      await judge(c, "Apple browser, no answer", await visit({ ...all, ...none, apple: true, hold: 3000 }), await visit({ ...all, ...none, apple: true, hold: 0 }), false);
      c.done();
    }, LIMIT);
    it(`T455.2-11 held 20 s ${engine} ${width}`, async () => {
      const c = new Checks("T455.2-11 " + engine, width);
      await judge(c, "valid, held 20 s", await visit({ ...all, ...zip, hold: 20_000 }), await visit({ ...all, ...zip, hold: 0 }), true);
      c.done();
    }, LIMIT);
  }
});
