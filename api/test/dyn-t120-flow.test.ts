import { isDeepStrictEqual } from "node:util";
import { afterAll, beforeAll, describe, it } from "vitest";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { openStage, words, next, seen, button, type Page, type Tab, type Locator, type Stage, type Obj } from "./helpers/t39-stage";

const widths = [390, 1280];
const longName = "Spring".repeat(10);
const refusalName = "EverydayWalkingChallenges Step 18 go on a walk at sun up in May";
const shortName = refusalName.slice(0, 24) + "…";
const adHint = "Kept for 90 days.";
const resetHint = "Clears saved progress, answers and timers.";
const names = Array.from({ length: 42 }, (_, i) => i ? "Step " + String(i + 1).padStart(2, "0") : "Welcome");
const screens = ["flow-list", "flow-screen", "flow-condition", "flow-progress", "flow-links",
  "flow-from", "flow-answer", "flow-names", "flow-test", "flow-copy"] as const;
type Screen = typeof screens[number];
const tabs = ["Screens", "Look", "Logic", "Data", "Launch"];
const rules = ["Funnel editor", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"] as const;
type Rule = typeof rules[number];
const clickIdLine = "Click IDs: up to 40 letters, numbers and _.";
const failedRead = "The stored flow settings couldn't be read. Nothing was changed. Reload the page and try again.";
const notLoaded = "Settings not loaded. Reload the page.";
const notSaved = "Not saved. Try again.";
const notConfirmed = "Save not confirmed. Try again.";
const offerWarning = "Valid for 7 days. This offer may not show.";
const rawWarning = "W".repeat(200);
const noLink = "No test link. Try again.";
const markFirst = "Switch on Mark test visit or Start fresh.";
const linkUnavailable = "Test links aren't set up yet.";
const tooLarge = "Too many settings. Remove some, then save.";
const splitReads = {
  "flow-list-first-timeout": [0, 1],
  "flow-progress-second-timeout": [1, 0],
  "flow-list-first-fails-early": [0, 0],
  "flow-list-first-fails-late": [0, 1],
  "flow-progress-second-fails-early": [1, 1],
  "flow-progress-second-fails-late": [1, 0],
} as const;
const validation = {
  "flow-condition-limit": ["too_many_screen_rule_conditions", "Step 18: 20 conditions at most."],
  "flow-links-duplicate": ["duplicate_link_section", "This screen has a link already."],
  "flow-links-limit": ["too_many_links", "20 screen links at most."],
  "flow-from-limit": ["too_many_click_ids", "10 click IDs at most."],
  "flow-answer-limit": ["too_many_prefill", "20 link answers at most."],
} as const;
const longRefusals = {
  "flow-screen-long-address": shortName + ": address takes only a-z, 0-9 and dashes inside.",
  "flow-screen-long-duplicate": shortName + ": choose a different address name.",
  "flow-condition-long-second": shortName + ", condition 2: choose a field.",
  "flow-condition-long-range": shortName + ", condition 1: enter both numbers.",
} as const;
const repairShots = {
  "flow-list-first-timeout": [1, "flow-list"],
  "flow-progress-second-timeout": [1, "flow-progress"],
  "flow-condition-limit": [2, "flow-condition"],
  "flow-list-unloaded": [1, "flow-list"],
  "flow-list-first-fails-early": [2, "flow-list"],
  "flow-list-first-fails-late": [2, "flow-list"],
  "flow-progress-second-fails-early": [2, "flow-progress"],
  "flow-progress-second-fails-late": [2, "flow-progress"],
  "flow-links-duplicate": [3, "flow-links"],
  "flow-links-limit": [3, "flow-links"],
  "flow-from-limit": [3, "flow-from"],
  "flow-answer-limit": [3, "flow-answer"],
  "flow-screen-long-address": [4, "flow-screen"],
  "flow-screen-long-duplicate": [4, "flow-screen"],
  "flow-condition-long-second": [4, "flow-condition"],
  "flow-condition-long-range": [4, "flow-condition"],
  "flow-progress-unconfirmed": [1, "flow-progress"],
  "flow-progress-old-days": [1, "flow-progress"],
  "flow-progress-missing-codes": [1, "flow-progress"],
  "flow-progress-extra-setting": [1, "flow-progress"],
  "flow-progress-altered-screen": [1, "flow-progress"],
  "flow-progress-server": [1, "flow-progress"],
  "flow-test-refused": [1, "flow-test"],
  "flow-test-server": [1, "flow-test"],
  "flow-from-long": [1, "flow-from"],
  "flow-condition-list": [2, "flow-condition"],
  "flow-copy-copied": [4, "flow-copy"],
  "flow-copy-warning": [5, "flow-copy"],
  "flow-progress-saved": [3, "flow-progress"],
  "flow-conflict": [4, "flow-screen"],
  "flow-condition-unfinished": [4, "flow-condition"],
  "flow-condition-between": [5, "flow-condition"],
  "flow-condition-ticks": [1, "flow-condition"],
  "flow-condition-none": [1, "flow-condition"],
  "flow-condition-eight": [1, "flow-condition"],
  "flow-condition-eight-not": [1, "flow-condition"],
  "flow-screen-address": [3, "flow-screen"],
  "flow-condition-range-empty": [3, "flow-condition"],
  "flow-condition-number-empty": [3, "flow-condition"],
  "flow-answer-duplicate": [3, "flow-answer"],
  "flow-answer-space": [3, "flow-answer"],
  "flow-from-dash": [3, "flow-from"],
  "flow-from-duplicate": [3, "flow-from"],
  "flow-condition-second": [3, "flow-condition"],
} as const;
const refusals = {
  "flow-condition-limit": validation["flow-condition-limit"][1],
  ...longRefusals,
  "flow-links-duplicate": validation["flow-links-duplicate"][1],
  "flow-links-limit": validation["flow-links-limit"][1],
  "flow-from-limit": validation["flow-from-limit"][1],
  "flow-answer-limit": validation["flow-answer-limit"][1],
  "flow-screen-address": "Step 18: address takes only a-z, 0-9 and dashes inside.",
  "flow-screen-refused": "Step 18: choose a different address name.",
  "flow-condition-range-empty": "Step 18, condition 1: enter both numbers.",
  "flow-condition-number-empty": "Step 18, condition 1: enter a number.",
  "flow-answer-duplicate": "Fill each question from one link word.",
  "flow-answer-space": "Link word: only letters, numbers, dots, dashes and _.",
  "flow-from-dash": clickIdLine,
  "flow-from-long": clickIdLine,
  "flow-from-duplicate": "The same click ID is there twice.",
  "flow-condition-second": "Step 18, condition 2: choose a field.",
  "flow-condition-unfinished": "Welcome, condition 1: choose a field.",
  "flow-conflict": "Changed in another window. Copy your change, reload, then save again.",
} as const;
type RepairState = keyof typeof repairShots;
const answerStates = {
  "flow-condition-ticks": { op: "in", many: false },
  "flow-condition-none": { op: "not_in", many: false },
  "flow-condition-eight": { op: "in", many: true },
  "flow-condition-eight-not": { op: "not_in", many: true },
} as const;
function isAnswerState(shot: string): shot is keyof typeof answerStates {
  return Object.hasOwn(answerStates, shot);
}
function check(ok: unknown, what: string, got: unknown): asserts ok {
  if (!ok) throw new Error(what + " | saw " + JSON.stringify(got));
}
function same(what: string, got: unknown, want: unknown) {
  check(isDeepStrictEqual(got, want), what + " | expected " + JSON.stringify(want), got);
}

// Only common controls have to be in the first viewport. The other 41 rows can extend below it.
async function fit(p: Page, common: Locator[]): Promise<Finding[]> {
  const out: Finding[] = [];
  for (const item of common) {
    const r = await item.isVisible() ? await item.boundingBox() : null, v = p.viewportSize()!;
    if (!r) out.push({ rule: "Minimal", says: "missing common setting " + item });
    else if (r.y < -1 || r.y + r.height > v.height + 1)
      out.push({ rule: "Minimal", says: "common setting outside window " + JSON.stringify({ item: String(item), r, v }) });
  }
  return out;
}

const faults = {
  Words: ["four-word label", "<label>Keep progress for days</label>", "label of 4 words: Keep progress for days"],
  Look: ["magenta text", "<span style='color:#ff00ff!important'>Progress</span>", "words in #ff00ff: Progress"],
  Controls: ["range slider", "<input type=range>", "not an approved control: range"],
  "Phone and computer": ["two rows of choices", "<div style='display:grid!important;grid-template-columns:90px!important'><button aria-pressed=true>Daily</button><button aria-pressed=false>Weekly</button></div>", "choices in several rows: Daily, Weekly"],
} as const;

const alignment = "Phone and computer";
const answerLabel = (p: Page) => flow(p).getByText(/^Link answers$/i).filter({ visible: true }).first();
async function plusGap(add: Locator, label: string) {
  const got = await add.evaluate((e: any) => {
    const doc = e.ownerDocument, walker = doc.createTreeWalker(e, 4), range = doc.createRange();
    const letters: { text: string; left: number; right: number; y: number }[] = [];
    while (walker.nextNode()) {
      const n = walker.currentNode;
      for (let i = 0; i < n.data.length; i++) {
        if (/\s/.test(n.data[i])) continue;
        range.setStart(n, i);
        range.setEnd(n, i + 1);
        const r = range.getBoundingClientRect();
        if (r.width && r.height) letters.push({ text: n.data[i], left: r.left, right: r.right, y: r.top + r.height / 2 });
      }
    }
    // Some add buttons paint the plus on an empty span's ::before.
    if (letters[0]?.text !== "+") {
      const win = doc.defaultView;
      for (const el of [e, ...e.querySelectorAll("*")]) {
        const s = win.getComputedStyle(el, "::before");
        if (!/^["']\+["']$/.test(s.content)) continue;
        const r = el.getBoundingClientRect(), outer = win.getComputedStyle(el);
        const left = r.left + parseFloat(outer.borderLeftWidth) + parseFloat(outer.paddingLeft);
        const ctx = doc.createElement("canvas").getContext("2d");
        ctx.font = s.fontWeight + " " + s.fontSize + " " + s.fontFamily;
        letters.unshift({ text: "+", left, right: left + ctx.measureText("+").width, y: r.top + r.height / 2 });
        break;
      }
    }
    return letters;
  });
  const [plus, a] = got;
  check(plus && a && got.map(c => c.text).join("") === "+" + label.replace(/\s/g, "") && Math.abs(plus.y - a.y) <= 3,
    "Look expected + " + label, got);
  return a.left - plus.right;
}

function plusLayout(gaps: Record<string, number>): Finding[] {
  const values = Object.values(gaps);
  return Math.min(...values) > 0 && Math.max(...values) - Math.min(...values) <= 0.5 ? [] :
    [{ rule: "Look", says: "expected equal spaces after + in px | saw " + JSON.stringify(gaps) }];
}

async function answerGap(p: Page): Promise<Finding[]> {
  const add = visible(flow(p), "[data-l12-prefill-add]");
  const row = visible(flow(p), "[data-l12-prefill-row]").last();
  const above = await row.count() ? row : answerLabel(p);
  // Use the table's bottom edge when it paints the divider outside the last
  // row. With no rows the caption can be the only visible line.
  const line = await above.evaluate((e: any) => {
    const win = e.ownerDocument.defaultView;
    const table = e.closest("table");
    const edge = table && parseFloat(win.getComputedStyle(table).borderBottomWidth) ? table : e;
    const r = edge.getBoundingClientRect();
    return { tag: edge.tagName, top: r.top, bottom: r.bottom };
  });
  const box = await add.boundingBox();
  const gap = box && box.y - line.bottom;
  return gap !== null && Math.abs(gap - 6) <= 0.5 ? [] :
    [{ rule: "Look", says: "expected Add answer 6 px under the line | saw " + JSON.stringify({ line, box, gap }) }];
}

async function answerLayout(p: Page): Promise<Finding[]> {
  const heads = await flow(p).getByText(/^(Link word|Answer)$/i).filter({ visible: true })
    .evaluateAll((els: any[]) => els.map(e => ({ text: e.innerText.trim(), top: e.getBoundingClientRect().top })));
  const rows = await visible(flow(p), "[data-l12-prefill-row]").count();
  if (!rows) return heads.length ? [{ rule: alignment, says: "heads without a link answer row " + JSON.stringify(heads) }] : [];
  const out: Finding[] = [];
  const label = answerLabel(p);
  if (!await label.isVisible()) out.push({ rule: alignment, says: "missing Link answers label" });
  else {
    const bottom = await label.evaluate((e: any) => e.getBoundingClientRect().bottom);
    if (heads.some(h => h.top < bottom))
      out.push({ rule: alignment, says: "Link answers not above heads " + JSON.stringify({ bottom, heads }) });
  }
  for (const name of ["Link word", "Answer"]) if (!heads.some(h => h.text.toLowerCase() === name.toLowerCase()))
    out.push({ rule: alignment, says: "missing " + name + " head" });
  return out;
}

const copyButtons = (p: Page, screen: Screen) => visible(flow(p), screen === "flow-links"
  ? "[data-l12-site-links] button" : "button:not([data-l12-site-links] button)").filter({ hasText: /^\s*Copy\b/i });
const siteBoxes = (p: Page, screen: Screen) => screen === "flow-links" ? visible(flow(p), "[data-l12-site-links] input") : urls(p);
const testPanel = '[data-insp-entry="scr-test-links"], [data-l12-part="test-link"]';

async function siteLayout(p: Page, screen: Screen, cards = 1): Promise<Finding[]> {
  if (screen !== "flow-links" && screen !== "flow-copy") return [];
  const sites = await siteBoxes(p, screen).evaluateAll((els: any[], panel) => els.flatMap(e => {
    const url = String(e.value || e.href || e.innerText || "").trim();
    if (panel && !/[?&]lg_test=/.test(url)) return [];
    const host = URL.canParse(url) ? new URL(url).hostname : "";
    const box = e.getBoundingClientRect();
    // Measure the painted words, even when the label wraps the input.
    const root = e.closest(panel || "[data-l12-site-links]");
    if (!root) return [];
    const walker = e.ownerDocument.createTreeWalker(root, 4);
    const range = e.ownerDocument.createRange();
    let label = "", gap = Infinity;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.data.trim().toLowerCase();
      const name = text.match(/^(?:test link\W+)?(one|two|three)(?:\.test)?$/)?.[1];
      if (!name) continue;
      let parent = node.parentElement;
      while (parent && !parent.getClientRects().length) parent = parent.parentElement;
      if (!parent?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      const distance = box.top - r.bottom;
      if (r.width && r.height && r.right > box.left && r.left < box.right && distance >= 0 && distance < gap) {
        label = name;
        gap = distance;
      }
    }
    return [{ host, label, gap }];
  }), screen === "flow-copy" ? testPanel : "");
  if (sites.length !== 2 * cards || sites.some(s => s.label + ".test" !== s.host))
    return [{ rule: "Look", says: "expected each site above its own link box | saw " + JSON.stringify(sites) }];
  return sites.some((s, i) => i % 2 === 1 && Math.abs(sites[i - 1]!.gap - s.gap) > 0.5)
    ? [{ rule: "Look", says: "different site label gaps in px " + JSON.stringify(sites) }] : [];
}

async function copyLayout(p: Page, screen: Screen): Promise<Finding[]> {
  const links = siteBoxes(p, screen);
  // The primary test link can have its action after the other sites in the DOM.
  const centres = (items: Locator, testUrls = false) => items.evaluateAll((els: any[], tests) => els
    .filter(e => !tests || /[?&]lg_test=/.test(e.value || e.href || e.innerText))
    .map(e => {
      const r = e.getBoundingClientRect();
      return { other: !!e.closest("[data-fo-sites],[data-l12-test-links]"), y: r.top + r.height / 2 };
    }).sort((a, b) => Number(a.other) - Number(b.other)).map(item => item.y), testUrls);
  const boxes = await centres(links, screen === "flow-copy"), buttons = await centres(copyButtons(p, screen));
  const out: Finding[] = [];
  for (let i = 0; i < Math.max(2, boxes.length, buttons.length); i++) {
    const box = boxes[i], button = buttons[i];
    if (box === undefined || button === undefined)
      out.push({ rule: alignment, says: "missing " + (box === undefined ? "link box" : "Copy button") + " for site " + (i + 1) });
    else if (Math.abs(box - button) > 2)
      out.push({ rule: alignment, says: "Copy link centres over 2 px apart " + JSON.stringify({ site: i + 1, box, button }) });
  }
  return out;
}

async function warningLine(p: Page): Promise<Finding[]> {
  const text = (await flow(p).innerText()).replace(/\s+/g, " ").trim();
  const leaked = await p.evaluate<string[]>("window.t120Leaks ?? []");
  return text.split(offerWarning).length === 2 && !text.includes(rawWarning) && !leaked.length ? [] :
    [{ rule: "Words", says: "expected only " + JSON.stringify(offerWarning) + " | saw " + JSON.stringify({ text, leaked }) }];
}

async function validityWords(p: Page): Promise<Finding[]> {
  const text = await flow(p).innerText();
  const out: Finding[] = [];
  for (const [words, pattern] of [["valid", /\bvalid\b/gi], ["7 days", /\b7\s+days\b/gi]] as const) {
    const matches = text.match(pattern) ?? [];
    if (matches.length !== 1) out.push({ rule: "Words", says: `expected "${words}" once | saw ` + JSON.stringify(matches) });
  }
  return out;
}

async function linkColours(p: Page): Promise<Finding[]> {
  const boxes = await testLinkBoxes(p);
  if (boxes.length < 2) return [{ rule: "Look", says: "missing test link boxes | saw " + boxes.length }];
  const colours = boxes.map(box => box.colour);
  return new Set(colours).size === 1 ? [] : [{ rule: "Look", says: "different test link text colours " + JSON.stringify(colours) }];
}

async function design(p: Tab, screen: Screen, width: number, shot: string, common: Locator[], findings: Finding[],
  screenNames: string[]) {
  const region: Region = { root: flowRoot, tabs, tabsAt };
  // The shared judge treats a summary as a label, and reports only the first
  // 60 characters of a wrapping hint. Match the exact seeded names. Recheck
  // outside the headings so even an identical CMS label elsewhere still fails.
  const measure = async () => {
    const all = await judge(p, region);
    const ownName = ({ rule, says }: Finding) => rule === "Words" && screenNames.some(name =>
      says === "label of " + name.split(" ").length + " words: " + name ||
      says === "a paragraph of " + name.split(" ").length + " words: " + name.slice(0, 60) ||
      (width === 390 && says === "a hint on 2 lines: " + name.slice(0, 60)));
    if (!all.some(ownName)) return all;
    const outside = await judge(p, { ...region, content: "[data-l12-screen] summary, [data-l12-screen-name]" });
    return all.filter(f => !ownName(f) || outside.some(other => other.rule === f.rule && other.says === f.says));
  };
  const measured = await measure();
  const expected = refusals[shot as keyof typeof refusals];
  const refusal = !!expected || shot === "flow-progress-refused" || shot === "flow-screen-timeout";
  if (width === 390 && refusal) {
    // Only the card's refusal may wrap once. Keep even identical hints elsewhere.
    const outsideStatus = await judge(p, { ...region, content: flowNotice });
    findings.push(...measured.filter(f => f.rule !== "Words" || !f.says.startsWith("a hint on 2 lines: ") ||
      outsideStatus.some(other => other.rule === f.rule && other.says === f.says)));
  } else findings.push(...measured);
  if (!await topBar(p).isVisible()) findings.push({ rule: "Funnel editor", says: "missing top bar" });
  else for (const name of [/back|quotes|funnels/i, /preview/i, /^publish\b/i, /^save$/i]) {
    if (!await button(topBar(p), name).isVisible()) findings.push({ rule: "Funnel editor", says: "missing " + name + " in " + await seen(topBar(p)) });
  }
  const keys = await settings(p);
  findings.push(...await fit(p, common), ...twice(keys), ...await flowControls(p));
  // A page can already fail this rule. Only credit a new finding about the planted fault.
  const isNew = (f: Finding) => !findings.some(old => old.rule === f.rule && old.says === f.says);
  function record(rule: Rule, change: string, after: Finding[], detail: string | undefined) {
    const red = after.find(f => f.rule === rule && detail && f.says.includes(detail) && isNew(f));
    if (red) noteBreak(rule, shot + " " + width + " " + change, red.says);
    else findings.push({ rule, says: "missed " + change + " | saw " + JSON.stringify(after.filter(f => f.rule === rule)) });
  }
  const target = 'document.querySelector(' + JSON.stringify(flowRoot) + ')';
  const undo = 'document.getElementById("t120-fault").remove()';
  if (Object.hasOwn(longRefusals, shot)) {
    const caption = "Choose which of these screens visitors should see after they finish this step";
    await at(p, 18).evaluate((e: any, text) => {
      const label = e.ownerDocument.createElement("label");
      label.id = "t120-fault";
      label.style.setProperty("display", "block", "important");
      label.textContent = text;
      e.append(label);
    }, caption);
    try {
      await frame(p);
      record("Words", "add a 13-word CMS label beside the long screen name", await measure(), "label of 13 words: " + caption);
    } finally { await p.evaluate(undo); }
  }
  if (shot === "flow-copy-warning") {
    findings.push(...await warningLine(p));
    const area = await freshArea(p);
    await area.evaluate((e: any, warning) => {
      const node = e.ownerDocument.createElement("div");
      node.id = "t120-fault";
      node.textContent = warning;
      e.prepend(node);
    }, rawWarning);
    try {
      await frame(p);
      record("Words", "print the server's 200-letter warning", await warningLine(p), rawWarning);
    } finally { await p.evaluate(undo); }
  }
  if (["flow-progress-old-days", "flow-progress-missing-codes", "flow-progress-extra-setting", "flow-progress-altered-screen"].includes(shot)) {
    findings.push(...await staleResult(p));
    const save = saveSettings(p);
    // Even when the page has already disabled Save, an extra false Saved
    // is a new fault. Exercise both parts of the check independently.
    await save.evaluate((e: any) => e.insertAdjacentHTML("beforebegin", '<div id="t120-fault">Saved</div>'));
    try {
      await frame(p);
      record("Words", "claim Saved after a stale 200", await staleResult(p), notConfirmed);
    } finally { await p.evaluate(undo); }
    if (await save.isEnabled()) await withDisabledSave(p, async () => {
      record("Controls", "disable Save after a stale 200", await staleResult(p), "Save settings disabled");
    });
  }
  if (shot === "flow-copy-copied") {
    const line = common.at(-1)!;
    findings.push(...await copiedLine(p));
    const original = (await line.elementHandles())[0];
    if (original) {
      const style = await original.evaluate((e: any) => {
        const old = e.style.cssText;
        e.style.setProperty("transition", "none", "important");
        e.style.setProperty("visibility", "hidden", "important");
        return old;
      });
      try {
        await frame(p);
        record(alignment, "hide the Copied line", await copiedLine(p), "visible Copied");
      } finally { await original.evaluate((e: any, old) => { e.style.cssText = old; }, style); }
    }
  }
  if (shot === "flow-answer" || shot === "flow-from") {
    findings.push(...await answerGap(p));
    await withStyle(p, visible(flow(p), "[data-l12-prefill-add]"), { position: "relative", top: "23px" }, async () => {
      record("Look", "lower Add answer by 23 px", await answerGap(p), "6 px under");
    });
  }
  if (shot === "flow-progress-saved") {
    findings.push(...await savedHead(p));
    await withStyle(p, saveSettings(p), { position: "relative", top: "80px" }, async () => {
      record(alignment, "move Save settings below Saved", await savedHead(p), "one row");
    });
  }
  if (refusal) {
    findings.push(...await refusalWords(p, expected));
    const status = notice(p);
    if (Object.hasOwn(longRefusals, shot)) {
      const measure = () => longNotice(status, width);
      findings.push(...await measure());
      const html = await status.innerHTML();
      const title = await status.evaluate((e: any) => {
        const title = e.getAttribute("title");
        for (const n of [e, ...e.querySelectorAll("[title]")]) n.removeAttribute("title");
        return title;
      });
      try {
        record("Words", "remove the full name from the refusal title", await measure(), "full name in title");
        await status.evaluate((e: any) => { e.innerHTML = "<div>Choose<br>another<br>address</div>"; });
        await frame(p);
        record(alignment, "put refusal on three lines", await measure(), "refusal lines");
      } finally {
        await status.evaluate((e: any, old) => {
          if (old.title !== null) e.setAttribute("title", old.title);
          e.innerHTML = old.html;
        }, { html, title });
      }
    }
    for (const [change, text, detail] of [
      ["write a 13-word refusal", "Step 18: Please choose a field for this condition before you try to save again.", "13 words"],
      ["restore the old heading", "Show this screen only when", "old heading"],
      ...(Object.hasOwn(validation, shot) ? [["replace correction with a generic retry", "Try again.", "expected " + JSON.stringify(expected)] as const] : []),
      ...(Object.hasOwn(longRefusals, shot) ? [["show the full name in the refusal", expected!.replace(shortName, refusalName),
        "expected " + JSON.stringify(expected)] as const] : []),
    ] as const) {
      const old = await status.evaluate((e: any, text) => {
        const html = e.innerHTML;
        e.textContent = text;
        return html;
      }, text);
      try {
        await frame(p);
        record("Words", change, await refusalWords(p, expected), detail);
      } finally { await status.evaluate((e: any, html) => { e.innerHTML = html; }, old); }
    }
  }
  if (isAnswerState(shot)) {
    const { op, many } = answerStates[shot];
    if (shot === "flow-condition-eight") {
      // Measure after each real Tab, before any programmatic scrolling in switchLayout.
      const switches = answerSwitches(p);
      for (let i = 0; i < eightAnswers.length; i++) {
        if (i) await p.keyboard.press("Tab");
        await frame(p);
        const item = switches.nth(i);
        findings.push(...await focusRing(item, i));
        if (!i) {
          await withStyle(p, item, { outline: "3px solid #1B3A5C", "outline-offset": "100vw" }, async () => {
            record(alignment, "push focused switch outline past scroll edge", await focusRing(item, i), "ring clipped");
          });
        }
      }
    }
    const layout = () => switchLayout(p, width, op === "not_in" ? "not one of" : "one of", many);
    findings.push(...await layout());
    const remove = visible(rangeRule(p), "[data-l12-rule-remove]");
    await withStyle(p, remove, { position: "relative", top: "100px" }, async () => {
      record(alignment, "put Remove on its own line", await layout(), "Remove beside comparison");
    });
    const first = answerSwitches(p).first();
    await withStyle(p, first, { position: "relative", left: "-150vw" }, async () => {
      record(alignment, "move a switch outside the light box", await layout(), "outside box");
    });
    await withStyle(p, first, { width: "12px", "min-width": "12px", "max-width": "12px" }, async () => {
      record("Controls", "shrink the first answer switch", await layout(), "26 x 15");
    });
    await withStyle(p, first, { position: "relative", top: "30px" }, async () => {
      record(alignment, "move a switch below its name", await layout(), "name left");
    });
    if (many) {
      const list = answerList(p);
      if (await list.count()) await withStyle(p, list, { "overflow-y": "hidden" }, async () => {
        record(alignment, "disable scrolling through eight answers", await layout(), "scroll inside");
      });
      else findings.push({ rule: alignment, says: "missing answer list for scrolling break" });
    }
  }
  if (shot === "flow-condition" || shot === "flow-condition-draft") {
    const measure = () => backLayout(p, shot === "flow-condition" ? "Yes" : "No");
    findings.push(...await measure());
    if (await backChoices(p).count() === 2) {
      await withStyle(p, backChoices(p).last(), { position: "relative", left: "10px" }, async () => {
        record("Controls", "separate Yes and No", await measure(), "joined Yes");
      });
      await withStyle(p, named(rangeRule(p), "rule_op"), { height: "51px", "min-height": "51px" }, async () => {
        record("Look", "stretch comparison beside Yes and No", await measure(), "bar height");
      });
      await withStyle(p, backChoices(p).first(), { background: "#fff", color: "#fff" }, async () => {
        record("Look", "hide Yes in white", await measure(), "white on navy");
      });
    }
  }
  if (shot === "flow-condition-list") {
    findings.push(...await planLayout(p));
    const list = visible(rangeRule(p), "select[name=rule_value]");
    if (await list.count() === 1) {
      const option = list.locator("option").last();
      const old = await option.textContent() ?? "";
      await option.evaluate((e: any) => { e.textContent = "Different"; });
      try {
        record("Controls", "replace one personal answer", await planLayout(p), "two answers");
      } finally { await option.evaluate((e: any, text) => { e.textContent = text; }, old); }
    }
  }
  if (shot === "flow-condition-between") {
    findings.push(...await betweenLayout(p, width));
    for (const edge of ["rule_from", "rule_to"]) {
      await withStyle(p, named(rangeRule(p), edge), { height: "51px", "min-height": "51px" }, async () => {
        record("Look", "stretch " + edge, await betweenLayout(p, width), "between box heights");
      });
    }
    const remove = visible(rangeRule(p), "[data-l12-rule-remove]");
    const from = named(rangeRule(p), "rule_from");
    await withStyle(p, remove, { position: "relative", top: "100px" }, async () => {
      await withStyle(p, from, { position: "relative", top: "-100px" }, async () => {
        record(alignment, "split the range across extra rows", await betweenLayout(p, width), "condition lines");
      });
    });
    await withStyle(p, from, { "max-width": "3px", "min-width": "0" }, async () => {
      record(alignment, "clip first number", await betweenLayout(p, width), "cut");
    });
    const old = await remove.evaluate((e: any) => {
      const old = { html: e.innerHTML, title: e.getAttribute("title") };
      e.textContent = "Delete condition";
      e.title = "Delete";
      return old;
    });
    try {
      await frame(p);
      record("Words", "replace Remove and its title", await betweenLayout(p, width), "Remove condition");
    } finally {
      await remove.evaluate((e: any, old) => {
        e.innerHTML = old.html;
        if (old.title === null) e.removeAttribute("title");
        else e.title = old.title;
      }, old);
    }
  }
  // A failed opening may have only a reload notice, with no form yet.
  const unloaded = shot === "flow-list-unloaded" || Object.hasOwn(splitReads, shot);
  if (unloaded) {
    const state = await readFailure(p);
    findings.push(...state.map(f => ({ ...f, rule: "State" })));
    if (shot.endsWith("-timeout") && !state.some(f => f.rule === "Words")) {
      // The text locator stops matching as soon as we plant Loading.
      const line = await flow(p).getByText(notLoaded, { exact: true }).filter({ visible: true }).first().elementHandle();
      if (!line) throw new Error("Reload notice disappeared before the Loading check");
      const html = await line.innerHTML();
      try {
        await line.evaluate((e: any) => { e.textContent = "Loading…"; });
        await frame(p);
        record("Words", "leave Loading after the opening deadline", await readFailure(p), "once in the Flow head");
      } finally { await line.evaluate((e: any, value) => { e.innerHTML = value; }, html); }
    }
    for (const [rule, change, html, detail] of [
      ["Words", "repeat reload notice below the head", "<div>" + notLoaded + "</div>", "once in the Flow head"],
      ["Controls", "enable a field under the reload notice", '<input name="days" value="45">', "enabled fields"],
    ] as const) {
      await flow(p).evaluate((e: any, html) => e.insertAdjacentHTML("beforeend",
        '<div id="t120-fault">' + html + '</div>'), html);
      try {
        await frame(p);
        const after = await readFailure(p);
        record(rule, change, after.filter(f => !state.some(old => old.says === f.says)), detail);
      } finally { await p.evaluate(undo); }
    }
  }
  if (!unloaded || await saveSettings(p).count()) findings.push(...await localSave(p));
  await flow(p).evaluate((e: any) => e.insertAdjacentHTML("afterbegin", '<button type="button" id="t120-fault">Save again</button>'));
  try {
    await frame(p);
    record("One place", "add a second local Save", await localSave(p), "Save again");
  } finally { await p.evaluate(undo); }
  if (shot === "flow-condition-two") {
    const item = at(p, 18);
    findings.push(...await choiceWords(item), ...await matchLayout(item, "All match"));
    const option = named(item, "back").locator('option[value=":stay"]');
    if (await option.count() === 1) {
      const old = await option.evaluate((e: any) => {
        const label = e.getAttribute("label");
        e.label = "Choose a different value";
        return label;
      });
      try {
        record("Words", "replace Stay here", await choiceWords(item), "Choose a different value");
      } finally {
        await option.evaluate((e: any, label) => {
          if (label === null) e.removeAttribute("label");
          else e.label = label;
        }, old);
      }
    }
    const buttons = matchButtons(item);
    if (await buttons.count() === 2) {
      const first = (await buttons.elementHandles())[0]!;
      const old = await first.evaluate((e: any) => {
        const html = e.innerHTML;
        e.textContent = "Every rule";
        return html;
      });
      try {
        await frame(p);
        record("Words", "rename All match", await choiceWords(item), "All match");
      } finally { await first.evaluate((e: any, html) => { e.innerHTML = html; }, old); }
      await withStyle(p, buttons.first(), { "background-color": "#eaf0f6" }, async () => {
        record("Look", "light blue pressed choice", await matchLayout(item, "All match"), "navy");
      });
      await withStyle(p, buttons.last(), { position: "relative", left: "12px" }, async () => {
        record("Controls", "separate the match buttons", await matchLayout(item, "All match"), "joined");
      });
      await withStyle(p, buttons.last(), { padding: "0" }, async () => {
        record("Look", "set Any match padding to 0", await matchLayout(item, "All match"), "6 px");
      });
      await withStyle(p, buttons.first(), { height: "48px", "min-height": "48px" }, async () => {
        record("Look", "make All match taller", await matchLayout(item, "All match"), "Visits and links");
      });
    }
  }
  const folding = folds(p);
  findings.push(...await foldPadding(p));
  if (await folding.count()) {
    const item = folding.first();
    const style = await item.evaluate((e: any) => {
      const old = e.style.cssText;
      e.style.setProperty("transition", "none", "important");
      e.style.setProperty("padding", "17px 23px", "important");
      return old;
    });
    try {
      await frame(p);
      record("Look", "enlarge folding row padding", await foldPadding(p), "17px 23px");
    } finally { await item.evaluate((e: any, old) => { e.style.cssText = old; }, style); }
  }
  if (screen === "flow-links") {
    findings.push(...await tabWords(p));
    const tab = (await visitTabs(p).filter({ hasText: /screen links|links to a screen/i }).elementHandles())[0];
    if (tab) {
      const original = await tab.evaluate((e: any) => {
        const old = e.innerHTML;
        e.textContent = "Page links";
        return old;
      });
      try {
        record("Words", "rename the tab Page links", await tabWords(p), "Page links");
      } finally { await tab.evaluate((e: any, old) => { e.innerHTML = old; }, original); }
    }
    const put = `${target}.insertAdjacentHTML('afterbegin','<div id="t120-fault" role="tab">Links for individual screens</div>')`;
    if (!await breakIt(p, region, "Words", shot + " " + width + " four-word tab", put, undo))
      findings.push({ rule: "Words", says: "missed four-word tab" });
  }
  if (screen === "flow-list" && !unloaded) {
    const marker = rows(p).nth(17).getByText(/^when$/i).filter({ visible: true });
    if (await marker.count() !== 1)
      findings.push({ rule: "Look", says: "expected when on Step 18 | saw " + JSON.stringify((await rowNotes(p))[17]) });
    // Both colours belong to the palette. Only the condition-specific check should reject them.
    await p.evaluate(`${target}.insertAdjacentHTML("afterbegin",'<div id="t120-fault" style="color:#1b3a5c!important;background:#fff!important">when</div>')`);
    try {
      record("Look", "navy when on white", await judge(p, region), '"when" in #1b3a5c on #ffffff');
    } finally { await p.evaluate(undo); }
  }
  if (shot === "flow-progress-refused" && width === 1280) {
    findings.push(...await refusalLayout(p));
    await withStyle(p, saveSettings(p), { position: "relative", top: "100px" }, async () => {
      record(alignment, "move Save settings below refusal", await refusalLayout(p), "refusal beside Save settings");
    });
  }
  if (shot === "flow-list-long" || shot === "flow-screen-long") {
    const open = screen === "flow-screen";
    findings.push(...await longRow(p, open));
    const row = rows(p).nth(1);
    if (open) {
      const name = row.getByText(longName, { exact: true }).filter({ visible: true }).first();
      if (await name.count()) await withStyle(p, name, { display: "block", width: "15px", "max-width": "15px",
        overflow: "hidden", "white-space": "nowrap" }, async () => {
        record(alignment, "clip the open screen name", await longRow(p, true), "open name");
      });
    } else {
      if (width === 390) {
        const label = row.getByText(longName, { exact: true }).filter({ visible: true }).first();
        if (await label.count()) await withStyle(p, label, {
          display: "block", "max-width": "37px", overflow: "hidden", "white-space": "nowrap", "text-overflow": "ellipsis",
        }, async () => {
          record(alignment, "truncate a closed name with space left", await nameSpace(p), "usable space");
        });
      }
      const titles = row.locator("[title]").or(row.and(p.locator("[title]")));
      const old = await titles.evaluateAll(els => els.map(e => {
        const old = e.getAttribute("title")!;
        e.setAttribute("title", old.slice(0, 8));
        return old;
      }));
      try {
        record(alignment, "shorten the closed title", await longRow(p, false), "closed title");
      } finally {
        await titles.evaluateAll((els, old) => els.forEach((e, i) => e.setAttribute("title", old[i]!)), old);
      }
    }
  }
  if (screen === "flow-test" || screen === "flow-copy") {
    const made = screen === "flow-copy";
    findings.push(...await testOutputs(p, made));
    const area = await freshArea(p);
    for (const [change, html] of [
      ["add an empty test link", '<input readonly type="url">'],
      ["add a stray Copy link", '<button type="button">Copy link</button>'],
    ] as const) {
      await area.evaluate((e: any, html) => e.insertAdjacentHTML("afterbegin", '<div id="t120-fault">' + html + '</div>'), html);
      try {
        await frame(p);
        record("Controls", change, await testOutputs(p, made), "test link outputs");
      } finally { await p.evaluate(undo); }
    }
  }
  const ads = screen === "flow-from" || screen === "flow-answer";
  if (ads || ((screen === "flow-test" || screen === "flow-copy") && await scalar(p, "fresh").count())) {
    const label = ads ? "Remember ads" : "Start fresh", hint = ads ? adHint : resetHint;
    const area = ads ? flow(p) : await freshArea(p);
    findings.push(...await hintBelow(area, label, hint));
    const original = area.getByText(hint, { exact: true }).filter({ visible: true }).first();
    const originalNode = (await original.elementHandles())[0];
    const oldStyle = await originalNode?.evaluate((e: any) => {
      const old = e.style.cssText;
      e.style.setProperty("display", "none", "important");
      return old;
    });
    await area.evaluate((e: any, text) => {
      const extra = e.ownerDocument.createElement("div");
      extra.id = "t120-fault";
      extra.textContent = text;
      e.prepend(extra);
    }, hint);
    try {
      await frame(p);
      record("Words", "put " + label + " hint above its setting", await hintBelow(area, label, hint), hint);
    } finally {
      await p.evaluate(undo);
      await originalNode?.evaluate((e: any, old) => { e.style.cssText = old; }, oldStyle);
    }
  }
  if (screen === "flow-from" || screen === "flow-answer" || screen === "flow-links" || screen === "flow-copy") {
    const answers = screen === "flow-from" || screen === "flow-answer";
    const measure = () => answers ? answerLayout(p) : copyLayout(p, screen);
    findings.push(...await measure());
    if (screen === "flow-from") {
      await p.evaluate(`{
        const area = ${target};
        const add = area.querySelector('[data-l12-prefill-add]');
        const heads = '<div id="t120-fault"><div>Link word</div><div>Answer</div></div>';
        if (add && add.checkVisibility()) add.insertAdjacentHTML('beforebegin', heads);
        else area.insertAdjacentHTML('afterbegin', heads);
      }`);
      try {
        record(alignment, "show heads without a row", await measure(), "heads without a link answer row");
      } finally { await p.evaluate(undo); }
    } else {
      const item = answers ? answerLabel(p) : copyButtons(p, screen).first();
      const change = answers ? "move Link answers below heads" : "move Copy below its box";
      if (!await item.isVisible()) findings.push({ rule: alignment, says: "missing target for " + change });
      else {
        const style = await item.evaluate((e: any) => {
          const old = e.style.cssText;
          e.style.setProperty("transition", "none", "important");
          e.style.setProperty("position", "relative", "important");
          e.style.setProperty("top", "100px", "important");
          return old;
        });
        try {
          record(alignment, change, await measure(), answers ? "Link answers not above heads" : "Copy link centres over 2 px apart");
        } finally { await item.evaluate((e: any, old) => { e.style.cssText = old; }, style); }
      }
    }
  }
  if (screen === "flow-links" || screen === "flow-copy") {
    const cards = shot === "flow-links-duplicate" ? 2 : shot === "flow-links-limit" ? 21 : 1;
    const layout = await siteLayout(p, screen, cards);
    findings.push(...layout);
    if (!layout.some(f => f.says.includes("expected each site"))) {
      const boxes = siteBoxes(p, screen);
      if (screen === "flow-links") {
        const first = boxes.first(), url = await first.inputValue();
        const wrong = new URL(url);
        wrong.hostname = "three.test";
        await first.evaluate((e: any, value) => { e.value = value; }, wrong.href);
        try {
          record("Look", "put another site's address under the label", await siteLayout(p, screen, cards), "expected each site");
        } finally { await first.evaluate((e: any, old) => { e.value = old; }, url); }
      }
      const second = screen === "flow-links" ? boxes.nth(1) : boxes.nth((await testLinkBoxes(p))[1]!.index);
      const style = await second.evaluate((e: any) => {
        const old = e.style.cssText;
        e.style.setProperty("transition", "none", "important");
        e.style.setProperty("position", "relative", "important");
        e.style.setProperty("top", "12px", "important");
        return old;
      });
      try {
        await frame(p);
        record("Look", "increase one site label gap in the first card", await siteLayout(p, screen, cards), "different site label gaps");
      } finally { await second.evaluate((e: any, old) => { e.style.cssText = old; }, style); }
    }
  }
  if (screen === "flow-copy") {
    findings.push(...await validityWords(p), ...await linkColours(p));
    for (const words of ["valid", "7 days"]) {
      await flow(p).evaluate((e: any, text) => {
        const extra = e.ownerDocument.createElement("div");
        extra.id = "t120-fault";
        extra.textContent = text;
        e.prepend(extra);
      }, words);
      try {
        record("Words", "repeat " + words, await validityWords(p), `expected "${words}" once`);
      } finally { await p.evaluate(undo); }
    }
    const boxes = await testLinkBoxes(p);
    if (boxes.length >= 2) {
      const item = urls(p).nth(boxes[0]!.index);
      // Both colours are approved individually. They must still agree across sites.
      const style = await item.evaluate((e: any, other) => {
        const old = e.style.cssText;
        e.style.setProperty("transition", "none", "important");
        e.style.setProperty("color", other === "rgb(27, 58, 92)" ? "#2A5D93" : "#1B3A5C", "important");
        return old;
      }, boxes[1]!.colour);
      try {
        record("Look", "change one test link text colour", await linkColours(p), "different test link text colours");
      } finally { await item.evaluate((e: any, old) => { e.style.cssText = old; }, style); }
    }
  }
  for (const rule of rules) {
    if (rule === "One place" || rule === "Minimal") {
      const one = rule === "One place";
      const change = one ? "duplicate an editable setting" : "move a common control below window";
      if (one && unloaded && !await editableSetting(p).count()) {
        await flow(p).evaluate((e: any) => e.insertAdjacentHTML("afterbegin",
          '<div id="t120-fault"><input name="report_name" value="One"><input name="report_name" value="Two"></div>'));
        try {
          await frame(p);
          record(rule, "show two report name fields before loading", twice(await settings(p)), "reportname");
        } finally { await p.evaluate(undo); }
        continue;
      }
      const item = one ? editableSetting(p) : common[0];
      if (!item || !await item.isVisible()) {
        findings.push({ rule, says: "missing target for " + change + ": " + item });
        continue;
      }
      const key = one ? (await settings(p, item))[0]! : "";
      if (one) await item.evaluate((e: any) => {
        const copy = e.cloneNode(true); copy.id = "t120-fault"; e.after(copy);
      });
      else await item.evaluate((e: any) => {
        e.dataset.was = e.style.cssText;
        e.style.setProperty("transition", "none", "important");
        e.style.setProperty("position", "relative", "important");
        e.style.setProperty("top", "150vh", "important");
      });
      try {
        if (one) {
          const expected = twice([...keys, key]).find(isNew);
          record(rule, change, twice(await settings(p)), expected?.says);
        } else {
          await frame(p);
          record(rule, change, await fit(p, [item]), JSON.stringify(String(item)));
        }
      } finally {
        if (one) await p.evaluate(undo);
        else await item.evaluate((e: any) => { e.style.cssText = e.dataset.was; delete e.dataset.was; });
      }
      continue;
    }
    const funnel = rule === "Funnel editor";
    const [change, html, detail] = funnel ? ["extra funnel tab", "", "Extra"] as const : faults[rule];
    const tab = visible(p, tabsAt).first();
    if (funnel && !await tab.isVisible()) {
      findings.push({ rule, says: "missing funnel tab for " + change });
      continue;
    }
    if (funnel) await tab.evaluate((el: any) => {
      const copy = el.cloneNode(false); copy.id = "t120-fault"; copy.textContent = "Extra"; el.after(copy);
    });
    else await p.evaluate(`{${target}.insertAdjacentHTML('afterbegin',${JSON.stringify('<div id="t120-fault">' + html + '</div>')})}`);
    try {
      record(rule, change, await judge(p, region), detail);
    } finally { await p.evaluate(undo); }
  }
}

async function closed(p: Page) {
  const list = await rows(p).evaluateAll((els: any[]) => els.map(e => {
    const r = e.ownerDocument.createRange(), lines = new Set<number>();
    const walker = e.ownerDocument.createTreeWalker(e, 4);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.data.trim() || !node.parentElement?.checkVisibility({
        contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true,
      })) continue;
      r.selectNodeContents(node);
      for (const b of r.getClientRects()) if (b.width && b.height) lines.add(Math.round(b.y + b.height / 2));
    }
    return { text: e.innerText.trim(), heights: [...lines] };
  }));
  // Back may also name its destination in the summary.
  same("screen names in page order", list.map(r => r.text.match(/Welcome|Step \d+/)?.[0]), names);
  check(list.every(r => r.heights.length && Math.max(...r.heights) - Math.min(...r.heights) < 6), "one line per screen", list);
  same("no screen fields open", await visibleScreenFields(p).count(), 0);
}
async function unchanged(p: Tab, fixture: Fixture) {
  same("nothing written", writes(p), []);
  same("stored settings", await read(fixture), fixture.before);
}
async function checkpoint(p: Page) {
  same("Name in reports", await report(p).inputValue(), "Checkpoint");
  await originalCondition(p);
}
async function stay(p: Tab) {
  p.removeAllListeners("dialog");
  const dialogs: string[] = [];
  p.on("dialog", async d => { dialogs.push(d.type() + " " + d.message()); await d.dismiss(); });
  const url = p.url();
  console.log("BEFORE BACK " + await p.evaluate(() => { const d = document as any, b = d.querySelector("[data-l12-save]"); return JSON.stringify({ save: b && { off: b.disabled, busy: b.ariaBusy, unsaved: typeof b.unsaved === "function" ? (() => { try { return b.unsaved(); } catch (e) { return String(e); } })() : "no guard" }, press: navigator.userActivation.hasBeenActive, hash: location.hash, frames: window.frames.length }); }));
  await p.goBack({ waitUntil: "commit" }).catch(e => { if (!dialogs.length) throw e; });
  check(dialogs.some(d => /^beforeunload|^confirm.*(unsaved|leave|discard|changes)/i.test(d)), "asked before leaving", dialogs);
  same("stayed", p.url(), url);
}
async function saveTwice(p: Tab, f: Fixture) {
  const hold = latch();
  let arrived = false;
  f.stage.hook.beforeReply = async req => { if (isWrite(req)) { arrived = true; await hold.wait; } };
  try {
    await saveSettings(p).click();
    await until("server holding first save", () => arrived, () => p.sent);
    const box = await saveSettings(p).boundingBox();
    check(box, "Save still there", await seen(p));
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await frame(p);
    check(writes(p).length === 1, "one write pending", writes(p));
    const first = responseToSave(p);
    hold.release();
    const reply = await first;
    check(reply.ok(), "save accepted", [reply.status(), await reply.text()]);
    await settled(p);
  } finally { hold.release(); delete f.stage.hook.beforeReply; }
  await reload(p);
  same("one write", writes(p).length, 1);
  await closed(p);
  await openRow(p, 18);
  await checkpoint(p);
  same("address", await address(p).inputValue(), "midway");
  same("only two edits", await read(f), changed(f, { name: "Checkpoint", address: "midway" }));
}

// Each list of states continues in the same document. The base shots already
// include the empty names, open screen and condition, typed answer and made links.
type State = [string, (p: Tab) => Promise<void>];
const states: Partial<Record<Screen, State[]>> = {
  "flow-list": [["draft", async p => {
    await openRow(p, 2);
    await (await reveal(at(p, 2), "[name=quiz_end]", /quiz|more/i)).check();
    await closeRow(p, 2);
  }]],
  "flow-screen": [
    ["draft", async p => { await report(p).fill("Checkpoint"); }],
    ["refused", async p => {
      await address(p).fill("start");
      await saveSettings(p).click();
      await message(p, /Step 18/i, /address/i);
    }],
    ["timeout", async p => {
      await address(p).fill("");
      await unanswered(p, "save");
      await checkpoint(p);
    }],
  ],
  "flow-condition": [
    ["draft", async p => {
      if (await backChoices(p).count()) await backChoices(p).last().click();
      else await named(rangeRule(p), "rule_value").selectOption({ label: "No" });
    }],
    ["two", addCondition],
  ],
  "flow-progress": [
    ["empty", async p => { await days(p).fill(""); }],
    ["refused", async p => { await saveSettings(p).click(); await message(p, /365/); }],
  ],
  "flow-from": [["draft", async p => {
    await scalar(p, "ads").click();
    await (await extraIds(p)).fill("fbx2");
  }]],
  "flow-names": [["draft", async p => { await (await showNames(p)).first().fill("Spring A"); }]],
  "flow-test": [["fresh", async p => {
    await unfoldOptions(p, "flow-test");
    await scalar(p, "fresh").click();
  }]],
};

for (const width of widths) describe(`${width}px`, () => {
  for (const group of [...screens, "long" as const, ...Object.keys(repairShots) as RepairState[]]) describe(group + " at " + width, () => {
    const views: [Screen, string, State[1]?][] = [];
    if (group === "long") views.push(["flow-list", "flow-list-long"], ["flow-screen", "flow-screen-long"]);
    else if (isRepair(group)) views.push([repairShots[group][1], group]);
    else {
      views.push([group, group]);
      for (const [state, act] of states[group] ?? []) views.push([group, group + "-" + state, act]);
    }
    const results = new Map<string, Finding[]>();
    beforeAll(async () => {
      await fresh(width, async (p, f) => {
        let common: Locator[] = [];
        for (const [screen, shot, act] of views) {
          const findings: Finding[] = [];
          results.set(shot, findings);
          let pictured = false;
          try {
            check(await flow(p).isVisible(), "missing Flow panel", shot);
            if (isRepair(shot)) {
              common = await openRepair(p, f, shot, findings);
              await frame(p);
            } else if (shot === "flow-screen-long") {
              const row = rows(p).nth(1);
              await visible(row, "summary, [aria-expanded], [data-l12-screen-name]").first().click();
              await frame(p);
              common = ["report_name", "back", "address"].map(key => named(row, key));
              common.push(visible(row, "[data-l12-show-add], [data-l12-rule]").first());
            } else if (!act) common = await openView(p, screen, findings);
            else {
              await act(p);
              await frame(p);
              if (shot === "flow-condition-two") {
                const item = at(p, 18);
                common = [matchButtons(item).first(), matchButtons(item).last(), ...await visible(item, "[data-l12-rule] :is(select,input)").all()];
              }
            }
            await p.evaluate("document.fonts.ready.then(()=>true)");
            await picture(p, shot);
            pictured = true;
            await design(p, screen, width, shot, common, findings, f.screenNames);
          } catch (error) {
            findings.push({ rule: "Clear", says: shot + " | " + String(error) + " | saw " + JSON.stringify(await seen(p)) });
            if (!pictured) await picture(p, shot);
          }
        }
      }, group === "flow-condition-list" ? "two" : group === "long" ? "long" : isAnswerState(group) && answerStates[group].many ? "eight"
        : Object.hasOwn(longRefusals, group) ? "long-refusal"
        : group === "flow-condition-limit" ? "conditions" : group === "flow-links-limit" ? "links" : group === "flow-answer-limit" ? "answers"
        : ["flow-condition-between", "flow-condition-range-empty", "flow-condition-number-empty"]
        .includes(group) ? "number" : "normal", true);
    }, 60_000);
    for (const [, shot] of views) for (const rule of rules) it(`Design ${rule} ${shot} ${width}`, () => {
      same(rule, results.get(shot)?.filter(f => f.rule === rule || f.rule === "Clear"), []);
    });
    if (isRepair(group)) it(`T120 row ${repairShots[group][0]} ${group} ${width}`, () => {
      same(group, results.get(group), []);
    });
    if (group === "long") it("T120 row 3 full screen name closed and open " + width, () => {
      for (const [, shot] of views) same(shot, results.get(shot)?.filter(f => f.rule === alignment || f.rule === "Clear"), []);
    });
  });

  const row = (name: string, run: Case, seed: Seed = "normal") =>
    it(name + " " + width, () => fresh(width, run, seed), 120_000);
  for (const action of ["opening", "preflight", "save", "link"] as const) {
    for (const fault of ["unread", "long", "nonJSON", "offline"] as const) {
      row("T120 row 1 " + action + " " + fault, (p, f) => failureCase(p, f, action, fault));
    }
  }
  row("T120 row 1 exactly 40 click ID characters save", async (p, f) => {
    await fromLink(p, false);
    await scalar(p, "ads").click();
    const id = "a_12".repeat(10);
    await (await extraIds(p)).fill(id);
    await save(p);
    await verifySaved(p, f, { ...f.before, ads: { extra_click_ids: [id] } });
    await fromLink(p, false);
    same("40 characters after reload", await (await extraIds(p)).inputValue(), id);
  });
  for (const fault of ["clickId", "unknown", "large", "unknown422", "unknown409", "nonJSON200"] as const)
    row("T120 row 1 save " + fault, (p, f) => failureCase(p, f, "save", fault));
  row("T120 row 1 save 422 with unknown code on remember.days", (p, f) =>
    failureCase(p, f, "save", "unknown422", undefined, { path: "remember.days", code: "unknown_flow_issue" }));
  // Also check the response mapping independently of local validation.
  for (const [code, path] of [
    ["duplicate_ab_version", "ab_names[1].variant"], ["duplicate_quiz_end", "screens[1].quiz_end"],
    ["duplicate_screen_section", "screens[1].section"], ["too_many_ab_names", "ab_names"],
    ["too_many_screens", "screens"], ["too_many_screen_rule_conditions", "screens[1].show_when.conditions"],
  ] as const) row("T120 row 3 server refusal for " + code, async (p, f) => {
    const line = code === validation["flow-condition-limit"][0] ? refusals["flow-condition-limit"] : notSaved;
    await failureCase(p, f, "save", "unknown", undefined, { code, path });
    const status = notice(p);
    same("4xx refusal", await refusalWords(p, line), []);
    const html = await status.innerHTML();
    try {
      await status.evaluate((e: any, line) => { e.textContent = line; }, notConfirmed);
      await frame(p);
      const red = (await refusalWords(p, line)).find(f => f.says.includes(notConfirmed));
      check(red, "Words missed an unconfirmed line after " + code, await seen(flow(p)));
      noteBreak("Words", "flow-progress " + width + " replace refusal for " + code + " with unconfirmed", red.says);
    } finally { await status.evaluate((e: any, html) => { e.innerHTML = html; }, html); }
  });
  for (const fault of ["noSite", "noKey", "offer", "other400", "empty"] as const)
    row("T120 row 1 link " + fault, (p, f) => failureCase(p, f, "link", fault));
  row("T120 row 1 unconfirmed save retries the same draft without storing twice",
    (p, f) => lostFlowAnswer(p, f, true, "unchanged"));
  row("T120 row 3 Look at the gap after each plus", async p => {
    const gaps: Record<string, number> = {};
    for (const [screen, selector, label] of [
      ["flow-condition", "[data-l12-show-add]", "Add condition"],
      ["flow-links", "[data-l12-add]", "Add a link"],
      ["flow-from", "[data-l12-prefill-add]", "Add answer"],
    ] as const) {
      await openView(p, screen);
      const add = visible(screen === "flow-condition" ? at(p, 18) : flow(p), selector);
      gaps[label] = await plusGap(add, label);
      if (screen === "flow-from") {
        const normal = plusLayout(gaps);
        const original = await add.evaluate((e: any) => {
          const old = e.innerHTML;
          e.textContent = "+\u00a0\u00a0\u00a0\u00a0Add answer";
          return old;
        });
        try {
          await frame(p);
          const altered = { ...gaps, [label]: await plusGap(add, label) };
          const red = plusLayout(altered).find(f => !normal.some(old => old.says === f.says));
          check(red, "Look missed the wider gap after +", { gaps, altered });
          noteBreak("Look", "flow-from " + width + " widen gap after +", red.says);
        } finally { await add.evaluate((e: any, html) => { e.innerHTML = html; }, original); }
        same("Look", normal, []);
      }
    }
  });
  row("T120 row 2 Opened with Back stores No then Yes", async (p, f) => {
    for (const label of ["No", "Yes"]) {
      await showScreen(p);
      const bar = backChoices(p);
      same("joined bar before choosing " + label, await backLayout(p, label === "No" ? "Yes" : "No"), []);
      await bar.filter({ hasText: label }).click();
      same("picked " + label, await backLayout(p, label), []);
      await save(p);
      const expected = structuredClone(f.before);
      expected.screens[1].show_when.conditions[0].value = label.toLowerCase();
      await verifySaved(p, f, expected);
      await showScreen(p);
      same("reloaded " + label, await backLayout(p, label), []);
    }
  });
  row("T120 row 2 two personal answers stay a list", async (p, f) => {
    await selectPlan(p);
    same("personal choices", await planLayout(p), []);
    await save(p);
    const expected = structuredClone(f.before);
    expected.screens[1].show_when.conditions = [{ when: "plan", op: "eq", value: "plan1" }];
    await verifySaved(p, f, expected);
    await showScreen(p);
    same("personal choices after reload", await planLayout(p), []);
  }, "two");
  row("T120 row 1 lost answer reconciles the committed write", (p, f) => lostFlowAnswer(p, f, false));
  row("T120 row 1 refused reread keeps the reverted draft dirty until retry", (p, f) => lostFlowAnswer(p, f, true));
  row("T120 row 2 one change clears Saved", (p, f) => changeAfterFlowSave(p, f, false));
  row("T120 row 2 days and Save settings lock until Saved, then one change clears Saved", (p, f) => changeAfterFlowSave(p, f, true));
  row("T120 row 1 one Save settings on every Flow tab before and after editing", oneSavePerTab);
  row("T120 row 1 one write stores days and screen name and preserves another window's codes", combinedSave);
  for (const timeout of [false, true]) {
    row("T120 row 2 days lock during save and " + (timeout ? "survive timeout and retry" : "settle on reply"),
      (p, f) => saveDays(p, f, timeout));
  }
  row("T120 row 2 Stay here, All match and Any match retain their values", choiceNames);
  for (const op of ["in", "not_in"] as const) {
    row("T120 row 1 " + (op === "in" ? "one of" : "not one of") + " saves No alone by name and switch",
      (p, f) => saveAnswers(p, f, op));
  }
  row("T120 row 5 unanswered Make test link gives notice and allows retry", async (p, f) => {
    await testLinks(p);
    await unanswered(p, "link");
    same("no test link before retry", await displayedLinks(p), []);
    const links = await generate(p);
    same("retry makes both links", (await displayedLinks(p)).sort(), links.sort());
    await unchanged(p, f);
  });
  row("T120 row 3 purple when on the closed row", async p => {
    const row = rows(p).nth(17);
    same("when on Step 18", await row.getByText(/^when$/i).filter({ visible: true }).count(), 1);
    same("Look", (await judge(p, { root: flowRoot })).filter(f => f.rule === "Look" && f.says.includes('"when"')), []);
  });
  if (width === 1280) row("T120 row 4 refusal beside Save settings", async p => {
    await progress(p);
    await days(p).fill("");
    await saveSettings(p).click();
    await message(p, /365/);
    same(alignment, await refusalLayout(p), []);
  });
  row("T120 row 4 Remember ads hint", async p => {
    await fromLink(p, false);
    same("Words", await hintBelow(flow(p), "Remember ads", adHint), []);
  });
  row("T120 row 5 test link outputs only after making links", async p => {
    await testLinks(p);
    const before = await testOutputs(p, false);
    const links = await generate(p);
    same("test link addresses", (await displayedLinks(p)).sort(), links.sort());
    same("Controls", [...before, ...await testOutputs(p, true)], []);
  });
  for (const feature of ["ads", "codes", "test_all", "remember"] as const) {
    row(`T120 row 1 turn on ${feature} with Save settings`,
      (p, f) => saveFeature(p, f, feature), feature === "remember" ? "off" : "normal");
    row(`T120 row 1 turn off stored ${feature} with Save settings`, async (p, f) => {
      await checkFeature(p, feature, "45");
      await scalar(p, feature).click();
      await frame(p);
      same(feature + " switched off", await scalar(p, feature).isChecked(), false);
      await save(p);
      const expected = structuredClone(f.before);
      delete expected[feature];
      await verifySaved(p, f, expected);
      same(feature + " off after reload", await (await featurePanel(p, feature)).isChecked(), false);
      if (feature === "remember") await uneditable(p);
    }, "stored");
  }
  row("T120 row 1 screen name alone preserves ads, IDs, codes, test visits and progress", async (p, f) => {
    await editName(p);
    await save(p);
    await verifySaved(p, f, changed(f, { name: "Checkpoint" }));
    for (const key of ["remember", "ads", "codes", "test_all"] as const) await checkFeature(p, key, "45");
  }, "stored");
  row("T120 row 2 latest test links survive a late reply", latestLinks);
  row("T120 row 3 closed rows reflect stored settings", async p => {
    await closed(p);
    await summaries(p);
  }, "end");
  row("T120 row 3 closed rows follow edits before saving", draftSummaries);
  row("T120 row 4 Screen links tab", async p => {
    await openView(p, "flow-links");
    same("Words", await tabWords(p), []);
  });
  row("T120 row 4 Start fresh hint", async p => {
    await testLinks(p);
    await unfoldOptions(p, "flow-test");
    same("Words", await hintBelow(await freshArea(p), "Start fresh", resetHint), []);
  });
  row("T120 row 4 folding row padding", async p => {
    await openRow(p, 18);
    same("Look", await foldPadding(p), []);
  });
  row("T120.1 row 1 closed list", async p => {
    await closed(p);
    same("Minimal", await fit(p, [remember(p), days(p), rows(p).first()]), []);
    check(!await makeLink(p).isVisible() && !await scalar(p, "mark").count() &&
      !await scalar(p, "force_offer").count(), "test links folded", await seen(flow(p)));
    same("remember on", await remember(p).isChecked(), true);
    same("stored days", await days(p).inputValue(), "45");
  });
  row("T120.1 row 2 every screen opens independently", async p => {
    for (let n = 1; n <= 42; n++) {
      await openRow(p, n);
      await screenSettings(p, n);
      await closeRow(p, n);
    }
  });
  row("T120.1 row 3 opening and closing is clean", async (p, f) => {
    await openRow(p, 18);
    check(await saveSettings(p).isDisabled(), "SAVE off when open", await seen(p));
    await closeRow(p, 18);
    await closed(p);
    check(await saveSettings(p).isDisabled(), "SAVE off when closed", await seen(p));
    await unchanged(p, f);
  });
  sequence(width, [
    ["T120.1 row 4 keep draft and condition", async (p, f) => {
      await openRow(p, 18);
      await report(p).fill("Checkpoint");
      await closeRow(p, 18);
      await openRow(p, 42);
      await openRow(p, 18);
      await checkpoint(p);
      await unchanged(p, f);
    }],
    ["T120.1 row 5 Back asks", async (p, f) => { await stay(p); await checkpoint(p); await unchanged(p, f); }],
    ["T120.1 row 6 duplicate address", async (p, f) => {
      await address(p).fill("start");
      await saveSettings(p).click();
      await message(p, /Step 18/i, /address/i);
      same("duplicate address refusal", await refusalWords(p, refusals["flow-screen-refused"]), []);
      await retryReady(p);
      await checkpoint(p);
      same("draft address", await address(p).inputValue(), "start");
      same("duplicate not stored", await read(f), f.before);
    }],
    ["T120.1 row 7 save once and reload", async (p, f) => {
      await address(p).fill("midway"); await closeRow(p, 18);
      p.sent.length = 0;
      await saveTwice(p, f);
    }],
  ]);
  row("T120.1 row 8 stale editor", conflict);
  row("T120 row 4 copy West, reload, paste and save", recoverConflict);
  row("T120.2 row 1 all settings and choices", inventory);
  row("T120.2 row 2 controls through all folds", async p => {
    const bad: Obj[] = [];
    for (const screen of screens) {
      await reload(p);
      await openView(p, screen);
      await unfoldOptions(p, screen);
      const faults = [...await judge(p, { root: flowRoot }), ...await flowControls(p), ...await siteLayout(p, screen)];
      for (const fault of faults) if (["Controls", "Look", "Phone and computer", "Clear"].includes(fault.rule))
        bad.push({ screen, ...fault });
    }
    same("all controls", bad, []);
  });
  sequence(width, [
    ["T120.2 row 3 turn off", async p => {
      await progress(p); await toggle(p, false); await uneditable(p);
    }],
    ["T120.2 row 4 turn on", async (p, f) => {
      await toggle(p, true);
      same("days restored", await days(p).inputValue(), "45");
      check(await days(p).isEditable(), "days editable", await seen(p));
      await unchanged(p, f);
    }],
    ["T120.2 row 5 empty days rejected", async (p, f) => {
      await days(p).fill(""); await saveSettings(p).click();
      await message(p, /\b1\b/, /365/, /whole|integer/i, /day/i);
      same("still empty", await days(p).inputValue(), "");
      same("45 stored", await read(f), f.before);
    }],
    ["T120.2 row 6 save twelve days", async (p, f) => {
      await days(p).fill("12"); await save(p); await reload(p); await progress(p, false, "12");
      same("12 after reload", await days(p).inputValue(), "12");
      same("only days", await read(f), changed(f, { days: 12 }));
    }],
  ]);
  sequence(width, [
    ["T120.2 row 7 two signed addresses", async (p, f) => {
      f.links = await generate(p);
      same("enabled sites", f.links.map(link => new URL(link).hostname).sort(), ["one.test", "two.test"]);
      const tokens = f.links.map(link => new URL(link).searchParams.get("lg_test"));
      check(tokens[0] && tokens[0] === tokens[1], "one nonempty lg_test", tokens);
      same("addresses on screen", (await displayedLinks(p)).sort(), [...f.links].sort());
    }],
    ["T120.2 row 8 Copy each", async (p, f) => {
      same("addresses to copy", f.links.length, 2);
      const copies: string[] = [];
      for (const url of f.links) {
        const before = f.requests.length;
        await copy(p, url);
        copies.push(url);
        same("clipboard", await p.evaluate("window.__copied"), copies);
        await frame(p);
        same("Copy sends nothing", f.requests.slice(before), []);
      }
    }],
  ]);
  row("T120.2 row 9 stored off after delayed reads", async (p, f) => {
    await delayedProgress(p, f);
    await uneditable(p);
    await unchanged(p, f);
  }, "off");
});

// Each unrelated case gets its own database, browser and quote. One sequence keeps the
// very same document, including edits that the validation error must leave alone.
const apiFlow = "/dyn/l12/flow";
const opened = "dyn:l12:opened_with_back";
type Fixture = Awaited<ReturnType<typeof setup>>;
type Case = (p: Tab, f: Fixture) => Promise<void>;
type Seed = "two" | "normal" | "off" | "stored" | "end" | "long" | "number" | "eight" | "long-refusal" | "links" | "answers" | "conditions";
const eightAnswers = Array.from({ length: 8 }, (_, i) => "Option " + (i + 1));
async function setup(stage: Stage, seed: Seed) {
  const sections: string[] = [];
  const screenNames = names.map((name, i) => seed === "long" && i === 1 ? longName :
    seed === "long-refusal" && i === 17 ? refusalName : name);
  for (const [i, name] of names.entries()) {
    const email = { type: "EmailInputQuestion", question_id: "q_email", question_key: "email",
      internal_field: "email", answer_type: "string", props: { label: "Email" } };
    const rating = { type: "NumberInputQuestion", question_id: "q_rating", question_key: "rating",
      internal_field: "rating", answer_type: "number", props: { label: "Rating" } };
    const questions: Obj[] = !i ? [email] : (seed === "number" || seed === "long-refusal") && i === 1 ? [rating] : [];
    if (seed === "answers" && i >= 1 && i <= 20) {
      const key = "rating" + i;
      questions.push({ ...rating, question_id: "q_" + key, question_key: key, internal_field: key, props: { label: "Rating " + i } });
    }
    if ((seed === "eight" || seed === "two") && i === 1) questions.push({
      type: "ButtonAnswerGroup", question_id: "q_plan", question_key: "plan", internal_field: "plan",
      answer_type: "enum", props: { label: "Plan", auto_advance: false },
      choices: eightAnswers.slice(0, seed === "eight" ? 8 : 2).map((label, i) => ({ label, value: "plan" + i, analytics_id: "plan" + i })),
    });
    sections.push(await stage.section(screenNames[i]!,
      [words(name, i + 1), ...questions, next(i + 1)]));
  }
  const q = await stage.funnel("Spring", sections[0]!, sections.slice(1));
  // A second version with exactly the same placements, for the two report names.
  const experiment = await stage.send("POST", "/funnels/" + q.funnel + "/experiments", {});
  await stage.send("POST", "/experiments/" + experiment.public_id + "/start", {});
  await stage.send("POST", "/variants/" + q.variant + "/fork", {});
  for (const site of ["one", "two", "three"]) stage.link(site, q.id, "spring", site !== "three");
  const path = apiFlow + "?quote_id=" + q.id;
  const before: Obj = {
    v: 1, ...(seed !== "off" && { remember: { days: 45 } }),
    ...(seed === "stored" && { ads: { extra_click_ids: ["fbx2"] }, codes: true, test_all: true }),
    links: [{ id: "k1", section: sections[37], who: "returning" }],
    screens: [
      { section: sections[0], address: "start" },
      { section: sections[17], show_when: { match: "all", conditions: [{ when: opened, op: "eq", value: "yes" }] } },
      { section: sections[37], back: sections[0] },
      ...(seed === "end" ? [{ section: sections[21], quiz_end: true }] : []),
    ],
  };
  // Fill to the supported limit. The operator adds the one extra row in the editor.
  if (seed === "conditions") {
    for (let n = 2; n <= 20; n++) before.screens[1].show_when.conditions.push({
      when: "email", op: "neq", value: "option" + n + "@example.test",
    });
  }
  if (seed === "links") before.links = sections.slice(0, 20).map((section, i) =>
    ({ id: "k" + (i + 1), section, who: "returning" }));
  if (seed === "answers") {
    const questions: Obj[] = (await stage.send("GET", path)).questions;
    same("distinct questions for 21 link answers", new Set(questions.map(q => q.id)).size, 21);
    before.prefill = questions.slice(0, 20).map((q, i) => ({ param: "key" + i, question: q.id }));
  }
  const initialSave = await stage.send("PUT", path, before);
  const initial = await stage.send("GET", path);
  same("fixture", initial.settings, before);
  same("placed once", initial.screens.map((s: Obj) => s.public_id), sections);
  same("two active versions", initial.versions.length, 2);
  return { stage, path, before, initial, initialSave, sections, screenNames, url: q.edit + "#tab=dyn-flow",
    links: [] as string[], requests: [] as string[], replies: [] as string[] };
}
const read = async (f: Fixture) => (await f.stage.send("GET", f.path)).settings;
function changed(f: Fixture, edit: { name?: string; address?: string; days?: number }) {
  const expected = structuredClone(f.before);
  if (edit.name) expected.screens[1].report_name = edit.name;
  if (edit.address) expected.screens[1].address = edit.address;
  if (edit.days) expected.remember.days = edit.days;
  return expected;
}
async function start(width: number, seed: Seed = "normal", measuring = false) {
  const stage = await openStage({ seedOffers: false, usVisitor: true, ordinaryBrowser: true, runtimeAssets: true });
  try {
    const f = await setup(stage, seed);
    const p = await editor(f, width, measuring);
    return { f, p };
  } catch (e) { await stage.close(); throw e; }
}
async function fresh<T>(width: number, body: (p: Tab, f: Fixture) => Promise<T>, seed: Seed = "normal", measuring = false) {
  const { p, f } = await start(width, seed, measuring);
  try { return await body(p, f); }
  catch (error) { throw diagnostic(error, p, f); }
  finally { await f.stage.close(); }
}
function diagnostic(error: unknown, p: Tab, f: Fixture) {
  return new Error(String(error) + " | " + JSON.stringify({ url: p.url(), errors: p.said, dialogs: p.asked,
    writes: p.sent, requests: f.requests.filter(s => s.includes(apiFlow)), replies: f.replies.filter(s => s.includes(apiFlow)) }));
}
function sequence(width: number, cases: [string, Case][]) {
  describe.sequential(cases[0]![0].split(" row")[0] + " sequence " + width, () => {
    let state: Awaited<ReturnType<typeof start>>;
    beforeAll(async () => { state = await start(width); }, 60_000);
    afterAll(async () => { await state?.f.stage.close(); }, 30_000);
    for (const [name, run] of cases) it(name + " " + width, async () => {
      const { p, f } = state;
      try { await run(p, f); }
      catch (e) { throw diagnostic(e, p, f); }
    }, 45_000);
  });
}
const isWrite = (r: { path: string; method: string }) => r.path.includes(apiFlow) && r.method !== "GET";
const writes = (p: Tab) => p.sent.filter(isWrite);
const frame = (p: Page) => p.evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))");
function latch() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}
async function until(what: string, ok: () => boolean | Promise<boolean>, observed: () => unknown, ms = 6000) {
  const end = Date.now() + ms;
  do {
    if (await ok()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  } while (Date.now() < end);
  check(false, what, await observed());
}
async function editor(f: Fixture, width: number, measuring = false) {
  const p = await f.stage.open(width, width === 390 ? 844 : 900);
  p.setDefaultTimeout(6000);
  p.setDefaultNavigationTimeout(20_000);
  p.on("request", r => f.requests.push(r.method() + " " + r.url()));
  p.on("response", r => f.replies.push(r.status() + " " + r.url()));
  // A real previous document, without opening another CMS screen.
  await p.goto("data:text/html,<title>Before Spring</title>Previous");
  if (measuring) {
    // Wait for the real read, not for a particular control that the old UI may lack.
    const [reply] = await Promise.all([
      p.waitForResponse(r => r.url().includes(apiFlow) && r.request().method() === "GET"),
      p.goto(f.url, { waitUntil: "load" }),
    ]);
    await reply.finished();
    await frame(p);
  } else {
    await p.goto(f.url, { waitUntil: "load" });
    await ready(p);
  }
  return p;
}
const flowRoot = '.lg-qpanel[data-panel="dyn-flow"]';
const tabsAt = ".lg-qtabs .lg-qgroup";
const topBar = (p: Page) => p.locator(".lg-editor-head").first();
const flow = (p: Page) => p.locator(flowRoot);
const visible = (root: Page | Locator, selector: string) => root.locator(selector).filter({ visible: true });
async function ready(p: Page) {
  await flow(p).waitFor({ state: "visible" });
  await p.locator("[data-l12-screen]").nth(41).waitFor({ state: "attached" });
  await frame(p);
}
async function reload(p: Page) {
  await p.reload({ waitUntil: "load" });
  await ready(p);
}
const saveSettings = (p: Page) => flow(p).getByRole("button", { name: "Save settings", exact: true }).filter({ visible: true });
const responseToSave = (p: Page) => p.waitForResponse(r => r.url().includes(apiFlow) && r.request().method() === "PUT");
const controlReady = async (control: Locator) => await control.getAttribute("aria-busy") !== "true";
async function settled(p: Page) {
  const control = saveSettings(p);
  await frame(p);
  await until("save settled", async () => await control.isDisabled() && controlReady(control), () => seen(flow(p)));
}
async function save(p: Page) {
  const control = saveSettings(p);
  const [reply] = await Promise.all([responseToSave(p), control.click()]);
  check(reply.ok(), "save accepted", [reply.status(), await reply.text()]);
  await settled(p);
}
async function message(p: Tab, ...patterns: RegExp[]) {
  const status = async () => [...await visible(flow(p), '[role=status], [role=alert], [data-l12-status], [data-insp-host-status], .error, .alert-error, [aria-live], input:invalid')
    .evaluateAll((es: any[]) => es.map(e => e.validationMessage || e.innerText)), ...p.asked].join(" ");
  await until("notice " + patterns.join(" "), async () => {
    const text = await status();
    return patterns.every(re => re.test(text));
  }, async () => ({ notice: await status(), panel: await seen(flow(p)) }));
  same("short refusal", await refusalWords(p), []);
}

const named = (root: Locator, name: string) => visible(root, '[name="' + name + '"]');
const rows = (p: Page) => visible(flow(p), "[data-l12-screen]");
const at = (p: Page, n: number) => rows(p).filter({ hasText: names[n - 1]! }).filter({
  has: p.locator("[data-l12-screen-name], summary, [aria-expanded]").filter({ hasText: names[n - 1]! }),
}).first();
const report = (p: Page) => named(at(p, 18), "report_name");
const address = (p: Page) => named(at(p, 18), "address");
const visibleScreenFields = (p: Page) => visible(rows(p), "input, select, textarea, [role=switch], [data-l12-show-add]");
const rowHead = (p: Page, n: number) => visible(at(p, n), "summary, [aria-expanded], [data-l12-screen-name]")
  .filter({ hasText: names[n - 1]! }).first();
async function pressRow(p: Page, n: number) {
  await rowHead(p, n).click();
  await frame(p);
}
async function openRow(p: Page, n: number) {
  const item = at(p, n);
  check(!await named(item, "report_name").count(), names[n - 1] + " initially closed", await seen(item));
  await pressRow(p, n);
  await named(item, "report_name").waitFor();
}
async function closeRow(p: Page, n: number) {
  await pressRow(p, n);
  same(names[n - 1] + " closed", await visible(at(p, n), "input, select, textarea, [role=switch], [data-l12-show-add]").count(), 0);
}
async function reveal(scope: Locator, selector: string, caption?: RegExp, findings?: Finding[]) {
  const control = scope.locator(selector).first();
  for (let depth = 0; depth < 5 && !await control.isVisible(); depth++) {
    if (await visible(scope, selector).count()) return visible(scope, selector).first();
    const fold = control.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true }).first();
    if (await fold.count()) await fold.click();
    else if (caption && await button(scope, caption).isVisible()) await button(scope, caption).click();
    else break;
  }
  if (!findings) await control.waitFor({ state: "visible" });
  else if (!await control.isVisible()) findings.push({ rule: "Minimal", says: "missing " + selector });
  return control;
}
async function backBar(p: Page) {
  const rule = rangeRule(p).first();
  await rule.evaluate((e: any) => {
    for (const a of e.getAnimations({ subtree: true })) if (a.transitionProperty) a.finish();
  });
  const choices = await backChoices(p).evaluateAll((els: any[]) => els.map(e => {
    const win = e.ownerDocument.defaultView, s = win.getComputedStyle(e), r = e.getBoundingClientRect();
    const parent = win.getComputedStyle(e.parentElement);
    const state = e.getAttribute("aria-pressed") ?? e.getAttribute("aria-checked");
    const navy = s.backgroundColor === "rgb(27, 58, 92)";
    return { text: e.innerText.trim(), picked: state === null ? navy : state === "true", navy,
      white: s.color === "rgb(255, 255, 255)", joined: e.parentElement === els[0].parentElement,
      border: parseFloat(parent.borderTopWidth) || parseFloat(s.borderTopWidth),
      height: parseFloat(parent.borderTopWidth) ? e.parentElement.getBoundingClientRect().height : r.height,
      top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  }));
  const boxes = await visible(rule, "select").evaluateAll((els: any[]) => els.map(e =>
    ({ name: e.name, value: e.value, height: e.getBoundingClientRect().height })));
  return { choices, boxes };
}

async function backLayout(p: Page, selected: string): Promise<Finding[]> {
  const got = await backBar(p), { choices, boxes } = got;
  const out: Finding[] = [], [a, b] = choices;
  if (choices.length !== 2 || !a || !b || a.text !== "Yes" || b.text !== "No" ||
      !b.joined || !a.border || !b.border || Math.abs(a.right - b.left) > 1 ||
      Math.abs(a.top - b.top) > 0.5 || Math.abs(a.bottom - b.bottom) > 0.5 ||
      boxes.length !== 2 || boxes[0]?.value !== opened || boxes[1]?.value !== "eq")
    out.push({ rule: "Controls", says: "expected joined Yes and No for Opened with Back | saw " + JSON.stringify(got) });
  const heights = [...boxes, ...choices].map(c => c.height);
  if (heights.length !== 4 || Math.max(...heights) - Math.min(...heights) > 0.5)
    out.push({ rule: "Look", says: "expected bar height to match both boxes | saw " + JSON.stringify(got) });
  if (!choices.some(c => c.text === selected) || choices.some(c =>
    c.picked !== (c.text === selected) || c.navy !== c.picked || c.white !== c.picked))
    out.push({ rule: "Look", says: "expected only " + selected + " in white on navy | saw " + JSON.stringify(got) });
  return out;
}

async function selectPlan(p: Page) {
  await showScreen(p);
  const rule = rangeRule(p);
  await named(rule, "rule_field").selectOption("plan");
  const list = visible(rule, "select[name=rule_value]");
  if (await list.count() === 1 && (await list.locator("option").allTextContents()).includes("Option 2"))
    await list.selectOption({ label: "Option 2" });
  return rule;
}

async function planLayout(p: Page): Promise<Finding[]> {
  const lists = await visible(rangeRule(p), "select[name=rule_value]").evaluateAll((els: any[]) => els.map(e => ({
    selected: e.selectedOptions[0]?.label, choices: [...e.options].filter(o => o.value).map(o => o.label),
  })));
  return isDeepStrictEqual(lists, [{ selected: "Option 2", choices: ["Option 1", "Option 2"] }])
    ? [] : [{ rule: "Controls", says: "expected a list with two answers | saw " + JSON.stringify(lists) }];
}

async function originalCondition(p: Page) {
  const item = at(p, 18);
  await reveal(item, "[name=rule_field]", /condition|show when/i);
  const values = await visible(item, "[data-l12-rule] select").evaluateAll((els: any[]) =>
    els.map(e => e.selectedOptions[0]?.textContent.trim()));
  if (await backChoices(p).count()) values.push(...(await backBar(p)).choices.filter(c => c.picked).map(c => c.text));
  same("Opened with Back is Yes", values, ["Opened with Back", "is", "Yes"]);
}
const options = (el: Locator) => el.locator("option").evaluateAll((es: any[]) => es.map(e => e.value as string));
async function screenSettings(p: Page, n: number) {
  const item = at(p, n);
  const fields = visible(item, "input,select,textarea,[role=switch]");
  const order = await fields.evaluateAll((els: any[]) => els.map(e => {
    const r = e.getBoundingClientRect();
    return { name: e.name, x: r.left, y: r.top };
  }).sort((a, b) => a.y - b.y || a.x - b.x));
  check(order[0]?.name === "report_name", "first setting of " + names[n - 1], order);
  same("Name in reports", await named(item, "report_name").count(), 1);
  const back = await reveal(item, "[name=back]", /back|more/i);
  const dest = await back.locator("option").allTextContents();
  same("Back choices for " + names[n - 1], dest.filter(t => !/previous|stay/i.test(t)).sort(),
    names.filter((_, i) => i !== n - 1).sort());
  check(dest.length === 43 && dest.some(t => /previous/i.test(t)) && dest.some(t => /stay/i.test(t)),
    "Previous and Stay choices", dest);
  if (n === 38) same("Step 38 returns to Welcome", await back.locator("option:checked").innerText(), "Welcome");
  const addr = await reveal(item, "[name=address]", /address|more/i);
  same("stored address", await addr.inputValue(), n === 1 ? "start" : "");
  await reveal(item, "[name=quiz_end]", /quiz|more/i);
  await reveal(item, "[data-l12-show-add]", /condition|show when/i);
  if (n === 18) await originalCondition(p);
  same(names[n - 1] + " One place", twice(await settings(p)), []);
}

const aliases = {
  "remember-progress": "remember", "keep-progress-for": "days",
  "keep-ad-details-for-90-days": "ads", "apply-codes-from-the-link-promo-coupon-ref": "codes",
  "treat-every-visit-as-a-test": "test_all", "mark-as-a-test-visit": "mark",
  "force-a-product-offer": "force_offer", "start-fresh-clear-saved-progress-answers-and-timers": "fresh",
  "test-link": "test_link", "who-can-open-it": "who", "audience": "who", "screen": "section",
  "name-in-reports": "report_name", "address-name": "address", "extra-click-id-names": "extra_click_ids",
};
// Compare by binding. A second screen, rule, link row or version is a different owner.
// A native control moved into a catalogue panel still owns its original field.
const inputs = "input:not([type=hidden]),textarea,select,[role=switch]:not(input)";
// A joined bar owns one setting, even when the original select is still mounted but hidden.
const audienceBar = (link: Locator) => visible(link, "button,[role=radio]")
  .filter({ hasText: /^\s*(Returning visitors|Anyone)\s*$/i }).locator("..");
const audience = (link: Locator) => visible(link,
  'select[name=who],select[name=audience],[data-insp-control$="/who-can-open-it"] select,[data-insp-control$="/audience"] select')
  .or(link.getByLabel(/^(Who can open it|Audience)$/i).and(visible(link, "select")))
  .or(audienceBar(link));
async function checkAudience(link: Locator) {
  const control = audience(link);
  same("one audience per link", await control.count(), 1);
  if (await control.evaluate((e: any) => e.tagName === "SELECT")) {
    same("audiences", (await options(control)).sort(), ["anyone", "returning"]);
    same("audience", await control.inputValue(), "returning");
    return;
  }
  const choices = await visible(control, "button,[role=radio]").evaluateAll((els: any[]) => els.map(e => {
    const state = e.getAttribute("aria-pressed") ?? e.getAttribute("aria-checked");
    const picked = state === null ? e.ownerDocument.defaultView.getComputedStyle(e).backgroundColor === "rgb(27, 58, 92)" : state === "true";
    return { text: e.innerText.trim().replace(/\s+/g, " "), picked };
  }));
  same("audiences", choices.map(c => c.text).sort(), ["Anyone", "Returning visitors"]);
  same("audience", choices.filter(c => c.picked).map(c => c.text), ["Returning visitors"]);
}
const matchButtons = (item: Locator) => visible(item, "button").filter({ hasText: /^\s*(All|Any) match\s*$/i });
const backChoices = (p: Page) => visible(rangeRule(p).first(), "button,[role=radio]").filter({ hasText: /^\s*(Yes|No)\s*$/ });
const settingControls = (p: Page) => visible(flow(p), inputs).or(audienceBar(visible(flow(p), "[data-l12-link]")))
  .or(matchButtons(rows(p)).locator("..")).or(backChoices(p).locator(".."));
const editableSetting = (p: Page) => visible(flow(p), "input:not([type=hidden],[readonly],[disabled]),select:not([disabled]),[role=switch]").first();
async function settings(p: Page, controls = settingControls(p)) {
  return controls.evaluateAll((els: any[], { map, inputs }: { map: Record<string, string>; inputs: string }) => els.map(e => {
    const owner = ["screen", "link", "version"].map(k => e.closest("[data-l12-" + k + "]")?.getAttribute("data-l12-" + k) || "").join(" ");
    const ordinals = ["[data-l12-rule]", "[data-l12-prefill-row]"].map(sel => {
      const row = e.closest(sel);
      return row ? [...row.parentElement.children].indexOf(row) + 1 : 0;
    });
    const key = e.name || e.closest("[data-insp-control]")?.dataset.inspControl.split("/").pop() ||
      e.getAttribute("aria-label") || e.labels?.[0]?.innerText || e.id || e.tagName;
    const who = !e.matches(inputs) || (e.matches("select") && /^(Who can open it|Audience)$/i.test(key));
    const host = (e.readOnly || e.disabled) && /^https?:/.test(e.value) ? new URL(e.value).host : "";
    const field = host ? (e.value.includes("lg_test=") ? "test_link" : "site_link")
      : who && e.closest("[data-l12-rule]") ? "rule_value"
      : who ? (e.closest("[data-l12-screen]") ? "show_match" : "who") : map[key] || key;
    return [owner, ...ordinals, e.getAttribute("data-l12-rule-choice") ?? "", host, field].join(" ").trim();
  }), { map: aliases, inputs });
}

function scalar(p: Page, name: string) {
  const suffix = Object.entries(aliases).find(([, key]) => key === name)?.[0];
  return visible(flow(p), `[name="${name}"],[data-insp-control$="/${suffix}"] :is(input,select,[role=switch])`);
}
const days = (p: Page) => scalar(p, "days").first();
const remember = (p: Page) => scalar(p, "remember").first();
const makeLink = (p: Page) => button(flow(p), /^(make|create)( a)? test link$|^make link$/i);
async function pane(p: Page, key: string, caption: RegExp) {
  const area = flow(p);
  const toggle = visible(area, '[data-insp-screen="' + key + '"]').or(button(area, caption)).first();
  if (await toggle.isVisible() && await toggle.getAttribute("aria-pressed") !== "true"
      && await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
  await frame(p);
}
async function visits(p: Page, tab: string, caption: RegExp) {
  await pane(p, "fn-visits", /visits (and|&) links/i);
  const nav = visible(flow(p), '[data-insp-tab-btn="' + tab + '"]').or(button(flow(p), caption)).first();
  if (await nav.isVisible() && await nav.getAttribute("aria-selected") !== "true"
      && await nav.getAttribute("aria-expanded") !== "true") await nav.click();
  await frame(p);
}
async function progress(p: Page, loading = false, expected = "45") {
  await visits(p, "Progress", /^progress$/i);
  if (!loading) {
    await until("loaded " + expected + " days", async () => await days(p).isVisible() && await days(p).inputValue() === expected
      && await remember(p).isChecked(), () => seen(flow(p)));
  }
}
async function toggle(p: Page, on: boolean) {
  same("progress before switch", await remember(p).isChecked(), !on);
  await remember(p).click();
  await frame(p);
  same("progress after switch", await remember(p).isChecked(), on);
}
async function uneditable(p: Page) {
  same("remember off", await remember(p).isChecked(), false);
  check(await days(p).isVisible() && !await days(p).isEditable(), "days locked", await seen(flow(p)));
}
async function delayedProgress(p: Tab, f: Fixture) {
  const gate = latch();
  let held = 0;
  const match = "**/dyn/l12/flow?*";
  await p.route(match, async route => {
    if (route.request().method() === "GET") { held++; await gate.wait; }
    await route.fallback();
  });
  try {
    await p.reload({ waitUntil: "domcontentloaded" });
    await flow(p).waitFor();
    await until("Flow reads held", () => held > 0, () => f.requests);
    await progress(p, true);
    if (await days(p).isVisible()) check(!await days(p).isEditable(), "locked before reply", await seen(flow(p)));
  } finally { gate.release(); }
  await ready(p);
  await p.unroute(match);
  await p.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
  await frame(p);
}
async function testLinks(p: Page, findings?: Finding[]) {
  if (!await makeLink(p).isVisible()) {
    const toggle = button(flow(p), /^test links?$/i).or(visible(flow(p), 'button[data-insp-screen="scr-test-links"]')).first();
    if (!findings || await toggle.isVisible()) {
      await toggle.click();
      await frame(p);
    }
  }
  if (!findings) await makeLink(p).waitFor();
  else if (!await makeLink(p).isVisible()) findings.push({ rule: "Minimal", says: "missing Make a test link" });
}
const urls = (p: Page) => visible(flow(p), '[data-insp-readonly] input,input[readonly], textarea[readonly], [data-insp-readonly-value], a[href*="lg_test="]');
async function testLinkBoxes(p: Page) {
  return urls(p).evaluateAll((els: any[]) => els.flatMap((e, index) => {
    const url = String(e.value || e.href || e.innerText || "").trim();
    if (!/^https?:.*[?&]lg_test=/.test(url)) return [];
    return [{ index, url, colour: String(e.ownerDocument.defaultView.getComputedStyle(e).color) }];
  }));
}
async function displayedLinks(p: Page) {
  return (await testLinkBoxes(p)).map(box => box.url);
}
async function generate(p: Page, findings?: Finding[]): Promise<string[]> {
  await testLinks(p, findings);
  if (findings && !await makeLink(p).isVisible()) return [];
  const [reply] = await Promise.all([p.waitForResponse(r => r.url().endsWith("/dyn/l8/test-link")), makeLink(p).click()]);
  const result = await reply.json();
  const request = reply.request().postDataJSON();
  const pair = reply.ok() && result.links?.length === 2;
  const marked = request.mark === true && !request.force && !request.fresh;
  if (findings) {
    if (!pair) findings.push({ rule: "Minimal", says: "missing two links in reply | saw " + JSON.stringify(result) });
    if (!marked) findings.push({ rule: "Controls", says: "missing mark without force or reset | saw " + JSON.stringify(request) });
    await frame(p);
    const links = await displayedLinks(p);
    if (links.length !== 2) findings.push({ rule: "Minimal", says: "missing two test links | saw " + JSON.stringify(links) });
    if (!pair) return [];
  } else {
    check(pair, "two links in reply", result);
    check(marked, "mark, no force or reset", request);
    await until("server addresses displayed", async () => (await displayedLinks(p)).length === 2, () => seen(flow(p)));
  }
  return result.links.map((r: Obj) => r.url);
}
async function copiedLine(p: Page): Promise<Finding[]> {
  const panel = await freshArea(p);
  const marks = await panel.evaluate((e: any) => {
    const doc = e.ownerDocument, walker = doc.createTreeWalker(e, 4), range = doc.createRange();
    const out: { x: number; y: number; right: number; bottom: number }[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const index = node.data.search(/\bCopied\b/i);
      if (index < 0 || !node.parentElement.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      range.setStart(node, index);
      range.setEnd(node, index + 6);
      const r = range.getBoundingClientRect();
      if (r.width && r.height) out.push({ x: r.left, y: r.top, right: r.right, bottom: r.bottom });
    }
    return out;
  });
  const [r] = marks, view = p.viewportSize()!;
  return marks.length === 1 && r && r.x >= 0 && r.y >= 0 && r.right <= view.width && r.bottom <= view.height ? [] :
    [{ rule: alignment, says: "expected one visible Copied in the picture | saw " + JSON.stringify({ marks, view }) }];
}

async function copy(p: Tab, url: string) {
  const link = urls(p);
  const position = await link.evaluateAll((els: any[], expected) =>
    els.findIndex(e => (e.value || e.href || e.innerText || "").trim() === expected), url);
  check(position >= 0, "address to copy", await displayedLinks(p));
  const box = await link.nth(position).evaluate((e: any) => {
    const r = e.getBoundingClientRect();
    return { siteLinks: !!e.closest("[data-l12-site-links]"), y: r.top + r.height / 2 };
  });
  const buttons = copyButtons(p, box.siteLinks ? "flow-links" : "flow-copy");
  const nearest = await buttons.evaluateAll((els: any[], y) => els.map((e, index) => {
    const r = e.getBoundingClientRect();
    return { index, distance: Math.abs(r.top + r.height / 2 - y) };
  }).sort((a, b) => a.distance - b.distance)[0], box.y);
  check(nearest, "visible Copy button", { url, box });
  const panel = flow(p).locator(testPanel).filter({ has: p.locator("button") }).first();
  const host = new URL(url).hostname;
  const before = await p.evaluate<number>("window.__copied.length");
  await buttons.nth(nearest.index).click();
  await until("one visible Copied notice for " + host, async () => {
    if (await p.evaluate<number>("window.__copied.length") <= before) return false;
    const text = await seen(panel);
    if (text.match(/\bCopied\b/gi)?.length !== 1) return false;
    return (await panel.innerText()).split("\n").some(line => {
      const site = line.match(/\b(one|two)(?:\.test)?\b/i)?.[1]?.toLowerCase();
      return /\bCopied\b/i.test(line) && site + ".test" === host;
    });
  }, async () => [await seen(panel), await p.evaluate("window.__copied")]);
}

async function showScreen(p: Page, findings?: Finding[]) {
  const item = at(p, 18);
  if (!await named(item, "report_name").count()) {
    if (!findings) await openRow(p, 18);
    else if (await rowHead(p, 18).isVisible()) await pressRow(p, 18);
    else findings.push({ rule: "Minimal", says: "missing Step 18" });
  }
  return item;
}
async function showNames(p: Page, findings?: Finding[]) {
  const area = flow(p);
  if (!await named(area, "ab_name").count())
    await reveal(area, "[name=ab_name]", /version names|a\/b|report names/i, findings);
  return named(area, "ab_name");
}
async function fromLink(p: Page, add: boolean, findings?: Finding[]) {
  const area = flow(p);
  await visits(p, "From the link", /^from (the )?link$/i);
  const plus = await reveal(area, "[data-l12-prefill-add]", /answers|from (the )?link/i, findings);
  if (!add) return [scalar(p, "codes").first(), plus];
  const word = named(area, "prefill_param"), answer = named(area, "prefill_question");
  if (findings && !await plus.isVisible()) return [word, answer];
  await plus.click();
  if (findings) {
    await frame(p);
    if (!await word.isVisible() || !await answer.isVisible()) return [word, answer];
  }
  await word.fill("mail");
  const questions = await answer.locator("option").evaluateAll((es: any[]) =>
    es.filter(e => e.value).map(e => ({ id: e.value, label: e.textContent })));
  const offered = questions.length === 1 && /email/i.test(questions[0]!.label);
  if (findings && !offered) {
    findings.push({ rule: "Controls", says: "missing single Email choice | saw " + JSON.stringify(questions) });
    return [word, answer];
  }
  check(offered, "Email offered", questions);
  await answer.selectOption(questions[0]!.id);
  return [word, answer];
}
async function openView(p: Page, screen: Screen, findings?: Finding[]): Promise<Locator[]> {
  const area = flow(p);
  switch (screen) {
    case "flow-list": return [remember(p), days(p), rows(p).first()];
    case "flow-screen": {
      const item = await showScreen(p, findings);
      return [report(p), named(item, "back"), address(p), visible(item, "[data-l12-show-add], [data-l12-rule]").first()];
    }
    case "flow-condition": {
      const item = await showScreen(p, findings);
      await reveal(item, "[name=rule_field]", /condition|show when/i, findings);
      return [named(item, "rule_field"), named(item, "rule_op"), ...await backChoices(p).all()];
    }
    case "flow-progress": {
      await progress(p, !!findings);
      if (findings && await days(p).isVisible() && await remember(p).isVisible()) {
        const value = await days(p).inputValue(), on = await remember(p).isChecked();
        if (!on || value !== "45") findings.push({ rule: "Controls", says: "missing 45 days on | saw " + JSON.stringify({ value, on }) });
      }
      return [remember(p), days(p)];
    }
    case "flow-links": {
      await visits(p, "Links to a screen", /^links to a screen$|^screen links$/i);
      const link = visible(area, "[data-l12-link]").first();
      if (!findings) await link.waitFor();
      else if (!await link.isVisible()) findings.push({ rule: "Minimal", says: "missing screen link" });
      return [named(link, "section"), audience(link), ...await visible(link, "[data-l12-site-links] :is(input,button)").all()];
    }
    case "flow-from": return fromLink(p, false, findings);
    case "flow-answer": return fromLink(p, true, findings);
    case "flow-names": {
      const fields = await showNames(p, findings);
      return [fields.first(), fields.nth(1)];
    }
    case "flow-test": await testLinks(p, findings); return [makeLink(p), scalar(p, "mark").first()];
    case "flow-copy": {
      await generate(p, findings);
      const fields = urls(p), copies = visible(area, "button").filter({ hasText: /^Copy\b/i });
      return [fields.first(), fields.nth(1), copies.first(), copies.nth(1)];
    }
  }
}

// Inventory before repair, by binding. Switches have off/on, days accepts 1–365.
// Per screen: report name, address, quiz end, Back (previous, every other screen,
// Stay), Show when (add/remove, all/any). Per condition: earlier answers and dynamic
// fields, comparisons below, one value, From/To, or multiple values.
// Per version: report name. Per link: add/remove, screen, returning/anyone,
// address and Copy per enabled site. From link: ad details, extra click IDs,
// codes, add/remove answer, link word and typed question. Test: all visits,
// mark, offer (auction only here), reset, Make, address and Copy per site.
const comparisons = ["eq", "neq", "gt", "lt", "gte", "lte", "range", "in", "not_in"];
const switches = ["remember", "ads", "codes", "test_all", "mark", "fresh"];
const storedScreen = ["report_name", "address", "quiz_end", "back"];
const fromFields = ["codes", "ads", "extra_click_ids", "prefill_param", "prefill_question"];
const testFields = ["test_all", "mark", "force_offer", "fresh"];
async function inventory(p: Tab, f: Fixture) {
  const area = flow(p);
  const expected = new Set([...switches, "days", ...fromFields, ...testFields, "section", "who", "show_match"]);
  const collected = new Set<string>();
  async function count(what: string) {
    const keys = await settings(p);
    same(what + " One place", twice(keys), []);
    // Count a moved control just once. An independent, still mounted editor for
    // the same setting remains a duplicate even if its own panel has since folded.
    const across = await settingControls(p).evaluateAll((els: any[], fields) => {
      const win = els[0]?.ownerDocument.defaultView;
      if (!win) return [];
      const owners: Map<any, string> = win.__t120Owners ??= new Map();
      els.forEach((e, i) => owners.set(e, fields[i]!));
      return [...owners].filter(([e]) => e.isConnected).map(([, field]) => field);
    }, keys);
    same(what + " across panels", twice(across), []);
    for (const key of keys) collected.add(key.split(" ").at(-1)!);
  }
  await count("as opened");
  for (let n = 1; n <= 42; n++) {
    await openRow(p, n);
    await screenSettings(p, n);
    const item = at(p, n);
    for (const key of storedScreen) same(names[n - 1] + " " + key, await named(item, key).count(), 1);
    if (n !== 18) {
      await noMatch(item);
      await visible(item, "[data-l12-show-add]").click();
    }
    const rule = visible(item, "[data-l12-rule]").first();
    const fields = f.initial.rule_fields.filter((field: Obj) => !field.hidden &&
      (!field.screens || field.known_on.includes(f.sections[n - 1]))).map((field: Obj) => field.internal_field);
    same("field choices " + names[n - 1], (await options(named(rule, "rule_field"))).filter(Boolean).sort(), fields.sort());
    same("comparisons", (await options(named(rule, "rule_op"))).sort(), [...comparisons].sort());
    if (n === 18) {
      same("Back choices", await backLayout(p, "Yes"), []);
      await visible(item, "[data-l12-show-add]").click();
      same("match choices", await matchLayout(item, "All match"), []);
      const second = visible(item, "[data-l12-rule]").nth(1);
      const op = named(second, "rule_op");
      await named(second, "rule_field").selectOption(opened);
      await op.selectOption("range");
      for (const edge of ["rule_from", "rule_to"]) same(edge, await named(second, edge).count(), 1);
      await op.selectOption("in");
      same("pick many", await visible(second, "[data-l12-rule-choice]").count(), 2);
      await op.selectOption("eq");
      await named(second, "rule_field").selectOption("email");
      same("text answer", await named(second, "rule_text").count(), 1);
      await count("two rules");
      await visible(second, "[data-l12-rule-remove]").click();
      await noMatch(item);
    }
    if (n !== 18) await visible(rule, "[data-l12-rule-remove]").click();
    await closeRow(p, n);
  }
  const versionNames = await showNames(p);
  same("report name for each version", await versionNames.evaluateAll((els: any[]) =>
    els.map(e => e.closest("[data-l12-version]").dataset.l12Version)), f.initial.versions.map((v: Obj) => v.public_id));
  await count("names");
  await progress(p);
  await count("progress");
  await openView(p, "flow-links");
  const link = visible(area, "[data-l12-link]");
  same("one link row", await link.count(), 1);
  same("link destination", await named(link, "section").inputValue(), f.sections[37]);
  same("all destinations", await options(named(link, "section")), f.sections);
  await checkAudience(link);
  const sites = visible(link, "[data-l12-site-links]");
  same("screen links", await visible(sites, "input").evaluateAll((els: any[]) => els.map(e => e.value)),
    ["one", "two"].map(site => "https://" + site + ".test/lg/spring?lg_screen=" + f.sections[37]));
  same("two Copy buttons", await visible(sites, "button").filter({ hasText: /copy/i }).count(), 2);
  await count("links");
  await visible(area, "[data-l12-add]").click();
  same("added link", await link.count(), 2);
  await visible(link.last(), "[data-l12-remove]").click();
  same("removed link", await link.count(), 1);
  await fromLink(p, true);
  const ads = scalar(p, "ads");
  const ids = scalar(p, "extra_click_ids");
  same("Remember ads initially off", await ads.isChecked(), false);
  same("Extra click IDs hidden while off", await ids.count(), 0);
  await ads.click();
  await frame(p);
  same("Remember ads on", await ads.isChecked(), true);
  await extraIds(p);
  same("Extra click IDs visible once while on", await ids.count(), 1);
  await count("link answers");
  await ads.click();
  await frame(p);
  same("Remember ads off again", await ads.isChecked(), false);
  same("Extra click IDs hidden again", await ids.count(), 0);
  await visible(area, "[data-l12-prefill-remove]").click();
  same("removed answer", await named(area, "prefill_param").count(), 0);
  await testLinks(p);
  await unfoldOptions(p, "flow-test");
  if (!await scalar(p, "force_offer").count())
    await reveal(area, '[name=force_offer], [data-insp-control$="/force-a-product-offer"] select', /offer|more|options/i);
  await count("test links");
  same("auction", await scalar(p, "force_offer").locator("option").allTextContents(), ["Use the auction"]);
  same("mark on", await scalar(p, "mark").isChecked(), true);
  same("reset off", await scalar(p, "fresh").isChecked(), false);
  same("missing settings", [...expected].filter(k => !collected.has(k)), []);
  await unchanged(p, f);
}

// The shared judge checks allowed colours, type, padding, switch size and clipping.
// Flow further assigns specific colours and corners to conditions, days and switches.
async function flowControls(p: Page): Promise<Finding[]> {
  return visible(flow(p), '[data-l12-rule], [name=days], [data-insp-control$="/keep-progress-for"] input, [role=switch], input[type=checkbox]')
    .evaluateAll((els: any[]) => {
      const bad: Finding[] = [];
      for (const e of els) {
        const win = e.ownerDocument.defaultView;
        const s = win.getComputedStyle(e);
        if (e.matches("[data-l12-rule]")) {
          const boxes = [...e.querySelectorAll("select,input:not([type=checkbox],[role=switch])")].filter(x => x.checkVisibility() && x.getBoundingClientRect().width);
          const styles = boxes.map(x => win.getComputedStyle(x));
          const ground = s.backgroundColor;
          if (ground !== "rgb(247, 249, 252)" || styles.some(x => x.backgroundColor !== "rgb(255, 255, 255)" || x.borderTopLeftRadius !== "5px"))
            bad.push({ rule: "Controls", says: "condition " + JSON.stringify({ ground, boxes: styles.map(x => [x.backgroundColor, x.borderTopLeftRadius]) }) });
        } else if (e.matches("[type=checkbox],[role=switch]")) {
          const on = e.checked ?? e.getAttribute("aria-checked") === "true";
          if (s.backgroundColor !== (on ? "rgb(27, 58, 92)" : "rgb(207, 214, 225)"))
            bad.push({ rule: "Controls", says: "switch " + JSON.stringify([e.name || e.getAttribute("aria-label"), on, s.backgroundColor]) });
        } else if (s.borderTopLeftRadius !== "5px" || Number(s.fontWeight) < 700) {
          bad.push({ rule: "Controls", says: "days " + JSON.stringify([s.borderTopLeftRadius, s.fontWeight]) });
        }
      }
      return bad;
    });
}
async function unfoldOptions(p: Page, screen: Screen) {
  const root = screen === "flow-screen" || screen === "flow-condition" ? at(p, 18)
    : screen === "flow-test" ? flow(p).locator('[data-insp-entry="scr-test-links"], [data-l12-part="test-link"]')
    : screen === "flow-answer" ? flow(p).locator('[data-insp-entry="fn-visits"], [data-l12-part="from-link"]') : null;
  if (!root) return;
  // Exclude the remaining 41 screen disclosures when showing a selected screen's options.
  const summaries = visible(root, "details:not([open]) > summary");
  for (let i = 0; i < 12 && await summaries.count(); i++) await summaries.first().click();
}

type Feature = "ads" | "codes" | "test_all" | "remember";
async function featurePanel(p: Page, key: Feature) {
  if (key === "remember") await progress(p, true);
  else if (key === "test_all") {
    await testLinks(p);
    await unfoldOptions(p, "flow-test");
  } else await fromLink(p, false);
  const control = scalar(p, key);
  await control.waitFor();
  return control;
}
const extraIds = (p: Page) => reveal(flow(p), "[name=extra_click_ids]", /ad details|click|more/i);
async function checkFeature(p: Page, key: Feature, value: string) {
  const control = await featurePanel(p, key);
  await until(key + " on after reload", () => control.isChecked(), () => seen(flow(p)));
  if (key === "ads") same("Extra click IDs after reload", await (await extraIds(p)).inputValue(), "fbx2");
  if (key === "remember") {
    same("days after reload", await days(p).inputValue(), value);
    same("days editable", await days(p).isEditable(), true);
  }
}
async function editName(p: Page) {
  if (!await rowHead(p, 18).isVisible()) await progress(p, true);
  await openRow(p, 18);
  await report(p).fill("Checkpoint");
}
async function verifySaved(p: Page, f: Fixture, expected: Obj) {
  await reload(p);
  same("Flow stored after reload", await read(f), expected);
  if (expected.screens[1].report_name) {
    await openRow(p, 18);
    await checkpoint(p);
    await closeRow(p, 18);
  }
}
async function saveFeature(p: Tab, f: Fixture, key: Feature) {
  const control = await featurePanel(p, key);
  same(key + " initially off", await control.isChecked(), false);
  await control.click();
  await frame(p);
  same(key + " switched on", await control.isChecked(), true);
  if (key === "ads") await (await extraIds(p)).fill("fbx2");
  if (key === "remember") await days(p).fill("12");
  const expected = structuredClone(f.before);
  expected[key] = key === "ads" ? { extra_click_ids: ["fbx2"] } : key === "remember" ? { days: 12 } : true;
  await unchanged(p, f);
  await save(p);
  await verifySaved(p, f, expected);
  await checkFeature(p, key, "12");
}

async function latestLinks(p: Tab, f: Fixture) {
  await testLinks(p);
  await unfoldOptions(p, "flow-test");
  const reset = scalar(p, "fresh");
  same("Start fresh off", await reset.isChecked(), false);
  const gate = latch(), path = "/dyn/l8/test-link";
  let held = false, finished = false, earlier: string[] = [];
  const isFirst = (request: import("playwright").Request) =>
    request.url().endsWith(path) && !request.postDataJSON().fresh;
  // A newer generation may cancel the old fetch. Either way, wait for its terminal event.
  p.on("requestfinished", request => { if (isFirst(request)) finished = true; });
  p.on("requestfailed", request => { if (isFirst(request)) finished = true; });
  f.stage.hook.beforeReply = async (req, response) => {
    if (!req.path.endsWith(path) || held) return;
    const body = await response.json<Obj>();
    earlier = (body.links ?? []).map((row: Obj) => row.url).sort();
    held = true;
    await gate.wait;
  };
  try {
    await makeLink(p).click();
    await until("first link held", () => held, () => p.sent);
    const posts = () => p.sent.filter(r => r.path.endsWith(path));
    const first = posts()[0]!;
    same("first test link accepted without reset", [first.status, !!JSON.parse(first.body).fresh], [200, false]);
    await reset.click();
    same("Start fresh on", await reset.isChecked(), true);
    const [reply] = await Promise.all([
      p.waitForResponse(r => r.url().endsWith(path) && r.request().postDataJSON().fresh === true),
      makeLink(p).click(),
    ]);
    const result = await reply.json();
    check(reply.ok() && result.links?.length === 2, "second reply with two links", result);
    const links: string[] = result.links.map((row: Obj) => row.url).sort();
    same("second link sites", links.map(s => new URL(s).hostname), ["one.test", "two.test"]);
    check(earlier.length === 2 && earlier.every((url, i) => url !== links[i]), "distinct replies", { earlier, links });
    const token = new URL(links[0]!).searchParams.get("lg_test");
    check(token && token === new URL(links[1]!).searchParams.get("lg_test"), "second test token", links);
    await until("second response displayed before releasing first",
      async () => isDeepStrictEqual((await displayedLinks(p)).sort(), links), () => displayedLinks(p));
    gate.release();
    await until("first request settled", () => finished, () => f.replies);
    await frame(p);
    same("both boxes retain the second reply", (await displayedLinks(p)).sort(), links);
    same("two link requests", posts().map(r => !!JSON.parse(r.body).fresh), [false, true]);
  } finally {
    gate.release();
    delete f.stage.hook.beforeReply;
  }
}

// Read only painted words. Hidden selects can still contain every screen name.
async function rowNotes(p: Page) {
  return rows(p).evaluateAll((els: any[], titles) => els.map((row, i) => {
    const doc = row.ownerDocument, walker = doc.createTreeWalker(row, 4), range = doc.createRange();
    const parts: string[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.data.trim() || node.parentElement.closest("select,textarea,script,style")) continue;
      let parent = node.parentElement;
      while (parent && !parent.getClientRects().length) parent = parent.parentElement;
      if (!parent?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      range.selectNodeContents(node);
      if (range.getBoundingClientRect().width) parts.push(node.data.trim());
    }
    return parts.join(" ").replace(/\s+/g, " ").replace(titles[i]!, "").trim();
  }), names);
}
const indicators = {
  condition: /\b(when|if|conditions?|conditional|rules?|opened with back)\b/i,
  address: /\b(address|url|start|midway)\b/i,
  back: /\b(back|welcome)\b/i,
  end: /\b(end|ends|finish|last)\b/i,
};
async function summaries(p: Page) {
  const notes = await rowNotes(p);
  const expected = new Map([[1, indicators.address], [18, indicators.condition], [38, indicators.back], [22, indicators.end]]);
  const bad = notes.flatMap((note, i) => {
    const pattern = expected.get(i + 1) ?? /^[^\p{L}\p{N}]*$/u;
    return pattern.test(note) ? [] : [{ screen: names[i], expected: String(pattern), note }];
  });
  same("closed screen indicators", bad, []);
}
async function draftSummaries(p: Tab, f: Fixture) {
  for (const n of [1, 18, 38, 2]) {
    await openRow(p, n);
    const row = at(p, n);
    if (n === 1) await (await reveal(row, "[name=address]", /address|more/i)).fill("");
    if (n === 18) await (await reveal(row, "[data-l12-rule-remove]", /condition|show when/i)).click();
    if (n === 38) await (await reveal(row, "[name=back]", /back|more/i)).selectOption("");
    if (n === 2) {
      await (await reveal(row, "[name=quiz_end]", /quiz|more/i)).check();
      await (await reveal(row, "[name=address]", /address|more/i)).fill("midway");
    }
    await closeRow(p, n);
  }
  const notes = await rowNotes(p);
  check(indicators.end.test(notes[1]!) && indicators.address.test(notes[1]!), "Step 02 shows end and address", notes);
  for (const n of [1, 18, 38]) check(!/[\p{L}\p{N}]/u.test(notes[n - 1]!), names[n - 1] + " cleared", notes);
  await openRow(p, 2);
  await (await reveal(at(p, 2), "[name=quiz_end]", /quiz|more/i)).uncheck();
  await closeRow(p, 2);
  const note = (await rowNotes(p))[1]!;
  check(indicators.address.test(note) && !indicators.end.test(note), "Step 02 retains only address", note);
  await unchanged(p, f);
}

const visitTabs = (p: Page) => visible(flow(p), "[data-insp-tab-btn], [role=tab]");
async function tabWords(p: Page): Promise<Finding[]> {
  const tabs = (await visitTabs(p).allInnerTexts()).map(t => t.trim());
  return tabs.filter(t => t === "Screen links").length === 1 ? []
    : [{ rule: "Words", says: "expected Screen links tab | saw " + JSON.stringify(tabs) }];
}

async function freshArea(p: Page) {
  const panel = flow(p).locator(testPanel).filter({ visible: true }).first();
  return await panel.count() ? panel : flow(p);
}
async function hintBelow(area: Locator, caption: string, hint: string): Promise<Finding[]> {
  const rows = await area.evaluate((root: any) => {
    const doc = root.ownerDocument, walker = doc.createTreeWalker(root, 4), range = doc.createRange();
    const result: { words: string; top: number; bottom: number; left: number; right: number; lines: number }[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode, words = node.data.trim().replace(/\s+/g, " ");
      if (!words || node.parentElement.closest("select,script,style")) continue;
      let parent = node.parentElement;
      while (parent && !parent.getClientRects().length) parent = parent.parentElement;
      if (!parent?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (r.width && r.height) result.push({ words, top: r.top, bottom: r.bottom, left: r.left, right: r.right,
        lines: new Set([...range.getClientRects()].map(b => b.top)).size });
    }
    return result;
  });
  const labels = rows.filter(r => r.words === caption), hints = rows.filter(r => r.words === hint);
  const label = labels[0], note = hints[0];
  const obsolete = caption === "Start fresh" && rows.some(r => r.words === "Clears saved answers and timers.");
  if (!obsolete && labels.length === 1 && hints.length === 1 && label && note && note.lines === 1 &&
      note.left < label.right && label.left < note.right && note.top >= label.bottom &&
      !rows.some(r => r.top >= label.bottom && r.top < note.top && r.left < note.right && note.left < r.right)) return [];
  return [{ rule: "Words", says: "expected one line under " + caption + ": " + hint + " | saw " + JSON.stringify(rows) }];
}

const folds = (p: Page) => visible(flow(p),
  "summary, [data-l12-screen][aria-expanded], [data-l12-screen] button[aria-expanded], [data-l12-part] button[aria-expanded]:not([aria-haspopup])");
async function foldPadding(p: Page): Promise<Finding[]> {
  const measured = await folds(p).evaluateAll((els: any[]) => els.map(e => ({
    label: e.innerText.trim(), padding: e.ownerDocument.defaultView.getComputedStyle(e).padding,
  })));
  const count = await rows(p).count();
  const bad = measured.filter(row => row.padding !== "3px 5px");
  const result: Finding[] = [];
  if (count > measured.length) result.push({ rule: "Look", says: "missing folding rows " + JSON.stringify({ count, measured }) });
  if (bad.length) result.push({ rule: "Look", says: "expected 3px 5px inside folding rows | saw " + JSON.stringify(bad) });
  return result;
}

async function withStyle(p: Page, item: Locator, styles: Record<string, string>, measure: () => Promise<void>) {
  const old = await item.evaluate((e: any, styles) => {
    const old = e.style.cssText;
    e.style.setProperty("transition", "none", "important");
    for (const [key, value] of Object.entries(styles)) e.style.setProperty(key, value, "important");
    return old;
  }, styles);
  try { await frame(p); await measure(); }
  finally { await item.evaluate((e: any, old) => { e.style.cssText = old; }, old); }
}

// The plain second row has no badges. Measure the actual clipping edge, not
// textContent (which is still the entire name under a CSS ellipsis).
async function nameSpace(p: Page): Promise<Finding[]> {
  const row = rows(p).nth(1);
  const measured = await row.getByText(longName, { exact: true }).filter({ visible: true }).evaluateAll((els: any[]) =>
    els.map(e => {
      const win = e.ownerDocument.defaultView;
      const row = e.closest("[data-l12-screen]");
      const head = e.parentElement.closest("summary,button,[aria-expanded]") || row;
      const range = e.ownerDocument.createRange();
      range.selectNodeContents(e);
      const text = range.getBoundingClientRect();
      const style = win.getComputedStyle(head);
      let end = head.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
      let clip = end;
      for (let node = e; node && node !== head; node = node.parentElement) {
        const s = win.getComputedStyle(node);
        if (s.display !== "contents" && s.overflowX !== "visible")
          clip = Math.min(clip, node.getBoundingClientRect().right - parseFloat(s.paddingRight));
        for (let next = node.nextElementSibling; next; next = next.nextElementSibling) {
          const r = next.getBoundingClientRect();
          if (r.width && r.height && r.left > text.left && next.checkVisibility() &&
              (next.textContent.trim() || next.matches("svg,img,button")))
            end = Math.min(end, r.left);
        }
      }
      return { left: text.left, right: text.right, clip, end, unused: end - clip };
    }));
  return measured.length === 1 && measured.every(m => m.right > m.left && (m.right <= m.clip + 1 || m.unused <= 8)) ? [] :
    [{ rule: alignment, says: "closed name cut with usable space left | saw " + JSON.stringify(measured) }];
}

async function longRow(p: Page, open: boolean): Promise<Finding[]> {
  const row = rows(p).nth(1);
  const fields = await named(row, "report_name").count();
  if (!open) {
    const titles = await row.evaluate((e: any) => [e, ...e.querySelectorAll("[title]")]
      .filter(node => node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
      .map(node => node.title));
    const out = p.viewportSize()!.width === 390 ? await nameSpace(p) : [];
    if (fields || !titles.includes(longName))
      out.push({ rule: alignment, says: "expected full closed title " + longName + " | saw " + JSON.stringify({ titles, fields }) });
    return out;
  }
  // An ellipsis preserves textContent. Compare the painted text with each clipping ancestor.
  const labels = await row.getByText(longName, { exact: true }).filter({ visible: true }).evaluateAll((es: any[]) => es.map(el => {
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    const clips = [];
    for (let parent = el; parent; parent = parent.parentElement) {
      const style = el.ownerDocument.defaultView.getComputedStyle(parent);
      const box = parent.getBoundingClientRect();
      if (style.display === "contents" || style.display === "inline") continue;
      for (const rect of range.getClientRects()) {
        if (((style.overflowX !== "visible" || parent.matches("[data-l12-screen]")) &&
              (rect.left < box.left - 1 || rect.right > box.right + 1)) ||
            (style.overflowY !== "visible" && (rect.top < box.top - 1 || rect.bottom > box.bottom + 1)))
          clips.push({ box: box.toJSON(), text: rect.toJSON() });
      }
    }
    return { text: el.innerText, width: range.getBoundingClientRect().width, clips };
  }));
  return fields === 1 && labels.some(item => item.width > 0 && !item.clips.length) ? [] :
    [{ rule: alignment, says: "expected whole open name " + longName + " | saw " + JSON.stringify({ labels, fields }) }];
}

async function refusalLayout(p: Page): Promise<Finding[]> {
  const button = await saveSettings(p).boundingBox();
  const lines = await visible(flow(p), "[data-insp-host-status], [role=status], [role=alert]")
    .filter({ hasText: /365/ }).evaluateAll((els: any[]) => els.flatMap(e => {
      const range = e.ownerDocument.createRange();
      range.selectNodeContents(e);
      return [...range.getClientRects()].filter(r => r.width && r.height)
        .map(r => ({ text: e.innerText, left: r.left, right: r.right, y: r.top + r.height / 2 }));
    }));
  return button && lines.length && lines.every(r => Math.abs(r.y - button.y - button.height / 2) <= 4 &&
    (r.right <= button.x || r.left >= button.x + button.width)) ? [] :
    [{ rule: alignment, says: "expected one-line refusal beside Save settings | saw " + JSON.stringify({ lines, button }) }];
}

async function testOutputs(p: Page, made: boolean): Promise<Finding[]> {
  const area = await freshArea(p);
  // Count even empty boxes. Filtering on lg_test here would miss the premature empty result.
  const boxes = await visible(area, 'input[readonly],textarea[readonly],input[type=url],input[type=text],[data-insp-readonly-value],a[href*="lg_test="]')
    .evaluateAll((els: any[]) => els.map(e => e.value ?? e.href ?? e.innerText));
  const copies = await copyButtons(p, "flow-copy").allInnerTexts();
  const expected = made ? 2 : 0;
  return boxes.length === expected && copies.length === expected && boxes.every(value => /[?&]lg_test=.+/.test(value)) ? [] :
    [{ rule: "Controls", says: "expected " + expected + " test link outputs with Copy | saw " + JSON.stringify({ boxes, copies }) }];
}

// Observe the visible Flow panel across the response, including a raw message
// briefly painted before the operator-facing notice replaces it.
async function watchLeaks(p: Page, raw: string[], navigation = false) {
  const script = '(() => { const needles = ' + JSON.stringify(raw.map(s => s.slice(0, 18))) + ', root = ' +
    JSON.stringify(flowRoot) + ';' + String.raw`
    window.t120Leaks = [];
    const inspect = () => {
      const panel = document.querySelector(root);
      if (!panel || !panel.checkVisibility()) return;
      const text = panel.innerText;
      if (needles.some(s => text.includes(s)) && !window.t120Leaks.includes(text)) window.t120Leaks.push(text);
    };
    new MutationObserver(inspect).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
    inspect();
  })()`;
  if (navigation) await p.addInitScript(script);
  else await p.evaluate(script);
}

async function readFailure(p: Page): Promise<Finding[]> {
  const occurrences = (await p.locator("body").innerText()).replace(/\s+/g, " ").split(notLoaded).length - 1;
  const inHead = await flow(p).locator(".builder-head,.card-header,.card-head,header")
    .getByText(notLoaded, { exact: true }).filter({ visible: true }).count();
  const enabled = await visible(flow(p), inputs + ", [role=radio], [data-insp-form=joined] button")
    .evaluateAll((els: any[]) => els.filter(e => !e.matches(":disabled,[readonly]") && !e.closest("[inert],[aria-disabled=true]"))
      .map(e => e.name || e.getAttribute("aria-label") || e.outerHTML));
  const save = await saveSettings(p).count() && await saveSettings(p).isEnabled();
  const out: Finding[] = [];
  if (occurrences !== 1 || inHead !== 1) out.push({ rule: "Words",
    says: "expected " + notLoaded + " once in the Flow head | saw " + JSON.stringify({ occurrences, inHead }) });
  if (enabled.length || save) out.push({ rule: "Controls",
    says: "enabled fields after failed read | saw " + JSON.stringify({ enabled, save }) });
  return out;
}

// The two consumers request the same URL. Fail each request independently,
// once before and once after the other consumer has received a good record.
async function splitOpening(p: Tab, f: Fixture, shot: keyof typeof splitReads, findings: Finding[]) {
  const [bad, first] = splitReads[shot];
  const timeout = shot.endsWith("-timeout");
  const held: import("playwright").Route[] = [];
  const match = "**/dyn/l12/flow?*";
  await watchLeaks(p, [failedRead], true);
  if (timeout) await holdTimeout(p, true);
  await p.route(match, route => {
    const req = route.request();
    if (req.method() !== "GET" || req.frame() !== p.mainFrame() || held.length >= 2) return route.fallback();
    held.push(route);
  });
  try {
    await p.reload({ waitUntil: "domcontentloaded" });
    await until("both opening Flow reads held", () => held.length === 2, () => f.requests);
    for (const index of timeout ? [first] : [first, 1 - first]) {
      const route = held[index]!;
      const status = index === bad ? 503 : 200;
      await route.fulfill({ status, json: index === bad ? { error: failedRead } : f.initial });
      const reply = await route.request().response();
      same("opening read " + (index + 1), reply?.status(), status);
      await reply!.finished();
      await frame(p);
    }
    await p.waitForLoadState("load");
    if (timeout) {
      // Keep the other request unanswered. A test-side abort or error response
      // here would give a reader without a deadline a false pass.
      const limits = await p.evaluate<(number | null)[]>("window.flowReadLimits");
      if (limits.length !== 2 || !limits[0] || limits[1] !== limits[0])
        findings.push({ rule: "State", says: "expected equal positive opening deadlines | saw " + JSON.stringify(limits) });
      if ((await p.locator("body").innerText()).includes(notLoaded))
        findings.push({ rule: "State", says: "reload notice before the opening deadline | saw " + JSON.stringify(await seen(flow(p))) });
      await p.evaluate("window.finishSaveTimeout()");
    }
    try { await operatorLine(p, notLoaded); }
    catch (error) { findings.push({ rule: "State", says: String(error) }); }
    await unchanged(p, f);
  } finally {
    await p.unroute(match);
  }
  const line = flow(p).getByText(notLoaded, { exact: true }).filter({ visible: true }).first();
  return [await line.isVisible() ? line : flow(p).locator(".builder-head,.card-header,.card-head,header").first()];
}

async function operatorLine(p: Tab, expected: string) {
  const panel = flow(p);
  const unloaded = expected === notLoaded;
  const scope = unloaded ? p.locator("body") : panel;
  const line = scope.getByText(expected, { exact: true }).filter({ visible: true });
  const actual = async () => ({ text: await scope.innerText(), dialogs: p.asked,
    lines: await line.count(),
    inHead: unloaded ? await panel.locator(".builder-head,.card-header,.card-head,header")
      .getByText(expected, { exact: true }).filter({ visible: true }).count() : undefined,
    leaked: await p.evaluate<string[]>("window.t120Leaks ?? []") });
  await until("Flow notice " + JSON.stringify(expected), async () =>
    await line.count() > 0 || await p.evaluate<boolean>("!!window.t120Leaks?.length"), actual);
  await frame(p);
  const got = await actual();
  check(!got.leaked.length && !got.dialogs.length && got.lines === 1 && (!unloaded || got.inHead === 1) &&
    got.text.replace(/\s+/g, " ").split(expected).length === 2,
    "Expected once " + (unloaded ? "on the whole page, in the Flow card head " : "in Flow ") + JSON.stringify(expected), got);
}

const responses = {
  unread: [503, failedRead],
  long: [500, "X".repeat(200)],
  nonJSON: [500, "Unexpected upstream text <not-json>"],
  nonJSON200: [200, "Unexpected upstream text <not-json>"],
  offline: [0, "Failed to fetch"],
  large: [413, "Flow settings exceed 64 KB."],
  clickId: [400, "Raw click identifier rejection"],
  unknown: [400, "Unmapped validation detail"],
  unknown422: [422, "Unmapped validation detail"],
  unknown409: [409, "Unmapped conflict detail"],
  noSite: [404, "This funnel has no enabled activation on a matching site."],
  noKey: [503, "Test links need the signing key."],
  offer: [400, "Choose an active product offer to force."],
  other400: [400, "Send the test link options as a JSON object."],
  empty: [400, "Mark the visit as a test, choose an offer to force, or start fresh."],
} as const;
type Failure = keyof typeof responses;
type Action = "opening" | "preflight" | "save" | "link";

async function failureCase(p: Tab, f: Fixture, action: Action, fault: Failure, findings?: Finding[],
  issue?: { code: string; path: string }) {
  const opening = action === "opening", link = action === "link";
  const [status, raw] = responses[fault];
  const expected = opening ? notLoaded : link ?
    fault === "empty" ? markFirst : status === 404 ? "Switch this funnel on for a site first." :
    status === 503 ? linkUnavailable : fault === "offer" ? "Choose another offer." : noLink :
    action === "preflight" ? notSaved :
    status < 400 || status >= 500 ? notConfirmed :
    issue?.code === validation["flow-condition-limit"][0] ? refusals["flow-condition-limit"] :
    fault === "clickId" ? clickIdLine : status === 413 ? tooLarge : notSaved;
  const method = link ? "POST" : action === "save" ? "PUT" : "GET";
  const path = link ? "/dyn/l8/test-link" : apiFlow;
  const matches = (r: import("playwright").Request) => r.method() === method && new URL(r.url()).pathname.endsWith(path);
  const offer = "lgpo_expired";
  if (fault === "offer") {
    // A stale catalogue entry. The real POST handler has no such active offer.
    await p.route("**/dyn/l8/offers*", route => route.fulfill({ json: {
      items: [{ id: offer, name: "Spring offer", status: "active", mode: "test", provider: "stripe", products: 1 }],
    } }));
    await reload(p);
  }
  if (link) {
    await testLinks(p);
    await unfoldOptions(p, "flow-test");
    if (!await scalar(p, "force_offer").count())
      await reveal(flow(p), '[name=force_offer], [data-insp-control$="/force-a-product-offer"] select', /offer|more|options/i);
    if (fault === "offer") await scalar(p, "force_offer").selectOption(offer);
    if (fault === "empty") await scalar(p, "mark").click();
    else await scalar(p, "fresh").click();
    await frame(p);
  } else if (!opening) {
    if (fault === "clickId") {
      await fromLink(p, false);
      await scalar(p, "ads").click();
      await (await extraIds(p)).fill("spring_01");
    } else {
      await progress(p);
      await days(p).fill("12");
    }
  }
  const values = async () => opening ? [] : link ?
    [await scalar(p, "mark").isChecked(), await scalar(p, "fresh").isChecked(), await scalar(p, "force_offer").inputValue()]
    : fault === "clickId" ? [await scalar(p, "ads").isChecked(), await scalar(p, "extra_click_ids").inputValue()]
    : [await days(p).inputValue()];
  const draft = await values();
  if (link) same("link options", draft, [fault !== "empty", fault !== "empty", fault === "offer" ? offer : ""]);
  await watchLeaks(p, [raw, "Unexpected token", "SyntaxError", "NetworkError"], opening);
  const start = f.requests.length;
  const calls: string[] = [];
  p.on("request", r => { if (matches(r)) calls.push(r.postData() ?? r.url()); });
  const code = fault === "clickId" ? "invalid_click_id" : "unknown_flow_issue";
  if (fault !== "offer" && fault !== "empty") await p.route("**" + path + "*", route => {
    if (!matches(route.request())) return route.fallback();
    if (fault === "offline") return route.abort("failed");
    if (fault === "nonJSON" || fault === "nonJSON200") return route.fulfill({ status, contentType: "text/plain", body: raw });
    const json = fault === "clickId" || fault.startsWith("unknown")
      ? { issues: [{ path: "ads.extra_click_ids[0]", code, ...issue, message: raw }] } : { error: raw };
    return route.fulfill({ status, json });
  });
  const control = link ? makeLink(p) : saveSettings(p);
  const act = () => opening ? p.reload({ waitUntil: "load" }) : control.click();
  if (fault === "empty") {
    await act();
    await frame(p);
    same("Mark and Start fresh off without an offer send no request", calls, []);
  } else if (fault === "offline") {
    await Promise.all([p.waitForEvent("requestfailed", matches), act()]);
  } else {
    const [reply] = await Promise.all([p.waitForResponse(r => matches(r.request())), act()]);
    const body = await reply.text();
    check(reply.status() === status && body.includes(raw), "refusal " + status + " " + raw, [reply.status(), body]);
    if (fault === "offer") same("real stale offer request", reply.request().postDataJSON().force, offer);
  }
  try {
    await operatorLine(p, expected);
    if (opening) same("failed read leaves Flow locked", await readFailure(p), []);
  } catch (error) {
    // Still measure the actual page. A duplicate notice belongs to the state row.
    if (!findings) throw error;
    findings.push({ rule: "State", says: String(error) });
  }
  if (!opening) {
    await until("retry enabled", async () => await control.isEnabled() && controlReady(control), () => seen(flow(p)));
    same("draft retained after " + fault, await values(), draft);
  }
  if (link) same("no test addresses after refusal", await displayedLinks(p), []);
  if (fault === "empty") same("no request even after notice", f.requests.slice(start), []);
  else check(calls.length > 0, "real " + method + " " + path, f.requests.slice(start));
  await unchanged(p, f);
}

async function holdTimeout(p: Page, opening = false) {
  // Start the shortened deadline only once the outgoing request has actually arrived.
  const script = `(() => {
    if (${opening} && window !== window.top) return;
    const original = AbortSignal.timeout;
    const timers = [];
    const durations = new WeakMap();
    AbortSignal.timeout = ms => {
      const timer = new AbortController();
      if (${opening}) durations.set(timer.signal, { ms, timer });
      else timers.push(timer);
      return timer.signal;
    };
    const fetch = window.fetch;
    if (${opening}) {
      window.flowReadLimits = [];
      window.fetch = function(input, init) {
        const url = new URL(input.url || input, location.href);
        if (url.pathname.endsWith('/dyn/l12/flow') && (init?.method || input.method || 'GET') === 'GET') {
          const limit = durations.get(init?.signal || input.signal);
          window.flowReadLimits.push(limit?.ms ?? null);
          if (limit) timers.push(limit.timer);
        }
        return fetch.apply(this, arguments);
      };
    }
    window.finishSaveTimeout = () => {
      AbortSignal.timeout = original;
      if (${opening}) window.fetch = fetch;
      const deadline = original.call(AbortSignal, 1);
      deadline.onabort = () => timers.forEach(timer => timer.abort(deadline.reason));
      delete window.finishSaveTimeout;
    };
  })()`;
  if (opening) await p.addInitScript(script);
  else await p.evaluate(script);
}

async function unanswered(p: Tab, action: "save" | "link", pending?: () => Promise<void>) {
  const saving = action === "save";
  const control = saving ? saveSettings(p) : makeLink(p);
  const match = saving ? "**/dyn/l12/flow?*" : "**/dyn/l8/test-link";
  const method = saving ? "PUT" : "POST";
  const waiting: import("playwright").Route[] = [];
  await p.route(match, async route => {
    if (route.request().method() !== method) return route.fallback();
    waiting.push(route);
  });
  await holdTimeout(p);
  try {
    await control.click();
    await until("unanswered " + action, () => waiting.length > 0, () => seen(flow(p)));
    await pending?.();
    await p.evaluate("window.finishSaveTimeout()");
    await operatorLine(p, saving ? notConfirmed : noLink);
    if (await notice(p).isVisible()) same("short timeout", await refusalWords(p), []);
    await until(action + " ready for retry", async () => await control.isEnabled() && controlReady(control), () => seen(flow(p)));
    same("still one unanswered " + method, waiting.length, 1);
  } finally {
    await p.evaluate("window.finishSaveTimeout?.()");
    await p.unroute(match);
    await Promise.all(waiting.map(route => route.abort().catch(() => {})));
  }
}

async function localSave(p: Page): Promise<Finding[]> {
  const controls = await visible(flow(p), "button,[role=button],input[type=submit],input[type=button],a")
    .evaluateAll((els: any[]) => els.map(e => ({
      text: (e.innerText || e.value || "").trim(), label: e.getAttribute("aria-label"), head: !!e.closest(".builder-head,.card-header,.card-head,header"),
    })).filter(c => /^save\b/i.test(c.text) || /^save\b/i.test(c.label || "")));
  return controls.length === 1 && controls[0]!.head && controls[0]!.text === "Save settings" ? [] :
    [{ rule: "One place", says: "expected only Save settings in the Flow header | saw " + JSON.stringify(controls) }];
}

async function oneSavePerTab(p: Tab, f: Fixture) {
  const faults: Obj[] = [];
  for (const edited of [false, true]) {
    if (edited) {
      await progress(p);
      await days(p).fill("12");
      await frame(p);
    }
    for (const view of ["flow-progress", "flow-names", "flow-links", "flow-from", "flow-test"] as const) {
      if (view === "flow-progress") await progress(p, false, edited ? "12" : "45");
      else await openView(p, view);
      for (const issue of await localSave(p)) faults.push({ view, edited, ...issue });
    }
  }
  await unchanged(p, f);
  same("one local Save before and after editing", faults, []);
}

async function combinedSave(p: Tab, f: Fixture) {
  await progress(p);
  await days(p).fill("12");
  await editName(p);
  await unchanged(p, f);
  const both = changed(f, { days: 12, name: "Checkpoint" });
  const hold = latch();
  let held = false;
  f.stage.hook.beforeReply = async req => {
    if (!isWrite(req) || !p.sent.includes(req)) return;
    held = true;
    await hold.wait;
  };
  try {
    await saveSettings(p).click();
    await until("combined reply held", () => held, () => p.sent);
    same("one press stored both edits", await read(f), both);
    // The other window reads the committed edits while the first still awaits its reply.
    const other = await editor(f, p.viewportSize()!.width);
    await progress(other, false, "12");
    const codes = await featurePanel(other, "codes");
    same("codes off", await codes.isChecked(), false);
    await codes.click();
    await save(other);
    same("one codes write", writes(other).length, 1);
    const expected = { ...both, codes: true };
    same("codes stored while reply held", await read(f), expected);
    const answer = responseToSave(p);
    hold.release();
    const reply = await answer;
    check(reply.ok(), "combined save accepted", [reply.status(), await reply.text()]);
    await settled(p);
    await verifySaved(p, f, expected);
    await progress(p, false, "12");
    await checkFeature(p, "codes", "12");
    same("one combined write", writes(p).length, 1);
  } finally {
    hold.release();
    delete f.stage.hook.beforeReply;
  }
}

// Remember controls seen on each tab, excluding the inspector's unrelated
// hidden screens and any hidden mirrors that are never operator inputs.
async function unlocked(p: Page) {
  return flow(p).locator(inputs + ", [role=radio], [data-insp-form=joined] button").evaluateAll((els: any[]) => {
    if (!els.length) return [];
    const win = els[0].ownerDocument.defaultView;
    const fields = win.__t120Fields ??= new WeakSet();
    for (const e of els) if (e.checkVisibility() || e.closest("[data-l12-screen]")) fields.add(e);
    return els.filter(e => fields.has(e) && !e.matches(":disabled,[readonly]") && !e.closest("[inert]") &&
      (e.matches("input,textarea,select") || !e.closest("[aria-disabled=true]")))
      .map(e => [e.closest("[data-l12-screen]")?.dataset.l12Screen, e.name || e.closest("[data-insp-control]")?.dataset.inspControl ||
        e.getAttribute("aria-label") || e.innerText]);
  });
}

async function saveDays(p: Tab, f: Fixture, timeout: boolean) {
  for (const view of ["flow-names", "flow-links", "flow-from", "flow-test"] as const) {
    await openView(p, view);
    if (view === "flow-test") await unfoldOptions(p, view);
    await unlocked(p);
  }
  await progress(p);
  await showScreen(p);
  await days(p).fill("12");
  await frame(p);
  await unchanged(p, f);
  const before = await unlocked(p);
  check(before.length && await days(p).isEditable() && await report(p).isEditable(), "editable Flow fields before saving", before);
  const pending = async () => {
    await frame(p);
    const free = await unlocked(p);
    same("all Flow fields and Save locked while waiting", {
      free, days: await days(p).inputValue(), disabled: await saveSettings(p).isDisabled(),
    }, { free: [], days: "12", disabled: true });
  };
  if (timeout) {
    await unanswered(p, "save", pending);
    same("timeout keeps draft days", await days(p).inputValue(), "12");
    same("fields unlocked after timeout", await unlocked(p), before);
    same("nothing stored before retry", await read(f), f.before);
    await save(p);
  } else {
    const gate = latch();
    let held = false;
    f.stage.hook.beforeReply = async req => {
      if (isWrite(req)) { held = true; await gate.wait; }
    };
    try {
      await saveSettings(p).click();
      await until("days save reply held", () => held, () => p.sent);
      await pending();
      const answer = responseToSave(p);
      gate.release();
      const reply = await answer;
      check(reply.ok(), "days accepted", [reply.status(), await reply.text()]);
      await settled(p);
    } finally { gate.release(); delete f.stage.hook.beforeReply; }
  }
  await until("unlocked after saving days", () => days(p).isEditable(), () => seen(flow(p)));
  same("days after reply", await days(p).inputValue(), "12");
  same("Save off after reply", await saveSettings(p).isDisabled(), true);
  same("only days stored", await read(f), changed(f, { days: 12 }));
  same("one write reached storage", writes(p).length, 1);
  await reload(p);
  await progress(p, false, "12");
  same("clean after reload", await saveSettings(p).isDisabled(), true);
}

async function addCondition(p: Page) {
  const item = at(p, 18);
  await visible(item, "[data-l12-show-add]").click();
  const rules = visible(item, "[data-l12-rule]");
  same("two conditions", await rules.count(), 2);
  await named(rules.nth(1), "rule_field").selectOption("email");
  await named(rules.nth(1), "rule_op").selectOption("eq");
  await named(rules.nth(1), "rule_text").fill("mail@example.test");
  await frame(p);
}

async function choiceWords(item: Locator): Promise<Finding[]> {
  const choices = (field: string) => named(item, field).locator("option").evaluateAll((els: any[]) =>
    els.map(e => [e.label, e.value] as const));
  const back = (await choices("back")).filter(([label, value]) => value === ":stay" || /stay/i.test(label));
  const got = { back, match: (await matchButtons(item).allInnerTexts()).map(s => s.trim()) };
  const expected = { back: [["Stay here", ":stay"]], match: ["All match", "Any match"] };
  return isDeepStrictEqual(got, expected) ? [] :
    [{ rule: "Words", says: "expected " + JSON.stringify(expected) + " | saw " + JSON.stringify(got) }];
}

async function noMatch(item: Locator) {
  const choices = matchButtons(item).or(visible(item, 'select[name="show_match"]'));
  same("no match choice with fewer than two conditions", await choices.allInnerTexts(), []);
}

async function matchLayout(item: Locator, selected: string): Promise<Finding[]> {
  await item.evaluate((e: any) => {
    for (const a of e.getAnimations({ subtree: true })) if (a.transitionProperty) a.finish();
  });
  const visits = button(flow(item.page()), /visits (and|&) links/i);
  const height = await visits.isVisible() ? (await visits.boundingBox())?.height : undefined;
  const choices = await matchButtons(item).evaluateAll((els: any[]) => els.map(e => {
    const win = e.ownerDocument.defaultView, s = win.getComputedStyle(e), r = e.getBoundingClientRect();
    const parent = win.getComputedStyle(e.parentElement);
    const range = e.ownerDocument.createRange();
    range.selectNodeContents(e);
    const words = range.getBoundingClientRect();
    return { text: e.innerText.trim(), left: r.left, right: r.right, top: r.top, bottom: r.bottom,
      height: r.height, gaps: [words.left - r.left, r.right - words.right], padding: [parseFloat(s.paddingLeft), parseFloat(s.paddingRight)],
      joined: e.parentElement === els[0].parentElement, border: parseFloat(parent.borderTopWidth) || parseFloat(s.borderTopWidth),
      pressed: e.getAttribute("aria-pressed"), background: s.backgroundColor, color: s.color };
  }));
  const out: Finding[] = [];
  const [a, b] = choices;
  if (choices.length !== 2 || !a || !b || a.text !== "All match" || b.text !== "Any match" ||
      !b.joined || !a.border || !b.border || Math.abs(a.right - b.left) > 1 ||
      Math.abs(a.top - b.top) > 1 || Math.abs(a.bottom - b.bottom) > 1 ||
      await visible(item, 'select[name="show_match"]').count())
    out.push({ rule: "Controls", says: "expected two joined match buttons | saw " + JSON.stringify(choices) });
  const navy = choices.filter(c => c.background === "rgb(27, 58, 92)");
  if (choices.some(c => Math.min(...c.gaps, ...c.padding) < 6))
    out.push({ rule: "Look", says: "expected at least 6 px on both sides of each match label | saw " + JSON.stringify(choices) });
  if (!height || choices.some(c => Math.abs(c.height - height) > 0.5))
    out.push({ rule: "Look", says: "expected Visits and links height | saw " + JSON.stringify({ height, choices }) });
  if (navy.length !== 1 || navy[0]?.text !== selected || navy[0].color !== "rgb(255, 255, 255)" ||
      choices.some(c => c.pressed !== null && c.pressed !== String(c.text === selected)))
    out.push({ rule: "Look", says: "expected only " + selected + " in white on navy | saw " + JSON.stringify(choices) });
  return out;
}

async function choiceNames(p: Tab, f: Fixture) {
  const item = await showScreen(p);
  await noMatch(item);
  await addCondition(p);
  same("Flow choice captions and values", await choiceWords(item), []);
  same("default match bar", await matchLayout(item, "All match"), []);
  await button(item, "Any match").click();
  same("pressed match bar", await matchLayout(item, "Any match"), []);
  await unchanged(p, f);
  await save(p);
  const expected = structuredClone(f.before);
  const show = expected.screens[1].show_when;
  show.match = "any";
  show.conditions.push({ when: "email", op: "eq", value: "mail@example.test" });
  await verifySaved(p, f, expected);
  await showScreen(p);
  same("reloaded match bar", await matchLayout(item, "Any match"), []);
  await button(item, "All match").click();
  same("back to All match", await matchLayout(item, "All match"), []);
  await visible(rangeRule(p).last(), "[data-l12-rule-remove]").click();
  await noMatch(item);
}

function isRepair(shot: string): shot is RepairState {
  return Object.hasOwn(repairShots, shot);
}

const flowNotice = "[data-l12-status], [data-insp-host-status], [role=status], [role=alert]";
const notice = (p: Page) => visible(flow(p), flowNotice).filter({ hasText: /\S/ }).first();
const savedMark = (p: Page) => flow(p).getByText(/^Saved\.?$/i).filter({ visible: true });
const rangeRule = (p: Page) => visible(at(p, 18), "[data-l12-rule]");

async function assertProgress(p: Page, value: string, saved: boolean) {
  await frame(p);
  const state = {
    days: await days(p).inputValue(), editable: await days(p).isEditable(),
    saved: await savedMark(p).count(), enabled: await saveSettings(p).isEnabled(),
    ready: await controlReady(saveSettings(p)),
  };
  const expected = { days: value, editable: true, saved: saved ? 1 : 0, enabled: !saved, ready: true };
  same("Progress after edit or reply, notice " + JSON.stringify(await notice(p).allInnerTexts()), state, expected);
}

async function withDisabledSave(p: Page, measure: () => Promise<void>) {
  const save = saveSettings(p);
  await save.evaluate((e: any) => { e.disabled = true; });
  try { await frame(p); await measure(); }
  finally { await save.evaluate((e: any) => { e.disabled = false; }); }
}

async function staleResult(p: Page): Promise<Finding[]> {
  const out: Finding[] = [];
  const result = { notices: (await notice(p).allInnerTexts()).map(t => t.replace(/\s+/g, " ").trim()), saved: await savedMark(p).count(),
    draft: await days(p).inputValue(), editable: await days(p).isEditable(),
    disabled: await saveSettings(p).isDisabled(), ready: await controlReady(saveSettings(p)) };
  const detail = " | saw " + JSON.stringify(result);
  if (!isDeepStrictEqual(result.notices, [notConfirmed]) || result.saved)
    out.push({ rule: "Words", says: "expected " + notConfirmed + detail });
  if (result.disabled || !result.ready)
    out.push({ rule: "Controls", says: "Save settings disabled after stale reply" + detail });
  if (result.draft !== "12" || !result.editable)
    out.push({ rule: "State", says: "expected editable draft of 12 days" + detail });
  return out;
}

async function lostFlowAnswer(p: Tab, f: Fixture, refuseRead: boolean, retry: "unchanged" | "reverted" | "inspect" = "reverted") {
  const stored: string[] = [];
  f.stage.hook.gate = ({ sql, path, method }) => {
    if (isWrite({ path, method }) && /^\s*(?:insert into|update|replace into|delete from)\s+leadgen_dyn_quote_settings\b/i.test(sql))
      stored.push(sql);
  };
  await progress(p);
  await days(p).fill("12");
  const hold = latch();
  let committed = false;
  f.stage.hook.beforeReply = async req => {
    if (!isWrite(req)) return;
    committed = true;
    await hold.wait;
  };
  await holdTimeout(p);
  const match = "**/dyn/l12/flow?*";
  try {
    await saveSettings(p).click();
    await until("Flow handler completed", () => committed, () => writes(p));
    same("successful PUT awaiting delivery", writes(p).map(r => [r.method, r.status]), [["PUT", 200]]);
    same("stored before loss", await read(f), changed(f, { days: 12 }));

    // The preflight GET has already succeeded. Only fail the browser's recovery
    // read, leaving the independent storage probe and subsequent retry alone.
    if (refuseRead) await watchLeaks(p, [failedRead]);
    if (refuseRead) await p.route(match, route => route.request().method() === "GET"
      ? route.fulfill({ status: 503, json: { error: failedRead } })
      : route.fallback());
    const [reply] = await Promise.all([
      p.waitForResponse(r => r.request().method() === "GET" && new URL(r.url()).pathname.endsWith(apiFlow)),
      p.evaluate("window.finishSaveTimeout()"),
    ]);
    await reply.finished();
    same("reread after lost answer", reply.status(), refuseRead ? 503 : 200);
    if (!refuseRead) same("reread sees own write", (await reply.json()).settings, changed(f, { days: 12 }));
    await until("recovery releases the form", async () => await days(p).isEditable() &&
      await controlReady(saveSettings(p)), () => seen(flow(p)));
    await assertProgress(p, "12", !refuseRead);
    if (refuseRead) await operatorLine(p, notConfirmed);
    same("no replay while recovering", writes(p).length, 1);
  } finally {
    delete f.stage.hook.beforeReply;
    hold.release();
    if (refuseRead) await p.unroute(match);
    await p.evaluate("window.finishSaveTimeout?.()");
  }
  if (!refuseRead || retry === "inspect") return;
  if (retry === "unchanged") {
    same("one storage mutation before retry", stored.length, 1);
    const before = f.requests.length;
    await saveSettings(p).click();
    await until("explicit retry confirms Saved", async () => await savedMark(p).isVisible() &&
      await saveSettings(p).isDisabled() && await controlReady(saveSettings(p)), () => seen(flow(p)));
    check(f.requests.slice(before).some(r => r.includes(apiFlow)), "second Save checked storage", f.requests.slice(before));
    await assertProgress(p, "12", true);
    same("one storage mutation including retry", stored.length, 1);
    await verifySaved(p, f, changed(f, { days: 12 }));
    await progress(p, false, "12");
    return;
  }
  await days(p).fill("45");
  await assertProgress(p, "45", false);
  await stay(p);
  await assertProgress(p, "45", false);
  same("still stored before retry", await read(f), changed(f, { days: 12 }));
  await save(p);
  await assertProgress(p, "45", true);
  same("one explicit retry", writes(p).length, 2);
  same("retry stored the visible 45 without a conflict", await read(f), f.before);
}

async function changeAfterFlowSave(p: Tab, f: Fixture, holdReply: boolean) {
  await progress(p);
  await days(p).fill("12");
  if (holdReply) {
    const hold = latch();
    let waiting = false;
    f.stage.hook.beforeReply = async req => {
      if (isWrite(req)) { waiting = true; await hold.wait; }
    };
    try {
      await saveSettings(p).click();
      await until("holding Flow save reply", () => waiting, () => writes(p));
      await frame(p);
      same("days and Save settings locked without premature Saved", {
        days: await days(p).inputValue(), editable: await days(p).isEditable(),
        enabled: await saveSettings(p).isEnabled(), saved: await savedMark(p).count(),
      }, { days: "12", editable: false, enabled: false, saved: 0 });
      const answer = responseToSave(p);
      hold.release();
      const reply = await answer;
      check(reply.ok(), "first edit accepted", [reply.status(), await reply.text()]);
      await until("unlocked after save reply", async () => await days(p).isEditable() &&
        await controlReady(saveSettings(p)), () => seen(flow(p)));
    } finally {
      hold.release();
      delete f.stage.hook.beforeReply;
    }
  } else {
    await save(p);
  }
  await assertProgress(p, "12", true);
  same("days stored after reply", await read(f), changed(f, { days: 12 }));
  await days(p).fill("21");
  await assertProgress(p, "21", false);
  same("only the original edit was stored", await read(f), changed(f, { days: 12 }));
}

async function conflict(west: Tab, f: Fixture) {
  const east = await editor(f, west.viewportSize()!.width);
  for (const [p, name] of [[east, "East"], [west, "West"]] as const) {
    await openRow(p, 18); await report(p).fill(name);
  }
  await save(east);
  await saveSettings(west).click();
  await message(west, /conflict|newer|changed|someone|another (window|tab)|out of date|reload/i);
  same("West kept", await report(west).inputValue(), "West");
  same("first writer wins", await read(f), changed(f, { name: "East" }));
}

async function recoverConflict(p: Tab, f: Fixture) {
  await conflict(p, f);
  same("conflict instructions", await refusalWords(p, refusals["flow-conflict"]), []);
  // Capture the selection on a real Copy command. Keep the stage's clipboard
  // across reload without relying on a shared machine clipboard.
  await p.bringToFront();
  const box = report(p);
  await box.evaluate((e: any) => {
    e.addEventListener("copy", (event: any) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      void e.ownerDocument.defaultView.navigator.clipboard.writeText(e.value.slice(e.selectionStart, e.selectionEnd));
    }, { once: true });
  });
  await box.click();
  await box.press("ControlOrMeta+a");
  await box.press("ControlOrMeta+c");
  const copied = await p.evaluate("navigator.clipboard.readText()") as string;
  same("copied conflict draft", copied, "West");
  await reload(p);
  await openRow(p, 18);
  same("first writer after reload", await box.inputValue(), "East");
  await box.click();
  await box.press("ControlOrMeta+a");
  await p.keyboard.insertText(copied);
  same("re-entered the copied draft", await box.inputValue(), "West");
  await save(p);
  same("West stored after following the instructions", await read(f), changed(f, { name: "West" }));
  await reload(p);
  await openRow(p, 18);
  same("West on reopening", await box.inputValue(), "West");
}

async function retryReady(p: Page) {
  const save = saveSettings(p);
  await until("Save settings ready for retry", async () => await save.isEnabled() && controlReady(save), () => seen(flow(p)));
  await save.click({ trial: true });
}

type Rejected = Extract<RepairState, keyof typeof refusals>;
async function rejectedDraft(p: Tab, f: Fixture, shot: Exclude<Rejected, "flow-conflict" | "flow-condition-unfinished">,
  findings: Finding[]) {
  // Capture what the operator actually entered, including empty controls, both
  // rows of a duplicate and the original rule before the unfinished second one.
  let draft: Locator;
  switch (shot) {
    case "flow-screen-long-address":
    case "flow-screen-long-duplicate":
    case "flow-screen-address":
      await showScreen(p);
      draft = address(p);
      await draft.fill(shot === "flow-screen-long-duplicate" ? "start" : "Has Space");
      break;
    case "flow-condition-long-range":
    case "flow-condition-range-empty":
    case "flow-condition-number-empty": {
      await showScreen(p);
      await originalCondition(p);
      const rule = rangeRule(p);
      await named(rule, "rule_field").selectOption("rating");
      const range = shot !== "flow-condition-number-empty";
      await named(rule, "rule_op").selectOption(range ? "range" : "gt");
      if (range) await named(rule, "rule_from").fill("1");
      const empty = range ? named(rule, "rule_to") : visible(rule, "input:not([type=hidden])");
      await empty.fill("");
      draft = visible(rule, "select,input");
      break;
    }
    case "flow-links-limit":
    case "flow-links-duplicate": {
      await openView(p, "flow-links");
      await visible(flow(p), "[data-l12-add]").click();
      draft = named(visible(flow(p), "[data-l12-link]"), "section");
      same("one new screen link", await draft.count(), f.before.links.length + 1);
      await draft.last().selectOption(f.sections[37]!);
      same("chosen destinations", await draft.evaluateAll((els: any[]) => els.map(e => e.value)),
        [...f.before.links.map((l: Obj) => l.section), f.sections[37]]);
      break;
    }
    case "flow-answer-limit": {
      await fromLink(p, false);
      await visible(flow(p), "[data-l12-prefill-add]").click();
      const params = named(flow(p), "prefill_param"), questions = named(flow(p), "prefill_question");
      const extra = f.initial.questions.find((q: Obj) => !f.before.prefill.some((item: Obj) => item.question === q.id));
      await params.last().fill("key20");
      await questions.last().selectOption(extra.id);
      same("21 different link answers", new Set(await questions.evaluateAll((els: any[]) => els.map(e => e.value))).size, 21);
      draft = params.or(questions);
      break;
    }
    case "flow-answer-duplicate":
    case "flow-answer-space": {
      await fromLink(p, true);
      const params = named(flow(p), "prefill_param"), questions = named(flow(p), "prefill_question");
      if (shot === "flow-answer-space") await params.fill("mail address");
      else {
        const email = await questions.inputValue();
        await visible(flow(p), "[data-l12-prefill-add]").click();
        await params.nth(1).fill("contact");
        await questions.nth(1).selectOption(email);
      }
      draft = params.or(questions);
      break;
    }
    case "flow-from-limit":
    case "flow-from-long":
    case "flow-from-dash":
    case "flow-from-duplicate":
      await fromLink(p, false);
      await scalar(p, "ads").click();
      draft = await extraIds(p);
      const ids = shot === "flow-from-limit" ? Array.from({ length: 11 }, (_, i) => "x" + i).join(",") :
        shot === "flow-from-long" ? "x".repeat(41) : shot === "flow-from-dash" ? "ad-id" : "fbx2,fbx2";
      await draft.fill(ids);
      same("entered click IDs", await draft.inputValue(), ids);
      break;
    case "flow-condition-limit": {
      const item = await showScreen(p);
      const rules = rangeRule(p);
      await reveal(item, "[name=rule_field]", /condition|show when/i);
      same("Step 18 starts at the limit", await rules.count(), 20);
      await visible(item, "[data-l12-show-add]").click();
      same("added condition 21", await rules.count(), 21);
      await named(rules.last(), "rule_field").selectOption("email");
      await named(rules.last(), "rule_op").selectOption("neq");
      await named(rules.last(), "rule_text").fill("option21@example.test");
      draft = visible(rules, "input,select");
      break;
    }
    case "flow-condition-long-second":
    case "flow-condition-second":
      await showScreen(p);
      await originalCondition(p);
      await visible(at(p, 18), "[data-l12-show-add]").click();
      same("second condition has no field", await named(rangeRule(p).nth(1), "rule_field").inputValue(), "");
      draft = visible(rangeRule(p), "input,select");
      break;
  }
  const values = () => draft.evaluateAll((els: any[]) => els.map(e => [e.name, e.value]));
  const before = await values();
  check(before.length, "draft to refuse", before);
  const clickId = shot === "flow-from-dash" || shot === "flow-from-long";
  const known = validation[shot as keyof typeof validation];
  if (known) await watchLeaks(p, ["Choose a different screen for each link.", "Use up to 20 screen links.",
    "Use up to 10 extra click id names.", "Fill up to 20 answers from the link.", "Use up to 20 conditions for a screen."]);
  if (clickId) await watchLeaks(p, ["Use 1 to 40 letters, numbers or underscores for a click id name."]);
  const replies: { status: number; body: string }[] = [];
  f.stage.hook.beforeReply = async (req, res) => {
    if (isWrite(req)) replies.push({ status: res.status, body: await res.text() });
  };
  try {
    await saveSettings(p).click();
    await notice(p).waitFor();
    await retryReady(p);
  } finally { delete f.stage.hook.beforeReply; }
  if (!((shot === "flow-condition-second" || shot === "flow-condition-long-second" || shot === "flow-from-long") && !replies.length) &&
      (replies.length !== 1 || replies[0]!.status < 400 || replies[0]!.status >= 500))
    findings.push({ rule: "Controls", says: "expected real Flow validation refusal | saw " + JSON.stringify({ before, replies }) });
  if (known && !replies.some(r => JSON.parse(r.body).issues?.some((issue: Obj) => issue.code === known[0])))
    findings.push({ rule: "State", says: "expected server issue " + known[0] + " | saw " + JSON.stringify(replies) });
  if (shot === "flow-condition-limit") {
    const expected = [...f.before.screens[1].show_when.conditions, { when: "email", op: "neq", value: "option21@example.test" }];
    same("21 conditions sent for Step 18", writes(p).map(req => JSON.parse(req.body).screens[1].show_when.conditions), [expected]);
    same("21 conditions kept after refusal", await rangeRule(p).count(), 21);
  }
  if (clickId || known) {
    const leaks = await p.evaluate<string[]>("window.t120Leaks");
    if (leaks.length) findings.push({ rule: "Words", says: "server validation message shown " + JSON.stringify(leaks) });
  }
  same("draft after refusal " + shot, await values(), before);
  same("refusal left storage untouched " + shot, await read(f), f.before);
  return [saveSettings(p), notice(p)];
}

async function openRepair(p: Tab, f: Fixture, shot: RepairState, findings: Finding[]): Promise<Locator[]> {
  if (isAnswerState(shot)) {
    const { op, many } = answerStates[shot];
    await chooseAnswers(p, op, many);
    const rule = rangeRule(p);
    await rule.scrollIntoViewIfNeeded();
    check(await saveSettings(p).isEnabled(), "unsaved answer selection", await seen(rule));
    await unchanged(p, f);
    if (shot === "flow-condition-eight") {
      // Put keyboard focus on the first switch for the picture, then Tab
      // through all the others without assuming where Remove sits in tab order.
      await answerSwitches(p).nth(1).focus();
      await p.keyboard.press("Shift+Tab");
    }
    return [named(rule, "rule_field"), named(rule, "rule_op"), visible(rule, "[data-l12-rule-remove]"),
      answerSwitches(p).first(), ...(many ? [] : [answerSwitches(p).last()])];
  }
  switch (shot) {
    case "flow-list-first-timeout":
    case "flow-progress-second-timeout":
    case "flow-list-first-fails-early":
    case "flow-list-first-fails-late":
    case "flow-progress-second-fails-early":
    case "flow-progress-second-fails-late":
      return splitOpening(p, f, shot, findings);
    case "flow-list-unloaded":
      await failureCase(p, f, "opening", "unread", findings);
      return [flow(p).getByText(notLoaded, { exact: true }).filter({ visible: true }).first()];
    case "flow-progress-unconfirmed":
      await lostFlowAnswer(p, f, true, "inspect");
      return [saveSettings(p), days(p), notice(p)];
    case "flow-progress-missing-codes":
    case "flow-progress-extra-setting":
    case "flow-progress-altered-screen":
    case "flow-progress-old-days": {
      await progress(p);
      await days(p).fill("12");
      // A competing change after opening is folded into the outgoing PUT.
      // Nothing in the local edit touches codes or the existing screen list.
      const missing = shot === "flow-progress-missing-codes";
      if (missing) await f.stage.send("PUT", f.path, { ...f.before, codes: true });
      const submitted = { ...changed(f, { days: 12 }), ...(missing && { codes: true }) };
      const answer = shot === "flow-progress-old-days" ? f.initialSave : { settings: changed(f, { days: 12 }) };
      if (shot === "flow-progress-extra-setting") answer.settings.test_all = true;
      if (shot === "flow-progress-altered-screen") answer.settings.screens[0].address = "elsewhere";
      await p.route("**/dyn/l12/flow?*", route => route.request().method() === "PUT"
        ? route.fulfill({ status: 200, json: answer }) : route.fallback());
      const [reply] = await Promise.all([responseToSave(p), saveSettings(p).click()]);
      const body = await reply.json();
      same("complete merged PUT", reply.request().postDataJSON(), submitted);
      same("mismatched success", [reply.status(), body], [200, answer]);
      same("returned days", body.settings.remember.days, shot === "flow-progress-old-days" ? 45 : 12);
      check(!isDeepStrictEqual(body.settings, submitted), "reply must differ from submitted settings", body);
      await frame(p);
      await until("stale reply settled", async () => await controlReady(saveSettings(p)) &&
        await days(p).isEditable(), () => seen(flow(p)));
      same("no additional write", writes(p), []);
      same("server retains the preflight record", await read(f), { ...f.before, ...(missing && { codes: true }) });
      return [saveSettings(p), days(p)];
    }
    case "flow-progress-server":
      await failureCase(p, f, "save", "large");
      return [saveSettings(p), days(p), notice(p)];
    case "flow-test-refused":
    case "flow-test-server": {
      const local = shot === "flow-test-refused";
      await failureCase(p, f, "link", local ? "empty" : "noKey");
      return [makeLink(p), scalar(p, "mark").first(), flow(p).getByText(local ? markFirst : linkUnavailable, { exact: true }).first()];
    }
    case "flow-copy-warning": {
      await watchLeaks(p, [rawWarning]);
      await p.route("**/dyn/l8/test-link", async route => {
        const good = await f.stage.send("POST", "/dyn/l8/test-link", route.request().postDataJSON());
        await route.fulfill({ status: 200, json: { ...good, warning: rawWarning } });
      });
      const links = await generate(p);
      same("warning preserves both signed addresses", (await displayedLinks(p)).sort(), links.sort());
      return [...await urls(p).all(), ...await copyButtons(p, "flow-copy").all()];
    }
    case "flow-copy-copied": {
      const controls = await openView(p, "flow-copy", findings);
      const [url] = await displayedLinks(p);
      check(url, "link to copy", await seen(flow(p)));
      const before = f.requests.length;
      await copy(p, url);
      same("copied first address", await p.evaluate("window.__copied"), [url]);
      same("Copy sends nothing", f.requests.slice(before), []);
      const line = (await freshArea(p)).getByText(/\bCopied\b/i).filter({ visible: true }).first();
      await line.scrollIntoViewIfNeeded();
      return [...controls, line];
    }
    case "flow-condition-list": {
      const rule = await selectPlan(p);
      return ["rule_field", "rule_op", "rule_value"].map(key => named(rule, key));
    }
    case "flow-progress-saved":
      await progress(p);
      await days(p).fill("12");
      await save(p);
      return [remember(p), days(p), saveSettings(p), savedMark(p).first()];
    case "flow-conflict":
      await conflict(p, f);
      return [saveSettings(p), notice(p)];
    case "flow-condition-unfinished": {
      await openRow(p, 1);
      const welcome = at(p, 1);
      await visible(welcome, "[data-l12-show-add]").click();
      same("no field chosen", await named(welcome, "rule_field").inputValue(), "");
      await saveSettings(p).click();
      await notice(p).waitFor();
      await retryReady(p);
      await unchanged(p, f);
      return [saveSettings(p), notice(p), named(welcome, "rule_field")];
    }
    case "flow-condition-between": {
      await showScreen(p);
      await originalCondition(p);
      const rule = rangeRule(p);
      await named(rule, "rule_field").selectOption("rating");
      await named(rule, "rule_op").selectOption("range");
      await named(rule, "rule_from").fill("1");
      await named(rule, "rule_to").fill("5");
      await rule.scrollIntoViewIfNeeded();
      return ["rule_field", "rule_op", "rule_from", "rule_to"].map(key => named(rule, key));
    }
    default:
      return rejectedDraft(p, f, shot, findings);
  }
}

async function savedHead(p: Page): Promise<Finding[]> {
  // A flex wrapper around Saved and Save can wrap as a unit. Include all the
  // painted text in the card head, even words in display:contents elements.
  const lines = await saveSettings(p).evaluate((save: any) => {
    const head = save.closest(".builder-head,.card-header,.card-head,header");
    const words: { text: string; y: number }[] = [];
    if (!head) return words;
    const doc = head.ownerDocument;
    const walker = doc.createTreeWalker(head, 4);
    const range = doc.createRange();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.data.trim() || n.parentElement.closest("option,svg,style,script")) continue;
      const parent = n.parentElement;
      const style = doc.defaultView.getComputedStyle(parent);
      if (style.display !== "contents" && !parent.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 1 && r.height > 1)
        words.push({ text: n.data.trim(), y: r.top + r.height / 2 });
    }
    return words;
  });
  const y = lines.map(line => line.y);
  return lines.some(line => /^Saved\.?$/i.test(line.text)) && Math.max(...y) - Math.min(...y) <= 4 ? [] :
    [{ rule: alignment, says: "expected Saved and Save settings in one row with the head | saw " + JSON.stringify(lines) }];
}

async function longNotice(status: Locator, width: number): Promise<Finding[]> {
  const got = await status.evaluate((e: any) => {
    const doc = e.ownerDocument, walker = doc.createTreeWalker(e, 4), range = doc.createRange();
    const lines: number[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.data.trim()) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        const y = r.top + r.height / 2;
        if (r.width && r.height && !lines.some(v => Math.abs(v - y) <= 2)) lines.push(y);
      }
    }
    return { titles: [e, ...e.querySelectorAll("[title]")].map(n => n.title as string), lines, text: e.innerText as string };
  });
  const out: Finding[] = [], detail = " | saw " + JSON.stringify(got);
  if (!got.titles.some(t => t.includes(refusalName)))
    out.push({ rule: "Words", says: "expected full name in title " + refusalName + detail });
  if (!got.lines.length || got.lines.length > (width === 390 ? 2 : 1))
    out.push({ rule: alignment, says: "too many or no painted refusal lines" + detail });
  if (got.text.trim().split(/\s+/).length > 12)
    out.push({ rule: "Words", says: "more than twelve words including the name" + detail });
  return out;
}

async function refusalWords(p: Page, expected?: string): Promise<Finding[]> {
  const text = (await notice(p).innerText()).replace(/\s+/g, " ").trim();
  const words = text.replace(/^(?:Welcome|Step \d{2})[:,]\s*/, "").split(" ").filter(word => /[\p{L}\p{N}]/u.test(word)).length;
  const out: Finding[] = [];
  if (expected && text !== expected)
    out.push({ rule: "Words", says: "expected " + JSON.stringify(expected) + " | saw " + JSON.stringify(text) });
  if (!words || words > 12) out.push({ rule: "Words", says: "refusal of " + words + " words | saw " + JSON.stringify(text) });
  if (/show this screen only when/i.test(text))
    out.push({ rule: "Words", says: "old heading in refusal | saw " + JSON.stringify(text) });
  return out;
}

const answerSwitches = (p: Page) => visible(rangeRule(p), "[data-l12-rule-choice]");
const answerList = (p: Page) => visible(rangeRule(p), "[data-l12-rule-choices]");

async function focusRing(item: Locator, index: number): Promise<Finding[]> {
  const got = await item.evaluate((el: any) => {
    const doc = el.ownerDocument, style = doc.defaultView.getComputedStyle(el);
    const list = el.closest("[data-l12-rule-choices]");
    const rect = list.getBoundingClientRect(), box = el.getBoundingClientRect();
    // clientWidth excludes the scrollbar. An inset outline takes no extra space.
    const left = rect.left + list.clientLeft, top = rect.top + list.clientTop;
    const right = left + list.clientWidth, bottom = top + list.clientHeight;
    const outline = style.outlineStyle !== "none" && style.outlineColor !== "rgba(0, 0, 0, 0)"
      ? parseFloat(style.outlineWidth) : 0;
    const spread = Math.max(0, ...style.boxShadow.split(/,(?![^(]*\))/).map((shadow: string) => {
      const lengths = shadow.match(/-?[\d.]+px/g);
      return !lengths?.[3] || shadow.includes("inset") || shadow.includes("rgba(0, 0, 0, 0)") ? 0 : parseFloat(lengths[3]);
    }));
    const extra = Math.max(spread, outline ? outline + parseFloat(style.outlineOffset) : 0);
    const active = doc.activeElement;
    return { focused: el === active && el.matches(":focus-visible"),
      active: [active?.tagName, active?.name, active?.getAttribute("data-l12-rule-choice")],
      outline, offset: style.outlineOffset, spread, extra, clip: { left, top, right, bottom }, box: box.toJSON(),
      clipped: box.left - extra < left - 0.5 || box.top - extra < top - 0.5 ||
        box.right + extra > right + 0.5 || box.bottom + extra > bottom + 0.5 };
  });
  const issue = !got.focused ? "Tab missed switch" : !got.outline && !got.spread ? "no visible focus ring" :
    got.clipped ? "focus ring clipped by answer list" :
    got.outline !== 2 || got.offset !== "2px" || got.extra !== 4 ? "expected a 2px focus ring 2px outside the switch (T266)" : "";
  return issue ? [{ rule: alignment, says: issue + " on " + eightAnswers[index] + " | saw " + JSON.stringify(got) }] : [];
}

async function chooseAnswers(p: Page, op: "in" | "not_in", many = false) {
  await showScreen(p);
  await originalCondition(p);
  const rule = rangeRule(p);
  if (many) await named(rule, "rule_field").selectOption("plan");
  await named(rule, "rule_op").selectOption(op);
  const answers = answerSwitches(p);
  same("answer count", await answers.count(), many ? 8 : 2);
  if (many) {
    // Reach the last answer and return to the first, leaving the list at its start.
    if (await answers.first().isChecked()) await answers.first().click();
    await answers.last().click();
    same("last answer on", await answers.last().isChecked(), true);
    await answers.first().click();
    same("first answer on", await answers.first().isChecked(), true);
    same("last answer still on", await answers.last().isChecked(), true);
    return;
  }
  const yes = answers.first(), no = answers.last();
  // The old single value may be kept or cleared when switching comparisons.
  if (await yes.isChecked()) await yes.click();
  same("Yes off", await yes.isChecked(), false);
  if (await no.isChecked()) await no.click();
  same("No off", await no.isChecked(), false);
  // Press the painted word itself, even when the label fills the whole row.
  await no.scrollIntoViewIfNeeded();
  const point = await no.evaluate((e: any) => {
    const label = e.labels?.[0] ?? e.closest("label") ?? e.parentElement;
    const doc = e.ownerDocument, walker = doc.createTreeWalker(label, 4), range = doc.createRange();
    while (walker.nextNode()) {
      if (walker.currentNode.data.trim() !== "No") continue;
      range.selectNodeContents(walker.currentNode);
      const r = range.getBoundingClientRect();
      if (r.width && r.height) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
  });
  check(point, "missing No label", await seen(rule));
  await p.mouse.click(point.x, point.y);
  same("press No name", await no.isChecked(), true);
  await no.click();
  same("press No switch off", await no.isChecked(), false);
  await no.click();
  same("press No switch on", await no.isChecked(), true);
  same("Yes remains off", await yes.isChecked(), false);
}

async function saveAnswers(p: Tab, f: Fixture, op: "in" | "not_in") {
  await chooseAnswers(p, op);
  await unchanged(p, f);
  await save(p);
  const expected = structuredClone(f.before);
  expected.screens[1].show_when.conditions = [{ when: opened, op, values: ["no"] }];
  await verifySaved(p, f, expected);
  const item = await showScreen(p);
  await reveal(item, "[name=rule_field]", /condition|show when/i);
  const rule = rangeRule(p);
  same("reloaded field", await named(rule, "rule_field").inputValue(), opened);
  same("reloaded comparison", await named(rule, "rule_op").inputValue(), op);
  same("No alone after reload", await answerSwitches(p).evaluateAll((els: any[]) =>
    els.map(e => [(e.labels?.[0] ?? e.closest("label") ?? e.parentElement).innerText.trim(), e.checked])),
    [["Yes", false], ["No", true]]);
}

async function switchLayout(p: Page, width: number, comparison: string, many: boolean): Promise<Finding[]> {
  const rule = rangeRule(p);
  const head = await visible(rule, "[name=rule_field],[name=rule_op],[data-l12-rule-remove]").evaluateAll((els: any[]) =>
    els.map(e => {
      const r = e.getBoundingClientRect(), box = e.closest("[data-l12-rule]").getBoundingClientRect();
      return { name: e.hasAttribute("data-l12-rule-remove") ? "remove" : e.name,
        text: (e.selectedOptions?.[0]?.label ?? e.innerText).trim(), y: r.top + r.height / 2,
        top: r.top, bottom: r.bottom, left: r.left, right: r.right,
        cut: r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1 };
    }));
  const field = head.find(e => e.name === "rule_field"), op = head.find(e => e.name === "rule_op");
  const remove = head.find(e => e.name === "remove");
  const out: Finding[] = [];
  if (!field || !op || !remove || remove.text !== "Remove" || op.text.toLowerCase().replace(/^is /, "") !== comparison)
    out.push({ rule: "Controls", says: "expected " + comparison + " and Remove | saw " + JSON.stringify(head) });
  if (!field || !op || !remove || head.some(e => e.cut) || Math.abs(op.y - remove.y) > 4 || op.right > remove.left + 1 ||
      (width === 390 ? field.bottom > Math.min(op.top, remove.top) + 1
        : Math.abs(field.y - op.y) > 4 || field.right > op.left + 1))
    out.push({ rule: alignment, says: "expected Remove beside comparison inside box | saw " + JSON.stringify(head) });

  const got = await answerList(p).evaluate((list: any) => {
    const doc = list.ownerDocument, win = doc.defaultView, rule = list.closest("[data-l12-rule]");
    const bounds = rule.getBoundingClientRect(), rect = list.getBoundingClientRect();
    const initial = list.scrollTop, overflow = win.getComputedStyle(list).overflowY;
    list.scrollTop = 0;
    const rows = [...list.querySelectorAll("[data-l12-rule-choice]")].map(e => {
      const label = e.labels?.[0] ?? e.closest("label") ?? e.parentElement;
      const walker = doc.createTreeWalker(label, 4), range = doc.createRange();
      const text = label.innerText.trim();
      while (walker.nextNode()) if (walker.currentNode.data.trim() === text) {
        range.selectNodeContents(walker.currentNode);
        break;
      }
      // Check each row at a scroll position where it should be entirely readable.
      const offset = e.getBoundingClientRect().top - rect.top + list.scrollTop;
      list.scrollTop = Math.max(0, offset - list.clientHeight / 2);
      const box = e.getBoundingClientRect(), word = range.getBoundingClientRect();
      const top = Math.min(box.top, word.top), bottom = Math.max(box.bottom, word.bottom);
      const cut = !word.width || !word.height || [box, word].some(r =>
        r.left < Math.max(bounds.left, rect.left) - 1 || r.right > Math.min(bounds.right, rect.right) + 1 ||
        r.top < Math.max(bounds.top, rect.top) - 1 || r.bottom > Math.min(bounds.bottom, rect.bottom) + 1);
      const middle = rect.left + rect.width / 2;
      return { text, checked: e.checked, width: box.width, height: box.height, appearance: win.getComputedStyle(e).appearance,
        sides: word.left < middle && box.right > middle,
        left: word.left, right: box.right, gap: box.left - word.right,
        dy: box.top + box.height / 2 - word.top - word.height / 2, cut,
        top: top + list.scrollTop, bottom: bottom + list.scrollTop, scroll: list.scrollTop };
    });
    list.scrollTop = initial;
    return { rows, top: rect.top, bottom: rect.bottom, overflow, height: list.clientHeight, total: list.scrollHeight,
      inside: list !== rule && rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1 && rect.bottom <= bounds.bottom + 1 };
  });
  const { rows } = got, detail = " | saw " + JSON.stringify(got);
  const expected = many ? eightAnswers : ["Yes", "No"];
  if (!isDeepStrictEqual(rows.map(r => r.text), expected) ||
      !isDeepStrictEqual(rows.filter(r => r.checked).map(r => r.text), many ? [expected[0], expected[7]] : ["No"]) ||
      rows.some(r => r.appearance !== "none" || Math.abs(r.width - 26) > 0.5 || Math.abs(r.height - 15) > 0.5))
    out.push({ rule: "Controls", says: "expected drawn 26 x 15 answer switches for " + JSON.stringify(expected) + detail });
  if (got.top < Math.max(...head.map(e => e.bottom)) - 1 ||
      rows.some((r, i) => !r.sides || r.gap < 0 || Math.abs(r.dy) > 4 || Math.abs(r.right - rows[0]!.right) > 1 ||
        Math.abs(r.left - rows[0]!.left) > 1 || (i && r.top < rows[i - 1]!.bottom - 1)))
    out.push({ rule: alignment, says: "expected separate rows below condition, name left and switch right" + detail });
  if (!got.inside || rows.some(r => r.cut))
    out.push({ rule: alignment, says: "answer cut or outside box" + detail });
  if (many ? !/^(auto|scroll)$/.test(got.overflow) || got.total <= got.height || !rows.at(-1)?.scroll
    : got.total > got.height + 1)
    out.push({ rule: alignment, says: "only eight answers should scroll inside the condition" + detail });
  return out;
}

async function betweenLayout(p: Page, width: number): Promise<Finding[]> {
  const got = await rangeRule(p).evaluate((rule: any) => {
    const bounds = rule.getBoundingClientRect();
    const win = rule.ownerDocument.defaultView;
    const ctx = rule.ownerDocument.createElement("canvas").getContext("2d");
    const items = [...rule.querySelectorAll("select,input,button")].filter(e => e.checkVisibility()).map(e => {
      const r = e.getBoundingClientRect(), s = win.getComputedStyle(e);
      const text = (e.selectedOptions?.[0]?.label ?? e.value ?? e.innerText).trim();
      const label = e.matches("button") ? e.innerText.trim() : text;
      ctx.font = s.fontWeight + " " + s.fontSize + " " + s.fontFamily;
      const room = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
      const cut = (e.matches("input") && ctx.measureText(text).width > room + 1) ||
        r.left < bounds.left - 1 || r.right > bounds.right + 1 || r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1;
      return { name: e.name, value: e.value, label, title: e.title, cut, room, height: r.height, y: r.top + r.height / 2 };
    });
    return items;
  });
  const out: Finding[] = [];
  const lines: number[] = [];
  for (const item of got) if (!lines.some(y => Math.abs(y - item.y) <= 4)) lines.push(item.y);
  const want = width === 390 ? 2 : 1;
  if (lines.length !== want) out.push({ rule: alignment,
    says: "expected " + want + " condition lines, saw " + lines.length + " | " + JSON.stringify(got) });
  if (got.some(item => item.cut)) out.push({ rule: alignment, says: "condition cut | saw " + JSON.stringify(got) });
  const field = (key: string) => got.find(item => item.name === key);
  const heights = got.filter(c => ["rule_field", "rule_op", "rule_from", "rule_to"].includes(c.name)).map(c => c.height);
  if (heights.length !== 4 || Math.max(...heights) - Math.min(...heights) > 0.5)
    out.push({ rule: "Look", says: "unequal between box heights | saw " + JSON.stringify(got) });
  if (field("rule_field")?.value !== "rating" || !/^(is )?between$/i.test(field("rule_op")?.label ?? "") ||
    field("rule_from")?.value !== "1" || field("rule_to")?.value !== "5")
    out.push({ rule: "Controls", says: "expected Rating between 1 and 5 | saw " + JSON.stringify(got) });
  if (!got.some(item => item.label === "Remove" && item.title === "Remove condition"))
    out.push({ rule: "Words", says: "expected Remove titled Remove condition | saw " + JSON.stringify(got) });
  return out;
}
