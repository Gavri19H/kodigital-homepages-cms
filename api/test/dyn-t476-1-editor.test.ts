import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder";
import { popupQuestionOf } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { sectionControl } from "./dyn-section-control";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { ROOT, closePages, measure, WIDTHS } from "./helpers/dyn-look-p05-draw";
import { lookFixture } from "./helpers/dyn-look-places";
import { add, done, inWorld, isOpen, planStart, saveAll, says, set, store, toList } from "./helpers/dyn-t129-page";

describe("piece 9", () => {
  for (const width of WIDTHS) it(`T476.1-14 P10:R8-048 first connector on the older engine needs warning and confirmation ${width}`,
    { timeout: 60_000 }, () => inWorld(width, { older: true }, async (w, page) => {
      await add(page, "Amplitude");
      await set(page, /^name$/i, "Pine");
      await done(page);
      if (await isOpen(page)) await store(page);
      if (!w.writes.length) { await planStart(page); await toList(page); await saveAll(page); }
      const words = (await says(page)).join(" ");
      expect.soft(w.stored().connectors, "Saved without accepting engine switch, expected nothing stored").toHaveLength(0);
      expect.soft(words.match(/switches the page to the new (page )?engine/i)?.[0],
        `Saved Pine, saw ${words.slice(-180)}, expected engine switch warning`).toBeTruthy();
      const confirm = page.getByRole("button", { name: /confirm|switch.*engine/i });
      expect.soft(await confirm.count(), "Saved Pine, expected confirmation").toBe(1);
      if (await confirm.count() === 1) {
        await confirm.click();
        await expect.poll(() => w.stored().connectors.length).toBe(1);
      }
    }));
});

function drawing({ roots }: { roots: string[] }) {
  return roots.map(root => {
    const el = document.querySelector(root);
    if (!el) return null;
    const img = el.querySelector("img");
    const children = [...el.querySelectorAll(".lg-text-body")].map(c => c.getBoundingClientRect());
    const adjacent = children.length === 2 && children[0]!.right <= children[1]!.left &&
      Math.abs(children[0]!.top - children[1]!.top) < 2;
    return { view: [[el.getAttribute("data-question-key") ?? "", img ? getComputedStyle(img).objectFit : "",
      String(adjacent), el.outerHTML]] };
  });
}

for (const [i, width] of WIDTHS.entries()) describe("piece " + (10 + i), () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); });
  afterAll(async () => { await editor?.stop(); await closePages(); });
  const field = (id: string) => editor.page.locator('[data-insp-control="'+id+'"]').first();
  async function change(entry: string, tab: string, leaf: string, value: Parameters<typeof sectionControl>[1],
    check: (node: Obj) => unknown, expected: unknown, surface: (view: string[]) => boolean) {
    const id = entry + "/" + leaf;
    await editor.open(entry, width);
    await editor.tab(tab);
    await sectionControl(field(id), value);
    await editor.save();
    const saved = editor.part(entry);
    expect.soft(check(saved), `Set ${id}, stored ${check(saved)}, expected ${expected}`).toEqual(expected);
    await editor.open(entry, width);
    await editor.tab(tab);
    await sectionControl(field(id));
    const panel = await field(id).evaluate(el => [...el.querySelectorAll("input,select,button[aria-pressed=true],option:checked")]
      .map(e => (e as HTMLInputElement).type === "checkbox" ? String((e as HTMLInputElement).checked) :
        [(e as HTMLInputElement).value, e.textContent].join(" ")).join(" "));
    const shown = typeof value === "string" ? value : value && "fill" in value ? value.fill : "true";
    expect.soft(panel, `Reopened ${id}, expected ${shown}`).toContain(shown);
    const result: Obj = await measure([ROOT(saved.question_id)], lookFixture({ parts: [saved] }), drawing);
    for (const place of ["canvas","page"]) {
      const view = result[place+" "+width]?.[0]?.view?.[0];
      expect.soft(!!view && surface(view), `Set ${id}, ${place} saw ${JSON.stringify(view)?.slice(0,180)}, expected ${expected}`).toBe(true);
    }
  }
  async function checkEach(actions: Record<string, () => Promise<void>>) {
    const errors: string[] = [];
    for (const [name, action] of Object.entries(actions)) try { await action(); }
    catch (e) { errors.push(name + " " + String(e).replace(/\s+/g," ").slice(0,220)); }
    expect(errors.length, errors.join(" | ")).toBe(0);
  }
  it(`T476.1-16 P10:R8-143 address, Contact, name and picture controls ${width}`, async () => {
    await checkEach({
      address: () => change("part-address","Animation","animation/when-the-lookup-fills-the-boxes","Fade",
        n => n.props.dyn?.answer_motion?.lookup_fills_boxes,"fade", v => /address/i.test(v[3]!)),
      reporting: () => change("part-contact","Action","action/name-in-reports",{fill:"visitor_contact"},
        n => n.question_key,"visitor_contact",v => v[0] === "visitor_contact"),
      letters: () => change("part-name","Content","content/letters-only-the-cms-letters-rule",
        {toggle:"Letters only (the CMS letters rule)",on:true},n => n.props.pattern_preset,"letters_only",v => /letters/.test(v[3]!)),
      picture: async () => {
        await change("part-picture","Content","content/show","Picture",n => n.props.source,"media",v => !!v[1]);
      },
      fit: () => change("part-picture","Style","style/fit","Whole picture",n => n.props.image_fit,"contain",v => v[1] === "contain"),
      tools: async () => {
        const entry = "part-contact", children = editor.part(entry).children;
        await editor.open(entry,width);
        await editor.tab("Content");
        const tools = field(entry+"/content/group-tools");
        await sectionControl(tools);
        await tools.getByRole("button",{name:"Ungroup"}).click();
        await editor.save();
        const saved = editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(editor.ids.sections[entry]!) as Obj;
        const parts = JSON.parse(saved.content_json).components;
        expect(parts.slice(1,1+children.length), "Ungroup and save must retain each contact answer").toEqual(children);
        const drawn: Obj = await measure(children.map((c: Obj) => ROOT(c.question_id)),lookFixture({parts:parts.slice(1,1+children.length)}));
        for (const place of ["canvas","page"]) expect(drawn[place+" "+width].filter(Boolean)).toHaveLength(children.length);
      },
    });
  }, 190_000);

  it(`T476.1-20 P10:R8-169 pop-up question, Picture fit and side-by-side Group stats ${width}`, async () => {
    await checkEach({
      popup: async () => {
        const entry = "part-choice", sid = editor.ids.sections[entry]!;
        editor.db.prepare("UPDATE leadgen_sections SET display_mode='popup' WHERE public_id=?").run(sid);
        const read = () => editor.db.prepare("SELECT display_mode,content_json FROM leadgen_sections WHERE public_id=?").get(sid) as Obj;
        const first = popupQuestionOf(JSON.parse(read().content_json));
        expect(first?.qid).toBe(editor.part(entry).question_id);
        await editor.open(entry,width);
        await editor.tab("Content");
        const label = field(entry+"/content/question-label");
        await sectionControl(label,{fill:"Which goal comes first?"});
        await editor.save();
        expect(read().display_mode).toBe("popup");
        expect(editor.part(entry).props.label).toBe("Which goal comes first?");
        await editor.open(entry,width);
        await editor.tab("Content");
        expect(await label.locator("input,textarea").first().inputValue()).toBe("Which goal comes first?");
      },
      fit: () => change("part-picture","Style","style/fit","Fill the box",n => n.props.image_fit,"cover",v => v[1] === "cover"),
      group: async () => {
        const entry = "part-group", group = editor.part(entry);
        group.children = ["8 km","92%"].map((text,j) => ({type:"TextBlock",question_id:"stat_"+j,props:{role:"body",text}}));
        group.props = {...group.props,direction:"vertical"};
        editor.setPart(entry,group);
        await change(entry,"Style","style/direction","Side by side",n => n.props.direction,"horizontal",v => v[2] === "true");
      },
    });
  }, 190_000);
});
