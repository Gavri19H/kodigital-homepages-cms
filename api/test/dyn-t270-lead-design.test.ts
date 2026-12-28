import { afterEach, describe, it } from "vitest";
import { check, judgeAll, keepBreaks, like, LONG, most, print, typeIn, WAIT } from "./helpers/dyn-t244-offer";
import { BOX, box, create, fresh, look, measure, openWorld, plantedRules, press, stand, stopFaults, tell, win, type World } from "./helpers/dyn-t265-lead";
import { openLead, type Lead } from "./helpers/dyn-t270";
import { cardOf, cuts, fresher, pictureOf, otherRefusal, plantedCard, refusedCard, rename, sizeOf, tellOld } from "./helpers/dyn-t270d";

// T270, the design of a refused Fixed price (bid): the window Create an Offer and the page of a stored lead offer (DESIGN.md).
const LIKE = like(BOX), MOST = most(BOX);

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let w: World | Lead | undefined;
  const open = async () => { const world = await openWorld(width); w = world; return world; };
  const lead = async () => { const l = await openLead(width); w = l; return l; };
  afterEach(async () => {
    const old = w;
    w = undefined;
    if (old) check(await old.close(), [], "unexpected requests");
  }, WAIT);
  const end = (name: string, findings: string[]) => {
    print(`T270 | design ${name} | ${width} | ${findings.filter(Boolean).length ? "WRONG: " + findings.filter(Boolean).join("; ") : "ok"}`);
    judgeAll(findings);
  };

  it(`T270 design lead-offer-new ${width}`, async () => {
    const world = await open(), { page } = world, typed = "0.299,00", findings: string[] = [], what = `lead-offer-new ${width}`;
    await fresh(world, true);
    await typeIn(page, box(page), typed);
    const name = () => page.locator("[data-t270d=caption]").first();
    const parts = async (): Promise<[string, ReturnType<typeof box>][]> => {
      await box(page).evaluate((e: any) => { const l = e.labels[0]; (l.contains(e) ? l.firstElementChild ?? l : l).setAttribute("data-t270d", "caption"); });
      return [["the box", box(page)], ["the box's name", name()], ["Create Offer", create(page)]];
    };
    // Before the refusal its two lines can't stand there yet; every other fault is an old one.
    const before = [...(await measure(box(page), LIKE)).filter(f => !/^no line /.test(f.says)), ...await cuts(await parts())];
    tellOld(what, before);
    const t = await press(world, box(page), typed, LIKE);
    findings.push(tell(world, "design lead-offer-new", t, LIKE, stopFaults(t, LIKE)));
    const after = await measure(box(page), LIKE);
    await look(box(page), LIKE);
    const under = page.locator("[data-t265=under]").first(), top = page.locator("[data-t265=top]").first();
    findings.push(...await pictureOf(await under.count() ? under : box(page), "lead-offer-new"), ...await pictureOf(await top.count() ? top : win(page).getByText("Create an Offer", { exact: true }).first(), "lead-offer-new-top"));
    after.push(...await cuts([...await parts(), ["the line under the box", under], ["the line at the top", top]]));
    if (await box(page).evaluate((e: any) => e.scrollWidth > e.clientWidth + 1)) after.push({ rule: "Look", says: "the amount is cut in its box" });
    findings.push(...fresher(before, after));
    // A version that doesn't stop is red by the lines above; the measures are still proven, on right lines of the test's own.
    const put = await stand(world, t, LIKE, true);
    findings.push(...await keepBreaks(() => plantedRules(box(page), LIKE, put)));
    end("lead-offer-new", findings);
  }, LONG);

  it(`T270 design new-untouched ${width}`, async () => {
    const world = await open();
    await fresh(world);
    end("new-untouched", await pictureOf(box(world.page), "new-untouched"));
  }, LONG);

  it(`T270 design lead-offer-price ${width}`, async () => {
    const l = await lead(), card = cardOf(l), size = await sizeOf(card);
    const findings = await refusedCard(l, card, "0.299,00", LIKE, "lead-offer-price", false);
    // T312.1 restores the real refusal whenever its text changes. After measuring it,
    // plant the faults on an identical copy in the same position, then restore the node.
    const restore = await l.page.locator("[data-insp-host-status][data-t270d=atsave]").evaluateHandle((line: any) => {
      const copy = line.cloneNode(true);
      line.replaceWith(copy);
      return () => copy.replaceWith(line);
    });
    try {
      findings.push(...await keepBreaks(() => plantedCard(card, LIKE, size, "lead-offer-price")));
    } finally {
      await restore.evaluate(putBack => putBack());
      await restore.dispose();
    }
    end("lead-offer-price", findings);
  }, LONG);

  it(`T270 design fullest ${width}`, async () => {
    const l = await lead(), name = "Life insurance leads for the long autumn campaign, second partner, evening hours and weekends, all states";
    await rename(l, name);
    const findings = await refusedCard(l, cardOf(l, name), "90071992547410", MOST, "fullest", false);
    // T303 lets only the name yield space in the single-row offer head.
    const title = l.page.locator(".offer-head > b:visible");
    check(await title.getAttribute("title"), name, "full offer name in the title");
    check(await title.textContent(), name, "full offer name in the heading");
    const ellipsis = await title.evaluate((el: any) => {
      const css = el.ownerDocument.defaultView.getComputedStyle(el);
      return el.scrollWidth > el.clientWidth + 1 && css.textOverflow === "ellipsis" &&
        css.overflowX === "hidden" && css.whiteSpace === "nowrap" && el.scrollHeight <= el.clientHeight + 1;
    });
    end("fullest", findings.filter(f => !(ellipsis && f === "Look: the offer's name is not whole: its own words are cut")));
  }, LONG);

  it(`T270 design price-untouched ${width}`, async () => {
    const l = await lead();
    end("price-untouched", await pictureOf(cardOf(l).box, "price-untouched"));
  }, LONG);

  // Only told and pictured: how another refusal than the price's stands at SAVE.
  it(`T270 design price-empty ${width}`, async () => { await otherRefusal(await lead()); }, LONG);
});
