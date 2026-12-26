import type { Page } from "playwright";
import { judge, twice, type Finding } from "./cms-design";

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
