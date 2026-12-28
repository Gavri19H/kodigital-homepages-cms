import { afterEach, describe, it } from "vitest";
import { check, judgeAll, keepBreaks, LONG, print, WAIT } from "./helpers/dyn-t244-offer";
import { openLead, type Lead } from "./helpers/dyn-t270";
import { AT_REST, change, CHANGED, key, LONG_NAME, measure, MENU, openFromMenu, openMenu, planted, rest, shoot, tellOld, type Want } from "./helpers/dyn-t303d";

// T303, the design of the head, the tabs and the menu 'Offer ⋯' of a stored lead offer, tab Partner (DESIGN.md, eight rules that speak).
// Every picture is taken before a fault is planted. A step the page doesn't allow is told, the rest goes on. What stands under the tabs is old: told, never red.
for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let l: Lead | undefined;
  const lead = async () => { const one = await openLead(width); l = one; return one; };
  afterEach(async () => {
    const old = l;
    l = undefined;
    if (old) check(await old.close(), [], "unexpected requests");
  }, WAIT);
  const read = async (one: Lead, want: Want, screen: string) => (await measure(one, want, `${screen} ${width}`)).map(key);
  const end = (name: string, findings: string[]) => {
    print(`T303 | design ${name} | ${width} | ${findings.length ? "WRONG: " + findings.join("; ") : "ok"}`);
    judgeAll(findings);
  };

  it(`T303 design lead-offer-partner ${width}`, async () => {
    const one = await lead(), screen = "lead-offer-partner", want = await rest(one);
    const findings = [...await shoot(one, screen), ...await read(one, want, screen)];
    await tellOld(one, screen);
    findings.push(...await keepBreaks(() => planted(one, want, screen, AT_REST)));
    end(screen, findings);
  }, LONG);

  it(`T303 design lead-offer-menu ${width}`, async () => {
    const one = await lead(), screen = "lead-offer-menu", want = await rest(one);
    // The button at rest is read first: with its menu open it has to look different.
    await measure(one, want);
    const findings = await openMenu(one), open = { ...want, open: true };
    findings.push(...await shoot(one, screen), ...await read(one, open, screen));
    findings.push(...await keepBreaks(() => planted(one, open, screen, MENU)));
    end(screen, findings);
  }, LONG);

  it(`T303 design lead-offer-changed ${width}`, async () => {
    const one = await lead(), screen = "lead-offer-changed", want = await rest(one);
    const findings = await change(one, LONG_NAME), changed = { ...want, name: LONG_NAME, names: [LONG_NAME, want.name], dot: true };
    findings.push(...await shoot(one, screen), ...await read(one, changed, screen));
    findings.push(...await keepBreaks(() => planted(one, changed, screen, CHANGED)));
    // The menu with the long name: it wraps and stands whole.
    findings.push(...await openMenu(one), ...await shoot(one, screen + "-menu"), ...await read(one, { ...changed, open: true }, screen + "-menu"));
    end(screen, findings);
  }, LONG);

  if (width === 390) it(`T303 design lead-offer-tab ${width}`, async () => {
    const one = await lead(), screen = "lead-offer-tab", want = await rest(one);
    const findings = await openMenu(one);
    if (!findings.length) findings.push(...await openFromMenu(one, "Who gets it"));
    findings.push(...await shoot(one, screen), ...await read(one, { ...want, tab: "Who gets it" }, screen));
    end(screen, findings);
  }, LONG);
});
