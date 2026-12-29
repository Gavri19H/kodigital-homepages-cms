import type { Locator, Page } from "playwright";
import { judge, noteBreak, twice, type Finding } from "./cms-design";

export const groups = "[data-part-group]";
export const head = groups + " > summary";
export const tools = "[data-studio-selection-toolbar]";
export const toolItems = "button,summary,[role=button],a[href],select";
export const menuAction=":is(button,a[href],summary,[role=menuitem],[role=button]):not([role=switch])";
export const switchInput = "input[type=checkbox],[role=switch]";
export const liveNotice = "Live in 1 funnel. Visitors see it once you save.";
export const failedCheck = "Live check failed. Try again.";

// Poll from the parent so a replaced canvas document can't satisfy the
// check with the old Layers selection or the inspector's default value.
export function textPlacement({frame,report}:{frame:string;report:boolean}) {
  const doc=(globalThis as any).document.querySelector(frame)?.contentDocument;
  const group=doc?.querySelector('[data-question-id="group"]');
  const card=group?.querySelector(".lg-card-panel")?.getBoundingClientRect();
  const image=group?.querySelector('img[alt="Sun"]');
  const sun=image?.getBoundingClientRect();
  const lines:{top:number;bottom:number;width:number}[]=[];
  if (group) {
    const text=doc.createTreeWalker(group,4);
    while (text.nextNode()) {
      const node=text.currentNode;
      if (node.data.trim()!=="New text" || !node.parentElement.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
      const range=doc.createRange();
      range.selectNodeContents(node);
      const {top,bottom,width}=range.getBoundingClientRect();
      if (width>0 && bottom>top) lines.push({top,bottom,width});
    }
  }
  const ok=!!(card?.height && sun?.height && image.complete && image.naturalWidth &&
    lines.length===1 && lines[0]!.top>=card.bottom-0.5 && lines[0]!.bottom<=sun.top+0.5);
  return report ? {ok,card,sun,lines,words:group?.innerText} : ok;
}

export type Surface = {
  kind: "parts" | "tools" | "menu" | "live";
  root: string;
  items: string;
  phone?: string;
};
export const liveView: Surface = {kind:"live",root:"[data-part-card-confirm]",items:"button,[role=button],a[href]"};

// Text ranges catch a second line even when the button itself has a fixed
// height. Compare with the clipping ancestors before judge tries scrolling.
export async function review(page: Page, view: Surface): Promise<Finding[]> {
  const { issues, names, choiceTools } = await page.evaluate(({view,groups,head,switchInput,liveNotice,menuAction}) => {
    const win = globalThis as any, doc = win.document, root = doc.querySelector(view.root);
    const issues: Finding[] = [], names: string[] = [], choiceTools:string[]=[];
    function fail(rule:string, what:string, value:unknown) {
      issues.push({rule, says: what + " " + JSON.stringify(value)});
    }
    const box = (e:any) => e.getBoundingClientRect(), css = (e:any) => win.getComputedStyle(e);
    const shown = (e:any) => e.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}) && box(e).width && box(e).height;
    const all = (sel:string):any[] => [...root.querySelectorAll(sel)].filter(shown);
    const intersects = (a:any,b:any) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const items = [...root.querySelectorAll(view.items)].filter(e=>shown(e) ||
      view.kind==="menu" && e.matches("label") && css(e).display==="contents" &&
      [...e.querySelectorAll("*")].some(shown));
    if (!items.length) fail("Controls","missing controls in",view.kind);
    // Measure painted edges. The palette overrides its grid gap at small
    // widths and the toolbar may put its last action inside a summary.
    if (view.kind==="parts" || view.kind==="tools") {
      const tiles=view.kind==="parts", expected=tiles ? 5 : 4;
      const gap=(a:any,b:any,distance:number,axis:string)=>{
        if (Math.abs(distance-expected)>.1)
          fail("Look",(tiles ? "tile" : "tool")+" "+axis+" gap",{expected,distance,from:a.innerText,to:b.innerText});
      };
      for (const el of items) {
        const r=box(el);
        const peers=items.filter(t=>t!==el && (!tiles || t.parentElement===el.parentElement));
        const next=peers.filter(t=>box(t).left>r.left && Math.min(box(t).bottom,r.bottom)>Math.max(box(t).top,r.top))
          .sort((a,b)=>box(a).left-box(b).left)[0];
        if (next) gap(el,next,box(next).left-r.right,"horizontal");
        if (!tiles) continue;
        const below=peers.filter(t=>box(t).top>r.top && Math.min(box(t).right,r.right)>Math.max(box(t).left,r.left))
          .sort((a,b)=>box(a).top-box(b).top)[0];
        if (below) gap(el,below,box(below).top-r.bottom,"vertical");
      }
    }
    const frame = view.phone && box(doc.querySelector(view.phone));
    // The toolbar can be narrower than its painted contents. Check the
    // viewport and actual clipping ancestors, including for nested labels.
    function checkEdges(e:any,name:string) {
      const r=box(e);
      if (r.left < -1 || r.right > win.innerWidth+1 || (view.kind==="tools" || view.kind==="live") && (r.top < -1 || r.bottom > win.innerHeight+1))
        fail("Phone and computer","cut at window",[name,r]);
      for (let p=e.parentElement; p && p!==doc.body; p=p.parentElement) {
        // A modal is painted in the top layer, outside the library's clip.
        if (view.kind==="live" && p===root.parentElement) break;
        const s=css(p), b=box(p);
        if ((s.overflowY!=="visible" && (r.top<b.top-1 || r.bottom>b.bottom+1)) ||
            (s.overflowX!=="visible" && (r.left<b.left-1 || r.right>b.right+1))) {
          fail("Phone and computer","cut at edge",[name,r,b]);
          break;
        }
      }
    }
    if (view.kind==="live") {
      const notice=all("#lg-add-card-notice")[0];
      const words=notice?.innerText.trim().replace(/\s+/g," ");
      if (words!==liveNotice) fail("Words","live question",root.innerText);
      const actions=items.map(e=>e.innerText.trim());
      if (items.length!==2 || !items.some(e=>e.matches("[data-part-card-cancel]")) ||
          !items.some(e=>e.matches("[data-part-card-accept]")) || items.some(e=>e.disabled))
        fail("Controls","expected cancel and confirm",actions);
      checkEdges(root,"live question");
      if (notice) {
        checkEdges(notice,words);
        if (items.some(e=>box(e).top<box(notice).bottom-1))
          fail("Layout","actions must follow question",[box(notice),items.map(box)]);
      }
    }
    if (view.kind==="tools") {
      const row=box(root), desk=box(doc.querySelector(".builder-desk"));
      for (const e of all("*")) {
        if (items.includes(e) || e.closest("svg *,option,script,style") || css(e).clipPath==="inset(50%)") continue;
        const r=box(e);
        if (r.left<row.left-1 || r.right>row.right+1) checkEdges(e,e.innerText || e.tagName);
        if (r.left<desk.left-.5 || r.right>desk.right+.5)
          fail("Phone and computer","tool content outside canvas",[e.innerText,r,desk]);
      }
    }
    if (view.kind === "parts") {
      if (/not available here\./i.test(root.innerText))
        fail("Words","unhelpful Add refusal",root.innerText);
      const heads = all(head);
      if (!heads.length) fail("Controls","no group heads",head);
      const bottom=Math.max(...heads.map(h=>box(h.parentElement).bottom));
      const actions=all("a,button,[role=link],[role=button],summary").filter(e=>!e.closest(groups));
      const links=actions.filter(e=>/page\s+frame/i.test(e.innerText));
      const footer=actions.filter(e=>box(e).top>=bottom-1);
      const describe=(e:any)=>({words:e.innerText,rect:box(e)});
      if (links.length!==1 || footer.length!==1 || links[0]!==footer[0])
        fail("Layout","expected one Page frame link below groups",{bottom,links:links.map(describe),footer:footer.map(describe)});
      for (const link of links) {
        const s=css(link);
        const generated=(pseudo:string)=>{
          const style=win.getComputedStyle(link,pseudo);
          return style.display!=="none" && style.visibility==="visible" && style.content.startsWith('"')
            ? style.content.slice(1,-1) : "";
        };
        const label=[generated("::before"),link.innerText,generated("::after")].join(" ").trim().replace(/\s+/g," ");
        const crosses=all("*").filter(e=>box(e).top>=bottom-1 && e.innerText?.includes("×")).map(describe);
        if (label!=="Page frame ›" || crosses.length)
          fail("Words","expected Page frame › without ×",{label,crosses});
        if (s.color!=="rgb(42, 93, 147)" || s.backgroundColor!=="rgba(0, 0, 0, 0)" || s.backgroundImage!=="none")
          fail("Look","Page frame link ink or ground",[label,s.color,s.backgroundColor,s.backgroundImage]);
      }
      if (win.innerWidth === 1280) {
        for (const el of heads) if (box(el.parentElement).bottom>win.innerHeight+1)
          fail("Minimal","group below window",[el.innerText,box(el.parentElement)]);
      }
      for (const el of [root,...all("*")]) {
        if (/auto|scroll/.test(css(el).overflowY) && el.scrollHeight > el.clientHeight+1)
          fail("Minimal","list scrolls inside",[el.scrollHeight,el.clientHeight]);
      }
    }
    for (const [i,e] of items.entries()) {
      const r = box(e), lines:any[] = [], words:string[] = [];
      const walker = doc.createTreeWalker(e,win.NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const n = walker.currentNode;
        if (!n.data.trim() || n.parentElement.closest("svg,script,style,select,option")) continue;
        const range = doc.createRange(); range.selectNodeContents(n);
        const rects = [...range.getClientRects()].filter(t=>t.width && t.height);
        if (!rects.length || css(n.parentElement).visibility==="hidden") continue;
        words.push(n.data);
        lines.push(...rects);
      }
      const name = words.join(" ").trim().replace(/\s+/g," ") || e.getAttribute("aria-label") || e.title || "";
      if (!name) fail("Words","unnamed control",r);
      // Usage count and section name are data. Select options aren't labels.
      if (!/^(?:used in \d+ funnels?|not used in a funnel yet)$/i.test(name)) {
        names.push(name);
        for (const piece of /^On answer\s*·/i.test(name) ? name.split("·") : [name]) {
          if (piece.split(/\s+/).filter((w:string)=>/[\p{L}\p{N}]/u.test(w)).length > 3)
            fail("Words","long name",name);
        }
      }
      if (view.kind==="menu") continue;
      for (const other of items.slice(0,i)) if (intersects(box(other),r))
        fail("Phone and computer","overlapping controls",[other.innerText,box(other),name,r]);
      if (lines.some(t=>t.left<r.left-1 || t.right>r.right+1 || t.top<r.top-1 || t.bottom>r.bottom+1))
        fail("Phone and computer","words outside control",[name,lines,r]);
      if (lines.length && Math.max(...lines.map(t=>t.top)) >= Math.min(...lines.map(t=>t.bottom)))
        fail("Phone and computer","name on several lines",[name,lines]);
      checkEdges(e,name);
      if (view.kind==="tools") {
        if (intersects(r,frame)) fail("Canvas","tool on phone",[name,r,frame]);
        const first=box(items[0]);
        if (Math.abs((r.top+r.bottom-first.top-first.bottom)/2)>2)
          fail("Layout","tools on separate rows",[name,r,first]);
        const canvas=box(doc.querySelector(".builder-desk"));
        if (r.left<canvas.left-.5 || r.right>canvas.right+.5 || r.top<canvas.top-.5 || r.bottom>canvas.bottom+.5)
          fail("Phone and computer","tool outside canvas",[name,r,canvas]);
        const s=css(e);
        // These independent toolbar actions expose aria-pressed. They have
        // button typography even though judge classifies them as choices.
        if (e.matches("[data-choice-act][aria-pressed]")) choiceTools.push(name);
        if (s.fontSize!=="11.5px" || s.fontWeight!=="600")
          fail("Look","tool font expected 600 11.5px",[name,s.fontWeight,s.fontSize]);
        const signOnly=!/[\p{L}\p{N}]/u.test(words.join(""));
        if (s.paddingTop!=="5px" || s.paddingBottom!=="5px" ||
            [s.paddingLeft,s.paddingRight].some(v=>v!=="12px" && !(signOnly && parseFloat(v)<12)))
          fail("Look","tool padding",[name,s.padding]);
      } else if (view.kind==="live") {
        const first=box(items[0]);
        if (Math.abs(r.top-first.top)>1 || Math.abs(r.height-first.height)>1)
          fail("Phone and computer","live buttons on separate rows",[first,r]);
        const s=css(e), main=e.matches("[data-part-card-accept]");
        if (s.borderRadius!=="7px" || (main
          ? s.backgroundColor!=="rgb(27, 58, 92)" || s.color!=="rgb(255, 255, 255)"
          : s.backgroundColor!=="rgb(255, 255, 255)" || !parseFloat(s.borderTopWidth)))
          fail("Look","live button",[name,s.borderRadius,s.backgroundColor,s.color,s.borderTopWidth]);
      } else {
        const list=box(root);
        if (r.left<list.left-1 || r.right>list.right+1 || r.top<list.top-1 || r.bottom>list.bottom+1)
          fail("Phone and computer","tile past list",[name,r,list]);
        if (win.innerWidth===1280 && r.bottom>win.innerHeight+1) fail("Minimal","tile below window",[name,r]);
        if (css(e).borderRadius!=="7px") fail("Look","tile corner",[name,css(e).borderRadius]);
        const peers=items.filter(t=>t.parentElement===e.parentElement && Math.abs(box(t).top-r.top)<1);
        const group=items.filter(t=>t.parentElement===e.parentElement);
        if (peers.length!==(group.length%2 && group.at(-1)===e ? 1 : 2))
          fail("Controls","tiles per row",[name,peers.length]);
      }
    }
    if (view.kind==="tools" && shown(root) && intersects(box(root),frame))
      fail("Canvas","toolbar on phone",[box(root),frame]);
    if (view.kind==="menu") {
      for (const action of all(menuAction+":not([data-studio-usage])")) {
        const s=css(action);
        if (s.paddingTop!=="4px" || s.paddingBottom!=="4px" || s.paddingLeft!=="7px" || s.paddingRight!=="7px")
          fail("Look","menu action padding",[action.innerText,s.padding,action.outerHTML]);
      }
      const switches=all(switchInput);
      const entries=all("a,button,summary,[role=menuitem],[role=button],"+switchInput)
        .map(e=>({name:(e.innerText || e.getAttribute("aria-label") || e.tagName).trim(),rect:box(e)}))
        .sort((a,b)=>a.rect.top-b.rect.top || a.rect.left-b.rect.left);
      const archives=entries.filter(e=>e.name==="Archive");
      if (archives.length!==1 || entries.at(-1)!==archives[0])
        fail("Layout","Archive must be last",entries);
      if (!switches.length) fail("Controls","no visible switch",view.kind);
      for (const control of switches) {
        const row=control.labels?.[0] || control.closest("label") || control.parentElement;
        const range=doc.createRange(), text=doc.createTreeWalker(row,win.NodeFilter.SHOW_TEXT);
        let found=false;
        while (text.nextNode()) {
          if (!text.currentNode.data.trim()) continue;
          range.selectNodeContents(text.currentNode);
          for (const t of range.getClientRects()) if (t.width) {
            found=true;
            const b=box(control);
            if (b.left<t.right || b.bottom<=t.top || b.top>=t.bottom)
              fail("Controls","switch must follow label",[row.innerText,t,b]);
          }
        }
        if (!found) fail("Controls","no switch label",box(control));
      }
    }
    return {issues,names,choiceTools};
  },{view,groups,head,switchInput,liveNotice,menuAction});
  const shared=view.kind==="menu" ? await menuJudge(page,{root:view.root},1) :
    await judge(page,{root:view.root,fits:view.kind==="live"});
  // The measurements above use the canvas edge and tool typography. Only
  // replace the two generic classifications superseded by those rules.
  const common=shared.filter(f=>view.kind!=="tools" || !(
    f.rule==="Phone and computer" && page.viewportSize()?.width===1280 && f.says.startsWith("stands past the edge: ") ||
    f.rule==="Look" && choiceTools.some(name=>f.says==="choice in 11.5 px instead of 10.5: "+name)
  ));
  return [...issues, ...twice(names), ...common];
}

// T118 repair. Compare to ink and clickable controls, including neighbours.
// Feed this the actual painted strips (not the rectangle enclosed by a ring).
type Bounds118 = { left: number; top: number; right: number; bottom: number };
type Mark118 = Bounds118 & { name: string };
// Playwright serialises a callback without its closure. Pass the very same
// glyph reader to the Lake and selection probes, in the same layout sample.
export function withInk<A,R>(page:Page, read:(args:A,ink:typeof glyphReader)=>R,args:A):Promise<R> {
  return page.evaluate(`{ const __name=f=>f; (${read.toString()})(${JSON.stringify(args)},${glyphReader.toString()}) }`) as Promise<R>;
}

export type GlyphReader=typeof glyphReader;
function glyphReader(doc:any,forTag=false) {
  const pen=doc.createElement("canvas").getContext("2d"), range=doc.createRange();
  return (n:any):Mark118[]=>{
    // For a name, reserve each entire rendered line except the first
    // three pixels. Keep the descenders. Handles and pointer targets still
    // use individual painted glyphs, and controls keep their full boxes.
    if (forTag) {
      range.selectNodeContents(n);
      return [...range.getClientRects()].filter(r=>r.width && r.height>3).map((r,i)=>({
        left:r.left,right:r.right,top:r.top+3,bottom:r.bottom,name:n.data.trim()+" ["+i+"]"
      }));
    }
    const style=doc.defaultView.getComputedStyle(n.parentElement);
    pen.font=[style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(" ");
    pen.fontKerning=style.fontKerning;
    pen.textBaseline="alphabetic";
    const result:Mark118[]=[];
    let i=0;
    for (const char of n.data) {
      const start=i;
      i+=char.length;
      if (!char.trim()) continue;
      range.setStart(n,start); range.setEnd(n,i);
      const letter=style.textTransform==="uppercase" ? char.toUpperCase() :
        style.textTransform==="lowercase" ? char.toLowerCase() : char;
      const m=pen.measureText(letter);
      for (const r of range.getClientRects()) if (r.width && r.height) {
        // Chromium's range starts at the top of the font ascent. Each
        // glyph has its own bearings and its own extent above/below that baseline.
        const baseline=r.top+m.fontBoundingBoxAscent;
        result.push({left:r.left-m.actualBoundingBoxLeft,right:r.left+m.actualBoundingBoxRight,
          top:baseline-m.actualBoundingBoxAscent,bottom:baseline+m.actualBoundingBoxDescent,
          name:n.data.trim()+" ["+start+"]"});
      }
    }
    return result;
  };
}

// Subpixel ink fringe is not a covered pixel. Measure in phone CSS
// pixels before the outer editor scales the drawing.
function coversInk(a:Bounds118,b:Bounds118) {
  return Math.min(a.right,b.right)-Math.max(a.left,b.left)>=1 &&
    Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>=1;
}

function pickedClearance(
  part: Bounds118, phone: Bounds118, frames: Bounds118[],
  marks: Mark118[], letters: Mark118[], shortText: boolean,
) {
  const errors: string[] = [];
  for (const frame of frames) for (const edge of ["top", "bottom", "left", "right"] as const) {
    const sign = edge === "top" || edge === "left" ? 1 : -1;
    const gap = (part[edge] - frame[edge]) * sign;
    const room = (part[edge] - phone[edge]) * sign;
    if (gap > 6 || gap < Math.max(0, Math.min(3, room)))
      errors.push(`frame ${edge} ${gap}px outside, room ${room}px, expected 3–6px`);
  }
  for (const mark of marks) {
    if (shortText && /side handle/.test(mark.name) && (part.bottom - part.top) < 24)
      errors.push(`short Text has ${mark.name}`);
    for (const r of letters) if (mark.name.startsWith("name tag ") ? coversInk(mark,r) :
        Math.min(mark.right, r.right) > Math.max(mark.left, r.left) + .1 &&
        Math.min(mark.bottom, r.bottom) > Math.max(mark.top, r.top) + .1)
      errors.push(`${mark.name} covers ${r.name} ${JSON.stringify({mark, r})}`);
  }
  return errors;
}

function pickedColour(paints: string[], ring: string | null, older: boolean) {
  const orange = (value: string) => [...value.matchAll(/rgba?\((\d+), (\d+), (\d+)/g)]
    .some(([, r, g, b]) => Number(r) > 175 && Number(g) > Number(b) + 25 && Number(r) > Number(g) + 25);
  if (older) return ring==="rgb(232, 93, 38)" ? [] : [`older editor answer ring ${ring}, expected orange`];
  const errors = paints.filter(orange).map(s => `orange canvas mark ${s}`);
  if (ring !== null && ring !== "rgb(27, 58, 92)") errors.push(`picked answer ring ${ring}, expected #1B3A5C`);
  return errors;
}

export const refusedTile = {
  "Pop-up": "Set Show as to A pop-up first.",
  "Answer toast": "Pick a question with answers.",
  blocked: "Already moves on. Change “After an answer” first, in Content.",
  "Exit offer": "Add it in the funnel: Logic, Pop-ups.",
} as const;

type Picked = "inside" | "card" | "next" | "route";
type Named = Picked | "origin" | "local";
type CanvasSelectors = {frame:string; phone:string; tags:string};
const pond = '[data-lg-choice="pond"]';

// Measure distance to the painted edges, including a tag straddling
// a corner. A tag floating in the middle of a large part is still detached.
function touches(tag:Bounds118, edge:Bounds118) {
  const near=(at:number,start:number,end:number)=>start<=at+1 && end>=at-1;
  return tag.left<edge.right && tag.right>edge.left &&
    (near(edge.top,tag.top,tag.bottom) || near(edge.bottom,tag.top,tag.bottom)) ||
    tag.top<edge.bottom && tag.bottom>edge.top &&
    (near(edge.left,tag.left,tag.right) || near(edge.right,tag.left,tag.right));
}

// T200: with no free corner the name stands in the nearest free place and covers nothing. Nearest means that it
// stands in the corner, or touches what keeps it from there: at most 2 px lie between them.
function nearestPlace(frame:Bounds118,name:Bounds118,viewport:Bounds118,taken:Bounds118[]) {
  const covered=taken.filter(b=>coversInk(name,b));
  const inside=name.left>=viewport.left-1 && name.right<=viewport.right+1 && name.top>=viewport.top-1 && name.bottom<=viewport.bottom+1;
  const beside=name.left>=frame.left-1 && name.left<=frame.left+10 || taken.some(b=>b.top<name.bottom+1 && b.bottom>name.top-1 && b.right>=frame.left &&
    name.left-b.right>=-1 && name.left-b.right<=2);
  return inside && !covered.length && beside ? [] :
    ["Canvas expected the nearest free place "+JSON.stringify({frame,name,viewport,covered,inside,beside})];
}

// Reflect the name's actual inset and overlap onto all four frame corners.
// A caption is ink at the top of the frame, never a second frame above it.
function firstCorner(frame:Bounds118,tag:Bounds118,viewport:Bounds118,ink:Bounds118[]) {
  const width=tag.right-tag.left, height=tag.bottom-tag.top;
  const inset=Math.min(tag.left-frame.left,frame.right-tag.right);
  const overlap=Math.min(tag.bottom-frame.top,frame.bottom-tag.top);
  const dx=Math.max(0,Math.min(10,inset)), dy=Math.max(-1,Math.min(4,overlap));
  const options=["upper left","upper right","lower left","lower right"].map((name,i)=>{
    const left=i%2 ? frame.right-width-dx : frame.left+dx;
    const y=i<2 ? frame.top-height+dy : frame.bottom-dy;
    const rect={left,right:left+width,top:y,bottom:y+height};
    const free=left>=viewport.left-1 && rect.right<=viewport.right+1 && y>=viewport.top-1 && rect.bottom<=viewport.bottom+1 &&
      !ink.some(word=>coversInk(rect,word));
    return {name,free,...rect};
  });
  const index=options.findIndex(c=>c.free);
  const expected=options[Math.max(index,0)]!;
  const placed=inset>=0 && inset<=10 && overlap>=-1 && overlap<=4 &&
    Math.abs(expected.left-tag.left)<.1 && Math.abs(expected.top-tag.top)<.1;
  return {options,index,errors:placed ? [] : ["Canvas expected "+expected.name+(index<0 ? " fallback" : "")+
    " corner "+JSON.stringify({frame,tag,options,viewport,inset,overlap})]};
}

// Work in unscaled iframe pixels. Include the inert corner squares as well
// as live resize handles. A CSS outline lives outside its DOM rectangle.
async function decoration(page:Page, id:Named, selectors:CanvasSelectors, move?:{left:number;top:number}) {
  const tagSelector=selectors.tags+",[data-selection-chrome]";
  const state=await withInk(page,({id,selectors,pond,tagSelector,move},glyphReader)=>{
    const outer=(globalThis as any).document, iframe=outer.querySelector(selectors.frame);
    const doc=iframe.contentDocument, win=doc.defaultView;
    const css=(e:any)=>win.getComputedStyle(e);
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
      e.getBoundingClientRect().width>0 && e.getBoundingClientRect().height>0;
    const bounds=(r:Bounds118,by=0)=>({left:r.left-by,top:r.top-by,right:r.right+by,bottom:r.bottom+by});
    const root=doc.querySelector('[data-question-id="'+id+'"]');
    const part=bounds(root.getBoundingClientRect());
    if (part.right===part.left && id==="route") {
      const choices=[...root.querySelectorAll("[data-lg-choice]")].map(e=>e.getBoundingClientRect());
      Object.assign(part,{left:Math.min(...choices.map(r=>r.left)),right:Math.max(...choices.map(r=>r.right)),
        top:Math.min(...choices.map(r=>r.top)),bottom:Math.max(...choices.map(r=>r.bottom))});
    }
    const phone={left:0,top:0,right:win.innerWidth,bottom:win.innerHeight};
    const pane=outer.querySelector(selectors.phone), f=iframe.getBoundingClientRect(), scale=f.width/iframe.offsetWidth;
    const y=pane.getBoundingClientRect().top+pane.clientTop;
    const viewport={...phone,top:Math.max(0,(y-f.top)/scale-iframe.clientTop),
      bottom:Math.min(phone.bottom,(y+pane.clientHeight-f.top)/scale-iframe.clientTop)};
    const chrome=tagSelector+",[data-m04-height-handle],[data-resize-handle],[data-field-resize-handle],[data-width-handle]";
    const obstacles:Bounds118[]=[...doc.querySelectorAll("img,video,button,input,textarea,select,[data-lg-choice]")]
      .filter(el=>visible(el) && !el.closest(chrome) && el!==root && !el.contains(root)).map(el=>bounds(el.getBoundingClientRect()));
    const marks:Mark118[]=[], letters:Mark118[]=[], frames:Bounds118[]=[], paints:string[]=[];
    const faults:string[]=[];
    if (!(part.right>part.left && part.bottom>part.top)) faults.push("empty picked part "+JSON.stringify(part));
    const addFrame=(r:Bounds118,w:number)=>{
      frames.push(r);
      marks.push({...r,name:"top frame",bottom:r.top+w},{...r,name:"bottom frame",top:r.bottom-w},
        {...r,name:"left frame",right:r.left+w},{...r,name:"right frame",left:r.right-w});
    };
    const nodes=[...doc.querySelectorAll(tagSelector)];
    const tags:(Mark118 & {index:number})[]=[];
    const ignore=chrome+",[data-choice-ghost],[data-choice-x],script,style,option,template";
    const words=doc.createTreeWalker(doc.body,4);
    const ink=glyphReader(doc), lines=glyphReader(doc,true), tagLines:Mark118[]=[], neighbours:Mark118[]=[], titles:Bounds118[]=[];
    // These unique fixture labels can stand outside the framed control.
    // Never adopt a preceding group heading or the next question's label.
    const caption=id==="route" ? "Pick a trail" : id==="origin" ? "Origin" : null;
    while (words.nextNode()) {
      const n=words.currentNode, el=n.parentElement;
      if (!n.data.trim() || el.closest(ignore) || css(el).visibility!=="visible" || el.closest("[hidden]") ||
          css(el).display!=="contents" && !el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
      const glyphs=ink(n), reserved=lines(n);
      letters.push(...glyphs);
      tagLines.push(...reserved);
      if (glyphs.length && n.data.trim()===caption) {
        const range=doc.createRange();
        range.selectNodeContents(n);
        titles.push(bounds(range.getBoundingClientRect()));
        const label=el.closest(".lg-label,label");
        if (label && visible(label)) titles.push(bounds(label.getBoundingClientRect()));
      } else if (!root.contains(el)) neighbours.push(...reserved);
    }
    for (const e of [root,...doc.querySelectorAll(chrome+",[data-choice-x],.studio-choice-selected,[data-choice-ghost]")]) {
      if (!visible(e)) continue;
      const r=e.getBoundingClientRect(), s=css(e);
      const outline=parseFloat(s.outlineWidth), border=parseFloat(s.borderTopWidth);
      const tag=e.matches(selectors.tags) || e.hasAttribute("data-selection-chrome") &&
        (!!e.textContent.trim() || !!e.getAttribute("aria-label") && win.getComputedStyle(e,"::after").content!=="none");
      const fields=[s.boxShadow];
      if (outline) fields.push(s.outlineColor);
      if (e!==root && !e.matches("[data-lg-choice]")) {
        fields.push(s.backgroundColor,s.backgroundImage,s.color);
        for (const edge of ["Left","Right","Top","Bottom"])
          if (parseFloat(s["border"+edge+"Width"])) fields.push(s["border"+edge+"Color"]);
      }
      for (const pseudo of ["::before","::after"]) {
        const ps=win.getComputedStyle(e,pseudo);
        if (ps.content!=="none" && ps.display!=="none")
          fields.push(ps.color,ps.backgroundColor,ps.boxShadow,ps.borderColor);
      }
      paints.push((e.className || e.tagName)+" "+fields.join(" "));
      if (e.matches("[data-choice-x],[data-lg-choice],[data-choice-ghost]")) continue;
      if (tag) {
        // Use the current tag. The canvas can redraw between calls and
        // position it relative to a different selection wrapper. Measure
        // its real origin and the planted rectangle in this same layout.
        let rect=r;
        if (move && !tags.length) {
          const style=e.getAttribute("style");
          try {
            const set=(key:string,value:string)=>e.style.setProperty(key,value,"important");
            set("transition","none");
            set("z-index","2147483647");
            set("translate","none");
            set("left","0px");
            set("top","0px");
            const origin=e.getBoundingClientRect();
            set("left",(move.left-origin.left)+"px");
            set("top",(move.top-origin.top)+"px");
            rect=e.getBoundingClientRect();
          } finally {
            if (style===null) e.removeAttribute("style"); else e.setAttribute("style",style);
          }
        }
        const mark={...bounds(rect),name:"name tag "+(e.getAttribute("aria-label") || e.innerText).trim(),index:nodes.indexOf(e)};
        tags.push(mark);
        marks.push(mark);
      } else if (outline && s.outlineStyle!=="none" && s.outlineColor!=="rgba(0, 0, 0, 0)") {
        addFrame(bounds(r,outline+parseFloat(s.outlineOffset)),outline);
      } else if (e!==root && border && r.width>part.right-part.left-12 && r.height>part.bottom-part.top-12) {
        addFrame(bounds(r),border);
      } else if (e!==root) {
        const mid=Math.abs(r.top+r.bottom-part.top-part.bottom)<2 &&
          Math.min(Math.abs(r.left+r.right-2*part.left),Math.abs(r.left+r.right-2*part.right))<28;
        marks.push({...bounds(r),name:e.matches("[data-m04-height-handle]") ? "height bar" : (mid ? "side handle " : "handle ")+marks.length});
      }
    }
    if (!frames.length) faults.push("no visible selection frame "+JSON.stringify({part,marks}));
    if (!letters.length) faults.push("no letters");
    if (id!=="route") {
      const extra=[...outer.querySelectorAll("[data-studio-selection-toolbar] button"),...doc.querySelectorAll("button,[data-choice-ghost]")]
        .filter(e=>visible(e) && /^\+\s*Add choice$/i.test(e.innerText.trim()));
      if (extra.length) faults.push("Add choice without an answer question "+extra.length);
    }
    const answer=doc.querySelector(pond);
    const ring=id!=="route" ? null : answer && visible(answer) && parseFloat(css(answer).outlineWidth)>0
      ? String(css(answer).outlineColor) : "missing";
    return {part,phone,marks,frames,letters,tagLines,paints,ring,faults,tags,titles,neighbours,viewport,obstacles};
  },{id,selectors,pond,tagSelector,move});
  const {part,phone,marks,frames,letters,paints,ring,faults,tags,titles,neighbours}=state;
  // A question owns its caption for attachment, but every letter of that
  // caption is protected from overlap just like the rest of the drawing.
  const nameFaults=pickedClearance(part,phone,[],tags,state.tagLines,false);
  if (!tags.length) nameFaults.push("no visible name tag");
  for (const tag of tags) {
    if (![...frames,...titles].some(f=>touches(tag,f)))
      nameFaults.push("name away from frame "+JSON.stringify({tag,frames,titles}));
    if (frames.length) nameFaults.push(...firstCorner(frames[0]!,tag,state.viewport,
      [...state.tagLines,...state.obstacles,...tags.filter(t=>t!==tag)]).errors);
    const line=neighbours.filter(l=>coversInk(tag,l));
    if (line.length) nameFaults.push("name over neighbouring line "+JSON.stringify({tag,line}));
  }
  faults.push(...nameFaults,...pickedClearance(part,phone,frames,marks.filter(m=>!m.name.startsWith("name tag")),letters,id==="inside"));
  return {faults,colour:pickedColour(paints,ring,false),letters,frames,marks,phone,tags,tagSelector,nameFaults,titles,tagLines:state.tagLines,viewport:state.viewport,obstacles:state.obstacles};
}

// Test hit targets in BOTH documents. Scrolling is necessary for Lake's tall
// picture. Preserve the original selection and scroll position for the next
// assertion. In particular, don't scroll a covered line out from under a tool.
export async function readable(page:Page, selectors:CanvasSelectors, trail:boolean) {
  return page.evaluate(({selectors,trail})=>{
    const outer=(globalThis as any).document, frame=outer.querySelector(selectors.frame);
    const doc=frame.contentDocument, pane=outer.querySelector(selectors.phone);
    const held=new Map<any,number>();
    for (let e=frame;e;e=e.parentElement) held.set(e,e.scrollTop);
    held.set(doc.scrollingElement,doc.scrollingElement.scrollTop);
    const missing=new Set(trail ? ["Pick a trail","Hill","Pond","Wood","End of trail"] :
      ["Read every word above the card","Inside","Right","Town","Continue"]);
    const errors:string[]=[];
    const range=doc.createRange(), walker=doc.createTreeWalker(doc.body,4);
    try {
      while (walker.nextNode()) {
        const node=walker.currentNode, owner=node.parentElement, label=node.data.trim();
        if (!label || owner.closest(selectors.tags+",[data-selection-chrome],[data-choice-ghost],[data-choice-x],script,style,option,template")) continue;
        range.selectNodeContents(node);
        if (!range.getClientRects().length || !range.getBoundingClientRect().width) continue;
        if (!owner.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
            doc.defaultView.getComputedStyle(owner).display!=="contents") continue;
        missing.delete(label);
        for (let i=0;i<node.length;i++) {
          if (!node.data[i].trim()) continue;
          range.setStart(node,i); range.setEnd(node,i+1);
          const r=range.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          const x=r.left+r.width/2, y=r.top+r.height/2;
          const project=()=>{
            const f=frame.getBoundingClientRect(), scale=f.width/frame.offsetWidth;
            return {x:f.left+(frame.clientLeft+x)*scale,y:f.top+(frame.clientTop+y)*scale};
          };
          const p=pane.getBoundingClientRect();
          let at=project();
          if (at.y<=Math.max(0,p.top+pane.clientTop) ||
              at.y>=Math.min(outer.defaultView.innerHeight,p.top+pane.clientTop+pane.clientHeight)) {
            owner.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
            at=project();
          }
          const hit=doc.elementFromPoint(x,y), above=outer.elementFromPoint(at.x,at.y);
          if (hit!==owner || above!==frame) {
            errors.push("letter covered "+JSON.stringify({label,i,x,y,at,owner:owner.tagName,
              hit:hit?.outerHTML.slice(0,160),above:above?.tagName}));
            break;
          }
        }
      }
    } finally { for (const [e,y] of held) e.scrollTop=y; }
    if (missing.size) errors.push("no painted letters for "+JSON.stringify([...missing]));
    return errors;
  },{selectors,trail});
}

// Move the actual painted name, including names generated by ::after.
// A second synthetic tag can be hidden by the editor's selection rules.
async function breakNames(page:Page,id:Named,selectors:CanvasSelectors,screen:string,
  before:Awaited<ReturnType<typeof decoration>>,errors:string[]) {
  const pane=page.locator(selectors.phone);
  const scroll=await pane.evaluate((e:any)=>Number(e.scrollTop));
  const edge=before.frames[0] ?? before.tags[0];
  if (!before.tags.length || !edge) return;
  try {
    await pane.evaluate((p:any,{frame,edge})=>{
      p.scrollIntoView({block:"center",behavior:"instant"});
      const f=p.ownerDocument.querySelector(frame), r=f.getBoundingClientRect();
      p.scrollTop+=r.top+(f.clientTop+(edge.top+edge.bottom)/2)*r.width/f.offsetWidth
        -p.getBoundingClientRect().top-p.clientTop-p.clientHeight/2;
    },{frame:selectors.frame,edge});
    await page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
    const base=await selectedGeometry(page,id,selectors);
    const tag=base.tags[0], frame=base.frames[0] ?? tag;
    if (!tag || !frame) { errors.push("lost selection on scroll "+JSON.stringify(base.nameFaults)); return; }
    const viewport=await pane.evaluate((p:any,selector)=>{
      const f=p.ownerDocument.querySelector(selector), r=f.getBoundingClientRect(), scale=r.width/f.offsetWidth;
      const y=p.getBoundingClientRect().top+p.clientTop;
      return {top:Math.max(0,(Math.max(0,y)-r.top)/scale-f.clientTop),
        bottom:Math.min(f.clientHeight,(Math.min(p.ownerDocument.defaultView.innerHeight,y+p.clientHeight)-r.top)/scale-f.clientTop)};
    },selectors.frame);
    const width=tag.right-tag.left, height=tag.bottom-tag.top;
    async function move(what:string,x:number,y:number) {
      const left=Math.max(0,Math.min(base.phone.right-width,x));
      const top=Math.max(viewport.top,Math.min(viewport.bottom-height,y));
      const after=await decoration(page,id,selectors,{left,top});
      const at=after.tags[0];
      const red=after.faults.find(s=>!base.faults.includes(s));
      if (red && at && Math.abs(at.left-left)<=1 && Math.abs(at.top-top)<=1) noteBreak("Canvas",screen+" "+what,red);
      else errors.push("missed "+what+" "+JSON.stringify({left,top,at,viewport,tags:after.tags,faults:after.faults}));
    }
    const word=({local:"Local",origin:"Plan the walk",card:"Inside",inside:"Inside",route:"Pond",next:"Continue"})[id];
    const line=base.letters.filter(l=>l.name.startsWith(word+" [") && l.top>=viewport.top && l.bottom<=viewport.bottom);
    const glyph=line[Math.floor(line.length/2)];
    if (glyph) await move("name over "+word,(glyph.left+glyph.right-width)/2,(glyph.top+glyph.bottom-height)/2);
    else errors.push("no visible ink for "+word+" "+JSON.stringify({frame,viewport}));
    // Preserve contact and vertical position, but move the name to the
    // wrong end. A mere distance-to-frame check cannot catch this.
    const right=frame.right-width;
    const wrong=Math.abs(tag.left-frame.left)<Math.abs(tag.left-right) ? right : frame.left;
    await move("name at the opposite corner",wrong,tag.top);
    if (id!=="origin") {
      // A 10px gap from the answer box can still touch the question's
      // own label. Pick a real gap from the whole set of eligible edges.
      const edges=[...base.frames,...base.titles];
      const above=Math.min(...edges.map(e=>e.top)), below=Math.max(...edges.map(e=>e.bottom));
      const preferBelow=id==="next" || tag.top+tag.bottom>frame.top+frame.bottom;
      for (const gap of [10,30]) {
        const over=[frame.top,above].map(y=>y-gap-height);
        const under=[frame.bottom,below].map(y=>y+gap);
        const candidates=preferBelow ? [...under,...over] : [...over,...under];
        const top=candidates.find(y=>y>=viewport.top && y+height<=viewport.bottom &&
          !edges.some(edge=>touches({...tag,top:y,bottom:y+height},edge)));
        if (top!==undefined) {
          await move("name "+gap+"px "+(top>=frame.bottom ? "below" : "above")+" frame",tag.left,top);
        } else {
          errors.push("no visible "+gap+"px gap "+JSON.stringify({edges,viewport,tag}));
        }
      }
    }
  } finally { await pane.evaluate((e:any,y)=>{e.scrollTop=y;},scroll); }
}

// The highlight can be painted a frame before the name, especially after
// scrolling the mobile canvas into view. Wait for both in the same sample.
async function selectedGeometry(page:Page,id:Named,selectors:CanvasSelectors) {
  const end=Date.now()+2200;
  for (;;) {
    const state=await decoration(page,id,selectors);
    if (state.tags.length && state.frames.length || Date.now()>=end) return state;
    await page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  }
}

export async function localName(page:Page,selectors:CanvasSelectors,screen:string) {
  const before=await selectedGeometry(page,"local",selectors);
  const errors=[...before.nameFaults];
  const tag=before.tags[0], first=before.letters.find(l=>l.name.startsWith("Local ["));
  if (!tag || !first || !before.frames.length || !/^name tag Text\b/i.test(tag.name))
    return [...errors,"Canvas missing selected Text or Local "+JSON.stringify({tags:before.tags,first,frames:before.frames})];
  const target=page.frameLocator(selectors.frame).locator(before.tagSelector).nth(tag.index);
  const read=async()=>{
    const sample=await decoration(page,"local",selectors);
    const ink=sample.tagLines.filter(l=>l.name.startsWith("Local ["));
    const covered=ink.filter(l=>sample.tags.some(t=>coversInk(t,l)));
    return covered.length || !ink.length || !sample.tags.length ?
      ["Phone and computer Local obscured "+JSON.stringify({covered,tags:sample.tags})] : [];
  };
  errors.push(...await plant(page,target,"Phone and computer",screen+" name across Local",
    {css:"translate:"+(first.left-tag.left-2)+"px "+(first.top-tag.top-2)+"px"},read));
  await breakNames(page,"local",selectors,screen,before,errors);
  return errors;
}

export async function groupQuestionName(page:Page,selectors:CanvasSelectors,screen:string) {
  const before=await selectedGeometry(page,"origin",selectors);
  const errors=[...before.nameFaults];
  await breakNames(page,"origin",selectors,screen,before,errors);
  if (errors.length) throw Error("Canvas "+screen+" "+JSON.stringify(errors));
}

export async function pickedDesign(page:Page, id:Picked, selectors:CanvasSelectors) {
  const frame=page.frameLocator(selectors.frame);
  const measured=await selectedGeometry(page,id,selectors);
  const errors=[...measured.faults,...measured.colour,...await readable(page,selectors,id==="route")];
  const screen="canvas-phone "+page.viewportSize()!.width+" "+id;
  const settle=()=>page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  if (id==="card") {
    const extra=await frame.locator('[data-question-id="card"]').evaluateHandle((e:any)=>{
      const d=e.ownerDocument, r=e.getBoundingClientRect(), ring=d.createElement("div");
      ring.setAttribute("data-selection-chrome","1");
      ring.style.cssText="position:fixed!important;pointer-events:none!important;outline:1px solid #1B3A5C!important;"+
        "outline-offset:8px!important;left:"+r.left+"px!important;top:"+r.top+"px!important;"+
        "width:"+r.width+"px!important;height:"+r.height+"px!important";
      d.body.appendChild(ring);
      return ring;
    });
    try {
      await settle();
      const after=await decoration(page,id,selectors);
      const red=after.faults.find(s=>!measured.faults.includes(s));
      if (red) noteBreak("Canvas",screen+" frame 9px outside Card",red);
      else errors.push("missed distant frame "+JSON.stringify(after.faults));
    } finally { await extra.evaluate((e:any)=>e.remove()); await extra.dispose(); }
  }
  if (id==="route") {
    const answer=frame.locator(pond);
    const original=await answer.evaluate((e:any)=>{
      const was=e.getAttribute("style");
      e.style.setProperty("transition","none","important");
      // Distinct from the old editor's orange, even on the unrepaired build.
      e.style.setProperty("outline","2px solid #ff7011","important");
      return was as string|null;
    });
    try {
      await settle();
      const after=await decoration(page,id,selectors);
      const red=after.colour.find(s=>!measured.colour.includes(s));
      if (red) noteBreak("Canvas",screen+" orange ring",red);
      else errors.push("orange ring break did not produce a new finding "+JSON.stringify(after.colour));
    } finally {
      await answer.evaluate((e:any,was)=>was===null ? e.removeAttribute("style") : e.setAttribute("style",was),original);
    }
    // A transparent hit target keeps every text rectangle unchanged.
    await frame.locator('[data-question-id="trail_end"]').evaluate((e:any)=>{
      const doc=e.ownerDocument, range=doc.createRange(); range.selectNodeContents(e);
      const r=range.getBoundingClientRect(), cover=doc.createElement("div");
      cover.id="lakeCover";
      cover.style.cssText="position:fixed!important;left:"+r.left+"px!important;top:"+r.top+"px!important;width:"+r.width+
        "px!important;height:"+r.height+"px!important;z-index:2147483647!important;pointer-events:auto!important";
      doc.body.appendChild(cover);
    });
    try {
      await settle();
      const red=(await readable(page,selectors,true)).find(s=>!errors.includes(s));
      if (red) noteBreak("Canvas",screen+" transparent cover over End of trail",red);
      else errors.push("missed cover over End of trail");
    } finally { await frame.locator("#lakeCover").evaluate((e:any)=>e.remove()); }
  }
  // Plant at the actual top of a capital, including when the real
  // selection chrome is inert or is rebuilt on pointer movement.
  const label=({card:"Inside",inside:"Inside",next:"Continue",route:"Pond"})[id];
  const glyph=measured.letters.find(m=>m.name.startsWith(label+" ["));
  async function probe(what:string,attr:string,word:string,x:number,y:number,w:number,h:number) {
    const fake=await frame.locator("body").evaluateHandle((body:any,o)=>{
      const d=body.ownerDocument, mark=d.createElement("div");
      mark.setAttribute(o.attr,"lake-probe");
      mark.textContent=o.word;
      mark.style.cssText="position:fixed!important;display:block!important;background:#1B3A5C!important;"+
        "color:white!important;font:10px Inter!important;padding:0!important;border:0!important;"+
        "z-index:2147483647!important;pointer-events:none!important;transition:none!important;"+
        "left:"+o.x+"px!important;top:"+o.y+"px!important;width:"+o.w+"px!important;height:"+o.h+"px!important";
      if (o.attr==="data-selection-chrome" && o.h===1) {
        mark.style.setProperty("outline","1px solid #1B3A5C","important");
        mark.style.setProperty("outline-offset","0","important");
      }
      body.appendChild(mark);
      return mark;
    },{attr,word,x,y,w,h});
    try {
      await settle();
      const after=await decoration(page,id,selectors);
      const red=after.faults.find(s=>!measured.faults.includes(s));
      if (red) noteBreak("Canvas",screen+" "+what,red);
      else errors.push("missed "+what+" "+JSON.stringify(after.faults));
    } finally { await fake.evaluate((e:any)=>e.remove()); await fake.dispose(); }
  }
  await breakNames(page,id,selectors,screen,measured,errors);
  if (!glyph) errors.push("no glyph for "+label);
  else {
    const x=glyph.left, y=glyph.top-7;
    if (id==="inside") {
      await probe("height bar 1px into Inside","data-m04-height-handle","",x,y,12,8);
      await probe("handle 5px into Inside","data-selection-chrome","",x,y+4,8,8);
    }
    if (id==="card") {
      await probe("frame 1px into Inside","data-selection-chrome","",x,glyph.top+1,16,1);
    }
    if (id==="next") await probe("handle on Continue ink","data-resize-handle","",x,y,8,8);
  }
  if (errors.length) throw Error("Canvas "+screen+" "+JSON.stringify(errors));
}

// Keep the sample in the outer page. A new srcdoc can paint at exactly
// the previous coordinates while detaching all of its gesture targets.
export async function stableTrail(page:Page, frame:string) {
  const sample=await page.evaluateHandle(()=>({}));
  try {
    await page.waitForFunction(({frame,sample})=>{
      const win=globalThis as any, previous=sample as any;
      const doc=win.document.querySelector(frame)?.contentDocument;
      const question=doc?.querySelector('[data-question-id="route"]');
      const answers=question?.querySelectorAll("[data-lg-choice]");
      if (!answers?.length || doc.readyState!=="complete" || doc.fonts.status!=="loaded") {
        previous.doc=null;
        return false;
      }
      // display:contents questions have no rectangle. Track the actual
      // choices as well, including while the user changes their number.
      const rects=[question,...answers].map(e=>e.getBoundingClientRect());
      if (rects.slice(1).some(r=>!r.width || !r.height)) {
        previous.doc=null;
        return false;
      }
      const key=JSON.stringify(rects), now=win.performance.now();
      if (previous.doc!==doc || previous.key!==key) {
        Object.assign(previous,{doc,key,since:now});
        return false;
      }
      return now-previous.since>=300;
    },{frame,sample},{timeout:6000});
  } finally { await sample.dispose(); }
}

export async function olderRing(page:Page, frame:string) {
  await stableTrail(page,frame);
  const answer=page.frameLocator(frame).locator(pond);
  const at=await canvasPoint(answer);
  await page.mouse.click(at.x,at.y);
  await stableTrail(page,frame);
  const ring=await answer.evaluate((e:any)=>{
    const s=e.ownerDocument.defaultView.getComputedStyle(e);
    return parseFloat(s.outlineWidth)>0 ? String(s.outlineColor) : "missing";
  });
  const errors=pickedColour([],ring,true);
  if (errors.length) throw Error("Canvas "+JSON.stringify(errors));
}

// The phone scales the entire iframe. Convert the actual inner hit target
// to mouse coordinates after scrolling the pane and the editor.
export async function canvasPoint(target:Locator) {
  await target.scrollIntoViewIfNeeded({timeout:6000});
  return target.evaluate((e:any)=>{
    const iframe=e.ownerDocument.defaultView.frameElement;
    const f=iframe.getBoundingClientRect(), scale=f.width/iframe.offsetWidth;
    const r=e.getBoundingClientRect();
    return {x:f.left+(iframe.clientLeft+r.left+r.width/2)*scale,
      y:f.top+(iframe.clientTop+r.top+r.height/2)*scale};
  });
}

// Measure the one tool row and its gap below the device switch independently
// of the phone's position.
export async function toolLayout(page:Page) {
  return page.evaluate(({tools,toolItems})=>{
    const w=globalThis as any, d=w.document;
    const box=(e:any)=>e.getBoundingClientRect();
    const desk=box(d.querySelector(".builder-desk"));
    const phone=box(d.querySelector(".studio-cell-canvas"));
    const sizes=d.querySelector(".studio-canvas-switch");
    const row=box(sizes), bar=d.querySelector(tools);
    const devices=[...sizes.querySelectorAll("[data-canvas-switch]")];
    const actions=[...(bar?.querySelectorAll(toolItems) ?? [])].filter(e=>e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}));
    const issues:string[]=[];
    const lines:{top:number;bottom:number}[]=[];
    for (const e of [...devices,...actions]) {
      const r=box(e), name=e.innerText || e.title || e.getAttribute("aria-label");
      if (!r.width || !r.height || r.left<0 || r.right>w.innerWidth || r.top<0 || r.bottom>w.innerHeight ||
          r.bottom>phone.top+.5 || r.left<desk.left-.5 || r.right>desk.right+.5 || r.top<desk.top-.5)
        issues.push("outside window or canvas "+JSON.stringify({name,r,phone,desk}));
      for (const x of [r.left+3,r.left+r.width/2,r.right-3]) {
        for (const y of [r.top+3,r.top+r.height/2,r.bottom-3]) {
          const hit=d.elementFromPoint(x,y);
          if (!e.contains(hit) && !(w.getComputedStyle(e).pointerEvents==="none" && hit?.contains(e)))
            issues.push("covered "+JSON.stringify({name,x,y,by:hit?.outerHTML.slice(0,140)}));
        }
      }
      if (!actions.includes(e) || r.top<row.bottom-.5) continue;
      const line=lines.find(l=>l.top<r.bottom && r.top<l.bottom);
      if (line) { line.top=Math.min(line.top,r.top); line.bottom=Math.max(line.bottom,r.bottom); }
      else lines.push({top:r.top,bottom:r.bottom});
    }
    if (devices.map(e=>e.innerText.trim()).join()!=="Phone,Desktop")
      issues.push("device choices "+sizes.innerText);
    const added=lines.length ? Math.max(...lines.map(l=>l.bottom))-row.bottom : 0;
    return {issues,added,lines,deviceTop:row.top-desk.top,phoneTop:phone.top-desk.top,
      phoneLeft:phone.left-desk.left,width:phone.width,height:phone.height};
  },{tools,toolItems});
}

export function toolMovement(before:Awaited<ReturnType<typeof toolLayout>>, now:typeof before, width:number) {
  const dy=now.phoneTop-before.phoneTop;
  const allowed=width===390 ? now.added-before.added : 0;
  const moved=Math.abs(dy)>.5 && Math.abs(dy-allowed)>.5;
  if (moved || Math.abs(now.phoneLeft-before.phoneLeft)>.5 || Math.abs(now.width-before.width)>.5 ||
      Math.abs(now.height-before.height)>.5)
    throw Error("Canvas phone moved "+JSON.stringify({before,now,dy,allowed}));
}

// A question group should draw exactly the visitor's text and controls.
// Keep coordinates in iframe pixels so an extra toolbar row is independent.
export async function groupDrawing(page:Page, frame:string, tags:string) {
  return page.evaluate(({frame,tags})=>{
    const root=(globalThis as any).document;
    const doc=frame ? root.querySelector(frame).contentDocument : root;
    const first=doc.querySelector('[data-question-id="start"]');
    const area=first.closest(".lg-question-card") || first.closest("[data-lg-section-id]") || doc.body;
    const walker=doc.createTreeWalker(area,4), range=doc.createRange();
    const lines:{text:string;x:number;y:number;width:number;height:number}[]=[];
    while (walker.nextNode()) {
      const n=walker.currentNode, e=n.parentElement;
      if (!n.data.trim() || e.closest(tags+",script,style,template,option,[data-selection-chrome]")) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width && r.height)
        lines.push({text:n.data.trim(),x:r.x,y:r.y,width:r.width,height:r.height});
    }
    const controls=[...area.querySelectorAll('input,textarea,button,select,a[href],[role=button]')]
      .filter(e=>!e.closest(tags+",[data-selection-chrome]") && e.checkVisibility() && e.getBoundingClientRect().width)
      .map(e=>({text:e.tagName+" "+e.innerText.trim(),...e.getBoundingClientRect().toJSON()}));
    const anchor=lines.find(l=>l.text==="Plan the walk");
    if (!anchor) throw Error("Canvas missing group anchor "+JSON.stringify(lines));
    const top=anchor.y;
    const drawing: {text:string;x:number;y:number;width:number;height:number}[]=[...lines,...controls].map(l=>({...l,y:l.y-top}));
    const extras=frame ? [...doc.querySelectorAll("[data-question-ghost],[data-add-ghost-row],[data-studio-act],[data-choice-ghost],[data-toolbar-cluster]")].filter(e=>
      e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height).map(e=>e.outerHTML) : [];
    return {drawing,extras};
  },{frame,tags});
}

// Compare two readings of the same surface, retaining pre-existing findings
// as failures of the page. No particular wording is required of the probe.
export async function plant(page:Page, target:Locator, rule:string, what:string,
  change:{text:string}|{css:string}|{split:true}, measure:()=>Promise<string[]>) {
  const before=await measure();
  if (!await target.isVisible()) return [...before,"missing break target "+what];
  const undo=await target.evaluateHandle((el:any,change)=>{
    const children=[...el.childNodes], style=el.getAttribute("style");
    if ("split" in change) {
      const doc=el.ownerDocument;
      el.replaceChildren(doc.createTextNode("First"),doc.createElement("br"),doc.createTextNode("Second"));
      el.style.setProperty("display","block","important");
    } else if ("text" in change) el.textContent=change.text;
    else {
      const props=el.ownerDocument.createElement("div").style;
      props.cssText=change.css;
      el.style.setProperty("transition","none","important");
      for (const prop of props) el.style.setProperty(prop,props.getPropertyValue(prop),"important");
    }
    return ()=>{
      if ("text" in change || "split" in change) el.replaceChildren(...children);
      if (style===null) el.removeAttribute("style");
      else el.setAttribute("style",style);
    };
  },change);
  try {
    await page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
    const after=await measure(), red=after.find(f=>!before.includes(f));
    if (red) noteBreak(rule,what+" "+page.viewportSize()!.width,red);
    else before.push("missed "+what+" "+JSON.stringify({before:[...before],after}));
    return before;
  } finally {
    await undo.evaluate(restore=>restore());
    await undo.dispose();
  }
}

// The usage pill, screen-choice bar and Page frame switch retain their
// own measurements. This selector describes single menu actions only.
const actionsInMenu=menuAction+":not([data-studio-usage],[data-insp-screen],[data-studio-tools] *)";
// A pressed menu action (Disable) is a menu row even though the generic
// design judge classifies aria-pressed buttons as joined choices.
export async function menuJudge(page:Page,region:Parameters<typeof judge>[1],usageCount?:number) {
  // T263 keeps this count a label even inside More. Measure the label
  // separately from the actions and require the fixture's exact count.
  const usage=usageCount!==undefined && page.viewportSize()?.width===390;
  const chip="button.studio-usage[data-studio-usage]";
  const findings=await judge(page,usage ? {...region,content:[region.content,chip].filter(Boolean).join(",")} : region);
  if (usage) {
    const expected="Used in "+usageCount+(usageCount===1 ? " funnel" : " funnels");
    const labels=await page.locator(region.root).locator(chip+":visible").evaluateAll(els=>
      els.map((el:any)=>{
        const s=el.ownerDocument.defaultView.getComputedStyle(el);
        return {text:el.innerText.trim(),size:s.fontSize,weight:s.fontWeight,
          font:s.fontFamily,ink:s.color,background:s.backgroundColor,image:s.backgroundImage,opacity:s.opacity,
          border:s.borderWidth,clipped:el.scrollWidth>el.clientWidth || el.scrollHeight>el.clientHeight,
          padding:s.padding,radius:s.borderRadius,caps:s.textTransform,spacing:s.letterSpacing};
      }));
    const label=labels[0];
    if (labels.length!==1 || label?.text!==expected) findings.push({rule:"Words",says:"Expected "+expected+" "+JSON.stringify(labels)});
    if (label?.size!=="10.5px" || label.weight!=="600" || label.padding!=="2px 8px" ||
        !/^["']?Inter\b/.test(label.font) || label.ink!=="rgb(27, 58, 92)" || label.background!=="rgb(234, 240, 246)" ||
        label.image!=="none" || label.opacity!=="1" || label.border!=="0px" || label.clipped ||
        label.radius!=="999px" || label.caps!=="none" || label.spacing!=="normal")
      findings.push({rule:"Look",says:"Usage label "+JSON.stringify(labels)});
  }
  const rows=await page.locator(region.root).locator("button[aria-pressed]:visible").evaluateAll((buttons:any[])=>
    buttons.filter(b=>b.closest(".builder-pop,[data-lake-picture-menu],[data-lake-tool-pop]") &&
      !b.closest("[data-studio-tools]") && b.ownerDocument.defaultView.getComputedStyle(b).fontSize==="11.5px")
      .map(b=>b.innerText.trim().slice(0,40)));
  // The three screen choices are still a joined bar inside the menu.
  // Keep the shared word, padding and colour checks on every button.
  const choices=await page.locator(region.root).locator("[data-studio-tools] button[data-insp-screen]:visible")
    .evaluateAll((buttons:any[])=>buttons.map(b=>{
      const s=b.ownerDocument.defaultView.getComputedStyle(b);
      return {name:b.innerText.trim(),size:s.fontSize,weight:s.fontWeight};
    }));
  if (choices.length && (choices.map(b=>b.name).join()!=="Part settings,Library,Preview settings" ||
      choices.some(b=>b.size!=="10.5px" || b.weight!=="600")))
    findings.push({rule:"Look",says:"Screen choices "+JSON.stringify(choices)});
  return findings.filter(f=>!(f.rule==="Look" && (
    rows.some(name=>f.says==="choice in 11.5 px instead of 10.5: "+name) ||
    choices.some(b=>f.says==="menu entry in 10.5px/600 instead of 11.5px/600: "+b.name))));
}

// Measure in the pane's coordinates. The canvas iframe can be much taller
// than its scrollport and is scaled differently at the two viewport widths.
const lookAgain=(page:Page)=>page.evaluate(()=>{
  const d=(globalThis as any).document, el=d.querySelector("#lg-studio-canvas-frame"), pane=el?.closest(".studio-cell-canvas"), doc=el?.contentDocument;
  const part=doc?.querySelector(".studio-selected-node[data-question-id]"), r=part?.getBoundingClientRect(), f=el?.getBoundingClientRect(), b=pane?.getBoundingClientRect(), k=f?f.width/el.offsetWidth:0;
  return JSON.stringify({id:part?.dataset.questionId,top:r&&Math.round(f.top+r.top*k-b.top-pane.clientTop),paneH:pane?.clientHeight,scroll:pane&&Math.round(pane.scrollTop),canvas:el?.offsetHeight,
    page:Math.round(doc?.getElementById("lg-studio-canvas-render")?.getBoundingClientRect().bottom??0),status:d.querySelector("[data-preview-status]")?.textContent,
    imgs:[...(doc?.images??[])].filter((i:any)=>!i.complete).length,vis:el?.style.visibility,who:(doc?.defaultView as any)?.__who?.slice(-26)});
});
export async function savedPart(page:Page,id:string,screen:string,probe=false,pin=false) {
  const red=await savedPartOnce(page,id,screen,probe,pin);
  if (red.length) {
    const at=[await lookAgain(page)];
    for (const ms of [2000,8000]) { await new Promise(r=>setTimeout(r,ms)); at.push(await lookAgain(page)); }
    console.log("LATER "+screen+" | "+red.map((x:any)=>String(x).slice(0,60)).join(" ; ")+" | now "+at[0]+" | 2s "+(at[1]===at[0]?"same":at[1])+" | 10s "+(at[2]===at[1]?"same":at[2]));
  }
  return red;
}
async function savedPartOnce(page:Page,id:string,screen:string,probe=false,pin=false) {
  const frame=page.locator("#lg-studio-canvas-frame");
  // A late image can move the part and trigger another selection render.
  // Wait for the expected node and stable geometry in the loaded iframe.
  await page.waitForFunction(async ({id,least})=>{
    const win=globalThis as any, el=win.document.querySelector("#lg-studio-canvas-frame");
    const doc=el?.contentDocument, pane=el?.closest(".studio-cell-canvas");
    const selected=()=>doc?.querySelector(".studio-selected-node[data-question-id]");
    const part=selected();
    if (!pane || !part || part.dataset.questionId!==id || doc.readyState!=="complete" ||
        doc.fonts.status!=="loaded" || !part.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) return false;
    const rect=part.getBoundingClientRect();
    if (!rect.width || !rect.height || [...doc.images].some(img=>!img.complete && img.getClientRects().length &&
        img.getBoundingClientRect().top<=rect.bottom)) return false;
    const row=win.document.querySelector("[data-outline-qid][data-outline-selected]");
    const list=row?.closest("[data-outline-parts]");
    if (!list || row.dataset.outlineQid!==id || !list.clientHeight || !row.offsetHeight) return false;
    const geometry=()=>[list.clientHeight,list.scrollTop,row.getBoundingClientRect().top,pane.scrollTop,el.getBoundingClientRect().top,el.offsetHeight,
      ...Object.values(part.getBoundingClientRect().toJSON())].join();
    const before=geometry();
    // One frame alone also passes just before the page scrolls on a slow machine: at rest means 300 ms without a move.
    let pictures=0; for (const end=win.performance.now()+300; win.performance.now()<end || pictures<least;) {
      await new Promise(resolve=>win.requestAnimationFrame(resolve)); pictures++;
      if (!row.isConnected || !part.isConnected || part!==selected() || before!==geometry()) return false;
    }
    const v=doc.defaultView; v?.__who?.push(Math.round(v.performance.now()-v.__t0)+" REST "+pictures+" pictures, canvas "+el.offsetHeight);
    return true;
  },{id,least:process.env.LG_LEAST?Number(process.env.LG_LEAST):0},{timeout:15_000});
  // Measure and restore in one task. Otherwise the reopen handler can
  // scroll to the planted part, or replace it before the second reading.
  const {before,after,covered}=await frame.evaluate((el:any,{id,probe,pin})=>{
    const part=el.contentDocument.querySelector(".studio-selected-node[data-question-id]");
    const pane=el.closest(".studio-cell-canvas");
    const doc=el.contentDocument;
    const measure=()=>{
      const r=part?.getBoundingClientRect();
      if (!part?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) || !r.width || !r.height ||
          part.dataset.questionId!==id) return ["Missing picked part "+id];
      const box=pane.getBoundingClientRect(), f=el.getBoundingClientRect();
      const x=box.left+pane.clientLeft,y=box.top+pane.clientTop,scale=f.width/el.offsetWidth;
      const left=f.left+r.left*scale-x, right=f.left+r.right*scale-x;
      const top=f.top+r.top*scale-y, bottom=f.top+r.bottom*scale-y;
      const errors:string[]=[];
      if (left< -1 || right>pane.clientWidth+1 || top< -1 || bottom>pane.clientHeight+1)
        errors.push("Picked part outside phone "+JSON.stringify({id,left,right,top,bottom,width:pane.clientWidth,height:pane.clientHeight}));
      // Hit-test in the iframe's own unscaled viewport. A pinned button
      // can hide the selection without changing either bounding box.
      const hit=doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      if (!part.contains(hit)) errors.push("Picked part covered "+JSON.stringify({id,hit:hit?.outerHTML.slice(0,180)}));
      const row=el.ownerDocument.querySelector("[data-outline-qid][data-outline-selected]");
      const list=row?.closest("[data-outline-parts]");
      if (!list || row.dataset.outlineQid!==id || !row.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))
        errors.push("Missing selected Layers row "+id);
      else {
        const line=row.getBoundingClientRect(), area=list.getBoundingClientRect();
        const start=area.top+list.clientTop, end=start+list.clientHeight;
        if (!line.height || line.top<start-1 || line.bottom>end+1)
          errors.push("Selected Layers row outside list "+JSON.stringify({id,top:line.top,bottom:line.bottom,start,end}));
      }
      return errors;
    };
    const before=measure(); { const v=doc.defaultView as any; v?.__who?.push(Math.round(v.performance.now()-v.__t0)+" MEASURED canvas "+el.offsetHeight+" red "+before.length); }
    // The page's background once counted as a pinned bar and made the canvas twice as long as its page (27 Dec).
    const page=doc.getElementById("lg-studio-canvas-render").getBoundingClientRect().bottom;
    if (el.offsetHeight>1000 && el.offsetHeight>page+200) before.push("Canvas longer than its page "+JSON.stringify({id,canvas:el.offsetHeight,page:Math.round(page)}));
    const covered:string[]=[];
    if (!probe || !part) return {before,after:[],covered};
    if (pin) {
      // The editor scrolls the outer pane, not the tall iframe. Pin the
      // real Continue to the pane's bottom in iframe coordinates after
      // scrolling the selection down to that edge.
      const button=doc.querySelector("[data-lg-continue]");
      const old=button.getAttribute("style"), scroll=pane.scrollTop;
      try {
        const r=part.getBoundingClientRect(), f=el.getBoundingClientRect(), scale=f.width/el.offsetWidth;
        const bottom=pane.getBoundingClientRect().top+pane.clientTop+pane.clientHeight;
        const h=button.getBoundingClientRect().height;
        pane.scrollTop+=f.top+(r.top+r.height/2)*scale-(bottom-(h/2+8)*scale);
        const top=(bottom-el.getBoundingClientRect().top)/scale-h-8;
        button.style.cssText+=";position:fixed!important;top:"+top+"px!important;bottom:auto!important;left:0!important;"+
          "width:100%!important;margin:0!important;z-index:9999!important;transition:none!important";
        const center=part.getBoundingClientRect();
        const hit=doc.elementFromPoint(center.left+center.width/2,center.top+center.height/2);
        if (pane.scrollTop<scroll && button.contains(hit)) covered.push(...measure());
      } finally {
        if (old===null) button.removeAttribute("style"); else button.setAttribute("style",old);
        pane.scrollTop=scroll;
      }
    }
    const style=part.getAttribute("style");
    try {
      part.style.setProperty("transition","none","important");
      part.style.setProperty("translate","0 5000px","important");
      return {before,after:measure(),covered};
    } finally {
      if (style===null) part.removeAttribute("style"); else part.setAttribute("style",style);
    }
  },{id,probe,pin});
  if (pin) {
    const what=screen+" selected part under Continue";
    const red=covered.find(f=>f.startsWith("Picked part covered") && !before.includes(f));
    if (red) noteBreak("Canvas",what+" "+page.viewportSize()!.width,red);
    else before.push("missed "+what+" "+JSON.stringify(covered));
  }
  if (probe) {
    const what=screen+" picked part below phone", red=after.find(f=>f.startsWith("Picked part outside phone") && !before.includes(f));
    if (red) noteBreak("Canvas",what+" "+page.viewportSize()!.width,red);
    else before.push("missed "+what+" "+JSON.stringify({before:[...before],after}));
  }
  return before;
}

export async function menuRows(page:Page,menu:Locator,screen:string) {
  const rows=menu.locator(actionsInMenu).filter({visible:true});
  const read=()=>menu.evaluate((root:any,actions)=>{
    const doc=root.ownerDocument, win=doc.defaultView, errors:string[]=[];
    for (const el of root.querySelectorAll(actions+",[data-outline-move-into]")) {
      const s=win.getComputedStyle(el), b=el.getBoundingClientRect();
      if (el.closest("[hidden]") || s.display!=="contents" && (!el.checkVisibility() || !b.height)) continue;
      const words=doc.createTreeWalker(el,4), range=doc.createRange(), lines:any[]=[];
      while (words.nextNode()) {
        const n=words.currentNode, parent=n.parentElement;
        if (!n.data.trim() || parent.closest("option,svg,script,style") || win.getComputedStyle(parent).visibility!=="visible") continue;
        range.selectNodeContents(n);
        lines.push(...[...range.getClientRects()].filter(r=>r.width && r.height));
      }
      const name=el.innerText.trim();
      if (lines.length && Math.max(...lines.map(r=>r.top))>=Math.min(...lines.map(r=>r.bottom)))
        errors.push("Phone and computer menu row wraps "+JSON.stringify({name,lines,b}));
      if (el.matches("[data-outline-move-into]")) {
        if (s.padding!=="6px 8px" || s.borderRadius!=="7px")
          errors.push("Look Move into box "+JSON.stringify({padding:s.padding,radius:s.borderRadius}));
      }
      if (!el.matches(actions) || s.display==="contents") continue;
      const red=/^(Delete|Archive)$/i.test(name) && s.color==="rgb(192, 57, 43)";
      const white=["rgb(255, 255, 255)","rgba(0, 0, 0, 0)"].includes(s.backgroundColor);
      if (s.fontSize!=="11.5px" || s.padding!=="4px 7px" || !red && s.color!=="rgb(27, 58, 92)" || !white && !el.matches(":hover"))
        errors.push("Look menu row "+JSON.stringify({name,font:s.fontSize,color:s.color,padding:s.padding,background:s.backgroundColor}));
    }
    return errors;
  },actionsInMenu);
  const fold=menu.locator("[data-outline-group] > summary");
  const target=await fold.isVisible() ? fold : rows.first();
  const issues=await plant(page,target,"Phone and computer",screen+" row on two lines",{split:true},read);
  issues.push(...await plant(page,rows.first(),"Look",screen+" old menu size",{css:"font-size:12.5px"},read));
  issues.push(...await plant(page,target,"Look",screen+" grey menu row",{css:"background:#888;font-size:17px"},read));
  issues.push(...await plant(page,target,"Look",screen+" menu row padding",{css:"padding:1px 2px"},read));
  const toggle=rows.and(menu.locator("button[aria-pressed]")).first();
  if (await toggle.isVisible())
    issues.push(...await plant(page,toggle,"Look",screen+" menu switch at choice size",{css:"font-size:10.5px"},read));
  const list=menu.locator("[data-outline-move-into]");
  if (await list.isVisible()) {
    issues.push(...await plant(page,list,"Look",screen+" Move into at row size",{css:"padding:4px 7px;border-radius:6px"},read));
    const remove=menu.locator('[data-outline-act="delete"]');
    issues.push(...await plant(page,remove,"Look",screen+" unapproved red",{css:"color:#a3302a"},read));
  }
  return [...new Set(issues)];
}

function menuPadding(rows:Locator) {
  return rows.evaluateAll((els:any[])=>els.flatMap(el=>{
    const s=el.ownerDocument.defaultView.getComputedStyle(el);
    return s.paddingTop==="4px" && s.paddingBottom==="4px" && s.paddingLeft==="7px" && s.paddingRight==="7px"
      ? [] : ["Look menu padding "+JSON.stringify({label:el.innerText,padding:s.padding})];
  }));
}

export async function menuSpacing(page:Page, rows:Locator, screen:string) {
  return plant(page,rows.first(),"Look",screen+" menu padding 1 x 2",{css:"padding:1px 2px"},()=>menuPadding(rows));
}

export async function usageReview(page:Page):Promise<Finding[]> {
  const root="[data-studio-usage-list]";
  const rows=page.locator(root).locator(menuAction).filter({visible:true});
  const issues=await judge(page,{root});
  // Even when the list is mounted outside ⋯ these are menu rows. Measure
  // all four sides, including the two the general button check can't see.
  const nested=await menuPadding(rows);
  return [...issues.filter(f=>!(f.rule==="Look" &&
    /^button inside 4px x 7px instead of 5 x 12: (Retry|Usage & locks ›)$/.test(f.says))),
    ...nested.map(says=>({rule:"Look",says}))];
}

export const moreChoices=["Disable","Copy","+ Add choice"];
export async function pictureRow(page:Page,phone:string) {
  const narrow=page.viewportSize()!.width===390;
  const expected=["Edit","Image","Badge","←","→","Delete",...(narrow ? ["⋯"] : moreChoices)];
  const controls=page.locator(tools).locator(toolItems).filter({visible:true});
  const read=async()=>{
    const actual=await controls.evaluateAll((els:any[])=>els.map(e=>{
      const r=e.getBoundingClientRect();
      return {name:e.innerText.trim().replace(/\s+/g," "),x:r.left,y:r.top,bottom:r.bottom,mid:r.top+r.height/2};
    }).sort((a,b)=>a.x-b.x));
    const sizes=await page.locator(".studio-canvas-switch").boundingBox();
    const pane=await page.locator(phone).boundingBox();
    const names=actual.map(e=>e.name);
    const rightNames=narrow ? names.join("|")===expected.join("|") :
      names.length===expected.length && expected.every(n=>names.includes(n));
    return rightNames && pane && sizes && actual.every(e=>Math.abs(e.mid-actual[0]!.mid)<=2 &&
      (!narrow || e.y>=sizes.y+sizes.height-.5) && e.bottom<=pane.y+.5) ? [] :
      ["Layout picture answer tools "+JSON.stringify({expected,actual,sizes,pane})];
  };
  return plant(page,controls.first(),"Layout","canvas-phone second picture tool row",
    {css:"position:relative;top:35px"},read);
}

// The answer itself belongs to the visitor. Any nested editor commands
// (including an icon without a label) must stand outside the phone.
export async function phoneActions(page:Page,frame:string,state:string) {
  const body=page.frameLocator(frame).locator("body");
  const read=()=>body.evaluate((body:any)=>{
    const editor="[data-choice-x],[data-choice-ghost],[data-choice-act],[data-studio-act],[data-toolbar-cluster],[data-add-ghost-row]";
    const buttons="button,a[href],summary,[role=button],[role=menuitem],input[type=button],[onclick]";
    return [...body.querySelectorAll(editor+","+buttons)].filter(el=>{
      const r=el.getBoundingClientRect();
      if (!r.width || !r.height || !el.checkVisibility({checkVisibilityCSS:true,checkOpacity:true})) return false;
      return el.matches(editor) || !el.matches("[data-lg-choice],[data-lg-continue],[data-lg-back],"+
        "[data-canvas-name],[data-container-chip],.studio-container-chip,[data-part-tag],[data-canvas-tag],[data-part-chip],"+
        "[data-resize-handle],[data-field-resize-handle],[data-width-handle],[data-m04-height-handle],[data-selection-chrome]");
    }).map(el=>"Canvas command in phone "+el.outerHTML);
  });
  const issues=[...await read(),...await readPhoneSurface(page,".studio-cell-canvas",frame)];
  const fake=await body.evaluateHandle((body:any)=>{
    const el=body.ownerDocument.createElement("button");
    el.setAttribute("data-choice-x","lake-probe");
    el.textContent="×";
    el.style.cssText="position:fixed!important;display:block!important;visibility:visible!important;opacity:1!important;"+
      "color:red!important;top:50px!important;left:50px!important;z-index:2147483647!important;pointer-events:auto!important";
    body.append(el);
    return el;
  });
  try {
    await page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
    const red=(await read()).find(f=>!issues.includes(f));
    if (red) noteBreak("Canvas","canvas-phone "+state+" "+page.viewportSize()!.width+" red × in phone",red);
    else issues.push("missed red × in "+state);
  } finally { await fake.evaluate((e:any)=>e.remove()); await fake.dispose(); }
  return issues;
}

export async function usageWords(page:Page,chip:Locator,count:number,list?:Locator) {
  const expected=list && count===0 ? "Not used in a funnel yet" : "Used in "+count+" funnel"+(count===1 ? "" : "s");
  const read=async()=>{
    const label=(await chip.allInnerTexts()).map(t=>t.trim().replace(/\s+/g," "));
    const detail=list ? await list.innerText() : "";
    const text=detail.replace(/\s+/g," ").toLowerCase();
    const header=await page.locator("[data-studio-topbar]").innerText();
    const errors:string[]=[];
    if (list && !count && await list.getByText(/^No locks$/i).filter({visible:true}).count()!==1) errors.push("Words expected No locks "+JSON.stringify(detail));
    if (!list && (label.length!==1 || label[0]!.toLowerCase()!==expected.toLowerCase()) ||
        list && (!text || !count && !text.includes(expected.toLowerCase()) ||
          /used in \d+|not used in/.test(text) && !text.includes(expected.toLowerCase())) ||
        /\bquotes?\b/i.test(header+" "+detail))
      errors.push("Words expected "+expected+" "+JSON.stringify({label,header,detail}));
    return errors;
  };
  return plant(page,list ?? chip,"Words","section-layers "+(list ? "list" : "chip")+" shows quote",
    {text:"Used in 1 quote"},read);
}

export const serverWords="ServerPrivate".padEnd(200,"z");
export async function refusalWords(page:Page,expected:string,screen:string) {
  // Retry may be a sibling of the final text node inside the same row.
  const notice=page.getByText(expected,{exact:true})
    .or(page.getByText(/^Usage not loaded\. Try again\.\s*Retry$/).filter({hasText:expected}))
    .filter({visible:true}).first();
  await notice.waitFor({timeout:2200}).catch(()=>{});
  const read=async()=>{
    const text=await page.locator("body").innerText();
    const messages=(page as Page & {asked?:string[]}).asked ?? [];
    if (!await notice.isVisible() || /ServerPrivate|Failed to fetch|NetworkError|Unexpected token|Load failed/i.test([text,...messages].join(" ")))
      return ["Words expected "+expected+" "+JSON.stringify({text,messages})];
    const lines=await notice.evaluate((e:any)=>{
      const range=e.ownerDocument.createRange(), walker=e.ownerDocument.createTreeWalker(e,4);
      const rects:any[]=[];
      while (walker.nextNode()) {
        const n=walker.currentNode;
        if (!n.data.trim() || n.parentElement.closest("button,a,[role=button]")) continue;
        range.selectNodeContents(n);
        rects.push(...[...range.getClientRects()].filter(r=>r.width && r.height).map(r=>r.toJSON()));
      }
      return rects;
    });
    return lines.length && new Set(lines.map(r=>Math.round(r.top))).size<=(page.viewportSize()!.width===390 ? 2 : 1)
      ? [] : ["Phone and computer refusal "+JSON.stringify({expected,lines})];
  };
  return plant(page,notice,"Words",screen+" raw server response",{text:serverWords},read);
}

export async function accountHint(page:Page,root:string,screen:string) {
  const list=page.locator(root);
  const line=list.getByText(/^Adds\b/i).filter({visible:true}).first();
  const read=async()=>{
    const words=await list.getByText(/^Adds\b/i).filter({visible:true}).allInnerTexts();
    return words.length===1 && words[0]!.trim()==="Adds at the end" ? [] :
      ["Words expected Adds at the end "+JSON.stringify({words,list:await list.innerText()})];
  };
  return plant(page,line,"Words",screen+" wrong placement hint",{text:"Adds inside Card"},read);
}

// Measure the painted line, even when the sentence and Retry share a host.
// The bar may wrap both the controls and the feedback, so measure from the
// controls themselves to the top of Layers.
export async function feedbackLine(page:Page,expected:string,screen:string) {
  const saved=expected==="Saved.";
  const read=()=>page.evaluate(({expected,saved})=>{
    const win=globalThis as any, doc=win.document;
    const css=(e:any)=>win.getComputedStyle(e), box=(e:any)=>e.getBoundingClientRect();
    const visible=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && box(e).width && box(e).height;
    const errors:string[]=[];
    const fail=(rule:string,what:string,saw:unknown)=>errors.push(rule+" "+what+" "+JSON.stringify(saw));
    const text=doc.body.innerText.replace(/\s+/g," ");
    const count=text.split(expected).length-1;
    if (count!==1 || /Save failed\s*—|Section name is required/i.test(text))
      fail("One place","feedback must appear once",{expected,count,text});
    const nodes=[...doc.querySelectorAll("body *")].filter(e=>visible(e) &&
      [...e.childNodes].some(n=>n.nodeType===3 && n.data.trim().replace(/\s+/g," ")===expected));
    if (!nodes.length) { fail("Words","missing feedback",expected); return errors; }
    const el=nodes[0], s=css(el);
    let row=el;
    while (row.parentElement && row.parentElement!==doc.body &&
           css(row).paddingTop==="0px" && css(row).paddingLeft==="0px" &&
           !row.parentElement.querySelector("#lg-section-save,.studio-cell-library")) row=row.parentElement;
    const r=box(row), style=css(row);
    const controls=[...doc.querySelectorAll("[data-studio-topbar] :is(#lg-section-name,#lg-section-save,[data-studio-status],[data-studio-validation-chip],[data-preview-show],.builder-context > summary)")].filter(visible);
    const bottom=Math.max(...controls.map(e=>box(e).bottom));
    const layers=box(doc.querySelector(".studio-cell-library"));
    if (!controls.length || r.top<bottom-1 || r.bottom>layers.top+1 || r.top<0 || r.bottom>win.innerHeight+1 ||
        r.left< -1 || r.right>win.innerWidth+1 || row.closest(".studio-cell-inspector,.studio-cell-library,.builder-desk") ||
        ["absolute","fixed"].includes(style.position))
      fail("Layout","feedback outside space under bar",{expected,r,bottom,layers,position:style.position});
    const range=doc.createRange();
    range.selectNodeContents([...el.childNodes].find(n=>n.nodeType===3 && n.data.trim().replace(/\s+/g," ")===expected));
    const lines=[...range.getClientRects()].filter(b=>b.width && b.height);
    if (expected==="Usage not loaded. Try again." && (!lines.length || Math.abs(lines[0].left-box(doc.querySelector("[data-studio-topbar]")).left-12)>1))
      fail("Layout","usage feedback must start at the left",{r,lines});
    if (!lines.length || lines.length>(win.innerWidth===390 ? 2 : 1) || lines.some(b=>{
      const hit=doc.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
      return b.left<r.left-1 || b.top<r.top-1 || b.bottom>r.bottom+1 || b.right>r.right+1 ||
        !hit || !(hit.contains(el) || el.contains(hit));
    })) fail("Phone and computer","cut or covered feedback",{r,lines});
    if (!saved) {
      let bg="rgba(0, 0, 0, 0)";
      for (let e=el;e && bg==="rgba(0, 0, 0, 0)";e=e.parentElement) bg=css(e).backgroundColor;
      if (s.color!=="rgb(192, 57, 43)" || bg!=="rgb(255, 255, 255)" || s.fontWeight!=="600" ||
          s.fontSize!=="11.5px" || !/^["']?Inter\b/.test(s.fontFamily) ||
          style.paddingTop!=="6px" || style.paddingBottom!=="6px" || style.paddingLeft!=="12px" || style.paddingRight!=="12px")
        fail("Look","refusal line",{color:s.color,bg,font:s.font,padding:style.padding});
    }
    return errors;
  },{expected,saved});
  const line=page.getByText(expected,{exact:true}).or(page.getByText(/^Usage not loaded\. Try again\.\s*Retry$/)
    .filter({hasText:expected})).filter({visible:true}).first();
  const errors=await plant(page,line,"Layout",screen+" feedback over controls",{css:"position:relative;top:-48px"},read);
  if (expected==="Usage not loaded. Try again.")
    errors.push(...await plant(page,line,"Layout",screen+" usage shifted right",{css:"position:relative;left:60px"},read));
  if (!saved) errors.push(...await plant(page,line,"Look",screen+" wrong refusal ink",{css:"color:#ff0099"},read));
  return [...new Set(errors)];
}

// Scan both documents and the rest of the phone pane. An editor command
// inserted as a sibling of the iframe is still inside the phone.
function readPhoneSurface(page:Page,phone:string,frame:string) {
  return page.evaluate(({phone,frame})=>{
    const doc=(globalThis as any).document, surface=doc.querySelector(phone);
    const inner=surface.querySelector(frame)?.contentDocument;
    const issues:string[]=[];
    if (!inner?.body) return ["Canvas missing phone drawing"];
    for (const root of [surface,inner.body]) {
      if (/Not on the page at the start/i.test(root.innerText))
        issues.push("Words hidden-part instructions "+root.innerText);
      for (const e of root.querySelectorAll("[data-canvas-hidden],[data-canvas-hidden-pick],button,a[href],summary,[role=button],[role=menuitem],[onclick]")) {
        if (!e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}) || !e.getBoundingClientRect().height) continue;
        if (root===inner.body && e.matches("[data-lg-choice],[data-lg-continue],[data-lg-back],[data-question-id=next]")) continue;
        if (e.matches("[data-canvas-name],[data-container-chip],.studio-container-chip,[data-part-tag],[data-canvas-tag],[data-part-chip],"+
          "[data-resize-handle],[data-field-resize-handle],[data-width-handle],[data-m04-height-handle],[data-selection-chrome]")) continue;
        issues.push("Canvas editor control inside phone "+e.outerHTML);
      }
    }
    return issues;
  },{phone,frame});
}

export async function phoneSurface(page:Page,phone:string,frame:string,state:string) {
  const read=()=>readPhoneSurface(page,phone,frame);
  const before=await read();
  for (const rule of ["Canvas","Words"]) {
    const fake=await page.locator(frame).evaluateHandle((f:any,rule)=>{
      const el=f.ownerDocument.createElement(rule==="Canvas" ? "button" : "div");
      el.textContent=rule==="Canvas" ? "Text Local" : "Not on the page at the start — a rule shows this part once it matches.";
      el.style.cssText="position:absolute!important;bottom:12px!important;left:12px!important;display:block!important;"+
        "visibility:visible!important;opacity:1!important;z-index:9999!important;background:white!important;color:black!important";
      f.after(el);
      return el;
    },rule);
    try {
      await page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
      const red=(await read()).find(f=>!before.includes(f));
      if (red) noteBreak(rule,"canvas-phone "+state+" "+page.viewportSize()!.width+" "+await fake.evaluate((e:any)=>e.innerText),red);
      else before.push("missed "+rule+" sibling below drawing");
    } finally { await fake.evaluate((e:any)=>e.remove()); await fake.dispose(); }
  }
  return before;
}

// Arrange four real neighbouring text parts in the gaps around a card.
// Leave their layout boxes in place so the frame does not move between picks.
export async function testCorners(page:Page,selectors:CanvasSelectors,blocked:number) {
  const card=page.frameLocator(selectors.frame).locator('[data-question-id="card"]');
  await card.evaluate(async (el:any,blocked)=>{
    const doc=el.ownerDocument;
    await doc.fonts.ready;
    const r=el.getBoundingClientRect();
    for (let i=0;i<4;i++) {
      const neighbour=doc.querySelector('[data-question-id="word'+i+'"]');
      const range=doc.createRange();
      const words=doc.createTreeWalker(neighbour,4);
      while (words.nextNode()) if (words.currentNode.data.trim()==="Air") break;
      range.selectNodeContents(words.currentNode);
      neighbour.style.setProperty("transition","none","important");
      neighbour.style.setProperty("translate","none","important");
      if (i>=blocked) continue;
      const b=range.getBoundingClientRect();
      const x=i%2 ? r.right-15 : r.left+15, y=i<2 ? r.top-14 : r.bottom+14;
      neighbour.style.setProperty("translate",(x-b.left-b.width/2)+"px "+(y-b.top-b.height/2)+"px","important");
    }
  },blocked);
  await page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  const row=page.locator('[data-outline-qid="card"] > [data-outline-row]');
  await row.click();
  await page.mouse.move(2,2);
  await row.and(page.locator('[aria-pressed=true]')).waitFor();
  await page.locator(selectors.phone).evaluate((e:any)=>e.scrollIntoView({block:"center"}));
  await page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  const sample=async(initial=false)=>{
    const state=initial ? await selectedGeometry(page,"card",selectors) : await decoration(page,"card",selectors);
    const tag=state.tags[0], frame=state.frames[0];
    if (!frame || !tag) return {errors:["Canvas missing Card selection "+JSON.stringify({frame,tag})]};
    const order=firstCorner(frame,tag,state.phone,state.tagLines);
    const handles=state.marks.filter(m=>/^(?:side )?handle |^height bar$/.test(m.name));
    const over=tag.bottom-frame.top;
    const errors=blocked<4 ? order.errors : [...nearestPlace(frame,tag,state.phone,[...state.tagLines,...state.obstacles,...handles]),
      ...(over>=-1 && over<=4 ? [] : ["Canvas expected the name at the frame's upper edge "+JSON.stringify({frame,tag})])];
    if (order.options.some((c,i)=>c.free!==(i>=blocked)))
      errors.push("Canvas wrong arrangement of neighbours "+JSON.stringify({blocked,order}));
    return {errors,tag,frame,selector:state.tagSelector};
  };
  const {tag,frame,selector,errors}=await sample(true);
  if (!tag || !frame || !selector) return errors;
  const target=page.frameLocator(selectors.frame).locator(selector).nth(tag.index);
  const x=frame.left+frame.right-tag.right;
  const read=async()=>(await sample()).errors;
  const issues=await plant(page,target,"Canvas","canvas-phone wrong corner with "+blocked+" taken",
    {css:"translate:"+(x-tag.left)+"px 0"},read);
  if (blocked===4) {
    issues.push(...await plant(page,target,"Canvas","canvas-phone name on words",
      {css:"translate:"+(frame.left+10-tag.left)+"px 0"},read));
    issues.push(...await plant(page,target,"Canvas","canvas-phone name away from the nearest free place",{css:"translate:20px 0"},read));
  }
  if (!blocked) {
    issues.push(...await plant(page,target,"Canvas","canvas-phone 11px inset",
      {css:"translate:"+(frame.left+11-tag.left)+"px 0"},read));
    issues.push(...await plant(page,target,"Canvas","canvas-phone 5px over frame",
      {css:"translate:0 "+(frame.top+5-tag.bottom)+"px"},read));
  }
  return [...new Set(issues)];
}

// The four neighbours in testCorners are still in place. Even if a
// fallback has to shift down at the rim, its whole name must remain visible.
export async function cornerAtRim(page:Page,selectors:CanvasSelectors,offset:number) {
  const before=await decoration(page,"card",selectors);
  const edge=before.frames[0];
  if (!edge) return ["Canvas no frame before scroll "+JSON.stringify(before.nameFaults)];
  const scale=await page.locator(selectors.phone).evaluate((p:any,{frame,edge,offset})=>{
    p.scrollIntoView({block:"center",behavior:"instant"});
    const f=p.ownerDocument.querySelector(frame), r=f.getBoundingClientRect(), scale=r.width/f.offsetWidth;
    // Chromium scrolls by integral CSS pixels. Round towards the inside,
    // then verify the actual distance, including the phone's scale.
    const distance=r.top+(f.clientTop+edge.top)*scale-p.getBoundingClientRect().top-p.clientTop;
    p.scrollTop+=Math.floor(distance+.001)-offset;
    return Number(scale);
  },{frame:selectors.frame,edge,offset});
  await page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  const state=await selectedGeometry(page,"card",selectors), tag=state.tags[0];
  if (!tag) return ["Canvas lost fallback at top "+JSON.stringify({offset,scale,viewport:state.viewport,frames:state.frames})];
  const read=async()=>{
    const {viewport,tags,frames,tagLines,obstacles,marks}=await decoration(page,"card",selectors);
    const handles=marks.filter(m=>/^(?:side )?handle |^height bar$/.test(m.name));
    const name=tags[0], frame=frames[0];
    const distance=frame && (frame.top-viewport.top)*scale;
    if (name && frame && distance!==undefined && distance>=offset-.01 && distance<offset+1.01 &&
        frame.top>=viewport.top-1 && frame.top<=viewport.top+9 &&
        name.top>=viewport.top-1 && name.bottom<=viewport.bottom+1 &&
        name.left>=viewport.left-1 && name.right<=viewport.right+1 &&
        name.left>=frame.left-1 && name.top<=Math.max(frame.top+1,viewport.top+3) && name.bottom>=frame.top-1)
      return nearestPlace(frame,name,viewport,[...tagLines,...obstacles,...handles]);
    return ["Canvas fallback must stay at the upper edge inside Phone "+JSON.stringify({offset,distance,scale,viewport,tags,frames})];
  };
  const target=page.frameLocator(selectors.frame).locator(state.tagSelector).nth(tag.index);
  const issues=await plant(page,target,"Canvas","canvas-phone fallback clipped at "+offset+"px",{css:"translate:0 -40px"},read);
  issues.push(...await plant(page,target,"Canvas","canvas-phone fallback away from the nearest place at "+offset+"px",{css:"translate:20px 0"},read));
  return [...new Set(issues)];
}

// Reserve both lower corners with real text from the next two parts, as in
// testCorners. Constrain the field's available space before selecting it.
// The name and size badge themselves are positioned solely by the editor.
export async function customBadge(page:Page,selectors:CanvasSelectors) {
  const frame=page.frameLocator(selectors.frame);
  const input=frame.locator('input[data-question-id="origin"]');
  await input.waitFor();
  await input.evaluate(async (field:any)=>{
    const doc=field.ownerDocument;
    await doc.fonts.ready;
    field.parentElement.style.setProperty("max-width","140px","important");
    field.parentElement.style.setProperty("margin-inline","auto","important");
    // Reserve the upper corners for the name and badge. Keep the actual
    // caption visible in the preceding stack gap.
    const caption=field.parentElement.querySelector(".lg-label");
    if (caption) {
      caption.style.setProperty("position","relative","important");
      caption.style.setProperty("top","-28px","important");
    }
    const r=field.getBoundingClientRect();
    for (const [key,x] of [["west",r.left+12],["east",r.right-12]] as const) {
      const part=doc.querySelector('[data-question-id="'+key+'"]');
      const walker=doc.createTreeWalker(part,4);
      while (walker.nextNode()) if (walker.currentNode.data.trim()==="Air") break;
      const range=doc.createRange();
      range.selectNodeContents(walker.currentNode);
      const b=range.getBoundingClientRect();
      part.style.setProperty("transition","none","important");
      part.style.setProperty("translate",(x-b.left-b.width/2)+"px "+(r.bottom+15-b.top-b.height/2)+"px","important");
    }
  });
  const row=page.locator('[data-outline-qid="origin"] > [data-outline-row]');
  await row.click();
  await page.mouse.move(2,2);
  await row.and(page.locator('[aria-pressed=true]')).waitFor();
  await page.locator(selectors.phone).evaluate((el:any)=>el.scrollIntoView({block:"center",behavior:"instant"}));
  const settle=()=>page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
  await settle();
  const sample=async()=>{
    const state=await selectedGeometry(page,"origin",selectors);
    const names=state.tags.filter(t=>/^name tag Free text$/i.test(t.name));
    const badges=state.tags.filter(t=>/px\s*·\s*custom/i.test(t.name));
    const name=names[0], edge=state.frames[0], port=state.viewport;
    const width=await input.evaluate((el:any)=>el.getBoundingClientRect().width as number);
    const errors:string[]=[];
    if (!edge || !name || names.length!==1 || badges.length>1 || state.tags.length!==1+badges.length ||
        Math.abs(width-140)>.5)
      errors.push("Canvas expected one name on a 140 px field "+JSON.stringify({width,tags:state.tags,edge}));
    if (name && edge) {
      // The outline extends 1 px beyond the wrap. The top centre handle
      // can block both 6 px inset corners when the phone scales the name.
      const handles=state.marks.filter(m=>/^(?:side )?handle |^height bar$/.test(m.name));
      const blocked=[...state.tagLines,...state.obstacles,...handles];
      const w=name.right-name.left, h=name.bottom-name.top;
      const corners=[edge.left+7,edge.right-7-w].map(left=>
        ({left,right:left+w,top:edge.top+1-h,bottom:edge.top+1}));
      const lower=corners.map(c=>({...c,top:edge.bottom-1,bottom:edge.bottom-1+h}));
      if (lower.some(c=>!state.tagLines.some(line=>coversInk(c,line))) ||
          corners.every(c=>state.tagLines.some(line=>coversInk(c,line))))
        errors.push("Canvas expected clear upper text space and both lower corners taken "+JSON.stringify({corners,lower}));
      const corner=corners.find(c=>!blocked.some(b=>coversInk(c,b)));
      if (corner) {
        if (Math.abs(name.left-corner.left)>=.1 || Math.abs(name.top-corner.top)>=.1)
          errors.push("Canvas expected first clear upper corner "+JSON.stringify({corner,name}));
      } else {
        // T200 scans the nearest gaps above the field. In this fixture the
        // nearest gap ends one pixel before the top left resize handle.
        const left=handles.find(m=>m.left<edge.left && m.right>edge.left && m.top<edge.top && m.bottom>edge.top);
        if (!left || Math.abs(name.right-(left.left-1))>=.1 || Math.abs(name.bottom-(edge.top-1))>=.1)
          errors.push("Canvas expected name beside the upper left handle "+JSON.stringify({edge,name,handles}));
      }
      for (const badge of badges) if (coversInk(name,badge))
        errors.push("Canvas size badge covers name "+JSON.stringify({name,badge}));
      for (const tag of state.tags) {
        const words=blocked.filter(word=>coversInk(tag,word));
        if (words.length || tag.top<port.top || tag.bottom>port.bottom || tag.left<port.left || tag.right>port.right)
          errors.push("Canvas clipped or obstructing label "+JSON.stringify({tag,port,words}));
      }
    }
    return {name,errors};
  };
  const {name,errors}=await sample();
  if (!name) return errors;
  // A suppressed badge is valid. Plant an independent one so a redraw
  // cannot remove the deliberate overlap before the measurement.
  const planted=await input.evaluateHandle((field:any,r)=>{
    const doc=field.ownerDocument, el=doc.createElement("div");
    el.setAttribute("data-selection-chrome","1");
    el.textContent="≈ 56 px · custom";
    el.style.cssText="position:fixed!important;left:"+r.left+"px!important;top:"+r.top+"px!important;"+
      "width:100px!important;height:20px!important;background:#1B3A5C!important;color:white!important;"+
      "z-index:2147483647!important;transition:none!important;pointer-events:none!important";
    doc.body.appendChild(el);
    return el;
  },name);
  try {
    await settle();
    const after=await sample();
    const red=after.errors.find(error=>!errors.includes(error));
    if (red) noteBreak("Canvas","canvas-phone "+page.viewportSize()!.width+" custom badge on name",red);
    else errors.push("Canvas missed custom badge covering the name "+JSON.stringify(after));
  } finally { await planted.evaluate(el=>el.remove()); await planted.dispose(); }
  return errors;
}
