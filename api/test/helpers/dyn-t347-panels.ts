import { area, Checks, design, folds, pick, read, requireThat, saveAgain, type Visit } from "./dyn-t347-page";
import { rowOfButtons } from "./dyn-t347-values";
import { quiet, style, vis, frames, phone, type Ed } from "./dyn-t308-page";
import { line, notWhole } from "./dyn-t308-pieces";
import type { Locator } from "playwright";

const control=(p:Ed,id:string)=>vis(p,`[data-insp-control$="/${id}"]`).first();
const choice=(l:Locator,name:string)=>l.getByText(name,{exact:true}).filter({visible:true}).first();
async function selected(l:Locator){
  return l.evaluate((el:any)=>{
    const a=el.querySelector('select');
    if(a)return a.selectedOptions[0]?.textContent.trim();
    const b=el.querySelector('input:checked,[aria-pressed=true],[aria-checked=true],[aria-selected=true],.is-active,.active');
    return (b?.closest("label")||b)?.innerText.trim()||b?.value;
  });
}
export async function labelsRow(v:Visit){
  const {p,one}=v;
  await style(p,one.q);
  const block=control(p,"question-label-on-the-page");
  const text=(await block.innerText()).replace(/\s+/g," ").trim();
  const all=(await area(p).innerText()).replace(/\s+/g," ");
  requireThat(!/Show question label/i.test(all)&&/^Question label (Show Hide|Hide Show)$/i.test(text),"Style, More",[text,all],"one Question label over Show and Hide");
  const name=await choice(block,"Question label").boundingBox();
  for(const word of ["Show","Hide"]){
    const b=await choice(block,word).boundingBox();
    requireThat(name&&b&&name.y+name.height<=b.y+1,"Question label",[name,b],"above "+word);
  }
}
export async function yesNo({p}:Visit){
  const box=control(p,"saved-as"),t=(await box.innerText()).replace(/\s+/g," ").trim();
  const count=await box.locator("button:visible,select:visible,[role=radio]:visible,[role=radiogroup]:visible,input:visible").count();
  requireThat(!count&&/^Saved as Yes \/ No$/.test(t),"open Yes / No",[t,count],"Saved as with Yes / No as plain text");
}
export async function units(v:Visit,key:string){
  const {p}=v,c=new Checks();
  await folds(p);
  const set=vis(p,"[data-l2=units-pair]").first();
  const radio=area(p).locator("label:visible").locator(`input[data-l2=units-pair][value="${key}"]`).first();
  const saved=key==="custom"?"m":key?await radio.getAttribute("data-unit-a"):"";
  const num=(name:string)=>control(p,name).locator('input[type=number]').first();
  for(const [name,value] of [["lowest","2"],["highest","190"]] as const){
    await num(name).fill(value);
    await num(name).press("Tab");
  }
  if(await set.count()&&await radio.isVisible())await radio.check();
  else {
    const caption=(await radio.locator("..").textContent())?.trim()||"";
    const chip=area(p).getByText(caption,{exact:true}).filter({visible:true}).first();
    await chip.click();
  }
  await quiet(p);
  if(key==="custom")for(const [name,value] of [["a","m"],["b","cm"],["factor","100"]] as const){
    const field=vis(p,`[data-l2=units-${name}]`).first();await field.fill(value);await field.press("Tab");
  }
  async function inspect(when:string){
    await folds(p);
    c.test(await radio.isChecked(),when+" Units",key,"still picked");
    for(const [name,value] of [["lowest","2"],["highest","190"]] as const){
      const words=(await control(p,name).innerText()).replace(/\s+/g," ").trim();
      const n=await num(name).inputValue();
      const unit=words.replace(new RegExp(name,"i"),"").replace(/[()\s]/g,"");
      c.test(unit===saved&&n===value,when+" "+name,[words,n],[saved,value]);
    }
    if(saved){
      const text=(await area(p).innerText()).split("Start in").at(1);
      c.test(text&&text.slice(0,220).includes(saved),when+" Start in",text,"saved unit "+saved);
    }
  }
  await inspect("choose");await saveAgain(v);await inspect("reload");c.end();
}
export async function addon(v:Visit,name:string){
  const {p}=v,c=new Checks(),r=control(p,"visitor-picks");
  const inspect=async()=>{
    const t=(await r.innerText()).replace(/\s+/g," ");
    c.test(/Visitor picks/.test(t)&&t.includes("This add-on")&&t.includes("One of several")&&!t.includes("One of several options"),"Visitor picks",t,"This add-on / One of several");
  };
  await inspect();
  if(await selected(r)===name){
    await choice(r,name==="This add-on"?"One of several":"This add-on").click();
    await saveAgain(v);
  }
  await choice(r,name).click();
  await saveAgain(v);
  await inspect();const s=await selected(r);c.test(s===name,"reload",s,name);c.end();
}
export async function inside(v:Visit){
  const {p,one}=v, children=(await read(v)).find((a:any)=>a.question_id===one.q).children;
  const rows=vis(p,"li:has([data-part-name])"),c=new Checks();
  requireThat(children?.length&&await rows.count()===children.length,"Inside",await rows.allInnerTexts(),children);
  for(let i=0;i<children.length;i++)await c.step("child "+i,async()=>{
    const r=rows.nth(i), t=await r.innerText();
    const sign=await r.locator("svg:visible,img:visible,[data-part-icon]:visible,[class*=icon]:visible").count();
    c.test(sign&&/Settings\s*›/.test(t),"Inside",t,"part sign and Settings ›");
    await r.getByText(/Settings|Outline/).first().click();await quiet(p);
    const id=children[i].question_id;
    c.test(await p.locator(`[data-outline-qid="${id}"][data-outline-selected],[data-outline-qid="${id}"] [data-outline-selected],[data-outline-selected] [data-outline-qid="${id}"]`).count()&&await vis(p,"[data-insp-entry]").count(),"open child",await area(p).innerText(),id+" settings");
    await pick(v);
  });
  const add=area(p).getByText(/^\+ Add part$|^Add a part inside$/).filter({visible:true}).first();
  const words=await add.innerText();c.test(words.trim()==="+ Add part","below Inside",words,"+ Add part");
  await add.click();await frames(p);
  c.test(await p.locator(".studio-parts [data-part-id]:visible").count(),"press Add part",words,"parts list open");c.end();
}
export async function pictures(v:Visit){
  const {p}=v, rows=vis(p,'input[data-choice-field=label]');
  async function check(){
    const count=await rows.count();
    requireThat(count>=2,"picture answers",count,"at least two answers");
    for(let i=0;i<count;i++){
      const r=rows.nth(i);
      const img=await r.evaluate((e:any)=>{
        for(let a=e.parentElement;a;a=a.parentElement){
          if(a.querySelectorAll("input[data-choice-field=label]").length>1)break;
          const t=a.querySelector("img");
          if(t&&t.naturalWidth&&t.getBoundingClientRect().width&&t.getBoundingClientRect().right<=e.getBoundingClientRect().left+1){
            t.setAttribute("data-t347-thumb","");return t.src;
          }
        }
        return "";
      });
      requireThat(img,"answer "+i,img,"loaded picture before label");
    }
    return vis(p,"[data-t347-thumb]").first();
  }
  const t=await check(),before=await t.getAttribute("src");
  await t.click();
  // show(0) starts on the first tab. Activating the library panel loads its grid.
  await p.locator('#lg-media-picker [role=tab][aria-controls="lg-pictures-panel-3"]').click();
  const media=p.locator('[data-media-pick="allparts/right.webp"]:visible').first();
  await media.click({timeout:3000});await quiet(p);
  const picked=await (await check()).getAttribute("src");
  requireThat(picked&&picked!==before,"choose another",picked,"new picture");
  await saveAgain(v);
  const now=await (await check()).getAttribute("src");
  requireThat(now===picked,"reload",now,picked);
}
export async function progress(v:Visit){
  const {p}=v;
  const names=async()=>vis(p,"input,textarea").evaluateAll((els:any[])=>els.map(e=>e.value));
  const before=await names();
  requireThat(["Start","Review","Finish"].every(x=>before.includes(x)),"open Steps",before,"Start, Review and Finish open");
  const idx=before.indexOf("Review");
  const box=vis(p,"input,textarea").nth(idx);
  await box.fill("Confirm order");await box.press("Tab");
  await saveAgain(v);
  const after=await names(),canvas=await p.frameLocator(phone).locator("body").innerText();
  requireThat(["Start","Confirm order","Finish"].every(x=>after.includes(x)&&canvas.includes(x)),"reload Steps",[after,canvas],"changed list and canvas");
}
export async function fits({p}:Visit){
  const a=line(area(p),"Advanced").first(),cut=await notWhole(a);
  requireThat(!cut,"open Content",cut,"Advanced whole without scrolling");
}
export async function pictureRow({p}:Visit){
  const c=new Checks(),actions=["Upload","Library","AI image"].map(n=>choice(area(p),n));
  await actions[0]!.scrollIntoViewIfNeeded();
  await rowOfButtons(actions,c);
  const image=await vis(p,"img").first().boundingBox(),b=await actions[0]!.boundingBox();
  c.test(image&&b&&image.x+image.width<=b.x+1&&image.y<b.y+b.height&&b.y<image.y+image.height,"beside picture",[image,b],"actions beside image");c.end();
}
export async function plus(v:Visit){
  const {p}=v,c=new Checks();
  for(const key of ["activity","vertical"])await c.step("new "+key,async()=>{
    const b=vis(p,"[data-studio-new-"+key+"]").first(),name="Summer "+key;
    const style=await b.evaluate((e:any)=>{const s=e.ownerDocument.defaultView.getComputedStyle(e);return [s.backgroundColor,s.borderTopWidth,s.borderTopColor]});
    c.test(style[0]==="rgb(255, 255, 255)"&&parseFloat(style[1]!)>0&&!style[2]!.includes(", 0)"),key+" +",style,"white with border");
    await b.click();await p.locator("#lg-new-shared-value-input").fill(name);
    await p.locator("[data-new-shared-value-create]").click();
    await p.locator("[data-no-offers-confirm]").click();await quiet(p);
    const value=await p.locator("#lg-section-"+key).inputValue();
    c.test(value===name,key+" Create",value,name);
  });
  c.end();
}
export async function loop(v:Visit){
  const {p}=v;await pick(v,"Animation");await folds(p);
  const find=()=>vis(p,'[data-insp-control$="/animation/keeps-drawing-attention"],.studio-cell-inspector [data-look-editing^="motion.loop.effect"]')
    .filter({hasText:/Pulse/}).filter({has:p.locator('select:visible,button:visible').filter({hasText:/Pulse/})}).first();
  requireThat(await line(area(p),"Loop").count(),"Animation",await area(p).innerText(),"Loop");
  const r=find();
  const select=r.locator("select:visible").first();
  const shape=await select.count()?"list":"bar";
  if(shape==="list")await select.selectOption({label:"Pulse"});
  else await choice(r,"Pulse").click();
  await saveAgain(v,"Animation");await folds(p);
  const kept=await selected(find());
  requireThat(kept==="Pulse","reload Loop",kept,"Pulse");return shape;
}
export async function size({p,one}:Visit){
  await style(p,one.q);
  // The disclosure named Size is not a second setting.
  const names=line(area(p),"Size").filter({hasNot:p.locator("xpath=ancestor-or-self::summary|ancestor-or-self::button|ancestor-or-self::*[@aria-expanded]")}),n=await names.count(),r=names.first().locator("xpath=ancestor::*[.//input and contains(., 'px')][1]");
  const words=await r.innerText();
  requireThat(n===1&&await r.locator("input:visible").count()&&/\bpx\b/i.test(words),"Text Style",[n,words],"one Size and box with unit");
}
export async function toolbar({p,one}:Visit){
  await p.frameLocator(phone).locator(`[data-question-id="${one.q}"] [data-lg-choice]`).first().click();
  await quiet(p);
  const buttons=p.locator(".studio-canvas-controls [data-toolbar-cluster=choice] button:visible");
  const looks=await buttons.evaluateAll((els:any[])=>els.map(e=>[e.innerText,e.ownerDocument.defaultView.getComputedStyle(e).color]));
  requireThat(looks.some(([n])=>n==="Delete")&&looks.length>1&&looks.every(([n,color])=>n==="Delete"?color==="rgb(192, 57, 43)":color==="rgb(27, 58, 92)"),"pick answer",looks,"red Delete, navy peers");
}
export async function menu({p}:Visit,full=false){
  const trigger=p.locator(".builder-context > summary:visible").first();
  await trigger.click();await frames(p);
  const menu=p.locator(".builder-context[open]").first();
  const items=menu.locator("button:visible,a:visible,[role=menuitem]:visible"),n=await items.count();
  requireThat(n,"press ⋯",await menu.innerText(),"visible commands");
  const c=new Checks();
  for(let i=0;i<n;i++){
    const b=items.nth(i),cut=await notWhole(b);
    c.test(!cut,await b.innerText(),cut,"whole menu item");
  }
  await c.step("menu",()=>design(p,full?"section-menu-full":"section-menu",{root:".builder-context[open] .builder-pop",menu:true}));c.end();
}
