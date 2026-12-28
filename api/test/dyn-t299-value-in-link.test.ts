import { describe, expect, it } from "vitest";
import { print, type Width } from "./helpers/dyn-t244-offer";
import { showPartner } from "./helpers/dyn-t270";
import { settle } from "./helpers/dyn-t270-pieces";
import { again, BACKUP, backupBox, BOX, byHand, cursor, LINK, onServer, openOffer, OTHER, pick, pickFaults, plant, refusal, refusedFaults, save, seen, storedFaults, storedPlants, textFault, typeAll, type Offer, type Want } from "./helpers/dyn-t299";

// T299.1: the picked value stands in the visible Click link where the cursor was, and Save sends it. Where a pick fails, the finding is kept,
// the page is brought by hand to what a right pick leaves, and the row goes on.
const q = (value: unknown) => JSON.stringify(value);
const atEnd = (value: string, before = LINK): Want => ({ text: before + value, at: before.length + value.length, value, before });
async function trial(width: Width, row: string, run: (o: Offer) => Promise<string[]>) {
  const o = await openOffer(width);
  let bad: string[] = [], noise: string[] = [];
  try { bad = await run(o); } finally { noise = await o.l.close(); }
  print(`T299 | ${row} | ${width} | ${bad.length ? "RED" : "RIGHT"} | ${q(bad)} | at the close ${q(noise).slice(0, 500)}`);
  expect(bad).toEqual([]);
}
/** One pick, judged. */
async function picked(o: Offer, name: string, want: Want): Promise<string[]> {
  await pick(o, name);
  const s = await seen(o), bad = pickFaults(s, want);
  print(`T299 | pick ${name} | ${o.width} | ${q(s)} | ${q(bad)}`);
  return bad.map(one => `PICK ${name}: ${one}`);
}

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  it(`T299.1 row 1 ${width}: at the cursor, X behind it, SAVE, reload`, () => trial(width, "row 1", async o => {
    const value = "{utm_source}", at = LINK.indexOf("c?cid"), cut = (put: string) => LINK.slice(0, at) + put + LINK.slice(at);
    const want: Want = { text: cut(value), at: at + value.length, value, before: LINK }, typed = cut(value + "X");
    await cursor(o, at);
    const bad = await picked(o, "UTM source", want);
    await o.page.keyboard.type("X");
    const x = await seen(o);
    if (x.text !== typed) bad.push(`X doesn't stand right behind the value: BOX ${q(x.text)}`);
    if (bad.length) { await byHand(o, want.text, want.at); await o.page.keyboard.type("X"); }
    const no = await save(o);
    if (no) bad.push(no);
    bad.push(...await storedFaults(o, typed));
    const said = await refusal(o);
    if (said) bad.push("SAVE was refused: " + said);
    bad.push(...await storedPlants(o, typed));
    await again(o);
    const after = await seen(o);
    if (after.text !== typed || after.backup !== BACKUP) bad.push(`after the reload BOX ${q(after.text)}, Backup click link ${q(after.backup)}`);
    const put = async (text: string, to: number) => { await BOX(o).fill(text); await cursor(o, to); }, right = () => put(want.text, want.at), read = async () => pickFaults(await seen(o), want);
    await right();
    bad.push(...await plant(o, "the value at the front", "the value stands at the front of the text", read, () => put(value + LINK, value.length), right));
    bad.push(...await plant(o, "the value put in twice", "the value was put in twice", read, () => put(cut(value + value), want.at + value.length), right));
    return bad;
  }));

  it(`T299.1 row 2 ${width}, never touched: at the end`, () => trial(width, "row 2 never touched", async o =>
    [...await picked(o, "UTM source", atEnd("{utm_source}")), ...await storedFaults(o, LINK, 0)]));
  it(`T299.1 row 2 ${width}, marked text: in its place`, () => trial(width, "row 2 marked text", async o => {
    const old = "{click_id}", value = "{fbclid}", from = LINK.indexOf(old);
    await cursor(o, from, from + old.length);
    return [...await picked(o, "Facebook click ID", { text: LINK.replace(old, value), at: from + value.length, value, before: LINK }), ...await storedFaults(o, LINK, 0)];
  }));
  it(`T299.1 row 2 ${width}, twice: one behind the other`, () => trial(width, "row 2 twice", async o => {
    await cursor(o, LINK.length);
    const first = await picked(o, "Sub ID 1", atEnd("{sub1}"));
    return [...first, ...await picked(o, "Sub ID 1", atEnd("{sub1}", LINK + "{sub1}")), ...await storedFaults(o, LINK, 0)];
  }));
  it(`T299.1 row 2 ${width}, cursor in Backup click link: at the end of BOX`, () => trial(width, "row 2 cursor in Backup click link", async o => {
    const want = atEnd("{sub3}");
    await backupBox(o).click();
    const bad = [...await picked(o, "Sub ID 3", want), ...await storedFaults(o, LINK, 0)];
    if (bad.length) await byHand(o, want.text);
    const back = (text: string) => async () => { await backupBox(o).fill(text); await cursor(o, want.at); };
    bad.push(...await plant(o, "Backup click link changed, page", "Backup click link changed on the page", async () => pickFaults(await seen(o), want), back(OTHER), back(BACKUP)));
    return bad;
  }));

  it(`T299.1 row 3 ${width}: the value alone is refused, then the whole link is stored`, () => trial(width, "row 3", async o => {
    const only: Want = { text: "{click_id}", at: 10, value: "{click_id}", before: "" }, want = atEnd("{sub1}");
    await typeAll(o, "");
    await BOX(o).press("Backspace");
    if (await BOX(o).inputValue()) throw new Error("STEP: BOX isn't empty");
    const bad = await picked(o, "Click ID", only);
    if (bad.length) await byHand(o, only.text);
    let no = await save(o);
    if (no) bad.push("first SAVE: " + no);
    const read = () => refusedFaults(o, only.text);
    print(`T299 | first SAVE | ${width} | answers ${q(o.replies)} | at SAVE ${q(await refusal(o))}`);
    bad.push(...(await read()).map(one => "first SAVE: " + one));
    bad.push(...await plant(o, "BOX emptied by the refusal", "BOX was emptied by the refusal", read, () => BOX(o).fill(""), () => BOX(o).fill(only.text)));
    await typeAll(o, LINK);
    bad.push(...textFault(await BOX(o).inputValue(), { ...only, text: LINK }));
    const second = await picked(o, "Sub ID 1", want);
    bad.push(...second);
    if (second.length) await byHand(o, want.text);
    o.from = o.l.sent.length;
    no = await save(o);
    if (no) bad.push("second SAVE: " + no);
    bad.push(...(await storedFaults(o, want.text)).map(one => "second SAVE: " + one));
    const left = await refusal(o);
    if (left) bad.push("a refusal is left after the second SAVE: " + left);
    return bad;
  }));

  it(`T299.1 row 4 ${width}: a pick and a choice on Partner in one SAVE`, () => trial(width, "row 4", async o => {
    const want = atEnd("{utm_campaign}"), bad = await picked(o, "UTM campaign", want);
    if (bad.length) await byHand(o, want.text);
    const old = new Map(await onServer(o));
    await showPartner(o.l);
    // T288 draws the Partner price choices as labels over zero-size inspector radios.
    const label = o.page.locator('[data-insp-tab="Partner"] label:visible').filter({ hasText: /^\s*Fixed, sends lead\s*$/ });
    const choice = label.locator('input[type="radio"][value="request_static_bid"]');
    const first = await choice.isChecked({ timeout: 5_000 });
    if (first) throw new Error("STEP: the choice stood already");
    await label.click();
    await settle(o.page);
    const now = await choice.isChecked({ timeout: 5_000 });
    expect(now, "Fixed, sends lead after the press").toBe(true);
    const no = await save(o), said = await refusal(o);
    if (no) bad.push(no);
    if (said) bad.push("SAVE was refused: " + said);
    bad.push(...await storedFaults(o, want.text));
    const saved = await onServer(o);
    const mode = new Map(saved);
    if (mode.get("/calls_provider_api") !== true || mode.get("/bid_source") !== "static") bad.push("the stored mode is not fixed price with a partner request");
    const changed = saved.filter(([path, value]) => old.get(path) !== value && !/_at$/.test(path) && !path.endsWith("/" + o.linkKey));
    await o.page.reload();
    await settle(o.page);
    await showPartner(o.l);
    const after = await choice.isChecked({ timeout: 5_000 });
    print(`T299 | the choice | ${width} | before ${first}, pressed ${now}, after the reload ${after} | changed on the server ${q(changed).slice(0, 700)}`);
    if (!after || !changed.length) bad.push(`the choice isn't stored: after the reload ${after}, changed on the server ${q(changed)}`);
    return bad;
  }));
});
