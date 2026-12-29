import { describe, it } from "vitest";
import { breakIt, judge, picture, twice, labels } from "./helpers/cms-design";
import { area, lab, panel, show, tabs, tabNames, unfoldAll } from "./helpers/dyn-t239";
import { panelWords } from "./helpers/dyn-t321-panel";
import { settle } from "./helpers/dyn-t239-pieces";
import { report, rows, title, widths } from "./helpers/dyn-t321-cases";

const screens = [
  ["checkout","Content"],["button","Content"],["headline","Content"],
  ["card","Style"],["choice","Content"],["choice","Style"],
  ["Section","Content"],["popup","Style"],["text","Style"]
] as const;

// Exercise the drawn controls together, without submitting fixture text or
// switching the editor away from the selection under measurement.
for (const [i,[kind,tab]] of screens.entries()) describe("piece "+(29+i),()=>{
  const room=lab();
  const screen=rows[21+i]!.replace("T321-longest-","");
  for (const width of (kind==="button"?[390,641,768,900,1024,1280]:widths)) {
    it(title(22+i,"all folds",width),async()=>{
      const part=kind==="Section"?kind:"part-"+kind;
      const p=await room.pick(width,part);
      try {
        const seen=await tabNames(p);
        const order=kind==="Section"?["Content","Timing","Show when"]:["Content","Style","Animation","Show when"];
        const region={root:panel,tabs:order.filter(x=>seen.includes(x)),tabsAt:tabs,panelSpacing:true,fits:true,tables:true};
        const bad:string[]=[];
        const inspect=async(state:string, fits=false)=>{
          // The shared judge recognises this button by its old caption. Check the
          // button dimensions directly while it still classifies Apply look as a box.
          const apply=area(p).locator('button[data-insp-action="look-apply"],button[data-m01-apply]').filter({visible:true});
          const buttons=await apply.evaluateAll((els:any[])=>els.map(e=>{
            const s=e.ownerDocument.defaultView.getComputedStyle(e);
            return e.innerText.trim()==="Apply look" && s.fontWeight==="600" && s.fontSize==="11.5px" &&
              s.padding==="5px 12px" && s.borderRadius==="7px";
          }));
          if(buttons.some(ok=>!ok)) bad.push(state+" Apply look button style");
          for (const f of await judge(p,{...region,fits})) {
            if(buttons.length && f.rule==="Look" && /^box (at |inside ).*: Apply look$/.test(f.says)) continue;
            bad.push(state+" "+f.rule+" "+f.says);
          }
        };
        // DESIGN Minimal applies at selection. On phones the canvas precedes the panel.
        if(width<=900) {
          await area(p).evaluate((root:any)=>root.scrollIntoView({block:"start"}));
          await settle(p);
        }
        await inspect("as opened",true);
        await show(p,tab);
        await unfoldAll(p);
        await settle(p);
        // Open dependent controls first. Preserve the part and never commit this stress state.
        const toggles=area(p).locator('button[role=switch][aria-checked=false],input[type=checkbox]:not(:checked)').filter({visible:true});
        const touched=new Set<string>();
        for (const toggle of await toggles.all()) {
          if (!await toggle.isVisible() || !await toggle.isEnabled()) continue;
          const name=await toggle.evaluate((e:any)=>e.closest("[data-insp-control],[data-look-key]")?.getAttribute("data-insp-control") || e.ariaLabel || e.id);
          if (!name || touched.has(name)) continue;
          touched.add(name);
          await toggle.evaluate((e:any)=>{if(!e.checked && e.getAttribute("aria-checked")!=="true")e.click()});
          await settle(p);
        }
        await unfoldAll(p);
        const native = await area(p).evaluate((root:any)=>{
          const sample="Morning offer for people who come back from the newsletter ";
          let boxes=0, switches=0;
          for (const e of root.querySelectorAll('input,textarea,select,[contenteditable=true],[role=switch]')) {
            if (!e.checkVisibility() || !e.offsetWidth || e.disabled || e.readOnly) continue;
            if (e.type==="checkbox" || e.matches('[role=switch]')) {
              if(e.checked || e.getAttribute("aria-checked")==="true") switches++;
            } else if (e.tagName==="SELECT") {
              const list=[...e.options].filter(o=>!o.hidden && !o.disabled);
              if (list.length) e.selectedIndex=list.sort((a,b)=>b.label.length-a.label.length)[0].index;
            } else if(e.matches('input[type=text]') && e.closest('[data-studio-colour],[data-look-control=colour]')) {
              e.value="#ABCDEF"; boxes++;
            } else if (e.type==="number") {
              e.value=e.max || "999"; boxes++;
            } else if (e.matches("textarea,input[type=text],input:not([type]),input[type=url],input[type=email]")) {
              e.value=sample.repeat(6).slice(0,e.maxLength>0?e.maxLength:180); boxes++;
            } else if (e.isContentEditable) {e.innerText=sample.repeat(3); boxes++}
          }
          return {boxes,switches};
        });
        await settle(p);
        await picture(p,screen);
        await inspect("long "+JSON.stringify(native));
        for (const x of await panelWords(p)) {
          if (x.cut && (x.kind==="button" || x.kind==="label" || x.kind==="option" && x.selected))
            bad.push(x.place+" cut or wrapped “"+x.word+"”");
        }
        if (kind==="text" || kind==="card") {
          const names=await labels(p,panel);
          for (const f of twice(names)) bad.push(f.says);
        }
        report("Opened "+screen+" with long values, expected whole controls and one-line rows",bad);
      } finally {await p.context().close()}
    },60000);
  }
  if (kind==="text") for (const width of widths) it(title(30,"plant word fault",width),async()=>{
    const p=await room.pick(width,"part-text","Style");
    try {
      const found=await breakIt(p,{root:panel},"Words","a four word label",
        `(()=>{const x=document.createElement("label");x.className="form-label";x.id="longLabel321";x.textContent="Move across this screen";document.querySelector("${panel}").prepend(x)})()`,
        'document.getElementById("longLabel321").remove()');
      report("Added Move across this screen",found?[]:["expected Words, saw no new finding"]);
    } finally {await p.context().close()}
  },60000);
});
