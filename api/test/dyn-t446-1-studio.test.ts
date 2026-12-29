import {describe,it,beforeAll,afterAll} from "vitest";
import {above,inside,js,only,openMenu,rows,startWorld,unfoldRow,word,W38,WALK,type World} from "./helpers/dyn-t119-menu";
import {judge,twice} from "./helpers/cms-design";
import {removeLeftover} from "./helpers/dyn-t446-remove";
import {title,verify,short} from "./helpers/dyn-t446-rows";
import {LANDER} from "./helpers/dyn-t272-kinds";

const measure=async(w:World)=>{
  await js(w.page,'T119.menu().setAttribute("data-t446-menu","")');
  return (await judge(w.page,{root:"[data-t446-menu]",menu:true})).map(f=>f.rule+" "+f.says);
};
for(const width of [390,1280]){
  describe("piece 3",()=>{
    let w:World;
    beforeAll(async()=>{w=await startWorld(width);await w.open(W38);await openMenu(w);},90000);
    afterAll(()=>w?.close());
    it(title(3,width),async()=>{
      const fold=(await rows(w)).find(r=>r.kind==="fold"&&r.name===WALK);
      await unfoldRow(w,"fold",WALK);
      const list=inside(await rows(w),WALK).filter(r=>r.kind==="line"||r.kind==="group");
      const lines=list.map(r=>r.words);
      const bad=lines.filter(s=>!/^(Walk \d+[^:]*|Screen \d+):/i.test(s)).slice(0,3);
      if(!lines.length||fold?.n!==lines.length)bad.push("count "+fold?.n+" for "+lines.length+" lines");
      bad.push(...twice(lines).slice(0,3).map(f=>f.says));
      verify("Checks → "+WALK+" expected unique lines starting with screen and matching count",bad);
    },45000);
    it(title(4,width),async()=>{
      const size=()=>js<number>(w.page,"Math.round(T119.menu().getBoundingClientRect().width)");
      const check=await size(),bad:string[]=[];
      for(const tab of ["Mapping","Design"]){
        await word(w,tab);
        const faults=await measure(w);
        if(await size()!==check)faults.push("width differs from Check "+check);
        faults.push(...await js<string[]>(w.page,`(()=>{
          const root=T119.menu(), faults=[];
          for(const e of T119.q("*",root)){
            const c=getComputedStyle(e), t=T119.own(e);
            if(/Advanced: raw field paths/i.test(t)||t&&c.textTransform==="uppercase")faults.push(t);
            if(e.matches("input:not([type=checkbox],[type=radio],[type=hidden]),select,textarea")&&c.backgroundColor!=="rgb(255, 255, 255)")faults.push("box "+c.backgroundColor);
            if(e.matches(".form-help")&&!/^rgb\\((?:[0-9]+), (?:[0-9]+), (?:[0-9]+)\\)$/.test(c.color))faults.push(t+" "+c.color);
            if(/No payload/i.test(t)&&/rgb\\(2[4-5]\\d, [01]/.test(c.backgroundColor))faults.push(t+" red");
          }
          const notes=T119.q(".form-help",root);
          if(notes.length>1)faults.push(notes.length+" notes");
          for(const e of notes){const a=getComputedStyle(e).color.match(/\\d+/g).map(Number);if(Math.max(...a)-Math.min(...a)>45)faults.push("note "+a);}
          return faults;
        })()`));
        if(faults.length)bad.push(tab+" "+faults.slice(0,6).join(", "));
      }
      verify("Checks → Mapping and Design expected Check width, labels above white boxes, one grey note",bad);
    },45000);
  });
  describe("piece 4",()=>{
    it(title(17,width),()=>removeLeftover(width),45000);
    it(title(18,width),async()=>{
      const w=await startWorld(width,{clean:true});
      try{
        const id=w.bay!.one;
        const samples=[
          ["lander_closed","“Bay” (variant A): “Enable opening lander” is on, but visitors never see the lander. Also turn on “Show lander as a pop-up on dynamic pages” in Funnel settings.",LANDER],
          ["overlap","Bay — 'One' is stored twice, on the shared page and the first page of this version.","One stands on the shared page and on page 2."],
          ["accent","Accent #369FFF is too pale for the winner card: its button text would be hard to read for most visitors.","Accent #369FFF is too pale for the winner card."],
          ["checkout_not_connected","Checkout offer has no payment keys (Club): visitors the split sends to it cannot pay.","Club"],
          ["checkout_not_connected","Checkout offer has no payment keys (Basic): visitors the split sends to it cannot pay.","Basic"]
        ] as const;
        w.change=only({funnel:samples.map(([rule,message],i)=>({rule,message,key:rule+"."+id+"."+i,section:id,level:"warning",
          path:rule==="accent"?"theme.palette.accent":rule==="overlap"?"activation.section_overlap."+id:"activation.check."+rule+"."+id+"."+i}))});
        await w.open("One");await openMenu(w);
        const lines=above(await rows(w)).map(r=>r.words);
        const bad=samples.filter(([, ,want])=>!lines.some(s=>short(s)&&s.includes(want))).map(x=>x[2]);
        verify("Checks saw "+JSON.stringify(lines)+" expected short Launch wording",bad);
      }finally{await w.close();}
    },90000);
    it(title(20,width),async()=>{
      const w=await startWorld(width,{clean:true});
      try{
        const id=w.bay!.one, db=w.s.db;
        const add=(type:string)=>db.prepare("UPDATE leadgen_sections SET content_json=json_insert(content_json,'$.components[#]',json(?)) WHERE public_id=?")
          .run(JSON.stringify({type,question_id:"part_"+type,props:{}}),id);
        add("Table");add("UnlistedProbe");
        await w.open("One");await openMenu(w);
        const lines=(await rows(w)).map(r=>r.words);
        verify("Checks with Table and an unknown stored part, expected one plain unknown-part warning",
          !lines.some(s=>/UnlistedProbe|unknown.*Table|Table.*unknown/i.test(s))&&lines.filter(s=>/unknown|unsupported|not supported|not recogni|unavailable part/i.test(s)&&short(s)).length===1?[]:lines.concat("expected one warning"));
      }finally{await w.close();}
    },90000);
  });
}
