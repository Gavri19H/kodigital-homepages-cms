import { describe, it } from "vitest";
import { picture } from "./helpers/cms-design";
import { open, save, see, set, shown, words } from "./helpers/dyn-t234-rig";
import { byName, check, gone, line, settle, stands } from "./helpers/dyn-t243-pieces";
import { design, press, questions, reloadAndRead, state, trial, turnOff, verify, warning } from "./helpers/dyn-t243-site";

for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const place of ["a", "b", "c"]) it(`T243.2 row 1 (${place}) two presses during East Save, then retry`, () => trial(width, async r => {
    const { page } = r, button = place === "c" ? "Deactivate" : "Save";
    const says = place === "c" ? "Not turned off. Another save was still running. Press Deactivate again."
      : "Not saved. Another save was still running. Press Save again.";
    if (place !== "a") {
      await r.send("West", { on: true, address: "west1" });
      await r.reload();
    }
    await set(page, "East", { address: "next" });
    await open(page, "West");
    if (place !== "c") await set(page, "West", place === "a" ? { on: true, address: "west1" } : { on: false });
    const before = await shown(page, "West"), stored = r.stored("West");
    check(before.on === (place !== "b") && before.address === "west1", "West before hold", before);

    let release!: () => void, held = false;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const east = /\/activation\/east(?:\?|$)/;
    await page.route(east, async route => {
      held = true; await gate; await route.fallback();
    }, { times: 1 });
    try {
      await press(page, "East", "Save");
      const publish = line(page, "Publish anyway");
      check(!await stands(publish), "East asks Publish anyway", await words(page));
      if (place === "a") await picture(page, "launch-review");
      await (await byName(page, "Publish anyway")).click();
      for (const end = Date.now() + 8000; Date.now() < end && !held; ) await page.waitForTimeout(60);
      check(held && r.stored("East").address === "join" && r.sent.some(s => east.test(s.path) && !s.status && s.body.includes("next")),
        "East next held before the server", { sent: r.sent, east: r.stored("East") });
      check(!await gone(publish), "question closed", await words(page));
      const dialogs = r.w.asked.length, at = r.sent.length;
      if (place === "a") await design(r, "West", "launch-site-sending");
      for (const n of [1, 2]) {
        await press(page, "West", button);
        await warning(page, "West", says, "held press " + n, true);
        const prompts = await questions(page).allInnerTexts(), sent = r.sent.slice(at);
        verify(!prompts.length && r.w.asked.length === dialogs, "no question after press " + n, { prompts, dialogs: r.w.asked.slice(dialogs) });
        verify(!sent.some(s => /\/activation\/west\b/.test(s.path)) && stored.raw === r.stored("West").raw, "no West write " + n, { sent, stored: r.stored("West") });
        const boxes = await shown(page, "West");
        verify(boxes.on === before.on && boxes.address === before.address, "West stays as typed on press " + n, { before, boxes });
      }
      await design(r, "West", "launch-site-says-" + place, says, place !== "a");
      if (place === "c") {
        await page.evaluate(`{const b=T234.button("West","Deactivate"); for(let e=b;e;e=e.parentElement)e.scrollTop=e.scrollHeight;scrollTo(0,document.documentElement.scrollHeight)}`);
        await settle(page);
        await picture(page, "launch-site-fullest");
        verify(await see(page, '!!T234.field("East","Address") && !!T234.field("West","Address")'), "both open", await words(page));
      }
    } finally { release(); }
    for (const end = Date.now() + 8000; Date.now() < end && !r.sent.some(s => east.test(s.path) && s.status); ) await page.waitForTimeout(60);
    const saved = await stands(page.getByText(/^Saved\.?$/).filter({ visible: true }));
    verify(!saved && r.stored("East").on && r.stored("East").address === "next", "East saved at next", { saved, sent: r.sent, east: state(r, "East") });
    await warning(page, "West", says, "after East stored");
    const from = r.sent.length;
    if (place === "c") await turnOff(r, "West");
    else await save(r, "West", { once: true });
    const sent = r.sent.slice(from);
    verify(sent.some(s => /\/activation\/west\b/.test(s.path) && s.status >= 200 && s.status < 300) &&
      r.stored("West").on === (place === "a") && r.stored("West").address === "west1", "retry stores West", { sent, west: state(r, "West") });
    const left = await gone(line(page, says));
    verify(!left, "retry clears West warning", left);
    await reloadAndRead(r, "West", place === "a", "west1", says);
  }), 90000);
});
