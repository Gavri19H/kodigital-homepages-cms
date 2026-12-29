import { layoutElement } from "./helpers/funnel-layout-element";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, describe, expect, it } from "vitest";
import { saveLooks } from "../src/public/leadgen/look/save";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { API, type Sent } from "./helpers/t39-stage";
import {
  WIDTHS, canvas, closePreview, editor, eyes, EDITOR, go, go_on, openPart, openStage, play, preview,
  stored, tab, tapNext, text, unfold, visitor,
  type Frame, type Obj, type Page, type Stage, type Tab,
} from "./helpers/t41-stage";

// Each sequence uses one window. Cache actions, not judgements, so a single row can
// also run by name, and one bad measurement doesn't suppress subsequent rows.
function once<T>(run: () => Promise<T>) {
  let result: Promise<T> | undefined;
  return () => result ??= run();
}

function room(walk: boolean) {
  let stage: Stage;
  afterAll(async () => {
    if (stage) {
      await stage.close();
      stage.db.close();
    }
  }, 20_000);
  return once(async () => stage = await openStage({
    seedOffers: walk, usVisitor: true, ordinaryBrowser: true, runtimeAssets: true,
  }));
}

const control = (p: Page, id: string) => eyes(p, `[data-insp-control="${id}"]`);

async function shown(p: Page, id: string) {
  await unfold(p, id);
  return control(p, id).evaluate((row: any) =>
    [...row.querySelectorAll('[aria-pressed="true"],option:checked,input:checked')]
      .filter(el => (el.tagName === "OPTION" ? el.closest("select") : el)?.checkVisibility())
      .map(el =>
      el.getAttribute("data-insp-option") ?? el.labels?.[0]?.textContent.trim() ?? el.textContent.trim()).join(","));
}

async function choose(p: Page, id: string, name: string) {
  await unfold(p, id);
  const box = control(p, id), list = box.locator("select:visible");
  if (await list.count()) await list.first().selectOption({ label: name });
  else await box.locator(`[data-insp-option="${name}"]:visible`).or(box.getByRole("button", { name, exact: true })).first().click();
  await p.waitForTimeout(200);
}

// Only writes to the actual record count. The stage records arrivals before
// dispatching the router. For a slow save, hold only the first completed reply.
function writes(s: Stage, p: Tab, method: string, path: string) {
  const matches = (m: string, url: string) => m === method && url.split("?")[0] === API + path;
  const count = () => p.sent.filter(r => matches(r.method, r.path)).length;
  async function save(press: () => Promise<void>, slow = false, again?: () => Promise<void>) {
    const before = count();
    let held: Sent | undefined, waiting = false;
    if (slow) s.hook.beforeReply = async r => {
      if (held || !matches(r.method, r.path)) return;
      held = r;
      waiting = true;
      await delay(3000);
      waiting = false;
    };
    const reply = p.waitForResponse(r => matches(r.request().method(), new URL(r.url()).pathname));
    void reply.catch(() => {});
    try {
      await press();
      if (again) {
        await expect.poll(() => waiting, { timeout: 5000 }).toBe(true);
        await again();
        expect(waiting, "second attempt was during the hold").toBe(true);
      }
      const res = await reply;
      expect(res.ok(), `${method} ${path} returned ${res.status()}`).toBe(true);
      if (slow) expect(held).toBeDefined();
      // Include any follow-up saves and allow the editor to finish its reload.
      await p.waitForTimeout(1200);
      await p.waitForLoadState("load");
      return count() - before;
    } finally {
      delete s.hook.beforeReply;
    }
  }
  return { count, save };
}

// Playwright's locator.click would wait for a disabled Save to become enabled again.
async function tryAgain(p: Page, selector: string) {
  const save = p.locator(selector);
  if (await save.isDisabled()) return;
  const rect = await save.boundingBox();
  if (!rect) throw new Error("Save disappeared before the second attempt");
  await p.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
}

async function settled<T>(doc: Page | Frame, read: () => Promise<T>) {
  let last = "", result!: T;
  await expect.poll(async () => {
    try {
      const moving = await doc.evaluate(async () => {
        const d = (globalThis as any).document;
        await d.fonts.ready;
        return d.getAnimations().some((a: any) =>
          a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming().endTime));
      });
      if (moving) { last = ""; return false; }
      result = await read();
      const key = JSON.stringify(result);
      if (key === last) return true;
      last = key;
      return false;
    } catch (e) {
      last = "";
      if (!/execution context was destroyed|frame was detached/i.test(String(e))) throw e;
      return false;
    }
  }, { interval: 350, timeout: 10_000 }).toBe(true);
  return result;
}

const heading = "Military Walking Plan";
async function headline(p: Page) {
  await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
  const slot = p.locator(".lg-frame-slot--bare:visible").filter({ hasText: heading }).first();
  const title = slot.getByText(heading, { exact: true }).filter({ visible: true }).first();
  await title.waitFor();
  const reading = await settled(p, () => title.evaluate((el: any) => {
    const w = globalThis as any, d = el.ownerDocument, walker = d.createTreeWalker(el, 4);
    const lines: string[][] = [];
    let top: number | undefined;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const match of node.data.matchAll(/\S+/g)) {
        const range = d.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const rect = range.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        if (top === undefined || Math.abs(rect.top - top) > 1) lines.push([]);
        lines.at(-1)!.push(match[0]);
        top = rect.top;
      }
    }
    let outer = el.closest(".lg-frame-slot--bare");
    while (outer.parentElement?.closest(".lg-frame-slot--bare")) outer = outer.parentElement.closest(".lg-frame-slot--bare");
    const style = w.getComputedStyle(outer);
    return { width: w.innerWidth, font: w.getComputedStyle(el).font, zoom: w.visualViewport.scale,
      left: style.paddingLeft, right: style.paddingRight, lines: lines.map(line => line.join(" ")) };
  }));
  console.log("Walk-fit", reading);
  return reading;
}

const thickness = "theme-progress/look/thickness";
const progressStyle = "theme-progress/style/style";

function walkFit() {
  const stage = room(true);
  const start = once(async () => {
    const s = await stage(), db = s.db;
    // openStage seeds a private copy of prod-config-fixture. Its KV is separate.
    await s.env.CACHE.put("lg-funnel-themes", JSON.stringify(themes));
    const q = db.prepare(`SELECT q.public_id AS quote, f.public_id AS funnel, f.frame_config_json AS frame,
      f.theme_json AS theme FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id=q.id
      JOIN leadgen_funnel_variant_sections vs ON vs.quote_id=q.id AND vs.position=0
      WHERE q.id=17 AND f.id=42 AND vs.section_id=119`).get();
    expect(themes[JSON.parse(q.theme).theme_id as keyof typeof themes].name).toBe("Walk-fit dark");
    const frame = JSON.parse(q.frame);
    expect(frame.mobile?.side_margin_px).toBeUndefined();
    frame.section_slot = { ...frame.section_slot, card: "bare" };
    frame.progress.thickness = "s";
    db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=42").run(JSON.stringify(frame));
    // The export has a draft quote. Serve it only on the test site.
    db.prepare("UPDATE leadgen_quotes SET status='active' WHERE id=17").run();
    if (JSON.parse(q.theme).engine !== "dyn") await markNewerEngine({ prepare: sql => db.prepare(sql) }, 42);
    s.link("one", q.quote, "t87walk");
    const visit = () => visitor(s, "t87walk", 390);
    const first = await visit();
    const baseline = await headline(first);
    await first.context().close();
    expect(baseline.lines.join(" ")).toBe(heading);
    expect(baseline).toMatchObject({ left: "0px", right: "0px", width: 390, zoom: 1 });
    const p = await editor(s, 1440);
    const url = `${EDITOR}/admin/leadgen/quotes/${q.quote}/edit?funnel=${q.funnel}`;
    await go(p, url);
    const background = await layoutElement(p, "background");
    expect(await background.locator('[data-el-bar][aria-label="Question card"] [aria-pressed="true"]:visible').allInnerTexts()).toEqual(["None"]);
    const progress = async () => {
      await go(p, url);
      await layoutElement(p, "progress");
      const style = await shown(p, progressStyle);
      await tab(p, "Look");
      return { style, size: await shown(p, thickness) };
    };
    expect(await progress()).toEqual({ style: "Counter + bar", size: "Thin" });
    const frameWrites = writes(s, p, "PUT", `/funnels/${q.funnel}/frame`);
    const change = async (size: string, twice = false) => {
      await choose(p, thickness, size);
      const selector = "#lg-variant-save";
      return frameWrites.save(() => p.locator(selector).click(), twice, twice ? () => tryAgain(p, selector) : undefined);
    };
    return { visit, baseline, progress, change };
  });
  const large = once(async () => {
    const w = await start();
    await w.change("Thick");
    return { ...w, large: (await w.progress()).size };
  });
  return large;
}

describe.sequential("T87.1 Walk-fit", () => {
  const large = walkFit();
  const small = once(async () => {
    const w = await large();
    await w.change("Thin");
    return { ...w, small: (await w.progress()).size };
  });
  const after = once(async () => {
    const w = await small(), page = await w.visit();
    return { page, first: await headline(page), baseline: w.baseline };
  });
  it("1 Thick (Large) survives reopening Progress", async () => {
    expect((await large()).large).toBe("Thick");
  }, 60_000);
  it("2 Thin (Small) survives reopening Progress", async () => {
    expect((await small()).small).toBe("Thin");
  }, 75_000);
  it("3 original padding and lines after Thin", async () => {
    const w = await after();
    expect(w.first).toEqual(w.baseline);
  }, 90_000);
  it("4 original padding and lines after visitor reload", async () => {
    const w = await after();
    await w.page.reload();
    expect(await headline(w.page)).toEqual(w.baseline);
  }, 90_000);
});

describe.sequential("T87.1 fresh Walk-fit", () => {
  const large = walkFit();
  const twice = once(async () => {
    const w = await large();
    expect(w.large).toBe("Thick");
    return { ...w, count: await w.change("Thin", true) };
  });
  it("5 two attempts during one save send one frame update", async () => {
    expect((await twice()).count).toBe(1);
  }, 75_000);
  it("6 original padding and lines after the second attempt", async () => {
    const w = await twice();
    expect(await headline(await w.visit())).toEqual(w.baseline);
  }, 90_000);
});

const appId = "q_download";
const spacing = "part-get-app/style/more-placement/space-above-and-below-overrides-the-section-gap";
const badge = "part-get-app/style/badge-look", arrange = "part-get-app/style/arrange";
const sectionSave = "#lg-section-save";

it("Get the app saves slot spacing and preserves a matching button preset", () => {
  const part = { type: "GetApp", question_id: appId, look: { button: { "place.above": 0, "place.below": 0 } } };
  const { requests, refused } = saveLooks([{
    scope: "part", targetId: "download", role: "slot", changes: {}, control: { id: spacing, value: "m" },
  }], {
    scope: "part", dryRun: true, current: { section: { content_json: { components: [part] } }, nodePath: [0] },
  });
  expect(refused).toEqual([]);
  expect(requests).toMatchObject([{ body: { content_json: { components: [{ look: {
    slot: { "place.above": "md", "place.below": "md" },
    button: { "place.above": 0, "place.below": 0 },
  } }] } } }]);
});

async function deviceWidth(frame: Frame, width: number) {
  // Resize the viewport only. The editor may scale its iframe on the outside.
  if (await frame.evaluate(() => (globalThis as any).innerWidth) !== width) {
    await (await frame.frameElement()).evaluate((el: any, px) => {
      el.style.setProperty("width", px + "px", "important");
      el.style.setProperty("min-width", "0", "important");
      el.style.setProperty("max-width", "none", "important");
    }, width);
  }
}

async function gap(doc: Page | Frame, width: number, where: string) {
  const buttons = doc.locator(".lg-get-app-badge:visible");
  await buttons.nth(1).waitFor();
  const result = await settled(doc, () => buttons.evaluateAll((nodes: any[]) => {
    const w = globalThis as any;
    const boxes = nodes.map(b => {
      const { top, bottom } = b.getBoundingClientRect();
      const label = [b.textContent, b.getAttribute("aria-label"), b.querySelector("img")?.alt,
        b.getAttribute("href"), b.getAttribute("data-store")].join(" ").replace(/\s+/g, " ");
      return { label, top, bottom };
    });
    return { width: w.innerWidth, boxes };
  }));
  console.log(where, result);
  expect(result.width).toBe(width);
  expect(result.boxes).toHaveLength(2);
  const [ios, android] = result.boxes;
  expect(ios!.label).toMatch(/app\s*store|\bios\b/i);
  expect(android!.label).toMatch(/google\s*play|\bandroid\b/i);
  return android!.top - ios!.bottom;
}

function download() {
  const stage = room(false);
  const start = once(async () => {
    const s = await stage();
    const first = await s.section("Start", [text("t_start", "Start"), go_on("b_start")]);
    const links = { ios: "/ios", android: "/android", other: "/other" };
    const section = await s.section("Download", [text("t_download", "Download"), {
      type: "GetApp", question_id: appId,
      props: { badge_look: "rating", dyn: { button_action: { do: "link", links } } },
    }, go_on("b_download")]);
    const { id, funnel } = await s.funnel("App download", first, [section]);
    s.link("one", id, "download");
    const p = await editor(s, 1440);
    const changes = writes(s, p, "PATCH", `/sections/${section}`);
    const part = () => stored(s, section).components.find((c: Obj) => c.question_id === appId);
    const open = async () => {
      await openPart(p, section, id, appId);
      await tab(p, "Style");
      return shown(p, spacing);
    };
    const all = eyes(p, "[data-insp-save-all]");
    const commit = async (twice = false) => {
      const loaded = p.waitForEvent("load", { timeout: 15_000 });
      void loaded.catch(() => {});
      const count = await changes.save(async () => {
        // Send both presses at the same spot before responding to the prompt.
        await p.locator(sectionSave).click({ clickCount: twice ? 2 : 1 });
        await all.click();
      }, twice);
      await loaded;
      return count;
    };
    // Save the requested starting state in the live section editor before
    // visiting it. Start with a different badge so Save always has an edit.
    await openPart(p, section, id, appId);
    await tab(p, "Content");
    const both = await p.locator('[data-insp-control$="/buttons-shown"]')
      .or(p.locator("[data-insp-control]").filter({ has: p.getByText("Buttons shown", { exact: true }) }))
      .first().getAttribute("data-insp-control");
    if (!both) throw new Error("Buttons shown is missing");
    if (await shown(p, both) !== "Both") await choose(p, both, "Both");
    await tab(p, "Style");
    await choose(p, badge, "Store badge");
    if (await shown(p, arrange) !== "One under another") await choose(p, arrange, "One under another");
    expect(await shown(p, spacing)).toBe("Section gap");
    await commit();
    expect(part().props.dyn.button_action.links).toMatchObject(links);
    const visit = async (width: number) => {
      const v = await visitor(s, "download", width);
      try {
        await v.getByText("Start", { exact: true }).filter({ visible: true }).first().waitFor();
        await tapNext(v);
        return await gap(v, width, "visitor");
      } finally {
        await v.context().close();
      }
    };
    return { p, section, id, funnel, visit, open, changes, part, commit };
  });
  const cancel = once(async () => {
    const w = await start(), { p, changes } = w;
    expect(await w.open()).toBe("Section gap");
    const before = changes.count();
    await choose(p, spacing, "None");
    await p.locator(sectionSave).click();
    const cancelButton = eyes(p, "[data-insp-save-cancel]");
    await cancelButton.click();
    await cancelButton.waitFor({ state: "hidden" });
    await p.waitForTimeout(500);
    return { ...w, sent: changes.count() - before };
  });
  return { start, cancel };
}

describe.sequential("T87.2 Get the app", () => {
  const { start, cancel } = download();
  const saved = once(async () => {
    const w = await cancel();
    await w.commit();
    return w;
  });
  const reopened = once(async () => {
    const w = await saved();
    await w.p.reload();
    return { ...w, selected: await w.open() };
  });

  for (const width of WIDTHS) it(`1 before editing, visitor at ${width}`, async () => {
    expect(await (await start()).visit(width)).toBe(8);
  }, 60_000);

  it("2 Cancel sends no section change", async () => {
    expect((await cancel()).sent).toBe(0);
  }, 60_000);

  it("3 Save for all stores zero above and below without an old spacing choice", async () => {
    const part = (await saved()).part();
    expect(part.props.dyn?.spacing?.space_above_below).toBeUndefined();
    expect(part.look?.slot).toMatchObject({ "place.above": 0, "place.below": 0 });
    expect(part.look?.button ?? {}).not.toHaveProperty(["place.above"]);
    expect(part.look?.button ?? {}).not.toHaveProperty(["place.below"]);
  }, 75_000);
  for (const width of WIDTHS) it(`3 after Save for all, visitor at ${width}`, async () => {
    expect(await (await saved()).visit(width)).toBe(8);
  }, 90_000);

  it("4 None remains selected after reload", async () => {
    expect((await reopened()).selected).toBe("None");
  }, 90_000);
  it("5 opening the saved part again sends no section change", async () => {
    const w = await reopened(), before = w.changes.count();
    await w.open();
    await w.p.waitForTimeout(700);
    expect(w.changes.count() - before).toBe(0);
  }, 90_000);

  for (const width of WIDTHS) for (const where of ["canvas", "Preview", "Play"]) {
    it(`6 ${where} at ${width}`, async () => {
      const w = await saved(), { p } = w;
      if (where === "Play") {
        const session = await play(p, w.section, w.id, w.funnel, width);
        try {
          await deviceWidth(session.shell, width);
          await deviceWidth(session.frame, width);
          expect(await gap(session.frame, width, where)).toBe(8);
        } finally { session.stop(); }
      } else {
        await w.open();
        const frame = where === "canvas" ? await canvas(p, width) : await preview(p, width);
        try {
          await deviceWidth(frame, width);
          expect(await gap(frame, width, where)).toBe(8);
        } finally {
          if (where === "Preview") await closePreview(p);
        }
      }
    }, 90_000);
  }
});

describe.sequential("T87.2 fresh Download", () => {
  const { cancel } = download();
  it("7 two Save presses before Save for all send one section change", async () => {
    const w = await cancel();
    expect(w.sent).toBe(0);
    expect(await shown(w.p, spacing)).toBe("None");
    expect(await w.commit(true)).toBe(1);
  }, 75_000);
});
