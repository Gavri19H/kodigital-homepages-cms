import type { Locator, Page } from "playwright";
import { it } from "vitest";
import { noteBreak } from "./cms-design";
import { picsDir } from "./dyn-t226-page";
import type { Row } from "./dyn-t309-table";
import { check, settle, toTop } from "./dyn-t364-b";

type Measure = (root:Locator, change:()=>Promise<void>) => Promise<void>;
export function longest(screen:string, width:number, run:(measure:Measure)=>Promise<void>) {
  const id = "T364-longest-"+screen+" "+width;
  it(id,async () => {
    const faults:string[]=[];
    let count=0;
    try {
      await run(async (root,change) => {
        const p = root.page();
        p.setDefaultTimeout(20000);
        await root.waitFor();
        await expand(root);
        const before=await layout(root);
        check(before.count>0, "controls", before);
        await change();
        await expand(root);
        await p.mouse.move(1,1);
        await settle(p);
        const result=await layout(root,before.rows);
        count=result.count;
        // Minimums measured with the individual edits on fc48bd1ca. At
        // desktop width "Different here" on Button uses one list.
        const minimum=screen==="panel-style" ? (width===390?582:568) :
          screen==="panel-beside" || screen==="panel-names-address" ? (width===390?495:483) : 1;
        if(count<minimum) faults.push("expected at least "+minimum+" controls, found "+count);
        faults.push(...result.errors);
        await capture(root,screen,width);
        if(screen==="panel-text" || screen==="themes-phone") await prove(p,id);
      });
      check(count>0 && !faults.length,count+" controls", [...new Set(faults)]);
      console.log("CASE "+id+" RIGHT: "+count+" controls, whole panel");
    } catch(e) {
      console.log("CASE "+id+" RED: "+String(e));
      throw e;
    }
  },240000);
}

export async function expand(root:Locator) {
  await root.locator("details").evaluateAll((ds:any[])=>ds.forEach(d=>d.open=!d.querySelector(":scope > .lg-pick-box")));
  await settle(root.page());
}

async function capture(root: Locator, screen:string, width:number) {
  const dir = picsDir();
  if (!dir) return;
  // Only after measurement. Unroll scrollports for the evidence at their measured width.
  await root.evaluate((r:any)=>{
    const win=r.ownerDocument.defaultView;
    for(const e of [...r.querySelectorAll("*"),r].reverse()){
      if(e.matches("input,textarea,select") || !e.clientHeight) continue;
      const s=win.getComputedStyle(e);
      if(e.scrollHeight>e.clientHeight+1 && /scroll|auto/.test(s.overflowY)){
        e.style.setProperty("max-height","none","important");
        e.style.setProperty("height","auto","important");
        e.style.setProperty("overflow","visible","important");
      }
    }
    for(let e=r;e && e!==r.ownerDocument.body;e=e.parentElement){
      e.style.setProperty("max-height","none","important");
      e.style.setProperty("height","auto","important");
      e.style.setProperty("overflow","visible","important");
      e.style.setProperty("position","relative","important");
    }
  });
  // Chromium clips fixed editor shells at the viewport even for full-page captures.
  const page=root.page(), viewport=page.viewportSize()!;
  const height=await root.evaluate((e:any)=>Math.ceil(e.getBoundingClientRect().height));
  if(height>viewport.height) await page.setViewportSize({width,height:height+180});
  await settle(page);
  await root.screenshot({path:dir+"/longest-"+screen+"-"+width+".png",animations:"disabled"});
  if(height>viewport.height) await page.setViewportSize(viewport);
}

// Keep full rectangles for cuts and split rows, including controls below the fold.
type Layout = { errors:string[]; rows:string[][]; count:number };
async function layout(root:Locator, before:string[][]=[]):Promise<Layout> {
  await toTop(root);
  return root.evaluate((scope:any, baseline:string[][]) => {
    const doc = scope.ownerDocument, win = doc.defaultView, bounds = scope.getBoundingClientRect();
    const errors = new Set<string>(), boxes:any[] = [], words:any[] = [];
    const css = (e:any) => win.getComputedStyle(e);
    const clean = (s:string) => s.replace(/\s+/g," ").trim().slice(0,60);
    const shown = (e:any) => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && css(e).clipPath!=="inset(50%)";
    const control = "button,input,textarea,select,summary,[role=button],[role=switch],[role=tab],[contenteditable=true],iframe";
    const name = (e:any) => clean(e.getAttribute("aria-label") || e.innerText || e.labels?.[0]?.innerText ||
      e.closest("[data-insp-control]")?.dataset.inspControl || e.placeholder || e.id || e.tagName);
    if (doc.documentElement.scrollWidth > win.innerWidth+1) errors.add("page wider than "+win.innerWidth);
    const inside = (e:any,r:any,label:string) => {
      if (r.left<Math.max(0,bounds.left)-1 || r.right>Math.min(bounds.right,win.innerWidth)+1)
        errors.add(label+" outside panel");
      for(let a=e; a && a!==scope.parentElement; a=a.parentElement) {
        const s=css(a), b=a.getBoundingClientRect();
        if (s.display==="contents" || s.display==="inline") continue;
        if (s.overflowX!=="visible" && (r.left<b.left-1 || r.right>b.right+1) ||
            /hidden|clip/.test(s.overflowY) && (r.top<b.top-1 || r.bottom>b.bottom+1)) {
          errors.add("cut "+label+" in "+name(a)); break;
        }
      }
    };
    const counts = new Map<string,number>();
    for (const e of scope.querySelectorAll(control)) {
      if(!shown(e)) continue;
      const r=e.getBoundingClientRect(), label=name(e);
      // Colour names are painted by the hex box's placeholder. The tiny
      // transparent select behind the arrow contributes no painted text.
      const placeholder=e.matches("input") && !e.value && /hex code/i.test(label) && e.placeholder;
      const option=placeholder || e.selectedOptions?.[0]?.label;
      if(option && e.clientWidth>1) {
        const s=css(e), ink=placeholder?win.getComputedStyle(e,"::placeholder"):s;
        const c=doc.createElement("canvas").getContext("2d"); c.font=ink.font || s.font;
        const room=e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight);
        if(c.measureText(option).width>room+1 && parseFloat(s.opacity)>0.1 && ink.color!=="rgba(0, 0, 0, 0)")
          errors.add("cut "+option+" in "+label+" ("+Math.round(room)+"px)");
      }
      if(r.width<1 || r.height<1) continue;
      const owner=e.parentElement.querySelector("[aria-label^='Edit the desktop value']")?.getAttribute("aria-label");
      const key=(e.closest("[data-insp-control]")?.dataset.inspControl||owner||"")+"/"+label;
      counts.set(key,(counts.get(key)||0)+1);
      boxes.push({e,r,label,key:key+"#"+counts.get(key)});
      inside(e.parentElement,r,label);
    }
    const walker=doc.createTreeWalker(scope,4);
    for(let n; (n=walker.nextNode());) {
      const e=n.parentElement, label=clean(n.data);
      if(!label || e.closest("script,style,svg,textarea,select,option,[contenteditable=true]")) continue;
      let a=e;
      while(css(a).display==="contents") a=a.parentElement;
      if (!shown(a)) continue;
      // Closed library rows and the part/preview header echo the operator's
      // name with an ellipsis. The Range also returns all the unpainted ink.
      let head=a;
      while(head!==scope && css(head).textOverflow!=="ellipsis") head=head.parentElement;
      if(head!==scope && (/W{10}/.test(label) || a.closest("summary,header,[data-t121=lib],[data-studio-topbar]"))) {
        if(head===a) words.push({e,r:head.getBoundingClientRect(),label});
        continue;
      }
      const range=doc.createRange(); range.selectNodeContents(n);
      for(const r of range.getClientRects()) {
        if(r.width<1 || r.height<1) continue;
        inside(e,r,label);
        words.push({e,r,label});
      }
    }
    const across=(a:any,b:any)=>Math.min(a.right,b.right)-Math.max(a.left,b.left);
    const down=(a:any,b:any)=>Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
    // Only intersect the ink each pane can show. Two items in the same
    // scrollport move together, so still check their rows below its fold.
    const painted=(item:any,other:any)=>{
      let {left,top,right,bottom}=item.r;
      for(let a=item.key?item.e.parentElement:item.e; a && a!==scope.parentElement; a=a.parentElement) {
        const s=css(a);
        if(s.display==="contents" || s.display==="inline") continue;
        const clips=(overflow:string)=>overflow!=="visible" && !(/auto|scroll/.test(overflow) && a.contains(other.e));
        const x=clips(s.overflowX), y=clips(s.overflowY);
        if(!x && !y) continue;
        const r=a.getBoundingClientRect(), l=r.left+a.clientLeft, t=r.top+a.clientTop;
        if(x) { left=Math.max(left,l); right=Math.min(right,l+a.clientWidth); }
        if(y) { top=Math.max(top,t); bottom=Math.min(bottom,t+a.clientHeight); }
      }
      return {left,top,right,bottom};
    };
    const all=boxes.concat(words);
    for(let i=0;i<all.length;i++) for(let j=i+1;j<all.length;j++){
      const a=all[i], b=all[j];
      if(down(a.r,b.r)<1 || across(a.r,b.r)<1) continue;
      if(a.key && (a.e.contains(b.e)||b.key&&b.e.contains(a.e))) continue;
      const first=painted(a,b), second=painted(b,a);
      if(across(first,second)>=1 && down(first,second)>=1) errors.add("overlap "+a.label+" / "+b.label);
    }
    const rows:string[][]=[];
    for(const a of boxes) for(const b of boxes) {
      if(a.e.parentElement!==b.e.parentElement || a.r.right>b.r.left || down(a.r,b.r)<1) continue;
      rows.push([a.key,b.key]);
    }
    for(const [left,right] of baseline) {
      const a=boxes.find(x=>x.key===left), b=boxes.find(x=>x.key===right);
      if(a && b && a.e.parentElement===b.e.parentElement && down(a.r,b.r)<1) errors.add("split row "+a.label+" / "+b.label);
    }
    return {errors:[...errors],rows,count:boxes.length};
  },before);
}

async function prove(p:Page, id:string) {
  const probe=p.locator("[data-t364-proof]");
  await p.evaluate(`(()=>{
    const area=document.createElement("div");
    area.dataset.t364Proof="";
    area.style.cssText="position:fixed!important;left:10px!important;top:10px!important;width:300px!important;height:130px!important;display:block!important;background:white!important;z-index:999999!important";
    for(const [i,text] of ["Widest","Left","Right","First","Second"].entries()) {
      const e=document.createElement("button");
      e.textContent=text;
      e.style.cssText="all:initial!important;position:absolute!important;display:block!important;white-space:nowrap!important;font:12px Inter!important;width:80px!important;height:22px!important;overflow:hidden!important;left:"+(i%2?0:100)+"px!important;top:"+(i<1?0:i<3?30:60)+"px!important";
      area.append(e);
    }
    // The bottom of Frame extends behind Funnel, but is clipped by its
    // pane. Move Funnel up for the fault so the visible parts really meet.
    const pane=document.createElement("div");
    pane.style.cssText="position:absolute!important;left:200px!important;top:0!important;width:100px!important;height:40px!important;overflow:auto!important";
    const frame=area.children[1].cloneNode(true), funnel=area.children[1].cloneNode(true);
    frame.textContent="Frame"; funnel.textContent="Funnel";
    funnel.style.setProperty("left","200px","important");
    funnel.style.setProperty("top","42px","important");
    pane.append(frame);
    area.append(pane,funnel);
    document.body.append(area);
  })()`);
  await settle(p);
  const clean=await layout(probe);
  check(!clean.errors.length,"clean rows including clipped frame",clean);
  await probe.evaluate((r:any)=>{
    r.children[0].style.setProperty("width","7px","important");
    r.children[2].style.setProperty("left","50px","important");
    r.children[4].style.setProperty("top","90px","important");
    r.lastElementChild.style.setProperty("top","34px","important");
  });
  await settle(p);
  const red=await layout(probe,clean.rows);
  await probe.evaluate((e:any)=>e.remove());
  for(const fault of ["cut Widest","overlap Left / Right","split row First / Second","overlap Frame / Funnel"]) {
    const hit=red.errors.find(s=>s.includes(fault) && !clean.errors.includes(s));
    check(hit,"missed "+fault,{clean,red});
    noteBreak("Phone and computer",id+" "+fault,hit);
  }
}

// The normal Style controls replace the inspector on almost every edit.
// Apply the independent values from the longest Button and Address edits
// together, after reading the original rows. fillAll still visits every
// control, including anything revealed by a choice or added in the future.
export async function seedStyle(r:Row) {
  const button=r.part==="button", colour="button_secondary_bg";
  const look:Record<string,string|number|boolean>={
    "text.font":"Playfair Display", "text.weight":900, "text.case":"upper", "text.italic":true,
    "text.decoration":"underline", "text.smoothing":"auto", "text.balance":true, "text.scale":2.5,
    "text.align":"justify", "text.colour":colour, "size.box_sizing":"content", "size.basis":2000,
    "box.fill.type":"gradient", "box.fill.colour":colour, "box.fill.colour2":colour, "box.fill.angle":359,
    "box.overlay.colour":colour, "box.overlay.direction":"bottom", "box.visible":true,
    "box.border.width":24, "box.border.colour":colour, "box.border.sides":"bottom",
    "box.shadow.step":"xl", "box.shadow.x":button?0:-100, "box.shadow.y":-100,
    "box.shadow.blur":200, "box.shadow.spread":-100, "box.shadow.colour":colour,
    "place.below":-400, "place.left":-400, "place.right":-400, "place.align":"stretch",
    "place.offset_x":-48, "place.offset_y":-48, "place.self":"stretch", "place.content_align":"center",
    "place.bleed":true, "place.order":"behind"
  };
  if(button) look["size.min_height"]=52;
  else { look["box.border.style"]="dashed"; look["place.layout"]="stack"; }
  for(const corner of ["all","tl","tr","bl","br"]) look["box.corners."+corner]=999;
  for(const edge of ["top","right","bottom","left"]) look["box.pad."+edge]=400;
  const neighbours=`page column header_row progress_row progress_track progress_fill progress_label pinned_bar
    popup footer_row frame_background back_button headline sub_line body_text helper_text legal_text highlight
    big_number field_label error_text chart_label chart_drawing answer_list answer_card answer_text answer_picture
    answer_tick chip button button_text input unit_switch slider slider_fill slider_handle info_card info_card_text
    group_box review_card review_text picture divider slot link list_icon`;
  for(const role of neighbours.split(/\s+/)) look["place.above_after."+role]=-400;
  for(const state of button?["hover","pressed","off"]:["wrong"]) {
    const values={fill:colour,text_colour:colour,border_colour:colour,border_width:20,
      opacity:1,scale:1.5,tick:"show",time_ms:2000,curve:"ease-in-out"};
    for(const [key,value] of Object.entries(values)) look["state."+state+"."+key]=value;
  }
  const body=structuredClone(r.body), item=body.content_json.components[1];
  item.look={...item.look,[button?"button":"input"]:look};
  if(button) {
    // Switching to Text link clears an existing fill. Set the look and
    // its matching background together, as they stand after the edits.
    item.props.dyn={...item.props.dyn,button_look:{
      look:"text_link",width:"fit",label_px:14,label_weight:600,disabled_fill:colour,
      inset_px:99,bottom_px:99,max_width_px:99
    },stick:{to:"bottom_after_first"}};
    item.design_overrides={buttonBackground:colour};
  }
  await r.seed(body);
  await r.p.reload({waitUntil:"domcontentloaded"});
  await r.open();
  await expand(r.p.locator('[data-insp-entry="part-'+r.entry+'"]').filter({visible:true}).first());
}

// Re-read after each change. Several choices replace all the controls below them.
export async function fillAll(root:Locator) {
  const done:string[]=[];
  const p=root.page();
  for(let pass=0;pass<320;pass++) {
    const targets=await root.evaluate((r:any,used:string[])=>{
      const w=r.ownerDocument.defaultView;
      const changed:string[]=[];
      const canvas=r.ownerDocument.createElement("canvas").getContext("2d");
      const seen=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.offsetWidth>1 && !e.disabled && !e.readOnly;
      const rank=(s:string)=>/^Exact|^Own( value)?$|^px$|^Custom$|^Keep on phones$/i.test(s)?1e6:
        /^Show$|^Yes$/.test(s)?1e5:/^(Not set|None|No$|Inherit|Base design|Funnel default|Design default|Default|Use theme|Theme$|Choose|Funnel setting|Hide$)/i.test(s)?-1:canvas.measureText(s).width;
      const candidates=(els:any[],label:(e:any)=>string)=>els.filter(seen).sort((a,b)=>rank(label(b))-rank(label(a)));
      const counts = new Map<string,number>();
      for(const d of r.querySelectorAll("details:not([open])")) if(!d.querySelector(":scope > .lg-pick-box")) d.open=true;
      for(const e of r.querySelectorAll('select,button[aria-pressed],button[role=radio],[role=switch],input,textarea')) {
        if(!seen(e)||e.matches('[data-insp-tab-btn], [aria-haspopup], [type=file], [type=hidden], [type=radio], [type=submit]')) continue;
        const field=e.closest("[data-insp-control],.lg-set");
        const name=field?.dataset.inspControl || field?.querySelector("label,.form-label")?.innerText || e.id || e.getAttribute("aria-label") || "";
        if(/different-here|customise|customize|role-to-edit/.test(name) || e.closest("[data-t121=lib]")) continue;
        canvas.font=w.getComputedStyle(e).font;
        let value="", mode="fill";
        if(e.matches("[role=switch],[type=checkbox]")) {
          if(e.checked || e.getAttribute("aria-checked")==="true") continue;
          mode="click";
        } else if(e.matches("select")) {
          const options=[...e.options].filter(o=>!o.disabled && !o.hidden && o.label.trim());
          const best=options.sort((a,b)=>rank(b.label)-rank(a.label))[0];
          if(options.some(o=>/^(Field label|Button text)$/.test(o.label)) && !options.some(o=>o.label==="Brand")) continue;
          if(!best) continue;
          mode="select"; value=best.value;
        } else if(e.matches("button")) {
          const group=candidates([...e.parentElement.children].filter(b=>b.matches("button[aria-pressed],button[role=radio]")),(b:any)=>b.innerText);
          if(group.some(b=>/^(Button text|Field label|Use for funnel)$/.test(b.innerText)) || group.length<2 || group[0]!==e) continue;
          mode="click"; value=e.innerText;
        } else if(e.type==="number" || /decimal|numeric/.test(e.inputMode)) {
          value=e.min?.startsWith("-") && e.min.length>e.max.length ? e.min : e.max ||
            (e.parentElement.innerText.includes("5000")?"5000":/opacity|scale/i.test(name)?"1":"99");
        } else if(e.matches("textarea,input[type=text],input:not([type]),input[type=search]")) {
          if(/hex code/i.test(e.getAttribute("aria-label")||"") || e.placeholder?.includes("#") || e.value.startsWith("#")) continue;
          else value="W".repeat(e.maxLength>=0?e.maxLength:120);
        } else continue;
        const base=name+" "+e.getAttribute("aria-label")+" "+e.type+" "+mode+" "+value;
        counts.set(base,(counts.get(base)||0)+1);
        const key=base+" #"+counts.get(base);
        // Related choices can reset a number on the next redraw. Fill a
        // cleared number once more, after the controls that depend on it.
        const retry=mode==="fill" && e.type==="number" && !e.value && used.includes(key);
        if(used.includes(retry?key+" retry":key) || mode!=="click" && e.value===value ||
          mode==="click" && e.matches("[aria-pressed=true],[aria-checked=true]")) continue;
        // Batch edits only while the same controls still exist. Each change
        // goes through the editor. A redraw ends this batch immediately.
        if(!e.isConnected) break;
        changed.push(retry?key+" retry":key);
        if(mode==="click") e.click();
        else {
          e.focus({preventScroll:true});
          e.value=value;
          e.dispatchEvent(new w.Event("input",{bubbles:true}));
          if(e.isConnected) e.dispatchEvent(new w.Event("change",{bubbles:true}));
          e.blur();
        }
        if(!e.isConnected || changed.length>=12) break;
      }
      return changed;
    },done);
    if(!targets.length) return done.length;
    done.push(...targets);
    await settle(p);
  }
  throw new Error("controls kept changing "+JSON.stringify(done));
}
