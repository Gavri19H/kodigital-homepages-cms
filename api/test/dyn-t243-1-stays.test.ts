import { describe, it } from "vitest";
import { picture } from "./helpers/cms-design";
import { LINE, UNSURE, open, save, see, set, tab, words, type Rig, type Site } from "./helpers/dyn-t234-rig";
import { check, gone, line, settle, stands } from "./helpers/dyn-t243-pieces";
import { design, press, reloadAndRead, state, trial, turnOff, verify, warning } from "./helpers/dyn-t243-site";

const cases = [["a", 401], ["a", 403], ["a", 429], ["a", 409], ["b", 403], ["c", 403]] as const;
const red = async (r: Rig) => (await see(r.page, "T234.red()") as string[]).filter(x => x !== LINE && !/^(Off|Archived)$/.test(x));
const asStatus = async (r: Rig) => !await see(r.page, '!!T234.head("West")') &&
  await see(r.page, 'T234.says(/^Funnel status$/).length > 0');

for (const width of [390, 1280]) describe(`${width}px`, () => {
  for (const [place, status] of cases) it(`T243.1 row 1 (${place}) ${status} twice, turn off, reload and save`, () => trial(width, async r => {
    const { page } = r, site: Site = place === "c" ? "East" : "West", main = place === "a" && status === 403;
    await open(page, site);
    if (main) await design(r, site, "launch-site-empty");
    await set(page, site, site === "East" ? { address: "next" } : { on: true, address: "west1" });
    if (main) await design(r, site, "launch-site-typed");
    if (place === "a") {
      await r.cutNext();
      const first = await save(r, site, { cut: true, once: true });
      check(first[0]?.status === 200 && !!await r.wasCut() && r.stored(site).on && r.stored(site).address === "west1",
        "stored On at west1 and answer cut", { first, stored: r.stored(site), cut: await r.wasCut() });
      const lost = await stands(line(page, UNSURE));
      verify(!lost, "cut answer warns", lost);
      if (main) await design(r, site, "launch-site-lost", UNSURE);
    }
    await r.send(site, { ...(place === "b" ? { on: true } : {}), address: "other" });
    const before = r.stored(site);
    check(before.on && before.address === "other", "other window stored On at other", before);
    const conflict = await save(r, site, { once: true });
    verify(conflict.some(s => s.status === 412) && r.stored(site).raw === before.raw, "first Save conflicts", conflict);
    await warning(page, site, LINE, "before refusal");
    if (main) await design(r, site, "launch-site-conflict", LINE);
    const old = await red(r);
    await r.refuse(true, status);
    for (const attempt of [1, 2]) {
      const at = r.sent.length, retryCheck = attempt === 2 && status === 409;
      if (retryCheck) {
        await press(page, site, "Save");
        for (const end = Date.now() + 3000; Date.now() < end && !await asStatus(r); ) await page.waitForTimeout(80);
        await settle(page);
      } else await save(r, site, { once: true });
      if (status === 409) {
        verify(await asStatus(r), "check opens Status", await words(page));
        if (attempt === 1) await picture(page, "launch-status");
        await tab(page, "Sites");
      }
      await open(page, site);
      await warning(page, site, LINE, "after refusal " + attempt);
      const sent = r.sent.slice(at), refusal = await red(r);
      verify(retryCheck ? !sent.length : sent.some(s => s.status === status), retryCheck ? "reopen Status without sending" : "refused with " + status, sent);
      verify(refusal.some(x => !old.includes(x)), "new red refusal alongside LINE on press " + attempt, { old, refusal, page: await words(page) });
      verify(before.raw === r.stored(site).raw, "no store on press " + attempt, { before, after: r.stored(site) });
      if (attempt === 2) {
        if (main) await design(r, site, "launch-site", LINE);
        else await design(r, site, "launch-site-" + place + "-" + status, LINE, site === "East");
      }
    }
    const asked = await turnOff(r, site);
    verify(!r.stored(site).on && r.stored(site).address === "other", "Turn off stores Off at other", state(r, site));
    await r.refuse(false);
    await reloadAndRead(r, site, false, "other", LINE);
    if (!asked && r.stored(site).on) return; // failed Turn off: no Off record on which to test last
    await set(page, site, { address: "last" });
    const last = await save(r, site, { once: true });
    verify(last.some(s => s.status === 200) && !r.stored(site).on && r.stored(site).address === "last",
      "last Save stored Off at last", { last, stored: r.stored(site) });
    if (main) {
      verify(!await stands(line(page, "Saved")) && await see(page, 'T234.lines("West").includes("Saved")'),
        "Saved in West", await words(page));
      await design(r, site, "launch-site-saved", undefined, true);
      await set(page, site, { address: "change" });
      verify(!await gone(line(page, "Saved")), "Saved leaves on the next change", await words(page));
    }
  }), 90000);
});
