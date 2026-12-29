import { afterAll, beforeAll, describe, it } from "vitest";
import { inFunnelMenu } from "./helpers/t133-funnel-menu";
import { board, col, design, longScreen, report, settle, template, theme, thing, visit, visible, type Visit } from "./helpers/dyn-t449-board";

describe("piece 3", () => {
  for(const width of [390,1280]) describe("Screens "+width,()=>{
    let v: Visit;
    beforeAll(async()=>{ v=await visit(width); },120_000);
    afterAll(async()=>{ await v?.close(); });
    const row=(key:string, action:string, test:(v:Visit, errors:string[])=>Promise<void>)=>
      it(key+" "+width,()=>report(action,async errors=>{
        await v.p.keyboard.press("Escape");
        await settle(v.p);
        await test(v, errors);
      }),120_000);

    row("T449.2-5 S0:BOARD-ROW-UNDER","Open East ⋯, expected one editor, preview and A/B action within reach",async({p},errors)=>{
      const outside=await visible(p,board+' :is(button,a,[role=button],[role=menuitem])').allInnerTexts();
      await inFunnelMenu(col(p,"East"),async menu=>{
        const items=await visible(menu,"[role=menuitem]").allInnerTexts();
        for(const re of [/^Open in the editor$/i,/^Preview$/i,/^A\/B( tests)?$/i]){
          const found=[...outside,...items].map(s=>s.replace(/[▶↗]/g,"").trim()).filter(t=>re.test(t));
          if(found.length!==1) errors.push(re+" × "+found.length);
        }
        errors.push(...await design(p,'[data-board-menu="funnel"]',"funnel-menu"));
      });
      for(const node of await visible(p,board+" :is(button,a,[role=button])").filter({hasText:/Open in the editor|^Preview$|^A\/B tests$/i}).all()){
        await node.scrollIntoViewIfNeeded();
        if(!await node.evaluate((e:any)=>{const b=e.getBoundingClientRect(),d=e.ownerDocument;
          return [b.left+3,b.right-3].every(x=>[b.top+3,b.bottom-3].every(y=>e.contains(d.elementFromPoint(x,y))));}))
          errors.push("clipped "+await node.innerText());
      }
    });
    row("T449.2-6 S0:BOARD-CARDS-END","Open seven rules, expected level card bottoms in each row",async({p},errors)=>{
      const cards=visible(p,".lg-col-shared,.lg-col-funnel,.lg-board-right");
      const boxes=await cards.evaluateAll((els:any[])=>els.map(e=>{const b=e.getBoundingClientRect();return [b.top,b.bottom] as const;}));
      const count=await visible(p,"[data-qr-card]").count();
      if(count!==7||boxes.length!==4) errors.push(count+" rules, "+boxes.length+" cards, expected 7 and 4");
      if(width===1280&&new Set(boxes.map(b=>Math.round(b[0]))).size!==1)errors.push("different rows "+JSON.stringify(boxes));
      for(const [top,end] of boxes) if(boxes.some(b=>Math.abs(top-b[0])<=1&&Math.abs(end-b[1])>1))errors.push("edges "+JSON.stringify(boxes));
      errors.push(...await design(p,".lg-board-shell","seven",false,".lg-col-body,[data-qr-name],[data-qr-cond-summ],[data-qr-act-summ],[data-funnel-name]"));
    });
    row("T449.2-7 S0:LIBRARY-HEADING","Press Sections, expected Routing rules heading style",async({p},errors)=>{
      const toggle=visible(p,"[data-toggle-library]");
      await toggle.click();
      try {
        const style=(selector:string)=>visible(p,selector).first().evaluate((e:any)=>{
          const s=e.ownerDocument.defaultView.getComputedStyle(e);
          return [s.fontFamily,s.fontWeight,s.fontSize,s.lineHeight,s.textTransform,s.letterSpacing,s.color].join("/");
        });
        const want=await style(".lg-qr-title"), actual=await style(".lg-lib-title");
        if(actual!==want)errors.push(actual+" expected "+want);
        errors.push(...await design(p,"#lg-screen-library","library",false,"[data-lib-card]"));
      } finally { await toggle.click(); }
    });
    row("T449.2-8 S0:BOARD-CHIP-LONG-NAME","Open West ⋯, expected both full titles and one ellipsized line each",async({p},errors)=>{
      await inFunnelMenu(col(p,"West"),async menu=>{
        const chips=await visible(menu,".lg-menu-name").evaluateAll((els:any[])=>els.map(e=>{
          const s=e.ownerDocument.defaultView.getComputedStyle(e), r=e.getBoundingClientRect(), b=e.parentElement.getBoundingClientRect();
          return {name:e.innerText.trim(),title:e.title,ok:r.height<=parseFloat(s.lineHeight)+1&&r.left>=b.left&&r.right<=b.right+1&&s.textOverflow==="ellipsis"&&s.overflowX==="hidden"&&e.scrollWidth>e.clientWidth};
        }));
        if(chips.length!==2||[theme,template].some((name,i)=>chips[i]?.name!==name||chips[i]?.title!==name||!chips[i]?.ok)) errors.push(JSON.stringify(chips));
        errors.push(...await design(p,'[data-board-menu="funnel"]',"long-pickers"));
      });
    });
    row("T449.2-11 S0:BOARD-PAGE-LABEL-TOUCHES","Read Page 1 beside Page 2, expected equal inset and room",async({p},errors)=>{
      const room=(selector:string)=>visible(p,selector+" .lg-page-num").first().evaluate((e:any)=>{
        const r=e.ownerDocument.createRange();r.selectNodeContents(e);
        const b=e.getBoundingClientRect(),t=r.getBoundingClientRect(),s=e.ownerDocument.defaultView.getComputedStyle(e);
        return {left:t.left-b.left,right:b.right-t.right,pad:s.padding,paint:s.borderWidth!=="0px"||s.backgroundColor!=="rgba(0, 0, 0, 0)"};
      });
      const a=await room("[data-shared-page-card]"),b=await room("[data-funnel-col]");
      if(a.pad!==b.pad||a.paint!==b.paint||a.left< b.left-1||a.right<b.right-1||Math.min(a.left,a.right)<(a.paint?3:-1))errors.push(JSON.stringify({shared:a,funnel:b}));
    });
    row("T449.2-10 S0:BOARD-NAME-JUMP","Point at and focus long screen, expected full name and stable row and following control",async({p},errors)=>{
      const {spot,chip}=thing(p,"own",longScreen), after=visible(col(p,"East"),"[data-add-page]").first();
      await spot.scrollIntoViewIfNeeded();
      await p.mouse.move(0,0);
      await settle(p);
      const positions=async()=>[(await chip.boundingBox())!.height,(await after.boundingBox())!.y-(await chip.boundingBox())!.y];
      const start=await positions();
      for(const how of ["point","focus"]){
        if(how==="point"){if(width===390)await spot.tap();else await spot.hover();}
        else await chip.getByRole("button",{name:"Section options"}).focus();
        await settle(p);
        const now=await positions();
        if(now.some((n,i)=>Math.abs(n-start[i]!)>1))errors.push(how+" "+start+" → "+now);
        if(await spot.getAttribute("title")!==longScreen&&!await visible(p,'[role=tooltip]').filter({hasText:longScreen}).count()&&
          !await spot.evaluate((e:any)=>e.scrollWidth<=e.clientWidth&&e.scrollHeight<=e.clientHeight))errors.push("truncated "+how);
      }
    });
    row("T449.2-9 S0:RULE-WINDOW-SMALL-LOOKS","Edit rule, expected 9px cards, approved labels and one line above Cancel",async({p},errors)=>{
      const card=visible(p,"[data-qr-card]").first();
      const radius=await card.evaluate((e:any)=>e.ownerDocument.defaultView.getComputedStyle(e).borderRadius);
      if(radius!=="9px")errors.push("corner "+radius);
      const size=await card.locator("[data-qr-status]").evaluate((e:any)=>e.ownerDocument.defaultView.getComputedStyle(e).fontSize);
      if(!["10.5px","11.5px"].includes(size))errors.push("status "+size);
      await card.locator("[data-qr-open]").click();
      await card.locator("[data-qr-edit]").click();
      await visible(p,"#lg-qr-modal").waitFor();
      const lines=await visible(p,"[data-qr-sentence]").evaluate((e:any)=>{
        const r=e.ownerDocument.createRange();r.selectNodeContents(e);return new Set([...r.getClientRects()].map(x=>x.top)).size;
      });
      if(lines!==1)errors.push(lines+" lines");
      errors.push(...await design(p,"#lg-qr-modal","rule"));
    });
  });
});
