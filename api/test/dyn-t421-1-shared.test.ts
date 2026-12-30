import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { inWorld, settle, T, WIDTHS } from "./helpers/dyn-t253";
import { hold, SAVE } from "./helpers/dyn-t267";
import { THE_PLACES, openPlace, startWorld, lookAt, turn, wrongLook, type World } from "./helpers/dyn-t232-page";
import { visible, panel } from "./helpers/dyn-t232-readers";
import { lab, nodeFor, ready, selectPart, show, unfoldAll } from "./helpers/dyn-t239";
import { openAt } from "./helpers/dyn-t239-pieces";
import { editSection } from "./helpers/t39-stage";
import { openPlace as openTab } from "./helpers/quote-tabs";
import { EDITOR } from "./helpers/t02-nothing-lost";
import { THEME } from "./helpers/t41-stage";
import { check, row } from "./helpers/dyn-t421-cases";
import { design } from "./helpers/dyn-t421-page";

// WHAT EACH PIECE IS, from the places that have it right: a number with its play, or the exact word of the browser.
type Want=Record<string,string|[number,number]|string[]>;
const INK="11.5px 600 rgb(26, 31, 54)";
const PIECES:Record<Piece,Want>={
  // the Page frame's Size and place, and the look boxes of the side panel; a box without a unit keeps the letters and the line of a field
  "number box":{width:[68,.5],height:[31,.6],corner:"7px",letters:["12px 400","11.5px 400"],line:["1px rgb(214, 221, 232)","1px rgb(225, 230, 238)"],inside:"8px 5px"},
  // the side panel's Address, Reviews and Checkout
  "switch row":{height:[30,.2],letters:"11.5px 400 rgb(26, 31, 54)",fromRight:[0,1],line:"1px rgb(238, 241, 246)"},
  // the side panel's Address and Reviews
  "row that opens":{height:[32,.5],letters:INK,line:"1px rgb(238, 241, 246)",arrow:["\u25b8","\u25be"]},
  // the Page frame (T232) and every place but the section's side panel; an open one gives its lower 8 px to its first setting, in the Page frame it keeps them
  "fold":{height:[32.7,.2],letters:INK,line:"1px rgb(228, 232, 239)",arrow:"\u25b8"},
  "open fold":{height:["24.7","32.7"],letters:INK,line:"1px rgb(228, 232, 239)",arrow:"\u25be"},
};
// S0-1068: the folds in the section's side panel stand closer, 6 px over and under their words; an open one gives its lower 6 to its first setting
const IN_SIDE:Partial<Record<Piece,Want>>={"fold":{height:[28.7,.2]},"open fold":{height:["22.7"]}};
const IN_TABLE:Want={fromRight:[0,1]};
type Piece="number box"|"switch row"|"row that opens"|"fold"|"open fold";
const ROW_OF:[number,Piece[]][]=[[22,["row that opens"]],[23,["number box"]],[24,["fold","open fold"]],[25,["switch row"]]];
interface Seen { piece:Piece; name:string; [value:string]:string|number }
/** Everything of the four kinds on show in `root`, found by what it does, never by the names in panel-pieces.ts. */
const readPieces=(root:string,rows:string)=>`(() => {
  const seen=e=>e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true})&&e.getBoundingClientRect().height>1;
  // a window that a tab shows as its own content (Settings of the funnel) is that place, not a window over it
  const not="[role=menu],[role=dialog]:not([data-insp-widget-slot]>*),dialog,.builder-menu,.lg-pick,.lg-editor-head,[data-studio-topbar],[data-answer-more]";
  const roots=[...document.querySelectorAll(${JSON.stringify(root)})].filter(seen);
  const all=s=>[...new Set(roots.flatMap(r=>[...r.querySelectorAll(s)]))].filter(e=>{const x=e.closest(not);return seen(e)&&!(x&&roots.some(r=>r!==x&&r.contains(x)));});
  const css=(e,part)=>getComputedStyle(e,part), r1=x=>Math.round(x*10)/10, h=e=>r1(e.getBoundingClientRect().height);
  const clean=t=>(t||"").replace(/[\u25b8\u25be]/g,"").replace(/\\s+/g," ").trim().slice(0,30);
  const name=e=>clean(e.getAttribute("aria-label"))||clean(e.labels&&e.labels[0]&&e.labels[0].innerText)||clean(e.innerText)||clean(e.closest("label,tr,[data-insp-control]")?.innerText)||"no name";
  const letters=e=>{const t=document.createTreeWalker(e,4);for(let n;n=t.nextNode();)if(/[a-z]/i.test(n.data)&&seen(n.parentElement)){const c=css(n.parentElement);return c.fontSize+" "+c.fontWeight+" "+c.color;}return "none";};
  const line=(side,...es)=>{for(const e of es){const c=css(e),w=c["border"+side+"Width"];if(parseFloat(w)>0&&c["border"+side+"Style"]!=="none")return w+" "+c["border"+side+"Color"];}return "none";};
  const arrow=e=>{const a=css(e,"::after").content.replace(/["']/g,"");return /[\u25b8\u25be]/.test(a)?a:(e.innerText.trim().match(/[\u25b8\u25be]$/)||["none"])[0];};
  // A row of a table draws its line on each of its cells, and its arrow stands at the end of the last one, inside the 6 px every cell has.
  const even=tr=>{const l=[...new Set([...tr.cells].map(c=>line("Bottom",c)))];return l.length===1?l[0]:"uneven "+l.join(" and ");};
  const last=tr=>[...[...tr.cells].pop().querySelectorAll("*")].reverse().find(x=>seen(x)&&/^[\u25b8\u25be]$/.test(x.innerText.trim()));
  const ofRow=d=>{const a=last(d);return {line:even(d),arrow:a?a.innerText.trim():"none",fromRight:a?r1(d.getBoundingClientRect().right-parseFloat(css([...d.cells].pop()).paddingRight)-a.getBoundingClientRect().right):"no arrow"};};
  const out=[], mine=${JSON.stringify(rows)}, isRow=e=>mine&&(e.matches(mine)||e.parentElement.matches(mine));
  for(const e of all("summary"))if(!isRow(e)&&letters(e)!=="none"){const d=e.parentElement;out.push({piece:d.open?"open fold":"fold",name:name(e),height:h(e),letters:letters(e),line:line("Top",d,e),arrow:arrow(e),side:e.closest(${JSON.stringify(panel)})?1:0});}
  if(mine)for(const d of all(mine)){const e=d.matches("details")?d.querySelector("summary"):d;out.push({piece:"row that opens",name:name(e),height:h(e),letters:letters(e),...(d.matches("tr")?ofRow(d):{line:line("Bottom",e,d),arrow:arrow(e)})});}
  for(const e of all("input[type=number]")){let b=e;for(const p of [e,e.parentElement,e.parentElement.parentElement])if(line("Top",p)!=="none"){b=p;break;}
    const c=css(b),i=css(e);out.push({piece:"number box",name:name(e),width:r1(b.getBoundingClientRect().width),height:h(b),corner:c.borderTopLeftRadius,letters:i.fontSize+" "+i.fontWeight,line:line("Top",b),inside:css(b).paddingLeft+" "+(b===e?i:css(b)).paddingRight,unit:clean(b===e?"":b.innerText)});}
  for(const e of all("[role=switch]")){const b=e.matches("button")?e:e.closest("[data-look-key]")||e.closest("label")||e.parentElement;
    // Where the name stands beside the slot of its switch, the row a person sees is the box round both; what stands in it draws no line of its own.
    const slot=b.closest("[data-insp-widget-slot]"), said=slot&&[...slot.parentElement.children].find(x=>x!==slot&&x.matches(".form-label")&&seen(x)), box=said?slot.parentElement:b;
    const lines=said?Math.round(said.getBoundingClientRect().height/parseFloat(css(said).lineHeight)):1;
    out.push({piece:"switch row",name:said?clean(said.innerText):name(e),height:h(box),fromRight:r1(box.getBoundingClientRect().right-(b===e?b:e).getBoundingClientRect().right),line:said&&line("Bottom",b,slot)!=="none"?"two lines":line("Bottom",box),lines,words:said?h(said):0,letters:letters(box)});}
  return out;
})()`;
// A name too long for one line makes its switch row as high as its words and the line under them, no higher.
const wants=(s:Seen):Want=>Number(s.lines)>1?{...PIECES[s.piece],height:[Number(s.words)+1,.2]}:{...PIECES[s.piece],...(s.side?IN_SIDE[s.piece]:{}),...(s.piece==="row that opens"&&"fromRight" in s?IN_TABLE:{})};
const wrongPiece=(s:Seen)=>Object.entries(wants(s)).filter(([key,want])=>{const saw=s[key];
  return Array.isArray(want)?typeof want[0]==="number"?Math.abs(Number(saw)-want[0])>Number(want[1]):!(want as string[]).includes(String(saw)):saw!==want;}).map(([key])=>key+" "+s[key]);
const kinds=(rows:readonly number[])=>ROW_OF.filter(([n])=>rows.includes(n));
/** Reads a place as it stands, presses its folds and rows open, and reads it again. Waits until each kind it must show is there. */
async function readPlace(p:any,place:Place):Promise<Seen[]>{
  const script=readPieces(place.root,place.opens??""), seen:Seen[]=[];
  const read=async()=>{for(const s of await p.evaluate(script) as Seen[])if(!seen.some(x=>JSON.stringify(x)===JSON.stringify(s)))seen.push(s);};
  const press=`(() => { const l=[...document.querySelectorAll(${JSON.stringify(place.root)})].flatMap(r=>[...r.querySelectorAll("details:not([open])>summary")]).filter(e=>e.checkVisibility()&&/[a-z]/i.test(e.innerText)&&!e.closest("[role=menu],.builder-menu,.lg-pick,.lg-editor-head")); l.forEach(e=>e.click()); return l.length; })()`;
  await settle(p);
  await expect.poll(async()=>{
    await read();
    const shut=await p.evaluate(press);
    await settle(p);await read();
    return !shut&&kinds(place.rows).every(([,pieces])=>seen.some(s=>pieces.includes(s.piece)));
  },{timeout:5000}).toBe(true).catch(()=>{}); // what is missing, the case of its row says
  return seen;
}
/** One place: what is pressed for it, where it stands, which rows of the order it must keep, and its rows that open. */
interface Place { name:string; root:string; rows:number[]; opens?:string; unit?:string; open:(p:any,w:World)=>Promise<unknown> }
const EDIT="#lg-quote-editor", SIDE=panel;
const press=(p:any,sel:string,words:string)=>p.locator(sel).filter({visible:true,hasText:new RegExp("^\\s*"+words.replace("+","\\+")+"\\s*$")}).first().click({timeout:5000});
const under=(tab:Parameters<typeof openTab>[1],inner?:string)=>async(p:any)=>{await openTab(p,tab,{timeout:5000});if(inner)await press(p,EDIT+" [data-insp-tab-btn]",inner);};
const ELEMENT=(name:string)=>async(p:any)=>{await under("templates")(p);await p.locator(`[data-tplbox-pick="${name}"]`).filter({visible:true}).first().click({timeout:5000});};
// THE PLACES: one line each. The funnel editor's stand on one page, the offer's on one, the side panel's on one for each part.
const FUNNEL:Place[]=[
  {name:"Page frame, Background",root:EDIT,rows:[23,24],unit:"px",open:ELEMENT("background")},
  {name:"Templates, Progress",root:EDIT,rows:[22,23,24,25],opens:".lg-progress-step",open:ELEMENT("progress")},
  {name:"Themes",root:EDIT,rows:[23,24],unit:"px",open:under("themes")},
  {name:"Logic, Samples",root:EDIT,rows:[23],open:under("dyn-variables","Samples")},
  {name:"Flow, Progress",root:EDIT,rows:[22,23,24,25],opens:"details:has(>summary .lg-flow-state)",open:under("dyn-flow","Progress")},
  {name:"Flow, From the link",root:EDIT,rows:[25],open:under("dyn-flow","From the link")},
  {name:"Event plan",root:EDIT,rows:[24],open:async p=>{await under("dyn-connectors")(p);await press(p,EDIT+" :is(button,summary)","Event plan");}},
  {name:"Connections",root:EDIT,rows:[22,24],opens:"[data-l11-list] tbody>tr:first-child",open:async p=>{await under("dyn-connectors")(p);await press(p,EDIT+" :is(button,summary)","Funnel connections");await p.locator("[data-l11-add]").filter({visible:true}).first().click({timeout:5000});await p.locator("[data-l11-picker] button").filter({visible:true}).first().click({timeout:5000});}},
  {name:"Launch, Split",root:EDIT,rows:[23],open:under("ab","Split")},
  {name:"Launch, Names",root:EDIT,rows:[24],open:under("ab","Names")},
  {name:"Settings",root:"[data-insp-entry=fn-board]",rows:[24,25],open:under("builder","Settings")},
  {name:"Theme manager",root:"main",rows:[24],open:async(p,w)=>{const made:any=await w.kit.send("POST","/themes",{name:"Harbour",...THEME});await p.goto(EDITOR+"/admin/leadgen/themes?theme="+(made.item??made).id);}},
];
const OFFER:Place[]=[
  {name:"Offer, What it sends",root:"main",rows:[24,25],open:async()=>{}},
  {name:"Rules, Who gets it",root:"main",rows:[25],open:async p=>{
    // on a phone this tab stands in the menu on top
    const tab=p.locator("main [data-insp-tab-btn]").filter({visible:true,hasText:/^\s*Who gets it\s*$/});
    if(await tab.count())return tab.first().click({timeout:5000});
    await p.locator("details.builder-context").filter({has:p.locator(".offer-menu-tabs")}).locator("summary").first().click({timeout:5000});
    await press(p,".offer-menu-tabs button","Who gets it");}},
];
const PART=(part:string,tab:string,rows:number[],name=""):Place&{part:string}=>({name:name||part+", "+tab,part:part==="Section"?part:"part-"+part,root:SIDE,rows,opens:"[data-entry-fields]",open:p=>show(p,tab)});
const SIDES=[
  PART("address","Content",[22,24,25]),
  PART("reviews","Content",[22]),
  PART("checkout","Content",[24,25]),
  PART("picture","Content",[23,24]),
  PART("picture","Style",[23,24,25]),
  PART("popup","Animation",[23,24],"popup, Animation: its speed"),
  PART("Section","Timing",[23,24]),
  {...PART("Section","Timing",[23,24],"Section, Timing in full view"),root:"[data-builder-studio]",open:async(p:any)=>{await show(p,"Timing");await p.locator("[data-timing-open]").filter({visible:true}).first().click({timeout:5000});}},
];
/** One case for each row of each place; the place itself is opened and read once. */
function cases(width:number,places:Place[],page:(place:Place)=>Promise<{p:any;w?:World}>){
  for(const place of places){
    let read:Promise<Seen[]>|undefined;
    const once=()=>read??=(async()=>{const {p,w}=await page(place);await place.open(p,w!);return readPlace(p,place);})();
    for(const [n,pieces] of kinds(place.rows))it(row(n,width)+": "+place.name,async()=>{
      const mine=(await once()).filter(s=>pieces.includes(s.piece));
      const wrong=[...new Set(mine.flatMap(s=>{const w=wrongPiece(s);if(n===23&&place.unit&&s.unit!==place.unit)w.push("no "+place.unit);return w.length?[s.piece+" "+s.name+": "+w.join(", ")]:[];}))];
      const line=`T421 PLACE ${width} row ${n} ${place.name}: ${!mine.length?"NONE":wrong.length?"RED "+wrong.length+" of "+mine.length+" "+wrong.slice(0,3).join(" / "):"green "+mine.length}\n`;
      process.stdout.write(line);
      check("Open "+place.name,wrong,"every "+pieces[0]+" there has the one look",mine.length>0&&!wrong.length);
    },60000);
  }
}
for(const [i,width] of WIDTHS.entries())describe(i===0?"piece 10":"piece 11",()=>{
  it(row(21,width),()=>inWorld(width,async(_w,h)=>{
    const p=h.p, gate=await hold(p), save=visible(p,SAVE).first();
    try{
      await h.type("Here");await save.focus();await p.keyboard.press("Space");
      await p.waitForFunction(`[...document.querySelectorAll("button")].some(b=>b.innerText.trim()==="Save a new version"&&(b.disabled||b.ariaDisabled==="true"))`);
      const style=await save.evaluate((e:any)=>{
        const c=e.ownerDocument.defaultView.getComputedStyle(e);
        const rgb=(s:string)=>s.match(/[\d.]+/g)!.slice(0,3).map(Number);
        const light=(a:number[])=>a.reduce((total,x,i)=>{
          const u=x/255;return total+[.2126,.7152,.0722][i]!*(u<=.04045?u/12.92:((u+.055)/1.055)**2.4);
        },0);
        const alpha=Number(c.opacity),paint=(v:number)=>255+(v-255)*alpha;
        const bg=c.backgroundColor==="rgba(0, 0, 0, 0)"?[255,255,255]:rgb(c.backgroundColor);
        const a=light(rgb(c.color).map(paint)),b=light(bg.map(paint));
        return {ink:c.color,opacity:alpha,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
      });
      await p.keyboard.press("Space");gate.release();
      await p.waitForFunction(`[...document.querySelectorAll("button")].some(b=>b.innerText.trim()==="Save a new version"&&!b.disabled&&b.ariaDisabled!=="true")`);
      await settle(p);
      const focused=await save.evaluate((e:any)=>e.ownerDocument.activeElement===e);
      check("Space twice on Save a new version",{style,focused,posts:gate.posts.length},"legible disabled text (4.5:1), one save, focus returned",style.ratio>=4.5&&focused&&gate.posts.length===1);
      // Only this button and its row (S0, 30 Dec 23:06). The nine other faults of the page Inspect offer are a row of their own.
      await save.evaluate((e:any)=>e.parentElement.setAttribute("data-t421-off-row",""));
      await design(p,"offer","[data-t421-off-row]");
    }finally{gate.release();}
  }),T);

  const frame=THE_PLACES.find(place=>place.name.startsWith("Page frame"))!;
  const card=THE_PLACES.find(place=>place.name==="Card, Style")!;
  let w:World, live:World;
  beforeAll(async()=>{
    w=await startWorld(width,frame);await openPlace(w,frame);
  },90000);
  afterAll(async()=>{await w?.close();await live?.close();});
  it(row(4,width),async()=>{
    live=await startWorld(width,card);
    // Undo the two draft-only switches of startWorld in Cedar's isolated in-memory database.
    const db=live.kit.database;
    db.prepare("UPDATE leadgen_quotes SET status = 'active' WHERE public_id = ?").run(live.quote);
    db.prepare("UPDATE leadgen_site_quotes SET enabled = 1").run();
    await openPlace(live,card);
    const p=live.page;
    const note=p.getByText(/Used in 1 live funnel/).filter({visible:true}).first();
    await note.waitFor();
    const measure=await visible(p,panel).first().evaluate((e:any)=>{
      const r=e.getBoundingClientRect();
      const bottom=Math.max(...[...e.querySelectorAll("summary,input,button,select,textarea,label")].filter((x:any)=>x.checkVisibility()).map((x:any)=>x.getBoundingClientRect().bottom));
      return {bottom,height:bottom-r.top};
    });
    check("Open Card Style with live notice",width===1280?measure:{height:measure.height},"collapsed tab inside 900 desktop or 844 high on phone",width===1280?measure.bottom<=900:measure.height<=844);
    // on a phone the panel stands under the canvas: its height counts, so its top goes to the top of the window
    if(width===390)await visible(p,panel).first().evaluate((e:any)=>e.scrollIntoView({block:"start"}));
    await design(p,"live-card",panel,true);
  },90000);
  it(row(24,width),async()=>{
    for(const open of [false,true,false]){
      await turn(w,frame,"Size and place",open,"Enter");
      const look=await lookAt(w,frame,"Size and place"),bad=wrongLook("Size and place",look);
      check("Enter on Page frame fold",bad,"T232 fold and correct state",!bad.length&&look.open===open);
    }
    await design(w.page,"frame",frame.root,false,true);
  },90000);
  it(row(23,width),async()=>{
    await turn(w,frame,"Size and place",true);
    const units=await visible(w.page,frame.root+" .lg-el-unit").evaluateAll((es:any[])=>es.map(e=>{
      const css=e.ownerDocument.defaultView.getComputedStyle(e);
      return [e.innerText.trim(),Math.round(e.getBoundingClientRect().width),css.borderRadius,css.fontWeight];
    }));
    check("Open Size and place",units,"equal px boxes, 68px wide, 7px corners",units.length>=2&&units.every(u=>u[0]==="px"&&u[1]===68&&u[2]==="7px"));
    await design(w.page,"units",frame.root);
  },90000);
  cases(width,FUNNEL,async()=>({p:w.page,w}));
  let offer:any, leave=()=>{}, left:Promise<unknown>|undefined;
  afterAll(async()=>{leave();await left;});
  cases(width,OFFER,()=>offer??=new Promise((yes,no)=>{
    left=inWorld(width,async(_w,h)=>{yes({p:h.p});await new Promise<void>(done=>{leave=done;});}).catch(no);
  }));
});

for(const [i,width] of WIDTHS.entries())describe(i===0?"piece 12":"piece 13",()=>{
  const room=lab(), pages=new Map<string,Promise<any>>();
  // Checkout draws for more than the 6 s that pick() gives a press at 1280: the same steps with more time.
  const checkout=async()=>{const p=await openAt(room.s,editSection(room.ids.sections["part-checkout"]!,room.ids.quote),width,ready);p.setDefaultTimeout(25000);await selectPart(p,"part-checkout",(nodeFor("part-checkout") as any).question_id);return p;};
  const pageOf=(part:string)=>{if(!pages.has(part))pages.set(part,part==="part-checkout"?checkout():room.pick(width,part));return pages.get(part)!;};
  afterAll(async()=>{for(const p of pages.values())await p.then(x=>x.context().close(),()=>{});});
  it(row(22,width),async()=>{
    for(const part of ["address","reviews"]){
      const p=await pageOf("part-"+part);await show(p,"Content");
      {
        await unfoldAll(p);
        const head=visible(p,panel+" [data-entry-fields]>summary").first();
        const seen=[];
        for(const open of [false,true]){
          if(await head.evaluate((e:any)=>e.parentElement.open)!==open)await head.press("Enter");
          await settle(p);
          const info=await head.evaluate((e:any)=>{
            const css=e.ownerDocument.defaultView.getComputedStyle(e,"::after");
            return {height:e.getBoundingClientRect().height,sign:css.content,open:e.parentElement.open};
          });
          seen.push(info);
        }
        check("Open "+part+" row",seen,"32px, arrow at end, opens from keyboard",seen.every((x,i)=>Math.abs(x.height-32)<=1&&x.open===!!i&&/[▸▾]/.test(x.sign)));
        await design(p,"entry-"+part,panel,false,false,"[data-entry-fields]");
      }
    }
  },90000);
  it(row(25,width),async()=>{
    const p=await pageOf("part-picture");await show(p,"Show when");
    {
      const sw=visible(p,"[data-part-hidden]").first();
      const state=async()=>sw.evaluate((e:any)=>{
        const r=e.getBoundingClientRect(),input=e.querySelector("input,[role=switch]"),b=input.getBoundingClientRect(),label=e.querySelector(".form-label").getBoundingClientRect();
        return {h:r.height,checked:input.checked??(input.ariaChecked==="true"),gap:r.right-b.right,label:label.left-r.left,line:e.ownerDocument.defaultView.getComputedStyle(e).borderBottomWidth};
      });
      const start=await state();
      const values=[];
      for(let i=0;i<2;i++){await sw.click();await settle(p);values.push((await state()).checked);}
      check("Toggle Picture Hide here twice",{start,values},"30px row, label left, switch right, dividing line, reversible",Math.abs(start.h-30)<=1&&start.label<8&&start.gap<8&&parseFloat(start.line)>0&&values[0]!==start.checked&&values[1]===start.checked);
      await design(p,"picture-switch",panel,true);
    }
  },90000);
  cases(width,SIDES,async place=>({p:await pageOf((place as Place&{part:string}).part)}));
});
