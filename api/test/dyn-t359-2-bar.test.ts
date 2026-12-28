import { describe } from "vitest";
import { answer, byName, check, dot, edit, ready, reload, rows, same, settle, visible } from "./helpers/dyn-t359-b";

for (const width of [390,1280]) describe(width+"px",()=>{
  const row=rows(false,width);
  row(6,"duplicate part",async t=>{
    const {p,s}=t;await edit(p,"River");
    const head=visible(p,'[data-outline-qid="t_words1"] > [data-outline-row]');
    await head.filter({hasText:"River"}).waitFor();
    await head.hover();await visible(head.locator(".."),"button,summary").filter({hasText:"⋯"}).first().click();
    await settle(p);await (await byName(p,"Duplicate")).click();await settle(p);
    const draft=await visible(p,"[data-outline-qid] > [data-outline-row]").allInnerTexts();
    await answer(p,t.mine);
    const texts=()=>s.stored(t.id).filter(v=>v.type==="TextBlock");
    const roleOf=(id:string)=>id==="t_words1"?"original":"copy";
    const read=()=>texts().map(v=>({role:roleOf(v.question_id),text:v.props.text}));
    const before=read();await p.reload();await visible(p,ready).first().waitFor();await settle(p);
    same(await dot(p,false),"","after reload");
    const layers=await Promise.all(texts().map(async v=>{
      const row=visible(p,'[data-outline-qid="'+v.question_id+'"] > [data-outline-row]');
      return {role:roleOf(v.question_id),labels:await row.allInnerTexts()};
    }));
    const seen={before,after:read(),layers,draft};
    for(const role of ["original","copy"]){
      for(const values of [seen.before,seen.after]){
        const parts=values.filter(v=>v.role===role);
        check(parts.length===1&&parts[0]!.text==="River",role+" must keep River",seen);
      }
      const labels=layers.filter(v=>v.role===role).flatMap(v=>v.labels);
      check(labels.length===1&&/\bRiver\b/.test(labels[0]!),role+" in Layers",seen);
    }
    return "Original River and copy River stored and reloaded in Layers";
  });
  row(6,"A/B version",async t=>{
    const {q,p,s}=t;
    await edit(p,"River");await answer(p,t.mine);await reload(t,"Lake 1","River");
    const test=await s.send("POST","/funnels/"+q.funnel+"/experiments",{});
    await s.send("POST","/experiments/"+test.public_id+"/start",{});
    await s.send("POST","/variants/"+q.variant+"/fork",{});
    const arms=()=>s.db.prepare(`SELECT v.variant_label AS arm, section.public_id AS id, section.content_json AS content
      FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id=f.id
      JOIN leadgen_funnel_variant_sections slot ON slot.variant_id=v.id
      JOIN leadgen_sections section ON section.id=slot.section_id
      WHERE f.public_id=? ORDER BY v.variant_label`).all(q.funnel)
      .map((r:{arm:string;id:string;content:string})=>[r.arm,r.id,JSON.parse(r.content).components[0].props.text]);
    same(arms(),[["A",t.id,"River"],["B",t.id,"River"]],"fork kept the saved part");
    await edit(p,"Sun");await answer(p,t.mine);
    await reload(t,"Lake 1","Sun");
    same(arms(),[["A",t.id,"Sun"],["B",t.id,"Sun"]],"A/B after save and reload");
    return "A and B inherited River and kept Sun through reload";
  });
});
