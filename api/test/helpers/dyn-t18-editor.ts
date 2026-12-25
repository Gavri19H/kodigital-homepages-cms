// T18 set-up: the real admin router over an in-memory database (the T02 kit), one section in two live funnels, and a
// person's hands and eyes in the section editor. Every write of the page passes `gate`, where it can be held or refused.
// Nothing here waits a fixed time: each wait hangs on a named event, and `within` only says which one never came.
import type { Page, Route } from "playwright";
import { API, EDITOR, openKit, type Obj } from "./t02-nothing-lost";
import { addSite } from "./x06-a2-sqlite";

export type Which = "head" | "sub";
type Step = "making" | "storing";
type Gate = { step: Step; came: Promise<{ since: number }>; arrive(): void; open: Promise<void>; letGo(): void; count(): number };
type Kit = Awaited<ReturnType<typeof openKit>>;
export type World = Awaited<ReturnType<typeof startEditor>>;
export type Editor = Awaited<ReturnType<World["open"]>>;

const LIMIT = 60_000; // a wait that takes longer has failed; it never makes a good run slower
const PICTURES = process.env.HOME + "/looks-mission/runs/t18/";
const later = () => { let done!: () => void; const promise = new Promise<void>(r => { done = r; }); return { promise, done }; };
const within = <T>(what: string, work: Promise<T>, ms = LIMIT): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("never came: " + what)), ms); })]).finally(() => clearTimeout(timer));
};
const text = (id: string, words: string): Obj => ({ type: "TextBlock", question_id: id, props: { role: "body", text: words } });
const go = (id: string): Obj => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
const WORKING = /\b(making|copying|creating|working|preparing|saving|storing|opening|loading|wait|moment)\b/i;
// "Not saved yet. Save this for every funnel?" is the live question, not a word about the refused copy: a bare "not" counts beside "copy" only.
const FAILED = /n[’']t\b|cannot|could not|fail|error|wrong|try again|refused|\bnot\b.*\bcop(y|ied)\b|\bcop(y|ied)\b.*\bnot\b/i;
const FRAME = "3";

export async function startEditor() {
  const kit: Kit = await openKit();
  const db = kit.database;
  const all = (sql: string, ...values: unknown[]) => db.prepare(sql).all(...values) as Obj[];
  const tables = all("SELECT name FROM sqlite_master WHERE type='table'").map(t => String(t.name));
  const columns = new Map(tables.map(t => [t, all(`PRAGMA table_info("${t}")`).map(c => String(c.name))]));
  const DROP = new Set(["updated_at"]);
  const plain = (row: Obj) => Object.fromEntries(Object.entries(row).filter(([k]) => !DROP.has(k)));

  /** Every row of a funnel: its own, its versions', and whatever hangs on either. */
  function funnelRows(publicId: string): Obj {
    const out: Obj = { leadgen_funnels: all("SELECT * FROM leadgen_funnels WHERE public_id = ?", publicId).map(plain) };
    const id = out.leadgen_funnels[0].id, versions = all("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ?", id);
    out.leadgen_funnel_variants = versions.map(plain);
    for (const [table, names] of columns) {
      if (table === "leadgen_funnel_variants") continue;
      const rows = [...(names.includes("funnel_id") ? all(`SELECT * FROM "${table}" WHERE funnel_id = ?`, id) : []),
        ...(names.includes("variant_id") ? versions.flatMap(v => all(`SELECT * FROM "${table}" WHERE variant_id = ?`, v.id)) : [])];
      if (rows.length) out[table] = rows.map(plain);
    }
    return out;
  }
  const words = (row: Obj) => ({ head: row.headline_text as string,
    sub: JSON.parse(row.content_json).components.find((c: Obj) => c.question_id === "q_text")?.props.text as string });

  let made = 0;
  async function open(name: string, { width = 1280, otherQuote = false, address = "" } = {}) {
    made++;
    const names = { a: `Harbour${made}`, b: `Meadow${made}` };
    const section = async (section_name: string, headline_text: string) => (await kit.send("POST", "/sections", { section_name, headline_text,
      activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button",
      content_json: { components: [{ type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, text("q_text", "The words at first"), go("q_next")] } })).public_id as string;
    const original = await section(`Shared ${made}`, "The headline at first");
    const quote = await kit.send("POST", "/quotes", { quote_name: `Boats ${made}`, funnel_name: names.a, activity: "quote_funnel", verticals: ["life"], status: "active" });
    // `otherQuote`: funnel B stands in a quote of its own.
    const quoteB = otherQuote ? await kit.send("POST", "/quotes", { quote_name: `Barns ${made}`, funnel_name: names.b, activity: "quote_funnel", verticals: ["life"], status: "active" }) : quote;
    const funnels = [quote.funnels[0], otherQuote ? quoteB.funnels[0] : await kit.send("POST", `/quotes/${quote.public_id}/funnels`, { funnel_name: names.b })] as Obj[];
    const starts: string[] = [], ends: string[] = [];
    for (const [i, f] of funnels.entries()) {
      const start = await section(`Start ${made}.${i}`, "Start"), end = await section(`End ${made}.${i}`, "End"); // the first page of a funnel has no Back
      starts.push(start); ends.push(end);
      await kit.send("PUT", `/variants/${f.variants[0].public_id}`, { pages: [start, original, end].map((section_id, n) => ({ name: `Page ${n + 1}`, slots: [{ kind: "fixed", section_id }] })) });
      await kit.send("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
      const { token } = await kit.send("GET", `/dyn/looks-move/${f.public_id}/compare`);
      await kit.send("POST", `/dyn/looks-move/${f.public_id}`, { token });
    }
    // What the quote already holds about the original's screen: funnel B shows it, so all of this is funnel B's too.
    const mine = (list: string[]) => otherQuote ? list.slice(0, 1) : list, last = mine(ends).at(-1);
    await kit.send("PUT", `/dyn/l12/flow?quote_id=${quote.public_id}`, { v: 1, screens: [
      { section: original, counter_number: 2, logo_align: "left", report_name: "Roof", ...(address && { address }) }, { section: last!, back: original, report_name: "End of B" }] });
    await kit.send("PUT", `/dyn/l6/progress?quote=${quote.id}`, { sections: { hide_unmapped: false, hide_on: [last!],
      segments: [{ label: "Begin", screens: mine(starts) }, { label: "Roof", screens: [original] }, { label: "End", screens: mine(ends) }] } });
    kit.live({ id: quote.public_id });
    if (otherQuote) { // a site carries one quote
      addSite(db as never, `second${made}`, "Second", "finance");
      db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, ?, 1)").run(`second${made}`, quoteB.id);
    }
    const usage = await kit.send("GET", `/sections/${original}/usage`);
    if (usage.live_funnels !== 2) throw new Error("set-up: not two live funnels: " + JSON.stringify(usage).slice(0, 400));
    const newest = Number(all("SELECT MAX(id) AS n FROM leadgen_sections")[0]!.n);

    // The quote's settings are stored by section, one record per area. Funnel B shows the original section, so every entry that
    // names it is funnel B's too. Only what belongs to the copy itself is left out: its own entries and its place in a list.
    const settings = (copyId?: string, of = quote.public_id): Obj => {
      const without = (v: any): any => Array.isArray(v) ? v.filter(x => !copyId || x !== copyId && x?.section !== copyId).map(without)
        : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, without(x)])) : v;
      return Object.fromEntries(all("SELECT s.area, s.json FROM leadgen_dyn_quote_settings s JOIN leadgen_quotes q ON q.id = s.quote_id WHERE q.public_id = ?", of)
        .map(s => [s.area, without(JSON.parse(s.json))]));
    };
    const stored = async () => {
      const row = all("SELECT * FROM leadgen_sections WHERE public_id = ?", original)[0]!, copy = (await copies())[0];
      const copyScreen: Obj | null = copy ? (settings().flow?.screens ?? []).find((s: Obj) => s.section === copy.id) ?? null : null;
      return { original: plain(row), originalHead: words(row).head, funnelB: funnelRows(funnels[1]!.public_id), settings: settings(copy?.id),
        copyScreen, frameA: String(copyScreen?.counter_number ?? "") };
    };
    /** Funnel A, its quote's settings and the original, nothing left out: for a copy that is made for a funnel of another quote. */
    const sideOfA = () => ({ original: plain(all("SELECT * FROM leadgen_sections WHERE public_id = ?", original)[0]!), funnelA: funnelRows(funnels[0]!.public_id), settings: settings() });
    const settingsOfB = () => settings(undefined, quoteB.public_id);
    const copies = async () => all("SELECT * FROM leadgen_sections WHERE id > ? ORDER BY id", newest).map(row => ({ id: row.public_id as string, ...words(row) }));

    // ---- the page and its writes
    const page: Page = await kit.open(width, 1000);
    page.setDefaultTimeout(LIMIT);
    page.removeAllListeners("dialog");
    const asked: string[] = [], gone = later(), question = later(), gates: Gate[] = [];
    let leaving: "stay" | "leave" = "leave", chosen = false, running = 0, begun = 0, moved = 0, makings = 0, before: string[] = [];
    let refuse: { answered: () => void } | null = null;
    page.on("dialog", d => {
      asked.push(d.type());
      (d.type() === "beforeunload" && leaving === "stay" ? d.dismiss() : d.accept()).catch(() => {});
      question.done();
    });
    page.on("framenavigated", f => { if (f === page.mainFrame()) moved++; if (chosen && f === page.mainFrame() && !f.url().includes(original)) gone.done(); });
    const writes = (method: string, path: string) => method !== "GET" && !/preview|check-save|double-count|\/plan\b|validate/.test(path);
    await page.route("**/*", async (route: Route) => {
      const r = route.request(), path = new URL(r.url()).pathname;
      if (!path.startsWith(API) || !writes(r.method(), path)) return route.fallback();
      const step: Step | null = !chosen ? null : r.method() === "POST" && /\/duplicate$/.test(path) ? "making" : "storing";
      running++; begun++;
      try {
        if (step === "making") {
          makings++;
          if (refuse) {
            const mine = refuse;
            refuse = null;
            await route.fulfill({ status: 500, contentType: "text/plain", body: "Internal Server Error" }); // as the worker answers when it breaks
            return mine.answered();
          }
        }
        const mine = step ? gates.findIndex(g => g.step === step) : -1;
        const gate = mine < 0 ? null : gates.splice(mine, 1)[0]!;
        if (gate) { gate.arrive(); await gate.open; }
        const res = await kit.ask(path + new URL(r.url()).search, { method: r.method(), headers: r.headers(), body: r.postData() });
        const body = Buffer.from(await res.arrayBuffer());
        // A version that makes the copy and stores the text in one request has no second one: its answer is held instead.
        const one = step === "making" ? gates.findIndex(g => g.step === "storing") : -1;
        if (one >= 0 && (await copies()).some(c => c.head !== "The headline at first")) {
          const late = gates.splice(one, 1)[0]!;
          late.arrive();
          await late.open;
        }
        await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {}); // the page may be gone
      } finally { running--; }
    });

    /** The words that stand on the screen now, outside the fields; what lies under something else or is clipped away doesn't count.
     *  A page that takes no input may be `inert`: a person still sees it, elementFromPoint doesn't. It is lifted for the reading only. */
    const seen = (): Promise<string[]> => page.evaluate(() => {
      const off = [...(globalThis as any).document.querySelectorAll("[inert]")];
      for (const e of off) e.inert = false;
      try { return [...(globalThis as any).document.querySelectorAll("body *")]
      .filter((e: any) => !/^(SCRIPT|STYLE|TEMPLATE|OPTION|TEXTAREA|SELECT|INPUT)$/.test(e.tagName) && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
      .filter((e: any) => {
        const own = [...e.childNodes].find((n: any) => n.nodeType === 3 && n.data.trim());
        if (!own) return false;
        const range = e.ownerDocument.createRange();
        range.selectNodeContents(own);
        const b = range.getClientRects()[0], top = b && e.ownerDocument.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return !!top && (e === top || e.contains(top) || (globalThis as any).getComputedStyle(top).display === "contents");
      })
      .map((e: any) => [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" ").replace(/\s+/g, " ").trim()).filter(Boolean); } finally { for (const e of off) e.inert = true; }
    });
    const fresh = async (like: RegExp) => (await seen()).filter(w => !before.includes(w) && like.test(w) && w !== "Internal Server Error").join(" | ");

    const css: Record<Which, string> = { head: "#lg-section-headline", sub: '[data-insp-entry="part-text"] textarea' };
    const field = (w: Which) => page.locator(css[w]).locator("visible=true").first();
    const counter = () => page.locator('[aria-label="Counter number"]').locator("visible=true").first();
    const saveButton = () => page.locator("#lg-section-save");
    /** Presses until what the press opens is there: a press can come before the editor listens. */
    async function reach(what: string, press: () => Promise<unknown>, there: () => Promise<boolean>) {
      const end = Date.now() + LIMIT;
      while (!await there()) {
        if (Date.now() > end) throw new Error("never came: " + what);
        await press();
        await page.evaluate(() => new Promise(r => (globalThis as any).requestAnimationFrame(() => (globalThis as any).requestAnimationFrame(r)))).catch(() => {}); // the page may just be loading again
      }
    }
    async function show(w: Which) {
      if (await field(w).isVisible()) return;
      if (w === "head") return reach("the headline's field", () => page.locator("[data-outline-current-section]").click(), () => field(w).isVisible());
      const content = page.locator('[data-insp-tab-btn="Content"]').locator("visible=true").first();
      await reach("the text's field", async () => {
        await page.locator("[data-outline-row=part]").filter({ hasText: /^\W*Text/ }).first().click();
        if (await content.isVisible() && await content.getAttribute("aria-selected") !== "true") await content.click();
      }, () => field(w).isVisible());
    }
    const place: Partial<Record<Which, { x: number; y: number }>> = {};
    async function middle(w: Which) {
      const box = await field(w).isVisible() ? await field(w).boundingBox() : null;
      if (box) place[w] = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      return place[w];
    }
    const covered = (w: Which) => field(w).evaluate((el: any) => { const b = el.getBoundingClientRect(); return el.ownerDocument.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) !== el; });
    const holdsFocus = (w: Which) => field(w).evaluate((el: any) => el.ownerDocument.activeElement === el);
    const ready = async () => {
      await page.locator("[data-outline-row=part]").first().waitFor();
      await page.locator("[data-insp-root]").first().waitFor({ state: "attached" });
    };
    async function quiet() {
      const end = Date.now() + LIMIT;
      for (let calm = 0; calm < 3;) {
        await page.evaluate(() => new Promise(r => (globalThis as any).requestIdleCallback(r))).catch(() => {});
        calm = running ? 0 : calm + 1;
        if (Date.now() > end) throw new Error("never came: the end of the page's writes");
      }
    }

    await page.goto(`${EDITOR}/admin/leadgen/sections/${original}/edit?quote_id=${quote.public_id}&funnel=${funnels[0]!.public_id}`);
    await ready();
    await page.locator("[data-insp-edit-copy]").waitFor();
    await show("sub");
    const start = await stored();

    return {
      page, names, sideOfA, settingsOfB, before: start, frameChosen: FRAME, stored, copies, quiet,
      questions: () => [...asked],
      answerLeaving(how: "stay" | "leave") { leaving = how; },
      async write(w: Which, value: string) {
        await show(w);
        // The open yellow box lies over the fields; its own Cancel puts it away, as a person would.
        const cancel = page.locator("[data-insp-save-cancel]");
        if (await covered(w) && await cancel.isVisible()) await cancel.click();
        await field(w).click();
        await page.keyboard.press("ControlOrMeta+A");
        await page.keyboard.type(value);
      },
      async shown(w: Which) { await show(w); return field(w).inputValue(); },
      /** The mouse and the keyboard only, whatever state the page is in: one press on the text's row in Layers when its field
       *  is not open, one in the field, then the keys. Gives what the field holds then, null when a person can't get to it. */
      async typeInto(w: Which, value: string) {
        if (!await field(w).isVisible()) {
          const row = w === "head" ? page.locator("[data-outline-current-section]").first() : page.locator("[data-outline-row=part]").filter({ hasText: /^\W*Text/ }).first();
          const at = await row.isVisible() ? await row.boundingBox() : null;
          if (at) await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
        }
        const at = await middle(w);
        if (at) await page.mouse.click(at.x, at.y);
        // Where something lies over the field the mouse can't get there; the Tab key can, unless the field itself is off.
        if (await field(w).isVisible() && !await holdsFocus(w)) await field(w).evaluate((el: any) => el.focus());
        await page.keyboard.press("End");
        await page.keyboard.type(value, { delay: 15 });
        return await field(w).isVisible() ? field(w).inputValue() : null;
      },
      keys: (value: string) => page.keyboard.type(value, { delay: 15 }),
      async changeFrame(value = FRAME) {
        const back = page.frameLocator("#lg-studio-canvas-frame").locator("[data-lg-back]").first();
        await reach("this page's frame settings", () => back.click(), () => counter().isVisible());
        await counter().click();
        await page.keyboard.press("ControlOrMeta+A");
        await page.keyboard.type(value);
        await page.keyboard.press("Tab");
      },
      /** Screen settings, "Include in progress": takes this screen out of its progress step. */
      async changeProgress() {
        const back = page.frameLocator("#lg-studio-canvas-frame").locator("[data-lg-back]").first();
        await reach("this page's frame settings", () => back.click(), () => counter().isVisible());
        const box = page.getByLabel("Include in progress").locator("visible=true").first();
        await box.waitFor();
        await box.scrollIntoViewIfNeeded();
        await box.click({ force: true });
      },
      waiting: () => page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.changes().map((c: any) => c.label).join(", ")) as Promise<string>,
      /** What the page says after Save about something that was not stored; it may take a moment. */
      async saysNotStored() {
        const end = Date.now() + 15_000;
        for (;;) {
          const said = (await seen().catch(() => [])).filter(w => /\bnot (stored|saved|kept|be (stored|saved|kept))|n[’']t (stored|saved|be (stored|saved))|could not|couldn[’']t/i.test(w)).join(" | ");
          if (said || Date.now() > end) return said;
          await page.evaluate(() => new Promise(r => (globalThis as any).requestAnimationFrame(r))).catch(() => {});
        }
      },
      async tryToLeave() {
        leaving = "stay";
        chosen = true;
        await page.evaluate(() => { (globalThis as any).setTimeout(() => { (globalThis as any).location.href = "/admin/leadgen/sections"; }); });
        await within("a question or the next page", Promise.race([question.promise, gone.promise]));
        return [...asked];
      },
      hold(step: Step) {
        const came = later(), open = later();
        let since = 0;
        const gate: Gate = { step, came: came.promise.then(() => ({ since })), arrive() { since = Date.now(); came.done(); }, open: open.promise, letGo: open.done, count: () => makings };
        gate.came = within(`the request: ${step} the copy`, gate.came);
        gate.came.catch(() => {});
        gates.push(gate);
        return gate;
      },
      refuseOnce(_: "making") {
        const answered = later();
        refuse = { answered: answered.done };
        return { answered: within("the refused request", answered.promise) };
      },
      async chooseA(how: { twice?: boolean; other?: boolean } = {}) {
        await middle("head"); await middle("sub");
        const copy = page.locator("[data-insp-edit-copy]");
        if (!await copy.isVisible()) throw new Error("'Edit a copy' is not on the page");
        await copy.click();
        const a = page.locator("[data-insp-copy-variants] button").filter({ hasText: how.other ? names.b : names.a });
        await a.waitFor();
        await a.scrollIntoViewIfNeeded();
        before = await seen();
        chosen = true;
        await page.evaluate(() => { const g = globalThis as any; g.__presses = []; g.addEventListener("pointerdown", (e: any) => g.__presses.push(e.timeStamp), true); });
        const box = (await a.boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
        await page.mouse.click(x, y);
        if (!how.twice) return 0;
        await page.mouse.click(x, y);
        const [one, two] = await page.evaluate(() => (globalThis as any).__presses as number[]);
        return two! - one!;
      },
      saysWorking: () => fresh(WORKING),
      async saysRefused() {
        const end = Date.now() + 15_000; // how long a page may take to say it, on a slow machine too
        for (;;) {
          const said = await fresh(FAILED);
          if (said || Date.now() > end) return said;
          await page.evaluate(() => new Promise(r => (globalThis as any).requestAnimationFrame(r)));
        }
      },
      askedOrGone: () => within("the browser's question or the copy", Promise.race([question.promise, gone.promise])),
      async copyOpened() {
        await within("the copy's own page", gone.promise);
        const [copy] = await copies();
        await page.waitForURL(u => u.pathname.includes(copy!.id));
        await ready();
      },
      async reload() { await page.reload(); await ready(); },
      /** Presses Save, reads the live question, says yes, and waits for the page's own word that it is saved. */
      async save() {
        const ask = page.locator("[data-insp-save-all]").locator("visible=true"), status = page.locator("[data-insp-save-status]"), error = page.locator("#lg-section-error");
        const sentBefore = begun, movedBefore = moved;
        // An older "Saved." may still stand there: only one that follows a write of this press counts.
        const said = async () => await error.isVisible() || !await ask.isVisible() && /\bnot (stored|saved)|could not|n[’']t/i.test(await status.innerText()) || begun > sentBefore && !running && (moved > movedBefore || /^saved/i.test((await status.innerText()).trim()));
        await saveButton().click();
        await reach("the live question or the end of the save", () => Promise.resolve(), async () => await ask.isVisible() || await said().catch(() => false));
        if (!await ask.isVisible()) return "";
        await page.screenshot({ path: `${PICTURES}${name}-question.png` });
        const question = (await Promise.all([status, page.locator("[data-insp-live-notice]")].map(async l => await l.isVisible() ? l.innerText() : ""))).join(" ");
        console.log(name, "asks:", question.replace(/\s+/g, " "), "| on the screen:", (await seen()).filter(w => /save|funnel/i.test(w)).join(" / "));
        await ask.click();
        await reach("the word that it is saved", () => Promise.resolve(), async () => said().catch(() => false));
        await quiet();
        return question;
      },
      picture: (what: string) => page.screenshot({ path: `${PICTURES}${what}.png` }).then(() => undefined),
      async close() { for (const g of gates) g.letGo(); await page.context().close(); },
    };
  }
  return { open, stop: () => kit.close() };
}
