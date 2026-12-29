import { it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import { API } from "./helpers/t39-stage";
import { editor, type Frame, type Page } from "./helpers/t41-stage";
import { phone, type Obj } from "./helpers/dyn-t226-page";
import { answers, gone, line, settle, stands } from "./helpers/dyn-t247-pieces";
import { OWN, pick, picked } from "./helpers/dyn-t333";
import { confirmAll, drawn, hear, timed, visitPage, WAIT } from "./helpers/dyn-t336-waits";
import { stablePaint } from "./helpers/dyn-t336";
import { both, ColourRow, screens, type Report } from "./helpers/dyn-t336-save";

const refused = "Not saved. Try again.", lost = "Save not confirmed. Try again.";
const sections = (r: ColourRow) => r.stored().components as Obj[];
const original = (r: ColourRow) => sections(r).find(c => c.question_id === r.f.q)!;
const messages = async (p: Page) => (await p.locator("#lg-section-error, [data-insp-save-status], [role=alert], [role=status], .form-success")
  .filter({ visible: true }).allInnerTexts()).filter(Boolean);

async function choice(r: ColourRow, log: Report, step: string) {
  await log.tryStep(step, "panel", async () => {
    log.check(step, "panel", OWN.own, await picked(r), undefined, "colour choice lost");
  });
}

function unchanged(r: ColourRow, log: Report, before: Obj) {
  const after = r.record();
  const same = isDeepStrictEqual(before, after);
  log.check("section unchanged", "store", "unchanged", same ? "unchanged" : { before, after }, same, "stored document changed");
}

function saved(r: ColourRow, log: Report, writes: () => number, step: string, total = 1) {
  const part = original(r);
  log.check(step + " writes", "store", total, writes());
  log.check(step + " " + r.key, "store", OWN.own, r.ink(part));
  log.check(step + " copies of colour on part", "store", 1, JSON.stringify(part).split(JSON.stringify(OWN.own)).length - 1);
}

// Keep the two drawings independent. On these pages the only parts of this type
// are the original and (after Duplicate) its copy, each with one unit or summary.
async function paint(r: ColourRow, log: Report, step: string, at: Page | Frame, where: string, count: number) {
  const targets = r.isNumber ? [".l2-unit-label"] : ["[data-l9-discount] [data-l9-amount]", "[data-l9-save]"];
  const read = (css: string) => at.locator(css).evaluateAll((nodes: any[]) => {
    const hosts = new Set();
    return nodes.filter(e => {
      const rect = e.getBoundingClientRect();
      return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && rect.width && rect.height && e.innerText.trim();
    }).map(e => {
      const host = e.closest(".l2-number, [data-l9-summary], [data-l9-preview-part=summary]");
      hosts.add(host);
      return { text: e.innerText.trim(), colour: e.ownerDocument.defaultView.getComputedStyle(e).color, part: hosts.size };
    });
  });
  const matches = (labels: Awaited<ReturnType<typeof read>>) =>
    labels.length === count && labels.every((e, i) => e.part === i + 1 && e.colour === OWN.drawn);
  const values = await stablePaint(at, log.id + " " + step + " " + where + " expected " + count + " in " + OWN.drawn,
    () => Promise.all(targets.map(read)), groups => groups.every(matches));
  for (const [index, css] of targets.entries()) {
    const drawn = values[index]!;
    log.check(step + " " + css, where, count + " drawn in " + OWN.drawn, drawn, matches(drawn),
      drawn.length ? "wrong number or colour of labels" : "nothing of it is drawn");
  }
}

async function canvas(r: ColourRow, log: Report, step: string, count = 1) {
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

async function visit(r: ColourRow, log: Report, step: string, count = 1, arm?: string) {
  const where = "visitor " + log.width;
  await log.tryStep(step, where, async () => {
    const p = await visitPage(r.w.s, r.f.slug, log.width);
    try {
      if (arm) log.check(step + " assigned version", where, arm, await p.locator("#lg-funnel-root").getAttribute("data-funnel-variant-id"));
      await paint(r, log, step, p, where, count);
    } finally { await p.context().close(); }
  });
}

async function firstSave(r: ColourRow, log: Report, writes: () => number, way: "lost" | "refused") {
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
  const still = await stands(line(p, words), 100);
  log.check("before retry", "panel", words, still || words, !still, "message disappeared");
}

const nextLabel = "Continue from another window";
const buttonLabel = (r: ColourRow) => sections(r).find(c => c.type === "ContinueButton")?.props.label;
async function changeButton(r: ColourRow, log: Report, writes: () => number) {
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
    saved(r, log, writes, "other window keeps colour", 2);
  } finally { await other.context().close(); }
}

async function retry(r: ColourRow, log: Report, writes: () => number, way: "lost" | "refused" | "merged") {
  // T366.1 After 2: the confirmed colour and the other button share a status.
  const expected = way === "merged" ? "Saved. Another window made changes." : "Saved.";
  await log.tryStep("retry", "panel", () => press(r, false, expected));
  const goneNow = await gone(line(r.p, way === "refused" ? refused : lost), WAIT);
  log.check("retry clears message", "panel", "gone", goneNow || "gone");
  if (way === "merged") {
    // The first Save stored the colour. Only the button label changed afterwards.
    await checkHead(r, log, "retry confirms both changes", expected);
    const label = (await r.frame()).locator(".lg-continue .lg-btn-label:visible");
    log.check("retry shows other window button", "canvas", nextLabel, await label.innerText());
  }
  log.check("all Save requests", "store", way === "refused" ? [422, 200] : [200],
    r.replies.asked.map(a => a.status), undefined, "missing or repeated Save");
  saved(r, log, writes, "after retry", way === "merged" ? 2 : 1);
}

// A shared screen may ask for Save for all before sending the section PATCH.
async function press(r: ColourRow, twice = false, expected = "Saved.") {
  const { p, replies } = r;
  const start = replies.asked.length;
  const all = p.locator("[data-insp-save-all]");
  const result = p.locator("#lg-section-error:visible").or(line(p, expected)).first();
  const previousError = await p.locator("#lg-section-error:visible").isVisible();
  if (twice) replies.way = "late";
  try {
    if (twice) await r.saveButton.dblclick({ delay: 25 });
    else await r.saveButton.click();
    const outcome = previousError ? line(p, expected).first() : result;
    await confirmAll(all, async () => replies.asked.length !== start || await outcome.isVisible());
    if (twice) {
      const end = Date.now() + WAIT;
      while (replies.asked.length === start && Date.now() < end) await p.waitForTimeout(50);
      await p.waitForTimeout(350);
    }
  } finally { if (twice) replies.release(); }
  // On retry the previous error may still be visible while this Save is being read.
  if (previousError) await p.waitForFunction(() => !(globalThis as any).t336Open);
  await result.waitFor({ timeout: WAIT }).catch(() => {});
  await p.waitForTimeout(600);
  await settle(p);
}

async function concurrent(r: ColourRow, log: Report) {
  const other = timed(await editor(r.w.s, log.width));
  const slug = r.isNumber ? "live-value-colour" : "summary-look";
  const want = r.isNumber ? "success" : "lines";
  const read = () => r.isNumber ? original(r).props.dyn.field_appearance.live_value_colour : original(r).props.summary_look.summary_look;
  const before = read();
  try {
    // Open the very same section without Row.start(), which would seed it again.
    const row = new ColourRow(r.w, r.part, { ...r.setting, slug }, r.f, other);
    row.body = r.body;
    row.replies = await answers(r.w.s, other, row.mine);
    await other.setViewportSize(r.p.viewportSize()!);
    await other.goto(r.f.edit);
    await row.open();
    if (r.isNumber) await pick(row, want);
    else if (await row.control.locator("select").count()) await row.control.locator("select").selectOption({ label: "Lines" });
    else {
      await row.control.getByText("Lines", { exact: true }).filter({ visible: true }).first().waitFor();
      await row.press("Lines");
    }
    await press(row);
    log.check("other window Save", "store", [200], row.replies.asked.map(x => x.status));
    log.check("other window changes " + slug, "store", want, read(), before !== want && read() === want, "other change missing");
  } finally { await other.context().close(); }
  await press(r);
  const words = [...await messages(r.p), ...r.p.asked];
  const status = r.replies.asked.map(a => a.status);
  const merged = r.ink(original(r)) === OWN.own && read() === want;
  const warned = words.some(s => /another window|changed elsewhere|conflict|newer version/i.test(s));
  log.check("first window Save", "panel", "both changes stored or explicit conflict", { status, words },
    merged || warned, "no merge and no conflict warning");
  log.check("preserve " + slug, "store", want, read());
  if (!merged) log.check("conflict leaves colour unsaved", "store", undefined, r.ink(original(r)));
  if (!await r.control.isVisible()) await r.open();
  await choice(r, log, merged ? "merged" : "conflict");
  await canvas(r, log, "my choice");
  if (merged) await visit(r, log, "merged");
}

async function leave(r: ColourRow, log: Report, writes: () => number) {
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
  await choice(r, log, "after staying");
  await canvas(r, log, "after staying");
}

async function copies(r: ColourRow, log: Report) {
  const { p, w, f } = r;
  const type = original(r).type;
  const checkParts = (step: string, parts: Obj[]) => {
    const rows = parts.filter(c => c.type === type);
    const ids = rows.map(c => c.question_id);
    log.check(step + " distinct identities", "store", "original and new part", ids,
      ids.length === 2 && ids.every(Boolean) && ids.includes(f.q) && new Set(ids).size === 2);
    log.check(step + " colours", "store", [OWN.own, OWN.own], rows.map(c => r.ink(c)));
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
for (const screen of screens) for (const [i, title] of cases.entries()) {
  const id = `T336-save-${screen}-${i + 1}`;
  it(id + " " + title, () => both(id, screen, async (r, log) => {
    const writes = r.countWrites();
    log.check("no starting colour", "store", undefined, r.ink(original(r)));
    await pick(r, OWN.own);
    await choice(r, log, "pick colour");
    if (title === "another window") return concurrent(r, log);
    if (title === "leave and stay") return leave(r, log, writes);
    const other = title === "lost" && r.isNumber;
    if (title === "refused" || title === "lost") {
      await firstSave(r, log, writes, title);
      if (other) await changeButton(r, log, writes);
      await retry(r, log, writes, other ? "merged" : title);
      if (other) log.check("retry keeps other window button", "store", nextLabel, buttonLabel(r));
    } else {
      const twice = title === "pressed twice";
      await log.tryStep(title, "panel", () => press(r, twice));
      log.check(twice ? "two rapid presses" : "Save before Duplicate", "store", [200], r.replies.asked.map(a => a.status));
      saved(r, log, writes, "Save");
    }
    await log.tryStep("reload saved choice", "panel", async () => {
      await r.reload();
      await choice(r, log, "after reload");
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
  }), 240_000);
}

const confirmation = (p: Page) => p.locator("[data-insp-save-status]:visible").filter({ hasText: /^Saved\.$/ });
const unsaved = (p: Page) => p.locator("[data-studio-topbar] [data-studio-dirty-indicator]:visible")
  .filter({ hasText: "Unsaved changes" }).locator(".studio-unsaved:visible");

async function checkHead(r: ColourRow, log: Report, step: string, expected = "Saved.") {
  const { p } = r;
  const fault = await stands(p.locator("[data-insp-save-status]:visible").and(line(p, expected)), WAIT);
  const errors = [...await messages(p), ...p.asked].filter(s => /changed in another window|try again/i.test(s));
  log.check(step, "panel", { status: expected, errors: [], dirty: false },
    { status: fault || expected, errors, dirty: !!await unsaved(p).count() });
}

function storedMedium(r: ColourRow, log: Report, step: string) {
  const part = original(r);
  const pairs = Object.values<Obj>(part.look ?? {}).filter(role => "place.above" in role || "place.below" in role)
    .map(role => [role["place.above"], role["place.below"]]);
  log.check(step + " Medium under look", "store", [["md", "md"]], pairs);
  log.check(step + " no raw spacing", "store", undefined, part.props.dyn.spacing?.space_above_below);
}

const scaleId = "T336-save-panel-7";
it(scaleId + " lost with a setting the server writes in its own form", () => both(scaleId, "panel", async (r, log) => {
  const writes = r.countWrites();
  log.check("no starting colour", "store", undefined, r.ink(original(r)));
  const start = await r.spacing();
  log.check("starting spacing", "panel", "different from Medium", start, !start.includes("Medium"));
  log.check("pick Medium", "panel", ["Medium"], await r.spacing(true));
  await r.open();
  await pick(r, OWN.own);
  await choice(r, log, "pick colour");
  await firstSave(r, log, writes, "lost");
  storedMedium(r, log, "before retry");
  const view = await r.w.s.send("GET", r.section + "?look_view=1");
  const shown = view.content_json.components.find((c: Obj) => c.question_id === r.f.q);
  log.check("Medium rebuilt from look", "store", "m", shown.props.dyn.spacing?.space_above_below);
  // A successful Save navigates. Keep evidence of even a brief conflict on the old page.
  await r.p.evaluate(`(()=>{
    const observer = new MutationObserver(() => {
      for (const el of document.querySelectorAll('#lg-section-error,[data-insp-save-status],[role=alert]')) {
        if (el.checkVisibility() && /Changed in another window/i.test(el.innerText))
          sessionStorage.setItem('t336-conflict',el.innerText);
      }
    });
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden']});
  })()`);
  const requests: string[] = [];
  const record = (request: { method(): string; url(): string }) => {
    const url = new URL(request.url());
    const method = request.method();
    if (url.pathname === API + r.section || r.mine(method, url.pathname)) {
      requests.push(method === "GET" && url.searchParams.get("look_view") === "1"
        ? "GET look_view=1" : method + " " + url.pathname + url.search);
    }
  };
  r.p.on("request", record);
  await retry(r, log, writes, "lost");
  r.p.off("request", record);
  log.check("retry reads section before sending", "store", ["GET look_view=1"], requests);
  await checkHead(r, log, "after retry");
  log.check("no conflict during retry", "panel", null, await r.p.evaluate("sessionStorage.getItem('t336-conflict')"));
  for (const step of ["after retry", "after reload"]) {
    if (step === "after reload") await r.reload();
    else await r.open();
    await choice(r, log, step);
    log.check(step + " Medium", "panel", ["Medium"], await r.spacing());
    storedMedium(r, log, step);
    if (step === "after reload") saved(r, log, writes, step);
  }
  await canvas(r, log, "after reload");
  await visit(r, log, "after reload");
  await r.open();
  await pick(r, "success");
  log.check("another colour", "panel", "success", await picked(r));
  await press(r);
  await checkHead(r, log, "another Save");
  log.check("another Save requests", "store", [200, 200], r.replies.asked.map(a => a.status));
  log.check("another Save writes", "store", 2, writes());
  log.check("another Save colour", "store", "success", r.ink(original(r)));
  storedMedium(r, log, "another Save");
  await r.open();
  log.check("another Save colour", "panel", "success", await picked(r));
}), 240_000);

const backId = "T336-save-panel-8";
it(backId + " lost, then taken back", () => both(backId, "panel", async (r, log) => {
  const { p } = r, writes = r.countWrites(), path = API + r.section;
  const old = await r.w.s.ask(path + "?look_view=1", { method: "GET" });
  const body = await old.text();
  log.check("opening read", "store", 200, old.status);
  log.check("no starting colour", "store", undefined, r.ink(original(r)));
  const list = r.control.locator("select").first();
  const opening = await list.inputValue();
  const checkDraft = async (step: string) => {
    if (!await r.control.isVisible()) await r.open();
    log.check(step, "panel", [opening, 1], [await list.inputValue(), await list.locator("option:checked[data-insp-absent]").count()]);
  };
  await checkDraft("opening colour");
  await pick(r, OWN.own);
  await choice(r, log, "pick colour");
  await firstSave(r, log, writes, "lost");
  await list.selectOption({ value: opening });
  await settle(p);
  await checkDraft("taken back");

  // Only the first confirmation read is stale. Later reads and the reload reach the real store.
  let stale = 0;
  await p.route(url => url.pathname === path && url.searchParams.get("look_view") === "1", async route => {
    if (route.request().method() !== "GET" || stale) return route.fallback();
    stale++;
    await route.fulfill({ status: old.status, headers: Object.fromEntries(old.headers), body });
  });
  for (let attempt = 1; attempt <= 2; attempt++) {
    const step = "retry " + attempt;
    await press(r);
    log.check(step + " old copy served", "store", 1, stale);
    if (await confirmation(p).count() || attempt === 2) break;
    await checkDraft(step + " keeps draft");
    log.check(step + " dirty", "panel", 1, await unsaved(p).count());
    const words = await messages(p);
    log.check(step, "panel", "Try again", words, words.some(s => /try again/i.test(s)) &&
      !words.some(s => /changed in another window|^Saved\.$/i.test(s)), "missing retry or misleading answer");
  }
  for (const step of ["after retry", "after reload"]) {
    if (step === "after reload") {
      await r.reload();
      const errors = [...await messages(p), ...p.asked].filter(s => /changed in another window|try again|save not confirmed/i.test(s));
      log.check(step, "panel", { errorLines: 0, errors: [], dirty: false },
        { errorLines: await p.locator("#lg-section-error:visible").count(), errors, dirty: !!await unsaved(p).count() });
    } else await checkHead(r, log, step);
    await checkDraft(step + " opening colour");
    const part = original(r);
    log.check(step + " opening colour", "store", undefined, r.ink(part));
    log.check(step + " copies of picked colour on part", "store", 0,
      JSON.stringify(part).split(JSON.stringify(OWN.own)).length - 1);
  }
}), 240_000);
