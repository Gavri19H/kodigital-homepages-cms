import { frames, drag, dragBox, js, measure, phone, style, N } from "./dyn-t308-page";
import { Checks, pick, saveAgain, type Visit } from "./dyn-t347-page";

// Test the frame's painted strips, not its interior. Respect the holes that
// alignSelection cuts in the border around the visitor's ink.
export async function marks(v:Visit,c:Checks){
  const {p,one}=v;
  await p.mouse.move(1,1);
  await p.locator(phone).evaluate((e:any)=>e.scrollIntoView({block:"center",behavior:"instant"}));
  await frames(p);
  const bad=await js<string[]>(p,`(()=>{
    const d=document.querySelector("${phone}").contentDocument, q=${N(one.q)}, errors=[];
    const rect=e=>e.getBoundingClientRect(), shown=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&rect(e).width&&rect(e).height;
    const get=s=>[...d.querySelectorAll(s)].filter(shown), part=get('[data-question-id]').find(e=>e.dataset.questionId===q);
    if(!part)return ['expected visible part '+q];
    const r=rect(part), layer=get('[data-selection-wrap]')[0], name=get('[data-name-visible]')[0];
    const gap=(a,b)=>Math.hypot(Math.max(0,b.left-a.right,a.left-b.right),Math.max(0,b.top-a.bottom,a.top-b.bottom));
    const where=b=>[b.left,b.top,b.width,b.height].map(Math.round).join(',');
    if(!name)errors.push("no picked name");
    else {
      const tag=rect(name), distance=gap(tag,r);
      if(distance>Math.max(tag.height,12))errors.push("name "+where(tag)+" far from "+where(r));
      if(${v.part==="text"})for(const peer of get("[data-question-id]"))if(peer!==part&&!peer.contains(part)&&!part.contains(peer)&&gap(tag,rect(peer))<=distance)
        errors.push("name as close or closer to "+peer.dataset.questionId);
    }
    const border=layer?.firstElementChild;
    if(!border||!shown(border)||!parseFloat(d.defaultView.getComputedStyle(border).borderTopWidth))errors.push("no frame");
    else {
      const box=rect(layer);
      if(["left","top","right","bottom"].some(k=>Math.abs(box[k]-r[k])>8))errors.push("frame "+where(box)+" part "+where(r));
    }
    const handles=get("span[data-selection-chrome],[data-m04-height-handle],[data-resize-handle],.studio-resize-handle");
    if(!handles.length)errors.push("no handles");
    for(const h of handles){
      const b=rect(h),x=b.x+b.width/2,y=b.y+b.height/2;
      if(gap(b,r)>Math.max(b.width,b.height)||Math.min(Math.abs(x-r.left),Math.abs(x-r.right),Math.abs(y-r.top),Math.abs(y-r.bottom))>Math.max(b.width,b.height)||x<12&&y<12)
        errors.push("stray handle "+where(b)+" part "+where(r));
    }
    const covered=(b,what)=>{
      for(const el of [name,...handles].filter(Boolean)){
        const a=rect(el);
        if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>=1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>=1)
          errors.push((el===name?"name":"handle")+" "+where(a)+" over "+what);
      }
      if(!border||!shown(border))return;
      const a=rect(border),s=d.defaultView.getComputedStyle(border),t=parseFloat(s.borderTopWidth);
      // Hit testing includes clip-path, unlike getBoundingClientRect.
      for(const [x,y,w,h] of [[a.x,a.y,a.width,t],[a.x,a.bottom-t,a.width,t],[a.x,a.y,t,a.height],[a.right-t,a.y,t,a.height]]){
        const l=Math.max(x,b.x),u=Math.max(y,b.y),end=Math.min(x+w,b.right),bottom=Math.min(y+h,b.bottom);
        if(end-l<1||bottom-u<1)continue;
        for(let i=l+.5;i<end;i++)for(let j=u+.5;j<bottom;j++)if(d.elementsFromPoint(i,j).includes(border)){errors.push("frame over "+what);return}
      }
    };
    const chrome="[data-selection-wrap],[data-name-visible],[data-m04-height-handle],[data-resize-handle],.studio-resize-handle,script,style";
    const old=border?.style.pointerEvents;
    try{
      if(border)border.style.pointerEvents="auto";
      const walker=d.createTreeWalker(d.body,4), range=d.createRange();
      for(let n;n=walker.nextNode();){
        if(!n.data.trim()||n.parentElement.closest(chrome)||!n.parentElement.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue;
        range.selectNodeContents(n);for(const b of range.getClientRects())covered(b,n.data.trim().slice(0,32));
      }
      for(const el of get("img,svg,canvas,hr,video,button,input,textarea,select,[role=button],[data-lg-choice]"))
        if(!el.closest(chrome))covered(rect(el),el.tagName);
    }finally{if(border)border.style.pointerEvents=old}
    return errors.slice(0,12);
  })()`);
  c.test(!bad.length,"pick "+v.part,bad,"frame and handles at part, name nearby and content clear");
}
export async function resize(v:Visit){
  const {p,one}=v,c=new Checks();
  await style(p,one.q);
  // Bring the iframe itself into view. Its fixed grip cannot scroll the outer document.
  await p.locator(phone).scrollIntoViewIfNeeded();
  await frames(p);
  const moved=await drag(p,one);
  await pick(v);
  await c.step("after drag",()=>marks(v,c));
  await saveAgain(v);
  const saved=dragBox(await measure(p,one,true));
  c.test(Math.abs(saved.height-moved.height)<=1,"drag then reload",saved.height,moved.height);
  await marks(v,c);c.end();
}
