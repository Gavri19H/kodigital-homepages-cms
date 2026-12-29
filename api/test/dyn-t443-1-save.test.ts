import { describe } from "vitest";
import { check, scenario, widths, look } from "./helpers/dyn-t443-cases";
import { choice, read, nameBox, opener, saveAt, waitFor, pressSave } from "./helpers/dyn-t303s";
import { atDesk, nap, offer, press, own, type, said, kept, tab, type Desk } from "./helpers/dyn-t312";
import { generate, mapQuestion, mapped, rename, newest } from "./helpers/dyn-t312r";
import { panel, settle, visible } from "./helpers/dyn-t356";
import { API } from "./helpers/t02-nothing-lost";
const N=JSON.stringify;

/** The next request of this kind reaches the server whole and is answered; the page never gets that answer. */
async function loseAnswer(d: Desk, method: "PATCH" | "DELETE") {
  const lost: { ok: boolean; answer: string }[] = []; let left = 1;
  await d.p.route(u => u.pathname === `${API}/offers/${d.w.id}`, async route => {
    const r = route.request(); if (r.method() !== method || !left) return route.fallback();
    left = 0; const { "content-length": _, host: __, ...headers } = r.headers(), body = r.postData();
    await d.w.kit.send(method, `/offers/${d.w.id}`, body ? JSON.parse(body) : undefined, headers)
      .then(a => lost.push({ ok: true, answer: N(a) }), e => lost.push({ ok: false, answer: String((e as Error).message) }));
    return route.abort("internetdisconnected").catch(() => {});
  });
  return lost;
}
async function archive(d: Desk) {
  const menu = d.p.locator(".offer-head .builder-context"), entry = menu.locator(".builder-pop").locator("button, a, [role=menuitem]").filter({ hasText: /^\s*Archive\s*$/, visible: true }).first();
  if (!await entry.isVisible()) await menu.locator("summary").first().click({ timeout: 4000 });
  const from = d.log.length; await entry.click({ timeout: 4000 });
  for (const end = Date.now() + 9000; Date.now() < end && !d.log.slice(from).some(e => e.done);) await nap(50);
  if (!d.log.slice(from).some(e => e.method === "DELETE")) throw new Error("SET-UP: Archive in the menu sends nothing");
}

const READ="Save the reading", VERSION="Save a new version";
for(const width of widths){
  describe(width===390?"piece 6":"piece 7",()=>{
    scenario(15,width,"Refuse the mapping change during Save a new version",r=>atDesk(width,null,async d=>{
      await mapQuestion(d,"zip"); await d.go(); await own(d,"Save"); await rename(d,"zip","postcode");
      const db=d.w.kit.database, before=kept(d.w).count;
      db.exec("CREATE TRIGGER refuse_move BEFORE UPDATE OF offer_payload_field_path ON leadgen_section_answer_maps BEGIN SELECT RAISE(ABORT,'private failure'); END");
      const sent=await press(d,VERSION), words=await said(d);
      await r.try("failed rename",async()=>check(!mapped(d,"zip").length && kept(d.w).count===before &&
        /not (saved|confirmed)/i.test(words.join(" ")) && !/private failure/.test(words.join(" ")),
        "original version, old mapping, plain failure",[sent,words,kept(d.w),mapped(d,"zip")]));
      db.exec("DROP TRIGGER refuse_move");
      await press(d,VERSION);
      check(kept(d.w).count===before+1 && !mapped(d,"postcode").length && newest(d).includes("postcode"),
        "retry stores both once",[kept(d.w),mapped(d,"postcode")]);
    }));
    scenario(17,width,"Build from example, edit before the answer, Save",async r=>{
      for(const late of [false,true]) await r.try(late?"past twenty seconds":"later Save",()=>atDesk(width,null,async d=>{
        const p=d.p;
        if(late) await p.clock.install();
        let release!:()=>void, ready=false;
        const gate=new Promise<void>(resolve=>{release=resolve});
        await p.route("**/payload-schemas/from-example",async route=>{
          const req=route.request(), {host:_, "content-length":__, ...headers}=req.headers();
          const answer=await d.w.kit.send("POST",new URL(req.url()).pathname.slice(API.length),req.postDataJSON(),headers);
          ready=true; await gate;
          await route.fulfill({status:201,json:answer}).catch(()=>{});
        });
        try {
          await generate(d,{zip:"10001",city:"Austin",late_field:"late"},async()=>{});
          check(await waitFor(()=>ready),"server prepared the example",d.log);
          if(late) await p.clock.fastForward(21000);
          await type(d,VERSION,"Newer choice");
          if(!late) await press(d,VERSION);
        } finally { release() }
        await settle(p); await nap(500);
        const label=await (await own(d,VERSION)).inputValue();
        await press(d,VERSION);
        check(label==="Newer choice" && d.w.stored().zip==="Newer choice" && !newest(d).includes("late_field"),
          "newer label on page and in store, stale field absent",[label,d.w.stored(),newest(d).slice(0,220)]);
      }));
    });
    scenario(18,width,"Revert, save each part, leave, reopen",r=>atDesk(width,null,async d=>{
      for(const b of [VERSION,READ] as const) {
        await r.try("restore "+b,async()=>{
          const old=await (await own(d,b)).inputValue();
          await type(d,b,"draft"); await type(d,b,old);
          check(!await d.asks(),"quiet after typing the old value back","leave prompt");
        });
        await r.try(b,async()=>{
          const n=kept(d.w).count;
          await type(d,b,b===READ?"result.new":"Postal");
          check(await d.asks(),"leave prompt for unsaved "+b,"no prompt");
          const sent=await press(d,b);
          const enabled=await saveAt(d.p).isEnabled();
          if(enabled) await press(d,"Save");
          const asks=await d.asks();
          check(sent.includes("version 201") && !enabled && !asks && kept(d.w).count===n+1,
            "one stored version, Save off and no prompt",{sent,enabled,asks,versions:kept(d.w).count-n});
        });
      }
    }));
    scenario(20,width,"Lose Paused, lose stored Archive, Active and Save",()=>atDesk(width,null,async d=>{
      const paused=await loseAnswer(d,"PATCH");
      await choice(d.p,"Paused").click(); await press(d,"Save");
      check(paused[0]?.ok && offer(d.w).status==="paused","Paused stored with answer lost",offer(d.w).status);
      const archived=await loseAnswer(d,"DELETE"); await archive(d); await nap(500);
      check(archived[0]?.ok && offer(d.w).status==="archived","Archive stored with answer lost",offer(d.w).status);
      await d.p.keyboard.press("Escape"); await choice(d.p,"Active").click(); const sent=await press(d,"Save");
      const head=await read(d.p);
      check(offer(d.w).status==="active" && /Active/.test(head.head.join(" ")),"Active stored and displayed",[sent,offer(d.w).status,head.head]);
    }));
  });
  describe(width===390?"piece 8":"piece 9",()=>{
    for(const b of [READ,VERSION] as const) scenario(18,width,b+" failure and retry",async r=>{
      for(const how of ["refused","stored","not","500","other","twice"] as const) await r.try(b+" "+how,()=>atDesk(width,null,async d=>{
        const p=d.p, n=kept(d.w).count;
        const value=b===READ?"result.new":"Postal";
        await type(d,b,value);
        if(how==="refused"||how==="500") await p.route("**/payload-schemas",route=>route.fulfill({status:how==="500"?500:400,json:{error:"private failure"}}),{times:1});
        if(how==="stored"||how==="not") { d.fate.version=how; d.fate.check=true }
        if(how==="other") await d.w.there();
        if(how==="twice"){
          d.fate.hold=400;
          await p.getByRole("button",{name:b,exact:true}).first().dblclick({timeout:3000});
          await waitFor(()=>d.log.some(e=>e.done)); await nap(500);
        } else await press(d,b);
        const now=kept(d.w), words=(await said(d)).join(" ");
        if(how==="other"){
          check(d.w.stored().city==="There" && now.count===n+1 && await (await own(d,b)).inputValue()===value,
            "other window intact and local draft retained",[d.w.stored(),words]); return;
        }
        if(how!=="twice"){
          const line=how==="refused"?"Not saved. Try again.":"Save not confirmed. Try again.";
          await r.try(how+" feedback",async()=>check(words.includes(line)&&!words.includes("private failure")&&await (await own(d,b)).inputValue()===value,
            line+" with draft intact",words));
          d.fate.check=false; await press(d,b);
        }
        const final=kept(d.w);
        check(final.count===n+1 && (b===READ?final.reading:d.w.stored().zip)===value,"one new version with draft",final);
        await d.go();
        check(await (await own(d,b)).inputValue()===value,"saved value after reload",await (await own(d,b)).inputValue());
      }));
    });
  });
}
