import { exactWait } from "./helpers/page-ready";
import { it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import { API } from "./helpers/t39-stage";
import { editor, type Frame, type Page } from "./helpers/t41-stage";
import { phone, type Obj } from "./helpers/dyn-t226-page";
import { answers, dot, gone, line, settle, stands } from "./helpers/dyn-t247-pieces";
import { confirmAll, drawn, hear, timed, visitPage, WAIT } from "./helpers/dyn-t336-waits";
import { both, fields, SizeRow, sizes, type Report } from "./helpers/dyn-t362-save";

const conflict = "Changed in another window. Copy your change, reload, then save again.";
const refused = "Not saved. Try again.", lost = "Save not confirmed. Try again.";
const sections = (r: SizeRow) => r.stored().components as Obj[];
const original = (r: SizeRow) => sections(r).find(c => c.question_id === r.f.q)!;
const messages = async (p: Page) => (await p.locator("#lg-section-error, [data-insp-save-status], [role=alert], [role=status], .form-success")
  .filter({ visible: true }).allInnerTexts()).filter(Boolean);

async function choice(r: SizeRow, log: Report, step: string) {
  await log.tryStep(step, "panel", async () => {
    for (const [i, slug] of fields.entries()) {
      const box = await r.number(slug).reveal();
      log.check(step + " " + slug, "panel", String(sizes[i]), await box.inputValue(), undefined, "typed size lost");
    }
  });
}

function unchanged(r: SizeRow, log: Report, before: Obj) {
  const after = r.record();
  const same = isDeepStrictEqual(before, after);
  log.check("section unchanged", "store", "unchanged", same ? "unchanged" : { before, after }, same, "stored document changed");
}

function saved(r: SizeRow, log: Report, writes: () => number, step: string, total = 1) {
  const part = original(r);
  log.check(step + " writes", "store", total, writes());
  storedOnce(r, log, step, part);
}

function storedOnce(r: SizeRow, log: Report, step: string, part: Obj) {
  log.check(step + " card and picture widths", "store", sizes, r.widths(part));
  for (const px of sizes) {
    let copies = 0;
    JSON.stringify(part, (_, value) => {
      if (value === px || value === String(px)) copies++;
      return value;
    });
    log.check(step + " copies of " + px + " on part", "store", 1, copies);
  }
}

// The two answers must each carry a picture, including on the duplicate.
async function paint(r: SizeRow, log: Report, step: string, at: Page | Frame, where: string, count: number) {
  const read = () => at.locator(".lg-card-grid[data-question-id]:visible").evaluateAll((grids: any[]) => grids.map(grid =>
    [...grid.querySelectorAll(":scope > button[data-lg-choice]")].map(card => {
      const width = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        e.getBoundingClientRect().height ? e.getBoundingClientRect().width : 0;
      return [width(card), ...[...card.querySelectorAll(":scope > .lg-card-img, :scope > [data-l2-media=picture] img")].map(width)];
    })));
  const wanted = Array.from({ length: count }, () => [sizes, sizes]);
  const end = Date.now() + WAIT;
  let seen = await read();
  while (!isDeepStrictEqual(seen, wanted) && Date.now() < end) {
    await r.p.waitForTimeout(100);
    seen = await read();
  }
  log.check(step + " every card and picture", where, wanted, seen);
  const until = Date.now() + (where.startsWith("canvas") ? 2000 : 150);
  do {
    await r.p.waitForTimeout(100);
    seen = await read();
  } while (isDeepStrictEqual(seen, wanted) && Date.now() < until);
  log.check(step + " settled widths", where, wanted, seen);
}

async function canvas(r: SizeRow, log: Report, step: string, count = 1) {
  const where = "canvas " + log.width;
  await log.tryStep(step, where, async () => {
    const desktop = log.width === 1280;
    await r.p.locator(`[data-canvas-switch="${desktop ? "desktop" : "mobile"}"]`).first().evaluate((e: any) => e.click());
    await r.p.waitForFunction(({ phone, desktop, q }) => {
      const win = (globalThis as any).document.querySelector(phone)?.contentWindow;
      return win && (win.innerWidth >= 900) === desktop &&
        !!win.document.querySelector(`[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`);
    }, { phone, desktop, q: r.f.q });
    await drawn(r.p);
    await paint(r, log, step, await r.frame(), where, count);
  });
}

async function visit(r: SizeRow, log: Report, step: string, count = 1, arm?: string) {
  const where = "visitor " + log.width;
  await log.tryStep(step, where, async () => {
    const p = await visitPage(r.w.s, r.f.slug, log.width);
    try {
      if (arm) log.check(step + " assigned version", where, arm, await p.locator("#lg-funnel-root").getAttribute("data-funnel-variant-id"));
      await paint(r, log, step, p, where, count);
    } finally { await p.context().close(); }
  });
}

async function firstSave(r: SizeRow, log: Report, writes: () => number, way: "lost" | "refused") {
  const before = r.record(), words = way === "lost" ? lost : refused;
  const { p, replies } = r;
  replies.way = way;
  await log.tryStep("first Save", "panel", async () => {
    const fault = await hear(r, line(p, words));
    log.check("first Save stays", "panel", words, fault || words, !fault, "missing or fleeting message");
  });
  log.check("first Save " + way, "store", [way === "lost" ? 200 : 422], replies.asked.map(a => a.status));
  await choice(r, log, "after " + way);
  if (way === "refused") {
    const leaked = [(await p.locator("body").innerText()), ...p.asked].filter(t => /x{5}/.test(t));
    log.check("server detail hidden", "panel", [], leaked);
    unchanged(r, log, before);
    log.check("no writes", "store", 0, writes());
  } else saved(r, log, writes, "before retry");
  log.check("still dirty", "panel", "", await dot(p, true));
  const still = await stands(line(p, words), 100);
  log.check("before retry", "panel", words, still || words, !still, "message disappeared");
}

const nextLabel = "Continue from another window";
const buttonLabel = (r: SizeRow) => sections(r).find(c => c.type === "ContinueButton")?.props.label;
async function changeButton(r: SizeRow, log: Report, writes: () => number) {
  const other = timed(await editor(r.w.s, log.width));
  try {
    await other.goto(r.f.edit);
    const status = await other.evaluate(async ({ path, label }) => {
      const response = await fetch(path);
      const { content_json } = await response.json() as Obj;
      const button = content_json.components.find((c: Obj) => c.type === "ContinueButton");
      button.props.label = label;
      return (await fetch(path, { method: "PATCH", headers: { "Content-Type": "application/json",
        "If-Match": response.headers.get("etag")! }, body: JSON.stringify({ content_json }) })).status;
    }, { path: API + r.section, label: nextLabel });
    log.check("other window Save", "store", 200, status);
    log.check("other window button", "store", nextLabel, buttonLabel(r));
    saved(r, log, writes, "other window keeps sizes", 2);
  } finally { await other.context().close(); }
}

async function retry(r: SizeRow, log: Report, writes: () => number, way: "lost" | "refused" | "conflict") {
  await log.tryStep("retry", "panel", () => press(r, false, way));
  const goneNow = await gone(line(r.p, way === "refused" ? refused : lost), WAIT);
  log.check("retry clears message", "panel", "gone", goneNow || "gone");
  if (way === "conflict") {
    await choice(r, log, "after conflicting retry");
    log.check("retry conflict", "panel", [conflict],
      await r.p.locator("#lg-section-error:visible").allInnerTexts());
    log.check("retry shows no other Save result", "panel", [],
      await r.p.getByText("Save not confirmed").or(line(r.p, "Saved.")).filter({ visible: true }).allInnerTexts());
  }
  const expected = { lost: [200], refused: [422, 200], conflict: [200, 412] };
  log.check("all Save requests", "store", expected[way],
    r.replies.asked.map(a => a.status), undefined, "missing or repeated Save");
  saved(r, log, writes, "after retry", way === "conflict" ? 2 : 1);
}

// A shared screen may ask for Save for all before sending the section PATCH.
async function press(r: SizeRow, twice = false, retry?: "lost" | "refused" | "conflict") {
  const { p, replies } = r;
  const start = replies.asked.length;
  const result = retry === "conflict" ? line(p, conflict) : retry ? confirmation(p)
    : p.locator("#lg-section-error:visible").or(confirmation(p)).first();
  if (twice) replies.way = "late";
  let heard = false;
  const answer = p.waitForResponse(res => {
    const url = new URL(res.url()), method = res.request().method();
    return r.mine(method, url.pathname) || retry === "lost" && method === "GET" &&
      url.pathname === API + r.section && url.searchParams.get("look_view") === "1";
  }).then(res => { heard = true; return res; });
  const send = async () => {
    try {
      if (twice) await r.saveButton.dblclick({ delay: 25 });
      else await r.saveButton.click();
      await confirmAll(p.locator("[data-insp-save-all]"), async () => heard || replies.asked.length !== start);
      if (twice) {
        const end = Date.now() + WAIT;
        while (replies.asked.length === start && Date.now() < end) await exactWait(p, 50);
        if (replies.asked[start]?.way !== "late") throw new Error("no Save held after double press");
        await exactWait(p, 350);
        if (!await r.saveButton.isDisabled()) throw new Error("Save still enabled with an answer held");
      }
    } finally { if (twice) replies.release(); }
  };
  const [res] = await Promise.all([answer, send()]);
  await res.finished();
  const fault = await stands(result, WAIT);
  if (fault) throw new Error(fault);
}

async function concurrent(r: SizeRow, log: Report, writes: () => number) {
  const other = timed(await editor(r.w.s, log.width));
  const slug = "exact-tile-height", want = 89;
  const read = () => original(r).props.dyn.answer_media?.tile_height;
  const before = read();
  try {
    // Open the very same section without Row.start(), which would seed it again.
    const row = new SizeRow(r.w, r.part, { ...r.setting, slug }, r.f, other);
    row.body = r.body;
    row.replies = await answers(r.w.s, other, row.mine);
    await other.setViewportSize(r.p.viewportSize()!);
    await other.goto(r.f.edit);
    await row.open();
    await row.type(slug, want);
    log.check("other window dirty", "panel", "", await dot(other, true));
    await press(row);
    log.check("other window Save", "store", [200], row.replies.asked.map(x => x.status));
    log.check("other window changes " + slug, "store", want, read(), before !== want && read() === want, "other change missing");
  } finally { await other.context().close(); }
  await press(r);
  const words = [...await messages(r.p), ...r.p.asked];
  const status = r.replies.asked.map(a => a.status);
  const merged = isDeepStrictEqual(r.widths(original(r)), sizes) && read() === want;
  const guarded = !!r.replies.asked[0]?.match;
  log.check("first window Save", "panel", guarded ? "both stored or explicit conflict" : "both stored",
    { status, words }, merged || guarded && words.includes(conflict), "other edit lost or no conflict warning");
  log.check("first window reply", "store", [merged || !guarded ? 200 : 412], status);
  if (merged) saved(r, log, writes, "merged", 2);
  else if (guarded) {
    log.check("conflict no extra write", "store", 1, writes());
    log.check("conflict keeps dirty mark", "panel", "", await dot(r.p, true));
  }
  log.check("preserve " + slug, "store", want, read());
  if (guarded && !merged) log.check("conflict leaves sizes unsaved", "store", [undefined, undefined], r.widths(original(r)));
  if (!await r.control.isVisible()) await r.open();
  await choice(r, log, merged ? "merged" : "after concurrent edit");
  await canvas(r, log, "my choice");
  if (merged) await visit(r, log, "merged");
}

async function leave(r: SizeRow, log: Report, writes: () => number) {
  const { p } = r, url = p.url(), asked: string[] = [];
  // A real gesture gives the page the user activation required for beforeunload.
  await p.keyboard.press("Tab");
  p.removeAllListeners("dialog");
  p.on("dialog", d => { asked.push(d.type()); void d.dismiss().catch(() => {}); });
  const before = r.record();
  const navigation = await p.goto("about:blank", { timeout: 5000 }).then(() => "left", () => "stayed");
  log.check("ask before leaving", "panel", ["beforeunload"], asked);
  log.check("cancel leaving", "panel", "stayed", navigation, navigation === "stayed" && p.url() === url, "page left");
  log.check("no Save", "store", [0, 0], [r.replies.asked.length, writes()]);
  unchanged(r, log, before);
  log.check("still dirty after staying", "panel", "", await dot(p, true));
  await choice(r, log, "after staying");
  await canvas(r, log, "after staying");
}

async function copies(r: SizeRow, log: Report) {
  const { p, w, f } = r;
  const type = original(r).type;
  const checkParts = (step: string, parts: Obj[]) => {
    const rows = parts.filter(c => c.type === type);
    const ids = rows.map(c => c.question_id);
    log.check(step + " distinct identities", "store", "original and new part", ids,
      ids.length === 2 && ids.every(Boolean) && ids.includes(f.q) && new Set(ids).size === 2);
    for (const c of rows) storedOnce(r, log, step + " " + c.question_id, c);
  };
  await log.tryStep("Duplicate", "panel", async () => {
    const row = await r.outlineRow();
    const part = p.locator(`[data-outline-qid="${f.q}"]`);
    const menu = part.locator('summary[aria-label="Part actions"]');
    if (!await menu.isVisible()) await row.click();
    // A scroll outside Part actions closes it. Finish the trip up from the phone before opening it.
    await menu.scrollIntoViewIfNeeded();
    await settle(p);
    const duplicate = part.locator('[data-outline-act="duplicate"]');
    await menu.click();
    await settle(p);
    if (!await duplicate.isVisible()) await menu.click();
    await duplicate.click();
    await settle(p);
    const n = r.replies.asked.length;
    await press(r);
    log.check("Save Duplicate", "store", [200], r.replies.asked.slice(n).map(a => a.status));
  });
  checkParts("Duplicate", sections(r));
  await canvas(r, log, "Duplicate", 2);
  await visit(r, log, "Duplicate", 2);

  // The fork copies slots, which can still point at shared sections. Follow B's
  // own first slot. Give B all new traffic and verify the visitor actually got B.
  const source = (w.s.db.prepare(`SELECT v.public_id FROM leadgen_funnel_variants v
    JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.public_id=? AND v.status='active'`).get(f.funnel) as Obj).public_id;
  const b = await w.s.send("POST", "/variants/" + source + "/fork", { arm: { start: true, share_bp: 10000 } });
  log.check("A/B fork", "store", "new version of " + source, b.public_id, !!b.public_id && b.public_id !== source);
  const row = w.s.db.prepare(`SELECT s.content_json FROM leadgen_funnel_variants v
    JOIN leadgen_funnel_variant_sections vs ON vs.variant_id=v.id JOIN leadgen_sections s ON s.id=vs.section_id
    WHERE v.public_id=? ORDER BY vs.position LIMIT 1`).get(b.public_id) as Obj | undefined;
  checkParts("A/B version", row ? JSON.parse(row.content_json).components : []);
  await visit(r, log, "A/B version", 2, b.public_id);
}

const cases = ["refused", "lost", "another window", "pressed twice", "leave and stay", "Duplicate and A/B"] as const;
for (const [i, title] of cases.entries()) {
  const id = `T362-save-panel-${i + 1}`;
  it(id + " " + title, async () => {
    const run = (variant: string) => both(id, async (r, log) => {
      const other = variant === "intervening edit";
      if (variant === "plain text" || variant === "empty body") {
        r.replies = await answers(r.w.s, r.p, r.mine,
          () => new Response(variant === "plain text" ? "x".repeat(200) : null, { status: 422 }));
      }
      const writes = r.countWrites();
      log.check("no starting widths", "store", [undefined, undefined], r.widths(original(r)));
      for (const [j, slug] of fields.entries()) await r.type(slug, sizes[j]!);
      await choice(r, log, "type sizes");
      log.check("typed sizes dirty", "panel", "", await dot(r.p, true));
      if (title === "another window") return concurrent(r, log, writes);
      if (title === "leave and stay") return leave(r, log, writes);
      if (title === "refused" || title === "lost") {
        await firstSave(r, log, writes, title);
        if (title === "refused" && variant !== "ordinary") return;
        if (other && r.replies.asked[0]?.match) await changeButton(r, log, writes);
        else if (other) return;
        await retry(r, log, writes, other ? "conflict" : title);
        if (other) log.check("retry keeps other window button", "store", nextLabel, buttonLabel(r));
      } else {
        const twice = title === "pressed twice";
        await log.tryStep(title, "panel", () => press(r, twice));
        log.check(twice ? "two rapid presses" : "Save before Duplicate", "store", [200], r.replies.asked.map(a => a.status));
        saved(r, log, writes, "Save");
      }
      if (!other) await checkHead(r, log, "confirmed Save");
      await log.tryStep("reload saved sizes", "panel", async () => {
        await r.reload();
        await choice(r, log, "after reload");
        if (!other) saved(r, log, writes, "after reload");
        if (other) {
          saved(r, log, writes, "after reload", 2);
          log.check("reload keeps other window button", "store", nextLabel, buttonLabel(r));
          log.check("after reload", "panel", { errors: [], dirty: false },
            { errors: await r.p.locator("#lg-section-error:visible").allInnerTexts(), dirty: !!await unsaved(r.p).count() });
          const label = (await r.frame()).locator(".lg-continue .lg-btn-label:visible");
          log.check("reload shows other window button", "canvas", nextLabel, await label.innerText());
        }
      });
      await canvas(r, log, "after Save");
      await visit(r, log, "after Save");
      if (title === "Duplicate and A/B") await copies(r, log);
    }, variant);
    const failures: string[] = [];
    const variants = title === "lost" ? ["intervening edit"] : title === "refused" ? ["plain text", "empty body"] : [];
    for (const variant of ["ordinary", ...variants]) {
      try { await run(variant); }
      catch (error) { failures.push(String(error)); }
    }
    if (failures.length) throw new Error(failures.join("\n"));
  }, 300_000);
}

const confirmation = (p: Page) => p.locator("[data-insp-save-status]:visible").filter({ hasText: /^Saved\.$/ });
const unsaved = (p: Page) => p.locator("[data-studio-topbar] [data-studio-dirty-indicator]:visible")
  .filter({ hasText: "Unsaved changes" }).locator(".studio-unsaved:visible");

async function checkHead(r: SizeRow, log: Report, step: string) {
  const { p } = r;
  const fault = await stands(confirmation(p), WAIT);
  log.check(step + " dirty mark gone", "panel", "", await dot(p, false));
  const errors = [...await messages(p), ...p.asked].filter(s => /changed in another window|try again/i.test(s));
  log.check(step, "panel", { status: "Saved.", errors: [], dirty: false },
    { status: fault || "Saved.", errors, dirty: !!await unsaved(p).count() });
}
