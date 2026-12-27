import { afterAll, beforeAll, describe, it } from "vitest";
import type { Stage } from "./helpers/t39-stage";
import { stores } from "./helpers/t41-stage";
import { PAUSE, TITLE, check, holdDrawings, inlet, newStage, now, openSection, seenAll, typeOut, until, watch, type Kind, type Seen, type Width } from "./helpers/dyn-t156-title";

const orders = ["older reply first", "newer reply first", "older reply cut off halfway"] as const;

for (const width of [390, 1280] as const) describe(width + "px", () => {
  let stage: Stage, stored: { id: string; quote: string };
  beforeAll(async () => { stage = await newStage(); stored = await inlet(stage); }, 60_000);
  afterAll(async () => { await stage?.close(); }, 30_000);
  for (const kind of ["new", "stored"] as const) for (const order of orders) for (const run of [1, 2])
    it(`T156.1 row 1 ${kind} section, ${order}, run ${run}`, () => typing(stage, width, kind, stored, order), 40_000);
});

async function typing(stage: Stage, width: Width, kind: Kind, stored: { id: string; quote: string }, order: typeof orders[number]) {
  const rows = () => JSON.stringify(stage.db.prepare("SELECT * FROM leadgen_sections ORDER BY id").all());
  const before = rows(), { page, title } = await openSection(stage, width, kind, stored);
  try {
    const line = await holdDrawings(page, stage), wrote = stores(page).length;
    await watch(page);
    await title.click();
    if (kind === "stored") await title.selectText();
    const steps = await typeOut(page, PAUSE);
    check(await until(() => line.held.some(h => h.title === PAUSE), 6000), `the edit canvas never asked for the drawing of '${PAUSE}'`, { steps, asked: line.asked() });
    const paused = await now(page);
    steps.push(...await typeOut(page, TITLE.slice(PAUSE.length), PAUSE));
    const second = await until(() => line.held.some(h => h.title === TITLE), 6000);
    const waiting = await now(page), untilReply = await seenAll(page), asked = line.asked();
    // From here on the replies come. All is judged at the end, so that one message holds everything.
    const last = line.held.filter(h => h.title === TITLE), older = line.held.filter(h => h.title !== TITLE);
    const answers: (Seen & { after: string })[] = [];
    const reply = async (list: typeof older, after: string, cut = false) => { for (const h of list) await h.go(cut); answers.push({ after, ...await now(page) }); };
    if (order === "newer reply first") { await reply(last, "newer"); await reply(older, "older"); }
    else { await reply(older, order, order === "older reply cut off halfway"); await reply(last, "newer"); }
    line.stop();
    for (const h of line.held) await h.go();
    await page.waitForTimeout(600);
    const end = await now(page), cuts = await page.evaluate("window.t156cuts"), since = (await seenAll(page)).slice(untilReply.length);
    const all = { steps, paused, waiting, answers, end, asked, replies: line.asked(), cuts, sinceFirstReply: since };
    const same = (s: Seen, words: string) => s.layers.join("|") === words && JSON.stringify(s.canvas) === JSON.stringify([words]);
    const wrong: string[] = [];
    if (!steps.every(s => same(s, s.typed.trim()))) wrong.push("letter by letter: the canvas doesn't show the title once, as Layers does, before a drawing reply");
    if (!same(paused, PAUSE) || !same(waiting, TITLE)) wrong.push("while the drawings are held the canvas doesn't show the title");
    if (!second) wrong.push(`the edit canvas didn't ask for '${TITLE}' while the first reply was held`);
    // canvas null = the frame is loading its next drawing at that moment, nothing to read
    if (since.some(s => s.canvas && !same(s, TITLE)) || !answers.every(s => same(s, TITLE)) || !same(end, TITLE)) wrong.push(`'${TITLE}' doesn't stay when the replies arrive (${order})`);
    check(!wrong.length, wrong.join("; "), all);
    check(await title.inputValue() === TITLE, "the box keeps the title", await title.inputValue());
    if (order === "older reply cut off halfway") check(cuts === older.filter(h => h.state === "cut").length, "SET-UP: every cut reply broke off in the page", all);
    check(stores(page).length === wrote && rows() === before, "typing stores nothing", { sent: stores(page).map(s => s.method + " " + s.path) });
  } finally { await page.close(); }
}
