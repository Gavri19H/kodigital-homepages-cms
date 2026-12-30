import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import type { Locator, Request } from "playwright";
import { it, vi } from "vitest";
import type { Editor } from "./helpers/dyn-look-p05-editor";

const baseline = "42279196f";
const run = process.env.DEFAULTS_RUN;
const root = "test-artifacts/defaults";
const log = (line: string) => process.stdout.write(line + "\n");
const panel = '[data-insp-entry="part-defaults"]:not([hidden])';
const parts = ["headline", "answer_card", "info_card", "progress_row", "button"];
const fixed = Date.UTC(2026, 11, 15, 12);

// A page timer cannot interrupt a stalled renderer. Bound protocol calls on the Node side too.
async function bounded<T>(ms: number, task: Promise<T>): Promise<T> {
  let alarm: NodeJS.Timeout;
  const limit = new Promise<never>((_, reject) => {
    alarm = setTimeout(() => reject(Error("deadline exceeded")), ms);
  });
  try { return await Promise.race([task, limit]); }
  finally { clearTimeout(alarm!); }
}

// Runs in Chromium. Direct text nodes keep a label change on its own line.
function readPanel(selector: string) {
  const w = globalThis as any, doc = w.document, box = doc.querySelector(selector);
  const moving = doc.getAnimations().filter((a: any) => a.pending || a.playState === "running")
    .map((a: any) => [a.effect?.target?.localName, a.effect?.target?.className?.toString(),
      a.animationName || a.transitionProperty || a.id, a.currentTime]);
  const lines: string[] = [];
  if (box) {
    for (const el of [box, ...box.querySelectorAll("*")]) {
      const owner = el.closest("[data-look-key],[data-insp-control],[data-look-kind]");
      const control = el.getAttribute("name") || el.dataset.inspTabBtn || el.dataset.lookKindToggle ||
        owner?.dataset.lookKey || owner?.dataset.inspControl || owner?.dataset.lookKind || el.getAttribute("aria-label") || "";
      const text = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join("");
      const { x, y, width, height } = el.getBoundingClientRect();
      const value = el.matches("input,select,textarea") ? el.value : undefined;
      lines.push(JSON.stringify({ tag: el.localName, control, text, hidden: el.hasAttribute("hidden"),
        display: w.getComputedStyle(el).display, x, y, width, height, value, checked: el.checked }));
    }
    // The repair marks can be on containers outside the panel.
    for (const el of doc.querySelectorAll("[data-no-entry],[data-here-open]"))
      lines.push(JSON.stringify({ tag: el.localName, noEntry: el.hasAttribute("data-no-entry"), hereOpen: el.hasAttribute("data-here-open") }));
  }
  return { lines, moving, fonts: doc.fonts.status as string };
}

function differences(before: string[], after: string[]) {
  const diff: string[] = [];
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    if (before[i] !== after[i]) diff.push(`-${i + 1} ${before[i] ?? "<missing>"}\n+${i + 1} ${after[i] ?? "<missing>"}`);
  }
  return diff;
}

async function visit({ page, ids, errors }: Editor, width: number, failures: string[]) {
  const dir = join(root, run!, String(width));
  mkdirSync(dir, { recursive: true });
  const pending = new Map<Request, string>();
  let changes = 0;
  const requested = (r: Request) => {
    changes++;
    pending.set(r, r.method() + " " + r.url().slice(0, 500) + " " + (r.postData() ?? "").slice(0, 180));
  };
  const done = (r: Request) => { pending.delete(r); changes++; };
  page.on("request", requested).on("requestfinished", done).on("requestfailed", done);
  const box = page.locator(panel).first();
  const end = performance.now() + 45_000;
  let deadline = 0, waiting = "";
  async function ask<T>(what: string, call: () => Promise<T>) {
    waiting = what;
    const left = deadline - performance.now();
    if (left <= 0) throw Error("step budget exhausted");
    return bounded(left, call());
  }
  const press = (button: Locator) => ask("press " + button, () => button.evaluate((el: any) => el.click()));
  const show = (target: Locator) => ask("show " + target, () => target.evaluate((el: any) => {
    if (!el.checkVisibility()) throw Error("hidden " + el.outerHTML.slice(0, 140));
    el.scrollIntoView({ block: "center", behavior: "instant" });
  }));
  const sample = () => page.evaluate(readPanel, panel);
  const picture = () => page.screenshot({ timeout: 2500, caret: "hide" });
  async function step(name: string, act: () => Promise<void>) {
    const key = [run, width, name].join(" "), file = join(dir, name);
    log(key);
    deadline = Math.min(end, performance.now() + 12_000);
    // Report a stuck request once, then let subsequent actions run while it is outstanding.
    const earlier = new Set(pending.keys());
    let state: ReturnType<typeof readPanel> | undefined, movingLines: string[] = [];
    try {
      await act();
      let previous = -1;
      for (;;) {
        const version = changes;
        const next = await ask("read panel", sample);
        movingLines = state ? differences(state.lines, next.lines).slice(0, 4) : [];
        state = next;
        if (state.lines.length > 1 && !movingLines.length && previous === changes &&
            [...pending.keys()].every(r => earlier.has(r)) && state.fonts === "loaded") break;
        previous = version;
        await ask("stable panel and completed requests", () => page.waitForTimeout(100));
      }
      writeFileSync(file + ".txt", state.lines.join("\n") + "\n");
      writeFileSync(file + ".png", await ask("screenshot", picture));
      if (run === baseline) return;
      waiting = "compare";
      const before = readFileSync(join(root, baseline, String(width), name + ".txt"), "utf8").trimEnd().split("\n");
      const diff = differences(before, state.lines);
      if (!diff.length) return void log(key + " SAME");
      writeFileSync(file + ".diff", diff.join("\n") + "\n");
      log(key + " " + diff.length + " changed lines\n" + diff.slice(0, 4).join("\n"));
      failures.push(key);
    } catch (error) {
      failures.push(key);
      const unanswered = [...pending.values()];
      const last = performance.now() < end ? await bounded(900, sample()).catch(() => undefined) : undefined;
      if (last && state) movingLines.push(...differences(state.lines, last.lines).slice(0, 4));
      state = last ?? state;
      const detail = { waiting, error: String(error), unanswered, moving: state?.moving ?? "renderer unavailable",
        movingLines, fonts: state?.fonts, errors };
      writeFileSync(file + ".error.json", JSON.stringify(detail, null, 2));
      log(key + " ERROR " + JSON.stringify(detail).slice(0, 900));
      if (state) writeFileSync(file + ".txt", state.lines.join("\n") + "\n");
      if (performance.now() < end)
        await bounded(1200, picture()).then(png => writeFileSync(file + ".png", png)).catch(() => {});
    }
  }

  let tabs = ["Buttons", "Cards", "Fields", "Shapes", "Short messages", "Checkout plans", "Motion"];
  await step("open", async () => {
    await ask("viewport", () => page.setViewportSize({ width, height: 1000 }));
    const url = `https://studio.test/admin/leadgen/quotes/${ids.quote}/edit?funnel=${ids.funnel}`;
    const response = await ask("load funnel", () => page.goto(url));
    if (!response?.ok()) throw Error("funnel HTTP " + response?.status());
    await press(page.locator('[data-insp-screen="part-defaults"]').first());
    await ask("part defaults", () => box.waitFor());
    await ask("look plan", () => box.locator("[data-look-kind-toggle]").first().waitFor({ state: "attached" }));
    await show(box.locator("[data-insp-tab-btn]:visible").first());
    const names = await ask("tabs", () => box.locator("[data-insp-tab-btn]:visible")
      .evaluateAll((els: any[]) => els.map(el => String(el.dataset.inspTabBtn))));
    if (!names.includes("Answers") || names.length < 2) throw Error("missing tabs " + names);
    tabs = names.filter(name => name !== "Answers");
    writeFileSync(join(dir, "tabs.json"), JSON.stringify(tabs));
    if (run === "HEAD") {
      const plan: string[] = JSON.parse(readFileSync(join(root, baseline, String(width), "tabs.json"), "utf8"));
      tabs = [...new Set([...plan, ...tabs])];
    }
  });
  for (const tab of [...tabs, "Answers"]) {
    await step("tab-" + tab, async () => {
      const button = box.locator(`[data-insp-tab-btn="${tab}"]`);
      await press(button);
      await ask("selected " + tab, () => box.locator(`[data-insp-tab="${tab}"]:not([hidden])`).waitFor({ state: "attached" }));
      await show(button);
    });
  }
  for (const role of parts) {
    await step("part-" + role, async () => {
      const kind = box.locator(`[data-look-kind="${role}"]`);
      const button = kind.locator("[data-look-kind-toggle]");
      await press(button);
      await ask(role + " defaults", () => kind.locator("[data-look-tab-toggle][aria-expanded=true]").waitFor());
      await show(button);
    });
  }
  const button = box.locator('[data-look-kind="button"]');
  const fill = button.locator('[data-look-key="box.fill.colour"] select');
  await step("button-box", async () => {
    await press(button.locator('[data-look-tab-toggle="box"]'));
    await show(fill);
  });
  let original = "";
  for (const edit of [true, false]) {
    await step(edit ? "change" : "restore", async () => {
      if (edit) original = await ask("original colour", () => fill.inputValue());
      const value = edit ? (original === "accent" ? "brand_primary" : "accent") : original;
      await ask("select fill colour", () => fill.selectOption({ value }));
      await show(fill);
      if (await ask("verify colour", () => fill.inputValue()) !== value) throw Error("colour did not take");
      if (!edit && run === "HEAD" && process.env.PLANT === "1") {
        const fault = await ask("plant", () => fill.evaluate((el: any) => {
          const target = el.ownerDocument.querySelector("[data-no-entry],[data-here-open]");
          if (!target) { el.hidden = true; return "hidden button colour"; }
          const mark = target.hasAttribute("data-no-entry") ? "data-no-entry" : "data-here-open";
          target.removeAttribute(mark);
          return "removed " + mark;
        }));
        log("PLANT " + fault);
      }
    });
  }
  page.off("request", requested).off("requestfinished", done).off("requestfailed", done);
}

it.skipIf(!run)("compares funnel part defaults", async () => {
  if (run !== baseline && run !== "HEAD") throw Error("Use DEFAULTS_RUN=42279196f or HEAD");
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.setSystemTime(fixed);
  const failures: string[] = [];
  let editor: Editor | undefined;
  try {
    log(run + " starting fixture");
    const ids = await bounded(10_000, import("../src/leadgen/ids"));
    let serial = 0;
    const next = () => String(++serial).padStart(26, "0");
    vi.spyOn(ids, "ulid").mockImplementation(next);
    vi.spyOn(ids, "mintPublicId").mockImplementation(kind => ids.PUBLIC_ID_PREFIXES[kind] + next());
    const { startEditor } = await bounded(15_000, import("./helpers/dyn-look-p05-editor"));
    editor = await bounded(15_000, startEditor());
    editor.page.setDefaultTimeout(8000);
    editor.page.on("dialog", dialog => void dialog.accept().catch(() => {}));
    await bounded(5000, editor.page.clock.setFixedTime(fixed));
    await bounded(5000, editor.page.emulateMedia({ reducedMotion: "reduce" }));
    for (const width of [390, 1280]) await visit(editor, width, failures);
    failures.push(...editor.errors);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    if (editor) await bounded(5000, editor.stop());
  }
  if (failures.length) throw Error(failures.join("\n"));
}, 125_000);
