import { describe, it } from "vitest";
import { inflateSync } from "node:zlib";
import { openStage, put, visit, skin, table } from "./helpers/dyn-t317-table";
import { THREE, coloured, solid, strength, textColour } from "./helpers/dyn-t317-rows";
import { check, title, widths } from "./helpers/dyn-t430-cases";
import { lookCss, LOOK_ROLES, lookKeyOffered, type RoleDef } from "../src/public/leadgen/look";
import { THEME_FONT_IDS, THEME_FONT_STACKS } from "../src/public/leadgen/designs/theme";
import { picture } from "./helpers/cms-design";
import { settle } from "./helpers/dyn-t304-pieces";

const card={type:"CardPanel",props:{}};
const options={seedOffers:false,usVisitor:true,runtimeAssets:true,ordinaryBrowser:true};
type Stage=Awaited<ReturnType<typeof openStage>>;
const sample={start:card,words:THREE};
async function fixture(s:Stage) {
  const placed=await put(s,sample);
  const before=s.db.prepare("SELECT public_id,theme_json FROM leadgen_funnels ORDER BY id DESC LIMIT 1").get() as {public_id:string;theme_json:string};
  const theme=JSON.parse(before.theme_json||"{}")??{};
  const set=(extra:object)=>s.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?")
    .run(JSON.stringify({...theme,...extra}),before.public_id);
  return {...placed,set};
}
const first = (png: Buffer) => { const parts: Buffer[] = []; for (let i = 8; i < png.length;) { const n = png.readUInt32BE(i); if (png.toString("latin1", i + 4, i + 8) === "IDAT") parts.push(png.subarray(i + 8, i + 8 + n)); i += n + 12; } return [...inflateSync(Buffer.concat(parts)).subarray(1, 4)]; };

for(const width of widths){
  describe("piece 13",()=>{
    it(title(13,width),async()=>{
      const s=await openStage(options);
      try{
        const f=await fixture(s);
        const read=async()=>{
          const snapshot=await visit(s,f.slug,sample,width);
          check("Open Card",snapshot.missing,"visible Card children",!snapshot.missing);
          const {radius,border,pad,bg,shadow}=skin(snapshot);
          return {radius,border,pad,bg,shadow};
        };
        const old=await read();
        f.set({card_defaults:{radius_px:21,padding_px:23,border_width_px:5,border_role:"accent",background_role:"accent"}});
        const next=await read();
        const p=await s.open(width,width===390?844:900);
        await p.goto("https://one.test/lg/"+f.slug);
        await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
        await settle(p); await picture(p,"T430-card-"+width);
        f.set({});
        const after=await read();
        check("Remove Card default",after,JSON.stringify(old),JSON.stringify(after)===JSON.stringify(old));
        check("Set funnel Card defaults",next,"21px corners, 23px padding, 5px border and changed fill",
          next.radius==="21px" && next.pad==="23px" && next.border.every(n=>n===5) && next.bg!==old.bg);
      }finally{await s.close();}
    },115000);
    it(title(18,width),async()=>{
      const s=await openStage(options);
      try{
        const f=await fixture(s);
        f.set({card_defaults:{radius_px:21,padding_px:23,margin_px:17,border_width_px:5,shadow:"none"}});
        const p=await s.open(width,width===390?844:900);
        await p.goto("https://one.test/lg/"+f.slug);
        await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
        const seen=await p.locator(".lg-question-card:visible").first().evaluate(el=>{
          const c=(el as any).ownerDocument.defaultView.getComputedStyle(el);
          return [c.borderRadius,c.paddingTop,c.marginTop,c.borderTopWidth,c.boxShadow];
        });
        check("Open question with Card defaults",seen,"question card owns radius, padding, margin, border, shadow",
          seen.join()==="21px,23px,17px,5px,none");
      }finally{await s.close();}
    },115000);
  });
  for(const [piece,setting] of [[14,"Strength"],[15,"Text colour"]] as const)
    describe("piece "+piece,()=>{
      it(title(14,width)+" "+setting,async()=>{
        const r=setting==="Strength"?strength("Card",await coloured(card)):textColour("Card",await solid(card));
        const errors=await table([{...r,widths:[width],store:[...r.store,"look"]}]);
        check("Set Card "+setting,errors,"same canvas, saved and visitor colours",!errors.length);
      },220000);
    });

  describe("piece 16",()=>{
    it(title(17,width),async()=>{
      const s=await openStage(options);
      try{
        const p=await s.open(width,width===390?844:900);
        const offered=LOOK_ROLES.filter(r=>lookKeyOffered(r,"box.overlay.colour"));
        const css=(direction:string)=>offered.map((role,i)=>{
          const roles=[{id:role,label:role,owner:"S5",elements:[{part:"page",selector:".tile"}]}] as unknown as RoleDef[];
          return lookCss(".sample"+i,{[role]:{"box.overlay.colour":"#ff0000","box.overlay.direction":direction}},
            {desktopMin:"760px",mobileMax:"490px"},{roles});
        }).join("\n");
        // N4's role selector fixture and T355's PNG pixel reader. Read a pair of
        // pixels per unique emitted rule so a large role list stays bounded.
        const seen=new Map<string,number[]>(), upward=new Map<string,number>();
        const bad:string[]=[];
        await p.setContent('<style>body{margin:0}.tile{width:100px;height:100px;background:white;position:relative}</style><style id="sheet"></style><div id="host"><div class="tile"></div></div>');
        for(const dir of ["top","bottom"]){
          const rules=css(dir).split("\n");
          for(const [i,role] of offered.entries()){
            const rule=rules.filter(x=>x.includes(".sample"+i+" ")).join("\n").replaceAll(".sample"+i+" ",".probe ");
            let pixels=seen.get(rule);
            if(!pixels){
              await p.evaluate('document.querySelector("#host").className="probe";document.querySelector("#sheet").textContent='+JSON.stringify(rule));
              pixels=[];
              for(const y of [3,96]) pixels.push(first(await p.screenshot({clip:{x:50,y,width:1,height:1}}))[1]!);
              seen.set(rule,pixels);
            }
            const delta=pixels[0]!-pixels[1]!;
            if(dir==="top") upward.set(role,delta);
            if(Math.abs(delta)<100 || dir==="bottom" && delta*upward.get(role)!>=0) bad.push(role+" "+dir+" "+pixels);
          }
        }
        check("Paint red overlay upwards and downwards",bad,"opposite fades on all offered roles",
          offered.length && !bad.length && [...seen.values()].some(v=>v[0]!>v[1]!) && [...seen.values()].some(v=>v[0]!<v[1]!));
      }finally{await s.close();}
    },115000);
  });
  describe("piece 17",()=>{
    for(const n of [1,12] as const) it(title(n,width),async()=>{
      const s=await openStage(options);
      try{
        const f=await fixture(s);
        const ids=THEME_FONT_IDS.filter(id=>n===1?/poppins/i.test(id):/^vollkorn$/i.test(id));
        check("Select theme font",ids,n===1?"two Poppins versions":"Vollkorn",ids.length>=(n===1?2:1));
        const p=await s.open(width,width===390?844:900);
        const files:string[][]=[];
        for(const id of ids){
          f.set({typography:{display:id,body:id}});
          const family=THEME_FONT_STACKS[id].split(",")[0]!.replace(/['"]/g,"");
          await p.goto("https://one.test/lg/"+f.slug);
          await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
          const visitor=await p.getByText(THREE[0]!,{exact:true}).first().evaluate(async el=>{
            const d=(el as any).ownerDocument;await d.fonts.ready;
            return {family:d.defaultView.getComputedStyle(el).fontFamily,files:d.defaultView.performance.getEntriesByType("resource").map((e:any)=>e.name as string).filter((x:string)=>/\.woff2/.test(x))};
          });
          files.push(visitor.files);
          check("Visit "+id,visitor,"loaded "+family,visitor.family.includes(family) && visitor.files.length);
          await p.goto(f.edit);
          const canvas=await p.frameLocator("#lg-studio-canvas-frame").getByText(THREE[0]!,{exact:true}).first()
            .evaluate(async el=>{const d=(el as any).ownerDocument;await d.fonts.ready;return d.defaultView.getComputedStyle(el).fontFamily;});
          check("View canvas "+id,canvas,family,canvas.includes(family));
        }
        if(n===1) check("Compare versions",files,"different resources",files[0]!.some(url=>!files[1]!.includes(url)));
      }finally{await s.close();}
    },115000);
  });
}
describe("piece 18",()=>{
  for(const width of widths) it(title(16,width),async()=>{
    const s=await openStage(options);
    try {
      const f=await fixture(s);
      const colour=async()=> {
        const p=await s.open(width,width===390?844:900);
        await p.goto("https://one.test/lg/"+f.slug);
        await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({state:"attached"});
        return p.locator(".lg-question-card:visible").first().evaluate(el=>(el as any).ownerDocument.defaultView.getComputedStyle(el).backgroundColor);
      };
      const roles={card:"#FFFFFF"};
      f.set({roles});
      const before=await colour();
      f.set({roles,dyn:{popups:{panel_colour:"#F7F6F3"}}});
      const after=await colour();
      check("Set popup to #F7F6F3",[before,after],"unchanged white question card",before===after && after==="rgb(255, 255, 255)");
    }finally{await s.close();}
  },115000);
});

