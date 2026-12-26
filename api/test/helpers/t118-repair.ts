import type { Locator, Page } from "playwright";
import { judge, noteBreak, twice, type Finding } from "./cms-design";

export const groups = "[data-part-group]";
export const head = groups + " > summary";
export const tools = "[data-studio-selection-toolbar]";
export const toolItems = "button,summary,[role=button],a[href],select";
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
  const { issues, names } = await page.evaluate(({view,groups,head,switchInput,liveNotice}) => {
    const win = globalThis as any, doc = win.document, root = doc.querySelector(view.root);
    const issues: Finding[] = [], names: string[] = [];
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
      const row=box(root);
      for (const e of all("*")) {
        if (items.includes(e) || e.closest("svg *,option,script,style") || css(e).clipPath==="inset(50%)") continue;
        const r=box(e);
        if (r.left<row.left-1 || r.right>row.right+1) checkEdges(e,e.innerText || e.tagName);
      }
    }
    if (view.kind === "parts") {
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
      if (!/^used in \d+ quotes?$/i.test(name)) {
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
        if (s.paddingTop!=="5px" || s.paddingBottom!=="5px" || s.paddingLeft!=="12px" || s.paddingRight!=="12px")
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
    return {issues,names};
  },{view,groups,head,switchInput,liveNotice});
  const shared=await judge(page,{root:view.root,fits:view.kind==="live"});
  return [...issues, ...twice(names), ...shared.filter(f=>!(view.kind==="tools" &&
    f.rule==="Phone and computer" && f.says.startsWith("stands past the edge: ")))];
}

// T118 repair. Compare to ink and clickable controls, including neighbours.
// Feed this the actual painted strips (not the rectangle enclosed by a ring).
type Bounds118 = { left: number; top: number; right: number; bottom: number };
type Mark118 = Bounds118 & { name: string };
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
    for (const r of letters) if (Math.min(mark.right, r.right) > Math.max(mark.left, r.left) + .1 &&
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
  blocked: "Question already has an action.",
} as const;

type Picked = "inside" | "card" | "next" | "route";
type CanvasSelectors = {frame:string; phone:string; tags:string};
const pond = '[data-lg-choice="pond"]';

// Work in unscaled iframe pixels. Include the inert corner squares as well
// as live resize handles. A CSS outline lives outside its DOM rectangle.
async function decoration(page:Page, id:Picked, selectors:CanvasSelectors) {
  const state=await page.evaluate(({id,selectors,pond})=>{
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
    const marks:Mark118[]=[], letters:Mark118[]=[], frames:Bounds118[]=[], paints:string[]=[];
    const faults:string[]=[];
    if (!(part.right>part.left && part.bottom>part.top)) faults.push("empty picked part "+JSON.stringify(part));
    const addFrame=(r:Bounds118,w:number)=>{
      frames.push(r);
      marks.push({...r,name:"top frame",bottom:r.top+w},{...r,name:"bottom frame",top:r.bottom-w},
        {...r,name:"left frame",right:r.left+w},{...r,name:"right frame",left:r.right-w});
    };
    const chrome=selectors.tags+",[data-selection-chrome],[data-m04-height-handle],[data-resize-handle],[data-field-resize-handle],[data-width-handle]";
    const ignore=chrome+",[data-choice-ghost],[data-choice-x],script,style,option,template";
    const words=doc.createTreeWalker(doc.body,4);
    const range=doc.createRange();
    while (words.nextNode()) {
      const n=words.currentNode, el=n.parentElement;
      if (!n.data.trim() || el.closest(ignore) || css(el).visibility!=="visible" || el.closest("[hidden]") ||
          css(el).display!=="contents" && !el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) continue;
      for (let i=0;i<n.length;i++) {
        if (!n.data[i].trim()) continue;
        range.setStart(n,i); range.setEnd(n,i+1);
        // A text range includes leading. Only trim text, never the × hit box.
        for (const r of range.getClientRects()) if (r.width && r.height>6)
          letters.push({...bounds(r),top:r.top+3,bottom:r.bottom-3,name:n.data.trim()+" ["+i+"]"});
      }
    }
    const crosses=[...doc.querySelectorAll("[data-choice-x]")].filter(visible);
    for (const el of crosses) {
      const r=el.getBoundingClientRect();
      letters.push({...bounds(r),name:"× "+el.dataset.choiceX});
      const answer=el.closest("[data-lg-choice]");
      const corner=answer?.getBoundingClientRect();
      // Absolute offsets start at the inside edge of the answer's border.
      if (!corner || answer.dataset.lgChoice!==el.dataset.choiceX ||
          Math.abs(r.top-corner.top-parseFloat(css(answer).borderTopWidth)-3)>.5 ||
          Math.abs(corner.right-r.right-parseFloat(css(answer).borderRightWidth)-3)>.5 ||
          r.left<corner.left || r.bottom>corner.bottom)
        faults.push("× expected 3px inside answer "+JSON.stringify({choice:el.dataset.choiceX,r,corner}));
      const hit=doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      if (!el.contains(hit)) faults.push("× "+el.dataset.choiceX+" hit "+hit?.outerHTML.slice(0,150));
    }
    if (id==="route" && (crosses.length!==3 || !crosses.some(e=>e.dataset.choiceX==="pond")))
      faults.push("expected three × buttons, got "+JSON.stringify(crosses.map(e=>e.dataset.choiceX)));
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
        marks.push({...bounds(r),name:"name tag "+(e.getAttribute("aria-label") || e.innerText)});
      } else if (outline && s.outlineStyle!=="none" && s.outlineColor!=="rgba(0, 0, 0, 0)") {
        addFrame(bounds(r,outline+parseFloat(s.outlineOffset)),outline);
      } else if (e!==root && border && r.width>part.right-part.left-12 && r.height>part.bottom-part.top-12) {
        addFrame(bounds(r),border);
      } else if (e!==root) {
        const mid=Math.abs(r.top+r.bottom-part.top-part.bottom)<2 &&
          Math.min(Math.abs(r.left+r.right-2*part.left),Math.abs(r.left+r.right-2*part.right))<28;
        marks.push({...bounds(r),name:(mid ? "side handle " : "handle ")+marks.length});
      }
    }
    if (!marks.some(m=>m.name.startsWith("name tag"))) faults.push("no visible name tag");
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
    return {part,phone,marks,frames,letters,paints,ring,faults};
  },{id,selectors,pond});
  const {part,phone,marks,frames,letters,paints,ring,faults}=state;
  faults.push(...pickedClearance(part,phone,frames,marks,letters,id==="inside"));
  return {faults,colour:pickedColour(paints,ring,false)};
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

export async function pickedDesign(page:Page, id:Picked, selectors:CanvasSelectors) {
  const frame=page.frameLocator(selectors.frame);
  const measured=await decoration(page,id,selectors);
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
      const red=after.faults.find(s=>s.startsWith("frame ") && !measured.faults.includes(s));
      if (red) noteBreak("Canvas",screen+" frame 9px outside Card",red);
      else errors.push("missed distant frame "+JSON.stringify(after.faults));
    } finally { await extra.evaluate((e:any)=>e.remove()); await extra.dispose(); }
  }
  if (id==="route") {
    const cross=frame.locator('[data-choice-x="pond"]');
    const style=await cross.evaluate((e:any)=>{
      const was=e.getAttribute("style");
      e.style.setProperty("transition","none","important");
      e.style.setProperty("top","-14px","important");
      return was as string|null;
    });
    try {
      await settle();
      const after=await decoration(page,id,selectors);
      const red=after.faults.find(s=>s.startsWith("× expected") && s.includes('"pond"') && !measured.faults.includes(s));
      if (red) noteBreak("Canvas",screen+" Pond × above its answer",red);
      else errors.push("missed misplaced × "+JSON.stringify(after.faults));
    } finally {
      await cross.evaluate((e:any,was)=>was===null ? e.removeAttribute("style") : e.setAttribute("style",was),style);
    }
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
      const red=after.colour.find(s=>s.startsWith("picked answer ring") && !measured.colour.includes(s));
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
      const red=(await readable(page,selectors,true)).find(s=>s.includes("End of trail") && s.startsWith("letter covered") && !errors.includes(s));
      if (red) noteBreak("Canvas",screen+" transparent cover over End of trail",red);
      else errors.push("missed cover over End of trail");
    } finally { await frame.locator("#lakeCover").evaluate((e:any)=>e.remove()); }
  }
  if (id==="inside") {
    // Reproduce the five-pixel error even when a particular handle is
    // smaller, or the current font leaves more than five pixels of leading.
    const handle=await frame.locator('[data-question-id="inside"]').evaluateHandle((e:any)=>{
      const d=e.ownerDocument, walker=d.createTreeWalker(e,4);
      while (walker.nextNode() && !walker.currentNode.data.trim()) { /* first letter */ }
      const range=d.createRange(); range.setStart(walker.currentNode,0); range.setEnd(walker.currentNode,1);
      const r=range.getBoundingClientRect();
      const h=d.createElement("div");
      h.setAttribute("data-selection-chrome","1");
      h.style.cssText="position:fixed!important;width:8px!important;height:8px!important;left:"+r.left+"px!important;top:"+
        (r.top-8)+"px!important;background:#1B3A5C!important;pointer-events:none!important;transition:none!important";
      d.body.appendChild(h);
      return h;
    });
    try {
      await settle();
      const before=await decoration(page,id,selectors);
      await handle.evaluate((h:any)=>h.style.setProperty("top",parseFloat(h.style.top)+5+"px","important"));
      await settle();
      const after=await decoration(page,id,selectors);
      const red=after.faults.find(s=>s.includes("handle") && s.includes("covers Inside") && !before.faults.includes(s));
      if (red) noteBreak("Canvas",screen+" handle moved 5 px inwards",red);
      else errors.push("missed inward handle "+JSON.stringify(after.faults));
    } finally { await handle.evaluate((h:any)=>h.remove()); await handle.dispose(); }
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
