// T338, reviewer 2: what only a browser can settle after repair 1. Every line begins "T338 | REV2 |". Not part of the build.
// Saved before, exact cards: NOW, BEFORE the repair (attribute taken off), and where justify-self does nothing outside a grid.
import { openWith, register, type Job } from "./helpers/dyn-t338-row";
import type { Obj } from "./helpers/dyn-t226-page";

const jobs: Job[] = [];
const small = (c: Obj) => { c.design_overrides = { ...c.design_overrides, size: { width: "s" } }; };
const kinds: [string, number, (c: Obj) => void][] = [
  ["Width Small, cards 160", 160, small],
  ["Width Small, cards 240", 240, small],
  ["layout.width s, cards 160", 160, c => { delete c.design_overrides?.size; c.layout.width = "s"; }],
];
for (const part of ["choice", "multi-select", "picture-answers"]) for (const [kind, card, change] of kinds)
  jobs.push({ name: `REV2 ${part} ${kind}`, part, address: "style/more-style/alignment", async run(r) {
    const measure = r.measure.bind(r);
    let name = "";
    r.measure = async (page: any, where: string) => {
      const seen = await page.evaluate(() => {
        const w = globalThis as any, d = w.document, g = d.querySelector("[data-lg-side]");
        if (!g) return "no data-lg-side";
        const box = (e: any) => { const b = e.getBoundingClientRect(); return `${Math.round(b.left)}+${Math.round(b.width)}`; };
        const now = () => `group ${box(g)} cards ${[...g.querySelectorAll(":scope > button")].slice(0, 3).map(box).join(" ")} page ${d.documentElement.scrollWidth}`;
        const side = g.getAttribute("data-lg-side"), a = now();
        g.removeAttribute("data-lg-side"); const b = now(); g.setAttribute("data-lg-side", side);
        g.style.setProperty("justify-self", "auto", "important"); const c = now(); g.style.removeProperty("justify-self");
        return `in ${box(g.parentElement)} ${g.parentElement.className} ${w.getComputedStyle(g.parentElement).display} | NOW ${a} | BEFORE ${b} | NO JUSTIFY-SELF ${c}`;
      }).catch((e: any) => "FAILED " + String(e.message).slice(0, 200));
      process.stdout.write(`T338 | REV2 | ${part} | ${name} | ${seen}\n`);
      return measure(page, where);
    };
    for (const align of ["start", "end"]) {
      const b = structuredClone(r.f.clean), c = b.content_json.components[1];
      delete c.look;
      c.layout = { align };
      c.props.dyn = { ...c.props.dyn, choice_look: { ...c.props.dyn?.choice_look, card_width: card } };
      change(c);
      name = `${kind}, ${align}, editor`;
      await openWith(r, b);
      for (const width of [390, 1280]) { name = `${kind}, ${align}, ${width}`; await r.page(width).catch((e: any) => process.stdout.write(`T338 | REV2 | ${part} | ${name} | STOPPED ${String(e.message).slice(0, 150)}\n`)); }
    }
  } });
register(jobs);
