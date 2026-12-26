// T105 by hand on GitHub: pictures only. Orange = the control of the screen that stands, dashed blue = the next screen's, red = the finger.
import { afterAll, beforeAll, it } from "vitest";
import { middle, open, pause, places, plain, say, shared, start, stop, T, toRed, WIDTHS, type Box, type Name, type Visit } from "./helpers/dyn-t105-visit";
beforeAll(start, 120_000);
afterAll(stop, 60_000);
const draw = (v: Visit, own: Box | undefined, next: Box | undefined, spot: readonly [number, number]) => v.page.evaluate(`(() => {
  const put = (b, css) => { const d = document.createElement("div"); d.className = "t105"; d.style.cssText = "position:fixed;z-index:99999;pointer-events:none;box-sizing:border-box;left:" + b.l + "px;top:" + b.t + "px;width:" + (b.r - b.l) + "px;height:" + (b.b - b.t) + "px;" + css; document.body.append(d); };
  const own = ${say(own ?? null)}, next = ${say(next ?? null)}, s = ${say(spot)};
  if (own) put(own, "border:4px solid orange"); if (next) put(next, "border:3px dashed blue");
  put({ l: s[0] - 7, r: s[0] + 7, t: s[1] - 7, b: s[1] + 7 }, "border-radius:9px;background:red");
})()`);
const wipe = (v: Visit) => v.page.evaluate(`document.querySelectorAll(".t105").forEach(e => e.remove())`);
it.each(WIDTHS)("pictures at %i", async (width) => {
  const all = await places(plain, width), at = (n: Name) => all[n]?.[0];
  for (const [n, one, two, after] of [[1, "Welcome", "Red", "Blue"], [2, "Blue", "Tea", "Cake"]] as Array<[number, Name, Name, Name]>) {
    const spot = await shared(plain, width, one, two), reach = async (v: Visit) => { if (one === "Blue") { await toRed(v); await v.walk("Continue", "Blue"); } await pause(1100); };
    const v = await open(plain, width);
    await reach(v);
    await draw(v, at(one), at(two), spot); await v.picture(`${n}a-${one}`); await wipe(v);
    await v.tap(middle(at(one)!)); await v.until(two); await pause(1100);
    await draw(v, at(two), at(after), spot); await v.picture(`${n}b-${two}-after-one-tap`);
    await v.ctx.close();
    const w = await open(plain, width);
    await reach(w); await w.twice(spot, spot); await pause(1500);
    console.log(`PICTURE ${n}c ${width} stands ${await w.screen()} picked ${say(await w.picked())}`);
    await w.picture(`${n}c-after-a-double-tap-on-${one}`);
    await w.ctx.close();
  }
}, T);
