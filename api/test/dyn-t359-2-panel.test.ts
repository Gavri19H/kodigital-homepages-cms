import { describe, expect } from "vitest";
import { API, seen } from "./helpers/t39-stage";
import { answer, byName, check, dot, edit, host, line, part, question, ready, reload, rows, same, save, settle, stored, textBox, values, visible } from "./helpers/dyn-t359-b";

for (const width of [390,1280]) describe(width+"px",()=>{
  const row=rows(true,width);
  row(5,"visitor until Save for all",async t=>{
    const {s,p}=t;const visitor=await s.open(width,width===390?844:900);
    const read=async()=>{
      const res=await visitor.goto(host);
      check(res?.ok(),"visitor GET",[res?.status(),visitor.url(),(await visitor.locator("body").innerText()).slice(0,200)]);
      await line(visitor,"Water").first().waitFor();
      return res!.body();
    };
    const first=await read();await edit(p,"River");await save(p).click();
    const popup=question(p);await line(p,"Save for all").waitFor();
    for(const label of ["Cancel","Edit a copy","Save for all"])await byName(popup,label);
    const again=await read();
    const i=first.findIndex((b,j)=>again[j]!==b);
    check(first.equals(again),"visitor bytes before Save for all",[first.length,again.length,i,first.toString().slice(i,i+90),again.toString().slice(i,i+90)]);
    await (await byName(popup,"Cancel")).click();same(t.a.asked.length,0,"cancelled");
    await values(p,"Lake 1","River");await answer(p,t.mine);await reload(t,"Lake 1","River");
    return "Identical visitor bytes before confirmation, Cancel kept River, all saved";
  });
  row(6,"edit a copy",async t=>{
    const {s,p}=t;await edit(p,"River");await save(p).click();await line(p,"Save for all").waitFor();
    await (await byName(question(p),"Edit a copy")).click();
    await line(p,"Lake · A").click();
    await expect.poll(()=>p.sent.filter(x=>!x.path.includes("preview")&&!x.path.includes("/plan")&&!x.path.includes("/check-save")).length,{timeout:15000}).toBeGreaterThan(0);
    console.log("copy",p.sent.map(x=>[x.path,x.status]));
    await p.waitForURL(u=>u.pathname.includes("/sections/")&&!u.pathname.includes(t.id));
    await visible(p,ready).first().waitFor();await part(p);
    const id=new URL(p.url()).pathname.split("/sections/")[1]!.split("/")[0]!;
    same(stored(t),["Lake 1","Water"],"live original");same(t.a.asked.length,0,"no live update");
    const copy={...t,id}; const [title,text]=stored(copy);
    same(await textBox(p).inputValue(),"River","draft in copy");
    if(text!=="River") {
      same(await dot(p,true),"","copy has draft");
      await answer(p,(method,path)=>method==="PATCH"&&path===API+"/sections/"+id);
    }
    await reload(copy,title,"River");same(stored(t),["Lake 1","Water"],"live original after reload");
    return "Copy kept River, original still Water after reload";
  });
});
