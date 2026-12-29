import { describe, it } from "vitest";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { mission, allChecks } from "./helpers/dyn-t466-walk";
import { check } from "./helpers/dyn-t466-capture";

function offline(name: string, args: string[], root: string) {
  const result = spawnSync("bash", [join(mission, "tools", name), ...args], {
    cwd: root, encoding: "utf8",
    env: { PATH: process.env.PATH, TMPDIR: root, MISSION: root, LOOKS_LOCAL: root, HOME: root },
  });
  check(name+" "+args.join(" "), result.error?.message || (result.stderr || result.stdout).trim().slice(-230),
    "exit 0", result.status === 0);
  return result.stdout.trim();
}

function scratch(run: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "dyn-t483-"));
  try { run(root); } finally { rmSync(root, {recursive:true,force:true}); }
}

describe("piece 2", () => {
  it("T483.1-18 P10:HO-113 offline apply, rollback, owner lines and visit stop checks", () => scratch(root => {
    allChecks([
      () => check("plan self-test", offline("datapass.sh", ["--selftest"], root).split("\n").at(-1), "datapass selftest: PASS"),
      () => check("apply, lose answer, restore and export", offline("release-cycle-selftest.sh", [], root).split("\n").at(-1),
        "release-cycle-selftest: 0 changes"),
    ]);
  }));

  it("T483.1-19 P10:SS-S1-25 each production plan selects only its own ordered content writes", () => scratch(root => {
    const source = join(mission, "local/looks");
    const target = join(root,"looks");
    mkdirSync(target);
    const files = readFileSync(join(source,"build-list.txt"),"utf8").trim().split(/\r?\n/);
    // Exercise both prefix-sharing slugs with the real successful and read-only records.
    // No plan is sent to an endpoint.
    const content = files.filter(f=>/^walk-c\d+\.jsonl$/.test(f));
    const looks = files.filter(f=>/^walk-\d+\.jsonl$/.test(f));
    check("read Walk build list", [content.length,looks.length],"both kinds",!!content.length && !!looks.length);
    const funnels = ["walk","walk-fit"];
    const list: string[] = [];
    for (const name of files) for(const funnel of funnels) {
      if (![...content,...looks].includes(name)) continue;
      const dest = name.replace(/^walk-/,funnel+"-");
      cpSync(join(source,name),join(target,dest));
      list.push(dest);
    }
    writeFileSync(join(target,"build-list.txt"),list.join("\n")+"\n");
    const lines = (file:string) => readFileSync(file,"utf8").trim().split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s));
    allChecks(funnels.map(f=>()=>{
      offline("datapass.sh",[f],root);
      const plan = lines(join(root,"datapass",f+".jsonl"));
      const want = content.flatMap(name=>lines(join(source,name)).filter(r=>r.method==="PATCH" &&
        r.status>=200 && r.status<300 && !r.read && !r.dry && !r.skipped && !r.undo && !r.undo_failed)
        .map(r=>({...r, file:name.replace(/^walk-/,f+"-"),kind:"content"})));
      const signature = (r:any) => [r.file,r.kind,r.method,r.path,r.body];
      check("assemble "+f+" production plan", [plan.length,[...new Set(plan.map(r=>r.file))]],
        [want.length,content.map(name=>name.replace(/^walk-/,f+"-"))],
        !!want.length && JSON.stringify(plan.map(signature))===JSON.stringify(want.map(signature)));
    }));
  }));
});

import { read, run, walks, inventory } from "./helpers/dyn-t466-walk";
import { widths } from "./helpers/dyn-t466-capture";
import type { Obj } from "./helpers/t02-nothing-lost";
import { existsSync } from "node:fs";

describe("piece 4", () => {
  for(const width of widths) {
    it(`T483.1-17 P10:SS-S1-30 reconcile G2 attribution report with the Walk baseline ledger ${width}`,()=>{
      const ledger=readFileSync(join(mission,"ledger.csv"),"utf8").split(/\r?\n/);
      const row=ledger.filter(s=>/^"?G2"?$/.test(s.split(",")[2]??"")).at(-1);
      const path=[join(run,"out/g2.json"),join(run,"g2.json"),join(mission,"local/g2.json")].find(p=>existsSync(p));
      allChecks([
        ()=>check("read G2 ledger for Walk "+width,row,"G2 with measured count",!!row &&
          row.split(",")[width===390?3:5]===String(read(join(run,"ledger.json")).ledger["walk"+width+"_within"])),
        ()=>{
          check("open G2 attribution",path,"g2.json",!!path);
          const report=JSON.stringify(read(path!));
          const roles=new Set<string>();
          for(const pair of read(join(run,"out/walk-"+width+".json")).pairs)
            for(const cause of pair.causes) roles.add(cause.role);
          check("find measured roles in G2",[...roles].filter(role=>!report.includes(role)),[]);
        },
      ]);
    });
    it(`T483.1-22 P10:HO-024 Walk settled and tap targets with every original paired ${width}`,()=>{
      const {ref,local,pairs}=walks(width);
      const measured=read(join(run,"out/walk-"+width+".json")).pairs as Obj[];
      const bad:string[]=[];
      for(const o of ref.cards) {
        const hits=pairs.filter(([u,r])=>u&&r===o);
        const m=measured.find(p=>p.orig?.n===o.n&&p.ours?.n===hits[0]?.[0]?.n);
        if(!m?.ours||hits.length!==1) {bad.push(o.n+" unpaired");continue;}
        for(const key of o.picks?.length?["settled","tap"]:["settled"]) {
          const value=m[key];
          if(!(value?.pct<=0.2 && value?.bigCells<=12)) bad.push(o.n+" "+key+" "+value?.pct+"%/"+value?.bigCells);
        }
      }
      check("measure Walk G2 against 43 cards, 0.2% and 12 cells",
        [ref.cards.length,local.cards.length,bad],[43,43,[]]);
    });
    it(`T483.1-24 P10:HO-039 pair Walk screens and compare answer widths, band colours and Back icon ${width}`,()=>{
      const {ref,local,pairs}=walks(width);
      const diffs:string[]=[];
      for(const [i,original] of ref.cards.entries()){
        const u=local.cards[i];
        if(!u||!pairs.some(([a,b])=>a===u&&b===original)) {diffs.push(original.n+" pairing");continue;}
        const boxes=(card:typeof u)=>inventory(card).rows.filter(r=>/answer|choice|back/i.test([r.cls,r.anc,r.role,r.da].join(" ")));
        const target=boxes(original),seen=boxes(u);
        if(Number(original.n)===5&&!target.length) diffs.push("005 no answer controls");
        for(const r of target) {
          const hit=seen.find(x=>x.t===r.t && x.tag===r.tag);
          if(!hit||JSON.stringify(hit.box)!==JSON.stringify(r.box)||hit.bg!==r.bg) diffs.push(original.n+" "+r.t);
        }
      }
      check("pair and measure G2 answer and Back controls",diffs,[]);
    });
    it(`T483.1-12 P10:TR-112 compare the generic local builds with both reference funnels ${width}`,()=>{
      allChecks((["walk","wf"] as const).map(f=>()=>{
        const {ref,local,pairs}=walks(width,f);
        const n=f==="walk"?43:49;
        const missing=ref.cards.filter((o,i)=>!pairs.some(([a,b])=>a&&a===local.cards[i]&&b===o));
        check("finish "+f+" in original screen order",[local.cards.length,ref.cards.length,missing.map(x=>x.n)],[n,n,[]]);
      }));
    });
  }
});
