import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { fresh, measure, type Place, type Rule, type Screen } from "./dyn-t275-design";
import { N, noteBreak, settle, type Finding } from "./dyn-t275-number";

// T289, the window of an offer rule: its measures, written from the task's page and its rulings only.
export type View = "new" | "new, More opened" | "redirect before" | "redirect after" | "edit";
export type Told = { rule: Rule; says: string };
export const CHANGED = "Changed in another window. Copy your change, reload, then save again.";
export const PICS = process.env.DESIGN_PICS || "";
export function write(file: string, line: string) { console.log(line); if (PICS) { mkdirSync(PICS, { recursive: true }); appendFileSync(join(PICS, file), line + "\n"); } }
const widthOf = (page: Page) => page.viewportSize()!.width;

/** Own tools in the page: only what is drawn counts, a text is found by its whole words. */
const T = String.raw`
const clean=t=>t.replace(/[▸▾▴▼▲›‹+]|[*:]\s*$/g,'').replace(/\s+/g,' ').trim();
const rect=e=>e.getBoundingClientRect(), R=Math.round;
const drawn=e=>!!e&&e.isConnected&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&rect(e).width>1&&rect(e).height>1;
const nodes=e=>[...e.childNodes].filter(n=>n.nodeType===3&&clean(n.data)), own=e=>clean(nodes(e).map(n=>n.data).join(' '));
const range=e=>{const r=document.createRange(),n=nodes(e);if(n.length)r.selectNodeContents(n[0]);else r.selectNodeContents(e);return r};
const tr=e=>range(e).getBoundingClientRect();
const rows=e=>{const r=document.createRange();r.selectNodeContents(e);const mids=[];for(const q of r.getClientRects()){if(q.width<1||q.height<1)continue;const m=(q.top+q.bottom)/2;if(!mids.some(x=>Math.abs(x-m)<5))mids.push(m)}return mids.length};
const texts=root=>[...root.querySelectorAll('*')].filter(e=>!e.matches('option,optgroup,select,input,textarea,script,style')&&own(e)&&drawn(e));
const leaf=(t,root)=>texts(root).filter(e=>own(e)===t).sort((a,b)=>tr(a).top-tr(b).top)[0]||null;
const by=k=>document.querySelector('[data-t289d-'+k+']'), put=(k,e)=>{if(e)e.setAttribute('data-t289d-'+k,'')};
const choice=e=>e.closest('button,label,[role=radio],[role=button],[role=tab]')||e;
const FIELD='input:not([type=hidden]):not([type=radio]):not([type=checkbox]):not([role=switch]),select,textarea';
const bg=e=>{for(let x=e;x;x=x.parentElement){const c=getComputedStyle(x).backgroundColor;if(c!=='rgba(0, 0, 0, 0)'&&c!=='transparent')return c}return 'rgb(255, 255, 255)'};
const CAPS={name:'Rule name',priority:'Priority',type:'Rule type',conditions:'Conditions',when:'When to redirect',sees:'Visitor sees',seconds:'Seconds',offer:'Redirect to offer',percent:'Redirect %',allowed:'Allowed URL',status:'Status',more:'More',hint:'Lowest first'};
const BARS={match:['Match all','Match any'],when:['Before the auction','After the offer'],sees:['Banner','Animation'],status:['Active','Disabled']};
const BUTTONS={save:'Save rule',cancel:'Cancel',delete:'Delete'};
`;

/** Marks window, names, boxes, bars, buttons, the older place of the conditions and the page behind. The marks stay while a fault is planted. */
export async function mark(page: Page) {
  const bad = await page.evaluate(String.raw`(() => { ${T}
    for (const e of document.querySelectorAll('*')) for (const a of [...e.attributes]) if (a.name.startsWith('data-t289d-')) e.removeAttribute(a.name);
    const inside=document.querySelector('#lg-frr-modal'), from=inside&&leaf('Save rule',inside)||leaf('Save rule',document.body);
    if (!from) return 'no Save rule is drawn'; let win=null;
    for (let x=from; x&&x!==document.body; x=x.parentElement) { const c=getComputedStyle(x).backgroundColor; if (leaf('Rule name',x)&&c!=='rgba(0, 0, 0, 0)'&&c!=='transparent') { win=x; break; } }
    if (!win) return 'no window holds both Rule name and Save rule'; put('window',win);
    for (const [k,t] of Object.entries(CAPS)) put('cap-'+k,leaf(t,win));
    const fields=[...win.querySelectorAll(FIELD)].filter(drawn);
    for (const k of ['name','priority','type','seconds','offer','percent']) { const c=by('cap-'+k); if (!c) continue; const r=tr(c);
      const near=fields.filter(f=>{const q=rect(f);return q.top>=r.top-2&&q.top-r.bottom<=14&&Math.abs(q.left-r.left)<=8}).sort((a,b)=>rect(a).top-rect(b).top)[0], l=c.closest('label');
      const f=near||(l&&l.control&&drawn(l.control)?l.control:null); put('box-'+k,f); }
    for (const [k,[a,b]] of Object.entries(BARS)) { const x=leaf(a,win), y=leaf(b,win); if (!x||!y) continue; const p=choice(x), q=choice(y); put('a-'+k,p); put('b-'+k,q);
      let bar=p.parentElement; while (bar&&!bar.contains(q)) bar=bar.parentElement;
      const up=bar&&bar.parentElement; if (up&&up!==win&&parseFloat(getComputedStyle(bar).borderTopWidth)===0&&parseFloat(getComputedStyle(up).borderTopWidth)>0&&Math.abs(rect(up).width-rect(bar).width)<8&&Math.abs(rect(up).height-rect(bar).height)<8) bar=up;
      put('bar-'+k,bar); }
    for (const [k,t] of Object.entries(BUTTONS)) { const e=leaf(t,win); put('btn-'+k,e&&choice(e)); }
    const fold=by('cap-more'); if (fold) put('fold',fold.closest('summary,button,[role=button]')||fold);
    const type=by('box-type'); if (type) { const low=rect(type).bottom, line=texts(win).filter(e=>tr(e).top>=low-1&&!e.closest('button,summary')).sort((a,b)=>tr(a).top-tr(b).top)[0]; if (line&&tr(line).top-low<=16&&!Object.values(CAPS).includes(own(line))) put('typeline',line); }
    for (const [k,box] of [['sees',by('bar-sees')],['seconds',by('box-seconds')]]) if (box) { const q=rect(box); put('hint-'+k,texts(win).filter(e=>{const t=tr(e);return t.top>=q.bottom-1&&t.top-q.bottom<=16&&t.left>=q.left-4&&t.left<=q.right&&!Object.values(CAPS).includes(own(e))}).sort((a,b)=>tr(a).top-tr(b).top)[0]); }
    const save=by('btn-save'); if (save) { const low=rect(save).bottom, line=texts(win).filter(e=>tr(e).top>=low-1&&!e.closest('button')).sort((a,b)=>tr(a).top-tr(b).top)[0]||leaf(${N(CHANGED)},document.body); put('refusal',line); }
    const bar=by('bar-match'), more=by('fold');
    if (bar&&more) { const mine=[...win.querySelectorAll('*')].filter(e=>[...e.attributes].some(a=>a.name.startsWith('data-t289d-')));
      for (const e of win.querySelectorAll('*')) { const r=rect(e); if (r.height&&r.top>=rect(bar).bottom-1&&r.bottom<=rect(more).top+1&&!mine.some(m=>m.contains(e)||e.contains(m))) put('old',e); } }
    for (let x=win; x.parentElement; x=x.parentElement) for (const s of x.parentElement.children) if (s!==x&&!s.matches('head,script,style')) put('behind',s);
    return ''; })()`) as string;
  if (bad) throw new Error("the window of a rule isn't found: " + bad);
}

/** What the rows and the rulings say of this view: every finding, none ends the measuring. */
export async function rowFindings(page: Page, view: View): Promise<Told[]> {
  return await page.evaluate(String.raw`(() => { ${T}
    const view=${N(view)}, out=[], say=(rule,says)=>out.push({rule,says}), win=by('window'), w=rect(win), phone=innerWidth<900;
    const redirect=view.startsWith('redirect'), after=view==='redirect after', open=view==='edit'||view.includes('opened'), edit=view==='edit';
    const has=k=>drawn(by(k)), r=k=>k.startsWith('cap-')?tr(by(k)):rect(by(k));
    // what stands and what is gone
    const names=['name','priority','type','conditions','more','hint',...(redirect?['when','offer','percent']:[]),...(after?['sees','seconds']:[]),...(open?['status']:[]),...(view==='redirect before'?['allowed']:[])];
    for (const k of names) { if (!has('cap-'+k)) say('Clear','no name '+CAPS[k]+' is shown'); else if (own(by('cap-'+k))!==CAPS[k]) say('Clear','the name '+CAPS[k]+' reads '+own(by('cap-'+k))); }
    for (const k of Object.keys(CAPS)) if (!names.includes(k)&&!(edit&&['when','sees','seconds','offer','percent','allowed'].includes(k))&&leaf(CAPS[k],win)) say('Minimal',CAPS[k]+' stands there and belongs to another choice');
    const boxes=['name','priority','type',...(redirect?['offer','percent']:[]),...(after?['seconds']:[])], bars=['match',...(redirect?['when']:[]),...(after?['sees']:[]),...(open?['status']:[])];
    for (const k of boxes) if (!has('box-'+k)) say('Minimal','no box '+CAPS[k]+' is shown');
    for (const k of bars) if (!has('bar-'+k)) say('Minimal','no bar '+BARS[k].join(' / ')+' is shown');
    for (const k of Object.keys(BARS)) if (!bars.includes(k)&&!(edit&&['when','sees'].includes(k))) for (const t of BARS[k]) if (leaf(t,win)) say('Minimal',t+' stands there and belongs to another choice or in the closed fold');
    for (const k of Object.keys(BUTTONS)) { const want = k!=='delete' || document.getElementById('lg-frr-modal-title').textContent.trim()!=='New rule'; if (!!has('btn-'+k)!==want) say('Minimal','wrong visibility for '+BUTTONS[k]); }
    // the fold More
    if (has('fold')) { const f=by('fold'), d=f.closest('details'), is=f.hasAttribute('aria-expanded')?f.getAttribute('aria-expanded')==='true':d&&d!==win&&win.contains(d)?d.open:has('cap-status'); if (is!==open) say('Minimal','More is '+(is?'open':'closed')+' instead of '+(open?'open':'closed')); }
    // from top to bottom
    const span=(name,keys)=>{const q=keys.filter(has).map(r);return q.length?{name,top:Math.min(...q.map(x=>x.top)),bottom:Math.max(...q.map(x=>x.bottom))}:null};
    const blocks=[span('Rule name',['cap-name','box-name']),span('Rule type',['cap-type','box-type']),span('the line under Rule type',['typeline']),redirect&&span('When to redirect',['cap-when','bar-when']),after&&span('Visitor sees',['cap-sees','bar-sees']),redirect&&span('Redirect to offer',['cap-offer','box-offer']),
      span('Conditions',['cap-conditions','bar-match']),span('More',['fold']),open&&span('Status',['cap-status','bar-status']),span('the buttons',['btn-save','btn-cancel','btn-delete']),edit&&span('the refusal',['refusal'])].filter(Boolean);
    for (let i=1;i<blocks.length;i++) if (blocks[i].top<blocks[i-1].bottom-1) say('Layout',blocks[i].name+' starts at '+R(blocks[i].top)+', above the end of '+blocks[i-1].name+' at '+R(blocks[i-1].bottom));
    // one beside the other
    const beside=(a,b,what)=>{ if (!has(a)||!has(b)) return; const p=r(a), q=r(b), gap=q.left-p.right; if (Math.abs(p.top-q.top)>1.5||gap<3||gap>16) say('Layout',what+': '+R(gap)+' px beside and '+R(q.top-p.top)+' px lower instead of side by side'); };
    beside('box-name','box-priority','Priority beside Rule name'); if (redirect) beside('box-offer','box-percent','Redirect % beside Redirect to offer');
    if (has('cap-hint')&&has('box-priority')) { const h=r('cap-hint'), p=r('box-priority'); if (h.top<p.bottom-2||h.top-p.bottom>16||h.left<p.left-4||h.left>p.right) say('Layout','Lowest first stands '+R(h.top-p.bottom)+' px under Priority and '+R(h.left-p.left)+' px beside its edge'); }
    if (after&&has('box-seconds')&&has('box-priority')) { const s=r('box-seconds'), p=r('box-priority'); if (Math.abs(s.left-p.left)>1.5||s.top<p.bottom) say('Layout','Seconds starts at '+R(s.left)+', '+R(s.top)+' instead of under Priority at '+R(p.left)); }
    if (has('cap-conditions')&&has('bar-match')) { const c=r('cap-conditions'), b=r('bar-match'), m=(c.top+c.bottom)/2; if (m<b.top||m>b.bottom||b.left<c.right) say('Layout','the bar Match all / Match any at '+R(b.left)+', '+R(b.top)+' is not beside Conditions at '+R(c.right)+', '+R(c.top)); }
    for (const k of boxes) if (has('cap-'+k)&&has('box-'+k)) { const c=r('cap-'+k), b=r('box-'+k); if (c.bottom>b.top+2||b.top-c.bottom>12||Math.abs(c.left-b.left)>8) say('Layout','the name '+CAPS[k]+' stands '+R(b.top-c.bottom)+' px over its box and '+R(b.left-c.left)+' px beside it'); }
    for (const k of ['save','cancel','delete']) if (has('btn-'+k)&&has('btn-save')&&Math.abs(r('btn-'+k).top-r('btn-save').top)>1.5) say('Phone and computer',BUTTONS[k]+' stands '+R(r('btn-'+k).top-r('btn-save').top)+' px lower than Save rule');
    for (const [a,b] of [['btn-save','btn-cancel'],['btn-cancel','btn-delete']]) if (has(a)&&has(b)) { const g=r(b).left-r(a).right; if (g<3||g>16) say('Layout',own(by(b))+' starts '+R(g)+' px behind '+own(by(a))); }
    if (has('btn-save')&&has('box-name')&&Math.abs(r('btn-save').left-r('box-name').left)>1.5) say('Layout','Save rule starts at '+R(r('btn-save').left)+' and the boxes at '+R(r('box-name').left));
    // the opened fold More: its name close to Status, room before the buttons
    if (open&&has('cap-more')&&has('cap-status')) { const g=r('cap-status').top-r('cap-more').bottom; if (g>16.5) say('Layout','the name Status stands '+R(g)+' px under the name More instead of at most 16'); }
    if (open&&has('bar-status')&&has('btn-save')) { const g=r('btn-save').top-r('bar-status').bottom; if (g<11.5) say('Layout','Save rule starts '+R(g)+' px under the bar of Status instead of at least 12'); }
    // the hints under Visitor sees and Seconds
    if (after) { const a=by('hint-sees'), b=by('hint-seconds'); for (const [e,t] of [[a,'Visitor sees'],[b,'Seconds']]) if (!drawn(e)) say('Clear','no hint is found under '+t);
      if (drawn(a)&&drawn(b)&&Math.abs(tr(a).top-tr(b).top)>1) say('Layout','the hint of Seconds stands '+(tr(b).top-tr(a).top).toFixed(1)+' px lower than the hint of Visitor sees instead of on one line'); }
    // the short line under the type: asked for three types; a redirect has none, its settings follow at once
    if (redirect) { if (has('box-type')&&has('cap-when')) { const low=r('box-type').bottom, end=r('cap-when').top, more=texts(win).filter(e=>{const q=tr(e);return q.top>=low-1&&(q.top+q.bottom)/2<end}); if (more.length) say('Words','a line stands under Rule type of a redirect: '+more.map(own).join(' | ')); } }
    else if (!has('typeline')) say('Words','no short line stands under Rule type'); else { const l=by('typeline'), n=rows(l); if (n>1) say('Words','the line under Rule type takes '+n+' rows: '+own(l));
      const next=by('cap-conditions'); if (next&&has('box-type')) { const more=texts(win).filter(e=>tr(e).top>=r('box-type').bottom-1&&tr(e).bottom<=tr(next).top+1&&e!==l&&!l.contains(e)&&!e.contains(l)); if (more.length&&!edit) say('Words','more than one line under Rule type: '+more.map(own).join(' | ')); } }
    // inside the window, the window inside the page
    if (w.left<-.5||w.right>innerWidth+.5) say('Phone and computer','the window goes from '+R(w.left)+' to '+R(w.right)+' in '+innerWidth); if (w.top<-.5||w.bottom>innerHeight+.5) say('Minimal','the window goes from '+R(w.top)+' to '+R(w.bottom)+' in '+innerHeight);
    if (win.scrollWidth>win.clientWidth+1) say('Phone and computer','the window scrolls sideways: '+win.scrollWidth+' in '+win.clientWidth); if (win.scrollHeight>win.clientHeight+1&&!/visible/.test(getComputedStyle(win).overflowY)) say('Minimal','the window scrolls: '+win.scrollHeight+' in '+win.clientHeight);
    const keys=[...names.map(k=>'cap-'+k),...boxes.map(k=>'box-'+k),...bars.map(k=>'bar-'+k),'btn-save','btn-cancel','btn-delete','typeline',...(edit?['refusal']:[])];
    for (const k of keys) if (has(k)) { const q=r(k), e=by(k), t=own(e)||CAPS[k.slice(4)]||k; if (q.left<w.left-.5||q.right>w.right+.5||q.top<w.top-.5||q.bottom>w.bottom+.5) say('Phone and computer',t+' stands outside the window: '+[q.left,q.top,q.right,q.bottom].map(R).join(', '));
      if (q.top<0||q.bottom>innerHeight+.5) say('Minimal',t+' is not in sight, it stands at '+R(q.top)+' to '+R(q.bottom)+' in '+innerHeight);
      else { const x=document.elementFromPoint(Math.min(q.left+q.width/2,innerWidth-1),q.top+q.height/2); if (!x||!win.contains(x)) say('Phone and computer',t+' is covered'); } }
    // the bars
    const should={match:view.startsWith('new')||redirect?'a':'',when:view==='redirect before'?'a':'b',status:edit?'b':'a',sees:''};
    for (const k of bars) { if (!has('bar-'+k)) continue; const b=by('bar-'+k), s=getComputedStyle(b), t='the bar '+BARS[k].join(' / ');
      for (const side of ['Top','Right','Bottom','Left']) if (s['border'+side+'Width']!=='1px'||s['border'+side+'Color']!=='rgb(228, 232, 239)'||s['border'+side+'Style']!=='solid') { say('Look',t+' has the line '+s['border'+side+'Width']+' '+s['border'+side+'Color']+' instead of 1px #E4E8EF'); break; }
      if (Math.abs(parseFloat(s.borderTopLeftRadius)-7)>.1||Math.abs(parseFloat(s.borderBottomRightRadius)-7)>.1) say('Look',t+' has corners '+s.borderRadius+' instead of 7');
      const two=['a','b'].map((x,i)=>{const c=by(x+'-'+k), l=texts(c.parentElement).find(e=>c.contains(e)&&own(e)===BARS[k][i])||c; return {x,c,word:BARS[k][i],ink:getComputedStyle(l).color,ground:bg(l),q:rect(c),line:getComputedStyle(c),rows:rows(c),on:c.matches('[aria-checked=true],[aria-pressed=true],[aria-selected=true]')||!!c.querySelector('input:checked')||!!(c.control&&c.control.checked)}});
      const picked=two.filter(c=>c.ground==='rgb(27, 58, 92)'&&c.ink==='rgb(255, 255, 255)'); if (picked.length!==1) say('Look',t+' shows '+picked.length+' picked instead of 1, white on #1B3A5C: '+two.map(c=>c.word+' '+c.ink+' on '+c.ground).join(', '));
      for (const c of two) { if (!picked.includes(c)&&c.ink!=='rgb(107, 116, 134)') say('Look',c.word+', not picked, is '+c.ink+' instead of #6B7486'); if (['Top','Right','Bottom','Left'].some(z=>parseFloat(c.line['border'+z+'Width'])>0&&c.line['border'+z+'Style']!=='none'&&c.line['border'+z+'Color']!=='rgba(0, 0, 0, 0)')) say('Look',c.word+' has a line of its own'); if (c.rows>1) say('Phone and computer',c.word+' takes '+c.rows+' rows'); }
      if (Math.abs(two[0].q.top-two[1].q.top)>1.5||Math.abs(two[0].q.height-two[1].q.height)>1.5) say('Phone and computer',t+' breaks into a second row');
      const real=two.find(c=>c.on); if (real&&picked[0]&&real!==picked[0]) say('Clear',t+' shows '+picked[0].word+' and means '+real.word); if (should[k]&&(real||picked[0])&&(real||picked[0]).x!==should[k]) say('Clear',t+' has '+(real||picked[0]).word+' picked instead of '+BARS[k][should[k]==='a'?0:1]); }
    // the kinds of controls
    for (const k of boxes) { if (!has('box-'+k)) continue; const e=by('box-'+k), s=getComputedStyle(e), list=k==='type'||k==='offer', q=rect(e);
      if (list?e.tagName!=='SELECT':!e.matches('input:not([type]),input[type=text],input[type=number]')) say('Controls',CAPS[k]+' is '+e.tagName+' '+(e.type||'')+' instead of '+(list?'a list':'a text box'));
      if (q.height>44||bg(e)!=='rgb(255, 255, 255)') say('Controls',CAPS[k]+' is '+R(q.height)+' px high on '+bg(e)+' instead of a white box on one line'); }
    const strange=[...win.querySelectorAll('input[type=radio],input[type=checkbox]:not([role=switch]),input[type=range]')].filter(e=>drawn(e)&&!e.closest('[data-t289d-old]')&&getComputedStyle(e).appearance!=='none'); if (strange.length) say('Controls',strange.length+' of the browser\'s own round, square or sliding controls: '+strange.map(e=>e.type+' '+(e.name||'')).join(', '));
    // one place, words
    const count={}; for (const e of texts(win)) if (!e.closest('[data-t289d-old]')) { const t=own(e); if (Object.values(CAPS).includes(t)||Object.values(BUTTONS).includes(t)) count[t]=(count[t]||0)+1; const l=e.closest('[data-t289d-refusal]'); if (!l&&!e.closest('[data-t289d-typeline]')&&!e.closest('button')&&rows(e)>1&&nodes(e).length===e.childNodes.length) say('Words','a paragraph of '+rows(e)+' rows: '+t.slice(0,60)); }
    for (const [t,n] of Object.entries(count)) if (n>1) say('One place',t+' stands '+n+' times');
    // a cut name of an offer
    if (redirect&&has('box-offer')&&by('box-offer').tagName==='SELECT') { const e=by('box-offer'), o=e.selectedOptions[0], t=o?clean(o.text):'', s=getComputedStyle(e), c=document.createElement('canvas').getContext('2d'); c.font=s.fontWeight+' '+s.fontSize+' '+s.fontFamily;
      const room=e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight), long=c.measureText(t).width; if (long>room+1&&!clean(e.title||'').includes(t)) say('Phone and computer','the offer\'s name is cut ('+R(long)+' px in '+R(room)+') and its title is '+JSON.stringify(e.title||'')+' instead of '+t); }
    // the refusal
    if (edit) { if (!has('refusal')) say('Clear','no refusal stands under the buttons'); else { const e=by('refusal'), s=getComputedStyle(e), q=tr(e), b=has('btn-save')?r('btn-save'):q, n=rows(e), t=e.innerText.replace(/\s+/g,' ').trim();
      if (t!==${N(CHANGED)}) say('Clear','the refusal reads '+t); if (s.color!=='rgb(192, 57, 43)'||s.fontWeight!=='600'||Math.abs(parseFloat(s.fontSize)-11.5)>.1) say('Look','the refusal is '+s.color+' '+s.fontSize+'/'+s.fontWeight+' instead of #C0392B 11.5px/600');
      if (n>(phone?2:1)) say('Phone and computer','the refusal takes '+n+' rows instead of '+(phone?2:1)); if (Math.abs(q.left-b.left)>1.5) say('Layout','the refusal starts at '+R(q.left)+' and Save rule at '+R(b.left));
      if (q.top<b.bottom-1||q.top-b.bottom>24) say('Layout','the refusal stands '+R(q.top-b.bottom)+' px under the buttons');
      for (let x=e;x&&x!==win&&x.innerText.replace(/\s+/g,' ').trim()===t;x=x.parentElement) if (getComputedStyle(x).backgroundColor!=='rgba(0, 0, 0, 0)') say('Look','the refusal has a ground '+getComputedStyle(x).backgroundColor);
      const n2=texts(document.body).filter(x=>(x.innerText||'').replace(/\s+/g,' ').trim()===${N(CHANGED)}&&![...x.children].some(y=>y.innerText&&y.innerText.replace(/\s+/g,' ').trim()===${N(CHANGED)})).length; if (n2>1) say('One place','the refusal stands '+n2+' times'); } }
    return out; })()`) as Told[];
}

/** The places as they are drawn, for old.txt: a measure, never a verdict. */
export async function places(page: Page, screen: string) {
  const all = await page.evaluate(String.raw`(() => { ${T} return ['window','box-name','box-priority','cap-hint','box-type','typeline','bar-when','bar-sees','hint-sees','box-seconds','hint-seconds','box-offer','box-percent','cap-allowed','cap-conditions','bar-match','fold','cap-more','cap-status','bar-status','btn-save','btn-cancel','btn-delete','refusal'].filter(k=>drawn(by(k))).map(k=>{const q=/^(cap|hint|typeline|refusal)/.test(k)?tr(by(k)):rect(by(k));return k+' '+R(q.left)+','+R(q.top)+' '+R(q.width)+'x'+R(q.height)}).join('; '); })()`);
  write("old.txt", `T289 MEASURE | ${screen} ${widthOf(page)} | ${all}`);
}
export const placeOf = (page: Page, screen: Screen, extra: string[] = []): Place => ({ screen, name: "Rule name", said: CHANGED, typed: "", root: "[data-t289d-window]", saver: page.locator("[data-t289d-btn-save]"),
  common: ["box-name", "box-priority", "box-type", "bar-match", ...extra, "btn-save"].map(k => page.locator(`[data-t289d-${k}]`)) });

async function without<X>(page: Page, what: "old" | "behind", run: () => Promise<X>): Promise<X> {
  await page.evaluate(String.raw`(() => { const s=document.createElement('style'); s.id='t289d-hide'; s.textContent='[data-t289d-${what}],[data-t289d-${what}] *{visibility:hidden!important;transition:none!important}'; document.head.append(s); })()`); await settle(page);
  try { return await run(); } finally { await page.evaluate("document.getElementById('t289d-hide')?.remove()"); await settle(page); }
}
/** The eight rules on one view: the piece's judgement and the rows' measures. OLD is only what goes away with the older place of the conditions or the page behind the window. */
export async function judgeView(page: Page, p: Place, view: View): Promise<Told[]> {
  const all = await measure(page, p, false), key = (f: Finding) => f.rule + "|" + f.says, width = widthOf(page);
  const bare = new Set((await without(page, "old", () => measure(page, p, false))).map(key)), alone = new Set((await without(page, "behind", () => measure(page, p, false))).map(key));
  const long = await page.evaluate(String.raw`(() => { ${T} const o=by('box-offer'), n=by('box-name'); return [n&&n.value, o&&o.selectedOptions&&o.selectedOptions[0]&&o.selectedOptions[0].text].filter(t=>t&&t.length>20).map(t=>t.trim().slice(0,14)); })()`) as string[], left: Finding[] = [];
  for (const f of all) {
    const old = !bare.has(key(f)) ? "S0:OFFER-RULES-CONDITIONS" : !alone.has(key(f)) ? (/LeadGen|17, 24, 39|229, 231, 235/.test(f.says) ? "S0:CMS-TOP-BAR-LOOK" : "S0:OFFER-RULES-LAYOUT") : f.rule === "Words" && /Could not load this funnel/.test(f.says) ? "S0:OFFER-RULES-REFUSALS" : "";
    // The rulings call these right: a long name runs on inside its box (the offer's own is held against its title), the room the hint of Priority makes.
    const right = f.rule === "Phone and computer" && long.some(t => f.says.includes(t)) || /Rule name/.test(f.says) && /Rule type/.test(f.says) && /gap|hole|room|apart|between/i.test(f.says);
    if (old) write("old.txt", `T289 OLD ${f.rule} | ${p.screen} ${width} | ${f.says}, ${old}`);
    else if (right) write("old.txt", `T289 RIGHT by the rulings ${f.rule} | ${p.screen} ${width} | ${f.says}`);
    else left.push(f);
  }
  return [...left as Told[], ...await rowFindings(page, view)];
}

// ---- planted faults
const HARD = "const hard=(e,k,v)=>{const was=e.getAttribute('style');e.style.setProperty('transition','none','important');e.style.setProperty(k,v,'important');undo.push(()=>was===null?e.removeAttribute('style'):e.setAttribute('style',was))};";
export interface Fault { rule: Rule; what: string; put: string; heard?: RegExp; /** the page may show this fault already: a new number counts */ exact?: true }
export const EIGHT: Fault[] = [
  { rule: "Layout", what: "Save rule 24 px to the right", put: "hard(by('btn-save'),'position','relative');hard(by('btn-save'),'left','24px')", heard: /Save rule|behind/ },
  { rule: "One place", what: "a second box Priority", put: "const c=document.createElement('label'),i=document.createElement('input');c.append('Priority',i);by('window').append(c);undo.push(()=>c.remove())", heard: /Priority/ },
  { rule: "Words", what: "a paragraph under the line of Rule type", put: "const c=document.createElement('p');c.textContent='This rule is checked before every auction and it stops the visitor when one of the conditions below matches the answers that were given in the funnel, so please read all of this text with care before you press the button at the end of this window and save it.';by('typeline').after(c);undo.push(()=>c.remove())", heard: /paragraph|This rule is checked|words|rows/ },
  { rule: "Controls", what: "Priority as a slider", put: "const b=by('box-priority'),v=b.value,t=b.getAttribute('type');b.type='range';undo.push(()=>{t===null?b.removeAttribute('type'):b.setAttribute('type',t);b.value=v})", heard: /Priority|range|slid/ },
  { rule: "Look", what: "the red line in magenta", put: "hard(by('refusal'),'color','#ff00ff')", heard: /255, 0, 255|ff00ff/i },
  { rule: "Minimal", what: "Save rule two windows further down", put: "hard(by('btn-save'),'position','relative');hard(by('btn-save'),'top','200vh')", heard: /Save rule|scrolls/ },
  { rule: "Phone and computer", what: "the red line in a column of 60 px", put: "for (const [k,v] of [['display','block'],['flex','none'],['width','60px'],['max-width','60px'],['min-width','0'],['white-space','normal']]) hard(by('refusal'),k,v)", heard: /refusal takes/ },
  { rule: "Clear", what: "the red line says only Not saved", put: "const e=by('refusal'),n=nodes(e),was=n.map(x=>x.data);n.forEach((x,i)=>x.data=i?'':'Not saved');undo.push(()=>n.forEach((x,i)=>x.data=was[i]))", heard: /Not saved/ },
];
export const ROW1: Fault[] = [
  { rule: "Layout", what: "Priority under Rule name", put: "hard(by('box-priority'),'position','relative');hard(by('box-priority'),'top','44px')", heard: /Priority beside Rule name/ },
  { rule: "Look", what: "the picked part of the bar Match pale", put: "for (const e of [by('a-match'),...by('a-match').querySelectorAll('*')]) { hard(e,'background','#EAF0F6'); hard(e,'color','#2A5D93'); }", heard: /shows 0 picked/ },
];
/** In the opened fold More. */
export const ROW1_MORE: Fault[] = [
  { rule: "Layout", what: "the name Status 20 px lower", put: "hard(by('cap-status'),'position','relative');hard(by('cap-status'),'top','20px')", heard: /name Status stands \d+ px under the name More/, exact: true },
  { rule: "Layout", what: "the bar of Status 12 px lower", put: "hard(by('bar-status'),'position','relative');hard(by('bar-status'),'top','12px')", heard: /Save rule starts -?\d+ px under the bar of Status/, exact: true },
];
/** Not cut at 1280 as it stands: there the list is made narrow with the same fault. */
export const ROW2: Fault[] = [
  { rule: "Phone and computer", what: "the title of the cut offer missing", put: "const o=by('box-offer'),t=o.getAttribute('title');hard(o,'width','120px');hard(o,'min-width','0');hard(o,'max-width','120px');o.removeAttribute('title');undo.push(()=>{if(t!==null)o.setAttribute('title',t)})", heard: /its title is/ },
  { rule: "Words", what: "a line under Rule type of a redirect", put: "const b=rect(by('box-type')),c=document.createElement('div');c.textContent='Sends the visitor away.';for (const [k,v] of [['position','fixed'],['left','0'],['top','0'],['margin','0'],['padding','0'],['font-size','9px'],['line-height','9px'],['white-space','nowrap']]) c.style.setProperty(k,v,'important');by('window').append(c);undo.push(()=>c.remove());const q=rect(c);c.style.setProperty('left',(b.left-q.left)+'px','important');c.style.setProperty('top',(b.bottom+1-q.top)+'px','important')", heard: /a line stands under Rule type of a redirect: Sends/ },
  { rule: "Layout", what: "the hint of Seconds 5 px lower", put: "hard(by('hint-seconds'),'position','relative');hard(by('hint-seconds'),'top','5px')", heard: /hint of Seconds stands/, exact: true },
];

/** Each fault put in, heard by the same measures, taken out; what wasn't noticed or stays is a miss. */
export async function plant(page: Page, p: Place, view: View, faults: Fault[], piece = true): Promise<string[]> {
  const missed: string[] = [], width = widthOf(page), look = async () => [...piece ? await measure(page, p, false) : [], ...await rowFindings(page, view)];
  for (const f of faults) try {
    const before = await look();
    let red: Finding | undefined;
    try {
      await page.evaluate(String.raw`(() => { ${T} const undo=window.__t289=[]; ${HARD} ${f.put}; })()`); await settle(page);
      const now = await look(), news = (f.exact ? now.filter(x => !before.some(b => b.says === x.says)) : fresh(now, before)).filter(x => x.rule === f.rule); red = news.find(x => !f.heard || f.heard.test(x.says));
      if (!red) missed.push(`${f.rule} did not notice: ${f.what}${news.length ? "; heard only " + news.map(x => x.says).join(" / ").slice(0, 200) : ""}`);
    } finally { await page.evaluate("(() => { for (const f of (window.__t289||[]).reverse()) f(); window.__t289=[]; })()"); await settle(page); }
    const stays = fresh(await look(), before); if (stays.length) missed.push(`${f.rule}: not taken out again: ${f.what}: ${stays[0]!.says}`);
    if (red) noteBreak(f.rule, `PLANTED on ${p.screen} ${width} (${f.what})`, red.says);
  } catch (error) { missed.push(`${f.rule}: could not be planted: ${f.what}: ${String(error).slice(0, 200)}`); }
  return missed;
}
