import { it, vi } from "vitest";
import { isDeepStrictEqual as same } from "node:util";
import type { Page, Locator } from "playwright";
import * as events from "./helpers/dyn-t142-page";
import { API, editSection, next, words as textPart, openStage, EDITOR, type Stage, type Obj } from "./helpers/t39-stage";
import * as names from "./helpers/dyn-t255-page";
import { answers as renameReplies } from "./helpers/dyn-t255-pieces";
import { EYES } from "./helpers/dyn-t128-page";
import { LINE } from "./helpers/dyn-t228";
import { byName, line, openAt, openTab, pressAndHear, settle } from "./helpers/dyn-t241-pieces";
import * as rule from "./helpers/dyn-t249";
import * as list from "./helpers/dyn-t257";
import * as lost from "./helpers/dyn-t262";
import { confirmRuleDelete } from "./helpers/s0-studio-question";
import * as create from "./helpers/dyn-t265-lead";
import * as bid from "./helpers/dyn-t270";
import { like, most, twoDecimals, typeIn, saveButton } from "./helpers/dyn-t244-offer";
import * as product from "./helpers/dyn-t278";
import { field as productField, fold as planFold } from "./helpers/dyn-t242-offer";
import { openShop } from "./helpers/dyn-t29-shop";
import { inWorld } from "./helpers/dyn-t253";
import { wire, SENTENCE } from "./helpers/dyn-t271";
import * as reply from "./helpers/dyn-t276";
import * as fold from "./helpers/dyn-t287";
import { open as openAuction, type State } from "./helpers/dyn-t290";
import * as heading from "./helpers/dyn-t297";
import * as again from "./helpers/dyn-t324";
import { UNSURE, spots } from "./helpers/dyn-t305";

type Row = Record<string, any>;
type Width = 390 | 1280;
type Reading = { save: any; panel: any; store: any; canvas: any; visitor: any };
type Check = (ok: unknown, why: string) => void;
type Action = (r: Reading, check: Check) => Promise<void>;
type Step = (screen: string, actions: Record<string, Action>) => Promise<void>;
const clean = (v: unknown) =>
  String(v instanceof Error ? v.message : v)
    .replaceAll("|", "/")
    .replace(/\s+/g, " ")
    .trim();
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
async function poll(test: () => Promise<unknown>, why: string, ms = 15000) {
  for (const end = Date.now() + ms; ;) {
    if (await test()) return;
    if (Date.now() >= end) throw Error(why);
    await pause(100);
  }
}

// A step can repeat one operation on several inputs. Keep each input's readings
// together by index, even when an earlier interaction or observation failed.
async function walk(task: string, width: Width, run: (step: Step) => Promise<void>) {
  const failures: string[] = [];
  const step: Step = async (screen, actions) => {
    const errors: string[] = [],
      rows: Reading[] = [];
    for (const [action, act] of Object.entries(actions)) {
      const r: Reading = { save: null, panel: null, store: null, canvas: null, visitor: null };
      rows.push(r);
      const check: Check = (ok, why) => {
        if (!ok) errors.push(action + " " + clean(why).slice(0, 200));
      };
      try {
        await act(r, check);
      } catch (e) {
        check(false, "could not finish " + clean(e));
      }
    }
    const result: Row = {};
    for (const k of Object.keys(rows[0]!) as (keyof Reading)[]) {
      const values = rows.map((x) => x[k] ?? null);
      result[k] = values.length === 1 || values.every((x) => x === null) ? values[0] : values;
    }
    if (errors.length) {
      result.ERROR = errors.join(", ").slice(0, 500);
      failures.push(screen + " " + result.ERROR);
    }
    const prefix = ["HAND", task, screen, width, Object.keys(actions).join(" then ")].map(clean).join("|") + "|";
    const json = () => JSON.stringify(result).replaceAll("|", "\\u007c");
    if (prefix.length + json().length > 2890) {
      for (const key of Object.keys(result)) {
        const s = JSON.stringify(result[key]);
        if (s.length > 365) result[key] = s.slice(0, 340) + "…";
      }
    }
    if (prefix.length + json().length > 2950) {
      for (const key of Object.keys(result)) {
        if (typeof result[key] === "string") result[key] = clean(result[key]).slice(0, 175);
      }
    }
    process.stdout.write(prefix + json() + "\n");
  };
  try {
    await run(step);
  } catch (e) {
    await step("Opening the editor", {
      "open the editor": async () => {
        throw e;
      },
    });
  }
  if (failures.length) throw Error(failures.join("\n").slice(0, 1600));
}

function task(id: string, title: string, run: (width: Width, step: Step) => Promise<void>) {
  for (const width of [390, 1280] as const) it(`${id} ${width} ${title}`, () => walk(id, width, (step) => run(width, step)), 150_000);
}
function ready<T extends Page>(p: T) {
  p.setDefaultTimeout(15000);
  p.setDefaultNavigationTimeout(15000);
  return p;
}

task("T142.1", "Retry a refused Event plan", async (width, step) => {
  function trySave(which: events.Which, name: string): Action {
    return async (r, check) => {
      const w = await events.spring(width);
      try {
        const p = ready(w.p),
          { answer, line, raw } = events.ANSWERS[name]!;
        await events.applyNick(p);
        const before = await events.read(p, which, line);
        await events.store(w, which, answer, line);
        await words(p, line).waitFor();
        const refused = await events.read(p, which, line);
        r.save = w.puts.map((x) => x.answered);
        r.panel = { lines: refused.lines.map((x) => [x.text, x.where]), dirty: refused.dot };
        r.store = { unchanged: same(await w.stored(), w.first) };
        check(r.store.unchanged && same(r.save, [answer.status]), "refusal changed the plan or sent multiple requests");
        for (const fault of await events.refusal(p, which, line, raw, before)) if (fault.rule !== "Look") check(false, fault.says);
        check(
          !(await events.appeared(p)).some((t) => /\bsaved\b/i.test(t.replace(/not saved|unsaved changes/gi, ""))),
          "flashed a false Saved",
        );
        await events.backAsks(w);
        r.panel.back = w.asked.slice();
        r.panel.kept = await events.readStart(p);
        check(same(r.panel.kept, events.TYPED), "lost the typed field");
        await events.cancelCell(p);
        const response = p.waitForResponse((x) => x.request().method() === "PUT" && x.url().includes("/connectors"));
        await Promise.all([response, events.store(w, which)]);
        r.save.push((await response).status());
        check((await response).ok(), "retry did not succeed");
        const sent = JSON.parse(w.puts[1]!.body);
        check(
          w.puts.length === 2 &&
            same(events.nickIn(sent.plan ? sent : sent.connectors?.plan ? sent.connectors : sent.area), events.WANTED),
          "retry must send nick once",
        );
        for (const key of ["retry", "reload"]) {
          if (key === "reload") {
            await p.reload();
            await events.showGrid(p);
          }
          const now = await events.read(p, which, line);
          r.panel[key] = { dirty: now.dot, lines: now.lines.length, start: await events.readStart(p) };
          r.store[key] = events.nickIn(await w.stored());
          check(
            !now.dot &&
              !now.lines.length &&
              !now.alerts.length &&
              same(r.panel[key].start, events.TYPED) &&
              same(r.store[key], events.WANTED) &&
              w.asked.length === 1,
            key + " should keep nick and clear the refusal",
          );
          if (key === "retry") {
            r.store.retry = r.store.retry[0]?.fields[0]?.bound;
            r.panel.retry = { dirty: now.dot, lines: now.lines.length };
          }
          await events.cancelCell(p);
        }
      } finally {
        await w.close();
      }
    };
  }
  const cases = Object.keys(events.ANSWERS);
  for (const [which, names] of [
    ["Save", cases.filter((x) => x.startsWith("400"))],
    ["Save", ["422 with {}", "404"]],
    ["Save settings", ["400 with 200 letters", "404"]],
  ] as const) {
    await step(
      "Event plan",
      Object.fromEntries(names.map((name) => [`Add nick as Nickname, ${which} (${name}), stay on Back and retry`, trySave(which, name)])),
    );
  }
});

const vis = (p: Page | Locator, css: string) => p.locator(css).filter({ visible: true });
const words = (p: Page | Locator, label: string) => p.getByText(label, { exact: true }).filter({ visible: true }).first();
const fill = async (box: Locator, value: string) => {
  await box.fill(value);
  await box.blur();
};
// The inspector moves whole forms between tabs. Open the tab and any
// collapsed groups containing the actual control, using their own buttons.
async function reveal(control: Locator) {
  await control.waitFor({ state: "attached" });
  const page = control.page();
  const tab = control.locator("xpath=ancestor::*[@data-insp-tab][1]");
  if ((await tab.count()) && !(await tab.isVisible())) {
    const label = await tab.getAttribute("data-insp-tab");
    const button = page.locator('[data-insp-tab-btn="' + label + '"]:visible');
    if ((await button.getAttribute("aria-selected")) !== "true") await button.click();
  }
  const groups = control.locator("xpath=ancestor::details");
  for (const group of await groups.all()) {
    if ((await group.getAttribute("open")) === null) await group.locator(":scope > summary").click();
  }
  await control.waitFor({ state: "visible" });
  return control;
}

const stageFor = (w: Width) =>
  openStage({ seedOffers: false, runtimeAssets: true, usVisitor: true, hasTouch: w === 390, ordinaryBrowser: true });
async function studio(kit: Stage, width: Width, section: string, query = "") {
  const p = ready(await kit.open(width, width === 390 ? 844 : 900));
  await p.goto(`${EDITOR}/admin/leadgen/sections/${section}/edit${query}`);
  await vis(p, "[data-outline-row=part]").first().waitFor();
  return p;
}
async function savePart(p: Page, r: Reading, refused = false) {
  const sent = p.waitForResponse((x) => x.request().method() === "PATCH" && /\/sections\/[^/?]+$/.test(new URL(x.url()).pathname));
  sent.catch(() => {});
  const all = vis(p, "[data-insp-save-all]").first();
  await p.locator("#lg-section-save").click();
  const stopped = words(p, "Not saved. Check the marked part.")
    .waitFor()
    .then(
      () => "blocked",
      () => "timeout",
    );
  const first = await Promise.race([
    sent,
    stopped,
    all.waitFor().then(
      () => "confirm",
      () => "timeout",
    ),
  ]);
  if (first === "confirm") await all.click();
  const result = await Promise.race([sent, stopped]);
  const status = typeof result === "string" ? result : result.status();
  r.save = { status };
  const message = status === 200 ? "Saved." : "Not saved. Check the marked part.";
  await words(p, message).waitFor();
  r.save.message = await words(p, message).innerText();
  if (refused ? status !== 400 && status !== "blocked" : status !== 200) throw Error("unexpected section Save " + status);
  if (!refused) {
    r.save.alerts = await vis(p, "#lg-section-error").allInnerTexts();
    if (r.save.alerts.some((s: string) => s.trim())) throw Error("red line remained after successful Save");
    await p.waitForLoadState("load");
    await vis(p, "[data-outline-row=part]").first().waitFor();
    await p.reload();
    await vis(p, "[data-outline-row=part]").first().waitFor();
  }
}
async function stable<T>(read: () => Promise<T>, drawn: (v: T) => boolean) {
  let last: T | undefined;
  await poll(async () => {
    const now = await read();
    const done = drawn(now) && same(now, last);
    last = now;
    return done;
  }, "drawing did not settle").catch((e) => {
    throw Error(clean(e) + " last reading " + JSON.stringify(last)?.slice(0, 180));
  });
  return last!;
}
async function drawings(kit: Stage, p: Page, w: Width, r: Reading, anchor: string) {
  const v = ready(await kit.open(w, w === 390 ? 844 : 900));
  await v.goto("https://hand.test/lg");
  const frame = p.frameLocator("#lg-studio-canvas-frame").locator("body");
  const read = (l: Locator) =>
    stable(
      () => l.evaluate((el: any) => el.innerText.replace(/\s+/g, " ").trim().slice(0, 450) as string),
      (s) => s.includes(anchor),
    );
  r.visitor = await read(v.locator("body"));
  r.canvas = await read(frame);
}

const NEXT: Obj = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
const TITLE: Obj = { type: "QuestionHeadline", question_id: "title", bind: "section_headline" };
const bodyPart = { type: "TextBlock", question_id: "words", props: { role: "body", text: "Own words" } };
function choiceTrials(width: Width) {
  const trial =
    (mode: "question" | "answer" | "red" | "blue" | "pink"): Action =>
    async (r, check) => {
      const kit = await stageFor(width);
      try {
        const plain = (n: string): Obj[] => [
          { type: "TextBlock", question_id: "x", props: { role: "body", text: `Text of ${n}` } },
          NEXT,
        ];
        const q = await kit.quote(
          "Four",
          ["Start", "Next screen", "Alpha screen", "Beta screen", "Gamma screen"].map((h) => ({ headline: h, parts: plain(h) })),
        );
        const [section, , a, b, g] = q.sections as [string, string, string, string, string];
        const choices: Obj[] = [
          ["Red one", "val_red", "id_red"],
          ["Green one", "val_green", "id_green"],
          ["Blue one", "val_blue", "id_blue"],
          ["Grey one", "val_grey", "id_grey"],
        ].map(([label, value, analytics_id]) => ({ label, value, analytics_id }));
        const question: Obj = {
          type: "ButtonAnswerGroup",
          question_id: "q_one",
          question_key: "one",
          internal_field: "one",
          answer_type: "enum",
          required: true,
          props: {
            label: "Which one suits you",
            auto_advance: false,
            dyn: { after_answer: { then: "go_to", go_to: { val_red: a, val_green: b, val_blue: g } } },
          },
          choices,
        };
        await kit.send("PATCH", `/sections/${section}`, { content_json: JSON.stringify({ components: [question, NEXT] }) });
        {
          // straight into the store, as an earlier version left it: Red one has no analytics_id at all, Green one an empty one
          const parts = kit.stored(section);
          delete parts[0]!.choices[0].analytics_id;
          parts[0]!.choices[1].analytics_id = "";
          kit.database
            .prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
            .run(JSON.stringify({ components: parts }), section);
        }
        const query = `?quote_id=${q.id}&funnel=${q.funnel}`;

        if (mode !== "red" && mode !== "blue") kit.link("hand", q.id, null);
        const p = await studio(kit, width, section, query);
        const panel = p.locator("[data-insp-entry=part-choice]:visible");
        const rows = panel.locator("[data-choice-row]");
        const labels = panel.locator("[data-choice-field=label]");
        const label = panel.locator("[data-insp-control$='/question-label'] :is(input,textarea):visible").first();
        const pick = async () => {
          if (!(await labels.first().isVisible())) await vis(p, '[data-outline-qid="q_one"] > [data-outline-row=part]').first().click();
          const content = vis(panel, "[data-insp-tab-btn=Content]").first();
          if ((await content.count()) && (await content.getAttribute("aria-selected")) !== "true") await content.click();
          await labels.first().waitFor();
          if (mode === "red" || mode === "blue") await p.waitForTimeout(400);
        };
        const idBox = async (answer: string) => {
          const index = (await labels.evaluateAll((xs: any[]) => xs.map((x) => x.value))).indexOf(answer);
          if (index < 0) throw Error("Missing answer " + answer);
          const box = panel.locator("[data-choice-field=analytics_id]").nth(index);
          if (!(await box.isVisible())) {
            const more = rows.nth(index).locator("summary").filter({ hasText: /^\s*More\s*$/ }).first();
            if (width === 390) await more.tap();
            else await more.click();
          }
          await box.waitFor();
          return box;
        };
        const warnings = () =>
          vis(panel, "[data-answer-id-missing]").evaluateAll((els: any[]) =>
            els.map((e) => [
              e.closest("[data-choice-row]").querySelector("[data-choice-field=label]").value,
              e.innerText,
              e.ownerDocument.defaultView.getComputedStyle(e).color,
            ]),
          );
        const amber = (name: string) => [name, "Analytics ID is missing.", "rgb(138, 90, 0)"];
        const read = () => {
          const part = kit.stored(section)[0]!;
          for (const c of part.choices) c.analytics_id ||= null;
          return part;
        };
        const want = read();
        await pick();
        r.panel = { initial: await warnings() };
        check(same(r.panel.initial, [amber("Red one"), amber("Green one")]), "two older answers should have amber warnings");
        if (mode === "question") await fill(label, (want.props.label = "Which one today"));
        else if (mode === "answer") await fill(labels.first(), (want.choices[0].label = "Red two"));
        else {
          const i = mode === "red" ? 0 : mode === "blue" ? 2 : 4;
          if (i === 4) {
            await vis(p, "#lg-choice-add").click();
            await fill(labels.nth(i), "Pink");
          }
          const row = rows.nth(i);
          const id = i === 4 ? row.locator("[data-choice-field=analytics_id]") : await idBox(want.choices[i].label);
          if (i === 4 && !(await id.isVisible())) await row.locator("summary").filter({ hasText: /More/ }).first().click();
          if (i === 0) {
            check(same(await warnings(), r.panel.initial), "opening More changed warnings");
            await id.fill((want.choices[i].analytics_id = "red"));
            r.panel.typing = await warnings();
            check(same(r.panel.typing, [amber("Green one")]), "only Green should remain amber");
          } else {
            if (i === 4) await id.fill("x");
            await fill(id, "");
            if (i === 2) await p.waitForTimeout(400);
            const before = kit.stored(section);
            await savePart(p, r, true);
            await pick();
            r.panel.refused = await warnings();
            r.store = { unchanged: same(kit.stored(section), before) };
            check(
              r.store.unchanged &&
                same(r.panel.refused, [
                  ...r.panel.initial,
                  [i === 4 ? "Pink" : "Blue one", "Analytics ID is missing.", "rgb(192, 57, 43)"],
                ]),
              "refusal should leave only the emptied ID red and store nothing",
            );
            if (i === 4) {
              await p.reload();
              await pick();
              r.panel.reload = await labels.evaluateAll((xs: any[]) => xs.map((x) => x.value));
              check(r.panel.reload.length === 4, "Pink survived the refused Save");
              return;
            }
            r.panel.firstSave = r.save;
            await fill(await idBox("Blue one"), (want.choices[i].analytics_id = "navy"));
            await p.waitForTimeout(400);
          }
        }
        await savePart(p, r);
        await pick();
        const got = read();
        r.store = { label: got.props.label, choices: got.choices.map((c: Row) => [c.label, c.value, c.analytics_id]) };
        r.panel.reload = {
          label: await label.inputValue(),
          answers: await labels.evaluateAll((xs: any[]) => xs.map((x) => x.value)),
          warnings: await warnings(),
        };
        check(
          same(got.choices, want.choices) &&
            same(got.props.dyn, want.props.dyn) &&
            got.props.label === want.props.label &&
            r.panel.reload.label === want.props.label &&
            same(
              r.panel.reload.answers,
              want.choices.map((c: Row) => c.label),
            ),
          "question, answers or jumps changed on reload",
        );
        check(
          same(
            r.panel.reload.warnings,
            want.choices.filter((c: Row) => !c.analytics_id).map((c: Row) => amber(c.label)),
          ),
          "unexpected warnings after Save",
        );
        if (mode === "answer" || mode === "question") {
          await drawings(kit, p, width, r, want.choices[0].label);
          for (const text of [r.visitor, r.canvas]) check(text.includes(want.props.label), "new question label missing");
        }
      } finally {
        await kit.close();
      }
    };
  return trial;
}
task("T214.1", "Save choices with older Analytics IDs", async (width, step) => {
  const trial = choiceTrials(width);
  await step("Choice answers", {
    "Change question label and Save": trial("question"),
    "Rename Red one to Red two and Save": trial("answer"),
  });
  await step("Choice answers", { "Add Pink, clear ID and Save": trial("pink") });
});
const IN = `const vis=e=>!!e&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1,
  own=e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(" ").replace(/\\s+/g," ").trim(), all=(css,r=document)=>[...r.querySelectorAll(css)].filter(vis),
  panel=all("[data-insp-entry]")[0], box=e=>e.getBoundingClientRect(), css=e=>getComputedStyle(e);`;
const look = <V>(p: Page, body: string) => p.evaluate(`(()=>{ ${IN} ${body} })()`) as Promise<V>;

task("T214.2", "Inspect Screen settings", async (width, step) => {
  const PANEL = "[data-insp-entry=screen-settings]",
    LINE = "No funnel uses this section yet.";
  const PARTS = [TITLE, { type: "TextBlock", question_id: "words", props: { role: "body", text: "Own words" } }, NEXT];
  /** Names and controls as read on aea6cb4e8, the version before. */
  const LOOK = [
    "Header: Theme, Hide on this screen",
    "Logo: Theme, Hide on this screen",
    "Logo alignment: Theme, Left, Centre, Right",
    "Back button: Theme, Hide on this screen, Arrow only",
    "Counter: Theme, Hide on this screen",
    "Counter number: Counter number",
    "Progress: Theme, Hide on this screen",
    "Include in progress: Include in progress",
    "Background: Theme, A theme colour, An image",
    "Keep on top: Funnel setting, Nothing, Progress, Timer bar",
    "Show as: A screen, A pop-up",
  ];
  const FLOW = [
    "Show this screen only when: + Condition",
    "Back: Back allowed: previous screen shown, Back to a chosen screen, No back from this screen",
    "Chosen screen: Chosen screen",
    "Name in reports: Name in reports",
    "Address name: Address name",
    "The quiz ends after this screen: The quiz ends after this screen",
  ];
  const nameOf = (l: string) => l.slice(0, l.indexOf(":"));
  const controls = (p: Page) =>
    look<string[]>(
      p,
      `return all("${PANEL} [data-insp-control]").map(r=>own(all(".form-label",r)[0]??r)+": "+all("button,select,input,textarea,a,summary",r).map(e=>e.getAttribute("aria-label")||e.innerText.trim()||e.type).join(", "))`,
    );
  interface Seen {
    head: string[];
    lines: { text: string; rows: number; cut: boolean; size: string; color: string; under: boolean }[];
    names: string[];
    tabs: string[];
    options: string[];
    gap: number | null;
  }
  const read = (p: Page) =>
    look<Seen>(
      p,
      `const P=all("${PANEL}")[0], T=all("*",P).filter(own), head=T.find(e=>own(e)==="Screen settings"), s=head&&css(head), foot=e=>{ const b=box(e), h=parseFloat(css(e).lineHeight); return css(e).display==="inline"&&h?(b.top+b.bottom+h)/2:b.bottom; }, show=T.find(e=>own(e)==="Show as"), g=all('[role=group][aria-label="Show as"]',P)[0];
  const first=T.filter(e=>e!==head&&!e.closest("[role=tablist]")&&!e.contains(head)&&!/‹|▣/.test(own(e)))[0];
  return {head:s?[s.fontSize,s.fontWeight,s.textTransform]:[], lines:T.filter(e=>/No funnel uses/i.test(own(e))).map(e=>{ const r=document.createRange(); r.selectNodeContents(e); const c=css(e); return {text:own(e),rows:new Set([...r.getClientRects()].map(x=>Math.round(x.top))).size,cut:c.display!=="inline"&&e.scrollWidth>e.clientWidth+1,size:c.fontSize,color:c.color,under:e===first}; }),
    names:T.map(own).filter(t=>${JSON.stringify([...LOOK, ...FLOW].map(nameOf).filter((n) => n !== "Show as"))}.includes(t)), tabs:all("[role=tab]",P).map(own), options:g?all("button",g).map(own):[], gap:show&&g?Math.round((box(g).top-foot(show))*2)/2:null};`,
    );
  const HEAD = ["13px", "600", "none"];

  const inspect =
    (used: boolean): Action =>
    async (r, check) => {
      const kit = await stageFor(width);
      try {
        const id = used
          ? (await kit.quote("Used", [{ headline: "Your plan", parts: PARTS }])).sections[0]!
          : await kit.section("Alone", PARTS, { vertical: "life" });
        const p = await studio(kit, width, id);
        await vis(p, ".builder-menu summary").first().click();
        await words(p, "Funnel screens").click();
        const row = vis(p, "[data-insp-screen=screen-settings]").first();
        if (!(await row.isVisible())) await vis(p, "summary").filter({ hasText: "Flow and screens" }).first().click();
        await row.click();
        await vis(p, PANEL).first().waitFor();
        if (!used) {
          await words(p, LINE).waitFor();
          const v = (r.panel = await read(p));
          check(
            same(v.head, HEAD) &&
              v.lines.length === 1 &&
              v.lines[0]?.text === LINE &&
              v.lines[0].rows === 1 &&
              !v.lines[0].cut &&
              v.lines[0].under,
            "one whole hint under the heading",
          );
          check(
            !v.names.length && !v.tabs.includes("Flow") && v.gap === 3 && same(v.options, ["A screen", "A pop-up"]),
            "Show as should stand alone",
          );
        } else {
          r.panel = {};
          for (const [tab, expected] of Object.entries({ Look: LOOK, Flow: FLOW })) {
            await words(vis(p, PANEL), tab).click();
            await vis(p, PANEL + " [data-insp-control]")
              .first()
              .waitFor();
            const actual = await controls(p);
            r.panel[tab] = { controls: actual, hints: (await read(p)).lines };
            check(!r.panel[tab].hints.length && same(actual, expected), tab + " controls changed or carried an unused-section hint");
          }
        }
      } finally {
        await kit.close();
      }
    };
  await step("Screen settings", { "Open Funnel screens and Screen settings without a funnel": inspect(false) });
  await step("Screen settings", { "Open Look then Flow in a funnel": inspect(true) });
});

function headingTrials(width: Width) {
  const PANEL = "[data-insp-entry=section-settings]";
  const TEXTS = {
    Title: { box: "lg-section-headline", bind: "section_headline", column: "headline_text" },
    Subtitle: { box: "lg-section-subheadline", bind: "section_subheadline", column: "subheadline_text" },
  } as const;
  type Text = keyof typeof TEXTS;
  const VAR = { Country: "ready:visitor_country", "This year": "ready:current_year" } as const;
  type Value = keyof typeof VAR;
  interface Place {
    section: string;
    query: string;
  }
  const isOn = (p: Page, t: Text) =>
    vis(p, `[data-bound-toggle=${TEXTS[t].bind}]`)
      .first()
      .evaluate((e: any) => (e.matches("input") ? e.checked : e.getAttribute("aria-checked") === "true") as boolean);
  type Found = Record<Text, { line: string; on: boolean }>;
  const WHOLE = `const words=e=>e.innerText.replace(/\\s+/g," ").trim(), whole=e=>{ const up=e.parentElement; return words(e)==="Shows as:"&&up&&/^Shows as:/.test(words(up))&&words(up).split("Shows as:").length===2&&!up.querySelector("input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=switch],[data-bound-toggle]")?words(up):words(e); };`;
  const sectionLine = (p: Page, t: Text) => look<string>(p, `${WHOLE} const b=document.getElementById("${TEXTS[t].box}"), other=document.getElementById("${TEXTS[t === "Title" ? "Subtitle" : "Title"].box}");
    return all("${PANEL} *").filter(e=>/^Shows as:/.test(own(e))&&box(e).top>=box(b).bottom-1&&(box(other).top<box(b).top||box(e).top<box(other).top)).map(whole).join(" // ")`);
  const lineOf = async (p: Page, t: Text) => {
    const preview = vis(p, `[data-l1-preview-for="${TEXTS[t].box}"]`);
    return (await preview.allInnerTexts()).join(" ");
  };
  const found = async (p: Page, readLine = lineOf): Promise<Found> => ({
    Title: { line: await readLine(p, "Title"), on: await isOn(p, "Title") },
    Subtitle: { line: await readLine(p, "Subtitle"), on: await isOn(p, "Subtitle") },
  });
  function stored(kit: Stage, at: Place): Record<Text, { words: string; values: string[] }> {
    const r = kit.database
        .prepare("SELECT headline_text, subheadline_text, dyn_json FROM leadgen_sections WHERE public_id = ?")
        .get(at.section) as Obj,
      spans = (JSON.parse(r.dyn_json || "{}").vars_section?.spans ?? {}) as Obj;
    const one = (t: Text) => {
      const s = String(r[TEXTS[t].column] ?? "");
      return {
        words: s.replace(/\{\{v:\w+\}\}/g, ""),
        values: [...s.matchAll(/\{\{v:(\w+)\}\}/g)].map((m) => String(spans[m[1]!]?.var ?? `nothing stored for ${m[1]}`)),
      };
    };
    return { Title: one("Title"), Subtitle: one("Subtitle") };
  }
  const WORDS: Record<Text, string> = { Title: "Your plan", Subtitle: "Made for you" };

  const addValues =
    (target: Text, restore = false, pair = false, twice = false): Action =>
    async (r, check) => {
      const kit = await stageFor(width);
      try {
        const q = await kit.quote("Value", [
          {
            headline: "Your plan",
            parts: [TITLE, { type: "Subheadline", question_id: "subtitle", bind: "section_subheadline" }, bodyPart, NEXT],
          },
        ]);
        const at = { section: q.sections[0]!, query: "?quote_id=" + q.id };
        await kit.send("PATCH", "/sections/" + at.section, { subheadline_text: "Made for you" });
        kit.link("hand", q.id, null);
        const p = await studio(kit, width, at.section, at.query);
        const open = async () => {
          await vis(p, "[data-outline-row=section]").first().click();
          const tab = vis(p, PANEL + " [data-insp-tab-btn=Content]").first();
          await tab.waitFor();
          if ((await tab.getAttribute("aria-selected")) !== "true") await tab.click();
          await vis(p, "#lg-section-headline").waitFor();
          if (pair) await p.waitForTimeout(500);
        };
        const toggle = () => vis(p, `[data-bound-toggle=${TEXTS[target].bind}]`).first().click();
        const add = async (t: Text, value: Value) => {
          if (pair) {
            const press = (l: Locator) => width === 390 ? l.tap() : l.click();
            await look(p, `document.querySelectorAll("[data-t214-plus]").forEach(e=>e.removeAttribute("data-t214-plus")); const b=box(document.getElementById("${TEXTS[t].box}")).bottom;
    all("${PANEL} button").filter(e=>e.innerText.trim()==="{+}"&&box(e).top>=b-1).sort((x,y)=>box(x).top-box(y).top)[0]?.setAttribute("data-t214-plus",""); return 0`);
            await press(vis(p, "[data-t214-plus]").first());
            await p.getByText("Insert a value", { exact: true }).filter({ visible: true }).first().waitFor();
            await p.waitForTimeout(500);
            const option = vis(p, "[data-dyn-var-list] button").filter({ hasText: value }).first();
            await option.waitFor();
            await press(option);
            await p.waitForTimeout(500);
            return;
          }
          const row = p.locator("#" + TEXTS[t].box).locator("..");
          await vis(row, "button[data-l1-value-button]").first().click();
          const option = vis(p, "[data-dyn-var-list] button").filter({ hasText: value }).first();
          await option.click();
          await option.waitFor({ state: "hidden" });
          if (!(await vis(p, PANEL).count())) await open();
          await poll(async () => (await lineOf(p, t)).includes(value), "preview missing " + value);
        };
        await open();
        let first;
        if (pair) {
          await add("Subtitle", "This year");
          if (twice) {
            await savePart(p, r);
            first = r.save;
          }
        }
        if (pair) await open();
        await toggle();
        if (pair) await p.waitForTimeout(400);
        await add(target, "Country");
        if (restore) await toggle();
        await savePart(p, r);
        if (first) r.save = [first, r.save];
        await open();
        await poll(
          async () => (await (pair ? sectionLine : lineOf)(p, target)).includes("Country") && (!pair || (await sectionLine(p, "Subtitle")).includes("This year")),
          "waiting for variable names",
        );
        r.panel = await found(p, pair ? sectionLine : lineOf);
        r.store = stored(kit, at);
        for (const t of ["Title", "Subtitle"] as const) {
          const value = t === target ? "Country" : pair ? "This year" : null;
          const { line, on } = r.panel[t];
          check(
            on === (t !== target || restore) &&
              !/Unavailable variable/.test(line) &&
              same(
                Object.keys(VAR).filter((v) => line.includes(v)),
                value ? [value] : [],
              ) &&
              same(r.store[t], { words: WORDS[t], values: value ? [VAR[value]] : [] }),
            t + " value or Show changed",
          );
        }
        await drawings(kit, p, width, r, "Own words");
        for (const text of [r.canvas, r.visitor])
          for (const t of ["Title", "Subtitle"] as const)
            check(text.includes(WORDS[t]) === r.panel[t].on, t + " visibility differs from Show");
      } finally {
        await kit.close();
      }
    };
  return addValues;
}
task("T214.3", "Keep hidden Title and Subtitle values", async (width, step) => {
  const addValues = headingTrials(width);
  await step("Section settings", {
    "Hide Title and insert Country": addValues("Title"),
    "Hide Subtitle and insert Country": addValues("Subtitle"),
  });
  await step("Section settings", { "Hide Title, insert Country and show again": addValues("Title", true) });
});

type PlacementPart = "Card" | "Button" | "Plan cards" | "Text Inside";
function placementCase(kind: PlacementPart) {
  const yes = "Yes",
    keep = "Keep on phones",
    no = "No";
  const visitorUrl = "https://one.test/lg/beside";

  async function plans(s: Stage) {
    const products = ["Basic", "Plus"].map((name, i) => ({
      key: "new_" + (i + 1),
      name,
      kind: "subscription",
      addon: false,
      regular_cents: (i + 1) * 500,
      interval: { unit: "week", count: 4 },
      period: { unit: "week", count: 4 },
      provider_ref: "price_demo_" + i,
      labels: [],
    }));
    const { id } = await s.send("POST", "/dyn/l8/offers", {
      name: "Demo plans",
      provider: "stripe",
      mode: "test",
      status: "active",
      products,
      price_lists: [],
      codes: { from_link: false, items: [] },
      settings: {
        wallets: { apple_pay: false, google_pay: false, paypal: false },
        currency: { code: "USD", show: "offer", rates: [] },
        labels: [],
        ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 },
      },
      label_settings: { static: { origin: "fixture" } },
      payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } },
    });
    return {
      type: "Checkout",
      props: {
        source: { offer: id },
        mode: "buy",
        plans_look: "cards",
        price_shown: "total",
        show: { plans: true, summary: false, payment: false, guarantee: false },
      },
    };
  }
  async function fixture(s: Stage, kind: PlacementPart) {
    const beside = { ...textPart("Beside", 2), question_id: "beside" };
    const target = {
      ...(kind === "Card"
        ? { type: "CardPanel", props: {}, children: [textPart("Within")] }
        : kind === "Button"
          ? next()
          : kind === "Plan cards"
            ? await plans(s)
            : textPart("Inside")),
      question_id: "target",
    };
    const pair = kind === "Text Inside" ? [{ type: "Stack", question_id: "group", children: [target, beside] }] : [target, beside];
    const id = await s.section("Pair", [
      { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
      ...pair,
      ...(kind === "Button" ? [] : [next()]),
    ]);
    const q = await s.funnel("Pairs", id, [await s.section("End", [textPart("Finished"), next()])]);
    s.link("one", q.id, "beside");
    return { id, url: editSection(id, q.id) };
  }
  const root = (id: string) => `:is([data-question-id="${id}"],[data-lg-dyn-id="${id}"])`;
  async function placement(p: Page) {
    const layer = vis(p, '[data-outline-qid="target"] > [data-outline-row]').first();
    if (!(await layer.isVisible()) && (await vis(p, '[data-outline-qid="group"] > [data-outline-toggle]').count()))
      await vis(p, '[data-outline-qid="group"] > [data-outline-toggle]').first().click();
    if (!(await p.locator('[data-outline-qid="target"][data-outline-selected]').count())) await layer.click();
    if (kind !== "Button") {
      await vis(p, "[data-insp-tab-btn]").first().waitFor();
      await settle(p);
      await openTab(p, "[data-insp-tab-btn]", "Style");
      const summary = await byName(p, "More", "summary");
      const group = summary.locator("..");
      if ((await group.getAttribute("open")) === null) {
        await summary.click();
        await settle(p);
      }
      const label = line(group, "Beside next part");
      if ((await label.count()) !== 1) throw Error("Expected one visible Beside next part in More");
      return label.locator('xpath=ancestor::*[.//button[normalize-space(.)="No"]][1]');
    }
    await vis(p, "[data-insp-tab-btn=Style]").first().click();
    return reveal(p.locator('[data-insp-control$="/side-by-side-with-the-next-part"]').first());
  }
  async function layout(p: Page, canvas: boolean, size: number, button: string) {
    const area = canvas ? p.frameLocator("#lg-studio-canvas-frame") : p;
    const body = area.locator("body");
    await vis(area.locator("body"), root("beside")).first().waitFor();
    if (canvas && (await body.evaluate((e: any) => e.ownerDocument.defaultView.innerWidth >= 900)) !== (size === 1280))
      await vis(p, "[data-canvas-switch]")
        .filter({ hasText: size === 1280 ? "Desktop" : "Phone" })
        .first()
        .click();
    const across = button === keep || (button === yes && size === 1280);
    const draw = () =>
      body.evaluate(
        (body: any, selectors) => {
          const d = body.ownerDocument;
          const [a, b] = selectors.map((sel) =>
            [...d.querySelectorAll(sel)].find((e) => e.offsetWidth && e.offsetHeight && e.checkVisibility())?.getBoundingClientRect(),
          );
          if (!a || !b) return null;
          return {
            desktop: d.defaultView.innerWidth >= 900,
            position:
              b.left >= a.right && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)
                ? "side by side"
                : b.top >= a.bottom
                  ? "below the part"
                  : "overlapping parts",
          };
        },
        [root("target"), root("beside")],
      );
    return (await stable(
      draw,
      (v) => !!v && v.desktop === (size === 1280) && v.position === (across ? "side by side" : "below the part"),
    ))!.position;
  }
  return async (width: Width, step: Step) => {
    const button = width === 390 ? keep : yes;
    await step(kind + " placement", {
      [`Open Style and More, press ${button} twice and Save` + (width === 1280 ? ", then No and Save" : "")]: async (r, check) => {
        const s = await stageFor(width);
        try {
          const f = await fixture(s, kind),
            before = s.stored(f.id);
          const p = ready(await openAt(s, f.url, width, "[data-outline-current-section]"));
          let bar = await placement(p);
          const picked = () =>
            vis(bar, "button").evaluateAll((els: any[]) =>
              els
                .filter(
                  (e) =>
                    e.getAttribute("aria-pressed") === "true" ||
                    (!e.hasAttribute("aria-pressed") &&
                      e.ownerDocument.defaultView.getComputedStyle(e).backgroundColor === "rgb(27, 58, 92)"),
                )
                .map((e) => e.innerText.trim()),
            );
          r.panel = { setting: "Beside next part", initial: await picked() };
          r.store = {};
          r.canvas = {};
          r.visitor = {};
          const statuses = [];
          check(same(r.panel.initial, [no]), "part should start alone");
          for (const value of width === 390 ? [button] : [button, no]) {
            const start = s.stored(f.id);
            await words(bar, value).click();
            await poll(async () => same(await picked(), [value]), "button did not select " + value);
            if (value !== no) await words(bar, value).click();
            r.panel[value] = { pressed: await picked() };
            check(
              same(r.panel[value].pressed, [value]) && same(start, s.stored(f.id)),
              "second press changed selection or stored too early",
            );
            const sizes = value === yes ? [1280, 390] : value === keep ? [390] : kind === "Text Inside" ? [] : [1280];
            const measure = async () => {
              const out: Row = {};
              for (const size of sizes) out[size] = await layout(p, true, size, value);
              return out;
            };
            r.canvas[value] = { before: await measure() };
            const mine = (method: string, path: string) => method === "PATCH" && path.split("?")[0] === API + "/sections/" + f.id;
            const from = p.sent.length;
            const problem = await pressAndHear(p, vis(p, "#lg-section-save"), mine, line(p, "Saved."));
            const sent = p.sent.slice(from).filter((x) => mine(x.method, x.path));
            check(!problem && sent.length === 1 && sent[0]?.status === 200, "Expected one saved section " + problem);
            r.save = {status: sent[0]?.status, message: await line(p, "Saved.").innerText()};
            await p.reload({waitUntil:"load"});
            await vis(p, "[data-outline-current-section]").first().waitFor();
            await settle(p);
            statuses.push(r.save);
            r.save = [...statuses];
            bar = await placement(p);
            r.panel[value].reload = await picked();
            check(same(r.panel[value].reload, [value]), "wrong selection on reload");
            const after = s.stored(f.id);
            const siblings = kind === "Text Inside" ? after.find(x => x.question_id === "group")?.children : after;
            const at = siblings?.findIndex((x: Obj) => x.question_id === "target") ?? -1;
            const a = siblings?.[at]?.layout ?? {};
            const b = siblings?.[at + 1]?.layout ?? {};
            r.store[value] = [a, b];
            check(
              value === no
                ? same(after, before)
                : at >= 0 && siblings?.[at + 1]?.question_id === "beside" && !!a.row && a.row === b.row &&
                  [a, b].every((x) => (x.mobile === "keep") === (value === keep)),
              kind + " " + value + " stored pair differs " + JSON.stringify(r.store[value]),
            );
            r.canvas[value].reload = await measure();
            r.visitor[value] = {};
            for (const size of value === no ? [1280] : [390, 1280]) {
              const v = ready(await s.open(size, size === 390 ? 844 : 900));
              await v.goto(visitorUrl);
              await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor();
              r.visitor[value][size] = await layout(v, false, size, value);
              await v.context().close();
            }
          }
        } finally {
          await s.close();
        }
      },
    });
  };
}
task("T241.1", "Place parts side by side", placementCase("Button"));

task("T255.1", "Rename across funnel windows", async (width, step) => {
  const race =
    (during: boolean, end: names.End): Action =>
    async (r, check) => {
      const v = await names.stage(width);
      try {
        const p = ready(v.p);
        await v.load();
        const other = await v.s.open(width, width === 390 ? 844 : 900);
        ready(other);
        await other.addInitScript(EYES);
        await other.goto(p.url());
        await vis(other, names.board + " [data-insp-tab-btn]")
          .filter({ hasText: /^Funnel$/ })
          .click();
        await vis(other, names.board + " [data-funnel-col]")
          .first()
          .waitFor();
        const snow = async () => {
          await names.rename({ ...v, p: other }, "Snow");
          await poll(async () => v.row(v.west).funnel_name === "Snow", "second window did not save Snow");
        };
        if (during)
          v.s.hook.gate = async ({ method, path, sql }) => {
            if (method === "PATCH" && path.includes("/funnels/" + v.west) && /^\s*UPDATE/i.test(sql)) {
              v.s.hook.gate = null;
              await snow();
            }
          };
        else await snow();
        const writes = () => p.sent.filter((x) => x.method === "PATCH" && x.path.includes("/funnels/" + v.west)).map((x) => x.status);
        r.panel = [];
        r.store = [];
        const read = async (shown: string, stored: string, count: number, conflict: boolean) => {
          const a = await stable(
            () => names.look(v),
            (x) =>
              x.shown.west === shown &&
              !x.open.west &&
              x.lines === Number(conflict) &&
              writes().length >= count &&
              writes().every(Boolean),
          );
          r.save = writes();
          r.panel.push([a.shown.west, a.shown.east, a.lines, a.between, a.lines ? LINE : null]);
          r.store.push([v.row(v.west).funnel_name, v.row(v.east).funnel_name]);
          check(
            same(r.store.at(-1), [stored, "East"]) &&
              a.shown.east === "East" &&
              (!conflict || (a.between && a.inWest)) &&
              same(r.save, [412, 412, 200].slice(0, count)),
            "wrong names, message position or rename requests",
          );
        };
        await names.rename(v, "Autumn", end);
        await read("Autumn", "Snow", 1, true);
        await names.openName(v, "west");
        await names.ground(v);
        await read("Autumn", "Snow", 1, true);
        await names.openName(v, "west");
        await p.keyboard.press("Enter");
        await read("Autumn", "Snow", 2, true);
        await names.openName(v, "west");
        await p.keyboard.press("Escape");
        await read("West", "Snow", 2, false);
        await v.load();
        await read("Snow", "Snow", 2, false);
        await names.rename(v, "Autumn");
        await read("Autumn", "Autumn", 3, false);
        await v.load();
        await read("Autumn", "Autumn", 3, false);
      } finally {
        await v.close();
      }
    };
  for (const during of [false, true])
    await step("Funnel names", {
      [`Save Snow ${during ? "during" : "before"} Autumn by Enter, blur, retry, Escape and reload`]: race(during, "Enter"),
      "Repeat Autumn by clicking grey ground": race(during, "ground"),
    });
  const rename =
    (way: "right" | "lost" | "late", key = "Enter"): Action =>
    async (r, check) => {
      const v = await names.stage(width);
      try {
        const p = ready(v.p);
        const a = await renameReplies(v.s, p, (m, path) => m === "PATCH" && path === API + "/funnels/" + v.west);
        await v.load();
        const before = await names.look(v);
        r.panel = [];
        r.store = [];
        const read = async (west: string, east: string, open = false, lost = false) => {
          const now = await stable(
            () => names.look(v),
            (x) =>
              x.shown.west === west &&
              x.shown.east === east &&
              x.open.east === open &&
              !x.open.west &&
              x.unsure === Number(lost) &&
              v.row(v.west).funnel_name === west &&
              v.row(v.east).funnel_name === (open ? "East" : east),
          );
          r.panel.push([now.shown, now.open.east, now.red]);
          r.store.push([v.row(v.west).funnel_name, v.row(v.east).funnel_name]);
          r.save = a.asked.map((x) => [x.way, x.status]);
          check(
            !now.lines && (!lost || (now.between && now.inWest)) && now.red.every((x) => before.red.includes(x) || x === names.UNSURE),
            "unexpected rename warning",
          );
        };
        a.way = way;
        await names.rename(v, "Autumn");
        await poll(async () => a.asked[0]?.status, "Autumn request did not arrive");
        if (way === "late") {
          const answer = p.waitForResponse((x) => x.request().method() === "PATCH" && x.url().endsWith("/funnels/" + v.west));
          answer.catch(() => {});
          try {
            await names.typeOver(v, "east", "Spring");
          } finally {
            a.release();
          }
          await answer;
          await read("Autumn", "Spring", true);
          await p.keyboard.press(key);
          await read("Autumn", key === "Enter" ? "Spring" : "East");
        } else await read("Autumn", "East", false, way === "lost");
        if (way !== "late" || key === "Escape") {
          await names.rename(v, "Winter");
          await read("Winter", "East");
        }
        if (way === "lost") {
          const [first, again] = a.asked;
          check(
            a.asked.length === 3 && first!.body === again!.body && first!.match === again!.match,
            "lost rename was not retried identically",
          );
        } else check(a.asked.length === (way === "late" && key === "Enter" ? 1 : 2), "extra West rename");
        await v.load();
        const spring = way === "late" && key === "Enter";
        await read(spring ? "Autumn" : "Winter", spring ? "Spring" : "East");
        r.save = {
          west: r.save,
          east: p.sent.filter((x) => x.path.endsWith("/funnels/" + v.east) && x.method === "PATCH").map((x) => x.status),
        };
      } finally {
        await v.close();
      }
    };
  await step("Funnel names", { "Save Autumn then Winter": rename("right"), "Lose Autumn reply before typing Winter": rename("lost") });
  await step("Funnel names", {
    "Type Spring while Autumn saves and press Enter": rename("late"),
    "Repeat with Escape and save Winter": rename("late", "Escape"),
  });
});

task("T262.1", "Recover a lost Save rule reply", async (width, step) => {
  const trial =
    (key: string): Action =>
    async (r, check) => {
      const w = await rule.world();
      let release = () => {};
      try {
        const o = await lost.open(w, width),
          { h, c } = o,
          p = ready(o.p);
        const add = "fg".includes(key),
          early = "bg".includes(key),
          reopen = "abc".includes(key);
        const outside = (await list.view(p)).outside.map((x) => x.text);
        if (add) await list.newRule(p);
        else await h.edit("Winter");
        await rule.nameBox(p).fill(add ? "Autumn" : "Winter two");
        const before = await rule.reds(p);
        if (key === "c") {
          c.apart = true;
          c.first = new Promise<void>((done) => {
            release = done;
          });
        }
        c.list = reopen;
        if (early) await again.watchDrawn(p, [UNSURE, lost.RED, rule.LINE]);
        await lost.lostSave(o, early);
        r.save = { cut: c.cut };
        r.panel = { afterLoss: (await rule.reds(p)).filter((x) => !before.includes(x)) };
        r.store = { afterLoss: lost.stored(w) };
        if ("acf".includes(key)) await lost.cancel(o);
        if (reopen) {
          await poll(async () => c.asked, "list was never refreshed");
          if (key === "c") {
            await h.edit("No renters");
            await rule.nameBox(p).fill("Renters two");
            await lost.saveRule(p);
            check(c.waiting && !c.out.length, "list was not held during second Save");
            release();
            await rule.nameBox(p).waitFor({ state: "hidden" });
          }
          const edited = await lost.pressEdit(o, w.winter);
          r.panel.reopened = edited.name;
          check(edited.open && edited.name === "Winter two", "Edit opened an outdated name");
          await rule.nameBox(p).fill("Winter three");
          await lost.saveRule(p);
          await rule.nameBox(p).waitFor({ state: "hidden" });
        } else if (!add) {
          if (key === "e") {
            const other = await rule.here(w, width, async (p) => ready(p));
            await other.load();
            await other.edit("Winter two");
            await (await list.priorityBox(other.p)).fill("5");
            await lost.saveRule(other.p);
            await poll(async () => w.one(w.winter)?.priority === 5, "second window failed to save priority");
          }
          await rule.inWindow(p, "Delete").click();
          await confirmRuleDelete(p, "Winter");
          if (key === "e") {
            await words(p, rule.LINE).waitFor();
            r.panel.conflict = [await rule.nameBox(p).inputValue(), await rule.reds(p)];
            check(!(await rule.said(p, rule.LINE, "window", before, "Winter two")), "wrong conflict text or position");
            await lost.cancel(o);
          } else await rule.nameBox(p).waitFor({ state: "hidden" });
        }
        await list.rest(h, 15000);
        c.list = false;
        if (early) r.panel.duringCancel = await again.cameDrawn(p);
        r.save.requests = lost.asked(h);
        r.store.final = lost.stored(w);
        const rows = () =>
          vis(p, "[data-frr-row]")
            .allInnerTexts()
            .then((xs) => xs.map(clean));
        r.panel.list = await rows();
        r.panel.warnings = (await list.view(p, outside)).outside.map((x) => x.text);
        check(!lost.tagFaults(h).length && (key === "e" || !(await lost.lineSeen(p))), "missing revision or false conflict");
        if (key !== "e") check(!(await lost.listIsStore(p, w)).length, "list differs from stored rules");
        if (add) {
          check(
            lost.kept(w).filter((x) => x.rule_name === "Autumn").length === 1 && list.posts(h, "Autumn").length === 1,
            "Autumn missing or duplicated",
          );
          // T274 clears the old red line when the list confirms the write.
          check(!r.panel.warnings.length, "confirmed creation still shows a warning");
        } else if (reopen)
          check(
            w.one(w.winter)?.rule_name === "Winter three" && w.one(w.renters)?.rule_name === (key === "c" ? "Renters two" : "No renters"),
            "lost edits in delayed list",
          );
        else {
          const deletes = h.writes().filter((x) => x.method === "DELETE");
          check(
            key === "d"
              ? deletes.length === 1 && !lost.kept(w).some((x) => x.public_id === w.winter)
              : !deletes.length && w.one(w.winter)?.priority === 5 && w.one(w.winter)?.rule_name === "Winter two",
            "incorrect deletion after lost edit",
          );
        }
        await lost.unwatch(p);
        if (key === "c") {
          await p.reload();
          for (const [field, value] of [
            ["quote", w.quote],
            ["funnel", { label: "Fresh start" }],
            ["variant", { label: "A" }],
          ] as const)
            await p.locator("#lg-frr-" + field).selectOption(value);
          await rule.row(p, "Renters two").waitFor();
        } else await h.load();
        r.panel.reload = await rows();
        check(!(await lost.listIsStore(p, w)).length, "reloaded list differs from store");
      } finally {
        release();
        await w.close();
      }
    };
  await step("Offer rules", {
    "Cancel after losing Save rule and edit Winter again": trial("a"),
    "Cancel before losing reply and edit again": trial("b"),
  });
  await step("Offer rules", { "Save Renters two while list waits, then edit Winter": trial("c") });
  await step("Offer rules", {
    "Delete Winter after lost Save": trial("d"),
    "Repeat Delete after another window saves priority five": trial("e"),
  });
  await step("Offer rules", {
    "Create Autumn and Cancel after reply loss": trial("f"),
    "Create Autumn and Cancel before loss": trial("g"),
  });
});

// Keep the old fixtures' setup diagnostics out of the operator transcript.
vi.mock("./helpers/dyn-t244-offer", async (original) => ({
  ...(await original<typeof import("./helpers/dyn-t244-offer")>()),
  print: () => {},
}));
const example = like(create.BOX);
const clickValue = (p: Page) =>
  reveal(p.locator('[data-insp-control$="/facebook-event-on-every-click/fixed-value-per-click"] [data-insp-input]').first());
task("T270.1", "Create an offer with a grouped price", async (width, step) => {
  const w = await create.openWorld(width);
  try {
    const p = ready(w.page),
      box = create.box(p);
    const enter =
      (amount: string, valid = false): Action =>
      async (r, check) => {
        await typeIn(p, box, amount);
        const t = await create.press(w, box, amount, valid ? "" : example);
        r.save = {
          requests: t.requests,
          opened: t.opened,
          result: t.opened ? "New offer page opened" : "Create Offer dialog stayed open",
        };
        r.panel = t.seen ?? { offerOpened: t.opened };
        r.store = { newOffers: t.made.length, bid: t.stored };
        for (const fault of valid ? create.madeFaults(t, 1299) : create.stopFaults(t, example)) check(false, fault);
        if (valid && t.opened) {
          await p.reload();
          await vis(p, "[data-insp-tab-btn=Card]").first().click();
          await poll(async () => !!(await bid.cardBox(p).inputValue()), "created offer did not load");
          r.panel.reload = await bid.cardBox(p).inputValue();
          check(Number(r.panel.reload) === 1299, "price changed after reload");
        }
      };
    await step("Create an Offer", {
      "Create Offer with 0.299,00": enter("0.299,00"),
      "Try again with 0,299.00": enter("0,299.00"),
      "Try again with 012.345,00": enter("012.345,00"),
    });
    await step("Create an Offer", { "Type 1.299,00 and press Create Offer": enter("1.299,00", true) });
  } finally {
    await w.close();
  }
});

task("T270.2", "Edit and validate a fixed bid", async (width, step) => {
  type Mode = "formats" | "invalid" | "request" | "reload" | "double" | "partner";
  const edit =
    (mode: Mode): Action =>
    async (r, check) => {
      const l = await bid.openLead(width, mode === "partner" ? 1.299 : bid.PRICE);
      try {
        const p = ready(l.page),
          box = bid.cardBox(p);
        r.save = [];
        r.panel = [];
        r.store = [];
        const send = async (value: string, price: number, said = "", key = "") => {
          const count = l.sent.length;
          if (mode === "partner") {
            await box.click();
            await bid.clickAway(l);
            await bid.showPartner(l);
            await typeIn(p, await clickValue(p), value);
          } else await typeIn(p, box, value);
          if (key) {
            await p.keyboard.press(key);
            await poll(async () => (await box.inputValue()) === price.toFixed(2), "wrong price after " + key);
          }
          if (mode === "request") {
            if (!(await vis(p, '[data-insp-tab-btn="Request"]').count()))
              await vis(p, ".offer-head .builder-menu > summary").first().click();
            await bid.showRequest(l);
          }
          const shown = (await box.isVisible()) ? await box.inputValue() : null;
          check(count === l.sent.length, "sent before pressing Save");
          const release = mode === "double" ? await bid.hold(l) : null;
          const t = await bid.press(l, value, said, () => (release ? bid.saveTwice(l, release) : saveButton(p).first().click()));
          r.save.push([t.requests, t.seen.status || (t.requests ? "Save sent a request" : "No request sent")]);
          const view: Row = { typed: value, shown, focus: t.seen.focus, under: t.seen.under, line: t.seen.red[0] ?? null };
          r.panel.push(view);
          r.store.push(t.after);
          for (const fault of said ? bid.stopFaults(t, said) : bid.savedFaults(t, price, mode === "partner" ? 19.99 : bid.CLICK))
            check(false, fault);
          if (!said || mode !== "invalid") {
            await bid.reload(l);
            view.reload = await box.inputValue();
            check(Number(view.reload) === price && !(await bid.look(l, "")).red.length, "wrong price or red line after reload");
            if (mode === "partner") {
              await bid.showPartner(l);
              view.click = await (await clickValue(p)).inputValue();
              check(Number(view.click) === 19.99, "click value did not survive reload");
            }
          }
        };
        if (mode === "formats") {
          await send("1.299,00", 1299, "", "Tab");
          await send("2,499.00", 2499, "", "Enter");
          await send("29,99", 29.99);
        } else if (mode === "invalid") {
          const two = twoDecimals(create.BOX),
            above = create.BOX + ": enter a price above 0.";
          for (const [value, reason] of [
            ["1,299", example],
            ["12,50,00", example],
            ["$29.99", example],
            ["0.299,00", example],
            ["1.000", two],
            ["29.999", two],
            ["0", above],
            ["-5", above],
            ["90071992547410", most(create.BOX)],
          ] as const)
            await send(value, bid.PRICE, reason);
          await send("29,99", 29.99);
        } else if (mode === "double") await send("19,99", 19.99);
        else if (mode === "partner") await send("19.99", 1.299);
        else await send("1,299", bid.PRICE, example);
      } finally {
        await l.close();
      }
    };
  await step("Lead offer Card", { "Save 1.299,00 after Tab, 2,499.00 after Enter and 29,99 directly": edit("formats") });
  await step("Lead offer Card", {
    "Save bad groups, currency, decimals, zero, negative and oversized amounts then correct to 29,99": edit("invalid"),
  });
  await step("Lead offer Request", { "Save 1,299 from Request": edit("request"), "Repeat from Card and reload": edit("reload") });
  await step("Lead offer pricing", {
    "Double press Save for 19,99": edit("double"),
    "Leave old 1.299 alone and type 19.99 in Partner Fixed value": edit("partner"),
  });
});

// Same initial Shop and Sale as T278. Only the initial list is seeded.
// Capture the replies to both windows, including the reply we deliberately lose.
async function productWindows(width: Width) {
  let lose = false;
  const asked: product.Asked[] = [];
  const shop = await openShop({
    priceRepair: {
      width,
      withAppId: true,
      async save(_body, match, run) {
        const entry = { status: 0, match: match !== null, lost: lose };
        lose = false;
        asked.push(entry);
        const res = await run();
        entry.status = res.status;
        return entry.lost ? null : res;
      },
    },
  });
  try {
    const there = ready((await shop.offerEditor("stripe")).page);
    const seed = JSON.parse(await shop.storedOffer("stripe"));
    seed.price_lists = [
      {
        key: "sale",
        name: "Sale",
        kind: "sale",
        items: [{ product: seed.products[0].key, price_cents: 1999, provider_ref: "coupon_sale" }],
      },
    ];
    const url = API + "/dyn/l8/offers/" + new URL(there.url()).pathname.split("/").pop();
    const status = await there.evaluate(
      async ({ url, seed }) =>
        (await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(seed) })).status,
      { url, seed },
    );
    if (status !== 200) throw Error("could not seed Sale " + status);
    asked.length = 0;
    const page = ready((await shop.offerEditor("stripe")).page);
    page.on("dialog", (d) => void d.accept().catch(() => {}));
    const stored = async () => product.plain(JSON.parse(await shop.storedOffer("stripe")));
    return {
      page,
      there,
      asked,
      stored,
      loseNext() {
        lose = true;
      },
      close: () => shop.close(),
    };
  } catch (e) {
    await shop.close();
    throw e;
  }
}

task("T278.1", "Save competing product offer changes", async (width, step) => {
  const run =
    (key: product.Place["key"], mode: "race" | "series" | "lost" = "race"): Action =>
    async (r, check) => {
      const t = await productWindows(width);
      try {
        const here = t.page,
          other = t.there,
          place = product.PLACES.find((x) => x.key === key)!;
        r.save = [];
        r.panel = [];
        r.store = [];
        const reload = async (p: Page) => {
          await p.reload();
          await product.saveButton(p).first().waitFor();
          await product.showPlans(p);
          await product.planA(p).locator("[name=product_name]:visible").waitFor();
        };
        const save = async (p: Page, message: product.Says, twice = false) => {
          const n = t.asked.length;
          const button = product.saveButton(p).first();
          await poll(async () => (await product.standing(p)).on, "Save never became available");
          if (twice) await button.dblclick();
          else await button.click();
          await poll(async () => {
            const confirm = product.tab(p, "Save for all");
            if (await confirm.isVisible()) await confirm.click();
            return t.asked[n]?.status;
          }, "no answer to product Save");
          const status = await stable(
            () => product.standing(p),
            (s) => !s.saving && (s.saved || s.count > 0 || s.lost),
          );
          const requests = t.asked.slice(n);
          r.save.push([p === here ? "here" : "there", ...requests.map((a) => [a.status, a.lost])]);
          r.panel.push({ line: status.says, dot: status.dot, alert: status.alert, place: status.place });
          check(requests.length === 1 && requests[0]!.status === (message === product.LINE ? 412 : 200), "wrong Save count or status");
          for (const fault of product.saysWrong(status, message)) check(false, fault);
          const doc = await t.stored();
          r.store.push({
            name: doc.name,
            plans: doc.products.map((x: Row) => [x.name, x.regular_cents]),
            sale: [doc.price_lists[0].label, doc.price_lists[0].items[0].price_cents],
          });
          return doc;
        };
        // The second editor must first load the seeded Sale and any completed Saves.
        const compete = async (change: string) => {
          await reload(other);
          if (change === "a") await product.planA(other).locator("[name=product_name]:visible").fill("There");
          else if (change === "d") {
            await product.openPrices(other);
            const price = other.locator("[data-l8-pricelist] [data-l8-price-for] input[name=price]").first();
            await (await reveal(price)).fill("14.99");
          } else if (change === "offer") await productField(other, "Offer name").fill("There");
          else await product.setPriceA(other, "34.99");
          return save(other, product.SAVED);
        };
        if (mode === "race") {
          await place.type(here);
          const theirs = await compete(key);
          check(place.thereHolds(theirs), "other editor failed to store its change");
          for (let i = 0; i < 2; i++) {
            const got = await save(here, product.LINE);
            if (key === "c") {
              const row = await product.rowNamed(here, "Plan Here");
              if (row) await planFold(row, true);
            }
            const typed = await place.typed(here);
            r.panel.at(-1).typed = typed;
            check(
              same(theirs, got) && !product.typedWrong(typed, place.want).length,
              "refusal changed stored offer or lost typed fields",
            );
          }
          await reload(here);
          await place.type(here);
          const got = await save(here, product.SAVED);
          const want = product.copy(theirs);
          place.here(want);
          for (const fault of product.storedWrong(got, want, {
            planHere: place.planHere,
            there: { what: place.thereWhat, holds: place.thereHolds },
          }))
            check(false, fault);
        } else {
          await place.type(here);
          if (mode === "lost") {
            t.loseNext();
            const first = await save(here, product.LOST);
            const second = await save(here, product.SAVED);
            check(
              same(first, second) &&
                (key === "c"
                  ? second.products.filter((x: Row) => x.name === "Plan Here").length === 1
                  : second.products[0].regular_cents === 1999),
              "retry lost or doubled a product change",
            );
          } else await save(here, product.SAVED);
          await product.setPriceA(here, "18.99");
          const eighteen = await save(here, product.SAVED);
          check(eighteen.products[0].regular_cents === 1899, "second price not stored");
          if (mode === "series") {
            await product.setPriceA(here, "17.99");
            await save(here, product.SAVED, true);
          }
          const theirs = await compete(mode === "lost" ? "offer" : "a");
          await product.setPriceA(here, mode === "lost" ? "17.99" : "16.99");
          const got = await save(here, product.LINE);
          check(
            same(got, theirs) &&
              (mode === "lost" ? got.name : got.products[0].name) === "There" &&
              got.products[0].regular_cents === (mode === "lost" ? 1899 : 1799),
            "last refusal overwrote another editor",
          );
        }
        await reload(here);
        if (key === "d") await product.openPrices(here);
        if (key === "c") {
          const row = await product.rowNamed(here, "Plan Here");
          if (row) await planFold(row, true);
        }
        const typed = await place.typed(here);
        r.panel.push({ reload: typed });
        check(!(await product.standing(here)).count, "conflict still present on reload");
        if (mode === "race") check(!product.typedWrong(typed, place.want).length, "saved edits absent on reload");
      } finally {
        await t.close();
      }
    };
  await step("Product offer Plans", {
    "Save a stale price twice after plan rename, reload and reapply": run("a"),
    "Repeat with offer name against price": run("b"),
  });
  await step("Product offer Prices", {
    "Add product against changed price and retry after reload": run("c"),
    "Repeat with Sale badge against Sale price": run("d"),
  });
  await step("Product offer Plans", { "Save three prices, double press last, rename elsewhere then Save again": run("a", "series") });
  await step("Product offer Plans", {
    "Lose price reply, retry and save against a rename": run("a", "lost"),
    "Repeat with Add product": run("c", "lost"),
  });
});

task("T287.1", "Read and save reply mappings", async (width, step) => {
  await inWorld(width, async (w, h) => {
    const p = ready(h.p);
    // Only the opening reading is seeded. Every version after this comes from the fold.
    await fold.setUp(w, h);
    const wr = await wire(p);
    const values = () => fold.boxes(p).evaluateAll((xs: any[]) => xs.map((x) => x.value));
    await step("Reading the reply", {
      "Open Test and Reading the reply": async (r, check) => {
        await fold.scroll(p, "start");
        const a = await fold.read(p);
        r.panel = {
          words: fold.wordsOf(a),
          frames: a.frames,
          boxes: a.boxes.map((x, i) => [
            x.width,
            x.size,
            x.corner,
            x.name && x.top - x.name.bottom,
            i && x.name ? x.name.top - a.boxes[i - 1]!.bottom : null,
          ]),
          save: [a.button.right, a.button.corner, a.button.size],
        };
        check(same(fold.wordsOf(a), fold.WORDS) && !a.frames.length, "unexpected labels, hints or frames");
        for (const fault of fold.measures(a, width)) check(false, fault);
      },
    });
    await step("Reading the reply", {
      "Empty all twelve boxes without saving": async (r, check) => {
        await fold.emptyAll(p);
        r.panel = (await fold.read(p)).boxes.map((b) => b.empty);
        check(
          same(
            r.panel,
            fold.NAMES.map((_, i) => (i ? "Text or reply field" : "Optional")),
          ),
          "wrong empty box hints",
        );
      },
    });
    await step("Reading the reply", {
      "Reload, type Headline and Save the reading": async (r, check) => {
        await h.reload();
        await fold.open(p);
        const before = reply.readings(w);
        await reply.typeIn(p, "headline", reply.TEXT);
        await vis(p, "#lg-parse-save").click();
        await poll(async () => wr.reqs.some((x) => x.kind === "version" && x.status > 0), "no reply to Save the reading");
        r.save = wr.reqs.map((x) => [x.kind, x.status]);
        r.store = reply.readings(w).at(-1);
        for (const fault of reply.judge(w, before, { ...fold.STORED, fields: { ...fold.STORED.fields, headline: reply.TEXT } }))
          check(false, fault);
        await h.reload();
        await fold.open(p);
        r.panel = await values();
        check(
          [reply.TEXT, "matches", "result.a"].every((x) => r.panel.includes(x)),
          "mapping values lost after reload",
        );
      },
    });
    await step("Reading the reply", {
      "Clear all mappings and Save the reading": async (r, check) => {
        const before = reply.readings(w),
          from = wr.reqs.length;
        await fold.emptyAll(p);
        await vis(p, "#lg-parse-save").click();
        const line = words(p.locator("[data-t287-fold]"), SENTENCE);
        await line.waitFor();
        r.panel = { refusal: await line.innerText(), button: await vis(p, "#lg-parse-save").innerText() };
        r.save = { requests: wr.reqs.length - from };
        r.store = reply.readings(w).at(-1);
        check(wr.reqs.length === from && same(reply.readings(w), before), "empty reading sent or stored");
        await h.reload();
        await fold.open(p);
        r.panel.reload = await values();
        check(r.panel.reload.includes(reply.TEXT), "reload lost the prior reading");
      },
    });
  });
});

task("T297.1", "Check the auction header and back link", async (width, step) => {
  const view =
    (state: State, auction = false, long = false): Action =>
    async (r, check) => {
      const w = await rule.world({ full: true });
      try {
        const h = await openAuction(long ? await heading.longWorld(w) : w, width, state);
        const p = ready(h.p);
        if (auction) await heading.toAuction(h);
        const { head, faults } = await heading.headFaults(p, width, long ? rule.LONG : rule.AUCTION);
        r.panel = {
          view: auction ? "Auction" : state,
          height: head.bottom - head.top,
          boxes: Object.entries(head.at).map(([key, b]) => b && [key, b.painted, b.left, b.right, (b.top + b.bottom) / 2]),
          title: head.at.name?.title,
          ellipsis: head.at.name?.dots,
        };
        for (const f of faults) check(false, f.says);
        if (!long) {
          const link = vis(p, "[data-t297=head]").getByRole("link", { name: "‹ Auctions", exact: true });
          const [response] = await Promise.all([p.waitForResponse((x) => x.request().isNavigationRequest()), link.click()]);
          await words(p, rule.AUCTION).waitFor();
          r.panel.back = [response.status(), new URL(p.url()).pathname, await words(p, rule.AUCTION).innerText()];
          check(response.ok() && !/\/edit$/.test(new URL(p.url()).pathname), "back did not open auctions");
        }
      } finally {
        await w.close();
      }
    };
  await step("Offer rules header", {
    "Open populated rules and return to Auctions": view("offer-rules"),
    "Open unavailable rules and go back": view("offer-rules-not-loaded"),
    "Open empty rules and go back": view("offer-rules-none"),
  });
  const actions: Record<string, Action> = { "Open Auction tab and return to Auctions": view("offer-rules", true) };
  if (width === 390) {
    actions["Open long name on Offer rules"] = view("offer-rules", false, true);
    actions["Switch long name to Auction"] = view("offer-rules", true, true);
  }
  await step("Auction header", actions);
});

task("T324.1", "Retry rule actions without duplicate changes", async (width, step) => {
  const attempt =
    (action: string, way: "dropped" | "lost", offline = false): Action =>
    async (r, check) => {
      const w = await rule.world({ full: true });
      try {
        const o = await again.room(w, width),
          p = ready(o.p);
        await o.fresh();
        const name = action === "Disable" ? "Winter" : action === "Enable" ? rule.LONG : "No renters";
        // In order, Winter, No renters, the long rule, and the count of copies.
        const initial = "on on off 0",
          final =
            action === "Duplicate"
              ? "on on off 1"
              : action === "Disable"
                ? "off on off 0"
                : action === "Enable"
                  ? "on on on 0"
                  : "on gone off 0";
        r.save = [];
        r.panel = [];
        r.store = [];
        const read = async (want: string, shown: string, unsure: boolean) => {
          const lines: string[] = [];
          for (const line of again.LINES) for (const _ of await spots(p, line)) lines.push(line);
          const actual = await again.shown(p, rule.LONG),
            stored = again.stored(w, rule.LONG);
          r.panel.push({ winterRentersLongCopies: actual, lines });
          r.store.push(stored);
          check(actual === shown && stored === want && same(lines, unsure ? [UNSURE] : []), "wrong rule status, copy count or warning");
        };
        const press = async (retry: boolean) => {
          const start = o.h.log.length;
          for (const fault of await again.press(o, action, name)) check(false, fault);
          await again.calm(o, 15000);
          const sent = again.sent(o, start);
          r.save.push(sent);
          const writes = sent.filter((x) => !x.startsWith("read"));
          check(writes.length === (retry && way === "lost" ? 0 : 1), "wrong number of writes");
          if (retry && offline) check(sent[0] === "read 200", "Duplicate did not read first");
        };
        o.lose(way, offline);
        await press(false);
        const unsure = offline || way === "dropped";
        await read(way === "lost" ? final : initial, unsure ? initial : final, unsure);
        if (!unsure) {
          const drawn = await again.cameDrawn(p);
          check(!again.LINES.some((line) => drawn.includes("+" + line)), "warning flashed for a confirmed action");
        }
        o.back();
        if (unsure) {
          await press(true);
          await read(final, final, false);
        }
        await o.fresh();
        await read(final, final, false);
      } finally {
        await w.close();
      }
    };
  await step("Offer rules", {
    "Duplicate No renters, lose reply and list, reconnect and Duplicate again": attempt("Duplicate", "lost", true),
  });
  await step("Offer rules", { "Drop Duplicate before storage, reconnect and Duplicate again": attempt("Duplicate", "dropped", true) });
  await step("Offer rules", {
    "Disable Winter with lost reply": attempt("Disable", "lost"),
    "Enable long rule with lost reply": attempt("Enable", "lost"),
    "Delete No renters with lost reply": attempt("Delete", "lost"),
    "Duplicate No renters with lost reply": attempt("Duplicate", "lost"),
  });
  await step("Offer rules", { "Drop Disable before storage and retry": attempt("Disable", "dropped") });
});

// Each repaired step can run by its full name, or with the other steps by task and width.
task("T214.1", "Set Red one Analytics ID", async (width, step) => {
  await step("Choice answers", { "Open More, type red for Analytics ID and Save": choiceTrials(width)("red") });
});
task("T214.1", "Clear and restore Blue one Analytics ID", async (width, step) => {
  await step("Choice answers", { "Clear Blue ID, Save, type navy and Save": choiceTrials(width)("blue") });
});
task("T214.3", "Save Subtitle and hidden Title together", async (width, step) => {
  await step("Section settings", {
    "Add This year to Subtitle and Country to hidden Title": headingTrials(width)("Title", false, true),
  });
});
task("T214.3", "Save Subtitle and hidden Title separately", async (width, step) => {
  await step("Section settings", {
    "Save Subtitle with This year before adding Country to hidden Title": headingTrials(width)("Title", false, true, true),
  });
});
task("T241.1", "Place Card side by side", placementCase("Card"));
task("T241.1", "Place Text Inside side by side", placementCase("Text Inside"));
it("T241.1 1280 Place Plan cards side by side", () => walk("T241.1", 1280, (step) => placementCase("Plan cards")(1280, step)), 150_000);
