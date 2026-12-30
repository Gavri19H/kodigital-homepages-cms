import type { Page } from "playwright";
import { expect, it } from "vitest";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { API, EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { openParents } from "./helpers/part-style";
import { openPlace } from "./helpers/quote-tabs";

type Kit = Awaited<ReturnType<typeof openKit>>;
const bar = { type: "ProgressBar", question_id: "q_progress", props: { mode: "percent", percent: 40 } };

async function seed(kit: Kit) {
  const { send, database } = kit;
  const section = (name: string, id: string, extra: Obj[]) => send("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button",
    content_json: { components: [
      { type: "QuestionHeadline", question_id: id + "_title", bind: "section_headline" },
      { type: "TextBlock", question_id: id + "_line", props: { role: "body", text: "A line of text" } },
      ...extra, { type: "ContinueButton", question_id: id + "_go", props: { label: "Continue" } },
    ] },
  });
  const welcome = await section("Welcome", "q_w", []), next = await section("Next", "q_n", [bar]);
  const quote = await send("POST", "/quotes", { quote_name: "Shore", funnel_name: "Bay",
    activity: "quote_funnel", verticals: ["life"], status: "active" });
  const q = quote.public_id, f = quote.funnels[0], funnel = f.public_id;
  await markOlderEngine(database as Parameters<typeof markOlderEngine>[0], funnel);
  const shared = `/quotes/${q}/shared-page`;
  await send((await send("GET", shared)).shared_page ? "PUT" : "POST", shared,
    { name: "Welcome", sections: [{ section_id: welcome.id, position: 0 }] });
  await send("PUT", `/variants/${f.variants[0].public_id}`, { pages: [
    { name: "Next", slots: [{ kind: "fixed", section_id: next.public_id }] },
  ] });
  const frame = `/funnels/${funnel}/frame`, sectionPath = `/sections/${next.public_id}`;
  await send("PUT", frame, { frame_config_json: { version: 1, template: "centered",
    section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false },
    progress: { style: "bar" }, header: { enabled: true, tagline_source: "own", tagline: "Old" },
  } });
  const theme = database.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(funnel);
  expect(JSON.parse(theme.theme_json ?? "{}").engine).toBeUndefined();
  const initial = kit.stored(next.public_id);
  expect(initial).toContainEqual(expect.objectContaining(bar));
  database.exec(`
    CREATE TEMP TABLE edits (kind TEXT, value TEXT);
    CREATE TEMP TRIGGER layout AFTER UPDATE OF frame_config_json ON leadgen_funnels
      BEGIN INSERT INTO edits VALUES ('frame', NEW.frame_config_json); END;
    CREATE TEMP TRIGGER screen AFTER UPDATE OF content_json ON leadgen_sections
      BEGIN INSERT INTO edits VALUES ('section', NEW.content_json); END;
  `);
  return { frame, sectionPath, initial, q, funnel };
}

type Side = "A" | "B";
type Call = {
  side: Side; method: string; path: string; body: string | null; version?: string;
  entered?: number; status?: number; reply?: string; answering?: number; done?: number;
};
const ok = (r: Call) => !!r.status && r.status >= 200 && r.status < 300;
const until = async (label: string, condition: () => boolean | Promise<boolean>) =>
  expect.poll(condition, { message: label, timeout: 8000, interval: 40 }).toBe(true);

async function run(kit: Kit, row: number) {
  const { frame, sectionPath, initial, q, funnel } = await seed(kit);
  const a = await kit.open(1280, 1000), b = await a.context().newPage();
  b.setDefaultTimeout(10_000);
  const calls: Call[] = [], errors: string[] = [], messages: Record<Side, string[]> = { A: [], B: [] };
  const layouts = (side: Side) => calls.filter(c => c.side === side && c.path === frame && c.method !== "GET");
  // The editor also POSTs /sections/preview while painting the canvas.
  const sections = () => calls.filter(c => c.method !== "GET" && (c.path === sectionPath ||
    c.path === "/sections" || c.path === sectionPath + "/duplicate" || /^\/sections\/lgs_[^/]+$/.test(c.path)));
  const edits = () => kit.database.prepare("SELECT kind, value FROM edits ORDER BY rowid").all()
    .map((r: Obj) => ({ kind: r.kind, value: JSON.parse(r.value) })) as { kind: string; value: Obj }[];
  const aURL = `${EDITOR}/admin/leadgen/quotes/${q}/edit?funnel=${funnel}`;
  const bURL = `${EDITOR}/admin/leadgen${sectionPath}/edit?quote_id=${q}`;
  let release!: () => void, serial = 0, cut = false;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const hold = [1, 2, 5, 8].includes(row);
  async function watch(page: Page, side: Side) {
    page.removeAllListeners("dialog");
    page.on("dialog", async d => {
      messages[side].push(d.message());
      if (side === "B" && d.type() === "confirm" && /\bBay\b/.test(d.message())) await d.accept();
      else await d.dismiss();
    });
    page.on("pageerror", e => errors.push(e.message));
    await page.route(EDITOR + "/**", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.pathname.includes("double-count-check") ||
          (!url.pathname.startsWith(API + "/") && !url.pathname.startsWith("/admin/leadgen/"))) return route.fallback();
      const path = url.pathname.startsWith(API + "/") ? url.pathname.slice(API.length) : url.pathname;
      const call: Call = { side, method: req.method(), path, body: req.postData(), version: req.headers()["if-match"] };
      calls.push(call);
      const moving = side === "B" && call.path === frame && call.method !== "GET";
      if (moving && hold) await gate;
      call.entered = ++serial;
      const res = await kit.ask(url.pathname + url.search, { method: call.method, headers: req.headers(), body: call.body });
      call.status = res.status;
      let body = Buffer.from(await res.arrayBuffer());
      if (moving && row === 7 && !cut) {
        // Keep the real success status and only the first half of its JSON.
        cut = true;
        body = body.subarray(0, Math.floor(body.length / 2));
      }
      call.reply = body.toString();
      const headers = Object.fromEntries(res.headers);
      delete headers["content-length"];
      // Chromium can dispatch the PATCH before Playwright acknowledges fulfill.
      call.answering = ++serial;
      await route.fulfill({ status: res.status, headers, body });
      call.done = ++serial;
    });
  }
  const moveError = b.locator("#lg-section-error");
  async function finishMove() {
    await until("B finished Move or reported a refusal", async () => {
      const attempts = layouts("B");
      if (!attempts.length || !attempts.every(c => c.done)) return false;
      const changes = sections();
      return changes.length ? changes.every(c => !!c.done) : moveError.isVisible();
    });
  }

  // Always read independently of both editors' local drafts. The triggers
  // also catch a stale value briefly written and subsequently overwritten.
  async function check(tagline: string, style: string, kept: boolean) {
    const layout = (await kit.send("GET", frame)).frame_config;
    expect(layout.header).toMatchObject({ enabled: true, tagline });
    expect(layout.header.tagline_source).not.toBe("site");
    expect(layout.progress.style).toBe(style);
    const history = edits();
    const frames = history.filter(e => e.kind === "frame").map(e => e.value);
    if (frames.length) {
      expect(frames.at(-1)?.header.tagline).toBe(tagline);
      expect(frames.at(-1)?.progress.style).toBe(style);
    }
    for (const config of frames) {
      if (row === 3 || row === 4) expect(config.progress.style).toBe("percent");
      else if (row === 8) expect(config).toMatchObject({ header: { tagline: "Old" }, progress: { style: "dots" } });
      else expect(config.header.tagline).toBe("New");
    }
    const parts = (await kit.send("GET", sectionPath)).content_json.components;
    const identity = ({ type, question_id }: Obj) => ({ type, question_id });
    expect(parts.map(identity)).toEqual(initial.filter(p => kept || p.type !== bar.type).map(identity));
    if (kept) {
      expect(parts).toEqual(initial);
      expect(sections()).toHaveLength(0);
      expect(history.filter(e => e.kind === "section")).toHaveLength(0);
    } else {
      const save = layouts("B").find(ok);
      expect(save?.done).toBeTruthy();
      expect(sections().some(c => c.side === "B" && c.path === sectionPath && ok(c))).toBe(true);
      for (const c of sections()) expect(c.entered).toBeGreaterThan(save!.answering!);
      const first = history.findIndex(e => e.kind === "section");
      expect(first).toBeGreaterThan(0);
      expect(history[first - 1]!.value.progress.style).toBe("percent");
    }
  }
  const logo = (p: Page) => p.locator('[data-tplbox-panel="logo"]');
  const tagline = (p: Page) => logo(p).locator('[data-frame-key="header.tagline"]');
  // T127 seats the inspector's Style list in Layout.
  const style = (p: Page) => p.locator('[data-progress-place] [data-insp-control="theme-progress/style/style"] select[data-progress-list]');
  const styles = { bar: "Thin bar", dots: "Dots", percent: "Percent" };
  const tag = tagline(a);
  async function openLayout(p: Page, progress: keyof typeof styles) {
    await openPlace(p, "templates");
    await p.locator('[data-template-view="layout"]').click();
    await p.locator('[data-tplbox-pick="progress"]').click();
    await style(p).waitFor();
    expect(await style(p).inputValue()).toBe(styles[progress]);
    await p.locator('[data-tplbox-pick="logo"]').click();
    expect(await logo(p).locator('[data-frame-key="header.enabled"]').isChecked()).toBe(true);
    await openParents(tagline(p)); // T127 puts the tagline under Extras.
    expect(await logo(p).locator('[data-header-toggle="header.tagline"]').isChecked()).toBe(true);
    await tagline(p).waitFor();
  }
  // Reopen both pages in a third tab, leaving A's unsaved input alone.
  async function finalState(text: string, progress: keyof typeof styles, kept: boolean) {
    await check(text, progress, kept);
    const fresh = await a.context().newPage();
    fresh.setDefaultTimeout(10_000);
    await fresh.goto(aURL);
    await openLayout(fresh, progress);
    expect(await tagline(fresh).inputValue()).toBe(text);
    await fresh.goto(bURL);
    const canvas = fresh.frameLocator("#lg-studio-canvas-frame");
    await canvas.locator('[data-question-id="q_n_line"]').first().waitFor();
    // The canvas stands in the funnel's frame and draws the funnel's own bar too; the section's bar is the one that moves.
    const own = canvas.locator('[data-component-type="ProgressBar"]:not([data-question-id="frame_progress"])');
    expect(await own.evaluateAll(l => l.map(e => e.getAttribute("data-question-id")))).toEqual(kept ? ["q_progress"] : []);
    await check(text, progress, kept);
  }
  const move = b.locator('[data-insp-root] [data-frame-move="q_progress"]');
  const confirmations = () => messages.B.filter(m => /\bBay\b/.test(m));
  async function startMove() {
    const n = confirmations().length;
    await move.click();
    const question = b.getByRole("dialog", { name: /Move to the page frame of .*\bBay\b/ });
    await question.waitFor();
    messages.B.push(await question.innerText());
    await question.getByRole("button", { name: "Move there", exact: true }).click();
    await until("B confirmed Bay", () => confirmations().length === n + 1);
  }
  async function saveA() {
    const n = layouts("A").length;
    const save = a.locator("#lg-variant-save");
    await save.click();
    await until("A got its layout reply and finished Save", async () => !!layouts("A")[n]?.done && await save.isEnabled());
    return layouts("A").at(-1)!;
  }
  async function refusal(side: Side, failure = false) {
    // T118 gives Move one refusal line, including stale writes. Verify the
    // conflict itself on the failed layout request as well as the visible copy.
    if (side === "B" && !failure) expect(layouts("B").map(c => c.status)).toContain(412);
    const words = side === "B" ? /^Not moved\. Try again\.$/
      : failure ? /fail|could not|couldn.t|not saved|try again|error/i
      : /conflict|changed|changes were made|another (tab|window|editor)|someone else|out of date|newer|stale/i;
    const notice = side === "A" ? a.locator("#lg-quote-error") : moveError;
    await until(side + " clearly reports the problem", async () =>
      await notice.isVisible() && words.test(await notice.innerText()));
  }
  try {
    await watch(a, "A"); await watch(b, "B");
    await Promise.all([a.goto(aURL), b.goto(bURL)]);
    await until("usage of Next", () => calls.some(c => c.side === "B" && c.path === sectionPath + "/usage" && ok(c) && !!c.done));
    await b.waitForLoadState("networkidle");
    // T230 places the move action on the selected Progress part.
    await b.locator('[data-outline-qid="q_progress"] [data-outline-row]').first().click();
    await move.waitFor();
    await openLayout(a, "bar");
    expect(await tag.inputValue()).toBe("Old");
    if (row === 8) {
      await a.locator('[data-tplbox-pick="progress"]').click();
      await style(a).selectOption({ label: styles.dots });
      expect(await style(a).inputValue()).toBe(styles.dots);
    } else {
      await tag.fill("New");
      await tag.press("Tab");
    }
    expect(layouts("A")).toHaveLength(0);
    await check("Old", "bar", true);
    if (row === 3 || row === 4) {
      await startMove();
      await until("B saved Next", () => sections().some(c => !!c.done));
      await finishMove();
      await check("Old", "percent", false);
      await saveA();
      if ((await kit.send("GET", frame)).frame_config.header.tagline === "Old") {
        await refusal("A");
        await check("Old", "percent", false);
        expect(await tag.isEditable()).toBe(true);
        expect(await tag.inputValue()).toBe("New");
        if (row === 3) return await finalState("Old", "percent", false);
        expect(ok(await saveA())).toBe(true);
      }
      return await finalState("New", "percent", false);
    }
    if (hold) {
      await startMove();
      await until("held B layout write", () => layouts("B").length > 0);
      if (row === 5) {
        await b.waitForTimeout(200);
        await startMove();
        await until("second held Move", () => layouts("B").length >= 2);
      }
      expect(layouts("B").every(c => !c.entered)).toBe(true);
    }
    const saved = await saveA();
    expect(ok(saved)).toBe(true);
    await check(row === 8 ? "Old" : "New", row === 8 ? "dots" : "bar", true);
    release();
    if (!hold) await startMove();
    await until("B layout reply", () => !!layouts("B")[0]?.done);
    await finishMove();
    for (const c of layouts("B")) expect(c.entered).toBeGreaterThan(saved.done!);
    if (row === 7) {
      expect(cut && ok(layouts("B")[0]!)).toBe(true);
      await refusal("B", true);
      return await finalState("New", "percent", true);
    }
    if (row === 8 || (hold && !sections().length)) {
      const text = row === 8 ? "Old" : "New", progress = row === 8 ? "dots" : "bar";
      await check(text, progress, true);
      await refusal("B");
      if (row !== 2) return await finalState(text, progress, true);
      await startMove();
      await until("retry saved Next", () => sections().some(c => !!c.done));
      await finishMove();
    }
    await finalState("New", "percent", false);
  } catch (e) {
    const requests = calls.map(c => [c.side, c.method, c.path, c.entered, c.status, c.done]);
    const saves = [...layouts("A"), ...layouts("B"), ...sections()].map(c =>
      ({ side: c.side, version: c.version, body: c.body, reply: c.reply?.slice(0, 250) }));
    console.error(JSON.stringify({ row, errors, messages, requests, saves, edits: edits() }));
    throw e;
  } finally { release(); }
}

it.each([
  [1, "A saves while B's Move is in flight"],
  [2, "B can retry a refused Move"],
  [3, "A saves after B has finished moving"],
  [4, "A can retry a refused Save"],
  [5, "two confirmations with the layout writes held"],
  [6, "B starts after A saves"],
  [7, "half of B's successful layout reply is lost"],
  [8, "A changes the same style to Dots"],
] as const)("T78.1.%i %s", async (row, _scenario) => {
  const kit = await openKit({ seedOffers: false });
  try { await run(kit, row); }
  finally { await kit.close(); kit.database.close(); }
}, 60_000);
