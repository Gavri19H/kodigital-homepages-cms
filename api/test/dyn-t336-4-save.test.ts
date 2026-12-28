import { it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import { editor, visitor, type Frame, type Page } from "./helpers/t41-stage";
import { phone, type Obj } from "./helpers/dyn-t226-page";
import { answers, gone, line, pressAndHear, settle, stands } from "./helpers/dyn-t247-pieces";
import { OWN, pick, picked } from "./helpers/dyn-t333";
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

function saved(r: ColourRow, log: Report, writes: () => number, step: string) {
  const part = original(r);
  log.check(step + " writes", "store", 1, writes());
  log.check(step + " " + r.key, "store", OWN.own, r.ink(part));
  log.check(step + " copies of colour on part", "store", 1, JSON.stringify(part).split(JSON.stringify(OWN.own)).length - 1);
}

// Keep the two drawings independent. On these pages the only parts of this type
// are the original and (after Duplicate) its copy, each with one unit or summary.
async function paint(r: ColourRow, log: Report, step: string, at: Page | Frame, where: string, count: number) {
  const targets = r.isNumber ? [".l2-unit-label"] : ["[data-l9-discount] [data-l9-amount]", "[data-l9-save]"];
  const first = at.locator(targets[0]!).filter({ visible: true });
  await first.nth(count - 1).waitFor({ timeout: 4500 }).catch(() => {});
  for (const css of targets) {
    const drawn = await stablePaint(at, () => at.locator(css).evaluateAll((nodes: any[]) => {
      const hosts = new Set();
      return nodes.filter(e => {
        const rect = e.getBoundingClientRect();
        return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && rect.width && rect.height && e.innerText.trim();
      }).map(e => {
        const host = e.closest(".l2-number, [data-l9-summary], [data-l9-preview-part=summary]");
        hosts.add(host);
        return { text: e.innerText.trim(), colour: e.ownerDocument.defaultView.getComputedStyle(e).color, part: hosts.size };
      });
    }));
    log.check(step + " " + css, where, count + " drawn in " + OWN.drawn, drawn,
      drawn.length === count && drawn.every((e, i) => e.part === i + 1 && e.colour === OWN.drawn),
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
    await settle(r.p);
    await paint(r, log, step, await r.frame(), where, count);
  });
}

async function visit(r: ColourRow, log: Report, step: string, count = 1, arm?: string) {
  const where = "visitor " + log.width;
  await log.tryStep(step, where, async () => {
    const p = await visitor(r.w.s, r.f.slug, log.width, { still: true });
    try {
      if (arm) log.check(step + " assigned version", where, arm, await p.locator("#lg-funnel-root").getAttribute("data-funnel-variant-id"));
      await paint(r, log, step, p, where, count);
    } finally { await p.context().close(); }
  });
}

async function retry(r: ColourRow, log: Report, writes: () => number, way: "lost" | "refused") {
  const before = r.record(), words = way === "lost" ? lost : refused;
  const { p, replies } = r;
  replies.way = way;
  await log.tryStep("first Save", "panel", async () => {
    const fault = await pressAndHear(p, r.saveButton, r.mine, line(p, words));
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
  // A lost response can be confirmed by a read. Do not require a second PATCH to proceed.
  await log.tryStep("retry", "panel", () => press(r));
  const goneNow = await gone(line(p, words));
  log.check("retry clears message", "panel", "gone", goneNow || "gone");
  log.check("all Save requests", "store", way === "lost" ? [200] : [422, 200],
    replies.asked.map(a => a.status), undefined, "missing or repeated Save");
  saved(r, log, writes, "after retry");
}

// A shared screen may ask for Save for all before sending the section PATCH.
async function press(r: ColourRow, twice = false) {
  const { p, replies } = r;
  const start = replies.asked.length;
  const all = p.locator("[data-insp-save-all]").filter({ visible: true });
  const result = p.locator("#lg-section-error:visible").or(line(p, "Saved.")).first();
  if (twice) replies.way = "late";
  try {
    if (twice) await r.saveButton.dblclick({ delay: 25 });
    else await r.saveButton.click();
    for (let i = 0; i < 120 && replies.asked.length === start; i++) {
      if (await all.isVisible()) { await all.click(); break; }
      if (await result.isVisible()) break;
      await p.waitForTimeout(50);
    }
    if (twice) {
      for (let i = 0; i < 100 && replies.asked.length === start; i++) await p.waitForTimeout(50);
      await p.waitForTimeout(350);
    }
  } finally { if (twice) replies.release(); }
  await result.waitFor({ timeout: 12000 }).catch(() => {});
  await p.waitForTimeout(600);
  await settle(p);
}

async function concurrent(r: ColourRow, log: Report) {
  const other = await editor(r.w.s, log.width);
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
    else await row.press("Lines");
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
    if (title === "refused" || title === "lost") await retry(r, log, writes, title);
    else {
      const twice = title === "pressed twice";
      await log.tryStep(title, "panel", () => press(r, twice));
      log.check(twice ? "two rapid presses" : "Save before Duplicate", "store", [200], r.replies.asked.map(a => a.status));
      saved(r, log, writes, "Save");
    }
    await log.tryStep("reload saved choice", "panel", async () => {
      await r.reload();
      await choice(r, log, "after reload");
    });
    await canvas(r, log, "after Save");
    await visit(r, log, "after Save");
    if (title === "Duplicate and A/B") await copies(r, log);
  }), 300_000);
}
