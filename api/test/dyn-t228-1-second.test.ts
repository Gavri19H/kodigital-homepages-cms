import { describe, it } from "vitest";
import { WINTER, cancel, cards, enter, gate, inWorld, isOpen, item, js, nameIt, openEdit, openMenu, remove, save, until, type World } from "./helpers/dyn-t128-page";
import { check, clear, output, priority, refused, requests, trial, withEvidence } from "./helpers/dyn-t228";

const two = "Winter two", three = "Winter three";
function stored(w: World, name: string, priority: number, on = true) {
  const all = w.rules(), r = all[0];
  check(all.length === 1 && r?.rule_name === name && r.priority === priority &&
    r.status === (on ? "active" : "disabled") && r.feed_name === "winter", "stored rule " + JSON.stringify({name, priority, on}), all);
}
async function shown(w: World, name: string, state: string, p = w.page) {
  const found = await until(p, () => cards(w, p), cs => cs.some(c => c.name === name && c.state === state));
  check(found.length === 1 && found[0]?.name === name && found[0].state === state, name + " " + state, found);
}
async function windows(w: World, width: number) {
  const other = await gate(w, width), here = requests(w.page), there = requests(other);
  await enter(w, other);
  await shown(w, WINTER, "On", other);
  stored(w, WINTER, 1);
  return { other, here, there };
}

for (const width of [390, 1280]) describe(width + "px", () => {
  it("T228.1 row 1 stale Edit twice, fresh Edit, then stale Delete", trial, () =>
    inWorld(width, {}, (w, p) => withEvidence(p, "second-1", async () => {
      const { other, here, there } = await windows(w, width);
      await openEdit(w, WINTER);
      await nameIt(p, two);
      const before = (await output(p, "edit")).red;
      await openEdit(w, WINTER, other);
      await priority(other, 5);
      await there.send(() => save(other));
      stored(w, WINTER, 5);
      for (let i = 0; i < 2; i++) {
        await here.send(() => save(p), true);
        stored(w, WINTER, 5);
        await refused(p, "edit", before, two);
      }
      here.resume();
      await cancel(p);
      check(!await isOpen(p), "Cancel closes Edit", await output(p, "edit"));
      await enter(w);
      await clear(p);
      await openEdit(w, WINTER);
      await nameIt(p, two);
      await here.send(() => save(p));
      await shown(w, two, "On");
      stored(w, two, 5);
      await clear(p);
      await enter(w, other);
      await shown(w, two, "On", other);
      await there.send(() => item(w, "Enabled", two, {}, other));
      stored(w, two, 5, false);
      const red = (await output(p, "card", two)).red;
      await here.send(() => remove(w, two), true);
      stored(w, two, 5, false);
      await refused(p, "card", red, undefined, two);
      here.quiet();
    })));

  it("T228.1 row 2 stale Enabled twice, then reload and switch off", trial, () =>
    inWorld(width, {}, (w, p) => withEvidence(p, "second-2", async () => {
      const { other, here, there } = await windows(w, width);
      await openEdit(w, WINTER, other);
      await nameIt(other, three);
      await there.send(() => save(other));
      stored(w, three, 1);
      const before = (await output(p, "card")).red;
      for (let i = 0; i < 2; i++) {
        await here.send(() => item(w, "Enabled", WINTER), true);
        stored(w, three, 1);
        await shown(w, WINTER, "On");
        await refused(p, "card", before);
        await openMenu(w, WINTER);
        const enabled = await js(p, 'T128.on(T128.switchIn(/^Enabled/, T128.q("[data-t128=menu]")[0]))');
        check(enabled === true, "Enabled in the menu stays On", { enabled, menu:await js(p, 'T128.q("[data-t128=menu]")[0]?.innerText') });
      }
      here.resume();
      await enter(w);
      await shown(w, three, "On");
      await clear(p);
      await here.send(() => item(w, "Enabled", three));
      stored(w, three, 1, false);
      await shown(w, three, "Off");
      await clear(p);
    })));
});
