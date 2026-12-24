// S0, 23 Dec (REQUESTS, "TWO PAGES BY HAND", (c)): "Even out the lines" is one look value for every text, not a special case for
// the Headline. A Headline without it stays evened out, every other text without it breaks where the line is full.
// Red on e26bc152: the value does not exist; a Headline can't be told to break like the original.
import { chromium, type Locator, type Page } from "playwright";
import { describe, expect, it, onTestFinished } from "vitest";
import { applyProposal, lookSaveBuilder } from "../scripts/looks-copy/apply-proposal";
import admin from "../src/admin/router";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { lookCss } from "../src/public/leadgen/look/css";
import { LOOK_ROLES, lookKeyOffered } from "../src/public/leadgen/look/shape";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, env } from "./helpers/x06-a2-sqlite";

const KEY = "text.balance", LABEL = "Even out the lines";
const EDITOR = "https://editor.invalid", VISITOR = "https://visitor.example";
// Long enough for more than one line at both widths, with a short rest that evening out moves.
const LONG = "Which of these small everyday habits would you like to change first, before the summer comes round again and the days get longer?";
const TEXTS = {
  headline: { at: 0, selector: "h1.lg-headline", evenWithout: true },
  sub_line: { at: 1, selector: "p.lg-subheadline", evenWithout: false },
  body_text: { at: 2, selector: "p.lg-text-body", evenWithout: false },
} as const;
type Role = keyof typeof TEXTS;
const ROLES = Object.keys(TEXTS) as Role[];

describe("the look value", () => {
  it("is offered wherever a letter case is, under one name, as Yes or No", () => {
    const text = LOOK_ROLES.filter(role => lookKeyOffered(role, "text.case"));
    expect(text.length).toBeGreaterThan(10);
    expect(LOOK_ROLES.filter(role => lookKeyOffered(role, KEY))).toEqual(text);
    for (const role of ROLES) {
      expect(lookPanelRole(role).tabs.find(t => t.group === "text")!.keys.find(k => k.key === KEY), role)
        .toMatchObject({ label: LABEL, control: { kind: "toggle" } });
    }
  });

  it("writes one line only where it is stored, for the phone and for the desktop, and never touches whether a text may wrap", () => {
    const css = (look: Record<string, unknown>) => lookCss("#s", { headline: look } as never, { desktopMin: "768px" });
    expect(css({ [KEY]: true })).toContain("{text-wrap-style:balance!important}");
    expect(css({ [KEY]: false })).toContain("{text-wrap-style:auto!important}");
    expect(css({ [KEY]: true, [KEY + "@desktop"]: false })).toMatch(/text-wrap-style:balance!important.*@container.*text-wrap-style:auto!important/s);
    expect(css({ "text.size": 20 })).not.toContain("text-wrap");
  });
});

// S0, 23 Dec (answer to line 2687): "a stored Yes on a Text part copies with 'copy look' and undo takes it back".
describe("Copy look", () => {
  const content = (db: ReturnType<typeof seed>, id: string) =>
    (db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id) as { content_json: string }).content_json;
  it.each([true, false])("a Yes on a Text part is stored with the copy; when a later card is refused, the undo takes it back (refused: %s)", async refused => {
    const db = seed();
    onTestFinished(() => db.close());
    db.prepare("UPDATE leadgen_sections SET content_json = json_insert(content_json, '$.components[#]', json(?)) WHERE public_id = ?")
      .run(JSON.stringify({ id: "words", question_id: "words", type: "TextBlock", props: { text: LONG } }), SEC.a);
    const before = content(db, SEC.a), real = routerFetch(db);
    const fetch = (async (url: string, init?: RequestInit) => refused && init?.method === "PATCH" && String(url).includes(SEC.b)
      ? Response.json({ error: "Refused by this test" }, { status: 500 }) : real(url, init)) as typeof globalThis.fetch;
    const sent: { path: string; undo?: boolean; status: number }[] = [];
    const result = await applyProposal({ version: 1, funnel: FUNNEL, theme: {}, unmapped: [], parts: [
      { card: "c1", section: SEC.a, partType: "TextBlock", partIndex: 0, role: "body_text", key: KEY, value: true },
      { card: "c2", section: SEC.b, partType: "QuestionHeadline", partIndex: 0, role: "headline", key: "text.weight", value: 700 },
    ], counts: { rules: 0, exceptions: 2, themeKeys: 0, partKeys: 2, unmapped: 0 } },
    { funnelId: FUNNEL, admin: ADMIN, dryRun: false, build: lookSaveBuilder, fetch, log: line => { if ((line as any).method === "PATCH") sent.push(line as any); } });
    expect(result.ok).toBe(!refused);
    const words = JSON.parse(content(db, SEC.a)).components.at(-1);
    expect(sent.some(l => l.path.includes(SEC.a) && !l.undo && l.status === 200), "the Yes was written first").toBe(true);
    if (refused) expect(JSON.parse(content(db, SEC.a)), "as before the copy").toEqual(JSON.parse(before));
    else expect(words.look).toEqual({ body_text: { [KEY]: true } });
  });
});

/** The made-up funnel with a headline, a sub line and a text, on the newer engine and on a site of its own. */
async function world(looks: Partial<Record<Role, boolean>> = {}) {
  const db = seed();
  onTestFinished(() => db.close());
  const own = (role: Role) => looks[role] === undefined ? {} : { look: { [role]: { [KEY]: looks[role] } } };
  const components = [
    { id: "t0", question_id: "t0", type: "QuestionHeadline", props: { text: LONG }, ...own("headline") },
    { id: "t1", question_id: "t1", type: "Subheadline", props: { text: LONG }, ...own("sub_line") },
    { id: "t2", question_id: "t2", type: "TextBlock", props: { role: "body", text: LONG }, ...own("body_text") },
    { id: "next", question_id: "next", type: "ContinueButton", props: { label: "Continue" } },
  ];
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components }), SEC.a);
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
  db.prepare(`INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled)
    SELECT 'visitor', quote_id, 1 FROM leadgen_funnels WHERE public_id = ?`).run(FUNNEL);
  await markNewerEngine(db, FUNNEL);
  const { kv, store } = makeKvStub();
  Object.assign(kv, { async list({ prefix = "" } = {}) {
    return { keys: [...store.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })), list_complete: true, cursor: "" };
  } });
  const bindings = { ...env(db), CACHE: kv };
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  /** Every request is answered here, so nothing leaves this machine. */
  const open = async (width: number, url: string): Promise<Page> => {
    const page = await browser.newPage({ viewport: { width, height: 1000 }, serviceWorkers: "block" });
    page.setDefaultTimeout(10_000);
    await page.route("**/*", async route => {
      const req = route.request(), at = new URL(req.url()), visitor = at.origin === VISITOR;
      if (visitor ? at.pathname !== "/lg" && !at.pathname.startsWith("/lg/runtime/") : at.origin !== EDITOR) return route.abort();
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const res = visitor
        ? await leadgenPublicRouter.request(at.href, { headers: { Cookie: "ko_sid=test" } }, { ...bindings, EDGE_INNER: "1" }, ctx)
        : await admin.request(at.pathname + at.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined }, bindings, ctx);
      await Promise.all(promises);
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    });
    expect((await page.goto(url))?.status()).toBe(200);
    return page;
  };
  const visit = async (width: number) => {
    const page = await open(width, VISITOR + "/lg");
    await page.locator('#lg-funnel-root[data-lg-ready="1"] h1.lg-headline').first().waitFor({ state: "visible" });
    return page;
  };
  const stored = () => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string }).content_json).components;
  return { open, visit, stored };
}

/** The lines as they are drawn, and the same element told to break each way: what the browser itself would do. */
const lines = (text: Locator) => text.first().evaluate(node => {
  const el = node as any, doc = el.ownerDocument;
  const read = (of: any): string[] => {
    const out: { top: number; text: string }[] = [], walk = doc.createTreeWalker(of, 4);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) for (const word of t.data.matchAll(/\S+/g)) {
      const range = doc.createRange();
      range.setStart(t, word.index); range.setEnd(t, word.index + word[0].length);
      const top = Math.round(range.getBoundingClientRect().top), last = out.at(-1);
      if (last && Math.abs(last.top - top) < 4) last.text += " " + word[0]; else out.push({ top, text: word[0] });
    }
    return out.map(l => l.text);
  };
  const told = (how: string) => {
    const was = el.getAttribute("style");
    el.style.setProperty("text-wrap", how, "important");
    const seen = read(el);
    if (was === null) el.removeAttribute("style"); else el.setAttribute("style", was);
    return seen;
  };
  // At some widths the last line is full and both ways break alike: then the sentence loses its last words until they differ.
  const words = doc.createTreeWalker(el, 4).nextNode();
  while (String(told("balance")) === String(told("wrap")) && /\S+\s+\S+\s+\S+/.test(words.data)) words.data = words.data.replace(/\s+\S+\s*$/, "");
  return { drawn: read(el), even: told("balance"), full: told("wrap") };
});

describe.each([390, 1280])("on the visitor page at %i", width => {
  it.each([undefined, true, false])("each text breaks as it is told (stored: %s)", async value => {
    const w = await world(value === undefined ? {} : { headline: value, sub_line: value, body_text: value });
    const page = await w.visit(width);
    for (const role of ROLES) {
      const { drawn, even, full } = await lines(page.locator(TEXTS[role].selector));
      expect(even, `${role}: the two ways differ here, or this case proves nothing`).not.toEqual(full);
      expect.soft(drawn, role).toEqual(value ?? TEXTS[role].evenWithout ? even : full);
    }
  }, 60_000);
});

it.each([390, 1280])("in the editor at %i: No on a Headline is saved, drawn on the canvas and on the visitor page; Not set takes it out again", async width => {
  const w = await world();
  const page = await w.open(width, `${EDITOR}/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`);
  const pick = async () => {
    await page.locator('[data-outline-path="components[0]"]:visible [data-outline-row="part"]').click();
    await page.locator('[data-insp-entry="part-headline"] [data-insp-tab-btn="Style"]').click();
    const toggle = panel.locator('[data-look-tab-toggle="text"]');
    if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  };
  const panel = page.locator('[data-studio-module="different-here"]');
  const row = panel.locator(`[data-look-key="${KEY}"]`), choice = row.locator("select").first();
  const save = async () => {
    await panel.locator("[data-look-save]").click();
    await panel.locator("[data-look-status]").filter({ hasText: /^Saved/ }).waitFor({ state: "visible" });
  };
  await pick();
  expect(await row.innerText()).toContain(LABEL);
  await choice.selectOption({ label: "No" });
  await save();
  expect(w.stored()[0].look).toEqual({ headline: { [KEY]: false } });
  await page.reload();
  await pick();
  expect(await choice.locator("option:checked").innerText()).toBe("No");
  const canvas = await lines(page.frameLocator("#lg-studio-canvas-frame").locator("h1.lg-headline").first());
  expect(canvas.drawn, "the canvas").toEqual(canvas.full);
  const seen = await lines((await w.visit(width)).locator(TEXTS.headline.selector));
  expect(seen.drawn, "the visitor page").toEqual(seen.full);

  await choice.selectOption({ index: 0 });
  await save();
  expect(w.stored()[0].look?.headline?.[KEY]).toBeUndefined();
  const back = await lines((await w.visit(width)).locator(TEXTS.headline.selector));
  expect(back.drawn, "as before").toEqual(back.even);
}, 90_000);
