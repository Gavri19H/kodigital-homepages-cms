import { existsSync } from "node:fs";
import type { CDPSession, Locator, Page } from "playwright";
import { describe, it } from "vitest";
import { check, settle } from "./helpers/dyn-t308-pieces";
import { touchOn } from "./helpers/dyn-t342-b";
import { longName, settings, siteName, stage } from "./helpers/dyn-t456-b";

type Edge = "General" | "Advanced";
type Finger = "left" | "right";
type Pick = "tap" | "keyboard";
type Again = "away" | "away while narrowing";
const noGlide = "SCENE: no glide at the pick";

async function limit<T>(what: string, work: Promise<T>, ms = 5000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Timed out waiting for " + what)), ms);
  });
  try { return await Promise.race([work, expired]); }
  finally { clearTimeout(timer); }
}

async function wider(p: Page, row: Locator) {
  // The extracted helper first appears in 1eda4a014. Keep the older tree
  // loadable, but never turn a failure in an installed helper into a fallback.
  const helper = "./helpers/dyn-t499-tabs.ts";
  if (existsSync(new URL(helper, import.meta.url))) {
    const { widen } = await import(/* @vite-ignore */ helper);
    await widen(p, 10);
    return;
  }
  // On a1d0415b2 measure the label text directly, excluding button padding.
  const growth = await row.getByRole("tab").evaluateAll((buttons: any[]) => buttons.map(button => {
    const text = button.ownerDocument.createRange();
    text.selectNodeContents(button);
    const width = text.getBoundingClientRect().width;
    const css = button.ownerDocument.defaultView.getComputedStyle(button);
    const extra = width / (10 * button.textContent.length);
    button.style.setProperty("letter-spacing", (parseFloat(css.letterSpacing) || 0) + extra + "px", "important");
    return Number(text.getBoundingClientRect().width / width);
  }));
  check(growth.length === 7 && growth.every(n => Math.abs(n - 1.1) < 0.0025), "10% wider letters", growth);
  await settle(p);
}

// Arm before input. Capture the position before the page's scrollend listener,
// then independently wait for two quiet frames after any resulting movement.
async function watchEnd(row: Locator) {
  return row.evaluateHandle((el: any) => {
    const w = el.ownerDocument.defaultView;
    let ends = 0, first = 0;
    el.addEventListener("scrollend", () => {
      if (++ends === 1) first = el.scrollLeft;
    }, true);
    return async () => {
      let previous = el.scrollLeft, quiet = 0, seen = 0;
      while (quiet < 2) {
        await new Promise(resolve => w.requestAnimationFrame(resolve));
        const now = el.scrollLeft;
        quiet = ends && ends === seen && now === previous ? quiet + 1 : 0;
        seen = ends;
        previous = now;
      }
      return first;
    };
  });
}

function finish(end: Awaited<ReturnType<typeof watchEnd>>, which: string) {
  return limit(which + " scrollend and two still frames", end.evaluate(wait => wait()));
}

function touch(cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number, timestamp?: number) {
  return limit("CDP " + type, cdp.send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x, y }], timestamp,
  }));
}

// Only the two planted picks of General drive the row. The probe stays read-only.
async function plantGlide(row: Locator) {
  await limit("PLANT NOT SEEN: glide frames and first and last scrollend", row.evaluate(async (el: any) => {
    const w = el.ownerDocument.defaultView;
    const frame = () => new Promise(resolve => w.requestAnimationFrame(resolve));
    // Let the click reveal and any resulting resize delivery finish first.
    await frame();
    const start = Number(el.scrollLeft), distance = el.scrollWidth - el.clientWidth - start;
    const steps = Math.min(6, Math.floor(distance));
    if (steps < 2) throw new Error("PLANT NOT SEEN: no room for continued travel");
    for (let i = 1; i <= steps; i++) {
      await frame();
      // On 1eda4a014 the first native scrollend lets Settings reveal General
      // and clear pendingTab. Continue on later frames without another pick,
      // so the last scrollend cannot undo the glide. The older page has no correction.
      const end = i === 1 || i === steps
        ? new Promise<void>(resolve => el.addEventListener("scrollend", () => resolve(), { once: true }))
        : undefined;
      el.scrollLeft = start + Math.round(distance * i / steps);
      if (end) await end;
    }
  }));
}

async function pickDuringGlide(p: Page, cdp: CDPSession, row: Locator, target: Locator, how: Pick, finger: Finger,
  planted: boolean) {
  const sign = finger === "left" ? 1 : -1;
  const end = await watchEnd(row);
  const probe = await target.evaluateHandle((tab: any, { sign, how }) => {
    const row = tab.parentElement, w = tab.ownerDocument.defaultView;
    const box = row.getBoundingClientRect();
    let ended = false, released = false, done = false;
    let previous: number | undefined, latest: number | undefined;
    const moving = () => !ended && previous !== undefined && latest !== undefined &&
      sign * (latest - previous) > 0;
    const trace: { ms: number; source: string; scrollLeft: number }[] = [];
    let travel = 0;
    const note = (source: string, reveal = false) => {
      const scrollLeft = Number(row.scrollLeft), last = trace.at(-1);
      if (last && !reveal) travel += Math.max(0, sign * (scrollLeft - last.scrollLeft));
      trace.push({ ms: w.performance.now(), source, scrollLeft });
    };
    const sample = () => {
      if (done) return;
      if (trace.length) note("frame");
      else {
        previous = latest;
        latest = row.scrollLeft;
      }
      w.requestAnimationFrame(sample);
    };
    row.addEventListener("scrollend", () => { ended = true; }, { once: true });
    row.addEventListener("touchend", () => {
      released = true;
      w.requestAnimationFrame(sample);
    }, { once: true, passive: true });

    // The press can stop momentum and deliver scrollend before the click.
    // Freeze the two preceding frames at input, but keep sampling through rest.
    const pick = new Promise<{ frames: (number | undefined)[]; ended: boolean; glide: boolean }>(resolve => {
      w.addEventListener(how === "tap" ? "pointerdown" : "keydown", (event: any) => {
        if (!released || !event.isTrusted || trace.length || (how === "keyboard" && event.key !== "Enter")) return;
        note(event.type);
        resolve({ frames: [previous, latest], ended, glide: moving() });
      }, { capture: true, passive: true });
    });
    // At the event target, capture runs before Settings and our later
    // non-capture listener runs after it. Keep both sides, even within one frame.
    const bracket = (element: any, type: string) => {
      element.addEventListener(type, () => { if (trace.length && !done) note("before " + type); }, true);
      element.addEventListener(type, () => { if (trace.length && !done) note("after " + type, true); });
    };
    bracket(tab, "focus");
    bracket(tab, "click");
    bracket(row, "scrollend");
    // Settings observes the same boxes. Our later observer reads after its
    // reveal, with this frame's animation callback as the pre-resize sample.
    const sizes = new w.ResizeObserver(() => {
      if (trace.length && !done) note("after ResizeObserver", true);
    });
    sizes.observe(row);
    for (const button of row.querySelectorAll('[role="tab"]')) sizes.observe(button);
    const activated = new Promise<void>(resolve => {
      tab.addEventListener("click", (event: any) => {
        if (trace.length && event.isTrusted) resolve();
      }, { once: true });
    });
    return {
      center: { x: box.left + box.width / 2, y: box.top + box.height / 2 },
      async ready() {
        while (!ended && !moving()) await new Promise(resolve => w.requestAnimationFrame(resolve));
        const r = tab.getBoundingClientRect();
        const left = Math.max(box.left, r.left), right = Math.min(box.right, r.right);
        return { released, ended, previous, latest, moving: moving(), left, right, y: (r.top + r.bottom) / 2 };
      },
      pick, activated,
      stop() {
        done = true;
        sizes.disconnect();
        note("rest");
        return { trace, travel };
      },
    };
  }, { sign, how });
  const { x, y } = await probe.evaluate(v => v.center);
  // Short stroke, fast release. Leave room for inertia even on a nearly fitting row.
  const t = Date.now() / 1000 - 0.065;
  await touch(cdp, "touchStart", x, y, t);
  for (const dx of [5, 10, 15, 20]) await touch(cdp, "touchMove", x - sign * dx, y, t + dx * 0.003);
  await touch(cdp, "touchEnd", x, y, t + 0.065);
  const point = await limit(noGlide + " (two moving frames after release)", probe.evaluate(v => v.ready()));
  check(point.released && point.moving, noGlide, point);
  if (how === "tap") {
    check(point.right > point.left, "SCENE: no visible tap target", point);
    const at = (point.left + point.right) / 2;
    await touch(cdp, "touchStart", at, point.y);
    await touch(cdp, "touchEnd", at, point.y);
  } else {
    await limit("Enter on the gliding row", p.keyboard.press("Enter"));
  }
  const pick = await limit(noGlide + " (trusted " + how + " input)", probe.evaluate(v => v.pick));
  check(pick.glide, noGlide, pick);
  await limit("trusted " + how + " click on the intended tab", probe.evaluate(v => v.activated));
  if (planted) await plantGlide(row);
  await finish(end, "picked row");
  return { ...pick, ...await probe.evaluate(v => v.stop()) };
}

async function swipeAway(p: Page, cdp: CDPSession, row: Locator, again: Again) {
  const box = (await row.boundingBox())!;
  const x = box.x + box.width * 0.8, y = box.y + box.height / 2;
  const end = await watchEnd(row);
  await touch(cdp, "touchStart", x, y);
  const before = await row.evaluate((el: any) => Number(el.scrollLeft));
  for (const dx of [20, 50, 100, 160]) await touch(cdp, "touchMove", x - dx, y);
  // Hold the finger down at the far edge so there is no residual travel to guess.
  const leftAt = await limit("second swipe reaching the far edge", row.evaluate(async (el: any) => {
    const w = el.ownerDocument.defaultView;
    while (el.scrollLeft < el.scrollWidth - el.clientWidth - 1)
      await new Promise(resolve => w.requestAnimationFrame(resolve));
    return Number(el.scrollLeft);
  }));
  check(leftAt > before + 1, "SCENE: second swipe did not move away", { before, leftAt });
  // Let the finger come to rest before a resize can create more scroll room.
  // Track any recoil, even if a later frame returns to the original position.
  const hold = await row.evaluateHandle((el: any) => {
    const w = el.ownerDocument.defaultView;
    let minimum = Number(el.scrollLeft);
    el.addEventListener("scroll", () => { minimum = Math.min(minimum, el.scrollLeft); });
    return {
      async pause(ms: number) {
        const until = w.performance.now() + ms;
        do { await new Promise(resolve => w.requestAnimationFrame(resolve)); }
        while (w.performance.now() < until);
      },
      minimum: () => minimum,
    };
  });
  await limit("finger resting at the far edge", hold.evaluate(v => v.pause(120)));
  if (again === "away while narrowing") {
    await limit("350px window during second touch", p.setViewportSize({ width: 350, height: 844 }));
    await limit("narrower layout during second touch", settle(p));
    check((await row.boundingBox())!.width < box.width, "SCENE: row did not narrow", box);
  }
  const held = await row.evaluate((el: any) => Number(el.scrollLeft));
  await touch(cdp, "touchEnd", x - 160, y);
  const released = await finish(end, "second swipe");
  return { before, leftAt, held, released, minimum: await hold.evaluate(v => v.minimum()) };
}

async function trial(name: string, edge: Edge, how: Pick, finger: Finger, scenario?: Again | "planted") {
  const s = await limit("Settings stage", stage(), 15000);
  try {
    s.site("east");
    s.db.prepare("UPDATE sites SET name=? WHERE id='east'").run(longName);
    s.db.prepare("INSERT INTO site_settings(site_id,key,value) VALUES ('east','site_name',?)").run(longName);
    const { p } = await limit("390px Settings page", settings(s, 390), 30000);
    const cdp = await limit("touch emulation", touchOn(p));
    const row = p.getByRole("tablist"), tab = (name: string) => row.getByRole("tab", { name, exact: true });
    await limit("10% wider Settings labels", wider(p, row));
    const scene = await row.evaluate((el: any) => ({
      scrollWidth: Number(el.scrollWidth), clientWidth: Number(el.clientWidth),
      touch: el.ownerDocument.defaultView.navigator.maxTouchPoints,
    }));
    check(scene.scrollWidth > scene.clientWidth, "SCENE: no overflow", scene);
    check(scene.touch > 0 && await siteName(p).inputValue() === longName, "touch and longest site name", scene);

    // Begin with a different selection. Pre-focus for Enter so focus itself
    // cannot reveal the tab between the glide samples and the key press.
    await tab("Ads").focus();
    await limit("initial Ads selection", p.keyboard.press("Enter"));
    const target = tab(edge);
    await target.focus();
    if (how === "tap") await tab("Ads").focus();
    await limit("starting focus and layout", settle(p));
    const away = edge === "General" ? "left" : "right";
    if (finger !== away) {
      const box = (await row.boundingBox())!;
      const end = await watchEnd(row);
      await limit("positioning swipe", cdp.send("Input.synthesizeScrollGesture", {
        x: box.x + box.width / 2, y: box.y + box.height / 2, gestureSourceType: "touch",
        xDistance: away === "left" ? -130 : 130, speed: 700, preventFling: false,
      }));
      await finish(end, "positioning swipe");
    }
    check(await target.getAttribute("aria-selected") === "false", "unselected before pick", edge);
    const planted = scenario === "planted";
    const pick = await pickDuringGlide(p, cdp, row, target, how, finger, planted);
    const measure = () => target.evaluate((tab: any) => {
      const row = tab.parentElement, r = row.getBoundingClientRect(), b = tab.getBoundingClientRect();
      return { scrollLeft: Number(row.scrollLeft), tab: [b.left, b.right] as const, row: [r.left, r.right] as const,
        focus: tab.ownerDocument.activeElement === tab, "aria-selected": tab.getAttribute("aria-selected") };
    });
    // Judge the pick at rest before a deliberate swipe can move it out of view.
    const rest = await measure();
    const whole = rest.tab[0] >= rest.row[0] - 1 && rest.tab[1] <= rest.row[1] + 1;
    const outcome = pick.travel === 0 ? "STOPPED" : whole ? "TRAVELLED and whole" : "TRAVELLED and cut off";
    const report = {
      name, frames: pick.frames, scrollLeftAtPick: pick.trace[0]!.scrollLeft,
      TRAVEL: { px: pick.travel, method: "sum in glide direction outside focus, click, scrollend and ResizeObserver reveals" },
      trace: pick.trace, OUTCOME: outcome, rest,
    };
    let second: Awaited<ReturnType<typeof swipeAway>> | undefined;
    let final = rest;
    try {
      if (planted) {
        check(outcome === "TRAVELLED and cut off" && rest["aria-selected"] === "true",
          "PLANT NOT SEEN", report);
        return;
      }
      check(rest["aria-selected"] === "true", "picked " + edge, rest);
      check(whole, outcome === "STOPPED" ? "STOPPED but " + edge + " is cut off (another cause)"
        : edge + " cut off after continued glide", rest);
      if (!scenario) return;
      second = await swipeAway(p, cdp, row, scenario);
      final = await measure();
      const { leftAt, held, released, minimum } = second;
      check(final["aria-selected"] === "true", "still picked " + edge, final);
      check([minimum, held, released, final.scrollLeft].every(n => Math.abs(n - leftAt) <= 1),
        scenario === "away while narrowing"
          ? "row jumped back while narrowing. ResizeObserver (settings.ts:1201-1206) also exists on a1d0415b2. " +
            "Failure on both commits is an older fault and says nothing about the 14 lines."
          : "row jumped back after second swipe", { second, final });
    } finally {
      console.log("PICK " + JSON.stringify({ ...report, second, end: final }));
    }
  } finally { await limit("stage close", s.close(), 10000); }
}

describe("T499.2 Settings 390px", () => {
  for (const edge of ["General", "Advanced"] as const) {
    for (const how of ["tap", "keyboard"] as const) {
      for (const finger of ["left", "right"] as const) {
        const name = how + " " + edge + " during swipe " + finger;
        it(name, () => trial(name, edge, how, finger), 90000);
      }
    }
  }
  for (const again of ["away", "away while narrowing"] as const) {
    const name = "keyboard General then swipe " + again;
    it(name, () => trial(name, "General", "keyboard", "left", again), 90000);
  }
  for (const how of ["tap", "keyboard"] as const) {
    const name = "planted " + how + " General during swipe left";
    it(name, () => trial(name, "General", how, "left", "planted"), 90000);
  }
});
