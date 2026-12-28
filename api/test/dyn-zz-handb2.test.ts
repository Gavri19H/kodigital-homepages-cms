import { it, vi } from "vitest";
import type { Page, Locator } from "playwright";
import { EDITOR, openStage, words, next, editSection, button, go, type Stage, type Tab } from "./helpers/t39-stage";
import * as pv from "./helpers/dyn-t215-rig";
import { openPlace, tabOver } from "./helpers/quote-tabs";
import { saveSection } from "./helpers/dyn-look-section-save";
import * as offer from "./helpers/dyn-t242-offer";
import { area, fresh, inventory, nodeFor, reload, selectPart, show, unfoldAll } from "./helpers/dyn-t239";
import { byName as drawnChoice, toTop } from "./helpers/dyn-t239-pieces";
import { sentences } from "./helpers/s0-t271-sentence";
import { pressAt } from "./helpers/dyn-t267";
import { openAt, byName, lineCount, notWhole, settle } from "./helpers/dyn-t238-pieces";
import { inWorld, openWorld } from "./helpers/dyn-t253";
import * as reply from "./helpers/dyn-t271";
import { parseProviderResponse, parseStaticBidProviderResponse } from "../src/public/leadgen/auction/parse";
import { openAll, readings } from "./helpers/dyn-t276";
import * as partner from "./helpers/dyn-t288";
import * as desk from "./helpers/dyn-t312";
import { LINK, BACKUP, BOX, backupBox } from "./helpers/dyn-t299";
import * as retry from "./helpers/dyn-t344-offer";
import { standing, LINE as conflictLine, LOST, SAVED } from "./helpers/dyn-t278";
import * as frame from "./helpers/dyn-t127-page";
import * as labels from "./helpers/dyn-t344-steps";
import * as section from "./helpers/dyn-t344-section";

type Row = Record<string, any>;
type Width = 390 | 1280;
type Reading = { save: any; panel: any; store: any; canvas: any; visitor: any };
type Check = (ok: unknown, why: string) => void;
type Step = (screen: string, pressed: string, act: (r: Reading, check: Check) => Promise<void>) => Promise<void>;
const clean = (v: unknown) =>
  String(v instanceof Error ? v.message : v)
    .replaceAll("|", "/")
    .replace(/\s+/g, " ")
    .trim();
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
async function poll(read: () => Promise<unknown>, why: string) {
  for (const end = Date.now() + 15000; ;) {
    if (await read()) return;
    if (Date.now() >= end) throw Error(why);
    await pause(150);
  }
}
async function stable<T>(read: () => Promise<T>, ready: (v: T) => boolean) {
  let last: string | undefined, value!: T;
  await poll(async () => {
    try {
      value = await read();
      const now = JSON.stringify(value),
        matched = now === last;
      last = ready(value) ? now : undefined;
      return matched && last !== undefined;
    } catch {
      last = undefined;
      return false;
    }
  }, "Drawing did not settle");
  return value;
}
function hand(task: string, name: string, run: (width: Width, step: Step) => Promise<void>) {
  for (const width of [390, 1280] as const)
    it(
      task + " " + width + " " + name,
      async () => {
        const failures: string[] = [];
        const step: Step = async (screen, pressed, act) => {
          const errors: string[] = [];
          const r: Reading & { ERROR?: string } = { save: null, panel: null, store: null, canvas: null, visitor: null };
          try {
            await act(r, (ok, why) => {
              if (!ok) errors.push(why);
            });
          } catch (e) {
            errors.push(clean(e));
          }
          if (errors.length) {
            r.ERROR = ("Could not verify " + errors.join(", ")).slice(0, 460);
            failures.push(screen + " " + r.ERROR);
          }
          const prefix = ["HAND", task, screen, width, pressed].map(clean).join("|") + "|";
          const json = () => JSON.stringify(r).replaceAll("|", "\\u007c");
          // Keep the JSON parseable even for a long browser error or menu.
          for (const key of (Object.keys(r) as (keyof typeof r)[]).sort(
            (a, b) => JSON.stringify(r[b] ?? null).length - JSON.stringify(r[a] ?? null).length,
          )) {
            if (prefix.length + json().length < 2900) break;
            const value = r[key];
            if (value != null)
              r[key] =
                clean(typeof value === "string" ? value : JSON.stringify(value))
                  .replace(/[\\"]/g, "")
                  .slice(0, 260) + "…";
          }
          process.stdout.write(prefix + json() + "\n");
        };
        try {
          await run(width, step);
        } catch (e) {
          await step("Editor setup", "Open the saved example", async () => {
            throw e;
          });
        }
        if (failures.length) throw Error(failures.join("\n").slice(0, 1800));
      },
      150_000,
    );
}
function waits(p: Page) {
  p.setDefaultTimeout(15000);
  p.setDefaultNavigationTimeout(15000);
}
const visible = (p: Page | Locator, css: string) => p.locator(css).filter({ visible: true });
const names = ["Welcome", "Details", "House", "Finish", "Extra"];
async function seed(s: Stage) {
  const ids: string[] = [];
  for (const [i, name] of names.entries())
    ids.push(await s.section(name, [words(name, i + 1), next(i + 1)], { activity: "Insurance", vertical: "Home" }));
  const made = await s.send("POST", "/quotes", {
    quote_name: "Cover",
    funnel_name: "East",
    status: "draft",
    activity: "Insurance",
    verticals: ["Home"],
  });
  const id = String(made.public_id ?? made.quote?.public_id),
    first = made.funnels[0];
  if (!(await s.send("GET", `/quotes/${id}/shared-page`)).shared_page) await s.send("POST", `/quotes/${id}/shared-page`, {});
  await s.send("PUT", `/quotes/${id}/shared-page`, { slots: [{ kind: "fixed", section_id: ids[0] }] });
  const put = (version: string, sections: string[]) =>
    s.send("PUT", `/variants/${version}`, {
      pages: sections.map((section_id) => ({ slots: [{ kind: "fixed", section_id }] })),
    });
  await put(first.variants[0].public_id, ids.slice(1, 3));
  const west = await s.send("POST", `/quotes/${id}/funnels`, { funnel_name: "West" });
  await put(west.variants[0].public_id, [ids[3]!]);
  return EDITOR + "/admin/leadgen/quotes/" + id + "/edit";
}

// T146 changed test doubles only. Walk the corresponding real board interactions.
hand("T146.1", "Screens library", async (width, step) => {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, hasTouch: width === 390, usVisitor: true });
  try {
    const url = await seed(s),
      p = await s.open(width, width === 390 ? 844 : 900);
    waits(p);
    const card = visible(p, "[data-lib-card]").filter({ hasText: "Extra" }).first();
    const menu = visible(p, "[data-template-menu]");
    async function library() {
      await p.goto(url);
      await visible(p, '[data-insp-entry="fn-board"] [data-funnel-col]').first().waitFor();
      if (!(await card.isVisible())) await visible(p, "[data-toggle-library]").first().click();
      await card.waitFor();
    }
    async function picker() {
      await menu.first().waitFor();
      return {
        open: await menu.count(),
        choices: await menu.innerText(),
        firstFocused: await menu
          .locator("[role=menuitem]")
          .first()
          .evaluate((el) => el === el.ownerDocument.activeElement),
      };
    }
    await step("Screens library", "Open Sections and press Enter on Extra", async (r, check) => {
      await library();
      await card.press("Enter");
      r.panel = await picker();
      check(r.panel.firstFocused && r.panel.choices.includes("Extra"), "keyboard target or focus");
    });
    for (const home of [true, false])
      await step(
        "Screens library",
        "Drag Extra " +
          (home ? "back onto itself" : "outside the funnels") +
          " then " +
          (width === 390 ? "tap" : "click") +
          " Extra",
        async (r, check) => {
          await library();
          await card.hover();
          const b = (await (width === 390 ? card.locator("[data-lib-grip]") : card).boundingBox())!;
          const x = b.x + b.width / 2,
            y = b.y + b.height / 2;
          const target = await visible(p, "[data-lib-search]").first().boundingBox();
          const points = [{ x, y }, { x: x + 35, y }, home ? { x, y } : { x: target!.x + 10, y: target!.y + 10 }];
          if (width === 390) {
            const session = await p.context().newCDPSession(p);
            for (const [i, pt] of points.entries())
              await session.send("Input.dispatchTouchEvent", {
                type: i ? "touchMove" : "touchStart",
                touchPoints: [pt],
              });
            await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
            await session.detach();
          } else {
            await p.mouse.down();
            for (const pt of points.slice(1)) await p.mouse.move(pt.x, pt.y, { steps: 6 });
            await p.mouse.up();
          }
          const alert = visible(p, "[role=alert]");
          await alert.first().waitFor();
          r.panel = {
            afterDrop: await alert.allInnerTexts(),
            open: await menu.count(),
            newSlots: await visible(p, "[data-sec-chip]").filter({ hasText: "Extra" }).count(),
          };
          check(
            r.panel.afterDrop.length === 1 &&
              r.panel.afterDrop[0].includes("Dropped outside a funnel") &&
              !r.panel.open &&
              !r.panel.newSlots,
            "refused drop or suppressed click",
          );
          if (width === 390) await card.tap();
          else await card.click();
          r.panel.nextPress = await picker();
          check(r.panel.nextPress.open === 1 && r.panel.nextPress.choices.includes("Extra"), "next press lost");
        },
      );
  } finally {
    await s.close();
    s.db.close();
  }
});

async function submit(p: Page, target: Locator, route: RegExp) {
  const [res] = await Promise.all([
    p.waitForResponse((r) => r.request().method() !== "GET" && route.test(r.url())),
    target.click(),
  ]);
  return res.status();
}
async function previewError(p: Page, message: string, check: Check) {
  const box = pv.overlay(p),
    warning = visible(box, "[role=alert]");
  await warning.first().waitFor();
  const report = {
    lines: await warning.allInnerTexts(),
    colour: await warning.first().evaluate((e) => e.ownerDocument.defaultView.getComputedStyle(e).color),
    pages: await visible(box, "iframe").count(),
    theme: await box.locator("[data-overlay-theme] option:checked").allTextContents(),
  };
  const [red, green, blue] = report.colour.match(/\d+/g)!.map(Number);
  check(
    report.lines.length === 1 &&
      report.lines[0] === message &&
      !report.pages &&
      red! > green! &&
      red! > blue! &&
      !/planted answer|gateway words/.test(await box.innerText()),
    "preview refusal text, colour or pages",
  );
  return report;
}
hand("T215.1", "Gift scratch card", async (width, step) => {
  const me = await pv.stage(width),
    { p, s, f } = me,
    w: Row = me.w;
  waits(p);
  s.link("one", f.id, "gift");
  const action = () =>
    JSON.parse((s.db.prepare("SELECT content_json j FROM leadgen_sections WHERE public_id=?").get(me.first) as Row).j)
      .components[2].children[0].props.dyn.button_action;
  async function gift(at: any, check: Check, host = p) {
    const v = await pv.pressGift(host, at);
    check(v.landed && v.covers === 1 && v.inside && String(v.shape) === "sheet", "one whole scratch cover on sheet");
    return { shape: v.shape, covers: v.covers, inside: v.inside, words: v.words };
  }
  const plain = async (at: any, check: Check) => {
    const v = await pv.settled(p, at);
    check(v.words.includes("Gift"), "Gift missing from Welcome");
    check(!v.pops && !v.covers && v.words.includes("Welcome") && !v.words.includes("Next"), "Welcome with Gift alone");
    return { words: v.words, popups: v.pops };
  };
  try {
    await step(
      "Welcome button action",
      "Pick Gift in Layers, Open scratch card, save Bottom sheet and check Your prize inside the card",
      async (r, check) => {
        await me.load();
        await me.make();
        const rule = (await me.rules(f.id)).find((a) => a.popup === me.card)!;
        const q = await s.open(width, 900);
        waits(q);
        const shape = q.locator('[data-l7-rule="' + rule.id + '"] select[aria-label="Shape"]');
        const open = async () => {
          await go(q, f.edit);
          await openPlace(q, "dyn-popups", { timeout: 15000 });
          await shape.waitFor();
        };
        await open();
        await shape.selectOption({ label: "Bottom sheet" });
        r.save = await submit(q, visible(q, "[data-l7-save]"), /l7\/settings/);
        await open();
        r.panel = { shape: await shape.locator("option:checked").innerText(), draft: await me.action() };
        r.store = {
          rules: (await me.rules(f.id)).length,
          button: action(),
          shape: (await me.rules(f.id)).find((a) => a.popup === me.card)?.shape,
        };
        check(
          r.save === 200 &&
            r.panel.shape === "Bottom sheet" &&
            r.store.shape === "sheet" &&
            r.store.button.do === "skip" &&
            r.store.rules === 2,
          "sheet or original action",
        );
        const cardContent = async () => {
          const content = (await s.send("GET", "/sections/" + me.card)).content_json;
          return (typeof content === "string" ? JSON.parse(content) : content).components[0];
        };
        r.store.prize = (await cardContent()).children?.[0]?.props?.text;
        check(r.store.prize === "Your prize", "text under the cover");
        await q.close();
      },
    );
    const missing = (id: string) => (q: Row) =>
      pv.asksFor(q, [id, s.rowId("leadgen_sections", id)]) ? { status: 404, body: '{"error":"not found"}' } : null;
    const help = missing(me.help);
    await step("Welcome preview", "Press Both, Continue and Gift twice with Close on each page", async (r, check) => {
      w.rule = help;
      await me.preview();
      await pv.overlay(p).getByRole("button", { name: "Both", exact: true }).click();
      await me.stands("Welcome");
      r.panel = { draft: await me.action() };
      r.canvas = [];
      for (const i of [0, 1]) {
        const at = pv.pageIn(p, i);
        check(await pv.press(p, at, "Continue"), "Continue press did not land");
        await p.waitForTimeout(1500);
        r.canvas.push(await plain(at, check));
        for (let n = 0; n < 2; n++) {
          r.canvas.push(await gift(at, check), await plain(pv.pageIn(p, 1 - i), check));
          await pv.closeCard(p, at);
          r.canvas.push(await plain(at, check));
        }
      }
      r.store = {
        action: action(),
        rules: (await me.rules(f.id)).length,
        popups: (s.db.prepare("SELECT COUNT(*) n FROM leadgen_sections WHERE display_mode='popup'").get() as Row).n,
      };
      check(
        !w.refused.length && r.store.action.do === "skip" && r.store.rules === 2 && r.store.popups === 2,
        "Help read or additional changes",
      );
    });
    await step("Missing scratch card", "Close Preview, reopen with card refused, close and retry Gift", async (r, check) => {
      if (await pv.overlay(p).isVisible()) await me.close();
      const card = missing(me.card);
      w.rule = (q: Row) => help(q) ?? card(q);
      await me.preview(false);
      r.panel = await previewError(p, pv.LINE, check);
      await me.close();
      w.rule = help;
      await me.preview();
      r.canvas = await gift(pv.pageIn(p, 0), check);
    });
    await step(
      "Published Welcome button",
      "Close Preview, Save Gift, reload and press Gift as visitor",
      async (r, check) => {
        w.rule = null;
        if (await pv.overlay(p).isVisible()) await me.close();
        await saveSection(p);
        r.save = "Saved Gift button";
        await me.load();
        await me.pick();
        r.panel = await me.action();
        r.store = action();
        check(r.store.popup === me.card && /scratch|pop-up/i.test(r.panel), "saved Gift action");
        const v = await s.open(width, 900);
        waits(v);
        await v.goto("https://one.test/lg/gift");
        r.visitor = await gift(v, check, v);
      },
    );
  } finally {
    await s.close();
    s.db.close();
  }
});

hand("T215.2", "Preview refusals", async (width, step) => {
  const s = await openStage({ seedOffers: false, runtimeAssets: true });
  try {
    let used: string;
    const section = async (name: string) =>
      String(
        (
          await s.send("POST", "/sections", {
            section_name: name,
            activity: "Sample",
            vertical: "Sample",
            headline_text: name,
            subheadline_text: null,
            status: "active",
            continue_mode: "button",
            content_json: {
              components: [
                { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
                { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } },
              ],
            },
          })
        ).public_id,
      );
    used = await section("Used screen");
    await section("Lonely screen");
    const other = await section("Blocked screen");
    const quote = await s.send("POST", "/quotes", {
      quote_name: "Harbour quote",
      funnel_name: "Harbour funnel",
      activity: "Sample",
      verticals: ["Sample"],
      status: "active",
    });
    await s.send("PUT", `/variants/${quote.funnels[0].variants[0].public_id}`, {
      pages: [used, other].map((section_id, i) => ({ name: ["One", "Two"][i], slots: [{ kind: "fixed", section_id }] })),
    });
    const p = await s.open(width, 900),
      w: Row = await pv.wall(p);
    waits(p);
    await go(p, editSection(used));
    await p
      .locator("[data-studio-topbar]")
      .getByText(/^used in 1 funnel$/i)
      .first()
      .waitFor({ state: "attached" });
    const open = async () => {
      if (await pv.overlay(p).isVisible()) await pv.close(p);
      await visible(p, "[data-preview-show]").first().click();
      await pv.overlay(p).waitFor();
    };
    const read = (q: Row) => q.method === "POST" && /\/(variants|versions)\/[^/]+\/(.*\/)?preview$/.test(q.only);
    const pages = async (check: Check) => {
      await pv.stands(p, "Used screen");
      check(!(await visible(pv.overlay(p), "[role=alert]").count()), "old refusal survived");
      return Promise.all(
        [0, 1].map((i) =>
          stable<string>(
            () => pv.pageIn(p, i).locator("body").innerText(),
            (v) => v.includes("Used screen"),
          ),
        ),
      );
    };
    for (const [what, trials] of [
      ["server errors", [404, 503]],
      ["broken pages", ["text", "half"]],
    ] as const)
      await step("Used screen preview", "Open Preview with " + what + ", Close and retry each", async (r, check) => {
        r.panel = [];
        r.canvas = [];
        for (const trial of trials) {
          w.rule = async (q: Row) => {
            if (!read(q)) return null;
            if (trial === "text") return { status: 200, type: "text/plain", body: "Lorem gateway words ".repeat(10) };
            if (trial !== "half") return { status: trial, body: '{"error":"planted answer"}' };
            const body = await (await s.ask(q.path, { method: q.method, headers: q.headers, body: q.body })).text();
            return { status: 200, body: body.slice(0, body.length >> 1) };
          };
          await open();
          r.panel.push({ trial, ...(await previewError(p, pv.LINE, check)) });
          w.rule = null;
          await open();
          r.canvas.push(await pages(check));
          await pv.close(p);
        }
      });
    await step("Used screen preview", "Close pending Preview and reopen before late refusal", async (r, check) => {
      w.rule = (q: Row) => (read(q) ? "hold" : null);
      await open();
      await poll(async () => w.held.length, "no pending page");
      w.rule = null;
      await open();
      await pages(check);
      r.panel = { lateAnswers: w.held.length };
      for (const a of w.held.splice(0)) await a.fulfill({ status: 503, body: "planted answer" }).catch(() => {});
      r.canvas = await pages(check);
      await pv.close(p);
    });
    await step("Preview theme list", "Open Preview with themes refused and press Close", async (r, check) => {
      w.rule = (q: Row) => (q.only.endsWith("/leadgen/themes") ? { status: 503, body: "planted answer" } : null);
      await open();
      r.panel = await previewError(p, pv.THEMES, check);
      check(String(r.panel.theme) === "Unavailable", "unavailable theme");
      await pv.close(p);
    });
  } finally {
    await s.close();
    s.db.close();
  }
});

const { NEEDS, A } = offer;
async function offerState(p: Page) {
  return {
    atSave: clean((await visible(p, "[data-insp-host-status]").allInnerTexts()).join(" ")),
    errors: (await visible(p, ".form-error").allInnerTexts()).filter(Boolean),
    dot: await p
      .locator('[title="Unsaved changes"]')
      .evaluateAll(
        (els: any[]) =>
          els.filter((e) => e.checkVisibility({ checkOpacity: true }) && e.getBoundingClientRect().width > 0).length,
      ),
    enabled: await offer.saveButton(p).isEnabled(),
  };
}
async function snapshot(shop: offer.Shop) {
  const o = JSON.parse(await shop.storedOffer("stripe"));
  return {
    name: o.name,
    source: o.payment_settings?.plan_source,
    products: o.products.map((x: Row) => [x.name, x.app_plan_id, x.regular_cents]),
  };
}
async function appShop(width: Width, step: Step, place: boolean) {
  const answers: number[] = [];
  let gate: Promise<void> | undefined;
  const shop = await offer.openShop({
    priceRepair: {
      width,
      withAppId: place,
      async save(_body, _match, run) {
        const res = await run();
        answers.push(res.status);
        await gate;
        return res;
      },
    },
  });
  try {
    const editor = await shop.offerEditor("stripe"),
      p = editor.page;
    waits(p);
    const first = offer.plans(p).first(),
      extra = offer.plans(p).nth(1),
      id = offer.appId,
      save = offer.saveButton(p);
    const name = offer.field(p, "Offer name");
    const state = () => offerState(p);
    const cleanAgain = async (check: Check, dirty = false) => {
      const v = await stable(state, (v) => !v.errors.length && !v.atSave.includes(NEEDS));
      check(v.dot === Number(dirty) && v.enabled === dirty, "unsaved mark or Save state");
      return v;
    };
    async function app(r: Reading, check: Check) {
      await offer.showPlans(p);
      await offer.fold(first, true);
      if ((await id(first).inputValue()) !== A) await id(first).fill(A);
      await editor.planSource("App account");
      await save.click();
      await poll(async () => /Saved\./.test(await offer.words(p)) && !(await save.isEnabled()), "App account not saved");
      r.save = answers.at(-1);
      await editor.reload();
      await offer.showPayment(p);
      const source = await p
        .getByRole("group", { name: "Plan source" })
        .locator("[aria-pressed=true], [aria-checked=true], .active, .selected")
        .allInnerTexts();
      await offer.showPlans(p);
      await offer.fold(first, true);
      r.panel = { source, appId: await id(first).inputValue() };
      r.store = await snapshot(shop);
      check(
        r.panel.appId === A && r.store.products[0][1] === A && r.store.source === "app_account",
        "App account after reload",
      );
    }
    const refuse = async (r: Reading, box: Locator, check: Check, why = NEEDS) => {
      const before = answers.length;
      await save.click();
      await poll(async () => answers.length > before, "missing offer answer");
      r.save = answers.at(-1);
      await box.waitFor();
      const seen = await stable(
        () => offer.look(p, box, why),
        (v) => v.under,
      );
      check(r.save >= 400 && seen.atSave, "refusal under box and at Save");
      return { line: seen.status, under: seen.under, focus: seen.focus, value: seen.value };
    };
    if (place) {
      await step("Shop payment settings", "Select App account, Save and reload Plan A", app);
      await step("Extra B product", "Add Extra B at 9.99 as Add-on, Save then scroll to top", async (r, check) => {
        await offer.fold(first, false);
        await offer.add(editor);
        r.panel = await refuse(r, id(extra), check);
        r.store = await snapshot(shop);
        const area = await extra.evaluate((row: any) => {
          const document = row.ownerDocument,
            innerHeight = document.defaultView.innerHeight;
          const bar = document
            .querySelector('[data-insp-native="product-offer"] [data-insp-host] > .builder-head')!
            .getBoundingClientRect().bottom;
          const parts = ["product_name", "app_plan_id"].map((key) => {
            const e = row.querySelector("[name=" + key + "]")!,
              label = e.labels?.[0] || e.closest("label") || e.parentElement!;
            const range = document.createRange();
            range.selectNodeContents(label);
            return {
              label: label.textContent?.trim().slice(0, 40),
              top: range.getBoundingClientRect().top,
              bottom: e.getBoundingClientRect().bottom,
            };
          });
          const line = [...row.querySelectorAll(".form-error")].find((e) => e.getBoundingClientRect().height > 0);
          return { bar, parts, lineBottom: line?.getBoundingClientRect().bottom, height: innerHeight };
        });
        r.panel.withoutScrolling = area;
        check(
          area.parts.every((x) => x.top >= area.bar - 1 && x.bottom <= area.height) &&
            !!area.lineBottom &&
            area.lineBottom <= area.height &&
            r.store.products.length === 1,
          "whole Extra B fields and warning in view",
        );
        await offer.toTop(p);
        const line = p.getByText(NEEDS, { exact: true }).filter({ visible: true }).first();
        const pos = await line.evaluate((e) => {
          const range = e.ownerDocument.createRange();
          range.selectNodeContents(e);
          const b = range.getBoundingClientRect();
          return { top: b.top, left: b.left, bottom: b.bottom };
        });
        r.panel.top = { ...pos, offerLeft: (await name.boundingBox())!.x };
        const b = (await save.boundingBox())!;
        check(
          Math.abs(pos.left - r.panel.top.offerLeft) <= 1 &&
            pos.top >= b.y + b.height - 1 &&
            pos.bottom <= (await offer.tab(p, "Plans").boundingBox())!.y + 1,
          "Save line position and alignment",
        );
      });
      return;
    }
    await step("Shop plan source", "Choose App account without ID, Save then restore This offer", async (r, check) => {
      await editor.planSource("App account");
      r.panel = await refuse(r, id(first), check);
      await editor.planSource("This offer");
      await offer.showPlans(p);
      r.panel.restored = await cleanAgain(check);
      r.store = await snapshot(shop);
    });
    await step(
      "Plan A identifier",
      "Save app_plan_a and App account, reload, clear ID, Save and restore it",
      async (r, check) => {
        await app(r, check);
        const saved = r.save;
        await id(first).fill("");
        r.panel.refused = await refuse(r, id(first), check);
        r.save = [saved, r.save];
        await id(first).fill(A);
        r.panel.restored = await cleanAgain(check);
        r.store = await snapshot(shop);
      },
    );
    await step("Plan A identifier", "Clear ID and Save, restore app_plan_a before refusal arrives", async (r, check) => {
      let release!: () => void;
      await id(first).fill("");
      gate = new Promise<void>((done) => {
        release = done;
      });
      try {
        const n = answers.length;
        await save.click();
        await poll(async () => answers.length > n, "no pending refusal");
        await id(first).fill(A);
        const response = p.waitForResponse(
          (res) => res.request().method() !== "GET" && res.url().includes("/dyn/l8/offers/"),
        );
        release();
        r.save = (await response).status();
        await pause(1000);
        r.panel = await cleanAgain(check);
        r.store = await snapshot(shop);
        check(r.save >= 400 && r.store.products[0][1] === A, "late answer or stored ID");
      } finally {
        release();
        gate = undefined;
      }
    });
    await step(
      "Two missing plan identifiers",
      "Add Extra B, clear Plan A ID, Save, correct ID and Billing period then remove Extra B",
      async (r, check) => {
        await offer.add(editor);
        await offer.fold(first, true);
        await id(first).fill("");
        r.panel = { both: await refuse(r, id(first), check) };
        const firstSave = r.save;
        check((await offer.look(p, id(extra), NEEDS)).under, "Extra B warning missing");
        await id(first).fill(A);
        const remaining = async () => {
          const b = await offer.look(p, id(extra), NEEDS);
          check(b.under && b.atSave && b.copies.length === 2, "only Extra B and Save should retain warning");
          return b.status;
        };
        r.panel.restored = await remaining();
        const period = offer.field(first, "Billing period");
        await period.fill("3");
        r.panel.period = await refuse(r, period, check, "Check this value and try again.");
        r.save = [firstSave, r.save];
        check((await offer.look(p, id(extra), NEEDS)).under, "Extra B warning lost");
        await period.fill("4");
        r.panel.corrected = await remaining();
        await offer.fold(extra, true);
        await button(extra, "Remove product").click();
        r.panel.removed = await cleanAgain(check);
        r.store = await snapshot(shop);
        check(r.store.products.length === 1 && r.store.products[0][1] === A, "stored plan changed");
      },
    );
  } finally {
    await shop.close();
  }
}
hand("T242.1", "Offer refusal placement", (w, s) => appShop(w, s, true));
hand("T242.2", "Offer refusal clearing", (w, s) => appShop(w, s, false));

hand("T256.1", "Address panel", async (width, step) => {
  const s = await openStage({ runtimeAssets: true });
  try {
    const { p, stored } = await fresh(s, width, async (p) => waits(p)),
      qid = nodeFor("part-address").question_id;
    waits(p);
    const part = async () => selectPart(p, "part-address", qid);
    async function fold(name: string) {
      const fold = visible(area(p), '[data-part-fold="' + name + '"]').first();
      if ((await fold.getAttribute("open")) === null) await fold.locator(":scope > summary").click();
      await settle(p);
    }
    await step("Address style", "Open Address Style with folds closed", async (r, check) => {
      await part();
      await show(p, "Style");
      const look = area(p).locator('[data-insp-control="part-address/style/look"]').filter({ visible: true });
      const measure = async () => {
        await toTop(look);
        return area(p).evaluate((panel: any) => {
          const w = panel.ownerDocument.defaultView;
          const start = w.innerWidth === 390 ? panel.getBoundingClientRect().top : 0;
          const rows = [...panel.querySelectorAll("*")].filter(
            (e) =>
              e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
              e.offsetHeight &&
              !e.matches("option,svg *") &&
              (e.matches("input,select,textarea,button,summary,[data-insp-control],[data-look-key],[data-look-preset]") ||
                [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())),
          );
          const ends = rows.map((e) => ({
            name: e.dataset.inspControl || e.dataset.lookKey || e.dataset.lookPreset || e.innerText || e.ariaLabel,
            bottom: e.getBoundingClientRect().bottom - start,
          }));
          return {
            height: w.innerHeight,
            start,
            scroll: w.scrollY,
            panelScroll: panel.scrollTop,
            folds: rows
              .filter((e) => e.matches("[data-part-fold] > summary"))
              .map((e) => ({ name: e.parentElement.dataset.partFold, open: e.parentElement.open })),
            outside: ends.filter((r) => r.bottom > w.innerHeight + 1),
          };
        });
      };
      r.panel = await measure();
      check(
        r.panel.folds.length && !r.panel.folds.some((x: Row) => x.open) && !r.panel.outside.length,
        "closed Style exceeds first window",
      );
    });
    await step("Address size", "Open Size and inspect Size includes and Starting width", async (r, check) => {
      await show(p, "Style");
      await fold("Size");
      const sizing = visible(area(p), '[data-look-key="size.box_sizing"]'),
        basis = visible(area(p), '[data-look-key="size.basis"]');
      const box = visible(basis, "[data-look-control=number]");
      const unit = visible(box, "input + span"),
        px = visible(box, "input[type=number]");
      r.panel = {};
      for (const [name, l] of [
        ["Size includes", sizing],
        ["Starting width", basis],
        ["Box in pixels", px],
        ["Width unit", unit],
      ] as const) {
        await l.scrollIntoViewIfNeeded();
        await settle(p);
        const cut = await notWhole(l);
        r.panel[name] = { text: l === px ? await px.inputValue() : clean(await l.innerText()), cut };
        check(!cut, name + " clipped");
      }
      const found = (await inventory(p)).filter((x) => ["Content", "Size includes", "Starting width"].includes(x.word));
      r.panel.names = found.map((x) => [x.word, x.cut]);
      check(
        found.some((x) => x.word === "Content") && found.every((x) => !x.cut) && (await unit.innerText()).trim() === "px",
        "Content or width unit",
      );
    });
    await step("Address animation", "Open Animation More, pick One by one, Save and reload", async (r, check) => {
      const key = "part-address/animation/when-the-lookup-fills-the-boxes";
      const open = async () => {
        await show(p, "Animation");
        await unfoldAll(p);
        await settle(p);
        await visible(area(p), '[data-part-fold="More"][open] [data-insp-control="' + key + '"]').first().waitFor();
      };
      await open();
      const row = visible(area(p), '[data-insp-control="' + key + '"]');
      const choices = (await inventory(p)).filter(
        (x) => x.place === key && x.word === "One by one" && ["button", "option"].includes(x.kind),
      );
      if (choices.length !== 1) throw Error("Expected one visible One by one choice");
      if (choices[0]!.kind === "button") await (await drawnChoice(row, "One by one", "button")).click();
      else {
        const lists = visible(row, "select");
        const index = await lists.evaluateAll((els: HTMLSelectElement[]) =>
          els.findIndex((el) => Array.from(el.options).some((option) => option.label === "One by one")),
        );
        if (index < 0) throw Error("Missing One by one option");
        await lists.nth(index).selectOption({ label: "One by one" });
      }
      await settle(p);
      await saveSection(p);
      r.save = "Saved the animation";
      await reload(p);
      await part();
      await open();
      r.panel = (await inventory(p)).filter((x) => x.place === key && x.word === "One by one");
      r.store = (await stored()).find((x) => x.question_id === qid)?.props.dyn.answer_motion;
      check(
        r.panel.some((x: Row) => x.selected && !x.cut) && r.store?.lookup_fills_boxes === "one_by_one",
        "whole selected animation",
      );
    });
  } finally {
    await s.close();
    s.db.close();
  }
});

type Obj = Row;
// Measurements from the section and template tour, without its deliberate style changes.
const TOP = "[data-studio-topbar]",
  MENU = "[data-t263=menu]",
  TOOLS = ".studio-outline-tools > details";
const NAVY = "rgb(27, 58, 92)",
  GREY = "rgb(107, 116, 134)",
  WHITE = "rgb(255, 255, 255)",
  LINE = "rgb(225, 230, 238)",
  RED = "rgb(192, 57, 43)";
// S0: these six are a label and bars, no menu entries. Select all cards isn't measured either.
const SIX = ["Used in 1 funnel", "Part settings", "Library", "Preview settings", "Layout", "Settings"],
  NO_LINE = [...SIX, "Select all cards"];
const parts = (red: string): Obj => ({
  components: [
    {
      type: "ButtonAnswerGroup",
      question_id: "q_which",
      question_key: "which",
      internal_field: "which",
      answer_type: "enum",
      required: true,
      props: { label: "Which one", auto_advance: false },
      choices: [
        { label: "Red one", value: "red", analytics_id: "which_red" },
        { label: "Green one", value: "green", analytics_id: "which_green" },
      ],
    },
    { ...words(red, 1), conditional: { when: "which", op: "eq", value: "red" } },
    words("For all", 2),
    next(),
  ],
});

/* ---------- reading ---------- */
/** One element as it is drawn: the font of its words, the space, corners and lines around them. */
const look = (it: Locator) =>
  it.evaluate((e: any) => {
    const w = globalThis as any,
      s = w.getComputedStyle(e),
      r = e.getBoundingClientRect(),
      up = w.getComputedStyle(e.parentElement),
      walker = e.ownerDocument.createTreeWalker(e, 4);
    let t = e,
      ground = "";
    for (let n; (n = walker.nextNode());)
      if (n.data.trim() && n.parentElement.checkVisibility()) {
        t = n.parentElement;
        break;
      }
    for (let p = e; p && !ground; p = p.parentElement) {
      const g = w.getComputedStyle(p).backgroundColor;
      if (g !== "rgba(0, 0, 0, 0)") ground = g;
    }
    const f = w.getComputedStyle(t);
    return {
      name: String(e.textContent).replace(/\s+/g, " ").trim(),
      font: f.fontSize + " " + f.fontWeight,
      caps: f.textTransform,
      space: f.letterSpacing,
      color: f.color,
      ground,
      off: !!e.disabled || e.getAttribute("aria-disabled") === "true",
      pad: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(" "),
      round: s.borderRadius,
      pressed: e.getAttribute("aria-pressed"),
      x: r.x,
      y: r.y,
      w: r.width,
      h: r.height,
      edge: ["Top", "Right", "Bottom", "Left"].map((k) =>
        s["border" + k + "Style"] !== "none" && parseFloat(s["border" + k + "Width"])
          ? s["border" + k + "Color"]
          : up["border" + k + "Style"] !== "none" && parseFloat(up["border" + k + "Width"])
            ? up["border" + k + "Color"]
            : "none",
      ),
      upRound: up.overflow === "visible" ? "" : up.borderRadius,
    };
  });
type Seen = Awaited<ReturnType<typeof look>>;
const not = (what: string, got: unknown, want: unknown) => (got === want ? [] : [`${what}: ${got}, not ${want}`]);
async function labelSays(it: Locator, what: string): Promise<string[]> {
  await it.scrollIntoViewIfNeeded();
  const l = await look(it),
    whole = await notWhole(it);
  return [
    ...not(`${what}, font`, l.font, "10.5px 600"),
    ...not(`${what}, inside`, l.pad, "2px 8px 2px 8px"),
    ...not(`${what}, corners`, l.round, "999px"),
    ...not(`${what}, capitals`, l.caps, "none"),
    ...not(`${what}, letter spacing`, l.space, "normal"),
    ...not(`${what}, lines`, await lineCount(it), 1),
    ...(whole ? [`${what} isn't whole: ${whole}`] : []),
  ];
}
/** LINES of the open menu: what one can press in it, without its lists, its switch, its bar and the label. */
async function linesOf(p: Tab): Promise<{ it: Locator; l: Seen }[]> {
  const all = p.locator(MENU).locator("button, a, summary, [role=button], [role=menuitem]").filter({ visible: true }),
    out: { it: Locator; l: Seen }[] = [];
  for (let i = 0; i < (await all.count()); i++) {
    const it = all.nth(i);
    if (await it.evaluate((e: any) => e.matches("[role=switch]") || !!e.closest("[data-studio-usage-list], [role=listbox]")))
      continue;
    const l = await look(it);
    if (l.name && !NO_LINE.includes(l.name)) out.push({ it, l });
  }
  return out;
}
async function menuSays(p: Tab, must: string, saw: string[]): Promise<string[]> {
  const bad: string[] = [],
    lines = await linesOf(p);
  if (!lines.some((x) => x.l.name === must)) bad.push("Missing " + must);
  const menu = await notWhole(p.locator(MENU));
  if (menu) bad.push(`the menu isn't whole in the window: ${menu}`);
  for (const { it, l } of lines) {
    await it.scrollIntoViewIfNeeded();
    const n = await lineCount(it),
      whole = await notWhole(it),
      at = `LINE ${l.name}`;
    saw.push(`${l.name}${l.off ? " (off)" : ""} ${l.font} ${l.pad} ${l.round} ${l.color}`);
    bad.push(
      ...not(`${at}, font`, l.font, "11.5px 600"),
      ...not(`${at}, inside`, l.pad, "4px 7px 4px 7px"),
      ...not(`${at}, corners`, l.round, "6px"),
      ...not(`${at}, lines`, n, 1),
    );
    if (whole) bad.push(`${at} is cut: ${whole}`);
    if (/^(Archive|Delete)$/.test(l.name) && !l.off) bad.push(...not(`${at}, colour`, l.color, RED));
  }
  return bad;
}
const viewOf = (p: Tab, name: string) => byName(p, name, "[data-template-view]");
async function barSays(p: Tab, picked: "Layout" | "Settings", saw: string[]): Promise<{ bad: string[]; size: string }> {
  const a = await look(await viewOf(p, "Layout")),
    b = await look(await viewOf(p, "Settings")),
    t = await look(await byName(p, "Theme ›", "button, a")),
    bad: string[] = [],
    at = `${picked} picked`,
    gap = b.x - a.x - a.w;
  for (const [l, sides, round] of [
    [a, [0, 2, 3], "7px 0px 0px 7px"],
    [b, [0, 1, 2], "0px 7px 7px 0px"],
  ] as const) {
    const on = l.name === picked,
      me = `${at}, ${l.name}`;
    saw.push(
      `${me} ${l.font} ${l.color} on ${l.ground}, corners ${l.round}, line ${l.edge.join("/")}, ${l.w.toFixed(1)} x ${l.h.toFixed(1)}`,
    );
    bad.push(
      ...not(`${me}, font`, l.font, "10.5px 600"),
      ...not(`${me}, colour`, l.color, on ? WHITE : GREY),
      ...not(`${me}, ground`, l.ground, on ? NAVY : WHITE),
      ...not(`${me}, pressed`, l.pressed, String(on)),
    );
    for (const s of sides)
      bad.push(...not(`${me}, line ${["on top", "right", "below", "left"][s]}`, l.edge[s], on ? NAVY : LINE));
    if (l.round !== round && !(l.upRound === "7px" && ["0px", round].includes(l.round)))
      bad.push(`${me}, corners: ${l.round}, not ${round}`);
  }
  if (gap < -1.1 || gap > 0.1) bad.push(`${at}: Layout and Settings aren't joined, ${gap.toFixed(1)} px between them`);
  if (Math.abs(a.h - b.h) > 0.1 || Math.abs(a.y - b.y) > 0.1)
    bad.push(`${at}: not equally high, ${a.h} at ${a.y} and ${b.h} at ${b.y}`);
  if (Math.abs(t.y + t.h / 2 - b.y - b.h / 2) > 4) bad.push(`${at}: Theme › isn't in the same row, ${t.y} and ${b.y}`);
  else if (t.x - b.x - b.w < 4)
    bad.push(`${at}: Theme › follows ${(t.x - b.x - b.w).toFixed(1)} px behind Settings, not 4 or more`);
  return { bad, size: `${(b.x + b.w - a.x).toFixed(1)} x ${a.h.toFixed(1)}` };
}

/* ---------- opening ---------- */
const row = (p: Tab, id: string) => p.locator(`[data-outline-qid="${id}"] > [data-outline-row]`).filter({ visible: true });
/** The label when of the Text: one, drawn, found by its word in the Text's own line of Layers. */
function world(s: Stage) {
  const get = (sql: string) => s.db.prepare(sql).get() as Obj,
    id = String(get("SELECT public_id FROM leadgen_sections WHERE section_name='Walk 13 height'").public_id);
  const quote = String(get("SELECT public_id FROM leadgen_quotes WHERE id=16").public_id),
    funnel = String(get("SELECT public_id FROM leadgen_funnels WHERE quote_id=16 ORDER BY id").public_id);
  const store = (red: string) =>
    s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(parts(red)), id);
  return {
    async section(width: number, red = "Only red") {
      store(red);
      const p = await openAt(s, editSection(id, quote), width, TOP);
      await p.locator("[data-outline-qid=t_words2]").first().waitFor({ state: "attached" });
      waits(p);
      await p
        .locator("[data-studio-usage]")
        .filter({ hasText: /Used in 1 funnel/i })
        .first()
        .waitFor({ state: "attached" });
      await settle(p);
      return p;
    },
    async templates(width: number) {
      const p = await openAt(
        s,
        `${EDITOR}/admin/leadgen/quotes/${quote}/edit?funnel=${funnel}`,
        width,
        tabOver("templates"),
        async (p) => waits(p),
      );
      waits(p);
      await openPlace(p, "templates", { timeout: 15000 });
      await p.locator("[data-template-view]").filter({ visible: true }).first().waitFor();
      await settle(p);
      return p;
    },
  };
}
async function layers(p: Tab) {
  if (!(await row(p, "t_words2").count())) await (await byName(p, "Layers")).click();
  await row(p, "t_words2").waitFor();
  await settle(p);
}
/** Marks the open menu around something in it: the box that floats. */
const mark = (inside: Locator) =>
  inside.evaluate((e: any) => {
    let p = e.parentElement;
    while (
      p.parentElement !== e.ownerDocument.body &&
      !p.matches(".builder-pop") &&
      !/absolute|fixed/.test((globalThis as any).getComputedStyle(p).position)
    )
      p = p.parentElement;
    p.setAttribute("data-t263", "menu");
  });
async function topMenu(p: Tab) {
  await (await byName(p.locator(TOP), "⋯")).click();
  const it = p.locator("#lg-section-archive");
  await it.filter({ visible: true }).waitFor();
  await settle(p);
  await mark(it);
}
async function rowMenu(p: Tab, id: string) {
  await layers(p);
  await row(p, id).click();
  await settle(p);
  await layers(p);
  const box = p.locator(TOOLS).filter({ has: p.locator('[data-outline-act="delete"]') });
  await box.locator(":scope > summary").click();
  const it = box.locator('[data-outline-act="delete"]');
  await it.filter({ visible: true }).waitFor();
  await settle(p);
  await mark(it);
}
hand("T263.1", "Section labels and menus", async (width, step) => {
  const s = await openStage({ runtimeAssets: true });
  try {
    const w = world(s),
      p = await w.section(width);
    await step("Section and Layers", "Open Layers and the section menu to read both labels", async (r, check) => {
      await layers(p);
      const when = visible(p, '[data-outline-qid="t_words1"] [data-outline-badge]').filter({ hasText: /^\s*when\b/ });
      await when.waitFor();
      const heights = await Promise.all(
        ["t_words1", "t_words2"].map(
          async (id) => (await p.locator('[data-outline-qid="' + id + '"]').boundingBox())!.height,
        ),
      );
      const bad = await labelSays(when, "when");
      r.panel = { heights, when: await look(when), menu: [] };
      if (width === 390) await topMenu(p);
      const used = await byName(p.locator(TOP), "Used in 1 funnel");
      r.panel.used = await look(used);
      bad.push(...(await labelSays(used, "usage")));
      if (width === 1280) await topMenu(p);
      bad.push(...(await menuSays(p, "Archive", r.panel.menu)));
      check(heights.every((h) => Math.abs(h - 23) <= 0.5) && !bad.length, bad.join(", ") || "uneven Layers rows");
    });
    await step("Text layer menu", "Select For all and open its menu", async (r, check) => {
      await p.reload();
      await rowMenu(p, "t_words2");
      r.panel = [];
      const bad = await menuSays(p, "Delete", r.panel);
      check(!bad.length, bad.join(", "));
    });
    await step("Look and Templates", "Open Templates, switch to Settings and back to Layout", async (r, check) => {
      const q = await w.templates(width);
      r.panel = [];
      let initial = "";
      for (const picked of ["Layout", "Settings", "Layout"] as const) {
        if (initial) await (await viewOf(q, picked)).click();
        await settle(q);
        const { bad, size } = await barSays(q, picked, r.panel);
        initial ||= size;
        check(!bad.length && size === initial, bad.join(", ") || "bar size changed");
      }
    });
  } finally {
    await s.close();
    s.db.close();
  }
});

const topSave = (p: Page) => visible(p, "[data-insp-host-save]").first();
hand("T271.1", "Top Save and reply", async (width, step) => {
  for (const trial of ["invalid", "refused", "overlap"] as const) {
    const press = {
      invalid: "Type Here, clear Partner key, Save then enter result.c and Save",
      refused: "Type Here and result.b, Save, stay after refusal and retry Save",
      overlap: "Type Here, Save a new version and press Save on top while pending",
    }[trial];
    await step("What it sends and Reading the reply", press, async (r, check) =>
      inWorld(width, async (w, h) => {
        const p = h.p,
          ask = reply.questions(p),
          last = reply.lastOf(w);
        waits(p);
        const wr = await reply.wire(
          p,
          trial === "overlap"
            ? { hold: ["version"] }
            : trial === "refused"
              ? { refuse: { status: 400, error: "Validation failed" } }
              : {},
        );
        const sent = () => wr.of("version").map((x) => x.status);
        const key = trial === "invalid" ? "result.c" : trial === "refused" ? "result.b" : "result.a";
        await reply.typed(h, "Here", trial === "invalid" ? "" : trial === "refused" ? key : null);
        r.panel = {};
        if (trial === "overlap") {
          try {
            await pressAt(p, wr.story);
            await poll(async () => wr.held("version"), "version did not wait");
            if (await topSave(p).isEnabled()) {
              await topSave(p).click();
              await poll(async () => wr.of("offer")[0]?.status, "offer did not answer");
            }
          } finally {
            wr.letGo();
          }
        } else {
          await topSave(p).click();
          if (trial === "invalid") {
            await poll(async () => (await sentences(p)).top.length, "no explanation at Save");
            await reply.openReply(p);
            r.panel.warning = await sentences(p);
            check(
              r.panel.warning.top.length === 1 && r.panel.warning.reply.length === 1 && !sent().length,
              "empty key refusal or unexpected POST",
            );
          } else {
            await poll(async () => sent()[0] === 400, "missing version refusal");
            await p.reload().catch(() => {});
            check(String(ask.seen) === "beforeunload", "reload did not ask once");
          }
          r.panel.before = await reply.boxes(h);
          r.store = reply.newer(w, last);
          r.save = sent();
          check(
            !r.store.length && r.panel.before[0] === "Here" && r.panel.before[1] === (trial === "invalid" ? "" : key),
            "refused draft lost",
          );
          if (trial === "invalid") await reply.typed(h, null, key);
          await topSave(p).click();
        }
        await poll(async () => sent().includes(201), "no successful version answer");
        if (trial === "overlap")
          await poll(
            async () =>
              wr.loads() > 0 ||
              !(await topSave(p)
                .isEnabled()
                .catch(() => true)),
            "version still pending",
          );
        if (trial === "overlap" && !wr.loads()) await h.reload();
        else await poll(async () => wr.loads() > 0, "no automatic reload");
        r.panel.after = await reply.boxes(h);
        r.panel.questions = ask.seen;
        r.save = sent();
        r.store = reply.newer(w, last);
        check(
          String(r.save) === (trial === "refused" ? "400,201" : "201") &&
            r.store.length === 1 &&
            r.store[0].used &&
            r.store[0].zip === "Here" &&
            r.store[0].key === key &&
            String(r.panel.after) === "Here," + key &&
            ask.seen.length === Number(trial === "refused"),
          "one active saved version with both edits",
        );
      }),
    );
  }
});

const sampleCards = {
  matches: [
    { cpc: 4.5, name: "One", url: "https://a.co" },
    { cpc: 3, name: "Two", url: "https://b.co" },
  ],
};
const GO = "https://x.co/go";
const priceChoice = (p: Page, name: string) =>
  visible(p, "label,button,[role=radio]")
    .filter({ hasText: new RegExp("^\\s*" + name + "\\s*$") })
    .first();
hand("T281.1", "Reply chips and text", async (width, step) => {
  // Each trial starts before the offer is first loaded. Subsequent versions belong to the editor.
  for (const trial of ["pieces", "fixed", "cards", "comma"] as const) {
    const w = await openWorld();
    try {
      const fields: Row = { provider_id: "name", bid: "cpc", headline: "Acme" };
      if (trial !== "comma") fields.click_url = GO;
      w.kit.database
        .prepare("UPDATE leadgen_offer_payload_schemas SET carrier_parse_json=?,sample_response_json=? WHERE id=?")
        .run(JSON.stringify({ carriers_path: "matches", fields }), JSON.stringify(sampleCards), w.stored().inUse);
      w.kit.database
        .prepare("UPDATE leadgen_offers SET bid_source='static', static_bid_value=9 WHERE public_id=?")
        .run(w.id);
      const h = await w.here(width),
        p = h.p,
        wr = await reply.wire(p);
      waits(p);
      reply.questions(p).answer = "accept";
      const choose = async (name: string) => {
        await visible(p, '[data-insp-tab-btn="Partner"]').click();
        await priceChoice(p, name).click();
        await openAll(p);
      };
      const link = visible(p, '[data-parse-field="click_url"] [data-parse-input]');
      const chip = async () => {
        await link.click();
        await visible(p, '[data-parse-chip="matches.0.url"]').first().click();
      };
      const store = async (r: Reading, check: Check, top: boolean, want: string | string[], visitor: string[]) => {
        const before = readings(w).length,
          n = wr.of("version").length,
          loads = wr.loads();
        const draft = await link.inputValue();
        await (top ? topSave(p) : visible(p, "#lg-parse-save")).click();
        await poll(async () => wr.of("version")[n]?.status, "missing reading response");
        r.save = wr
          .of("version")
          .slice(n)
          .map((x) => x.status);
        const versions = readings(w),
          v = versions.at(-1)!,
          reading = v.reading as Row;
        const mode = (w.kit.database.prepare("SELECT bid_source bid FROM leadgen_offers WHERE public_id=?").get(w.id) as Row)
          .bid;
        r.store = { bid: mode, active: v.used, link: reading.fields.click_url };
        const parsed =
          mode === "response"
            ? parseProviderResponse(reading, sampleCards)
            : parseStaticBidProviderResponse(reading, sampleCards, {
                carrier_key: "k",
                carrier_key_source: "slug",
                bid: 9,
              } as never);
        r.visitor = { parserLinks: parsed.carriers.map((x) => x.click_url) };
        if (top) await poll(async () => wr.loads() > loads, "top Save did not reload");
        else await h.reload();
        await openAll(p);
        r.panel = { draft, afterReload: await link.inputValue() };
        check(
          String(r.save) === "201" &&
            versions.length === before + 1 &&
            v.used &&
            JSON.stringify(r.store.link) === JSON.stringify(want) &&
            String(r.visitor.parserLinks) === String(visitor) &&
            r.panel.afterReload === (Array.isArray(want) ? want.join(", ") : want),
          "pieces, active version or parsed links",
        );
      };
      const press = {
        pieces: "Choose Asks partner, append URL chip, Save the reading, reload and edit the text",
        fixed: "Choose Asks partner, append URL chip, switch to Fixed, sends lead and Save",
        cards: "Press URL chip then choose Asks partner and Save on top",
        comma: "Type a link containing a comma and Save the reading",
      }[trial];
      await step("Reading the reply", press, async (r, check) => {
        await openAll(p);
        if (trial === "comma") {
          const url = GO + "?a=1,2";
          await link.fill(url);
          await link.blur();
          await store(r, check, false, url, [url]);
          return;
        }
        if (trial !== "cards") await choose("Asks partner");
        await chip();
        if (trial === "cards") {
          await choose("Asks partner");
          await store(
            r,
            check,
            true,
            ["url", GO],
            sampleCards.matches.map((x) => x.url),
          );
        } else {
          if (trial === "fixed") {
            await choose("Fixed, sends lead");
            await h.type("Here");
            await openAll(p);
          }
          await store(r, check, trial === "fixed", [GO, "url"], [GO]);
          if (trial === "pieces") {
            const edited: Reading = { save: null, panel: null, store: null, canvas: null, visitor: null };
            await link.fill(GO + "2, url");
            await link.blur();
            await store(edited, check, false, [GO + "2", "url"], [GO + "2"]);
            for (const k of ["save", "panel", "store", "visitor"] as const) r[k] = [r[k], edited[k]];
          }
        }
      });
    } finally {
      await w.close();
    }
  }
});

hand("T288.1", "Partner settings", async (width, step) => {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
  try {
    const { p, id } = await partner.open(s, width);
    waits(p);
    const stored = () => s.send("GET", "/offers/" + id);
    const summary = (o: Row) => ({
      bid: o.bid_source,
      send: o.calls_provider_api,
      default: o.placements.filter((x: Row) => x.is_default).map((x: Row) => x.placement_id),
    });
    const before = await stored();
    await step("Partner tab", "Open the saved lead offer on Partner", async (r, check) => {
      const v = await partner.read(p);
      r.panel = {
        names: v.groups.map((g) => g.name.text),
        measures: v.groups.map((g) => [g.name.size, g.bar?.w ?? g.boxes[0]?.w, g.bar?.h]),
        prices: v.groups.find((g) => g.name.text === "Price")?.choices.map((c) => [c.text, c.title, c.bg]),
        placements: v.groups.at(-1)?.boxes.map((b) => b.value || b.hold),
      };
      r.store = summary(before);
      const bad = [...partner.row1(v), ...partner.row2(v)];
      check(!bad.length, bad.join(", "));
    });
    await step(
      "Partner price and placements",
      "Pick Fixed, sends lead and feed-2 Default, Save and reload",
      async (r, check) => {
        const mine = () => p.sent.filter((w) => w.method === "PATCH" && w.path === "/api/admin/leadgen/offers/" + id);
        await priceChoice(p, "Fixed, sends lead").click();
        const placements = async () => (await partner.read(p)).groups.find((g) => g.name.text === "Placements")!;
        const at = (await placements()).boxes.filter((_, i) => i % 2 === 0).findIndex((x) => x.value === "feed-2");
        if (at < 0) throw Error("feed-2 placement missing");
        await visible(p, "label,button,[role=radio]")
          .filter({ hasText: /^\s*Default\s*$/ })
          .nth(at)
          .click();
        const loaded = p.waitForEvent("load", { timeout: 15000 }).then(
          () => true,
          () => false,
        );
        await topSave(p).click();
        await poll(async () => mine().some((w) => w.status), "no offer answer");
        await Promise.race([
          loaded,
          p
            .getByText("Saved.", { exact: true })
            .first()
            .waitFor()
            .catch(() => {}),
        ]);
        r.save = mine().map((w) => w.status);
        const after = await stored();
        r.store = summary(after);
        await p.reload();
        await partner.show(p);
        const list = await placements();
        r.panel = {
          placements: list.boxes.map((x) => x.value),
          defaults: list.choices.filter((x) => x.text === "Default").map((x) => x.bg),
          price: (await partner.read(p)).groups
            .find((g) => g.name.text === "Price")
            ?.choices.filter((x) => x.bg === NAVY)
            .map((x) => x.text),
        };
        const rest = (o: Row) => {
          const {
            updated_at,
            bid_source,
            calls_provider_api,
            send_only_json,
            send_only,
            placements,
            default_placement_id,
            ...other
          } = o;
          return JSON.stringify([
            other,
            placements.map(({ updated_at, is_default, ...x }: Row) => JSON.stringify(x)).sort(),
          ]);
        };
        check(
          String(r.save) === "200" &&
            r.store.bid === "static" &&
            !!r.store.send &&
            String(r.store.default) === "feed-2" &&
            r.panel.placements[0] === "feed-2" &&
            r.panel.defaults[0] === "rgb(234, 240, 246)" &&
            r.panel.defaults[1] === WHITE &&
            String(r.panel.price) === "Fixed, sends lead" &&
            rest(before) === rest(after),
          "one save with just the two picks",
        );
      },
    );
  } finally {
    await s.close();
    s.db.close();
  }
});

hand("T299.1", "Click link values", async (width, step) => {
  const start = {
    calls_provider_api: 0,
    bid_source: "static",
    static_bid_value: 12.5,
    static_bid_currency: "USD",
    static_order: 1,
    status: "active",
    clickout_meta_event_name: "Lead",
    banner_url_template: LINK,
    static_fallback_banner_url: BACKUP,
  };
  for (const [trial, press] of [
    ["cursor", "Pick UTM source after the domain, type X and Save"],
    ["selection", "Select click ID, pick Facebook click ID and Save"],
    ["repair", "Clear link, pick Click ID, Save, restore link, add Sub ID 1 and Save"],
    ["campaign", "Pick UTM campaign, choose Fixed, sends lead on Partner and Save"],
  ] as const)
    await step("Card click link", press, async (r, check) =>
      desk.atDesk(width, start, async (d) => {
        const p = d.p,
          o = { page: p },
          link = BOX(o),
          backup = backupBox(o);
        waits(p);
        const read = () => {
          const a = desk.offer(d.w);
          return {
            link: a.banner_url_template,
            backup: a.static_fallback_banner_url,
            calls: a.calls_provider_api,
            bid: a.bid_source,
          };
        };
        const card = async () => {
          await button(p, "Card").click();
          await link.waitFor();
          await poll(async () => await link.inputValue(), "empty saved link");
        };
        await card();
        const pick = async (name: string) => {
          await visible(p, 'button[aria-controls="lg-link-visit-values"]').first().click();
          await button(visible(p, "#lg-link-visit-values"), name).click();
          await settle(p);
          const v = await link.evaluate((e: any) => ({
            text: e.value,
            at: e.selectionStart,
            end: e.selectionEnd,
            focused: e === e.ownerDocument.activeElement,
          }));
          check(
            v.focused &&
              v.at === v.end &&
              !(await visible(p, "#lg-link-visit-values").count()) &&
              (await topSave(p).isEnabled()),
            "cursor, list or Save after pick",
          );
          return v;
        };
        let want = LINK;
        const saveLink = async (refusal = false) => {
          const n = d.log.length,
            loads = d.loads();
          await topSave(p).click();
          await poll(async () => {
            if (refusal)
              return (await visible(p, "[role=alert],.form-error,[data-insp-host-status]").allInnerTexts()).some((t) =>
                /not saved|could not|must|https|invalid|link|error/i.test(t),
              );
            return (
              d.log.slice(n).some((x) => x.done) &&
              (d.loads() > loads ||
                (await p.getByText("Saved.", { exact: true }).first().isVisible()) ||
                d.log.slice(n).some((x) => x.status >= 400))
            );
          }, "no settled link Save");
          await p.waitForLoadState("load");
          return d.log.slice(n).map((x) => (x.path.endsWith("/" + d.w.id) ? "offer" : x.path) + " " + x.status);
        };
        r.panel = {};
        if (trial === "cursor") {
          const at = LINK.indexOf("c?cid");
          await link.click();
          await link.press("ControlOrMeta+Home");
          for (let i = 0; i < at; i++) await link.press("ArrowRight");
          r.panel.pick = await pick("UTM source");
          await p.keyboard.type("X");
          want = LINK.slice(0, at) + "{utm_source}X" + LINK.slice(at);
          check(r.panel.pick.at === at + "{utm_source}".length, "UTM insertion point");
        } else if (trial === "selection") {
          await link.click();
          await link.press("ControlOrMeta+End");
          for (const _ of "{click_id}") await link.press("Shift+ArrowLeft");
          r.panel.pick = await pick("Facebook click ID");
          want = LINK.replace("{click_id}", "{fbclid}");
        } else if (trial === "repair") {
          await link.fill("");
          await pick("Click ID");
          r.panel.refused = await saveLink(true);
          r.panel.warning = await visible(p, "[role=alert],[data-insp-host-status],.form-error").allInnerTexts();
          r.panel.kept = await link.inputValue();
          r.panel.old = read();
          check(
            r.panel.kept === "{click_id}" &&
              r.panel.old.link === LINK &&
              (await topSave(p).isEnabled()) &&
              !!r.panel.warning.join("").trim() &&
              !r.panel.refused.some((x: string) => / 2\d\d$/.test(x)),
            "invalid link not refused",
          );
          await link.fill(LINK);
          await link.press("ControlOrMeta+End");
          r.panel.pick = await pick("Sub ID 1");
          want += "{sub1}";
        } else {
          r.panel.pick = await pick("UTM campaign");
          want += "{utm_campaign}";
          await button(p, "Partner").click();
          await priceChoice(p, "Fixed, sends lead").click();
        }
        r.save = await saveLink();
        r.store = read();
        await d.go();
        await card();
        r.panel.reloaded = [await link.inputValue(), await backup.inputValue()];
        check(
          String(r.save) === "offer 200" &&
            r.store.link === want &&
            r.store.backup === BACKUP &&
            r.panel.reloaded[0] === want &&
            r.panel.reloaded[1] === BACKUP &&
            (trial !== "campaign" || (r.store.calls === 1 && r.store.bid === "static")),
          "one saved link and unchanged backup",
        );
      }),
    );
});

async function priceSave(p: Page, words: string) {
  await offer.saveButton(p).click();
  await poll(async () => {
    const v = await standing(p);
    return !v.saving && v.says.includes(words);
  }, "Save did not show " + words);
  const v = await standing(p);
  return { message: v.says, enabled: v.on, dot: v.dot, price: await retry.priceA(p) };
}
hand("T344.1", "Corrected price retry", async (width, step) => {
  const prepare = async (w: retry.Wire, r: Reading, check: Check) => {
    const { page: p, two } = w;
    waits(p);
    await retry.setPriceA(p, "19.99");
    two.loseNext();
    const lost = await priceSave(p, LOST);
    r.panel = { lost };
    r.save = [lost.message];
    r.store = [await snapshot(two.shop)];
    check(lost.enabled && lost.price === "19.99" && r.store[0].products[0][2] === 1999, "lost save or typed price");
    await retry.setPriceA(p, "18.99");
    w.refuseNext();
    const refused = await priceSave(p, retry.REFUSED);
    r.save.push(refused.message);
    r.panel.refused = refused;
    r.store.push(await snapshot(two.shop));
    check(
      w.sent.length === 2 &&
        w.sent[0]!.body === w.sent[1]!.body &&
        w.sent[0]!.match === w.sent[1]!.match &&
        refused.enabled &&
        refused.price === "18.99" &&
        r.store[1].products[0][2] === 1999,
      "unchanged repeat and editable third price",
    );
  };
  const w = await retry.openWire(width);
  try {
    await step("Plan A regular price", "Save 19.99 with lost answer, type 18.99 and retry into refusal", (r, check) =>
      prepare(w, r, check),
    );
    await step("Plan A regular price", "Press Save again and reload Plans", async (r, check) => {
      const v = await priceSave(w.page, SAVED);
      r.save = v.message;
      r.store = await snapshot(w.two.shop);
      await w.two.reload();
      r.panel = { dot: v.dot, price: await retry.priceA(w.page) };
      check(!v.dot && r.panel.price === "18.99" && r.store.products[0][2] === 1899, "third price did not persist");
    });
  } finally {
    await w.two.close();
  }
  await step(
    "Plans in two windows",
    "Repeat lost Save and refusal, save There in second window then retry first",
    async (r, check) => {
      const other = await retry.openWire(width);
      try {
        await prepare(other, r, check);
        const p = (await other.two.shop.offerEditor("stripe")).page;
        waits(p);
        await offer.field(p, "Offer name").fill("There");
        r.save.push((await priceSave(p, SAVED)).message);
        const conflict = await priceSave(other.page, conflictLine);
        r.save.push(conflict.message);
        r.panel.conflict = conflict;
        const stored = await snapshot(other.two.shop);
        r.store.push(stored);
        check(
          stored.name === "There" && stored.products[0][2] === 1999 && conflict.price === "18.99",
          "second window overwritten or draft lost",
        );
      } finally {
        await other.two.close();
      }
    },
  );
});

const progressCanvas = (w: frame.World, on: boolean) =>
  stable(
    () => labels.steps(w.page),
    (v) => v.bars.length > 1 && v.names.length > 0 === on,
  );
async function progressVisitor(w: frame.World, width: Width) {
  const result: Record<string, labels.Steps> = {};
  for (const name of Object.keys(w.ids)) {
    const v = await frame.visitor(w, width, name);
    try {
      result[name] = await stable(
        () => labels.steps(v.page),
        (a) => a.bars.length > 1,
      );
    } finally {
      await v.page.close();
    }
  }
  return result;
}
hand("T344.2", "Named step labels", async (width, step) =>
  frame.inWorld(width, {}, async (w, p) => {
    waits(p);
    const change = async (r: Reading, check: Check, on: boolean, centred = false) => {
      const toggle = await labels.look(w);
      const before = await progressCanvas(w, !on),
        visitors = await progressVisitor(w, width);
      r.panel = { before: toggle.on };
      r.canvas = { before };
      r.visitor = { before: labels.namesOf(visitors) };
      check(toggle.on === Number(!on), "initial Show label position");
      const target = visible(p, '[data-insp-control$="/show-step-names"]');
      await target.locator("label.lg-insp-toggle").click();
      r.canvas.immediate = await progressCanvas(w, on);
      const from = w.answers.length;
      await frame.save(w);
      await poll(async () => !w.busy && w.answers.length > from, "no answer to progress Save");
      r.save = w.answers.slice(from).map((a) => a.status);
      r.store = w.row().frame.progress;
      r.panel.reloaded = (await labels.again(w)).on;
      r.canvas.reloaded = await progressCanvas(w, on);
      const after = await progressVisitor(w, width);
      r.visitor.after = after;
      check(
        r.store.show_step_names === on && r.panel.reloaded === Number(on) && r.save.every((n: number) => n < 300),
        "stored progress switch",
      );
      const both = "Start,Finish";
      for (const [key, v] of Object.entries(after)) {
        const old = visitors[key]!,
          names = centred ? (key === "Welcome" ? "Start" : "Finish") : both;
        check(
          String(old.names) === (on ? "" : names) &&
            String(v.names) === (on ? names : "") &&
            String(v.bars) === String(old.bars) &&
            String(v.told) === String(old.told) &&
            (!centred || v.high <= old.barHigh + 1),
          key + " labels, bars or blank space",
        );
      }
      check(
        String(before.names) === (on ? "" : centred ? "Start" : both) &&
          String(r.canvas.immediate.names) === (on ? both : "") &&
          String(r.canvas.reloaded.names) === (on ? both : ""),
        "canvas step names",
      );
    };
    await step("Progress look", "Read saved Named steps, switch Show label off, Save and reload", (r, c) =>
      change(r, c, false),
    );
    await step("Progress look", "Turn Show label on again, Save and reload", (r, c) => change(r, c, true));
    await step("Progress step look", "Pick One centred, Save, then hide its label and Save again", async (r, check) => {
      await frame.go(w, "Layout Progress");
      await frame.openTab(p, "Style");
      const fold = visible(p, "summary")
        .filter({ hasText: /^\s*Step look/ })
        .first();
      if ((await fold.locator("..").getAttribute("open")) === null) await fold.click();
      await visible(p, '[data-insp-control="theme-progress/style/step-look"] [data-insp-option="Segments"]').click();
      if ((await fold.locator("..").getAttribute("open")) === null) await fold.click();
      await visible(p, '[data-insp-control="theme-progress/style/step-labels"] [data-insp-option="One centred"]').click();
      const from = w.answers.length;
      await frame.save(w);
      await poll(async () => !w.busy && w.answers.length > from, "missing centred step answer");
      await labels.again(w);
      await change(r, check, false, true);
    });
  }),
);

hand("T344.4", "Refused field focus", async (width, step) => {
  for (const [name, key, value] of [
    ["Headline", section.TITLE, "Corrected title"],
    ["Activity", section.ACTIVITY, "Insurance"],
    ["Vertical", section.VERTICAL, "travel"],
  ] as const) {
    await step(
      name === "Headline" ? "Title part" : "Screen settings",
      "Clear " +
        name +
        ", Save" +
        (name === "Headline" ? " with lost answer then retry" : "") +
        ", correct focused box and Save",
      async (r, check) => {
        const s = await section.openSection(width),
          p = s.page;
        waits(p);
        try {
          const title = key === section.TITLE;
          const save = async (words: string) => {
            const start = s.ui.requests.length;
            await p.locator("#lg-section-save").click();
            await poll(
              async () => visible(p, "body").getByText(words, { exact: false }).filter({ visible: true }).count(),
              "Save did not show " + words,
            );
            await settle(p);
            return {
              status: s.ui.requests
                .slice(start)
                .filter((x) => x.method === "PATCH" && x.path === "/api/admin/leadgen/sections/" + s.id)
                .map((x) => x.status),
              said: words,
            };
          };
          const show = async () => {
            if (title) await section.pick(p, "Title");
            else await section.toScreenSettings(p);
          };
          const field = section.control(p, key);
          await show();
          r.save = [];
          r.panel = {};
          if (title) {
            await section.type(p, field, "");
            await s.lose();
            const lost = await save(section.LOST);
            r.save.push(lost);
            r.panel.lost = await section.cursor(p);
            check(
              lost.said && !r.panel.lost.field && (await field.inputValue()) === "",
              "lost answer moved cursor or changed title",
            );
          } else await field.selectOption("");
          const refused = await save(section.REFUSED);
          r.save.push(refused);
          const at = await section.cursor(p);
          r.panel.focus = at;
          r.panel.warning = await p.locator(":focus").evaluate((e) => {
            const document = e.ownerDocument,
              innerHeight = document.defaultView.innerHeight;
            const line = document.getElementById(e.getAttribute("aria-errormessage") || ""),
              b = line?.getBoundingClientRect();
            return {
              marked: e.getAttribute("aria-invalid"),
              words: line?.textContent,
              visible: b && b.top >= 0 && b.bottom <= innerHeight,
            };
          });
          r.store = { refused: await s.stored() };
          check(
            String(refused.status) === "400" &&
              refused.said &&
              at.field &&
              !at.why &&
              !at.value &&
              at.at.toLowerCase().includes(name.toLowerCase()) &&
              r.panel.warning.visible &&
              r.panel.warning.marked === "true" &&
              JSON.stringify(r.store.refused) === JSON.stringify(section.START),
            "refusal focus, mark or stored values",
          );
          if (title) await p.keyboard.type(value);
          else {
            await p.locator(":focus").selectOption(value);
            if (key === section.ACTIVITY)
              await visible(p, "#lg-section-vertical")
                .or(section.control(p, section.VERTICAL))
                .first()
                .selectOption("travel");
          }
          const saved = await save(section.SAVED);
          r.save.push(saved);
          r.store.corrected = await s.stored();
          await s.open();
          await show();
          r.panel.afterReload = await field.inputValue();
          check(
            saved.said &&
              String(saved.status) === "200" &&
              r.panel.afterReload === value &&
              r.store.corrected[title ? "headline_text" : name.toLowerCase()] === value &&
              (key !== section.ACTIVITY || (await section.control(p, section.VERTICAL).inputValue()) === "travel"),
            "corrected value after reload",
          );
        } finally {
          await s.close();
          vi.unstubAllGlobals();
        }
      },
    );
  }
});
