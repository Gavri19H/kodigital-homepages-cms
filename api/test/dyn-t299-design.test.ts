import { afterEach, describe, it } from "vitest";
import { check, judgeAll, keepBreaks, LONG, print, WAIT } from "./helpers/dyn-t244-offer";
import { openLead, type Lead } from "./helpers/dyn-t270";
import { pictureOf } from "./helpers/dyn-t270d";
import { afterPick, boxOf, cursor, elements, judged, LINK, measure, openValues, pick, planted, ready, sideways, sizeNow, TEN, tellMoved, valuesPicture, wraps } from "./helpers/dyn-t299d";

// T299, the design of a value picked into the Click link: the page of a stored lead offer, tab Card (DESIGN.md).
// Every picture is taken before a fault is planted. On a version that puts the value elsewhere the test says so and goes on.
for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let l: Lead | undefined;
  const lead = async () => { const one = await openLead(width); l = one; await ready(one); return one; };
  afterEach(async () => {
    const old = l;
    l = undefined;
    if (old) check(await old.close(), [], "unexpected requests");
  }, WAIT);
  const end = (name: string, findings: string[]) => {
    print(`T299 | design ${name} | ${width} | ${findings.length ? "WRONG: " + findings.join("; ") : "ok"}`);
    judgeAll(findings);
  };

  it(`T299 design lead-offer-card-values ${width}`, async () => {
    const one = await lead(), screen = "lead-offer-card-values", size = await sizeNow(one), before = await measure(one, size, false, false);
    await openValues(one);
    const findings = await valuesPicture(one, screen);
    findings.push(...await sideways(one), ...judged(`${screen} ${width}`, before, await measure(one, size, true, false)));
    end(screen, findings);
  }, LONG);

  it(`T299 design lead-offer-card-link ${width}`, async () => {
    const one = await lead(), screen = "lead-offer-card-link", size = await sizeNow(one), before = await measure(one, size, false, false), stood = await elements(one);
    const at = LINK.indexOf("example.com/") + "example.com/".length, want = LINK.slice(0, at) + "{utm_source}" + LINK.slice(at);
    await cursor(one, at);
    await pick(one, "UTM source");
    const findings = await afterPick(one, value => value === want, want);
    findings.push(...await pictureOf(boxOf(one), screen), ...tellMoved(one, screen, stood, await elements(one)), ...await sideways(one));
    findings.push(...judged(`${screen} ${width}`, before, await measure(one, size, false, true)));
    findings.push(...await keepBreaks(() => planted(one, size, `${screen} ${width}`)));
    end(screen, findings);
  }, LONG);

  it(`T299 FULLEST lead-offer-card-fullest ${width}`, async () => {
    const one = await lead(), screen = "lead-offer-card-fullest", size = await sizeNow(one), before = await measure(one, size, false, false), stood = await elements(one);
    await cursor(one, LINK.length);
    for (const name of TEN) await pick(one, name);
    const full = (value: string) => value.startsWith(LINK) && /^(\{\w+\}){10}$/.test(value.slice(LINK.length)) && new Set(value.slice(LINK.length).split("}")).size === 11
      && ["{utm_source}", "{utm_campaign}", "{fbclid}", "{sub1}", "{sub3}"].every(t => value.slice(LINK.length).includes(t));
    const findings = await afterPick(one, full, "LINK and the ten values at its end");
    findings.push(...await pictureOf(boxOf(one), screen), ...await wraps(one), ...tellMoved(one, screen, stood, await elements(one)), ...await sideways(one));
    findings.push(...judged(`${screen} ${width}`, before, await measure(one, size, false, true)));
    end(screen, findings);
  }, LONG);
});
