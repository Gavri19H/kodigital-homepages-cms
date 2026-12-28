// T338, test C, part 3: "Leave alone". What was saved before draws as on the start version (the table BEFORE in the helper).
import { aligns, badge, before, body, CASES, openWith, register, same, show, stands, WIDTHS, type Job, type Placed, type Stand } from "./helpers/dyn-t338-row";
import type { Obj } from "./helpers/dyn-t226-page";

const jobs: Job[] = [];
const parts = CASES.filter(([n]) => n !== 5);
const both = async (r: Placed, b: Obj) => { r.body = b; await r.seed(b); return { 390: await r.page(390), 1280: await r.page(1280) } as Record<number, Stand>; };
const align = (a: string) => a === "absent" ? {} : { align: a };

for (const [, part, address] of parts) jobs.push({ name: `T338 stays: ${part} saved before`, part, address, async run(r, say) {
  for (const form of ["alone", "row"] as const) for (const a of ["absent", "start", "center", "end"]) {
    const s = await both(r, body(part, form, r.f.clean, align(a)));
    for (const w of WIDTHS) before(say, `${part} ${form} ${a} ${w}`, s[w]!);
  }
  if (part === "trust") {
    r.textForm = true;
    for (const form of ["alone", "row"] as const) for (const a of ["absent", "start", "center", "end"]) {
      const s = await both(r, body(part, form, badge(r.f.clean), align(a)));
      for (const w of WIDTHS) before(say, `trust text ${form} ${a} ${w}`, s[w]!);
    }
    r.textForm = false;
  }
  // A value no list has, as an older section can hold it: put straight into the store, a Save refuses it.
  const b = body(part, "alone", r.f.clean, { align: "left" });
  r.w.s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(b.content_json), r.f.id);
  for (const w of WIDTHS) before(say, `${part} alone unknown ${w}`, await r.page(w));
} });

jobs.push({ name: "T338 stays: a part as wide as its place", part: "dropdown", address: CASES[2]![2], async run(r, say) {
  const plain = await both(r, body("dropdown", "alone", r.f.clean, { width: "full" }));
  for (const a of ["start", "center", "end"]) {
    const s = await both(r, body("dropdown", "alone", r.f.clean, { width: "full", align: a }));
    for (const w of WIDTHS) say.is(stands(s[w]!)[0] === "no room" && same(s[w]!, plain[w]!), `${a} moves nothing ${w}`, show(plain[w]!), show(s[w]!));
  }
} });

jobs.push({ name: "T338 stays: Auto of a Picture", part: "picture", address: CASES[8]![2], async run(r, say) {
  for (const form of ["alone", "row"] as const) {
    await openWith(r, body("picture", form, r.f.clean));
    const picked = await r.picked(), first = { 390: await r.page(390), 1280: await r.page(1280) } as Record<number, Stand>;
    say.is(picked.join() === "Auto", `${form}: picked with nothing stored`, "Auto", picked);
    await r.pick("Right"); await r.save();
    await r.pick("Auto"); await r.save(); await r.reload();
    const c = await r.component();
    say.is((await r.picked()).join() === "Auto" && !Object.keys(aligns(c)).length, `${form}: Auto after Right`, "Auto, nothing stored", { picked: await r.picked(), layout: c.layout ?? null });
    for (const w of WIDTHS) { const s = await r.page(w); say.is(same(s, first[w]!), `${form}: Auto draws as at first ${w}`, show(first[w]!), show(s)); }
  }
} });

/** Every choice of a control that must stay: picked, saved, reloaded, and its numbers for the table. */
async function every(r: Placed, say: Parameters<Job["run"]>[1], name: string, only?: string[]) {
  const choices = await r.choices();
  say.say(`${name}: choices offered ${choices.join(" / ")}`);
  for (const c of choices.filter(c => !only || only.includes(c))) {
    const was = await r.picked();
    await r.pick(c);
    if (was.join() !== c && !await r.saveButton.isDisabled()) await r.save();
    await r.reload();
    const picked = await r.picked();
    say.is(picked.join() === c, `${name}: ${c} picked after the reload`, c, picked);
    for (const w of WIDTHS) before(say, `${r.part} ${name} ${c} ${w}`, await r.page(w));
  }
  return choices;
}
jobs.push({ name: "T338 stays: Not set and Stretch of a Card", part: "card", address: CASES[0]![2], async run(r, say) {
  await openWith(r, body("card", "alone", r.f.clean, { width: "m" }));
  const offered = await every(r, say, "Alignment", ["Not set", "Stretch"]);
  for (const c of ["Not set", "Stretch"]) if (!offered.includes(c)) say.say(`NOT HERE: Card offers no '${c}', only ${offered.join(" / ")}`);
} });

// Their controls are not in rows.csv: found in the open panel by the words on them.
async function named(r: Placed, label: string): Promise<string | null> {
  const words = label === "Box text" ? ["Box text", "Text in the box"] : [label];
  const read = () => r.entryBox.evaluate((e: any, words: string[]) => {
    const f = [...e.querySelectorAll("[data-insp-control],[data-look-key]")].filter((f: any) => f.checkVisibility() && f.getBoundingClientRect().height)
      .find((f: any) => [...f.querySelectorAll("label,legend,span,div,b,strong,h4,h5")].some((t: any) => !t.children.length && words.includes(t.textContent.trim())));
    return f ? f.getAttribute("data-look-key") ? "look:" + f.getAttribute("data-look-key") : f.getAttribute("data-insp-control") : null;
  }, words) as Promise<string | null>;
  await r.folds(async () => !!await read());
  return read();
}
for (const [part, label] of [["text", "Alignment"], ["in-page-progress", "Alignment"], ["iconlist", "Alignment"], ["loading-steps", "Alignment"], ["rating", "Alignment"],
  ["choice", "Answer text"], ["multi-select", "Answer text"], ["picture-answers", "Answer text"], ["dropdown", "Box text"], ["number", "Box text"]] as const) {
  jobs.push({ name: `T338 stays: ${label} of ${part}`, part, address: "style/none", async run(r, say) {
    r.key = "";
    await openWith(r, body(part, "alone", r.f.clean));
    const id = await named(r, label);
    if (!id) { say.say(`NOT HERE: no '${label}' in the panel of ${part}: ${await r.p.locator(`[data-insp-entry="part-${part}"]`).first().evaluate((e: any) => [...e.querySelectorAll("[data-insp-control]")].map((f: any) => f.dataset.inspControl.split("/").slice(1).join("/")).join(", ").slice(0, 1200))}`); return; }
    if (id.startsWith("look:")) r.key = id.slice(5); else r.address = id.split("/").slice(1).join("/");
    await r.open();
    if (!(await r.choices()).length) { say.say(`NOT HERE: '${label}' of ${part} (${id}) is no list of choices: ${(await r.control.innerText()).replace(/\s+/g, " ").slice(0, 200)}`); return; }
    await every(r, say, label);
  } });
}

// Last: it changes the theme of the Title's own funnel.
jobs.push({ name: "T338 stays: a Title's lines with, without a saved theme and on a dark page", part: "headline", address: CASES[3]![2], async run(r, say) {
  const themes: [string, Obj | null][] = [["saved theme", null], ["no theme", { version: 1 }],
    ["dark page", { version: 1, palette: { page_background: "#101418", card_background: "#101418", text_primary: "#ffffff" } }]];
  for (const [name, theme] of themes) {
    if (theme) await r.w.s.send("PUT", `/funnels/${r.f.funnel}/theme`, { theme_json: theme });
    for (const a of ["absent", "start", "center", "end"]) {
      const s = await both(r, body("headline", "alone", r.f.clean, align(a)));
      for (const w of WIDTHS) before(say, `headline ${name} ${a} ${w}`, s[w]!);
    }
  }
} });
register(jobs);
