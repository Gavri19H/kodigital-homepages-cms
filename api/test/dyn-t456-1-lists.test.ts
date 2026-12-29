import { describe, expect, it } from "vitest";
import { judge, picture } from "./helpers/cms-design";
import { settle } from "./helpers/dyn-t308-pieces";
import {
  list, type Trial, auctionWords, checklists, usage, empty, calendar, actions, refuse,
  createOffer, filters, design, screens, visit, plant, compare, designRules,
  pendingArchive, pendingMenu, duplicateRecovery, activeSite, removeFilter, showAll
} from "./helpers/dyn-t456-a";

const short = (words:string[]) => words.length > 0 && words.every(x=>x.trim() && x.trim().split(/\s+/).length <= 3);
const N = JSON.stringify;
const timeout = 120_000;
for (const width of [390,1280]) describe(width+"px",()=>{
  function row(n:number, what:string, key:Parameters<typeof list>[1], run:(t:Trial)=>Promise<void>) {
    for (const longest of [false,true]) it(`T456.1-${n}${longest?"-longest":""} ${what} ${width}px`,async()=>{
      const bad:string[]=[];
      await list(width,key,longest,async(w,db)=>{
        await run({w,p:w.p,db,width,longest,bad});
      });
      expect(bad,N(bad)).toEqual([]);
    },timeout);
  }

  row(1,"auction type on cards and filter","auction",async t=>{
    const {options,labels,cell}=await auctionWords(t);
    const errors=()=>labels.length && new Set(labels).size===2 && options.length===2 &&
      options.every(word=>labels.includes(word)) && labels.every(word=>options.includes(word)) ? [] : [N({options,labels})];
    t.bad.push(...errors());
    await plant(t,"1","change a card's spelling",errors,labels,cell);
  });

  row(2,"same short checks and section usage","offers",async t=>{
    const sets=await checklists(t);
    for (const [meaning,words] of Object.entries(sets)) {
      const errors=()=>words.length===4 && short(words) && new Set(words).size===1 &&
        (meaning!=="no_active_schema" || words.every(word=>word==="No active fields")) ? [] : [meaning+" "+N(words)];
      t.bad.push(...errors());
      await plant(t,"2","different wording for "+meaning,errors,words,t.p.locator("[data-offer-warning]").first());
    }
    if(!Object.keys(sets).length)t.bad.push("no shared checks");
    const {sections,library,reset,choice}=await usage(t);
    const errors=()=>sections.length>=3 && sections[0]==="Any usage" && sections.includes("In live funnels") &&
      short(sections) && short(library) && N(sections)===N(library) && reset===sections[0]
      ? [] : ["usage "+N({sections,library,reset})];
    t.bad.push(...errors());
    await plant(t,"2","change one usage choice",errors,library,choice);
  });

  // Give each offer just one reason. A combined list could hide a duplicate
  // label, or assign the right labels to the wrong reasons.
  row(2,"CHECK-WORDS no field list and missing fields read differently","offers",async t=>{
    const none=(await checklists(t,["no_active_schema"])).no_active_schema!;
    const missing=(await checklists(t,["schema_validation_errors"])).schema_validation_errors!;
    const errors=(a:string[],b:string[])=>[a,b].every(group=>group.length===4 && short(group) && new Set(group).size===1)
      && a.every(word=>word==="No active fields") && a[0]!.toLowerCase()!==b[0]!.toLowerCase() ? [] : [N({noList:a,missingFields:b})];
    compare(t,"2",errors(none,missing),errors(none,none),"give both field checks the same short label everywhere");
    compare(t,"2",[],errors(none.map(()=>"Missing fields"),missing),"use the old short label on all four screens");
  });

  row(3,"no matches for search and filters","funnels",async t=>{
    for (const [state,message,broken] of await empty(t)) {
      const errors=(text:string)=> /no |nothing|couldn.t find|0 funnels/i.test(text) &&
        /match|filter|search|criteria|fit|found|results/i.test(text) && !/get started|yet|create a funnel/i.test(text)
        ? [] : [state+" "+N(text)];
      compare(t,"3",errors(message),errors(broken),"onboarding after "+state);
    }
  });

  row(4,"dates, short menu and refusals","funnels",async t=>{
    const dates=await calendar(t);
    await picture(t.p,"t456-dates");
    for(const f of await judge(t.p,dates))t.bad.push(f.rule+" "+f.says);
    for(const op of ["Duplicate","Independent","Archive","Reactivate"] as const){
      const {entries,target}=await actions(t,op);
      const errors=()=>short(entries) ? [] : ["menu "+N(entries)];
      t.bad.push(...errors());
      await plant(t,"4","a five word action",errors,entries,target);
      const result=await refuse(t,op,target);
      const check=(r:typeof result)=> /not|refus|fail|try|can.t|couldn.t|unable|didn.t|error|blocked/i.test(r.line)
        && !r.leak && r.focus && !r.dialogs.length && r.requests===1
        ? [] : [op+" "+N(r)];
      compare(t,"4",check(result),check({...result,dialogs:["error"]}),"browser alert on "+op);
    }
  });

  row(5,"New offer opens below its button","offers",async t=>{
    const {bottom,top,cut,menu}=await createOffer(t);
    const errors=(y:number)=>y>=bottom-1 && !cut ? [] : [N({top:y,bottom,cut})];
    const old=await menu.getAttribute("style");
    await menu.evaluate((e:any)=>{
      e.style.setProperty("transition","none","important");
      e.style.setProperty("position","fixed","important");
      e.style.setProperty("top","0","important");
    });
    await settle(t.p);
    const fault=(await menu.boundingBox())!;
    await menu.evaluate((e:any,style)=>style===null?e.removeAttribute("style"):e.setAttribute("style",style),old);
    compare(t,"5",errors(top),errors(fault.y),"menu covers its button");
  });

  row(6,"filter rows, Show, Status and links","offers",async t=>{
    for (const result of await filters(t)) {
      const {groups,rows,archived,kind,links}=result;
      const check=(count:number)=>{
        const bad:string[]=[];
        if(groups.length!==6 || groups.some(g=>g.list!==(g.own || width===390) || !g.full))bad.push("filters "+N(groups));
        if(!count || count>(width===390?3:2))bad.push(count+" rows");
        if(archived!==Number(kind))bad.push("Archived in Status "+N({kind,archived}));
        if(!links.length || links.some(l=>l.lost.length))bad.push("links "+N(links.filter(l=>l.lost.length)));
        return bad;
      };
      compare(t,"6",check(rows),check(7),"filters in seven rows");
    }
  });

  for(const op of ["Duplicate","Independent","Archive","Reactivate"] as const)
    row(4,`FUNNEL-LIST-WINDOWS ${op} twice while held returns focus to ⋯`,"funnels",t=>pendingMenu(t,op));
  for(const way of ["lost","empty","broken"] as const)
    row(4,`FUNNEL-LIST-WINDOWS Duplicate stored with ${way} answer, retry shows one copy`,"funnels",t=>duplicateRecovery(t,way));
  for(const scenario of ["source renamed","copy renamed","another person copied","nothing stored"] as const)
    row(4,`FUNNEL-LIST-WINDOWS Duplicate lost answer, ${scenario}, press again`,"funnels",t=>duplicateRecovery(t,"lost",scenario));
  row(4,"FUNNEL-LIST-WINDOWS Archive refused for a site that is on","funnels",activeSite);

  for (const [what,key,run] of [
    ["4 Archive twice while pending, recover without an answer","funnels",pendingArchive],
    ["6 remove one filter and keep the other and the search","offers",removeFilter],
    ["6 return from Archived status to All offers","offers",showAll],
  ] as const) it(`T456.1-${what} ${width}px`,async()=>{
    const bad:string[]=[];
    await list(width,key,true,async(w,db)=>run({w,p:w.p,db,width,longest:true,bad}));
    expect(bad,N(bad)).toEqual([]);
  },timeout);

  for(const screen of screens) it(`Design ${designRules(screen)} ${screen} ${width}px`,async()=>{
    const bad:string[]=[];
    await list(width,visit(screen),true,async(w,db)=>{
      const t={w,p:w.p,db,width,longest:true,bad};
      await design(t,screen);
    });
    expect(bad,N(bad)).toEqual([]);
  },timeout);
});
