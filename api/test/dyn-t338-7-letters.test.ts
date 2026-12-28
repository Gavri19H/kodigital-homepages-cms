// T338, test D: what no live page may lose by a letter. A Headline or Subheadline without an own width, and a Text, are drawn as on the
// start version: the markup with its style attributes and every computed style that decides the place are compared as text, not within a pixel.
import { toTop } from "./helpers/dyn-t247-pieces";
import { body, openWith, register, show, stands, standsStill, STORED, WIDTHS, type Job, type Placed } from "./helpers/dyn-t338-row";
import { MARKUP, PLACED } from "./helpers/dyn-t338-letters";
import type { Obj } from "./helpers/dyn-t226-page";

const STYLES = ("display position float left right top bottom width min-width max-width height min-height max-height box-sizing margin-left margin-right margin-top margin-bottom "
  + "padding-left padding-right padding-top padding-bottom text-align direction white-space align-self justify-self align-items justify-items justify-content flex order grid-column translate transform").split(" ");

/** An id the store makes up anew in every run, as lgs_01MAZ3TX0P7CX9CQVXVBSXNZJC: one fixed word here and in the table. */
const MADE_UP = /\b([a-z]+)_[0-9A-HJKMNP-TV-Z]{26}\b/g;

/** The part and the boxes around it up to its row or its third parent: their tags as they stand in the page, and what places them. */
async function letters(r: Placed, width: number): Promise<{ markup: string; placed: string }> {
  await r.visit(width);
  const page = r.visitors.get(width);
  if (!page) throw new Error("no open visitor's page at " + width);
  const own = `[data-question-id="${r.f.q}"],[data-lg-dyn-id="${r.f.q}"]`;
  await toTop(page.locator(own).first());
  const read = () => page.evaluate(({ own, styles }) => {
    const w = globalThis as any, d = w.document, n = (v: number) => Math.round(v * 10) / 10;
    const self = [...d.querySelectorAll(own)].find((e: any) => e.checkVisibility() && e.getBoundingClientRect().width > 0);
    if (!self) throw new Error("the part is not on the page: " + d.body.innerText.slice(0, 200));
    const chain = [self];
    while (chain.length < 4 && !chain.at(-1).matches(".lg-el-row") && chain.at(-1).parentElement !== d.body) chain.push(chain.at(-1).parentElement);
    const outer = chain.at(-1).getBoundingClientRect(), tag = (e: any) => e.cloneNode(false).outerHTML.replace(/<\/[^>]*>$/, "");
    const place = (e: any) => { const c = w.getComputedStyle(e), b = e.getBoundingClientRect();
      return `[${n(b.x)},${n(b.y - outer.y)} ${n(b.width)}x${n(b.height)}] ` + styles.map((s: string) => `${s}:${c.getPropertyValue(s)}`).join(";"); };
    return { markup: [...chain.slice(1).reverse().map(tag), self.outerHTML].join("\n"), placed: chain.reverse().map(place).join("\n") };
  }, { own, styles: STYLES });
  // The last drawing: it stands still, and reads the same twice in a row.
  await standsStill(page);
  let last = await read();
  for (let i = 0; i < 12; i++) { await page.waitForTimeout(200); const now = await read(); if (JSON.stringify(now) === JSON.stringify(last)) break; last = now; }
  return { markup: last.markup.replaceAll(r.f.q, "THE-PART").replace(MADE_UP, "$1_MADE-UP-ID"), placed: last.placed };
}
/** The first letter that differs, with a little of what stands around it. */
function first(was: string, now: string) {
  let i = 0; while (i < was.length && was[i] === now[i]) i++;
  const at = (t: string) => JSON.stringify(t.slice(Math.max(0, i - 60), i + 60));
  return [at(was), at(now)] as const;
}
function judge(say: Parameters<Job["run"]>[1], table: Record<string, string>, kind: string, key: string, now: string) {
  process.stdout.write(`T338 | LETTERS | ${kind} | ${key} | ${JSON.stringify(now)}\n`);
  const was = table[key];
  if (was === undefined) { say.is(false, `${kind} of ${key}`, "the start version's letters", "not in the table"); return; }
  const [a, b] = was === now ? ["the start version's letters", "the same"] : first(was, now);
  say.is(was === now, `${kind} of ${key}`, a, b);
}
async function compare(r: Placed, say: Parameters<Job["run"]>[1], name: string, b: Obj) {
  r.body = b; await r.seed(b);
  const seen = { 390: await letters(r, 390), 1280: await letters(r, 1280) };
  judge(say, MARKUP, "markup", name, seen[390].markup);
  say.is(seen[390].markup === seen[1280].markup, `markup of ${name}, the same at both widths`, "the same", first(seen[390].markup, seen[1280].markup)[1]);
  for (const w of WIDTHS) judge(say, PLACED, "placed", `${name} ${w}`, seen[w].placed);
}
/** The part's stored widths, as an older section and as the newer panel hold them. */
const OWN: [name: string, put: (c: Obj) => void][] = [
  ["size s", c => { c.design_overrides = { size: { width: "s" } }; }],
  ["layout s", c => { c.layout = { ...c.layout, width: "s" }; }],
  ["look 120px", c => { c.look = { ...c.look, input: { ...c.look?.input, "size.width": "120px" } }; }],
];
const part_ = (r: Placed, b: Obj) => (b.content_json.components as Obj[]).find(c => c.question_id === r.f.q)!;
const NO_THEME = { version: 1 };
const FORMS = ["alone", "row"] as const;

const jobs: Job[] = [];
// The jobs of one part run in this order: the ones without a saved theme change the funnel of their part and come last.
jobs.push({ name: "T338 letters: a Subheadline with an own Width stands at its side 390 1280", part: "subheadline", address: "style/alignment", async run(r, say) {
  await openWith(r, body("subheadline", "alone", r.f.clean));
  const how = await r.narrow();
  say.is(!!how, "narrower through its own Width", "a Width control that saves", how || "none");
  if (!how) return;
  say.say(`${how}; stored ${JSON.stringify(await r.component())}`);
  for (const choice of ["Left", "Right"]) {
    await r.pick(choice); await r.save(); await r.reload();
    const picked = await r.picked(), c = await r.component();
    say.is(picked.join() === choice, `${choice}: picked after the reload`, choice, picked);
    say.is(c.layout?.align === STORED[choice], `${choice}: stored`, STORED[choice], c.layout ?? null);
    for (const w of WIDTHS) {
      const canvas = await r.drawnAs(w, s => stands(s).includes(choice)), page = await r.page(w);
      say.is(stands(canvas).includes(choice), `${choice}: canvas ${w}`, `${choice}, its box`, show(canvas));
      say.is(stands(page).includes(choice), `${choice}: visitor ${w}`, `${choice}, its box`, show(page));
    }
  }
} });
for (const theme of ["saved theme", "no theme"] as const) {
  for (const part of ["headline", "subheadline"]) jobs.push({ name: `T338 letters: ${part} without an own width, ${theme} 390 1280`, part, address: "style/alignment", async run(r, say) {
    if (theme === "no theme") await r.w.s.send("PUT", `/funnels/${r.f.funnel}/theme`, { theme_json: NO_THEME });
    for (const form of FORMS) for (const a of ["absent", "start", "center", "end"])
      await compare(r, say, `${part} ${theme} ${form} ${a}`, body(part, form, r.f.clean, a === "absent" ? {} : { align: a }));
  } });
  jobs.push({ name: `T338 letters: text with an own width, ${theme} 390 1280`, part: "text", address: "style/alignment", async run(r, say) {
    if (theme === "no theme") await r.w.s.send("PUT", `/funnels/${r.f.funnel}/theme`, { theme_json: NO_THEME });
    for (const form of FORMS) for (const [own, put] of OWN) for (const a of ["start", "end"]) {
      const b = body("text", form, r.f.clean, { align: a }); put(part_(r, b));
      await compare(r, say, `text ${theme} ${form} ${own} ${a}`, b);
    }
  } });
}
register(jobs);
