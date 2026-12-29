// Run the installed mission tools in isolation. Never point a gate at the shared checkout.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, utimesSync, statSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe } from "vitest";
import { row } from "./helpers/dyn-t480-rows";

const tools=process.env.T480_TOOLS || fileURLToPath(new URL("../../../../tools/",import.meta.url));
const gate=()=>readFileSync(join(tools,"gate.sh"),"utf8");
const temp=()=>mkdtempSync(join(tmpdir(),"t480-"));
function step(name:string){
  const body=gate().split("step_"+name+"() {")[1]?.split("\n}")[0];
  if(!body)throw Error("gate missing step "+name);
  return "step_"+name+"() {"+body+"\n}\n";
}
describe("piece 12",()=>{
  row(20,null,"installed 0010 prints refused requests and excludes unknown destinations",async c=>{
    const patch=resolve(tools,"../../funnel-cms-plan-s0/tools/p10/patches/0010-guard-refusals-printed.patch");
    const guard=join(tools,"measure/guard2.cjs");
    const report=createRequire(import.meta.url)(guard).report;
    const result=report([{method:"POST",page:"003",url:"https://unknown.invalid/action?token=secret"}],{},null);
    c.ok("guard refusal printed",result.lines.some((l:string)=>l.includes("refused 1 x 003 | POST | unknown.invalid/action")&&!l.includes("secret")),result.lines);
    c.ok("unknown refusal unusable",result.unusable.some((l:string)=>l.includes("unknown.invalid/action")),result.unusable);
    for(const part of readFileSync(patch,"utf8").split(/^diff --git /m).slice(1)){
      const path=part.split("\n")[0]!.split(" b/")[1]!;
      const source=readFileSync(join(tools,path),"utf8");
      const additions=part.split("\n").filter(l=>/^\+[^+]/.test(l)&&!/^\+\s*(\/\/|#)/.test(l)).join("\n");
      // Later guard versions also handle workers and page transitions. Compare the
      // reporting contract at each call site independently of those additions.
      const missing=["report(", "notMeasured", "unusable", "refused:", "NOT KNOWN"].filter(token=>additions.includes(token)&& !source.includes(token));
      c.is("installed "+path+" missing additions",missing.slice(0,2),[]);
    }
  });
  row(21,null,"join competing renames choosing the path absent in base and winner",async c=>{
    // As in gate-selftest, keep every object in a private disposable repository.
    const src=gate(), merge=src.slice(src.indexOf("seen = set()\ndef merge("),src.indexOf("\nrebuilt = {",src.indexOf("def merge(current, plan, sha)")));
    const script=`
import os,subprocess
def git(*args,allow_one=False,data=None):
    p=subprocess.run(["git",*args],input=data,capture_output=True)
    if p.returncode not in ([0,1] if allow_one else [0]): raise RuntimeError(p.stderr)
    return p
git("init","-q")
blob=git("hash-object","-w","--stdin",data=b"contents").stdout.strip()
def fixture(name,parent=None):
    tree=git("mktree",data=b"100644 blob "+blob+b"\\t"+name+b"\\n").stdout.strip()
    return git("-c","user.name=Gate","-c","user.email=gate@example.invalid","commit-tree",tree,*(["-p",parent] if parent else []),"-m","fixture").stdout.strip().decode()
base=fixture(b"old")
tips={"A":fixture(b"left",base),"B":fixture(b"right",base)}
sources=dict.fromkeys(["old","left","right"],"B")
errors=[]
def fail(plan,why): errors.append(why)
${merge}
joined=merge(tips["A"],"B",tips["B"])
print("RESULT",errors,git("ls-tree","--name-only",joined).stdout.decode().strip().splitlines())
`;
    const result=spawnSync("python3",["-c",script],{cwd:temp(),encoding:"utf8"});
    c.is("choose B right, left absent",result.stdout.trim().split("\n").at(-1)||result.stderr.trim().split("\n").at(-1),"RESULT [] ['right']");
  });
  row(22,null,"capture G13 then replace a judged image without changing mtime",async c=>{
    const dir=temp(), screens=join(dir,"screens");
    mkdirSync(screens);
    writeFileSync(join(dir,"screens.cjs"),"");
    const pic=join(screens,"card.png");
    const image=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2p4AAAAASUVORK5CYII=","base64");
    writeFileSync(pic,image);utimesSync(pic,100000,100000);
    const run=(command:string)=>spawnSync("bash",["-c",`
RUN_DIR=$PWD; WT=$PWD; P07=$PWD; SHA=fixture; MISSION=$PWD
ui_surfaces(){ echo studio; }
ensure_node(){ :; }
prepare_p07(){ :; }
clean_capture_tree(){ :; }
ensure_l0(){ :; }
run_screens(){ echo '{}' > screens/text.json; }
p07_report(){ echo judged >> judgments; }
${step("13")}${step("15")}
${command}`],{cwd:dir,encoding:"utf8"});
    const capture=run("step_13");
    c.is("capture completed",capture.status,0);
    const sha=createHash("sha256").update(image).digest("hex");
    c.ok("G13 recorded SHA256 for card.png",readdirSync(dir,{recursive:true,encoding:"utf8"}).some(file=>{
      const path=join(dir,file);
      return statSync(path).isFile()&&readFileSync(path,"utf8").includes(sha);
    }),capture.stdout.trim());
    mkdirSync(join(dir,"reviews"));
    writeFileSync(join(dir,"reviews","-fixture.md"),"VERDICT: SHIP\n");
    c.is("original review accepted",run("step_15").status,0);
    writeFileSync(pic,Buffer.concat([image,Buffer.from("changed")]));utimesSync(pic,100000,100000);
    c.ok("changed bytes invalidate review at unchanged date",run("step_15").status!==0);
  });
});

describe("piece 13",()=>{
  row(24,null,"generator and output bundle, plain base lane, shape lock and identity snapshot",async c=>{
    const source=gate(),dir=temp();
    const block=source.slice(source.indexOf("for f in src/public/leadgen/components/icons.generated"),source.indexOf("\n  done",source.indexOf("for f in src/public/leadgen/components/icons.generated"))+7);
    for(const changes of ["build-icons.mjs","icons.generated.ts","build-icons.mjs icons.generated.ts"]){
      const result=spawnSync("bash",["-c",`
rc=0; BASE=base; SHA=candidate; INT=integration
g(){ local last=\${!#}; [[ " ${changes} " != *" \${last##*/} "* ]]; }
${block}
exit "$rc"`],{cwd:dir,encoding:"utf8"});
      c.is("G5 refuses unverified "+changes,result.status,1);
    }
    const loop=source.slice(source.lastIndexOf("for k in $ORDER; do"),source.lastIndexOf("if ! run_step"));
    const shape=spawnSync("bash",["-c",`
ORDER="6 6b 8"; SEL=" 6 8 "; FAST=0; changes=api/src/admin/leadgen/shape.ts
record(){ echo "$@"; }; finish(){ echo "$@"; exit 1; }
${loop}
echo "ran $k"
done`],{cwd:dir,encoding:"utf8"});
    c.ok("shape change requires 6b",/missing required step 6b|ran 6b/.test(shape.stdout),shape.stdout||shape.stderr);
    writeFileSync(join(dir,"base.txt"),"a".repeat(40)+"\n");
    const baseline=spawnSync("bash",["-c",`
MISSION=$PWD
${source.split("\n").filter(l=>/^BASE=.*base[.]txt/.test(l)).join("\n")}
echo "$BASE"`],{cwd:dir,encoding:"utf8"});
    c.is("plain lane takes base.txt",baseline.stdout.trim(),"a".repeat(40));
    const install=source.split("\n").filter(l=>/^\s*(cp|install|mv) .*i1-expected/.test(l)).join("\n");
    mkdirSync(join(dir,"gates"));mkdirSync(join(dir,"interface","i1-expected"),{recursive:true});
    writeFileSync(join(dir,"gates/i1-expected-fixture.json"),"[]");
    spawnSync("bash",["-c","MISSION=$PWD; SHA=fixture; I1EXP=$PWD/interface/i1-expected\n"+install],{cwd:dir});
    c.ok("merge installs expected identity",readdirSync(join(dir,"interface/i1-expected")).length>0);
  });
});

