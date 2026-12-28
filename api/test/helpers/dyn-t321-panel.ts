import type { Page } from "./t39-stage";
import { area, inventory, show, tabNames, unfoldAll, views, type Words } from "./dyn-t239";
import { settle } from "./dyn-t239-pieces";

export type Findings = Map<number, string[]>;
const count = (s: string) => s.trim().split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
export const positions = {
  "place.align": "Element alignment", "place.offset_x": "Move across",
  "place.offset_y": "Move down", "place.self": "Place in row",
  "place.content_align": "Content alignment", "place.bleed": "Edge to edge"
};
export const hintSelector = ".form-hint,.form-help,.studio-muted-note,[data-m03-note],[data-r6p09-nudge],[data-l5-timeline-speed]";

async function hints(p: Page) {
  return area(p).locator(hintSelector).filter({visible:true}).evaluateAll((els:any[]) =>
    els.filter(e => !els.some(other => other !== e && other.contains(e)) &&
      !e.closest('[role=alert],[data-insp-rule-summary],[data-reqcond-sentence]'))
      .map(e => String(e.innerText).trim()).filter(Boolean));
}

// A placeholder, title or aria-label alone leaves a blank box unidentified on screen.
export async function blankNames(p: Page) {
  return area(p).locator('input:not([type=hidden],[type=button],[type=submit],[type=color],[type=radio],[type=checkbox],[type=range]),textarea,select')
    .filter({visible:true}).evaluateAll((els:any[]) => {
      const named = (e:any) => e?.checkVisibility() && e.offsetWidth > 2 && e.offsetHeight > 2 && e.innerText.trim();
      const output:string[] = [];
      for (const el of els) {
        if ([...el.labels || []].some(named)) continue;
        const id = el.getAttribute("aria-labelledby");
        if (id && id.split(/\s+/).some((s:string) => named(el.ownerDocument.getElementById(s)))) continue;
        const place = el.closest("[data-insp-control],[data-look-key]");
        const field = el.closest("[data-choice-cell],.m07-row,.form-group,[data-look-key],[data-insp-control],label,td");
        if (field) {
          const cells = [...field.querySelectorAll("input:not([type=hidden],[type=checkbox],[type=radio]),textarea,select")]
            .filter(x => x.checkVisibility() && x.offsetWidth);
          const labels = [...field.querySelectorAll("label,.form-label,[data-part-caption],.m07-answer,legend,[data-insp-label],th")].filter(named);
          if (labels.length >= cells.length && labels.length) continue;
          if (field.matches("td") && named(field.closest("table")?.querySelectorAll("thead th")[field.cellIndex])) continue;
        }
        output.push([place?.dataset.inspControl || place?.dataset.lookKey, el.dataset.choiceField || el.ariaLabel || el.placeholder || el.tagName].join(" "));
      }
      return output;
    });
}

function wordsOf(items: Words, part: string, add: (id:number, issue:string)=>void) {
  const choiceRow = views.includes(part) ? 10 : 9;
  for (const w of items) {
    if (!["option","button","label"].includes(w.kind)) continue;
    // Fixture names, variable tokens and the text of an answer belong to the operator.
    if (/^Sample |^\{.*\}$/.test(w.word) || /quote_funnel|Struck in a colour/i.test(w.word)) continue;
    const issue = w.place + " “" + w.word + "”";
    if (count(w.word) > 3) add(w.kind === "label" ? 2 : choiceRow, issue+" expected ≤3 words");
    if (w.cut && (w.kind !== "option" || w.selected)) add(w.kind === "label" ? 2 : choiceRow, issue+" expected whole on one line");
    if (/Round, picture rises above|card.look|heading.style|round.pop/i.test(w.place+" "+w.word) && ((w.cut && (w.kind!=="option" || w.selected)) || count(w.word)>3))
      for (const i of [1,5]) add(i, issue+" expected short, whole");
  }
}

export async function readPanel(p: Page, part: string, out: Findings) {
  let tab = "opened";
  const add = (id:number, s:string) => {
    if (!out.has(id)) out.set(id, []);
    out.get(id)!.push(part+" "+tab+" "+s);
  };
  const tabs = await tabNames(p);
  if (!tabs.length) throw Error(part+" opened without tabs");
  for (tab of tabs) {
    try {
      await show(p,tab);
      const picked = await hints(p);
      if (count(picked.join(" "))>12) add(3,"expected ≤12 help words when picked, saw "+picked.join(" / "));
      await unfoldAll(p);
      await settle(p);
      const lines = await hints(p);
      const items = await inventory(p);
      wordsOf(items,part,add);
      const timeline=area(p).locator("[data-l5-timeline]").filter({visible:true});
      if (await timeline.count()) {
        const speed=items.filter(x=>/speed/i.test(x.place) && x.selected);
        if ((!speed.length || speed.every(x=>!x.word.trim())) && !items.some(x=>/Normal speed/i.test(x.word)))
          add(5,"expected Normal speed beside the default timeline, saw "+speed.map(x=>x.word));
      }
      for(const line of lines) if(/Funnel tools|Funnel › Values/.test(line))
        add(3,"expected current tab names, saw "+line);
      const unpaid=await area(p).locator("select:visible option").evaluateAll((opts:any[])=>opts
        .filter(o=>/back_from_payment/.test(o.value)||/Came back from payment/.test(o.label)).map(o=>o.label as string));
      if(unpaid.some(s=>s!=="Came back unpaid")) add(9,"expected Came back unpaid, saw "+unpaid);
      for (const line of lines) {
        if (count(line)>12) add(4,"expected ≤12 help words, saw "+line);
        if (/Moves to the next question|here you can change only the label/i.test(line)) add(6,"stale Button help "+line);
      }
      if(part==="part-plan-cards") {
        for (const link of await area(p).locator("[data-m08-plan-links] a").filter({visible:true}).all()) {
          const destination=await link.getAttribute("href");
          if(!destination) add(3,"expected a reachable Plan cards destination for "+await link.innerText());
        }
      }
      const missing = await blankNames(p);
      if (missing.length) add(11,"expected visible names on "+missing.join(", "));
      const labels = items.map(w=>w.word);
      if (part==="part-choice" && tab==="Content" && !labels.includes("Message, then on"))
        add(9,"expected Message, then on, saw "+labels.filter(x=>/message/i.test(x)));
      if (part==="part-addon-offer" && tab==="Content" && !labels.includes("One of several"))
        add(9,"expected One of several, saw "+labels.filter(x=>/several/i.test(x)));
      if (part==="part-button" && /Moves to the next question|here you can change only the label/i.test(await area(p).innerText()))
        add(6,"expected current action help, saw stale next-question or label-only instruction");
      if (part==="part-text" && tab==="Style") {
        for (const [key,caption] of Object.entries(positions)) {
          const names = await area(p).locator('[data-look-key="'+key+'"] [data-part-caption]').filter({visible:true}).allInnerTexts();
          if (!names.map(s=>s.trim()).includes(caption)) add(13,key+" expected "+caption+", saw "+JSON.stringify(names));
        }
        const bg = items.filter(x=>x.place==="part-text/style/background");
        for (const word of ["None","Soft box"]) if (!bg.some(x=>x.word===word))
          add(13,"Background expected "+word+", saw "+bg.map(x=>x.word));
      }
      if (part==="part-card" && tab==="Style") {
        const width = items.filter(x=>/size\.(?:max_)?width|\/width$|element.width/i.test(x.place));
        if (!width.some(x=>x.word==="Large") || width.some(x=>x.word==="L"))
          add(12,"expected Large for Element width, saw "+width.map(x=>x.word));
      }
    } catch(e) {
      for (const id of out.keys()) add(id,"expected readable panel, saw "+String(e).split("\n")[0]);
    }
  }
}
