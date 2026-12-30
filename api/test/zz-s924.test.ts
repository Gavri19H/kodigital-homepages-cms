import { exactWait } from "./helpers/page-ready";
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { judgeStudioMenu } from "./helpers/dyn-t115-136-menu"
import { tmpdir } from "node:os"
import { afterAll, beforeAll, describe as realDescribe, expect, it } from "vitest"
import { appendFileSync } from "node:fs"
import { existsSync, writeFileSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import * as design from "./helpers/cms-design"
import { isDeepStrictEqual } from "node:util"
import { API, editSection, button, seen } from "./helpers/t39-stage"
import {
  openStage, editor, text, go_on, visitor, play, preview, canvas, stores,
  type Frame, type Page, type Stage, type Tab, type Locator, type Obj,
} from "./helpers/t41-stage"
import { markOlderEngine } from "./helpers/dyn-look-engine-marker"
import { loadFixture, type Fixture, type FixtureIds } from "./helpers/dyn-look-p05-fixture-load"
import { MAP_ROWS } from "../src/public/leadgen/look/map"
import { previewRequestBody } from "../src/admin/leadgen/studio/preview"
const describe = (..._all: any[]) => {}
const LOADED = Date.now()
// <out>.plan (JSON: {times, hold:[extra ms held per repetition]}) may still change what a waiting turn does.
const PLAN: { times: number; hold?: number[]; early?: number[]; plain?: number[] } = (() => { try { return JSON.parse(readFileSync(process.env.S924_OUT!.replace(/lines$/, "plan"), "utf8")) } catch { return JSON.parse(process.env.S924_PLAN ?? '{"times":1}') } })()
let HOLD = 0, EARLY = 0, longest = 0, PLAIN = false
const M = { release: undefined as any, t0: 0, run: "", windows: 0, page: undefined as any, nodeGap: [0, 0], nodeLast: 0, sum: {} as Record<string, any> }
const say = (words: string, at = Date.now()) => {
  const line = `S924 | ${M.run} | ${String(at - M.t0).padStart(6)} | ${words}`
  console.log(line)
  if (process.env.S924_OUT) appendFileSync(process.env.S924_OUT, line + "\n")
}
setInterval(() => { const n = Date.now(); if (M.nodeLast && n - M.nodeLast > M.nodeGap[0]!) M.nodeGap = [n - M.nodeLast, M.nodeLast]; M.nodeLast = n }, 50).unref()
async function watchPage(p: any) {
  const no = ++M.windows
  if (no > 1) { say("window " + no + " opened (the other window)"); return }
  M.page = p
  p.on("request", (r: any) => { if (/\/sections\/[^/?]+(\?|$)/.test(r.url()) && r.url().includes("/api/")) { r.s924 = Date.now(); say("request leaves: " + r.method() + " " + new URL(r.url()).pathname + new URL(r.url()).search) } })
  p.on("requestfinished", async (r: any) => { if (r.s924) { const at = Date.now(); say("request answered: " + r.method() + " " + (await r.response())?.status() + ", " + (at - r.s924) + " ms after it left", at) } })
  p.on("requestfailed", (r: any) => { if (r.s924) { say("request cut: " + r.method() + " " + r.failure()?.errorText + ", " + (Date.now() - r.s924) + " ms after it left"); if (r.method() === "GET") M.sum.getCut = Date.now() - r.s924 } })
  if (PLAIN) say("no timers of mine in the page this time")
  else await p.addInitScript(() => {
    const w = globalThis as any
    if (w.top !== w) return
    const rows: any[] = w.__s924 = [], gaps: any[] = w.__s924gaps = []
    let last = Date.now(), was = ""
    setInterval(() => { const n = Date.now(); if (n - last > 200) gaps.push([last, n - last]); last = n }, 50)
    setInterval(() => {
      const d = w.document, b = d.getElementById("lg-section-save")
      const lines = [...d.querySelectorAll("#lg-section-error,[role=alert],[role=status]")].filter((e: any) => !e.hidden && e.textContent.trim())
        .map((e: any) => (e.id || e.className || e.tagName) + "=" + e.textContent.trim().slice(0, 110))
      const now = "notice " + (lines.join(" ## ") || "(none)") + " ; Save " + (b ? (b.disabled ? "off" : "on") + " '" + b.textContent.trim() + "'" : "-")
      if (now !== was) { was = now; rows.push([Date.now(), now]) }
    }, 250)
    w.document.addEventListener("click", (e: any) => {
      const t = e.target.closest?.("#lg-section-save,[data-insp-save-all]")
      if (t) rows.push([Date.now(), "PRESS " + (t.id || "Save for everyone")])
    }, true)
  })
}
async function pageRows() {
  const got = await M.page.evaluate(() => { const w = globalThis as any; return { rows: w.__s924 ?? [], gaps: w.__s924gaps ?? [] } })
  for (const [at, words] of got.rows) say("page: " + words, at)
  const top = got.gaps.sort((a: any, b: any) => b[1] - a[1]).slice(0, 4)
  say("page standstills over 200 ms: " + got.gaps.length + "; longest: " + top.map((g: any) => g[1] + " ms from " + (g[0] - M.t0)).join(", "))
  say("test process, longest standstill: " + M.nodeGap[0] + " ms from " + (M.nodeGap[1]! - M.t0))
  M.sum.pageGap = top[0]?.[1]; M.sum.pageGapAt = top[0] && top[0][0] - M.t0; M.sum.nodeGap = M.nodeGap[0]
}
const mapping = new Map(MAP_ROWS.map(row => [row.control, row]))
const widths = [1280, 390] as const
const groupCount = 16
type Width = typeof widths[number]
const partTabs = ["Content", "Style", "Animation", "Show when"]
const sectionTabs = ["Content", "Timing", "Show when"]
const screens = {
  "section-layers": ["Choice", "Content", "Layers"],
  "panel-content": ["Button", "Content", "Label|Action"],
  "panel-style": ["Card", "Style", "Background|Border|Shadow|Corners|Alignment"],
  "panel-folds": ["Card", "Style", "Spacing|Different here"],
  "panel-animation": ["Title", "Animation", "Entrance|Loop|Starts"],
  "panel-show-when": ["Choice", "Show when", "Condition"],
  "panel-answers": ["Answers table", "Content", "Answers|Back"],
  "panel-toast": ["Answer toast", "Content", "Message"],
  "panel-popup": ["Pop-up", "Content", "Question|Answers"],
  "panel-exit": ["Exit offer", "Content", "Headline"],
  "panel-account": ["Create account", "Content", "Fields"],
  "panel-checkout-texts": ["Checkout", "Content", "Offer from|Show"],
  "panel-section-content": ["Section", "Content", "Title|Show as"],
  "panel-section-colours": ["Section", "Content", "Section colours"],
  "panel-section-all": ["Section", "Content", "Brand|Card|Text"],
  "panel-section-timing": ["Section", "Timing", "Move on"],
  "panel-section-when": ["Section", "Show when", "Condition"],
  "panel-save": ["Card", "Style", "Save for all|Cancel"],
} as const
type Screen = keyof typeof screens
const roleKeys = ["brand_primary","brand_secondary","accent","success","error","page_background","card_background","surface_wash",
  "border","text_primary","text_muted","button_primary_bg","button_primary_text","button_secondary_bg"]
const roleNames = ["Brand","Second brand","Accent","Success","Error","Page","Card","Soft fill",
  "Border","Text","Muted text","Button","Button text","Second button"]
const faults = {
  Layout:"hide Save", "Side panel":"move a tab out of line", "One place":"repeat Copies with its storage key",
  Words:"insert a paragraph", Controls:"add a range slider", Look:"turn a button orange", Canvas:"cover a control with a name",
  Minimal:"prepend a 950px spacer", "Phone and computer":"push words beyond the edge"
}
type Rule = keyof typeof faults
function check(ok: unknown, what: string, seen: unknown): asserts ok {
  if (!ok) throw Error(what + " — saw " + JSON.stringify(seen))
}
function same(actual: unknown, wanted: unknown, what: string) {
  check(JSON.stringify(actual) === JSON.stringify(wanted), what + " expected " + JSON.stringify(wanted), actual)
}
function caseOf(name: string, run: () => Promise<void>, timeout = 120_000) {
  it(name, async () => {
    try { await run() }
    catch (error) {
      if (!current || current.isClosed() || !/Timeout|waiting for/.test(String(error))) throw error
      const words = await seen(area(current)).catch(() => "")
      throw Error(name + " " + String(error) + " " + JSON.stringify({ words, errors: current.said, saves: saveRequests(current) }))
    }
  }, timeout)
}
type Target = "Card 1" | "Card 2" | "Button"
type Device = "Phone" | "Desktop"
type Place = { sec: string; quote: string; funnel: string; slug: string; older?: boolean }
type Studio = Tab & { place: Place; wide: Width; opening: string; neutral: string[]; sinceReload: number }
let s: Stage, ids: FixtureIds, serial = 0
const sample = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")
  .replaceAll("option_1", "short").replaceAll("option_2", "long").replaceAll("field_allparts_", "answer")
  .replaceAll("q_allparts_next_", "continue").replaceAll("q_allparts_", "prompt")) as Fixture
const panel = ".studio-cell-inspector", layers = ".studio-cell-library", work = ".studio-cell-canvas"
const head = "[data-studio-topbar]", frameId = "#lg-studio-canvas-frame", tabBtn = "[data-insp-tab-btn]"
const area = (p: Page) => p.locator(panel)
const visible = (p: Page | Locator | Frame, sel: string) => p.locator(sel).filter({ visible: true })
const editorTabs = (p: Page) => visible(area(p), tabBtn)
const entry = (p: Page) => visible(area(p), "[data-insp-entry]").first()
const height = (w: Width) => w === 390 ? 844 : 900
let current: Studio | undefined
async function closeEditor() { await current?.context().close(); current = undefined }
const titleEntry = "part-headline"
const idOf = (name: string) => ({
  Section: titleEntry, Title: titleEntry, Choice: "part-choice", Card: "part-card", Button: "part-button",
  "Answers table": "part-answers-table", "Pop-up": "part-popup", "Answer toast": "part-answer-toast",
  "Exit offer": "part-exit-offer", "Create account": "part-create-account", Checkout: "part-checkout",
} as Record<string, string>)[name] ?? name
const viewEntries = new Set(["part-answers-table", "part-answer-toast", "part-popup", "part-exit-offer", "part-create-account"])
const kinds = sample.screens.map(x => x.entry).filter(e => e.startsWith("part-") && e !== "part-defaults")
const samples = [...kinds, "step", "badge"]
const sweepParts = [...samples, "Section"]
const groupSize = Math.ceil(sweepParts.length / groupCount)
const groupParts = (group:number) => sweepParts.slice(group*groupSize,(group+1)*groupSize)
const twiceFor=new Set(["part-headline","part-choice","part-card","part-answer-toast","Section"])
const location = new Map<string, { screen: string; qid: string }>()
const keyOf = (part: string) => part.replace(/^part-/, "")
const scene = (part: string) => location.get(idOf(part))?.screen ?? idOf(part)
for (const width of widths) describe(width + "px", () => {
  const sampleCase = (name:string, part:string, tab:string, work:(p:Studio)=>Promise<void>) =>
    caseOf(name,async()=>{ const p = await pick(width,part,tab); await work(p); noSaves(p) })
  if (width===390) sampleCase("T115.1 row 2 Title tabs fit","Title","Content",p=>tabs(p,partTabs))
  for (const [row, title, key] of [
    ["1.1", "all Layers picks fit the 270px panel", "fit"],
    ["1.3", "ordered nonempty tabs and no note-only Step style", "tabs"],
    ["1.7", "twice pressed tabs stay picked without saves", "press"],
    ["2.1", "typography and geometry in all folds", "type"],
    ["2.1", "visible setting names", "names"],
    ["2.1", "controls inside panel edges", "edges"],
    ["2.1", "plain fieldsets with names above", "grounds"],
    ["2.1", "actions outside choice bars", "actions"],
    ["2.1", "names with actions at the right edge", "aligned"],
    ["2.2", "exclusive alternatives use a bar or list", "choices"],
    ["2.5", "switch position, size, line and colours", "switch"],
    ["2.6", "one hex box per colour with no Off theme", "colour"],
    ["3.1", "one place across folds, shortcuts and overrides, no change on open", "once"],
    ["4.1", "fresh panel fits with common settings open", "common"],
    ["4.2", "uniform working folds and remaining settings", "folds"],
  ] as const) {
    if (row === "1.1" && width !== 1280) continue
    const [task, n] = row.split(".")
    for (let group = 0; group < groupCount; group++) {
      if(key==="press" && !groupParts(group).some(part=>twiceFor.has(part))) continue
      // The first metric owns each independent editor. Subsequent rows only
      // read the completed report. Vitest joins this concurrent block first.
      const runGroup = key===(width===390 ? "tabs" : "fit") ? it.concurrent : it
      runGroup("T115." + task + " row " + n + " " + title + " group " + (group + 1), async ({signal}) => {
        const report = await allParts(width, group, signal)
        if (report[key].size) throw Error(title + " — " + JSON.stringify(
          [...report[key]].map(([fault,parts])=>({parts:[...parts],fault}))))
      }, 600_000)
    }
  }
  caseOf("T115.1 row 4 Which funnel has space before the panel heading",async()=>{
    const place=await makeLive(false)
    const second=await s.send("POST","/quotes/"+place.quote+"/funnels",{funnel_name:"Another morning "+serial})
    const end=await s.section("Another finish "+serial,[text("end","Finished"),go_on("finish")],{activity:"Sample",vertical:"Sample"})
    await s.pages(second.variants[0].public_id,[place.sec,end])
    const p=await windowFor(width,place,"live")
    await cardStyle(p,1)
    const list=visible(area(p),"[data-insp-funnel-pick] select")
    await list.waitFor()
    same(await list.locator("option").count(),2,"Which funnel options")
    const measure=async()=>{
      const gap=await list.evaluate((el:any)=>{
        const host=el.closest(".studio-cell-inspector"),box=el.getBoundingClientRect()
        const tops=[...host.querySelectorAll("[data-insp-live-notice],[data-insp-entry]>.builder-group")]
          .filter(e=>e.checkVisibility() && e.offsetHeight && !e.contains(el))
          .map(e=>e.getBoundingClientRect().top).filter(y=>y>box.top)
        return Math.min(...tops)-box.bottom
      })
      check(gap>=3 && gap<=16,"Look Which funnel gap",gap)
    }
    await probeGap(p,list,"Which funnel gap",measure,true)
    noSaves(p)
  })
  caseOf("T115.1 row 4 Section and part heading and tabs do not jump",async()=>{
    const p=await live(width)
    await cardStyle(p,1)
    const positions=async()=>area(p).evaluate((host:any)=>{
      const shown=(selector:string)=>[...host.querySelectorAll(selector)].find(e=>e.checkVisibility() && e.offsetHeight)
      const top=host.getBoundingClientRect().top-host.scrollTop
      const title=shown("[data-insp-entry]>.builder-group")?.getBoundingClientRect()
      const tab=shown("[data-insp-tab-btn]")?.getBoundingClientRect()
      const notice=shown("[data-insp-live-notice]")?.getBoundingClientRect()
      return [title?.top-top,tab?.top-top,notice?.bottom-top]
    })
    const expected=await positions()
    const measure=async()=>{
      const actual=await positions()
      check(actual.every((v,i)=>Math.abs(v-expected[i]!)<.51) && actual[0]!>=actual[2]! && actual[1]!>actual[0]!,
        "Side panel heading and tab positions",{expected,actual})
    }
    await chooseRow(p,"next","part-button")
    await idlePaint(p)
    await measure()
    await selectPart(p,"Section","Content")
    await proveFault(p,"Side panel","raise Section above part headings","heading and tab positions",
      visible(area(p),"[data-insp-entry=section-settings]>.builder-group"),e=>{
        const old=e.style.cssText
        e.style.setProperty("transform","translateY(-3px)","important")
        return ()=>{e.style.cssText=old}
      },measure)
    noSaves(p)
  })
  sampleCase("T115.1 row 4 Section and closed Colours","Section","Content",async p=>{
    await tabs(p,sectionTabs,true); await folded(p,"Colours",true)
  })
  caseOf("T115.1 row 5 colours and answer layout once",async()=>
    uniqueLabels(await colours(width,false),["Section colours","Answers per row","Gap between answers"]))
  caseOf("T115.1 row 6 fourteen roles",async()=>{
    const names = await colourRoles(await colours(width,true))
    same(names.sort(),[...roleNames].sort(),"14 section colours")
  })
  sampleCase("T115.2 row 2 Picture answers emoji menu covers row arrows","part-picture-answers","Content",async p=>{
    const picker=visible(area(p),"[data-emoji-picker]").first()
    if(!await picker.isVisible())await unfoldAll(p)
    await picker.click()
    const menu=visible(p,".lg-choice-emoji-palette").first()
    await menu.waitFor()
    await idlePaint(p)
    const measure=async()=>{
      const result=await menu.evaluate((el:any)=>{
        const doc=el.ownerDocument,win=doc.defaultView,box=el.getBoundingClientRect()
        const faults:string[]=[]
        if(box.left<0 || box.top<0 || box.right>win.innerWidth+1 || box.bottom>win.innerHeight+1)faults.push("outside viewport")
        const items=[...el.querySelectorAll("button")].filter(e=>e.checkVisibility())
        for(const b of items){
          const r=b.getBoundingClientRect()
          if(!b.contains(doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))faults.push(b.innerText)
        }
        for(const arrow of doc.querySelectorAll(".studio-choice-reorder button,[data-choice-row] button")){
          if(!arrow.checkVisibility() || el.contains(arrow) || !/↑|↓/.test(arrow.innerText))continue
          const r=arrow.getBoundingClientRect()
          const l=Math.max(box.left,r.left),t=Math.max(box.top,r.top),right=Math.min(box.right,r.right),bottom=Math.min(box.bottom,r.bottom)
          if(right>l+1 && bottom>t+1 && !el.contains(doc.elementFromPoint((l+right)/2,(t+bottom)/2)))faults.push("arrow above menu")
        }
        return {count:items.length,faults}
      })
      check(result.count>=2 && !result.faults.length,"Phone and computer obscured emoji menu",result)
    }
    await design.picture(p,"panel-picture-answers-emoji")
    await proveFault(p,"Phone and computer","overlay arrows on emoji","obscured emoji menu",menu,e=>{
      const arrow=e.ownerDocument.createElement("span")
      arrow.textContent="↑ ↓"
      arrow.style.cssText="position:absolute!important;inset:0!important;z-index:2147483647!important;pointer-events:auto!important"
      e.append(arrow)
      return ()=>arrow.remove()
    },measure)
    await p.keyboard.press("Escape")
  })
  sampleCase("T115.2 row 3 Entrance list","Title","Animation",async p=>{
    same(await visible(await reveal(p,"Entrance"),"select,[role=combobox]").count(),1,"Entrance list")
    await choose(p,"Entrance","Pop"); same(await value(p,"Entrance"),"Pop","Entrance")
  })
  sampleCase("T115.2 row 4 Show as bar","Section","Content",async p=>{
    const row = await reveal(p,"Show as")
    same((await visible(row,options).allInnerTexts()).map(t=>t.trim()),["A screen","A pop-up"],"Show as")
  })
  for (const [row,title] of [[6,"single colour box"],[7,"invalid Brand on blur"],[8,"repeat Brand"],[9,"band Title keeps older colour on discard"]] as const)
    caseOf("T115.2 row "+row+" "+title,async()=>{
      const p = await colours(width,true)
      const colour = async (name:string, hex:string) => same((await value(p,name)).toUpperCase(),hex,name)
      if (row===7 || row===8) await enter(p,"Brand","#12")
      if (row===7) await hexRefusal(p)
      else if (row===6) for (const name of ["Brand","Text colour"]) {
        if (name!=="Brand") {
          await selectPart(p,"Title","Style")
          await awaitLooks(p)
          const box = await colourBox(p,name)
          const menu = box.locator("select")
          const brand = await menu.evaluate((e:any) => [...e.options].find(o =>
            o.dataset.inspColour==="brand_primary" || o.value==="brand_primary" || /^Brand( primary)?$/i.test(o.label))?.value)
          check(brand,"Brand option",await menu.locator("option").allTextContents())
          await menu.selectOption(brand)
          await idlePaint(p)
          await expect.poll(async()=>JSON.stringify((await extras(p)).colour),{timeout:15_000,message:"Brand on Title"}).toBe("[]")
          await enter(p,name,"#12")
          await hexRefusal(p,false)
        }
        await enter(p,name,"#2FA66A"); await colour(name,"#2FA66A")
        await expect.poll(async()=>JSON.stringify((await extras(p)).colour),{timeout:15_000,message:title}).toBe("[]")
      } else if (row===8) for (let i=0;i<2;i++) {
        await enter(p,"Brand","#2FA66A"); await colour("Brand","#2FA66A")
      } else {
        const before = stored(p)
        await enter(p,"Brand","#2FA66A"); await colour("Brand","#2FA66A")
        noSaves(p); await reopen(p)
        same(stored(p),before,"discard changed storage")
        await showColours(p,true); await colour("Brand","#005CAB")

        await selectPart(p,"Title","Style"); await awaitLooks(p)
        await colour("Text colour","#123456")
      }
      noSaves(p)
    })
  caseOf("T115.2 row 9 unmodified band inherits Button text on discard",async()=>{
    const p=await windowFor(width,placeOf("band_title"),"band_title")
    await selectPart(p,"Title","Style"); await awaitLooks(p)
    await enter(p,"Text colour","#2FA66A")
    noSaves(p); await reopen(p)
    await selectPart(p,"Title","Style"); await awaitLooks(p)
    const box = await colourBox(p,"Text colour")
    await expect.poll(async () => box.evaluate((e:any) => {
      const shown = (x:any) => x.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
        x.getBoundingClientRect().width > 1 && !/rgba\(.*?, 0\)$/.test(e.ownerDocument.defaultView.getComputedStyle(x).color)
      const input = [...e.querySelectorAll("input:not([type=color],[type=hidden])")].find(shown)
      if (input?.value) return input.value.trim()
      const words = [...e.querySelectorAll("span,b,output,div")].find(x => shown(x) && !x.children.length && /\p{L}/u.test(x.innerText))
      const list = [...e.querySelectorAll("select")].find(shown)
      return words?.innerText.trim() || input?.placeholder || list?.selectedOptions[0]?.label || e.innerText.trim()
    }),{message:"Text colour after discard"}).toBe("Button text")
    noSaves(p)
  })
  if(width===1280) sampleCase("T115.2 row 1 Car has one visible Asks for caption","part-car","Content",async p=>{
    await unfoldAll(p)
    const tab=visible(area(p),'[data-insp-tab="Content"]').first()
    const measure=async()=>same(await tab.evaluate(duplicateCaptions,listRows),[],"Look duplicate captions")
    await proveFault(p,"Look","repeat Asks for in the vehicle database","Asks for",tab,e=>{
      const label=e.ownerDocument.createElement("label")
      label.className="form-label"
      label.textContent="Asks for"
      e.querySelector("[data-vehicle-details]").prepend(label)
      return ()=>label.remove()
    },measure)
    await measure()
  })
  for(const part of ["part-address","part-zip"]) sampleCase("T115.2 row 5 "+part+" switch needs a visible name",part,"Content",async p=>{
    await unfoldAll(p)
    const row=visible(area(p),"[data-insp-type=toggle]").filter({hasText:"Use Google Maps"})
    const name=visible(row,".form-label").filter({hasText:"Use Google Maps"})
    same(await name.count(),1,"Use Google Maps label")
    const measure=async()=>same((await row.evaluate(readExtras,extraOptions)).errors.switch,[],"Controls switch")
    await proveFault(p,"Controls","hide "+part+" Use Google Maps name",'"left":false',name,e=>{
      const old=e.style.cssText
      e.style.setProperty("visibility","hidden","important")
      return ()=>{e.style.cssText=old}
    },measure)
  })
  sampleCase("T115.2 row 6 Different here Text colour has its own menu","Title","Style",async p=>{
    await awaitLooks(p)
    const box=await colourBox(p,"Text colour")
    const checkMenu=async()=>{
      const observed=await box.locator("..").evaluate(readExtras,extraOptions)
      check(observed.spots.length===1 && !observed.errors.colour.some(x=>JSON.stringify(x).includes("colour needs")),
        "Controls Text colour needs one ⋯ action",observed)
    }
    await proveFault(p,"Controls","remove Different here colour menu","Text colour needs one ⋯ action",box,e=>{
      const buttons=[...e.querySelectorAll("button,summary,[role=button]")]
      const old=buttons.map(b=>b.style.cssText)
      buttons.forEach(b=>b.style.setProperty("display","none","important"))
      return ()=>buttons.forEach((b,i)=>{b.style.cssText=old[i]})
    },checkMenu)
  })
  sampleCase("T115.2 row 6 Different here omits Add to theme","Title","Style",async p=>{
    await awaitLooks(p)
    const box=await colourBox(p,"Text colour")
    await enter(p,"Text colour","#2FA66A")
    await awaitLooks(p)
    const trigger=visible(box,"button,summary,[role=button]").filter({hasText:/^\s*(?:⋯|…|\.{3})\s*$/}).first()
    const opener=await trigger.isVisible() ? trigger : visible(box,"summary,button,[role=button]").first()
    await opener.click()
    await idlePaint(p)
    const measure=async()=>{
      const expanded=await opener.getAttribute("aria-expanded")
      if(expanded!==null)same(expanded,"true","Controls colour menu did not open")
      const stray=visible(p,"button,[role=menuitem],[data-insp-add-colour]").filter({hasText:/^Add to theme$/i})
      same(await stray.allInnerTexts(),[],"Controls disconnected Add to theme")
      same(await visible(box,"[data-insp-add-colour]").count(),0,"Controls disconnected Add to theme")
    }
    await proveFault(p,"Controls","expose inert Add to theme","disconnected Add to theme",box,e=>{
      const action=e.ownerDocument.createElement("button")
      action.textContent="Add to theme"
      e.after(action)
      return ()=>action.remove()
    },measure)
  })
  caseOf("T115.2 row 6 Title colour spot matches Card colour",async()=>{
    const spot=async(p:Studio,label:string)=>visible(await colourBox(p,label),
      "input[type=color],[data-look-spot],[data-insp-swatch],[data-look-swatch],[data-colour-spot],[data-design=swatch]").first()
    const size=async(el:Locator)=>el.evaluate((e:any)=>{const r=e.getBoundingClientRect();return [r.width,r.height]})
    const card=await pick(width,"Card","Style")
    await awaitLooks(card)
    const expected=await size(await spot(card,"Card colour"))
    const p=await pick(width,"Title","Style")
    await awaitLooks(p)
    const title=await spot(p,"Text colour")
    await proveFault(p,"Look","stretch colour spot into a strip","Title colour spot",title,e=>{
      const old=e.style.cssText
      e.style.setProperty("min-width","90px","important")
      return ()=>{e.style.cssText=old}
    },async()=>same(await size(title),expected,"Look Title colour spot"))
    await proveFault(p,"Look","paint Title spot with the wrong ink","Title spot ink",title,e=>{
      const old=e.style.cssText,value=e.value
      if(e.type==="color")e.value="#aabbcc"
      else e.style.setProperty("background-color","#aabbcc","important")
      return ()=>{e.style.cssText=old;if(e.type==="color")e.value=value}
    },async()=>same((await extras(p)).colour,[],"Look Title spot ink"))
    noSaves(p)
  })
  caseOf("T115.2 row 9 discard both colours on a plain Title",async()=>{
    const p=await windowFor(width,placeOf("plain_title"),"plain_title")
    await selectPart(p,"Title","Style")
    await awaitLooks(p)
    const read=async (label:string,want:string)=>same((await value(p,label)).toUpperCase(),want,label)
    const drawn=async()=>expect.poll(()=>onCanvas(p,body=>body.locator("h1.lg-headline").first().evaluate((e:any)=>
      e.ownerDocument.defaultView.getComputedStyle(e).color)),{message:"plain Title paint"}).toBe("rgb(18, 52, 86)")
    await read("Text colour","#123456"); await drawn()
    await enter(p,"Text colour","#2FA66A"); await read("Text colour","#2FA66A")
    await showColours(p,true)
    await enter(p,"Brand","#2FA66A"); await read("Brand","#2FA66A")
    noSaves(p)
    await reopen(p); await showColours(p,true); await read("Brand","#005CAB")
    await selectPart(p,"Title","Style"); await awaitLooks(p)
    await read("Text colour","#123456"); await drawn(); noSaves(p)
  })
  for(const target of ["Choice","Button","Exit offer"] as const)
    caseOf("T115.2 row 2 "+target+" short destination list",async()=>{
      const ids=await destinations()
      const sec=ids.sections[idOf(target)]!
      const p=await windowFor(width,{...ids,sec},"destinations")
      await selectPart(p,target,"Content"); await unfoldAll(p)
      const popup=target==="Choice",claim=target==="Exit offer"
      const label=popup ? "Help" : "Question"
      const list=visible(area(p),claim ? '[data-insp-control$="/claim-does"] select' : popup ?
        '[data-insp-control$="/pop-up-to-open"] select' : '[data-insp-control$="/screen"] select,select[data-l4="screen"]')
      await expect.poll(async()=>JSON.stringify(await list.evaluateAll((els:any[])=>els.map(e=>
        [...e.options].filter(o=>!o.hidden).map(o=>o.label.trim())))),{message:target+" list options"}).toContain(label)
      same(await list.count(),1,target+" one list")
      const labels=await list.locator("option").evaluateAll((els:any[])=>els.filter(o=>!o.hidden).map(o=>o.label.trim()))
      if(popup) same(labels,["None","Help"],"Choice pop-up")
      if(target==="Button") check(labels.includes("Question"),"one other screen",labels)
      if(claim) same(labels.sort(),["Apply price, close","Apply price, go to: Question","Apply price, go to: Review"].sort(),"Words claim actions")
      if(!claim) same(await visible(area(p),options).filter({hasText:exact(label)}).count(),0,target+" destination as bar")
      same(await list.isEnabled(),true,target+" editable")
      await list.selectOption({label:claim ? "Apply price, go to: Question" : label})
      await idlePaint(p)
      same((await selectedStart(list))?.trim(),claim ? "Apply price, go to: Question" : label,"chosen destination")
      noSaves(p)
    })
  for(const kind of ["screen","popup","price-list"] as const) caseOf("T115.2 row 2 preserve operator "+kind+" names",async()=>{
    await namedDestinations(width,kind)
  })
  sampleCase("T115.2 row 2 Checkout inserts Site name at caret","Checkout","Content",async p=>{
    await unfoldAll(p)
    const row=visible(area(p),'[data-insp-control$="/legal-line-above-pay"],[data-insp-control$="/payment-terms"]').first()
    const input=visible(row,"textarea,input[type=text]").first()
    check(await input.isVisible(),"missing Payment terms",await seen(area(p)))
    await input.fill("Pay  now")
    await caret(input,4)
    const picker=visible(row,"select").filter({has:p.locator("option").filter({hasText:exact("Site name")})})
    same(await visible(row,options).filter({hasText:/insert a value|site name/i}).count(),0,"Insert a value as bar")
    if(await picker.count()) await picker.selectOption({label:"Site name"})
    else {
      await button(row,/insert (?:a )?value|\{\+\}/i).click()
      const site=p.getByText(exact("Site name")).filter({visible:true}).first()
      await site.waitFor()
      await design.picture(p,"panel-checkout-values")
      same(await visible(p,options).filter({hasText:exact("Site name")}).count(),0,"Site name as bar")
      await site.click()
    }
    await proveFault(p,"Controls","append at end instead of caret","Payment terms insertion",input,e=>{
      const old=e.value;e.value="Pay  now{site name}";return ()=>{e.value=old}
    },async()=>same(await input.inputValue(),"Pay {site name} now","Payment terms insertion"))
  })
  sampleCase("T115.4 row 2 Words Checkout label","Checkout","Content",async p=>{
    await unfoldAll(p)
    const labels=visible(area(p),'[data-insp-control$="/buttons-and-labels"],details[open]').filter({hasText:/Buttons and labels/i}).last()
    check(await labels.isVisible() && /\bCheckout label\b/.test(await seen(labels)),"Words Checkout label under Buttons and labels",await seen(area(p)))
  })
  sampleCase("T115.1 row 4 Words Section Show when once","Section","Show when",async p=>{
    const words=await seen(area(p))
    same(words.match(/\bShow when\b/gi)?.length,1,"Words Show when repeated "+words)
  })
  caseOf("T115.2 row 2 non-preset Border keeps a fitting bar or reads Own in a list",async()=>{
    const place=await makeLive(false)
    s.db.prepare("UPDATE leadgen_sections SET content_json=json_set(content_json,'$.components[2].look.info_card.\"box.border.width\"',3,'$.components[2].look.info_card.\"box.border.style\"','solid') WHERE public_id=?").run(place.sec)
    const p=await windowFor(width,place,"live")
    await cardStyle(p,1)
    const ordinary=await (await presetRow(p,"Border")).evaluate(readPreset,false)
    check(ordinary.bar!==ordinary.list && ordinary.names.length===5 && (width!==390 || ordinary.bar),
      "Controls ordinary Border presentation",ordinary)
    await cardStyle(p,2)
    const row=await presetRow(p,"Border")
    const measure=async()=>{
      const pick=await row.evaluate(readPreset,false)
      same([pick.bar,pick.list,pick.names,pick.picked],[ordinary.bar,ordinary.list,ordinary.names,ordinary.bar ? [] : ["Own"]],
        "Controls partial Border")
    }
    await proveFault(p,"Controls","select a preset for a partial Border","partial Border",row,e=>{
      const select=e.matches("select") ? e : [...e.querySelectorAll("select")].find(x=>x.checkVisibility())
      if(select){
        const index=select.selectedIndex
        select.selectedIndex=[...select.options].findIndex(o=>!o.disabled && o.label!=="Own")
        return ()=>{select.selectedIndex=index}
      }
      const option=[...e.querySelectorAll("button,[role=radio]")].find(b=>b.checkVisibility() && b.innerText.trim()==="None")
      const old=option.getAttribute("aria-pressed")
      option.setAttribute("aria-pressed","true")
      return ()=>{if(old===null)option.removeAttribute("aria-pressed");else option.setAttribute("aria-pressed",old)}
    },measure)
    noSaves(p)
  })
  for(const mode of ["500","cut","aborted"] as const) caseOf("T115.3 row 9 retry "+mode+" change",async()=>{
    const p=await live(width)
    await retryChange(p,mode)
  })
  for (const start of ["scroll","show"] as const) caseOf("T115.2 row 10 "+start+" matches visitor and timeline",async()=>{
    const p=await timingTitle(width,start)
    await timingRead(p,start)
  })
  caseOf("T115.2 row 11 Title Start and Wait survive device changes and reload",async()=>{
    const p=await timingTitle(width,"edit")
    await timingEdit(p)
  })
  for(const destination of ["Button Wait","Button Content"] as const)
    caseOf("T115.2 row 11 late Title refusal while editing "+destination,async()=>
      lateRefusal(await timingTitle(width,"edit"),destination))
  for(const view of ["Answers table","Answer toast"] as const){
    caseOf("T115.3 row 9 late section Save keeps the edit in "+view,async()=>lateSectionSave(width,view))
    caseOf("T115.3 row 9 lost name conflicts with another window's label during retry in "+view,async()=>lateSectionSave(width,view,true))
    caseOf("T115.2 row 11 late Title Wait keeps "+view,async()=>nestedTiming(width,view,true))
    caseOf("T115.2 row 11 late Title Wait keeps focus before typing in "+view,async()=>nestedTiming(width,view,false))
  }
  caseOf("T115.3 row 9 lost name with Medium spacing allows the next name",async()=>retryName(await live(width)))
  caseOf("T115.2 row 1 Shortest password refuses incomplete and out-of-range numbers",async()=>passwordMinimum(width))
  caseOf("T115.2 row 11 restore stored Wait while writes still fail",async()=>{
    const p=await timingTitle(width,"stored")
    await jumpToTiming(p)
    await timingDevice(p,false)
    await restoreWait(p,"1.9")
  })
  caseOf("T115.2 row 11 restore displayed zero Wait over inactive 0.9s delay while writes still fail",async()=>{
    const p=await timingTitle(width,"show")
    const title=stored(p).content.components[1]
    same([title.props.dyn.motion.delay_s,title.look.headline["motion.in.start"]],[.9,"show"],"inactive stored delay")
    await jumpToTiming(p)
    await timingDevice(p,false)
    await restoreWait(p,"0")
  })
  caseOf("T115.3 row 9 restore stored Corners while writes still fail",async()=>restoreCorners(await live(width)))
  for(const kind of ["Style","Timing"] as const)
    caseOf("T115.2 row 1 pressed Desktop in "+kind,async()=>{
      const p=kind==="Timing" ? await timingTitle(width,"edit") : await live(width)
      if(kind==="Timing"){ await jumpToTiming(p); await timingDevice(p,true) }
      else await cardStyle(p,1)
      const device=kind==="Timing" ? desktopTiming(p) : visible(await reveal(p,"Corners"),"[data-look-desktop]").first()
      if(await device.getAttribute("aria-pressed")!=="true")await device.click()
      await idlePaint(p)
      await proveFault(p,"Look","fill pressed "+kind+" Desktop navy","pressed Desktop colours",device,e=>{
        const old=e.style.cssText
        e.style.setProperty("background","#1b3a5c","important")
        return ()=>{e.style.cssText=old}
      },()=>pressedDesktop(device))
      noSaves(p)
    })
  sampleCase("T115.2 row 1 Exit offer Style funnel actions share a row with 8px spare","Exit offer","Style",async p=>{
    await awaitLooks(p)
    await unfoldAll(p)
    const row=visible(area(p),'[data-insp-control="part-exit-offer/style/look-for-the-whole-funnel"]')
    const pair=visible(row,"button")
    same(await pair.count(),2,"Look Exit offer funnel action pair")
    const measure=async()=>same(await area(p).evaluate(funnelActions,[]),[],"Look funnel actions")
    await proveFault(p,"Look","wrap Reset to theme","funnel actions wrap",pair.last(),e=>{
      const old=e.style.cssText
      e.style.setProperty("transition","none","important")
      e.style.setProperty("transform","translateY(110%)","important")
      return ()=>{
        e.style.removeProperty("transform")
        e.getBoundingClientRect()
        e.style.cssText=old
      }
    },measure)
    await idlePaint(p)
    await proveFault(p,"Look","leave only 7px after the funnel actions","funnel actions right space",row,e=>{
      const buttons=[...e.querySelectorAll("button")].filter(b=>b.getBoundingClientRect().width>0)
      const old=buttons.map(b=>b.style.cssText)
      const shift=e.getBoundingClientRect().right-buttons[1].getBoundingClientRect().right-7
      for(const b of buttons){
        b.style.setProperty("transition","none","important")
        b.style.setProperty("transform","translateX("+shift+"px)","important")
      }
      return ()=>{
        for(const b of buttons)b.style.removeProperty("transform")
        e.getBoundingClientRect()
        buttons.forEach((b,i)=>{b.style.cssText=old[i]})
      }
    },measure)
    await idlePaint(p)
    await measure()
  })
  caseOf("T115.3 row 9 delayed Corners Reset preserves focused Text size",async()=>resetFocus(await live(width)))
  caseOf("T115.2 row 11 unread Timing times out in 15 seconds",async()=>timingTimeout(await timingTitle(width,"edit")))
  caseOf("T115.2 row 11 pending Wait is shared and undoable immediately",async()=>pendingHistory(await timingTitle(width,"edit")))
  caseOf("T115.2 row 11 refused Wait stays out of Style and Checks Fix returns to it",async()=>timingChecks(await timingTitle(width,"edit")))
  caseOf("T115.2 row 10 timeline keeps full names with identical prefixes",async()=>longTimeline(width))
  caseOf("T115.2 row 11 failed Desktop read cannot reset Phone",async()=>failedDesktop(await timingTitle(width,"edit")))
  caseOf("T115.3 row 9 focused original Card field survives its read",async()=>focusedCard(await live(width)))
  caseOf("T115.3 row 9 combined refusal finds the named setting",async()=>namedRefusal(await live(width)))
  caseOf("T115.2 row 11 late Title read while typing Wait",async()=>lateTiming(await timingTitle(width,"edit")))
  caseOf("T115.2 row 11 last Wait wins across two Timing openings",async()=>lateTiming(await timingTitle(width,"edit"),true))
  caseOf("T115.2 row 11 first Desktop press while changing Wait",async()=>directDesktop(await timingTitle(width,"edit")))
  for(const mode of ["aborted","cut"] as const)
    caseOf("T115.2 row 11 classic Timing after "+mode+" read",async()=>classicTiming(await timingTitle(width,"edit",true),mode))
  caseOf("T115.2 row 11 refused Title Start has its name beside the marker",async()=>
    refusedTiming(await timingTitle(width,"edit"),"Start",true))
  for(const setting of ["Start","Wait"] as const) caseOf("T115.2 row 11 refused Title "+setting+" returns to Timing",async()=>
    refusedTiming(await timingTitle(width,"edit"),setting))
  sampleCase("T115.2 row 10 Starts only links to Timing","Title","Animation",startsLink)
  caseOf("T115.3 row 1 opening live settings leaves storage and visitor unchanged",async()=>{
    const place = await makeLive(false), p = await studio(width,place,"live")
    try {
      await load(p)
      const before = await record(p,"before")
      for (const target of ["Card 1","Card 2","Button"] as const) {
        await targetStyle(p,target); await unfoldAll(p); onePlace(await settings(p))
      }
      noSaves(p)
      same(p.place.sec,place.sec,"live section id")
      const after = await record(p,"after")
      same(after.store,before.store,"opened live section")
      check(after.image.equals(before.image),"visitor picture changed",[before.styles,after.styles])
    } finally { await p.context().close() }
  })
  caseOf("T115.3 row 2 changed and inherited Card settings", async () => {
    const p = await live(width), before = await record(p,"before")
    for (const card of [1, 2]) {
      await cardStyle(p, card)
      await checkCard(p, card === 1 ? "Medium" : "13", card === 1 ? "1" : "2", card === 2)
    }
    same((await record(p,"after")).store,before.store,"opening cards")
  })
  const edits: [number,Target,Device,string,number][] = [[6,"Card 1","Phone","Inner space",32]]
  for (const t of ["Card 1","Card 2","Button"] as const) edits.push([3,t,"Phone","Corners",17])
  for (const d of ["Phone","Desktop"] as const) edits.push([4,"Card 1",d,"Top padding",3],[5,"Card 1",d,"Top padding",16])
  for (const [row,target,device,label,n] of edits) caseOf(`T115.3 row ${row} ${target} ${device} ${label} ${n}`,async()=>{
    const p = await live(width,row===6), before = await record(p,"before")
    await targetStyle(p,target,device)
    if (row===6) await choose(p,label,"Large")
    else await changeStyle(p,label,row===5 ? 3 : n)
    await saveReload(p)
    await targetStyle(p,target,device)
    if (row===5) { onlyStored(p,before.store,target,label,3,device); await changeStyle(p,label); await saveReload(p); await targetStyle(p,target,device) }
    if (row===3 || row===6) await oneValue(p,label,row===6 ? "Large" : "17")
    await verifyChange(p,before,target,label,n,device)
  })
  for (const correct of [false, true]) caseOf("T115.3 row " + (correct ? 8 : 7) + " invalid border" + (correct ? " corrected" : ""), async () => {
    const p = await live(width), before = (await record(p,"before")).store
    await cardStyle(p,1); await changeStyle(p,"Border width",99); await invalidSave(p)
    await oneValue(p,"Border width","99"); same(stored(p),before,"invalid edit stored")
    if (correct) {
      await changeStyle(p,"Border width",3); await saveReload(p); await cardStyle(p,1)
      await oneValue(p,"Border width","3"); onlyStored(p,before,"Card 1","Border width",3)
    }
    await record(p,"after")
  })
  for (const mode of ["late","cut"] as const) caseOf("T115.3 row 9 "+mode+" reply",async()=>{
    const p = await live(width), before = await record(p,"before")
    await raceCards(p,mode); await oneValue(p,"Corners","13"); same((await record(p,"after")).store,before.store,"late read")
  })
  caseOf("T115.3 row 10 double Save asks once and waits",async()=>{
    const p = await live(width), before = (await record(p,"before")).store
    await askTwice(p); same(stored(p),before,"before approval")
    // The picker can ask for an example without saving. Use the actual
    // approved section write as the break in the same observation window.
    p.sent.push({method:"POST",path:API+"/dyn/l1/variables/example?quote_id="+p.place.quote,status:200,body:"{}"})
    try { noSaves(p) } finally { p.sent.pop() }
    await approve(p)
    if(width===1280){
      const path=API+"/sections/"+p.place.sec
      let red=""
      try { noSaves(p) } catch(error) { red=String(error) }
      check(red.includes("unexpected save") && red.includes(path),"noSaves missed the approved section write",red)
      design.noteBreak("Side panel","1280 real section save","unexpected save "+path)
    }
    onlyStored(p, before, "Card 1", "Corners", 17); await record(p,"after")
  })
  caseOf("T115.4 row 3 toggle Spacing",async()=>{
    const p = await live(width); await cardStyle(p,1); await folded(p,"Spacing",true)
    const before = await fieldsIn(entry(p))
    for (const closed of [false,true]) { await toggle(p,"Spacing"); await folded(p,"Spacing",closed) }
    same(await fieldsIn(entry(p)),before,"Spacing changed values"); noSaves(p)
  })
  sampleCase("T115.4 row 4 Back to same Choice","Choice","Content",async p=>{
    const before = await question(p)
    await answers(p); await button(area(p),/^‹?\s*Back\b/i).click()
    same(await question(p),before,"original Choice")
  })
  caseOf("T115.4 row 5 save with Spacing closed",async()=>{
    const p = await live(width); await cardStyle(p,1); await changeStyle(p,"Top padding",7)
    await toggle(p,"Spacing"); await folded(p,"Spacing",true); await saveReload(p)
    await cardStyle(p,1); await toggle(p,"Spacing"); await oneValue(p,"Top padding","7")
  })
  for (const part of ["part-checkout","part-addon-offer"]) {
    caseOf("T115.4 row 2 "+keyOf(part)+" message height settles without field-sizing",async()=>fallbackMessages(width,part))
    sampleCase("T115.4 row 2 "+keyOf(part)+" whole message lines after blur",part,"Content",async p=>{
      await unfoldAll(p)
      const field = messageBox(p)
      check(await field.isVisible(),part+" missing messages",await seen(area(p)))
      const issues:design.Finding[] = []
      const wrapped = "Check your details before trying again."
      const five = Array(5).fill("Message glyphs").join("\n")
      let previousHeight=0
      for (const message of [wrapped,five]) {
        await field.fill(message)
        await caret(field,message.length)
        await field.press("Tab")
        await idlePaint(p)
        same(await field.inputValue(),message,part+" message after blur")
        await field.scrollIntoViewIfNeeded()
        await design.picture(p,"panel-"+keyOf(part)+"-texts-"+(message===five ? "five-lines" : "wrapped"))
        issues.push(...await panelText(p,panel))
        const measure=async()=>{
          const metrics=await field.evaluate(messageMetrics)
          check(!metrics.focused && !metrics.top && !metrics.end && !metrics.overflow &&
            (message!==five || metrics.height>previousHeight && metrics.lines>=4.95),
            "Phone and computer "+part+" whole message after blur",{previousHeight,metrics})
          return metrics.height
        }
        if(message===five) await proveFault(p,"Phone and computer","cut fifth line of "+part,"whole message after blur",field,e=>{
          const style=e.style.cssText
          e.style.cssText+=";height:60px!important;max-height:60px!important;min-height:0!important;line-height:15.5px!important;overflow:auto!important"
          return ()=>{e.style.cssText=style}
        },async()=>{await measure()})
        else previousHeight=await measure()
        if(message===five) await proveFault(p,"Phone and computer","mask final line of "+part,"painted lines",field,e=>{
          const style=e.style.cssText
          e.style.setProperty("clip-path","inset(0 0 25% 0)","important")
          return ()=>{e.style.cssText=style}
        },()=>paintedLines(field))
      }
      same(issues,[],part+" messages")
    })
  }
  sampleCase("T115.4 row 2 Loading messages insert into the second box","part-loading-steps","Content",async p=>{
    await unfoldAll(p)
    const group=visible(area(p),'[data-insp-control*="/changing-messages-"]').first()
    const targets=visible(area(p),'select[aria-label="Insert value into"]')
    same(await group.locator('input:not([type=hidden]),textarea').filter({visible:true}).count(),0,"empty Loading messages")
    same(await targets.count(),0,"Controls Insert value into with no messages")
    const add=button(group,/add|^\+$/i)
    for(let i=0;i<2;i++){
      await add.click()
      const box=visible(group,'input:not([type=hidden]),textarea').nth(i)
      await box.fill("Message "+(i+1))
      await box.press("Tab")
    }
    await idlePaint(p)
    same(await targets.count(),0,"Controls shared Loading destination")
    const boxes=visible(group,'input:not([type=hidden]),textarea')
    const inserts=visible(group,'button').filter({hasText:/^\s*\{\s*\+\s*\}\s*$/})
    same(await inserts.count(),2,"Controls Loading insert pairs")
    same(await visible(group,"button").filter({hasText:exact("Format")}).count(),2,"Controls Loading Format pairs")
    same(await visible(area(p),"button,label,select,summary").filter({hasText:/^\s*(?:Insert value into|\+ Variable|Pick a value|Format of a value|\+ Value)\b/i}).allInnerTexts(),[],"Controls obsolete Loading picker")
    await caret(boxes.nth(1),8)
    const catalogue=p.waitForResponse(r=>new URL(r.url()).pathname.endsWith("/dyn/variables") && r.ok())
    await inserts.nth(1).click()
    const first=visible(p,"[data-dyn-var-list] button:enabled").first()
    await first.waitFor()
    const {label,screen}=await first.evaluate((e:any)=>({
      label:e.firstChild.textContent.split(" · ")[0].trim(),screen:e.querySelector(".var-screen")?.textContent || ""
    }))
    const groups=(await (await catalogue).json()).groups
    const offered=groups.flatMap((g:Obj)=>g.items).filter((item:Obj)=>item.label===label && (item.screen || "")===screen)
    check(offered.length,"Loading value missing from picker response",{label,screen})
    await first.click()
    await idlePaint(p)
    const inserted=await boxes.nth(1).inputValue()
    const token=inserted.slice(8,-1)
    const ref=token.match(/^\{\{v:([^}]+)\}\}$/)
    if(ref){
      const spans=JSON.parse(await boxes.nth(1).getAttribute("data-dyn-spans") || "{}")
      same(spans[ref[1]!]?.var,offered[0].id,"Controls first offered Loading variable")
    }else same(token.toLowerCase(),"{"+label.toLowerCase()+"}","Controls first offered value at caret")
    const measure=async()=>same(await boxes.evaluateAll((els:any[])=>els.map(e=>e.value)),
      ["Message 1","Message "+token+"2"],"Controls second Loading message")
    await proveFault(p,"Controls","insert into first Loading message","second Loading message",group,e=>{
      const fields=[...e.querySelectorAll("input:not([type=hidden]),textarea")].filter(x=>x.checkVisibility())
      const [a,b]=fields.map(f=>f.value)
      fields[0].value=b.slice(0,-1)+"1";fields[1].value="Message 2"
      return ()=>{fields[0].value=a;fields[1].value=b}
    },measure)
    same((await panelText(p,panel)).filter(f=>/text tools|one \{\+\}|step actions|value type/.test(f.says)),[],"Loading message spacing")
  })
  caseOf("T115.4 row 2 long answer in message label",async()=>{
    const p=await windowFor(width,placeOf("long_toast"),"long_toast")
    await selectPart(p,"Answer toast","Content")
    await toastLabels(p,[longAnswer,"2 m"])
    noSaves(p)
  })
  for (const screen of Object.keys(screens) as Screen[]) describe(screen, () => {
    let page: Studio, failure: unknown, baseline: design.Finding[]
    beforeAll(async () => {
      try {
        page = await openScreen(width, screen)
        baseline = await panelDesign(page,regionOf(screen))
      } catch (err) { failure = err }
      if (current) await design.picture(current, screen)
      if (page && (screen==="panel-section-all" || screen==="panel-style")) {
        await area(page).evaluate((e:any)=>{
          e.scrollIntoView({block:"end"})
          for(const x of [e,...e.querySelectorAll("*")]) if(x.scrollHeight>x.clientHeight && x.checkVisibility()) x.scrollTop=x.scrollHeight
        })
        await design.picture(page,screen+"-end")
        await area(page).evaluate((e:any)=>{
          for(const x of [e,...e.querySelectorAll("*")]) if(x.scrollTop) x.scrollTop=0
          if(e.ownerDocument.defaultView.innerWidth<900) e.scrollIntoView({block:"start"})
        })
      }
    }, 30_000)
    for (const rule of Object.keys(faults) as Rule[]) caseOf(`Design ${rule} ${screen} ${width}`, async () => {
      check(page && baseline, rule + " opening " + screen, String(failure))
      const measure = () => inspect(page, screen, rule, baseline)
      if(width===1280) await proveBreak(page, screen, rule, measure)
      await measure()
    })
    if(screen==="panel-show-when")caseOf("T115.2 row 1 Show names the first visibility list",async()=>{
      const row=visible(area(page),'[data-insp-tab="Show when"] [data-insp-control$="/show-when"]').first()
      const name=visible(row,":scope>.form-label")
      same(await name.allInnerTexts(),["Show"],"Words Show caption")
      await proveFault(page,"Words","hide Show above Always","missing Show above visibility",name,hideProbe,async()=>{
        same((await panelText(page,panel)).filter(f=>f.says.includes("missing Show above visibility")),[],"Words")
      })
    })
    if(screen==="panel-content") caseOf("T115.3 row 1 rendered Button binding is reachable",async()=>{
      const root=area(page), key="part-button/content/label"
      const label=visible(root,'[data-insp-control="part-button/content/label"] [data-insp-input]').first()
      await proveFault(page,"One place","leave the binding but hide the Label field","unreachable Button label",label,hideProbe,async()=>{
        const shown=await root.evaluate(disclosedEditors,false)
        check(shown.includes(key),"One place unreachable Button label",shown)
      })
    })
    if(screen==="panel-answers") caseOf("T115.3 row 1 both rendered answer labels remain reachable",async()=>{
      const root=area(page),labels=visible(root,'[data-choice-field="label"]')
      same(await labels.count(),2,"Both rendered answer labels")
      const read=async()=>(await root.evaluate(disclosedEditors,false)).filter(key=>/ field \d+ label$/.test(key))
      const before=await read()
      same(before.length,2,"Two separate answer bindings")
      await proveFault(page,"One place","hide just the second answer field","missing bindings",labels.nth(1),hideProbe,
        async()=>compareInventory({answers:before},{answers:await read()}))
    })
    if(screen==="panel-style")for(const [key,title,markup] of [
      ["names","unnamed setting",'<div data-look-key="probe"><span data-part-caption style="display:none!important">Size</span><input aria-label="Size"></div>'],
      ["edges","control beyond panel",'<button style="transform:translateX(500px)!important">Upload</button>'],
      ["grounds","shaded fieldset",'<fieldset style="background:#eee!important"><legend>Place</legend><select><option>Left</option></select></fieldset>'],
      ["actions","navy action",'<button style="background:#1b3a5c!important;color:white!important">Reset</button>'],
      ["aligned","misaligned last action",'<div style="display:flex!important;width:100%!important"><span data-part-name>Goal</span><button>Outline</button><button style="margin-right:30px!important">Move right</button></div>']
    ] as const)caseOf("T115.2 row 1 detect "+title,async()=>{
      const measure=async()=>same((await panelText(page,panel)).filter(f=>f.says.startsWith(key+" ")),[],"Look "+title)
      await measure()
      if(width!==1280)return
      const tab=visible(area(page),'[data-insp-tab="Style"]').first()
      const probe=await tab.evaluateHandle((tab:any,html:string)=>{
        const node=tab.ownerDocument.createElement("div")
        node.innerHTML=html;tab.prepend(node);return node
      },markup)
      try{
        const hit=(await panelText(page,panel)).find(f=>f.says.startsWith(key+" "))
        check(hit,"Look missed "+title,key)
        design.noteBreak("Look","1280 "+title,"Look "+hit.says)
      }finally{await probe.evaluate(e=>e.remove());await probe.dispose()}
    })
    if(screen==="panel-content" || screen==="panel-toast")caseOf("T115.2 row 1 last control before After",async()=>{
      const fold=visible(area(page),"details.lg-insp-group").filter({has:page.locator("summary").filter({hasText:exact("After")})}).last()
      await probeGap(page,fold,"before fold gap",async()=>same((await panelText(page,panel))
        .filter(f=>f.says.startsWith("before fold gap")),[],"Look"))
    })
    if(screen==="panel-style" || screen==="panel-folds")caseOf("T115.2 row 1 Corners shortcut to pixels",async()=>{
      const input=visible(area(page),'[data-look-key="box.corners.all"] input[type=number]').first()
      await probeGap(page,input,"shortcut to number gap",async()=>same((await panelText(page,panel))
        .filter(f=>f.says.startsWith("shortcut to number gap")),[],"Look"))
    })
    if(screen==="panel-style")caseOf("T115.4 row 1 zero scroll on closed Card",async()=>{
      await proveFault(page,"Minimal","allow four pixels of Card scroll","Minimal fit",area(page),e=>{
        const old=e.style.cssText
        const height=e.getBoundingClientRect().height
        e.style.setProperty("box-sizing","border-box","important")
        e.style.setProperty("min-height","0","important")
        e.style.setProperty("max-height",(height-4)+"px","important")
        const spacer=e.ownerDocument.createElement("div")
        e.append(spacer)
        spacer.style.cssText="display:block!important;flex:none!important;height:0!important"
        const missing=e.clientHeight+4-(spacer.getBoundingClientRect().top-e.getBoundingClientRect().top-e.clientTop+e.scrollTop)-
          parseFloat(e.ownerDocument.defaultView.getComputedStyle(e).paddingBottom)
        spacer.style.setProperty("height",Math.max(0,missing)+"px","important")
        return ()=>{spacer.remove();e.style.cssText=old}
      },()=>fit(page,panel))
    })
    if(screen==="panel-style") caseOf("T115.2 row 1 closed fold height and padding",async()=>{
      await awaitLooks(page)
      const more=visible(area(page),"details:not([open])>summary,[data-look-tab-toggle][aria-expanded=false],button[data-insp-fold][aria-expanded=false]")
        .filter({hasText:exact("More")}).last()
      await proveFault(page,"Look","increase closed fold padding","closed fold height",more,e=>{
        // Match readSize's line-to-line box, including the native details frame.
        const fold=e.tagName==="SUMMARY" ? e.parentElement : e
        const old=fold.style.cssText
        fold.style.setProperty("padding-block","14px","important")
        fold.style.setProperty("min-height","45px","important")
        return ()=>{fold.style.cssText=old}
      },async()=>same((await area(page).evaluate(readSize)).folds,[],"Look closed fold height"))
    })
    if(screen==="panel-style") caseOf("T115.4 row 1 closed Card includes all of More",async()=>{
      const more=visible(area(page),"summary,[data-insp-fold],[data-look-tab-toggle],[data-design=fold]").filter({hasText:exact("More")}).last()
      const measure=async()=>{
        const state=await more.evaluate((e:any,selector:string)=>{
          const panel=e.closest(selector), frame=panel.getBoundingClientRect(),box=e.getBoundingClientRect()
          const top=box.top-frame.top+panel.scrollTop,bottom=top+box.height
          let clipped=false
          for(let p=e.parentElement;p && p!==panel;p=p.parentElement){
            if(/auto|scroll|hidden|clip/.test(e.ownerDocument.defaultView.getComputedStyle(p).overflowY)){
              const r=p.getBoundingClientRect()
              clipped ||= box.bottom>r.bottom+1 || box.top<r.top-1
            }
          }
          return {top,bottom,clipped,open:e.parentElement.open || e.ariaExpanded==="true",inside:frame.height}
        },panel)
        check(!state.open && !state.clipped && state.top>=0 && state.bottom<=Math.min(height(width),state.inside),"Minimal More outside closed Card",state)
        await fit(page,panel)
      }
      await proveFault(page,"Minimal","move More past the bottom of Card","More outside closed Card",more,e=>{
        const old=e.style.cssText
        e.style.setProperty("transform","translateY(950px)","important")
        return ()=>{e.style.cssText=old}
      },measure)
    })
    if(screen==="panel-style") caseOf("T115.3 row 1 missing every preset is detected",async()=>{
      await awaitLooks(page)
      const target=await presetRow(page,"Background")
      const measure=async(plant:boolean)=>{
        const {names}=await target.evaluate(readPreset,plant)
        choiceCoverage([{id:"part-card/style/background",choices:names}])
      }
      await measure(false)
      if(width!==1280)return
      let red=""
      try{await measure(true)}catch(e){red=String(e)}
      check(red.includes("One place lost choices") && red.includes('"seen":[]'),"One place missed empty every Background alternative",red)
      design.noteBreak("One place","1280 empty every Background alternative",red)
      await measure(false)
    })
    if(screen==="panel-content") caseOf("T115.3 row 1 visitor draft stays identical",async()=>{
      const before=await visitorDraft(page)
      await proveFault(page,"One place","change a Text line only in the rendered draft","visitor draft changed",area(page),e=>{
        const api=e.ownerDocument.defaultView.__LG_INSPECTOR__.studio, original=api.draftSection
        api.draftSection=function(){
          const copy=JSON.parse(JSON.stringify(original.call(this)))
          copy.content.components.find((n:any)=>n.type==="TextBlock").props.text="Changed behind the inspector"
          return copy
        }
        return ()=>{api.draftSection=original}
      },async()=>sameVisitor(before,await visitorDraft(page)))
    })
    if(screen==="panel-content") caseOf("T115.3 row 1 compare base catalogue and stored bindings",async()=>baseInventory(page))
    if(screen==="panel-content") caseOf("T115.2 row 2 one text tool pair per field",async()=>{
      const pair=visible(area(page),"[data-l1-format-button]").first()
      check(await pair.isVisible(),"Controls missing Format",await seen(area(page)))
      await proveFault(page,"Controls","duplicate Format","one {+} and Format",pair,e=>{
        const duplicate=e.cloneNode(true)
        e.after(duplicate)
        return ()=>duplicate.remove()
      },async()=>same((await panelText(page,panel)).filter(f=>f.rule==="Controls"),[],"Controls tool pairs"))
    })
    if(screen==="panel-toast") caseOf("T115.4 row 2 friendly unnamed Question",async()=>{
      const question=visible(area(page),"select").filter({has:page.locator("option:checked").filter({hasText:/this screen/i})})
      const read=async()=>same(await question.evaluateAll((selects:any[])=>selects.map(e=>e.selectedOptions[0]?.label)),
        ["Answers (this screen)"],"Words unnamed Question")
      await proveFault(page,"Words","expose internal Question type","unnamed Question",question,e=>{
        const option=e.selectedOptions[0],old=option.label
        option.label="ButtonAnswerGroup (this screen)"
        return ()=>{option.label=old}
      },read)
    })
    if(screen==="panel-toast") caseOf("T115.4 row 2 message labels name each answer",async()=>toastLabels(page,["1 m","2 m"]))
    if(screen==="panel-section-colours" || screen==="panel-section-all")
      caseOf("T115.2 row 6 Theme fits the "+screen+" boxes",async()=>paletteNames(page,screen))
    if(screen==="panel-folds") caseOf("T115.4 row 2 a dot names its setting",async()=>{
      await proveFault(page,"Words","leave a dot beside an unnamed control","dot without setting name",area(page),e=>{
        const row=e.ownerDocument.createElement("div")
        row.dataset.lookKey="test"
        row.innerHTML='<span data-here-dot>●</span><input><button>Reset</button>'
        e.prepend(row)
        return ()=>row.remove()
      },async()=>same((await panelText(page,panel)).filter(f=>f.says.includes("dot without setting name")),[],"Words"))
    })
    if(screen==="panel-section-timing") caseOf("T115.2 row 1 Timing reorder clearance",async()=>{
      await openTimingParts(page)
      const rows=visible(area(page),"li[draggable=true]").filter({has:page.locator('button[aria-label^="Move "]')})
      check(await rows.count()>1,"Timing needs reorder rows",await seen(area(page)))
      await probeGap(page,rows.nth(1),"Timing reorder gap",async()=>same((await panelText(page,panel))
        .filter(f=>/^Timing (reorder|arrows)/.test(f.says)),[],"Look timing arrows"))
    })
    if(screen==="panel-section-timing") caseOf("T115.2 row 1 Timing arrows use button padding",async()=>{
      await openTimingParts(page)
      const up=visible(area(page),"li[draggable=true] button").first()
      await proveFault(page,"Look","shrink Timing arrows to 2 by 8","Timing arrow padding",up,e=>{
        const old=e.style.cssText
        e.style.setProperty("padding","2px 8px","important")
        return ()=>{e.style.cssText=old}
      },async()=>same((await panelText(page,panel)).filter(f=>f.says.includes("Timing arrow padding")),[],"Look"))
    })
    if(screen==="panel-section-timing") caseOf("T115.2 row 1 compact Button wait",async()=>{
      const wait=visible(area(page),'[data-insp-tab="Timing"] [data-insp-control$="/wait-after-the-button-appears"] input:not([type=hidden])')
      check(await wait.isVisible(),"Timing missing Button wait",await seen(area(page)))
      await proveFault(page,"Look","stretch Button wait","Button wait not compact",wait,e=>{
        const old=e.style.cssText
        e.style.setProperty("min-width","230px","important")
        return ()=>{e.style.cssText=old}
      },async()=>same((await panelText(page,panel)).filter(f=>f.says.includes("Button wait not compact")),[],"Look"))
    })
    if(screen==="panel-folds") caseOf("T115.3 row 1 distinct settings in each fold",async()=>{
      await proveFault(page,"One place","two Width labels in Size","duplicate fold row",area(page),e=>{
        const probe=e.ownerDocument.createElement("details")
        probe.open=true
        probe.innerHTML='<summary>Size</summary>'+('<div data-look-key="test"><span>Width</span><input></div>').repeat(2)
        e.prepend(probe)
        return ()=>probe.remove()
      },async()=>same((await panelText(page,panel)).filter(f=>f.says.includes("duplicate fold row")),[],"One place"))
    })
    if(screen==="panel-style") caseOf("T115.2 row 1 exact numbers with units are bold",async()=>{
      const num=visible(await reveal(page,"Corners"),'input[type=number],input[inputmode=decimal],input[inputmode=numeric]').first()
      check(await num.isVisible(),"Look missing exact Corners",await seen(area(page)))
      await proveFault(page,"Look","make exact Corners regular","unit number",num,e=>{
        const old=e.style.cssText
        e.style.setProperty("font-weight","400","important")
        return ()=>{e.style.cssText=old}
      },async()=>same((await panelText(page,panel)).filter(f=>f.says.includes("unit number")),[],"Look"))
    })
    if(screen==="panel-content") caseOf("T115.2 row 1 vertical spacing inside settings and folds",async()=>{
      const names=["fold","setting","list item","control","label to bar","label to box","above label",
        "side controls","side buttons","hint","lock hint","tiles","list action","text tools"]
      await checkNeighbours(page,names)
    })
    if(screen==="panel-content") caseOf("T115.2 row 1 space between actions",async()=>{
      await proveFault(page,"Look","two actions touching","button gap",area(page),e=>{
        const probe=e.ownerDocument.createElement("div")
        probe.style.cssText="display:flex!important;gap:0!important"
        probe.innerHTML='<button style="margin:0!important">Test one</button><button style="margin:0!important">Test two</button>'
        e.prepend(probe)
        return ()=>probe.remove()
      },async()=>same((await panelText(page,panel)).filter(f=>f.says.includes("button gap")),[],"Look"))
    })
    if(screen==="panel-folds") caseOf("T115.3 row 1 every Different here role is reachable",async()=>roleProbe(page))
    if(screen==="panel-section-timing") caseOf("T115.1 row 7 keep Timing on second press",async()=>{
      const btn=editorTabs(page).filter({hasText:exact("Timing")})
      await btn.click();await activeTab(page,"Timing")
      await btn.click();await idlePaint(page)
      await proveFault(page,"Side panel","clear Timing selection","selected tabs",btn,e=>{
        e.setAttribute("aria-selected","false");return ()=>e.setAttribute("aria-selected","true")
      },async()=>{await activeTab(page,"Timing");noSaves(page)})
    })
    if (screen !== "section-layers") caseOf(`Design Phone and computer ${screen} ${width} states`, async () => {
      check(page, "opening " + screen, String(failure))
      await panelStates(page, screen)
    })
    if(screen==="panel-answers") caseOf("T115.4 row 2 empty answer corrected at its Label",async()=>localLabel(page))
    if(screen==="panel-answers") caseOf("T115.4 row 2 answer details remain accessible",async()=>{
      await unfoldAll(page)
      const small=visible(area(page),'[data-choice-field="subtitle"],[data-insp-control$="/small-line-under-the-label"]').first()
      const measure=async()=>{
        check(await small.isVisible(),"Minimal missing Small line",await seen(area(page)))
        verifyDetails("part-answers-table",new Set(await area(page).evaluate(reachableDetails)))
      }
      await proveFault(page,"Minimal","hide answer small lines","missing Small line",area(page),e=>{
        const fields=[...e.querySelectorAll('[data-choice-field="subtitle"],[data-insp-control$="/small-line-under-the-label"]')]
        const styles=fields.map(f=>f.style.cssText)
        fields.forEach(f=>f.style.setProperty("display","none","important"))
        return ()=>fields.forEach((f,i)=>{f.style.cssText=styles[i]})
      },measure)
    })
    if(screen==="panel-answers") caseOf("T115.2 row 2 answer picture tools follow the kind",async()=>answerPictures(page))
    if(screen==="panel-account") caseOf("T115.2 row 1 table headings and unframed Fields table",async()=>tableAppearance(page))
    if(screen==="panel-account") caseOf("T115.4 row 2 account labels fit Morning",async()=>accountLabels(page))
  })
})
const longAnswer="Twenty four letters plus several more"
function groupedFixture() {
  const fixture = structuredClone(sample)
  const single = new Set([...Object.values(screens).map(([part]) => idOf(part)), ...viewEntries,
    "part-text", "part-timer", "part-plan-cards", "part-checkout", "part-addon-offer", "part-in-page-progress"])
  const leaders = new Map<number, string>()
  for (const [index, id] of samples.entries()) {
    const source = fixture.screens.find(x => x.entry === id)!
    const node = (source.section.content_json as Obj).components[1]
    const group = Math.floor(index / groupSize)
    if (!single.has(id) && !leaders.has(group)) leaders.set(group, id)
    const screen = single.has(id) ? id : leaders.get(group)!
    location.set(id, { screen, qid: node.question_id })
    if (screen === id) continue
    const parent = fixture.screens.find(x => x.entry === screen)!
    const siblings = (parent.section.content_json as Obj).components as Obj[]
    siblings.splice(siblings.length - 1, 0, node)
    fixture.screens.splice(fixture.screens.indexOf(source), 1)
  }
  return fixture
}
beforeAll(async () => {
  s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true })
  for (const { section, entry } of sample.screens) {
    section.section_name = "Sample " + keyOf(entry).replaceAll("-", " ")
    const parts = (section.content_json as Obj).components as Obj[]
    for (const node of parts) if (node.type === "ContinueButton") (node.props ??= {}).label = "Continue"
    if (!parts.some(n => n.type === "TextBlock")) parts.splice(parts.length === 2 ? 2 : -1, 0, text("line_" + parts[0]!.question_id, "A short line"))
  }
  for (const [key,type,props] of [["step","StepIndicator",{steps:5,current:2}],["badge","ReassuranceBadge",{text:"Safe"}]] as const) {
    sample.screens.push({entry:key,section:{section_name:"Sample "+key,activity:"Sample",vertical:"Sample",headline_text:"Sample headline",
      status:"active",continue_mode:"button",content_json:{components:[text("line"+key,"A short line"),{type,question_id:key,props},go_on("next"+key)]}}})
  }
  const plain=structuredClone(sample.screens.find(x=>x.entry===titleEntry)!)
  plain.entry="plain_title"
  plain.section.section_name="Plain title"
  for(const node of (plain.section.content_json as Obj).components) node.question_id="plain_"+node.question_id
  const plainTitle=(plain.section.content_json as Obj).components[1]
  delete plainTitle.design_overrides.featureColor
  const band=structuredClone(plain)
  band.entry="band_title"
  band.section.section_name="Inherited band"
  for(const node of (band.section.content_json as Obj).components) node.question_id="band_"+node.question_id
  sample.screens.push(band)
  plainTitle.props.dyn.text_look.look="plain"
  sample.screens.push(plain)
  const longToast=structuredClone(sample.screens.find(x=>x.entry==="part-answer-toast")!)
  longToast.entry="long_toast"
  longToast.section.section_name="Long answer message"
  const toastNodes=(longToast.section.content_json as Obj).components
  for(const node of toastNodes) node.question_id="long_"+node.question_id
  toastNodes[1].choices[0].label=longAnswer
  toastNodes[1].internal_field="long_answer"
  sample.screens.push(longToast)
  ids = await loadFixture(async (method, path, body) => {
    if (path.startsWith("/variants/")) for (const page of (body as Obj).pages) page.name = "Sample " + keyOf(page.name).replaceAll("-", " ")
    const res = await s.ask(API + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    return { status: res.status, text: await res.text() }
  }, groupedFixture(), id => markOlderEngine(s.db as never, id))
  // Seed only the two settings. Supersede the sample's named colour, leaving its other design intact.
  s.db.prepare("UPDATE leadgen_sections SET design_overrides_json = ?, content_json = json_set(content_json, '$.components[1].design_overrides.featureColor', ?) WHERE public_id = ?")
    .run(JSON.stringify({ palette: { brand_primary: "#005CAB" } }), "#123456", ids.sections[titleEntry])
  s.db.prepare("UPDATE leadgen_sections SET design_overrides_json=?,content_json=json_set(content_json,'$.components[1].look',json(?)) WHERE public_id=?")
    .run(JSON.stringify({palette:{brand_primary:"#005CAB"}}),JSON.stringify({headline:{"text.colour":"#123456"}}),ids.sections.plain_title)
}, 180_000)
afterAll(async () => { await closeEditor(); await s?.close() }, 60_000)
// Same unshared first page as Lake. Store the original parts before attaching any new looks.
async function makeLive(older: boolean): Promise<Place> {
  const slug = "morning-" + ++serial, name = "Morning plan " + serial, tags = { activity: "Sample", vertical: "Sample" }
  const card = (id: string, props: Obj) => ({ type: "CardPanel", question_id: id, props, children: [text(id + "_text", "Safe")] })
  const a = card("first_card", older ? { padding: "s" } :
    { background: "wash", radius: "md", shadow: "sm", padding: "s", dyn: { card_border: "accent" } })
  const parts = [text("line", "A short line"), a, ...older ? [] : [card("second_card", {})],
    { ...go_on("next"), ...older ? {} : { design_overrides: { corners: "pill" } } }]
  const sec = await s.section(name, parts, tags)
  const last = await s.section("Finish " + serial, [text("done", "Done"), go_on("finish")], tags)
  const made = await s.send("POST", "/quotes", { quote_name:name, funnel_name:name, activity:tags.activity, verticals:[tags.vertical], status:"active" })
  const quote = made.public_id ?? made.quote.public_id, first = made.funnels[0], funnel = first.public_id, variant = first.variants[0].public_id
  await s.pages(variant, [sec, last])
  if (older) await markOlderEngine(s.db as never, funnel)
  else {
    const move = "/dyn/looks-move/" + funnel
    const { token } = await s.send("GET", move + "/compare")
    await s.send("POST", move, { token })
    same((await s.send("GET", "/funnels/" + funnel + "/engine")).dyn_engine, true, "before theme")
    const theme = await s.send("POST", "/themes", { ...sample.theme, name: name, looks: { info_card: { "box.border.width": 2 } } })
    await s.send("PUT", "/funnels/" + funnel + "/theme", { theme_json: { theme_id: theme.item.id } })
    s.db.prepare("UPDATE leadgen_sections SET content_json=json_set(content_json,'$.components[2].look',json(?)) WHERE public_id=?")
      .run(JSON.stringify({ info_card: { "box.corners.all": 13 } }), sec)
  }
  s.link("one", quote, slug)
  const usage = await s.send("GET", "/sections/" + sec + "/usage")
  check(usage.live_funnels === 1 && usage.usage.variants.some((v: Obj) => v.variant_public_id === variant), "one reachable live version", usage)
  same((await s.send("GET", "/funnels/" + funnel + "/engine")).dyn_engine, !older, "engine")
  return { sec, quote, funnel, slug, older }
}
async function caret(field:Locator,index:number){
  await field.focus()
  same(await field.evaluate((el:any,pos:number)=>{
    el.setSelectionRange(pos,pos)
    return [el.selectionStart,el.selectionEnd]
  },index),[index,index],"text insertion point")
}
const idlePaint = (p:Page)=>p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
async function load(p:Studio, reload=false) {
  p.sinceReload = p.sent.length
  if (reload) await p.reload({waitUntil:"load"})
  else {
    const url=new URL(editSection(p.place.sec,p.place.quote))
    if(p.opening==="destinations") url.searchParams.set("funnel",p.place.funnel)
    const from=Date.now(); await p.goto(url.href,{waitUntil:"load",timeout:60_000}); say("a window opened in "+(Date.now()-from)+" ms (the test allows 15000)"); (M.sum.opened??=[]).push(Date.now()-from)
  }
  await visible(p,"[data-outline-current-section]").first().waitFor()
  await p.evaluate("document.fonts.ready.then(()=>true)"); await idlePaint(p)
}
async function studio(width: Width, place: Place, opening: string): Promise<Studio> {
  const p = Object.assign(await editor(s, width), { place, wide: width, opening, neutral: [] as string[], sinceReload: 0 })
  p.setDefaultTimeout(60_000) // the case has 15_000: every step but the words may take longer here, or the measuring never gets to them
  await watchPage(p)
  await p.setViewportSize({ width, height: height(width) })
  await p.route(/\/media\/allparts\/right.webp/, r => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480"><rect width="720" height="480" fill="green"/></svg>' }))
  return p
}
async function windowFor(width: Width, place: Place, opening: string) {
  if (current && (current.wide !== width || current.opening === "live")) await closeEditor()
  const p = current ??= await studio(width, place, opening)
  Object.assign(p, { place, opening, neutral: [], sinceReload: p.sent.length })
  await load(p)
  return p
}
const live = async (w:Width, older=false)=>windowFor(w,await makeLive(older),"live")
const placeOf = (id: string): Place => ({ sec: ids.sections[id]!, quote: ids.quote, funnel: ids.funnel, slug: "" })
async function pick(width: Width, name: string, tab?: string, probeCanvas = false) {
  const id = location.get(idOf(name))?.screen ?? idOf(name)
  const p = await windowFor(width, placeOf(id), id)
  if (probeCanvas) await neutralCanvas(p, name)
  await selectPart(p, name, tab)
  return p
}
const reopen = (p:Studio)=>load(p,true)
const partRow = (p: Page, qid: string) => p.locator('[data-outline-qid="' + qid + '"] [data-outline-row]').first()
async function chooseRow(p: Studio, qid: string, expected: string) {
  await partRow(p,qid).click()
  await visible(area(p), '[data-insp-entry="' + expected + '"]').first().waitFor()
}
async function selectPart(p: Studio, name: string, tab?: string) {
  const id = idOf(name)
  if (name === "Section") {
    await visible(p, "[data-outline-current-section]").first().click()
    await visible(area(p), "[data-insp-entry=section-settings]").first().waitFor()
  } else {
    const qid = (["plain_title","band_title","long_toast"].includes(p.opening) ? undefined : location.get(id)?.qid) ?? String(stored(p).content.components[1].question_id)
    if (viewEntries.has(id)) {
      if (id === "part-answers-table" || id === "part-answer-toast") {
        await chooseRow(p, qid, "part-choice")
        const parent = partRow(p, qid)
        if (await parent.getAttribute("aria-expanded") === "false")
          await parent.locator("..").locator("[data-outline-toggle]").click()
      }
      await visible(p, '[data-outline-view="' + id + '"]').first().click()
      await visible(area(p), '[data-insp-entry="' + id + '"]').first().waitFor()
    } else await chooseRow(p, qid, ["step", "badge"].includes(id) ? "part-older" : id)
  }
  if (tab) await openTab(p, tab)
  else await idlePaint(p)
}
async function openTab(p:Studio, tab:string) {
  await editorTabs(p).filter({hasText:exact(tab)}).first().evaluate((el:any)=>el.click())
  await activeTab(p,tab)
}
const activeTab = async(p:Studio,tab:string)=>same((await visible(area(p),tabBtn+"[aria-selected=true]").allInnerTexts()).map(t=>t.trim()),[tab],"selected tabs")
function saveRequests(p: Studio) {
  return stores(p).filter(x => p.sent.indexOf(x) >= p.sinceReload &&
    !/\/validate-payload(?:\?|$)/.test(x.path) &&
    !(x.method === "POST" && x.path.split("?")[0] === API + "/dyn/l1/variables/example"))
}
function noSaves(p: Studio) {
  same(saveRequests(p), [], "unexpected save")
}
const exact = (label: string) => new RegExp("^\\s*" + label.replace(/[.*+?^$()|[\]\\]/g, "\\$&") + "\\s*$", "i")
const fold = (p: Page, label: string) => visible(area(p), "summary,button[aria-expanded]").filter({ hasText: exact(label) }).first()
async function toggle(p:Page,label:string) { await fold(p,label).click(); await idlePaint(p) }
async function folded(p: Page, label: string, closed: boolean) {
  same(await fold(p, label).evaluate((e: any) => e.tagName === "SUMMARY" ? !e.parentElement.open : e.getAttribute("aria-expanded") === "false"), closed, label + " folded")
}
async function showColours(p: Studio, all: boolean) {
  await selectPart(p, "Section", "Content")
  if (await editorTabs(p).filter({ hasText: exact("Colours") }).count()) await openTab(p, "Colours")
  else await toggle(p, "Colours")
  if (all) await toggle(p, "All 14 colours")
}
async function colours(width:Width, all:boolean) { const p = await pick(width,"Title"); await showColours(p,all); return p }
const hexRefusal = async (p:Page,inTable=true) => {
  const words=inTable ? "Like #005CAB" : "Six digits, like #005CAB"
  const refusal=area(p).getByText(exact(words)).filter({visible:true}).first()
  await refusal.waitFor()
  await refusal.evaluate((e:any)=>e.scrollIntoView({block:"center"}))
  await idlePaint(p)
  const shown=await refusal.evaluate((e:any)=>{
    const r=e.getBoundingClientRect(),doc=e.ownerDocument
    const range=doc.createRange()
    range.selectNodeContents(e)
    return new Set([...range.getClientRects()].filter(q=>q.width>1).map(q=>Math.round(q.top))).size===1 &&
      r.top>=0 && r.bottom<=doc.defaultView.innerHeight && e.contains(doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
  })
  await design.picture(p,inTable ? "panel-section-all-refused" : "panel-style-hex-refused")
  check(shown,"Words colour refusal out of sight",await seen(area(p)))
  same((await refusal.innerText()).trim(),words,"Words colour refusal")
}
async function question(p: Studio) {
  await visible(area(p), '[data-insp-entry="part-choice"]').first().waitFor()
  const picked = await visible(p, "[data-outline-qid][data-outline-selected], [data-outline-qid]:has([data-outline-selected])").first().getAttribute("data-outline-qid")
  check(picked, "no selected question", await seen(p.locator(layers)))
  return [picked, await fieldsIn(visible(area(p), "[data-insp-entry=part-choice]").first())]
}
async function answers(p:Studio) {
  const link = button(area(p),/Answers table/i)
  if (await link.isVisible()) await link.click()
  else await visible(p,'[data-outline-view="part-answers-table"]').first().click()
  await visible(area(p),"[data-insp-entry=part-answers-table]").first().waitFor()
}
async function fieldsIn(root: Locator) {
  return root.locator("input, textarea, select, [aria-pressed]").evaluateAll((els: any[]) =>
    els.map(e => [e.name, e.value, e.checked, e.getAttribute("aria-pressed")]))
}
const starts = (p: Page) => visible(area(p), "button,a,[role=link]").filter({ hasText: /^Starts\b.*Timing/i })
async function startsLink(p:Studio) {
  const words = await seen(area(p))
  check((words.match(/\bStarts\b/g) ?? []).length===1 && await starts(p).count()===1,"one Starts link",words)
  const css = await starts(p).evaluate((e:any)=>{ const s=e.ownerDocument.defaultView.getComputedStyle(e); return [s.color,s.borderTopWidth,s.backgroundColor] })
  same(css,["rgb(42, 93, 147)","0px","rgba(0, 0, 0, 0)"],"blue Starts link")
}
async function jumpToTiming(p: Studio) {
  await starts(p).click()
  await visible(area(p), "[data-insp-entry=section-settings]").first().waitFor()
  await idlePaint(p)
  const currentRow = await visible(area(p), '[data-l5-timeline-row][aria-current=true], [data-screen-timeline] :is([aria-current=true],[aria-selected=true])').allInnerTexts()
  check(currentRow.length === 1 && /Title|Sample headline/i.test(currentRow[0]!), "Timing on Title", [currentRow, await seen(area(p))])
}
const lookKeys:Record<string,string> = {Corners:"box.corners.all","Border width":"box.border.width","Top padding":"box.pad.top","Text colour":"text.colour"}
const labelSelector = ".form-label, label, legend, th[scope=row], [data-design=label], [data-look-key] > span:not([data-here-dot],[data-look-input])"
const colourSelector = "[data-studio-colour],[data-look-control=colour]"
const hexInput = "input:not([type]),input[type=text]"
async function colourBox(p:Studio, name:string) {
  const row = await reveal(p,name)
  const boxes = visible(row,colourSelector).filter({hasNot:p.locator(colourSelector)})
  same(await boxes.count(),1,"one colour box for "+name)
  return boxes
}
const options = "[aria-pressed]:not([data-look-desktop]), [role=radio], [data-insp-option]"
const editable = 'input:is(:not([type]),[type=text],[type=number],[type=search],[type=email],[type=url],[type=tel]),textarea,[contenteditable=true]'
const pickers = '[data-here-role], select[aria-label="Different here"]'
function rows(p: Page, label: string) {
  const key = lookKeys[label], extra = key ? ', [data-look-key="' + key + '"]' : ""
  const marked = area(p).locator('[data-insp-control$="/' + label.toLowerCase().replaceAll(" ", "-") + '"]' + extra)
  const captions = area(p).locator(labelSelector).filter({ hasText: exact(label) })
  return marked.or(captions.locator("..")).filter({ visible: true })
}
async function awaitLooks(p: Page) {
  await p.waitForFunction("![...document.querySelectorAll('.studio-cell-inspector [data-here-role], .studio-cell-inspector [data-look-status]')].some(e => e.checkVisibility() && (e.disabled || /^Loading/.test(e.textContent)))", undefined, { timeout: 6000 })
  await idlePaint(p)
}
// The responsive bar shares its value with a hidden select. Never drive
// that hidden control: press the option the operator sees and verify both.
function roleChoice(host:any,{selector,role,press}:{selector:string;role?:string;press?:boolean}){
  const shown=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>1
  const picker=[...host.querySelectorAll(selector)].find(e=>e.tagName==="SELECT" && (shown(e) ||
    e.parentElement.checkVisibility() || e.closest("[data-studio-module=different-here]")?.checkVisibility()))
  if(!picker) return {roles:[] as string[],value:"",bar:false,busy:false}
  const options=[...picker.options].filter(e=>e.value && !e.disabled && !e.hidden)
  const roles:string[]=options.map(e=>String(e.value))
  const bar=!shown(picker) && roles.length>1
  if(role && !picker.disabled){
    const option=options.find(e=>e.value===role)
    if(!option) throw Error("Different here missing "+role+" in "+JSON.stringify(roles))
    if(bar){
      let buttons:any[]=[]
      for(let group=picker.parentElement;group && host.contains(group);group=group.parentElement){
        buttons=[...group.querySelectorAll("button,[role=radio]")].filter(b=>shown(b) &&
          (b.innerText.trim()===option.label.trim() || b.value===role || b.dataset.inspOption===role))
        if(buttons.length) break
      }
      if(buttons.length!==1 || buttons[0].disabled) throw Error("Different here missing bar choice "+option.label+" saw "+buttons.length)
      if(press) buttons[0].click()
      else if(!buttons[0].matches('[aria-pressed=true],[aria-checked=true],[aria-selected=true]')) throw Error("Different here unpicked "+role)
    } else if(press && picker.value!==role) {
      if(!shown(picker)) throw Error("Different here hidden "+role)
      picker.value=role
      for(const type of ["input","change"]) picker.dispatchEvent(new picker.ownerDocument.defaultView.Event(type,{bubbles:true}))
    }
  }
  return {roles,value:String(picker.value),bar,busy:!!picker.disabled}
}
async function selectRole(p: Studio, role: string) {
  const root=area(p), state=await root.evaluate(roleChoice,{selector:pickers})
  if(!state.roles.length) return
  if(state.value!==role || state.bar){
    await root.evaluate(roleChoice,{selector:pickers,role,press:true})
    await awaitLooks(p)
  }
  const chosen=await root.evaluate(roleChoice,{selector:pickers,role})
  check(!chosen.busy && chosen.value===role,"Different here "+role,chosen)
}
// The merged shortcut may be owned by a look key instead of the old
// inspector control. Locate the smallest group with its actual alternatives.
async function presetRow(p:Studio,label:"Border"|"Background"){
  const name=label==="Background" ? "Soft wash" : "Neutral"
  const choice=visible(area(p),"button,[role=radio],[data-insp-option]").filter({hasText:exact(name)})
  const list=visible(area(p),"select").filter({has:p.locator("option").filter({hasText:exact(name)})})
  const row=list.or(choice.locator("xpath=ancestor::*[count(./button | ./*[@role='radio']) >= 2][1]"))
  same(await row.count(),1,label+" not reachable exactly once "+await seen(area(p)))
  return row
}
function readPreset(e:any,plant=false){
  // Read in this task before the responsive bar can rebuild itself from
  // the list. Preserve the actual nodes and all of their event handlers.
  const saved=plant ? [...e.childNodes] : []
  const index=e.selectedIndex
  if(plant)e.replaceChildren()
  try{
    const visible=(x:any)=>x.checkVisibility({checkVisibilityCSS:true}) && x.getBoundingClientRect().width>1
    const select=e.matches("select") ? e : [...e.querySelectorAll("select")].find(visible)
    const buttons=[...e.querySelectorAll("button,[role=radio]")].filter(b=>visible(b) &&
      !b.matches(":disabled,[data-look-desktop],[data-look-reset],[aria-disabled=true]") && b.innerText.trim()!=="Reset")
    const names:string[]=select ? [...select.options].filter(o=>!o.hidden && !o.disabled && o.label!=="Own").map(o=>o.label.trim()) :
      buttons.map(b=>b.innerText.trim())
    const picked=select ? [...select.selectedOptions].map(o=>o.label.trim()) :
      buttons.filter(b=>b.matches("[aria-pressed=true],[aria-checked=true]")).map(b=>b.innerText.trim())
    const bar=buttons.length>=2 && buttons.every((b,i)=>{
      const r=b.getBoundingClientRect(),prev=buttons[i-1]?.getBoundingClientRect()
      return b.scrollWidth<=b.clientWidth+1 && (!prev || Math.abs(prev.top-r.top)<=1 && Math.abs(prev.right-r.left)<=1)
    })
    return {names,picked,bar,list:!!select}
  }finally{
    if(plant){
      e.replaceChildren(...saved)
      if(index!==undefined)e.selectedIndex=index
    }
  }
}
async function reveal(p: Studio, label: string) {
  const found = rows(p, label).first()
  if (!await found.isVisible()) await unfoldAll(p)
  if (!await found.isVisible() && lookKeys[label]) {
    const group = area(p).locator(`[data-look-tab]:has([data-look-key="${lookKeys[label]}"]) [data-look-tab-toggle]`).first()
    if (await group.isVisible()) await group.click()
  }
  if (await found.isVisible()) return found
  const named = area(p).getByText(exact(label)).filter({ visible:true }).first()
  check(await named.isVisible(),"Cannot find "+label,await seen(area(p)))
  return named.locator("..")
}
async function colourRoles(p: Page) {
  const controls = visible(area(p), "[data-screen-role]")
  const fields = await controls.count() ? controls : visible(area(p), "[data-colour-role], [data-section-role]")
  return fields.evaluateAll((els: any[]) => els.map(e => [
    e.closest("tr")?.querySelector("th")?.innerText, e.querySelector(".form-label,label")?.innerText,
    e.parentElement.querySelector(".form-label,label")?.innerText, e.getAttribute("aria-label"),
    e.parentElement.querySelector("span:not([data-here-dot])")?.innerText,
  ].map(t=>t?.trim()).find(t=>t && t!=="●") || ""))
}
async function uniqueLabels(p: Studio, names: string[]) {
  const words = (await seen(area(p))).split("\n")
  for (const name of names) check(words.filter(x => exact(name).test(x)).length === 1, "one " + name, words)
}
async function choose(p:Studio,name:string,choice:string) {
  const row = await reveal(p,name), menu = visible(row,"select").first()
  if (await menu.isVisible()) await menu.selectOption({label:choice})
  else await button(row,choice).click()
  await idlePaint(p)
}
async function value(p: Studio, label: string) {
  if (label==="Brand" || label==="Text colour") return visible(await colourBox(p,label),hexInput).inputValue()
  const row = await reveal(p, label)
  const vals = await row.evaluate((e: any) => {
    const fields = [...e.querySelectorAll("input:not([type=color],[type=hidden]),textarea,select,[role=combobox],[aria-pressed=true]:not([data-look-desktop]),[aria-checked=true]")]
      .filter(x => x.checkVisibility() && x.getBoundingClientRect().width > 1)
    return fields.map(x => x.tagName === "SELECT" ? x.selectedOptions[0]?.text : x.value || x.innerText || x.placeholder).filter(Boolean)
  }) as string[]
  return String(vals.find(v => /^\d+(?:\.\d+)?(?:\s*px)?$/i.test(v)) ?? vals[0] ?? "").replace(/\s*px$/i, "").trim()
}
async function enter(p:Studio,name:string,v:string) {
  const colour = name==="Brand" || name==="Text colour"
  const row = colour ? await colourBox(p,name) : await reveal(p,name)
  const field = visible(row,colour ? hexInput : editable).first(), menu = visible(row,"select").first()
  if (!await field.isVisible()) {
    const own = menu.locator("option").filter({hasText:/^(own|custom|exact|pixels|px|hex)/i}).first()
    if (await own.count()) await menu.selectOption(await own.getAttribute("value") ?? {label:await own.innerText()})
    else await visible(row,"button:not([data-look-reset],[data-look-desktop]),[role=combobox]").first().click()
  }
  await field.fill(v); await p.keyboard.press("Tab"); await idlePaint(p)
}
async function oneValue(p: Studio, label: string, want: string) {
  const row = await reveal(p, label)
  const count = await rows(p, label).evaluateAll((els: any[]) => els.filter(e => !els.some(other => other !== e && e.contains(other))).length)
    || await area(p).getByText(exact(label)).filter({ visible: true }).count()
  const fields = visible(row, editable + ",select," + options)
  const state = await fields.evaluateAll((els: any[]) => els.map(e => [e.value, e.innerText, e.disabled || e.readOnly || false]))
  check(count === 1 && state.some(x => !x[2]), "one editable " + label, { count, state })
  same(await value(p, label), want, label)
}
async function checkCard(p: Studio, corner: string, border: string, inherited: boolean) {
  for (const [label, val, own] of [["Corners", corner, true], ["Border width", border, !inherited]] as const) {
    await oneValue(p, label, val)
    const row = await reveal(p, label)
    const dots = await visible(row, '[data-here-dot],[title="Different here"],[aria-label="Changed"]').count()
    const reset = await row.getByRole("button", { name: /Reset/i }).filter({visible:true}).count()
    same([dots, reset], own ? [1, 1] : [0, 0], label + " dot and Reset")
    if (!own) {
      const colour = await visible(row, editable + ",select").first().evaluate((e: any) =>
        (globalThis as any).getComputedStyle(e, !e.value && e.placeholder ? "::placeholder" : null).color)
      check(["rgb(107, 116, 134)", "rgb(138, 147, 163)"].includes(colour), "grey inherited Border width", colour)
    }
  }
}
async function targetStyle(p: Studio, target: Target, device: Device = "Phone") {
  if (device === "Desktop") await visible(p, "[data-canvas-switch=desktop]").first().click()
  await chooseRow(p,targetId[target],target==="Button" ? "part-button" : "part-card")
  await openTab(p,"Style")
  if (!p.place.older) { await awaitLooks(p); await selectRole(p,target==="Button" ? "button" : "info_card") }
}
const targetId = {"Card 1":"first_card","Card 2":"second_card",Button:"next"}
const cardStyle = (p:Studio,n:number)=>targetStyle(p,n===1 ? "Card 1" : "Card 2")
async function changeStyle(p:Studio,name:string,n?:number) {
  const row = await reveal(p,name), change = visible(row,"[data-look-desktop]").first()
  const desktop = await visible(p,"[data-canvas-switch=desktop][aria-pressed=true]").count()>0
  if (await change.isVisible() && (await change.getAttribute("aria-pressed")==="true")!==desktop) await change.click()
  if (n===undefined) await row.getByRole("button",{name:/Reset/i}).click()
  else await enter(p,name,String(n))
  await awaitLooks(p)
}
const allBtn = "[data-insp-save-all]"
async function askTwice(p: Studio) {
  await cardStyle(p, 1)
  await changeStyle(p, "Corners", 17)
  await p.locator("#lg-section-save").dblclick()
  await visible(p, allBtn).first().waitFor()
  await idlePaint(p)
  same(await visible(p, allBtn).count(), 1, "one save question")
  same(await p.getByRole("button", { name: "Save for all", exact: true }).count(), 1, "Save for all")
  check(await visible(p, "[data-insp-save-cancel]").count() === 1, "Cancel", await seen(area(p)))
  noSaves(p)
}
async function approve(p: Studio) {
  await visible(p,allBtn).first().waitFor()
  const done = waitForSectionSaved(p, 15_000)
  await Promise.all([done, visible(p, allBtn).first().click()])
  await visible(p, "[data-outline-current-section]").first().waitFor()
  const writes = stores(p).filter(r => p.sent.indexOf(r) >= p.sinceReload && r.status < 300).filter(r => r.path.split("?")[0] === API + "/sections/" + p.place.sec)
  check(writes.length === 1 && writes[0]!.status < 300 && writes[0]!.status >= 200, "one successful save", p.sent)
}
async function saveReload(p:Studio) { await p.locator("#lg-section-save").click(); await approve(p); p.sinceReload=p.sent.length; await idlePaint(p) }
async function invalidSave(p: Studio) {
  const save = p.locator("#lg-section-save")
  if (await save.isEnabled()) await save.click()
  const error = visible(p, '[role=alert],[role=status],[data-look-status],[data-insp-save-findings],#lg-section-error,.form-error').filter({ hasText: /border width/i })
  await error.or(visible(p, allBtn)).first().waitFor()
  if (!await error.count() && await visible(p, allBtn).count()) await visible(p, allBtn).first().click()
  await error.first().waitFor()
  check((await error.allInnerTexts()).some(x => /border width/i.test(x)), "error names Border width", await seen(area(p)))
}

// Two screens and a single named pop-up. The exit offer is itself the Help
// pop-up, so the same three records exercise both kinds of destination.
let shortList:(Pick<FixtureIds,"quote"|"funnel"|"sections"> & {slug:string})|undefined
async function destinations(){
  if(shortList) return shortList
  const sections:Record<string,string>={}
  for(const [entry,name] of [["part-exit-offer","Help"],["part-choice","Question"],["part-button","Review"]] as const){
    const data=structuredClone(sample.screens.find(x=>x.entry===entry)!.section)
    data.section_name=name
    const node=(data.content_json as Obj).components[1]
    if(entry==="part-choice") node.props.dyn.after_answer={then:"popup",popup:sections["part-exit-offer"]}
    if(entry==="part-button") node.props.dyn.button_action={do:"go_to",screen:sections["part-choice"]}
    sections[entry]=(await s.send("POST","/sections",data)).public_id
  }
  const made=await s.send("POST","/quotes",{...sample.quote,quote_name:"Short lists",funnel_name:"Short lists"})
  const quote=made.public_id, funnel=made.funnels[0]
  await s.pages(funnel.variants[0].public_id,[sections["part-choice"]!,sections["part-button"]!])
  await s.send("PUT","/dyn/l7/settings?quote="+quote,{rules:[{id:"help",popup:sections["part-exit-offer"],trigger:{kind:"leave"},where:[sections["part-button"]]}]})
  const slug="short-lists"
  s.link("one",quote,slug)
  return shortList={quote,funnel:funnel.public_id,sections,slug}
}

const operatorNames=["—","q_1"]
async function makeNamedDestinations(){
  const data={activity:"Sample",vertical:"Sample"}
  const screen:string[]=[], popup:string[]=[], prices:string[]=[]
  const offer=structuredClone(sample.offers.plans!) as Obj
  offer.name="Named lists"
  const template=offer.price_lists[0]
  offer.price_lists=[]
  for(const [i,name] of operatorNames.entries()){
    const parts=[text("line_"+i,"Short line"),go_on("next_"+i)]
    screen.push(await s.section(name,parts,data))
    popup.push(await s.section(name,[text("notice_"+i,"Short line"),go_on("done_"+i)],{...data,display_mode:"popup"}))
    prices.push("named_price_"+i)
    offer.price_lists.push({...template,key:prices[i],name})
  }
  await s.send("POST","/dyn/l8/offers",offer)
  const actions:Record<string,Obj>={screen:{do:"go_to",screen:screen[0]},popup:{do:"popup_open",popup:popup[0]},
    "price-list":{do:"price_list",list:prices[0]}}
  const parts=Object.entries(actions).map(([kind,action])=>{
    const node=go_on("pick_"+kind.replace("-","_"))
    node.props.dyn={button_action:action}
    return node
  })
  const sec=await s.section("Choose destination",[text("line","Short line"),...parts],data)
  const made=await s.send("POST","/quotes",{...sample.quote,quote_name:"Named destinations",funnel_name:"Named destinations"})
  const quote=made.public_id, first=made.funnels[0]
  await s.pages(first.variants[0].public_id,[sec,...screen])
  await s.send("PUT","/dyn/l7/settings?quote="+quote,{rules:popup.map((id,i)=>({
    id:"notice-"+i,popup:id,trigger:{kind:"leave"},where:[screen[i]]
  }))})
  return {place:{quote,sec,funnel:first.public_id,slug:""},screen,popup,"price-list":prices}
}
let namedLists:Awaited<ReturnType<typeof makeNamedDestinations>>|undefined
async function namedDestinations(width:Width,kind:"screen"|"popup"|"price-list"){
  const fixture=namedLists??=await makeNamedDestinations()
  const p=await windowFor(width,fixture.place,"destinations")
  await chooseRow(p,"pick_"+kind.replace("-","_"),"part-button")
  await openTab(p,"Content");await unfoldAll(p)
  const list=visible(area(p),'select[data-l4="'+kind+'"],[data-insp-control$="/'+kind+'"] select')
    .filter({has:p.locator('option[value="'+fixture[kind][0]+'"]')})
  await list.locator('option[value="'+fixture[kind][1]+'"]').waitFor({state:"attached"})
  const read=async()=>{
    const result=await list.evaluate((e:any,ids:string[])=>ids.map(id=>[...e.options]
      .filter(o=>o.value===id && !o.hidden && !o.disabled).map(o=>o.label)),fixture[kind])
    same(result,operatorNames.map(n=>[n]),"Words operator "+kind)
  }
  await proveFault(p,"Words","rename "+kind+" — to None","Words operator",list,e=>{
    const option=[...e.options].find(o=>o.label==="—"), old=option.label
    option.label="None";return ()=>{option.label=old}
  },read)
  for(const [i,label] of operatorNames.entries()){
    await list.selectOption({label})
    same(await list.inputValue(),fixture[kind][i],"Controls selected "+kind)
  }
  noSaves(p)
}

async function retryChange(p:Studio,mode:"500"|"cut"|"aborted"){
  const before=stored(p)
  await cardStyle(p,1)
  const leak="This is a long internal server message. ".repeat(20)
  let failed=false
  await p.route("**/looks/plan*",async route=>{
    const body=route.request().postDataJSON()
    if(failed || !body.changes || body.part?.questionId!=="first_card") return route.fallback()
    failed=true
    if(mode==="aborted") return route.abort("failed")
    if(mode==="cut") return route.fulfill({status:200,contentType:"application/json",body:'{"node":{'})
    return route.fulfill({status:500,json:{error:leak,message:leak}})
  })
  await changeStyle(p,"Corners",17)
  await expect.poll(()=>failed,{message:"sent changed Corners"}).toBe(true)
  const refusal=area(p).getByText(/^Not changed\. Try again\.(?:\s*Retry)?$/).filter({visible:true}).first()
  await refusal.waitFor()
  await refusal.scrollIntoViewIfNeeded()
  await design.picture(p,"panel-style-refused-"+mode)
  check(!(await p.locator("body").innerText()).includes("internal server message"),"Words server message leaked",await seen(area(p)))
  await oneValue(p,"Corners","17"); same(stored(p),before,"failed change persisted"); noSaves(p)
  const retry=button(area(p),"Retry")
  await proveFault(p,"Controls","hide Retry for "+mode,"missing Retry",retry,hideProbe,async()=>{
    check(await retry.isVisible(),"missing Retry",await seen(area(p)))
  })
  await retry.click()
  await refusal.waitFor({state:"hidden"})
  await awaitLooks(p); await saveReload(p)
  await cardStyle(p,1); await oneValue(p,"Corners","17")
  onlyStored(p,before,"Card 1","Corners",17)
}

async function timingTitle(width:Width,mode:"show"|"scroll"|"edit"|"stored",older=false,choice?:Obj){
  const place=await makeLive(older)
  const qid=location.get(titleEntry)!.qid
  const node:Obj={type:"QuestionHeadline",question_id:qid,bind:"section_headline",props:{dyn:{}}}
  // The old field is seconds. Only the look's delay would be in milliseconds.
  if(mode!=="scroll") node.props.dyn.motion={enter:"fade",start:"delay",delay_s:mode==="show" ? .9 : .2}
  if(mode==="stored")node.look={headline:{"motion.in.type":"fade","motion.in.delay_ms":1900}}
  else if(mode!=="edit") node.look={headline:{"motion.in.type":"fade","motion.in.start":mode}}
  const next=go_on("next")
  next.props.dyn={motion:{enter:"fade",start:"delay",delay_s:.6}}
  s.db.prepare("UPDATE leadgen_sections SET content_json=?,headline_text='Sample headline' WHERE public_id=?")
    .run(JSON.stringify({components:[text("line","A short line"),node,...(choice ? [choice] : []),next]}),place.sec)
  const p=await windowFor(width,place,"live")
  await selectPart(p,"Title","Animation")
  await awaitLooks(p)
  return p
}

const titleTimeline=(p:Page)=>visible(area(p),'[data-screen-timeline] [aria-current=true],[data-l5-timeline-row][aria-current=true]')
async function timingRead(p:Studio,mode:"show"|"scroll"){
  const v=await s.open(p.wide,height(p.wide))
  try {
    // Measure from arming, never from navigation. Keep the scroll target
    // outside the viewport until the observer has actually armed it.
    if(mode==="scroll") await v.addInitScript(`document.addEventListener("DOMContentLoaded",()=>{
      const style=document.createElement("style")
      style.textContent="h1.lg-headline{margin-top:180vh!important}"
      document.head.append(style)
    })`)
    await v.addInitScript(`window.motionTrace=[];new MutationObserver(records=>{
      for(const r of records) if(r.target.matches('h1.lg-headline') || r.target.querySelector('h1.lg-headline')){
        window.motionTrace.push({armed:r.target.getAttribute('data-lg-motion-armed'),state:r.target.getAttribute('data-lg-motion'),time:performance.now()})
      }
    }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-lg-motion-armed','data-lg-motion']})`)
    await v.goto("https://one.test/lg/"+p.place.slug)
    await v.waitForFunction("motionTrace.some(r=>r.armed!==null)",undefined,{timeout:15_000})
    const trace=()=>v.evaluate("motionTrace") as Promise<{armed:string|null;state:string;time:number}[]>
    const armed=(await trace()).find(r=>r.armed!==null)!
    same(armed.armed,mode==="scroll" ? "scroll" : "","visitor trigger")
    if(mode==="scroll"){
      same(armed.state,"pending","scroll visitor pending")
      await v.locator("h1.lg-headline").first().scrollIntoViewIfNeeded()
    }
    await v.waitForFunction("motionTrace.some(r=>['in','done'].includes(r.state))",undefined,{timeout:15_000})
    const first=(await trace()).find(r=>["in","done"].includes(r.state))!
    if(mode==="show") check(first.time-armed.time<900,"visitor waited for superseded delay",await trace())
  } finally {await v.context().close()}
  const link=await starts(p).innerText()
  await jumpToTiming(p)
  const row=await titleTimeline(p).innerText()
  await visible(area(p),"[data-timing-open]").click()
  const full=await titleTimeline(p).innerText()
  const scroll=mode==="scroll"
  const match=(t:string)=>scroll ? /on scroll/i.test(t) : /(?:^|\s)0(?:\.0+)?\s*s\b/.test(t)
  check((scroll ? /on scroll/i : /with (the )?screen/i).test(link) && match(row) && match(full),
    "Title start in link, timeline and Timing window",{mode,link,row,full})
  noSaves(p)
}

// A probe must fail the very same assertion that passes on the unmodified
// view. A selector timeout or an unrelated existing failure is not proof.
async function checkNeighbours(p:Studio,names:string[]){
  const relevant=(f:design.Finding)=>names.some(name=>f.says.startsWith(name+" gap "))
  same((await panelText(p,panel)).filter(relevant),[],"Look spacing")
  if(p.wide!==1280)return
  // Use independent pairs so that a fault in one row cannot account for
  // another. Each pair must pass with its approved gap before either break.
  const target=await area(p).evaluateHandle((host:any)=>{
    const div=host.ownerDocument.createElement("div")
    div.id="t115-neighbours"
    div.innerHTML=`
      <details open><summary>Fold</summary><div data-insp-control="fold"><span class="form-label">First</span></div></details>
      <div><div data-insp-control="one">One</div><div data-insp-control="two">Two</div></div>
      <ul><li>One</li><li>Two</li></ul>
      <div data-insp-control="inputs"><input><input></div>
      <div class="lg-insp-control"><span class="form-label">Mode</span><div data-insp-form="joined">Auto</div></div>
      <div class="lg-insp-control"><span class="form-label">Line</span><input></div>
      <div class="lg-insp-group"><div class="lg-insp-control" data-insp-control="top">Top</div><div data-insp-control="bottom"><span class="form-label">Name</span></div></div>
      <div data-insp-control="side" class="across"><input><input></div>
      <div class="across"><button>One</button><button>Two</button></div>
      <div><input><span class="form-hint">Hint</span></div>
      <div data-insp-control="lock"><input><span data-insp-lock>Unlock</span></div>
      <div class="across"><div class="tile">A</div><div class="tile">B</div></div>
      <div data-insp-control="add"><ul><li>Last</li></ul><button>+ Add</button></div>
      <div><textarea></textarea><button>{+}</button></div>`
    for(const group of div.children){
      group.style.cssText="display:flex!important;flex-direction:"+(group.classList.contains("across")?"row":"column")+"!important;margin:24px 0!important;padding:0!important;align-items:start!important;justify-content:start!important;border:none!important"
      for(const el of group.querySelectorAll("*"))
        el.style.cssText="display:block!important;position:static!important;box-sizing:border-box!important;padding:0!important;margin:0!important;border:0!important;width:75px!important;min-width:0!important;min-height:0!important;height:24px!important;flex:none!important"
    }
    host.prepend(div)
    return div
  })
  try{
    for(const gap of [null,0,20]){
      await target.evaluate((e:any,n:number|null)=>{
        for(const group of e.children){
          const normal=group.matches("details") ? 2 : group.matches(".lg-insp-group") ? 9 : group.matches(".lg-insp-control") ? 3 : 6
          group.style.setProperty("gap",(n ?? normal)+"px","important")
          // Native details lays out its summary outside the content box.
          if(group.matches("details")){
            group.style.setProperty("display","block","important")
            group.lastElementChild.style.setProperty("margin-top",(n ?? normal)+"px","important")
          }
        }
      },gap)
      const found=(await panelText(p,"#t115-neighbours")).filter(relevant)
      if(gap===null){same(found,[],"Look clean spacing probes");continue}
      for(const name of names){
        const hit=found.find(f=>f.says.startsWith(name+" gap ") && f.says.includes('"gap":'+gap+','))
        check(hit,"Look missed "+gap+"px "+name,found)
        design.noteBreak("Look","1280 "+gap+"px "+name+" gap","Look "+hit.says)
      }
    }
  }finally{await target.evaluate(e=>e.remove());await target.dispose()}
}

// Moving a real edge by 14px breaks either end of every legal 3–16px gap.
// Require the intended measurement to fail, then restore before the next plant.
async function probeGap(p:Studio,target:Locator,marker:string,measure:()=>Promise<void>,above=false){
  await measure()
  if(p.wide!==1280)return
  for(const delta of [-14,14]){
    const undo=await target.evaluateHandle((e:any,y:number)=>{
      const old=e.style.cssText
      e.style.setProperty("transition","none","important")
      e.style.setProperty("transform","translateY("+y+"px)","important")
      return ()=>{e.style.cssText=old}
    },above ? -delta : delta)
    let red=""
    try{await measure()}catch(error){red=String(error)}
    finally{await undo.evaluate(fn=>fn());await undo.dispose()}
    const name=(delta<0 ? "touch " : "hole ")+marker
    check(red.includes(marker) && !red.includes("Timeout"),"Look missed "+name,red)
    design.noteBreak("Look","1280 "+name,"Look "+red)
    await measure()
  }
}
async function proveFault(p:Studio,rule:Rule,what:string,marker:string,target:Locator,
  change:(el:any)=>()=>void,measure:()=>Promise<void>){
  await measure()
  if(p.wide!==1280) return
  const undo=await target.evaluateHandle(change)
  let red=""
  try { await idlePaint(p); await measure() }
  catch(e){ red=String(e) }
  finally { await undo.evaluate(fn=>fn()); await undo.dispose() }
  check(red.includes(marker) && !red.includes("Timeout"),rule+" missed "+what,red)
  design.noteBreak(rule,"1280 "+what,rule+" "+red.replaceAll("\n"," "))
}
function hideProbe(el:any){
  const old=el.style.cssText
  el.style.setProperty("display","none","important")
  return ()=>{el.style.cssText=old}
}
async function openTimingParts(p:Studio){
  const fold=area(p).locator('details[data-insp-group="section-settings/timing/parts"]')
  if(await fold.getAttribute("open")===null)await fold.locator(":scope > summary").click()
  await idlePaint(p)
}
function titleFields(p:Page){
  const timing=visible(area(p),'[data-insp-tab="Timing"]').first()
  const title=timing.locator("[data-part-start]").filter({hasText:/Title starts/i})
  // The heading is a bare text node. The controls can be wrapped, so
  // follow the row rather than the accessible name of the wrapping label.
  const scope=title.locator("xpath=ancestor-or-self::*[.//*[@data-timing-starts] and .//*[@data-timing-wait]][1]")
  const list=visible(scope,"select[data-timing-starts],[data-timing-starts] + [data-choice-bar]")
  const wait=visible(scope,"[data-timing-wait] input:not([type=hidden]),input[data-timing-wait]:not([type=hidden])")
  return {title,timing,scope,list,wait}
}
async function titleControls(p:Studio){
  const fields=titleFields(p),{title,timing,list,wait}=fields
  await expect.poll(()=>wait.isEnabled(),{message:"Title read completed"}).toBe(true)
  const selected=await titleTimeline(p).allInnerTexts()
  check(selected.length===1 && /Title|Sample headline/i.test(selected[0]!),"Screen timeline selection",selected)
  check(await list.count()===1 && await wait.count()===1,"Title needs its own Start and Wait",await seen(timing))
  same(await list.evaluate((e:any)=>e.tagName),p.wide===390?"SPAN":"SELECT","Starts control for panel width")
  same(await list.locator("button,option").allTextContents(),["With screen","After previous","At time","On scroll"],"Starts choices")
  const [caption,options]=await Promise.all([title.evaluate((el:any)=>{
    const doc=el.ownerDocument, nodes=doc.createTreeWalker(el,4), range=doc.createRange()
    for(let n;(n=nodes.nextNode());) if(n.data.trim()==="Title starts"){
      range.selectNodeContents(n)
      const r=range.getBoundingClientRect()
      if(r.width>0 && r.height>0) return {y:r.y,height:r.height}
    }
    return null
  }),list.boundingBox()])
  const row=await wait.evaluate((input:any)=>{
    const doc=input.ownerDocument, range=doc.createRange(), box=input.getBoundingClientRect()
    const words:any[]=[]
    for(let a=input.parentElement;a && !a.hasAttribute("data-insp-tab");a=a.parentElement){
      const w=doc.createTreeWalker(a,4)
      words.length=0
      for(let n;(n=w.nextNode());){
        if(!/^(Wait|At|s)$/.test(n.data.trim()) || n.parentElement.closest("option")) continue
        range.selectNodeContents(n)
        const r=range.getBoundingClientRect()
        if(r.width && r.top<box.bottom && r.bottom>box.top) words.push({name:n.data.trim(),left:r.left,right:r.right})
      }
      if(words.length>=2) break
    }
    return {words,left:box.left,right:box.right,top:box.top}
  })
  const chosenStart=await selectedStart(list)
  check(caption && options && caption.y+caption.height<=options.y+1 && options.y+options.height<=row.top+1 &&
    row.words.some(w=>w.name===(chosenStart==="At time"?"At":"Wait") && w.right<=row.left+1) && row.words.some(w=>w.name==="s" && w.left>=row.right-1),
    "Look Title starts, list, Wait [number] s",{caption,options,row})
  return fields
}
const selectedStart=(list:Locator)=>list.locator('option:checked,button[aria-pressed=true]').innerText()
const startField=(list:Locator)=>list.locator('xpath=self::select | .//button[@aria-pressed="true"]')
async function changeStart(list:Locator){
  const choice=list.getByRole("button",{name:"After previous",exact:true})
  if(await choice.isVisible())return choice.click()
  const option=list.locator("option").filter({hasText:/previous|above/i})
  await list.selectOption(await option.getAttribute("value") ?? {label:await option.innerText()})
}
const desktopTiming=(p:Page)=>visible(titleFields(p).scope,"[data-timing-desktop]")
async function timingDevice(p:Studio,on:boolean){
  const control=desktopTiming(p)
  await control.waitFor()
  await expect.poll(()=>control.isEnabled(),{message:"Title Timing supported"}).toBe(true)
  if((await control.getAttribute("aria-pressed")==="true")!==on) await control.click()
  await expect.poll(()=>control.getAttribute("aria-pressed"),{message:"Title Timing device"}).toBe(String(on))
  await idlePaint(p)
}
async function directDesktop(p:Studio){
  await jumpToTiming(p)
  await timingDevice(p,false)
  const {wait}=await titleControls(p)
  await wait.fill("1.6")
  check(await wait.evaluate((el:any)=>el.ownerDocument.activeElement===el),"Wait must still have focus",await seen(area(p)))
  const desktop=desktopTiming(p)
  await desktop.click()
  await idlePaint(p)
  await proveFault(p,"Controls","swallow the first Desktop press","first Desktop press",desktop,e=>{
    const old=e.getAttribute("aria-pressed")
    e.setAttribute("aria-pressed","false")
    return ()=>e.setAttribute("aria-pressed",old)
  },async()=>same(await desktop.getAttribute("aria-pressed"),"true","Controls first Desktop press"))
  await timingDevice(p,false)
  await expect.poll(()=>wait.inputValue(),{message:"Wait committed by Desktop press"}).toBe("1.6")
  noSaves(p)
}
const titleLine=(p:Page)=>visible(area(p),'[data-timing-part="'+location.get(titleEntry)!.qid+'"]')
function enableProbe(e:any){
  const old=e.disabled
  e.disabled=false
  return ()=>{e.disabled=old}
}
async function readFailure(p:Studio){
  const host=visible(area(p),"[data-part-start]")
  const message="Not loaded. Reload the page."
  await host.filter({hasText:exact(message)}).waitFor()
  await proveFault(p,"Controls","restore an editor after failed read","failed read replacement",host,e=>{
    const input=e.ownerDocument.createElement("input")
    input.type="number";e.append(input)
    return ()=>input.remove()
  },async()=>same([await host.innerText(),await visible(host,"select,input,button").count()],[message,0],"Controls failed read replacement"))
}
async function timingTimeout(p:Studio){
  await p.clock.install()
  let release!:()=>void,held=false
  const gate=new Promise<void>(ok=>{release=ok})
  const before=stored(p)
  await p.route("**/looks/plan*",async route=>{
    const body=route.request().postDataJSON()
    if(body.changes || body.part?.questionId!==location.get(titleEntry)!.qid)return route.fallback()
    held=true
    await gate
    await route.abort("failed")
  })
  try{
    await jumpToTiming(p)
    await expect.poll(()=>held).toBe(true)
    const {list,wait}=titleFields(p)
    const locked=async()=>{
      for(const field of [startField(list),wait]){
        const state=await field.evaluate((e:any)=>[e.disabled,Number(e.ownerDocument.defaultView.getComputedStyle(e).opacity)<1])
        same(state,[true,true],"Controls unconfirmed Timing field")
      }
    }
    await proveFault(p,"Controls","enable Start before support is confirmed","unconfirmed Timing field",startField(list),enableProbe,locked)
    await p.clock.fastForward(12000)
    await locked()
    await p.clock.fastForward(3001)
    await readFailure(p)
    same(stored(p),before,"timeout storage")
    noSaves(p)
  }finally{release()}
}
async function holdChange(p:Studio,qid:string,key:string){
  let held=false,done=false,release!:()=>void
  const gate=new Promise<void>(ok=>{release=ok})
  await p.route("**/looks/plan*",async route=>{
    const request=route.request(),body=request.postDataJSON()
    if(held || body.part?.questionId!==qid || !Object.hasOwn(body.changes ?? {},key))return route.fallback()
    held=true
    const response=await s.ask(new URL(request.url()).pathname,{method:request.method(),headers:request.headers(),body:request.postData()})
    const answer=await response.text()
    await gate
    await route.fulfill({status:response.status,contentType:"application/json",body:answer})
    done=response.ok && !JSON.parse(answer).refused?.length
  })
  return {release,ready:()=>expect.poll(()=>held,{message:"hold "+key}).toBe(true),
    finish:async()=>{release();await expect.poll(()=>done,{message:"successful "+key+" response"}).toBe(true);await idlePaint(p)}}
}
async function pressedDesktop(device:Locator){
  const state=await device.evaluate((e:any)=>{
    const css=e.ownerDocument.defaultView.getComputedStyle.bind(e.ownerDocument.defaultView)
    const s=css(e),icon=e.querySelector("svg")
    return [e.getAttribute("aria-pressed"),s.backgroundColor,icon && css(icon).stroke,
      ...["Top","Right","Bottom","Left"].map(edge=>parseFloat(s["border"+edge+"Width"])>0 && s["border"+edge+"Color"])]
  })
  const navy="rgb(27, 58, 92)"
  same(state,["true","rgb(234, 240, 246)",navy,navy,navy,navy,navy],"Look pressed Desktop colours")
}

async function retryName(p:Studio,lateEdit?:()=>Promise<()=>Promise<void>>){
  const path=API+"/sections/"+p.place.sec, name=p.locator("#lg-section-name"), save=p.locator("#lg-section-save")
  const otherWrite=async()=>{
    const other=await studio(p.wide,p.place,"live")
    try{
      await load(other)
      const status=await other.evaluate(async({path,label})=>{
        const response=await fetch(path)
        const {content_json}=await response.json() as Obj
        if(label)content_json.components[2].choices[0].label="Other window"
        else content_json.components[0].look={body_text:{"place.above":"md","place.below":"md"}}
        return (await fetch(path,{method:"PATCH",headers:{"Content-Type":"application/json","If-Match":response.headers.get("etag")!},
          body:JSON.stringify({content_json})})).status
      },{path,label:!!lateEdit})
      same(status,200,"second page stored its edit")
    }finally{await other.context().close()}
  }
  if(!lateEdit){
    await otherWrite()
    await reopen(p)
    const shown=await p.evaluate(()=>(globalThis as any).__LG_INSPECTOR__.studio.state().content.components[0])
    same([stored(p).content.components[0].props.dyn?.spacing,shown.props.dyn.spacing.space_above_below],[undefined,"m"],"Medium rebuilt from the look")
    await visible(p,`[data-outline-qid="${stored(p).content.components[0].question_id}"] [data-outline-row]`).first().click()
    await area(p).getByRole("tab",{name:"Style",exact:true}).click(); await unfoldAll(p)
    const space=visible(area(p),"[data-insp-control],[data-look-key],[data-look-preset]").filter({hasText:/^\W*Vertical space/})
    const picked=await space.first().evaluate((e:any)=>[...e.querySelectorAll("option:checked,[aria-pressed=true],[aria-checked=true]")].map((x:any)=>x.textContent.trim()))
    check(picked.includes("Medium"),"Vertical space shows Medium",picked)
  }
  const reads:Obj[]=[], writes:Obj[]=[], statuses:number[]=[]
  const confirmed=[{view:"1",afterWrites:1}]
  let revision:string|null=null, held=""
  const matches:(string|undefined)[]=[]
  let release!:()=>void
  const gate=new Promise<void>(resolve=>{release=resolve})
  M.release=release
  await p.route(url=>url.pathname===path,async route=>{
    const req=route.request(), method=req.method(), url=new URL(req.url())
    if(method==="GET")reads.push({view:url.searchParams.get("look_view"),afterWrites:writes.length})
    else if(method==="PATCH"){
      writes.push(req.postDataJSON())
      matches.push(req.headers()["if-match"])
    }else return route.fallback()
    const came=Date.now(); say("test's gate: "+method+" came")
    const result=await s.ask(path+url.search,{method,headers:req.headers(),body:req.postData()})
    say("server answered "+method+" with "+result.status+" in "+(Date.now()-came)+" ms")
    if(method==="GET"){M.sum.retryAt=came-M.t0;M.sum.code=result.status}
    if(method==="GET")revision=result.headers.get("etag")
    else{
      statuses.push(result.status)
      if(writes.length===1){say("the test loses the answer of Save 1");M.sum.lostAt=Date.now()-M.t0;return route.abort("failed")}
    }
    // Keep the retry in flight while the operator types, even when a read settles it.
    if(lateEdit || method==="PATCH"){
      held=method
      await gate
      say("the test lets the "+method+" answer go, held "+(Date.now()-came)+" ms"); if(method==="GET")M.sum.held=Date.now()-came
    }
    await route.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body:await result.text()})
  })
  const press=async()=>{say("test: press on Save");M.sum.press1??=Date.now()-M.t0;await save.click();await visible(p,allBtn).first().click()}
  const first="Morning lake "+serial, next="Evening lake "+serial
  try{
    await name.fill(first)
    await press()
    await p.getByText("Save not confirmed. Try again.",{exact:true}).first().waitFor()
    same(stored(p).section_name,first,"name stored before lost reply")
    same([reads,writes,statuses],[[],[{section_name:first}],[200]],"only the name was sent")
    if(lateEdit)await otherWrite()
    else await name.fill(next)
    const before=stored(p)
    await press()
    await expect.poll(()=>held,{timeout:60_000}).not.toBe("")
    if(!lateEdit){
      same(reads,confirmed,"read the editor view first")
      check(revision && matches[1]===revision,"use the revision just read",{revision,matches})
      same(statuses,[200,200],"both names saved")
      const loaded=waitForSectionSaved(p)
      release()
      await loaded
      same([reads,writes],[confirmed,[{section_name:first},{section_name:next}]],"only the changed name follows the read")
      same(stored(p),{...before,section_name:next},"Medium kept")
      return
    }
    same(before.content.components[2].choices[0].label,"Other window","other label stored")
    say("test: starts the late edit"); const lateAt=Date.now()
    const retained=await lateEdit()
    say("test: late edit done in "+(Date.now()-lateAt)+" ms"); M.sum.lateEdit=Date.now()-lateAt
    const line=p.getByText("Changed in another window. Copy your change, reload, then save again.",{exact:true}).first()
    if(HOLD)await new Promise(r=>setTimeout(r,HOLD))
    release()
    const freed=Date.now(), stands=async()=>JSON.stringify(await p.locator("#lg-section-error").evaluate((e:any)=>[e.hidden,e.textContent]).catch(String))
    const marks=[15,45,119].map(sec=>setTimeout(async()=>{say("no words "+sec+" s after the gate opened; there stands "+await stands());if(sec===15)await pageRows().catch(()=>{})},sec*1000))
    const came=await line.waitFor({timeout:46_000}).then(()=>true,()=>false)
    marks.forEach(clearTimeout)
    M.sum.wordsAfter=came ? Date.now()-freed : "never in 120 s"; M.sum.wordsAt=came ? Date.now()-M.t0 : null; M.sum.instead=came ? null : await stands()
    say(came ? "WORDS THERE "+(Date.now()-freed)+" ms after the gate opened" : "NO WORDS in 120 s; there stands "+await stands())
    if(!came){
      say("extra, after the verdict: press Save once more, and its question Save for all"); await press()
      say("extra: words after that press: "+await line.waitFor({timeout:20_000}).then(()=>"yes",()=>"no")+"; there stands "+await stands())
      throw Error("S924 no words within 120 s")
    }
    await save.click()
    await line.waitFor()
    await retained()
    same([reads,writes,stored(p)],[confirmed,[{section_name:first}],before],"further Save refused without overwriting the other label")
  }finally{release()}
}

async function lateSectionSave(width:Width,view:"Answers table"|"Answer toast",replay=false){
  const place=await makeLive(false), id=idOf(view), table=view==="Answers table"
  const choice=structuredClone((sample.screens.find(x=>x.entry===id)!.section.content_json as Obj).components[1])
  // Make both lists long enough to leave the panel scrolled on either viewport.
  for(let i=3;i<=20;i++){
    const value="length_"+i
    choice.choices.push({label:i+" m",value,analytics_id:value})
    choice.props.dyn.choice_units.labels[value]=i*100+" cm"
    if(!table)choice.props.dyn.after_answer.messages[value]={text:i+" m"}
  }
  s.db.prepare("UPDATE leadgen_sections SET content_json=json_set(content_json,'$.components[2]',json(?)) WHERE public_id=?")
    .run(JSON.stringify(choice),place.sec)
  const p=await windowFor(width,place,"live"), save=p.locator("#lg-section-save")
  const valueOf=(node:Obj)=>table ? node.choices[0].label : node.props.dyn.after_answer.messages[choice.choices[0].value].text
  const persisted=()=>{
    const nodes=stored(p).content.components
    return [nodes.find((n:Obj)=>n.question_id==="first_card").look.info_card["box.pad.top"],
      valueOf(nodes.find((n:Obj)=>n.question_id===choice.question_id))]
  }
  const nested=visible(area(p),'[data-insp-entry="'+id+'"]').first()
  const field=visible(nested,table ? '[data-choice-field="label"]' : 'textarea[data-l2="after-message"]').first()
  const back=button(area(p),/^‹?\s*Back\b/i)
  const open=async()=>{
    await selectPart(p,view,"Content")
    await unfoldAll(p)
    await field.click()
    await idlePaint(p)
  }
  if(replay)return retryName(p,async()=>{
    const draft=table ? p.locator("#lg-section-name") : field
    if(table)await draft.fill("Evening shore")
    say("late edit: the name is typed")
    if(EARLY){say("CONTROL: the gate opens now, with the name typed and before the table is opened");M.release()}
    await selectPart(p,view,"Content"); say("late edit: Answers table chosen")
    await unfoldAll(p); say("late edit: folds opened")
    await field.click(); say("late edit: field pressed")
    await idlePaint(p)
    if(!table)await draft.fill("Evening shore")
    return async()=>{
      same(await draft.inputValue(),"Evening shore","late draft kept")
      if(table)same(await field.inputValue(),choice.choices[0].label,"open table kept")
    }
  })
  const snapshot=async()=>{
    const original=(await field.elementHandle())!
    const read=await original.evaluateHandle((el:any)=>{
      const doc=el.ownerDocument, entry=el.closest("[data-insp-entry]")
      const folds=[...entry.querySelectorAll("details[open],button[data-insp-fold][aria-expanded=true]")].filter(e=>
        (e.querySelector(":scope > summary") || e).checkVisibility())
      const scroll:{node:any;top:number}[]=[]
      for(let node=el.parentElement;node;node=node.parentElement){
        if(node!==doc.scrollingElement && !/auto|scroll/.test(doc.defaultView.getComputedStyle(node).overflowY))continue
        if(node.scrollHeight>node.clientHeight+4 && node.scrollTop<4)node.scrollTop=4
        scroll.push({node,top:node.scrollTop})
      }
      // Where the field stands on the screen, not how far the page is scrolled: on a slow computer the preview above says
      // "Could not load the page frame in time." after the Save, 49 px high, and the browser scrolls by as much to hold the field.
      const at=el.getBoundingClientRect().top
      const value=el.value,start=el.selectionStart,end=el.selectionEnd
      return ()=>({sameBox:el.isConnected && el===doc.activeElement,letters:el.value===value,
        caret:el.selectionStart===start && el.selectionEnd===end,
        folds:folds.length>0 && folds.every(e=>e.isConnected && (e.querySelector(":scope > summary") || e).checkVisibility() &&
          (e.open || e.getAttribute("aria-expanded")==="true")),
        scroll:scroll.some(s=>s.top>2) && scroll.every(s=>s.node.isConnected) && Math.abs(el.getBoundingClientRect().top-at)<=2})
    })
    return async()=>same([await nested.isVisible(),await back.isVisible(),await read.evaluate(fn=>fn())],
      [true,true,{sameBox:true,letters:true,caret:true,folds:true,scroll:true}],"Controls late Save keeps "+view)
  }
  await cardStyle(p,1)
  await changeStyle(p,"Top padding",3)
  let release!:()=>void
  const gate=new Promise<void>(resolve=>{release=resolve})
  const replies:{status:number;sent:Obj;returned:Obj}[]=[]
  s.hook.beforeReply=async(write,reply)=>{
    if(write.method!=="PATCH" || write.path.split("?")[0]!==API+"/sections/"+place.sec)return
    const parse=(c:any)=>typeof c==="string" ? JSON.parse(c) : c
    replies.push({status:reply.status,sent:parse(JSON.parse(write.body).content_json),returned:parse((await reply.json() as Obj).content_json)})
    await gate
  }
  const letters="Morn"
  try{
    await p.evaluate(()=>{const w=globalThis as any;w.__LG_INSPECTOR__.studio.on("saved",()=>{w.t115Saved=true})})
    // The editor itself gives a save up after 15 seconds (save-fetch.ts, asked in dyn-t27-save-timeout). This case holds
    // the answer while it types and measures, which can take longer on a slow computer: here the answer is late, never given up.
    await p.evaluate(()=>{const {timeout}=AbortSignal;AbortSignal.timeout=()=>timeout.call(AbortSignal,600_000)})
    await save.click()
    await visible(p,allBtn).first().click()
    await expect.poll(()=>replies.length,{message:"hold real section PATCH reply"}).toBe(1)
    const reply=replies[0]!
    check(reply.status===200 && reply.sent?.components && reply.returned?.components &&
      JSON.stringify(reply.sent)!==JSON.stringify(reply.returned),"Save must return tidied content",reply)
    same(persisted(),[3,valueOf(choice)],"Card stored before the reply")
    await open()
    await field.selectText()
    await p.keyboard.type(letters)
    await caret(field,2)
    same(await field.inputValue(),letters,"partial word before Save reply")
    // On GitHub the page still moved here now and then, before the reply: what the reply does is measured from rest.
    let rest="", still=0
    await expect.poll(async()=>{
      const now=await field.evaluate((el:any)=>{
        const tops=[]
        for(let node=el.parentElement;node;node=node.parentElement)tops.push(node.scrollTop+"/"+node.scrollHeight)
        return tops.join()
      })
      still=now===rest ? still+1 : 0; rest=now
      return still
    },{message:"the page stands still after typing",interval:100,timeout:process.env.GITHUB_ACTIONS==="true"?45_000:15_000}).toBeGreaterThanOrEqual(process.env.GITHUB_ACTIONS==="true"?15:5)
    const measure=await snapshot()
    await measure()
    release()
    await p.waitForFunction(()=>(globalThis as any).t115Saved)
    await idlePaint(p)
    await measure()
    same(replies.length,1,"one section write before the next Save")
    same(persisted(),[3,valueOf(choice)],"late typing is not in the first Save")
    await expect.poll(()=>save.isEnabled(),{message:"nested edit remains unsaved"}).toBe(true)
    await measure()
  }finally{release();delete s.hook.beforeReply}
  p.sinceReload=p.sent.length
  await saveReload(p)
  same(persisted(),[3,letters],"second Save stores typed letters and keeps Card padding")
  if(width===1280){
    // Replay the old select after persistence checks, since it destroys the nested editor.
    await open()
    await caret(field,2)
    const measure=await snapshot()
    await measure()
    await p.evaluate(()=>{const api=(globalThis as any).__LG_INSPECTOR__; api.select(api.studio.selected())})
    await idlePaint(p)
    let red=""
    try{await measure()}catch(e){red=String(e)}
    check(red.includes("Controls late Save keeps "+view),"Controls missed reselection of "+view,red)
    design.noteBreak("Controls","1280 reselect the Choice under "+view,red)
  }
}

async function nestedTiming(width:Width,view:"Answers table"|"Answer toast",edit:boolean){
  // Choice answers do not own a motion plan. Hold the Title change while
  // editing the Choice in the same section, as in the pending history case.
  const id=idOf(view),titleId=location.get(titleEntry)!.qid
  const choice=structuredClone((sample.screens.find(x=>x.entry===id)!.section.content_json as Obj).components[1])
  const qid=choice.question_id
  const p=await timingTitle(width,"edit",false,choice)
  await jumpToTiming(p)
  await timingDevice(p,false)
  const {wait}=await titleControls(p)
  same(await wait.inputValue(),"0.2","initial Title Wait")
  const held=await holdChange(p,titleId,"motion.in.delay_ms")
  try{
    await wait.fill("1.6")
    await held.ready()
    await selectPart(p,view,"Content")
    const nested=visible(area(p),'[data-insp-entry="'+id+'"]')
    const field=visible(nested,view==="Answers table" ? '[data-choice-field="label"]' : 'textarea[data-l2="after-message"]').first()
    const back=button(area(p),/^‹?\s*Back\b/i)
    await field.click()
    const original=(await field.elementHandle())!
    const before=await field.inputValue()
    const letters=edit ? (view==="Answers table" ? "Morning answer" : "Morning message") : before
    if(edit){
      check(letters!==before,"nested edit needs new letters",before)
      await field.selectText()
      await p.keyboard.insertText(letters)
    }
    // A redraw that restores focus but moves the caret to the end is also a loss.
    const position=edit ? 4 : 1
    await caret(field,position)
    const measure=async()=>{
      const state=await original.evaluate((el:any)=>[el.isConnected,el===el.ownerDocument.activeElement,
        el.value,el.selectionStart,el.selectionEnd])
      same([...state,await nested.isVisible(),await back.isVisible()],[true,true,letters,position,position,true,true],
        "Controls nested focus "+view)
    }
    await measure()
    await held.finish()
    await proveFault(p,"Controls","lose Back after Title reply "+(edit ? "with edits in " : "in ")+view,"nested focus "+view,back,hideProbe,measure)
    if(edit)await proveFault(p,"Controls","move caret after Title reply in "+view,"nested focus "+view,field,e=>{
      const at=e.selectionStart
      e.setSelectionRange(e.value.length,e.value.length)
      return ()=>e.setSelectionRange(at,at)
    },measure)
    const settled=()=>expect.poll(()=>area(p).evaluate((e:any)=>e.ownerDocument.defaultView.__LG_INSPECTOR__.studio.waiting().length)).toBe(0)
    if(!edit){
      await field.press("Tab")
      await settled()
      await idlePaint(p)
      same([await nested.isVisible(),await back.isVisible(),await field.inputValue()],[true,true,letters],"nested view after blur")
    }
    // In the typed case Back itself commits the focused field.
    await back.click()
    await settled()
    same((await question(p))[0],qid,"Back to same Choice after settlement")
    noSaves(p)
    await saveReload(p)
    const saved=stored(p).content.components.find((node:Obj)=>node.question_id===qid)
    same(view==="Answers table" ? saved.choices[0].label : saved.props.dyn.after_answer.messages[choice.choices[0].value].text,
      letters,"stored nested edit in "+view)
    await selectPart(p,"Title","Animation")
    await awaitLooks(p)
    await jumpToTiming(p)
    await timingDevice(p,false)
    same(await (await titleControls(p)).wait.inputValue(),"1.6","Title Wait persisted after "+view)
    if(!edit)return
    await selectPart(p,view,"Content")
    await proveFault(p,"Controls","lose typed letters on reload in "+view,"reloaded letters "+view,field,e=>{
      const value=e.value
      e.value=value.slice(0,-1)
      return ()=>{e.value=value}
    },async()=>same(await field.inputValue(),letters,"Controls reloaded letters "+view))
  }finally{held.release()}
}

// Keep rejecting *every* change, including a resend on blur or Save.
// Reads still work, so the unrelated Button edit can be checked on reload.
async function refuseChanges(p:Studio){
  const sent:Obj[]=[]
  await p.route("**/looks/plan*",async route=>{
    const body=route.request().postDataJSON()
    if(!body.changes)return route.fallback()
    sent.push(body.changes)
    await route.fulfill({status:500,json:{}})
  })
  return sent
}
async function unrelatedSave(p:Studio,sent:Obj[]){
  const label=visible(area(p),'[data-insp-control="part-button/content/label"] [data-insp-input]').first()
  const open=async()=>{await chooseRow(p,"next","part-button");await openTab(p,"Content")}
  await open()
  await label.fill("Proceed")
  await label.press("Tab")
  await saveReload(p)
  await open()
  same(await label.inputValue(),"Proceed","unrelated edit saved while planner refuses")
  same(sent.length,1,"no restored look write on blur or Save")
}
async function restoreCorners(p:Studio){
  await cardStyle(p,2)
  const row=await reveal(p,"Corners")
  const field=visible(row,"input[type=number]").first()
  same(await field.inputValue(),"13","stored Corners")
  const sent=await refuseChanges(p)
  await enter(p,"Corners","17")
  const retry=row.getByRole("button",{name:"Retry",exact:true})
  await retry.waitFor()
  same(sent.length,1,"one refused Corners change")
  await enter(p,"Corners","13")
  await idlePaint(p)
  await proveFault(p,"Controls","leave Retry at restored Corners","restored Corners state",row,e=>{
    const b=e.ownerDocument.createElement("button"); b.textContent="Retry"; e.append(b); return ()=>b.remove()
  },async()=>same([sent.length,await retry.count(),(await row.innerText()).includes("Not changed. Try again."),await field.inputValue()],
    [1,0,false,"13"],"Controls restored Corners state"))
  await unrelatedSave(p,sent)
  await cardStyle(p,2)
  await oneValue(p,"Corners","13")
}
async function resetFocus(p:Studio){
  await cardStyle(p,1)
  await changeStyle(p,"Corners",17)
  await expect.poll(()=>area(p).evaluate((el:any)=>el.ownerDocument.defaultView.__LG_INSPECTOR__.studio.waiting().length)).toBe(0)
  await unfoldAll(p)
  const size=visible(area(p),'[data-look-key="text.size"] input[type=number]')
  same(await size.count(),1,"one Text size field after opening Size")
  await size.waitFor()
  const reset=visible(area(p),'[data-look-key="box.corners.all"] [data-look-reset]').first()
  const hold=await holdChange(p,"first_card","box.corners.all")
  try{
    await reset.click()
    await hold.ready()
    await size.focus()
    const original=(await size.elementHandle())!
    const keep=async(value:string)=>same(await original.evaluate((e:any)=>[e.isConnected,e.ownerDocument.activeElement===e,e.value]),
      [true,true,value],"Controls Text size focus after Reset")
    const before=await size.inputValue()
    await hold.finish()
    await keep(before)
    await size.fill("23")
    await proveFault(p,"Controls","erase focused Text size during Reset","Text size focus after Reset",size,e=>{
      const old=e.value
      e.value=""
      return ()=>{e.value=old}
    },()=>keep("23"))
    await size.press("Tab")
    await saveReload(p)
    await cardStyle(p,1)
    await unfoldAll(p)
    same(await size.inputValue(),"23","Text size after Reset and reload")
    same(await reset.count(),0,"Corners reset after reload")
  }finally{hold.release()}
}
async function pendingHistory(p:Studio){
  await jumpToTiming(p)
  await timingDevice(p,false)
  const qid=location.get(titleEntry)!.qid
  const hold=await holdChange(p,qid,"motion.in.delay_ms")
  const draft=()=>area(p).evaluate((e:any,id:string)=>e.ownerDocument.defaultView.__LG_INSPECTOR__.studio.waiting()
    .filter((h:any)=>h.qid===id).map((h:any)=>h.edits["motion.in.delay_ms"]),qid)
  try{
    const {wait}=await titleControls(p)
    await wait.fill("1.8")
    same(await draft(),[1800],"shared Wait while focused")
    await hold.ready()
    await pickTiming(p,"Button")
    const again=await pickTiming(p,"Title")
    await proveFault(p,"Controls","lose shared Wait on remount","shared Wait on remount",again,e=>{
      const old=e.value;e.value="0.2";return ()=>{e.value=old}
    },async()=>same(await again.inputValue(),"1.8","Controls shared Wait on remount"))
    await p.keyboard.press(process.platform==="darwin" ? "Meta+z" : "Control+z")
    await expect.poll(draft,{message:"Undo before reply"}).toEqual([])
    await p.keyboard.press(process.platform==="darwin" ? "Meta+Shift+z" : "Control+Shift+z")
    await expect.poll(draft,{message:"Redo before reply"}).toEqual([1800])
    noSaves(p)
    await hold.finish()
    await saveReload(p)
    await selectPart(p,"Title","Animation")
    await jumpToTiming(p)
    same(await (await titleControls(p)).wait.inputValue(),"1.8","Redo saved after reload")
  }finally{hold.release()}
}
async function checkTimingAlert(p:Studio){
  const row=titleLine(p)
  const alert=visible(row,"[data-timing-alert]")
  const measure=async()=>{
    const state=await area(p).evaluate((host:any,id:string)=>{
      const shown=(e:any)=>e.checkVisibility({checkVisibilityCSS:true}) && e.offsetWidth
      const notes=[...host.querySelectorAll("[role=alert],[data-timing-alert]")].filter(e=>shown(e) && e.innerText.includes("Not changed. Try again."))
      const retries=[...host.querySelectorAll("button")].filter(e=>shown(e) && e.innerText.trim()==="Retry")
      const note=notes[0],line=note?.closest("[data-timing-part]"),label=line?.querySelector("[role=button]")
      return [notes.length,retries.length,line?.dataset.timingPart===id,!!note?.contains(retries[0]),
        !!label && note.getBoundingClientRect().top>=label.getBoundingClientRect().bottom]
    },location.get(titleEntry)!.qid)
    same(state,[1,1,true,true,true],"Controls one refusal below Title")
  }
  await proveFault(p,"Controls","hide the refusal while another row has focus","one refusal below Title",alert,hideProbe,measure)
}
function timingCount(p:Studio){
  const qid=location.get(titleEntry)!.qid
  const chip=visible(p,"[data-studio-validation-chip]").first()
  const findings=()=>area(p).evaluate((e:any)=>{
    const all=e.ownerDocument.defaultView.__studio.checks.all()
    return {
      blocking:all.filter((r:any)=>r.here && r.level==="block").length,
      timing:all.filter((r:any)=>r.level!=="ok" && r.rule==="timing")
        .map((r:any)=>({qid:r.qid,rule:r.rule,field:r.field})),
    }
  })
  return async(n:number)=>{
    const {blocking,timing}=await findings()
    same(await chip.getAttribute("data-issue-count"),String(blocking),"Checks blocking this section")
    same(timing,n ? [{qid,rule:"timing",field:"motion.in.delay_ms"}] : [],"Checks timing finding")
  }
}
async function timingChecks(p:Studio){
  const qid=location.get(titleEntry)!.qid
  let refuse=true
  await jumpToTiming(p)
  await timingDevice(p,false)
  const chip=visible(p,"[data-studio-validation-chip]").first()
  const count=timingCount(p)
  await count(0)
  await p.route("**/looks/plan*",async route=>{
    const body=route.request().postDataJSON()
    if(!refuse || !body.changes || body.part?.questionId!==qid)return route.fallback()
    await route.fulfill({status:500,json:{}})
  })
  const {wait}=await titleControls(p)
  await wait.fill("1.9")
  await titleLine(p).locator("[data-timing-alert]").waitFor()
  await checkTimingAlert(p)
  await count(1)
  await selectPart(p,"Title","Style")
  await awaitLooks(p)
  await proveFault(p,"One place","duplicate timing Retry in Style","timing refusal in Style",area(p),e=>{
    const b=e.ownerDocument.createElement("button")
    b.textContent="Retry";e.append(b);return ()=>b.remove()
  },async()=>check(!/Not changed\. Try again\.|\bRetry\b/.test(await seen(area(p))),"One place timing refusal in Style",await seen(area(p))))
  await chip.click()
  const finding=visible(p,'[data-studio-check-panel] [data-check-rule=timing]')
  await finding.waitFor()
  await proveFault(p,"Controls","hide the Timing finding in Checks","Checks Title At",finding,hideProbe,async()=>{
    const messages=await finding.allInnerTexts()
    check(messages.length===1 && /Title · At\b.*Not changed\. Try again\./s.test(messages[0]!),"Controls Checks Title At",messages)
  })
  await finding.getByText(exact("Fix ›")).click()
  await titleFields(p).title.waitFor()
  await activeTab(p,"Timing")
  await checkTimingAlert(p)
  same(await (await titleControls(p)).wait.inputValue(),"1.9","Fix picks refused Title")
  refuse=false
  await titleLine(p).getByRole("button",{name:"Retry"}).click()
  await titleLine(p).locator("[data-timing-alert]").waitFor({state:"hidden"})
  await count(0)
  await saveReload(p)
  await count(0)
  await selectPart(p,"Title","Animation")
  await jumpToTiming(p)
  same(await (await titleControls(p)).wait.inputValue(),"1.9","Checks retry stored")
  await restoreWait(p,"1.9")
}
async function restoreWait(p:Studio,displayed:"1.9"|"0"){
  const count=timingCount(p)
  const restored=(await titleControls(p)).wait
  same(await restored.inputValue(),displayed,"displayed Wait before refusal")
  await count(0)
  const sent=await refuseChanges(p)
  await restored.fill("2.1")
  await titleLine(p).locator("[data-timing-alert]").waitFor()
  await count(1)
  same([sent.length,sent[0]?.["motion.in.delay_ms"]],[1,2100],"one refused Wait change")
  if(displayed==="0"){
    // T226.2 turns a positive Wait into At time. At time 0 is still an explicit start.
    const {list}=titleFields(p)
    same(await selectedStart(list),"At time","positive Wait changed the start")
    if(p.wide===390)await list.getByRole("button",{name:"With screen",exact:true}).click()
    else await list.selectOption({label:"With screen"})
    same(await selectedStart(list),"With screen","restored start")
  }else await restored.fill(displayed)
  await idlePaint(p)
  await proveFault(p,"Controls","retain restored Wait refusal","restored Wait state",titleLine(p),e=>{
    const n=e.ownerDocument.createElement("div")
    n.textContent="Not changed. Try again."; e.append(n)
    return ()=>n.remove()
  },async()=>same([sent.length,await restored.inputValue(),/Not changed\. Try again\.|Retry/.test(await titleLine(p).innerText()),
    await area(p).evaluate((e:any)=>e.ownerDocument.defaultView.__LG_INSPECTOR__.studio.waiting().length)],
    [1,displayed,false,0],"Controls restored Wait state"))
  await count(0)
  await unrelatedSave(p,sent)
  await count(0)
  await selectPart(p,"Title","Animation")
  await jumpToTiming(p)
  same(await (await titleControls(p)).wait.inputValue(),displayed,"displayed Wait after unrelated save")
}
async function longTimeline(width:Width){
  const place=await makeLive(false),prefix="A very long description shared by both of these timeline entries "
  const words=[prefix+"one",prefix+"two"]
  s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?")
    .run(JSON.stringify({components:[text("first",words[0]!),text("second",words[1]!),go_on("next")]}),place.sec)
  const p=await windowFor(width,place,"live")
  await selectPart(p,"Section","Timing")
  const labels=visible(area(p),'[data-timing-part="first"]>[role=button],[data-timing-part="second"]>[role=button]')
  await proveFault(p,"Words","slice the timeline name at 24 letters","timeline full names",labels.first(),e=>{
    const old=e.textContent;e.textContent=old.slice(0,24)
    return ()=>{e.textContent=old}
  },async()=>{
    const seen=await labels.evaluateAll((els:any[])=>els.map(el=>{
      const css=el.ownerDocument.defaultView.getComputedStyle(el)
      return [el.textContent,el.title,css.textOverflow,css.whiteSpace,css.overflowX,el.scrollWidth>el.clientWidth]
    }))
    same(seen,words.map(w=>["Text · "+w,"Text · "+w,"ellipsis","nowrap","hidden",true]),"Words timeline full names")
  })
  noSaves(p)
}
async function classicTiming(p:Studio,mode:"aborted"|"cut"){
  const qid=location.get(titleEntry)!.qid
  const before=stored(p)
  const changes:Obj[]=[]
  let failed=false
  await p.route("**/looks/plan*",async route=>{
    const body=route.request().postDataJSON()
    if(body.part?.questionId!==qid) return route.fallback()
    if(body.changes){ changes.push(body.changes); return route.fallback() }
    if(failed) return route.fallback()
    failed=true
    if(mode==="aborted") return route.abort("failed")
    return route.fulfill({status:200,contentType:"application/json",body:'{"node":{'})
  })
  await jumpToTiming(p)
  await expect.poll(()=>failed,{message:"classic Title read intercepted"}).toBe(true)
  await readFailure(p)
  same(stored(p),before,"classic failed read touched storage")
  noSaves(p)
  await reopen(p)
  await selectPart(p,"Title","Animation")
  await awaitLooks(p)
  await jumpToTiming(p)
  await idlePaint(p)
  const {wait}=await titleControls(p)
  await wait.fill("1.5")
  await wait.press("Tab")
  await idlePaint(p)
  same(changes,[],"Controls classic change sent to look writer")
  await saveReload(p)
  const saved=stored(p).content.components[1]
  same(saved.props.dyn.motion.delay_s,1.5,"Controls classic delay stored")
  same(saved.look,before.content.components[1].look,"Controls classic Timing added look")
  same(changes,[],"Controls classic save sent to look writer")
  await selectPart(p,"Title","Animation")
  await jumpToTiming(p)
  const box=(await titleControls(p)).wait
  await proveFault(p,"Controls","lose classic Wait on "+mode+" read","classic Wait after reload",box,e=>{
    const old=e.value;e.value="0.2";return ()=>{e.value=old}
  },async()=>same(await box.inputValue(),"1.5","Controls classic Wait after reload"))
}
async function lateTiming(p:Studio,reopenSame=false){
  const qid=location.get(titleEntry)!.qid
  let allowRead!:()=>void,reading=false
  const initial=new Promise<void>(resolve=>{allowRead=resolve})
  let release!:()=>void, held=false, answered=false
  const gate=new Promise<void>(done=>{release=done})
  await p.route("**/looks/plan*",async route=>{
    const req=route.request(), body=req.postDataJSON()
    if(!reading && !body.changes && body.part?.questionId===qid){
      reading=true
      await initial
      return route.fallback()
    }
    if(held || !body.changes || body.part?.questionId!==qid) return route.fallback()
    held=true
    const response=await s.ask(new URL(req.url()).pathname,{method:req.method(),headers:req.headers(),body:req.postData()})
    const reply=await response.text()
    await gate
    await route.fulfill({status:response.status,contentType:"application/json",body:reply})
    answered=true
  })
  try {
    await jumpToTiming(p)
    await expect.poll(()=>reading,{message:"Title timing read intercepted"}).toBe(true)
    const fields=titleFields(p)
    same([await startField(fields.list).isDisabled(),await fields.wait.isDisabled()],[true,true],"Controls pending Title read")
    allowRead()
    const {wait}=await titleControls(p)
    await wait.fill("1.3")
    await expect.poll(()=>held,{message:"Title change intercepted while typing"}).toBe(true)
    same(await p.locator("#lg-section-save").isEnabled(),true,"Save on while typing Wait")
    const handle=(await wait.elementHandle())!
    const read=async()=>{
      const state=await handle.evaluate((e:any)=>[e.isConnected,e.ownerDocument.activeElement===e,e.value])
      same(state,[true,true,"1.3"],"Controls late Title Wait")
    }
    await read()
    if(reopenSame){
      await wait.press("Tab")
      await selectPart(p,"Title","Animation")
      await awaitLooks(p)
      const second=p.waitForResponse(res=>{
        if(!res.url().includes("/looks/plan")) return false
        const body=res.request().postDataJSON()
        return !body.changes && body.part?.questionId===qid
      })
      const [reply]=await Promise.all([second,jumpToTiming(p)])
      await reply.finished()
      await idlePaint(p)
      const fresh=(await titleControls(p)).wait
      await fresh.fill("1.7")
      await fresh.press("Tab")
      await idlePaint(p)
      release()
      await expect.poll(()=>answered,{message:"older Wait released last"}).toBe(true)
      await idlePaint(p)
      await saveReload(p)
      await selectPart(p,"Title","Animation")
      await jumpToTiming(p)
      const saved=(await titleControls(p)).wait
      await expect.poll(()=>saved.inputValue(),{message:"latest Wait after two openings"}).toBe("1.7")
      await proveFault(p,"Controls","restore the earlier deferred Wait","latest Wait",saved,e=>{
        const old=e.value;e.value="1.3";return ()=>{e.value=old}
      },async()=>same(await saved.inputValue(),"1.7","Controls latest Wait after reload"))
      return
    }
    release()
    await expect.poll(()=>answered,{message:"Title timing reply delivered"}).toBe(true)
    await idlePaint(p)
    await proveFault(p,"Controls","restore stale Wait while typing","late Title Wait",wait,e=>{
      const before=e.value;e.value="0.2";return ()=>{e.value=before}
    },read)
    await saveReload(p)
    await selectPart(p,"Title","Animation")
    await jumpToTiming(p)
    await expect.poll(()=>titleFields(p).wait.inputValue(),{message:"typed Wait after reload"}).toBe("1.3")
  } finally { allowRead();release() }
}
async function refusedStartLine(p:Studio,row:Locator){
  const dot=visible(row,"[data-here-dot]").first()
  const measure=async()=>{
    const line=await row.evaluate((e:any)=>{
      const doc=e.ownerDocument,nodes=doc.createTreeWalker(e,4),range=doc.createRange()
      const words:Record<string,any>={}
      const painted=(el:any)=>el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
        el.getBoundingClientRect().width>0 && el.getBoundingClientRect().height>0
      for(let n;(n=nodes.nextNode());){
        const name=n.data.trim()
        if(!/^(Title starts|Reset|Retry|Not changed\. Try again\.)$/.test(name))continue
        range.selectNodeContents(n)
        const r=range.getBoundingClientRect()
        const button=n.parentElement.closest("button")
        if(button && !painted(button))continue
        if(r.width && r.height && !words[name])words[name]=r
      }
      const box=(s:string)=>[...e.querySelectorAll(s)].find(painted)?.getBoundingClientRect()
      const mark=box("[data-here-dot]"),desktop=box("[data-timing-desktop]"),list=box("select[data-timing-starts],[data-timing-starts] + [data-choice-bar]")
      const name=words["Title starts"],reset=words.Reset,note=words["Not changed. Try again."],retry=words.Retry
      const wait=box("[data-timing-wait] input,input[data-timing-wait]")
      const ordered=mark && name && desktop && reset && list && note && retry && wait &&
        mark.right<=name.left+1 && name.right<=desktop.left+1 && desktop.right<=reset.left+1 &&
        [mark,desktop,reset].every(x=>x.top<name.bottom && x.bottom>name.top && x.bottom<=list.top+1) &&
        list.bottom<=wait.top+1 && retry.top<note.bottom && retry.bottom>note.top && retry.left>=note.right-1 &&
        list.bottom<=Math.min(retry.top,note.top)+1 && Math.max(retry.bottom,note.bottom)<=wait.top+1
      return {ordered,mark,name,desktop,reset,list,note,retry,wait}
    })
    check(line.ordered,"Words refused Start marker and name",line)
    same((await panelText(p,panel)).filter(f=>f.says.includes("dot without setting name")),[],"Words")
  }
  await proveFault(p,"Words","detach refused Start marker","refused Start marker",dot,e=>{
    const old=e.style.cssText
    e.style.setProperty("transform","translateY(36px)","important")
    e.style.setProperty("display","inline-block","important")
    return ()=>{e.style.cssText=old}
  },measure)
}
async function refusedTiming(p:Studio,setting:"Wait"|"Start",measureLine=false){
  const qid=location.get(titleEntry)!.qid, before=stored(p)
  let refusing=true, failed=0, retried=false
  const sent:Obj[]=[]
  await p.route("**/looks/plan*",async route=>{
    const body=route.request().postDataJSON()
    if(body.part?.questionId!==qid || !body.changes) return route.fallback()
    sent.push(body.changes)
    if(!refusing){ retried=true; return route.fallback() }
    failed++
    await route.fulfill({status:500,json:{message:"Timing backend ".repeat(30)}})
  })
  const device=setting==="Wait" ? "desktop" : "mobile"
  await jumpToTiming(p)
  await timingDevice(p,device==="desktop")
  if(device==="desktop")await pressedDesktop(desktopTiming(p))
  const {list,wait}=await titleControls(p)
  if(setting==="Wait"){
    await wait.fill("1.4")
    await wait.press("Tab")
  } else await changeStart(list)
  await expect.poll(()=>failed,{message:"Title change reached server"}).toBeGreaterThan(0)
  // Save retries the write. The failure belongs to Timing even when the
  // operator is elsewhere, so return explicitly after the failed request.
  await chooseRow(p,"next","part-button")
  await p.locator("#lg-section-save").click()
  await expect.poll(()=>failed,{message:"Save retries the refused setting"}).toBeGreaterThan(1)
  await selectPart(p,"Title","Animation")
  await jumpToTiming(p)
  await titleControls(p)
  const row=titleLine(p)
  const retry=row.getByRole("button",{name:"Retry",exact:true}).filter({visible:true})
  await retry.waitFor()
  await idlePaint(p)
  const retained=async()=>{
    const fields=await titleControls(p)
    if(setting==="Wait") same(Number(await fields.wait.inputValue()),1.4,"refused Wait retained")
    else check(/previous|above/i.test(await selectedStart(fields.list)),"refused Start retained",await selectedStart(fields.list))
  }
  await activeTab(p,"Timing")
  await retained()
  if(setting==="Wait"){
    const input=await (await titleControls(p)).wait.boundingBox(), alert=await row.locator("[data-timing-alert]").boundingBox()
    check(input && alert && Math.abs(input.x-alert.x)<=1 && input.y+input.height<=alert.y+1,"Wait refusal under its number",{input,alert})
  }
  const checkRetry=async()=>{
    const inView=await retry.evaluateAll((buttons:any[])=>buttons.map(b=>{
      const r=b.getBoundingClientRect(),d=b.ownerDocument
      return r.top>=0 && r.bottom<=d.defaultView.innerHeight && b.contains(d.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
    }))
    same(inView,[true],"Controls timing Retry in view")
    const line=row.getByText(/^Not changed\. Try again\.(?:\s*Retry)?$/).filter({visible:true}).first()
    const refusal=await line.boundingBox({timeout:1500})
    check(refusal && refusal.y>=0 && refusal.y+refusal.height<=height(p.wide),"timing refusal at Title",await seen(area(p)))
  }
  await checkTimingAlert(p)
  if(measureLine)return refusedStartLine(p,row)
  await proveFault(p,"Controls","hide "+setting+" Retry at Title","timing Retry in view",retry,hideProbe,checkRetry)
  same(await desktopTiming(p).getAttribute("aria-pressed"),String(device==="desktop"),"refused Timing device")
  if(setting==="Wait") await proveFault(p,"Controls","revert refused Desktop to phone","refused Desktop",desktopTiming(p),e=>{
    e.setAttribute("aria-pressed","false");return ()=>e.setAttribute("aria-pressed","true")
  },async()=>same(await desktopTiming(p).getAttribute("aria-pressed"),"true","Controls refused Desktop"))
  same(stored(p),before,"refused timing changed storage")
  noSaves(p)
  check(!(await p.locator("body").innerText()).includes("Timing backend"),"Words timing server text",await seen(area(p)))
  await design.picture(p,"panel-section-timing-refused-"+setting.toLowerCase())
  refusing=false
  await retry.click()
  await expect.poll(()=>retried,{message:"Retry resent "+setting}).toBe(true)
  await retry.waitFor({state:"hidden"})
  await saveReload(p)
  await selectPart(p,"Title","Animation")
  check(sent.length>=2 && sent.every(change=>Object.keys(change).some(key=>key.endsWith("@desktop")===(device==="desktop"))),"Timing refusal and Retry keys",sent)
  await jumpToTiming(p)
  if(setting==="Wait"){
    await timingDevice(p,false)
    await expect.poll(()=>titleFields(p).wait.inputValue(),{message:"phone Wait unchanged"}).toBe("0.2")
    await timingDevice(p,true)
    await expect.poll(()=>titleFields(p).wait.inputValue(),{message:"desktop Wait after Retry"}).toBe("1.4")
  }
  await retained()
}

async function timingEdit(p:Studio){
  const before=stored(p).content.components
  const inspect=async(seconds:string,changed=true)=>{
    const {list,wait}=await titleControls(p)
    const start=(await selectedStart(list)) || ""
    check((changed ? /previous|above/i : /screen|section|time|delay/i).test(start),"Title start",start)
    same(Number(await wait.inputValue()),Number(seconds),"Title Wait")
    if(!changed){
      await changeStart(list)
      await idlePaint(p)
    }
    return wait
  }
  await jumpToTiming(p)
  const wait=await inspect("0.2",false)
  await wait.fill("1.7"); await wait.press("Tab"); await idlePaint(p)
  for(const device of ["desktop","mobile"]){
    await visible(p,'[data-canvas-switch="'+device+'"]').first().click()
    await idlePaint(p)
    await inspect("1.7")
  }
  await selectPart(p,"Title","Animation")
  await jumpToTiming(p); await inspect("1.7")
  await saveReload(p)
  const saved=stored(p).content.components
  same([saved[0],saved[2]],[before[0],before[2]],"only Title timing changes")
  check(!isDeepStrictEqual(saved[1],before[1]),"no change to Title",saved)
  await selectPart(p,"Title","Animation")
  await jumpToTiming(p); await inspect("1.7")
  await selectPart(p,"Title","Animation")
  check(/\b1\.7\s*s/.test(await starts(p).innerText()),"Title wait after reload",await seen(area(p)))
}
function timelineLabel(p:Page,part:"Title"|"Button"){
  const caption=part==="Button" ? /^Button\s*[-·–]\s*Continue/ : /^Title\s*[-·–]\s*Sample headline/
  return visible(area(p),"[data-timing-part]>[role=button]").filter({hasText:caption})
}
async function pickTiming(p:Studio,part:"Title"|"Button",enter=false){
  const label=timelineLabel(p,part)
  if(enter){
    const action=label.locator("xpath=ancestor-or-self::*[self::button or @tabindex or @role='button'][1]")
    await action.press("Enter")
  }else await label.click()
  await idlePaint(p)
  await visible(area(p),"[data-part-start]").filter({hasText:new RegExp(part+" starts","i")}).waitFor()
  const row=visible(area(p),"[data-part-start]").filter({hasText:new RegExp(part+" starts","i")})
    .locator("xpath=ancestor-or-self::*[.//*[@data-timing-starts] and .//*[@data-timing-wait]][1]")
  await visible(row,"select[data-timing-starts],[data-timing-starts] + [data-choice-bar]").waitFor()
  await expect.poll(()=>visible(row,"[data-timing-desktop]").isEnabled(),{message:part+" Timing supported"}).toBe(true)
  const selected=titleTimeline(p)
  await proveFault(p,"Controls","lose timeline selection on "+(enter?"Enter":"click"),"timeline selection",selected,e=>{
    e.removeAttribute("aria-current")
    return ()=>e.setAttribute("aria-current","true")
  },async()=>{
    const names=await selected.allInnerTexts()
    check(names.length===1 && names[0]!.includes(part),"Controls timeline selection "+part,names)
  })
  const wait=visible(row,"[data-timing-wait] input,input[data-timing-wait]")
  await wait.waitFor()
  return wait
}
async function lateRefusal(p:Studio,destination:"Button Wait"|"Button Content"){
  const qid=location.get(titleEntry)!.qid, before=stored(p)
  let release!:()=>void,held=false,retried=false,refusing=true
  const gate=new Promise<void>(ok=>{release=ok})
  await p.route("**/looks/plan*",async route=>{
    const body=route.request().postDataJSON()
    if(body.part?.questionId!==qid || !body.changes)return route.fallback()
    if(!refusing){retried=true;return route.fallback()}
    held=true
    await gate
    await route.fulfill({status:500,json:{message:"Title refused"}})
  })
  const timing=destination==="Button Wait", typed=timing ? "1.7" : "Proceed"
  try{
    await jumpToTiming(p)
    await timingDevice(p,false)
    if(timing)await pickTiming(p,"Title")
    const {wait}=await titleControls(p)
    await wait.fill("1.3")
    await wait.press("Tab")
    await expect.poll(()=>held,{message:"held Title change"}).toBe(true)
    const label=visible(area(p),'[data-insp-control="part-button/content/label"] [data-insp-input]').first()
    if(!timing){
      await chooseRow(p,"next","part-button")
      await openTab(p,"Content")
    }
    const field=timing ? await pickTiming(p,"Button") : label
    if(timing)same(Number(await field.inputValue()),.6,"Button Wait before late refusal")
    await field.fill(typed)
    const original=await field.elementHandle()
    check(original,"missing focused "+destination,await seen(area(p)))
    const response=p.waitForResponse(r=>r.url().includes("/looks/plan") && r.status()===500 &&
      r.request().postDataJSON().part?.questionId===qid)
    release()
    await (await response).finished()
    await idlePaint(p)
    const intact=async()=>{
      const state=await original.evaluate((e:any)=>[e.isConnected,e.ownerDocument.activeElement===e,e.value])
      same(state,[true,true,typed],"Controls interrupted "+destination)
      await activeTab(p,timing ? "Timing" : "Content")
      if(timing)check((await titleTimeline(p).allInnerTexts()).join("").includes("Button"),"Button selection lost",await seen(area(p)))
    }
    await proveFault(p,"Controls","overwrite "+destination+" after late refusal","interrupted "+destination,field,e=>{
      const old=e.value
      e.value="0"
      return ()=>{e.value=old}
    },intact)
    if(timing){
      await checkTimingAlert(p)
      const errors=await area(p).evaluate((el:any)=>el.ownerDocument.defaultView.__studio.checks.all()
        .filter((r:any)=>r.rule==="timing").map((r:any)=>[r.qid,r.field]))
      same(errors,[[qid,"motion.in.delay_ms"]],"late timing failure counted while Button focused")
      await intact()
    }
    await field.press("Tab")
    await idlePaint(p)
    if(!timing){
      await selectPart(p,"Title","Animation")
      await jumpToTiming(p)
    }else await pickTiming(p,"Title")
    const title=await titleControls(p)
    const retry=titleLine(p).getByRole("button",{name:"Retry",exact:true})
    await retry.waitFor()
    same(await title.wait.inputValue(),"1.3","Title keeps refused Wait")
    await checkTimingAlert(p)
    same(stored(p),before,"late refusal storage")
    noSaves(p)
    refusing=false
    await retry.click()
    await expect.poll(()=>retried,{message:"retry original Title change"}).toBe(true)
    await retry.waitFor({state:"hidden"})
    await saveReload(p)
    await selectPart(p,"Title","Animation")
    await jumpToTiming(p)
    await timingDevice(p,false)
    await expect.poll(()=>titleFields(p).wait.inputValue()).toBe("1.3")
    if(!timing){await chooseRow(p,"next","part-button");await openTab(p,"Content")}
    const saved=timing ? await pickTiming(p,"Button",true) : label
    await expect.poll(()=>saved.inputValue(),{message:destination+" saved after late refusal"}).toBe(typed)
  }finally{release()}
}

async function failedDesktop(p:Studio){
  const before=stored(p)
  const phone=async()=> (await draftSection(p)).content.components.find((n:Obj)=>n.question_id==="next")
  const initial=await phone()
  same(initial.props.dyn.motion.delay_s,.6,"Phone Button Wait before read")
  await jumpToTiming(p)
  await timingDevice(p,true)
  let release!:()=>void,held=false
  const gate=new Promise<void>(ok=>{release=ok}),writes:Obj[]=[]
  await p.route("**/looks/plan*",async route=>{
    const body=route.request().postDataJSON()
    if(body.part?.questionId!=="next")return route.fallback()
    if(body.changes){writes.push(body.changes);return route.fallback()}
    held=true
    await gate
    await route.abort("failed")
  })
  const row=visible(area(p),"[data-part-start]").filter({hasText:/Button starts/i})
    .locator("xpath=ancestor-or-self::*[.//*[@data-timing-starts] and .//*[@data-timing-wait]][1]")
  const reset=row.getByRole("button",{name:/Reset/i})
  const wait=visible(row,"[data-timing-wait] input,input[data-timing-wait]").first()
  const disabled=async()=>{
    const device=visible(row,"[data-timing-desktop]")
    same(await device.getAttribute("aria-pressed"),"true","Desktop retained on Button")
    const start=visible(row,"select[data-timing-starts],[data-timing-starts] + [data-choice-bar]")
    same([await startField(start).isDisabled(),await wait.isDisabled(),(await reset.evaluateAll((els:any[])=>els.every(e=>e.disabled)))],
      [true,true,true],"Controls unsafe Desktop controls")
  }
  try{
    await timelineLabel(p,"Button").click()
    await expect.poll(()=>held,{message:"Button timing support read"}).toBe(true)
    await row.waitFor()
    await proveFault(p,"Controls","allow unconfirmed Desktop Wait","unsafe Desktop controls",wait,enableProbe,disabled)
    // A reset may not exist at all until an override has loaded.
    for(const b of await reset.all()){
      const at=await b.boundingBox()
      if(at)await p.mouse.click(at.x+at.width/2,at.y+at.height/2)
    }
    await disabled()
  } finally {release()}
  await readFailure(p)
  same(await phone(),initial,"Desktop Reset changed Phone")
  same(writes,[],"unconfirmed Desktop look writes")
  same(stored(p),before,"Desktop fallback changed storage")
  noSaves(p)
}

async function focusedCard(p:Studio){
  let release!:()=>void,held=false,delivered=false
  const gate=new Promise<void>(ok=>{release=ok})
  await p.route("**/looks/plan*",async route=>{
    const req=route.request(), body=req.postDataJSON()
    if(held || body.changes || body.part?.questionId!=="first_card") return route.fallback()
    held=true
    const response=await s.ask(new URL(req.url()).pathname,{method:req.method(),headers:req.headers(),body:req.postData()})
    const reply=await response.text()
    await gate
    await route.fulfill({status:response.status,contentType:"application/json",body:reply})
    delivered=true
  })
  const field=visible(area(p),'[data-insp-control="part-card/style/border-width"] input:not([type=hidden])').first()
  try{
    await chooseRow(p,"first_card","part-card")
    await openTab(p,"Style")
    await expect.poll(()=>held,{message:"held first Card look"}).toBe(true)
    await area(p).evaluate(openFolds)
    await field.fill("3")
    const original=await field.elementHandle()
    check(original,"Missing original Border width",await seen(area(p)))
    release()
    await expect.poll(()=>delivered,{message:"Card look returned"}).toBe(true)
    await idlePaint(p)
    const stayed=async()=>same(await original.evaluate((e:any)=>[e.isConnected,e===e.ownerDocument.activeElement,e.checkVisibility(),e.value]),
      [true,true,true,"3"],"Controls focused original Card field")
    await proveFault(p,"Controls","restore stale Border width before blur","focused original Card field",field,e=>{
      const old=e.value;e.value="1";return ()=>{e.value=old}
    },stayed)
    await original.press("Tab")
    await original.dispose()
    await awaitLooks(p)
    await saveReload(p)
    await cardStyle(p,1)
    await oneValue(p,"Border width","3")
  } finally {release()}
}

async function namedRefusal(p:Studio){
  await cardStyle(p,1)
  const before=stored(p)
  let release!:()=>void,held=false,combined=false
  const gate=new Promise<void>(ok=>{release=ok}),attempts:Obj[]=[]
  await p.route("**/looks/plan*",async route=>{
    const body=route.request().postDataJSON(),changes=body.changes
    if(!changes || body.part?.questionId!=="first_card")return route.fallback()
    attempts.push(changes)
    held=true
    await gate
    if("box.corners.all" in changes && "box.border.width" in changes)combined=true
    await route.fulfill({status:400,json:{refused:[
      {key:"box.corners.all",reason:"Choose a smaller value."},
      ...("box.border.width" in changes ? [{key:"box.border.width",reason:"",held:true}] : [])
    ]}})
  })
  try{
    await enter(p,"Corners","17")
    await expect.poll(()=>held,{message:"first pending setting"}).toBe(true)
    await enter(p,"Border width","3")
  } finally {release()}
  await expect.poll(()=>combined || JSON.stringify(attempts),{message:"combined request"}).toBe(true)
  await chooseRow(p,"next","part-button")
  await p.locator("#lg-section-save").click()
  const target=visible(area(p),'[data-look-key="box.corners.all"]').first()
  await target.waitFor()
  const read=async()=>{
    const named=await target.evaluateAll((rows:any[])=>rows.some(row=>{
      const messages=[...row.querySelectorAll("button,[role=alert],output,[data-look-status],.form-error,span")]
      return messages.some(e=>e.checkVisibility() && /Corners needs a valid value\.|Retry|smaller|Not changed|Corners:|try again/i.test(e.innerText)) ||
        /Corners needs a valid value\.|Retry|smaller|Not changed|Corners:|try again/i.test(row.innerText)
    }))
    check(named,"Controls refusal must identify Corners",await seen(area(p)))
  }
  await idlePaint(p)
  await proveFault(p,"Controls","hide refused Corners","refusal must identify Corners",target,hideProbe,read)
  await oneValue(p,"Corners","17")
  await oneValue(p,"Border width","3")
  same(stored(p),before,"refused settings saved")
  noSaves(p)
}

async function raceCards(p: Studio, mode: "late" | "cut") {
  function signal() { let resolve!:()=>void; const wait = new Promise<void>(ok=>{resolve=ok}); return {wait,resolve} }
  const gate = signal(), held = signal(), done = signal()
  let caught = false
  await p.route("**/looks/plan*", async route => {
    const req = route.request(), body = req.postDataJSON()
    if (caught || body.part?.questionId !== "first_card" || body.changes) return route.fallback()
    caught = true
    const res = await s.ask(new URL(req.url()).pathname, { method: req.method(), headers: req.headers(), body: req.postData() })
    const reply = await res.text()
    held.resolve(); await gate.wait
    try {
      await route.fulfill({ status: res.status, contentType: "application/json", body: mode === "cut" ? reply.slice(0, Math.floor(reply.length / 2)) : reply })
    } finally { done.resolve() }
  })
  try {
    await chooseRow(p, "first_card", "part-card")
    await openTab(p, "Style")
    await Promise.race([held.wait, exactWait(p, 15_000).then(() => { throw Error("No settings read for first Card " + JSON.stringify(p.sent)) })])
    await cardStyle(p,2); await oneValue(p,"Corners","13")
  } finally { gate.resolve() }
  await done.wait; await awaitLooks(p)
}
function stored(p: Studio, section = p.place.sec): Obj {
  same(p.place.sec, section, "section id before reading storage")
  same(new URL(p.url()).pathname, new URL(editSection(section)).pathname, "open section before reading storage")
  const row = s.db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(section)
  const { content_json, design_overrides_json, headline_text, subheadline_text, continue_mode, section_name, status } = row
  return { content: JSON.parse(content_json), design: JSON.parse(design_overrides_json ?? "null"), headline_text, subheadline_text, continue_mode, section_name, status }
}
function onlyStored(p: Studio, before: Obj, target: Target, label: string, n: number, device: Device = "Phone") {
  const want = structuredClone(before)
  const node = want.content.components.find((x:Obj)=>x.question_id===targetId[target])
  if (label === "Inner space") node.props.padding = "l"
  else if (!(label === "Top padding" && n === 16)) {
    const key = lookKeys[label]! + (device === "Desktop" ? "@desktop" : "")
    const role = target === "Button" ? "button" : "info_card"
    if (label==="Corners" && role==="button") delete node.design_overrides
    if (label==="Corners" && node.props) delete node.props.radius
    const looks = node.look ??= {}
    ;(looks[role] ??= {})[key] = n
  }
  const got = stored(p)
  if (target === "Button" && label === "Corners") {
    const button = got.content.components.find((part: Obj) => part.question_id === "next")
    if (isDeepStrictEqual(button?.design_overrides, {})) delete button.design_overrides
  }
  check(isDeepStrictEqual(got, want), "only " + target + " " + label + " changes", { want, got })
}
async function drawing(scope: Frame | Page, older: boolean) {
  const nodes = visible(scope, ".lg-card-panel, .lg-continue")
  await nodes.nth(older ? 1 : 2).waitFor()
  const styles = await nodes.evaluateAll((els: any[]) => els.map(el => {
    const style = (globalThis as any).getComputedStyle(el)
    const px = (prop: string) => parseFloat(style[prop])
    return {
      words: el.innerText.trim(), background: style.backgroundColor, colour: style.color,
      line: style.borderTop, shadow: style.boxShadow, font: style.font,
      padding: ["Top", "Right", "Bottom", "Left"].map(side => px("padding" + side)),
      radius: ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map(side => px("border" + side + "Radius")),
    }
  }))
  same(styles.map(x => x.words), older ? ["Safe", "Continue"] : ["Safe", "Safe", "Continue"], "visible Cards and Button")
  return styles
}
async function record(p: Studio, phase: string) {
  const store = stored(p)
  const v = await visitor(s, p.place.slug, p.wide, { height: height(p.wide), still: true })
  try {
    const styles = await drawing(v, !!p.place.older)
    const image = await v.screenshot({ animations: "disabled" })
    const dir = process.env.HAND_PICTURES || (process.env.DESIGN_PICS && join(process.env.DESIGN_PICS, "visitor"))
    if (dir) {
      mkdirSync(dir, { recursive: true })
      const path = join(dir, p.place.slug + "-" + phase + "-" + p.wide)
      writeFileSync(path + ".png", image)
      writeFileSync(path + ".json", JSON.stringify({ store, styles }, null, 2))
    }
    return { store, styles, image }
  } finally { await v.context().close() }
}
async function verifyChange(p: Studio, before: Awaited<ReturnType<typeof record>>, target: Target, label: string, n: number, device: Device = "Phone") {
  const after = await record(p, "after")
  const i = target==="Button" ? 2 : target==="Card 1" ? 0 : 1, want = structuredClone(before.styles)
  if (label === "Corners") want[i]!.radius = [n, n, n, n]
  else want[i]!.padding = n === 32 ? [32, 28, 32, 28] : [device === "Desktop" && p.wide === 390 ? 16 : n, 12, 16, 12]
  same(after.styles, want, "visitor styles")
  onlyStored(p, before.store, target, label, n, device)
  if (p.place.older) return
  const field = label === "Corners" ? "radius" : "padding"
  const verify = async(view:string,f:Frame)=>same((await drawing(f,false))[i]![field],want[i]![field],view+" "+target+" "+field)
  await verify("canvas",await canvas(p,p.wide,'.lg-card-panel'))
  if (label!=="Top padding") return
  await verify("Preview",await preview(p,p.wide,undefined,'.lg-card-panel'))
  const dev = await editor(s,p.wide)
  try {
    await dev.setViewportSize({width:p.wide,height:height(p.wide)})
    const playing = await play(dev,p.place.sec,p.place.quote,p.place.funnel,p.wide)
    try { await verify("Play",playing.frame) } finally { playing.stop() }
  } finally { await dev.context().close() }
}
const common: Record<string, [string, string, string?]> = {
  button: ["label|on-tap/action", "look|width|position"],
  choice: ["answers", "answers-per-row|answer-height"], "picture-answers": ["answers", "answers-per-row|answer-height|place"],
  "multi-select": ["answers", "answers-per-row|answer-height"], "yes-no": ["saved-as", "look"],
  dropdown: ["answers", "look"], number: ["units", "number-size"], slider: ["lowest|highest", "value-shown"],
  date: ["question-label", "look"], email: ["question-label", "look|box-fill"], phone: ["question-label", "look"],
  name: ["first-name|last-name", "look"], address: ["boxes/address-boxes-drag-to-reorder", "look"], zip: ["placeholder", "look"],
  "free-text": ["question-label", "look|box-fill"], amount: ["question-label", "number-size"], car: ["answers-come-from", "answers-per-row"],
  "tick-box": ["text-next-to-the-box", "card-around-it"], "question-group": ["questions-in-this-group", "space-between-questions"],
  contact: ["boxes-in-this-group", "space-between-boxes"], headline: ["headline", "size/exact-size|weight"], subheadline: ["subheadline", "size/exact-size|text-colour"],
  text: ["text|role/kind", "size/exact-size|alignment|text-colour", "count-up-when-shown"], highlight: ["number/the-number", "number-size/exact-number-size", "count-up-when-shown"],
  trust: ["text/items/badges", "background/background-colour"], legal: ["text", "alignment"], badge: ["text", ""], step: ["", ""],
  picture: ["picture", "height/exact-height|width/exact-width"], beforeafter: ["left-picture-before|right-picture-after", "exact-height/height|corners"],
  table: ["rows", "look"], divider: ["kind", "height"], iconlist: ["items", "columns-on-phones"],
  card: ["parts-inside", "background|card-colour|border|shadow|corners/round-corners|position/alignment"],
  group: ["parts-inside", "direction"], columns: ["left-column|right-column", "split"], grid: ["parts-inside", "columns-on-phones"],
  sticky: ["parts-inside", "stick-to|background"], slides: ["slides", "move-between-slides-with", "slide-change|auto-play-every"],
  foldout: ["items", "title-size/exact-title-size"], "loading-steps": ["steps-one-per-line-an-emoji-at-the-start-becomes-the-icon", "bar-colour", "each-bar-takes/all-bars-take/takes"],
  "ring-loader": ["fills", "ring-thickness", "takes"], "line-chart": ["starts-at|ends-at", "line-shape|fill-under-the-line", "takes"],
  "bars-chart": ["bars-1-to-8", "direction|colour", "each-bar-takes/all-bars-take"], cycle: ["words-in-the-loop-3-to-8", "shape"],
  scale: ["value|lowest|highest", "track"], rating: ["stars", "star-colour"], reviews: ["reviews", "layout"],
  timer: ["timer-from-funnel-values", "digits-look"], "in-page-progress": ["steps", "labels"],
  "answers-table": ["answers", ""], "answer-toast": ["message-for-each-answer", "look"], scratch: ["hidden-text", "cover-colour/cover-pattern"],
  popup: ["question|answers", "buttons-in-the-pop-up/button-look"], "plan-stages": ["stages", "tabs-look"], story: ["slides", "look"],
  "plan-cards": ["offer-from|plans-shown", "layout"], checkout: ["offer-from|show", "summary-look"],
  "exit-offer": ["headline", "shape"], "addon-offer": ["offer-from|add-on/visitor-picks", "button-colour|button-width"],
  "create-account": ["fields", "field-look"], "get-app": ["iphone-link|android-link|other-devices-link", "badge-look"],
}
const questions = new Set("choice picture-answers multi-select yes-no dropdown number slider date email phone name address zip free-text amount car tick-box".split(" "))
function readCommon(root:any) {
    const fields = [...root.querySelectorAll("[data-insp-control],[data-look-key],[data-setting],[data-part-timing]")].map(e => ({
      name:(e.dataset.inspControl || e.dataset.setting || (e.hasAttribute("data-part-timing") ? "starts" : "")).split("/").pop() as string,
      key:e.dataset.lookKey as string, open:e.checkVisibility() && e.getBoundingClientRect().height > 1,
      after:!!e.closest('[data-insp-group$="/content/after"]') }))
    for (const e of root.querySelectorAll("label,legend,.form-label,span,th,b,[data-design=label]")) {
      if (e.closest("summary,option,button,[hidden]")) continue
      for (const n of e.childNodes) if (n.nodeType === 3 && n.data.trim()) {
        const r = e.ownerDocument.createRange(); r.selectNodeContents(n)
        if (r.getBoundingClientRect().width && !e.closest("details:not([open])") &&
            (e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}) || e.ownerDocument.defaultView.getComputedStyle(e).display==="contents"))
          fields.push({name:n.data.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""), key:"", open:true, after:false})
      }
    }
    return fields
}
async function required(p: Studio, tab: string, part: string) {
  const rows = await visible(area(p), "[data-insp-tab]").first().evaluate(readCommon)
  checkCommon(rows,tab,part)
}
function checkCommon(rows:ReturnType<typeof readCommon>,tab:string,part:string) {
  const k = keyOf(part), want = (common[k]![partTabs.indexOf(tab)] || "").split("|").filter(Boolean)
  const optional = tab === "Content" && questions.has(k) ? ["save-the-answer-as/saves-to", "must-be-answered/required"] :
    tab === "Show when" ? ["show-when/show-this-group-when/only-when/condition","hide-on-this-screen","must-be-answered-only-when/required-when"] :
    tab === "Animation" ? ["how-it-appears/entrance","keeps-drawing-attention/loop"] : []
  if(tab==="Show when" && k==="question-group") want.push("must-be-answered-only-when/required-when")
  if (tab === "Animation" && !["popup","exit-offer","create-account"].includes(k)) optional.push("starts")
  for (const a of optional) if (rows.some(x => a.split("/").includes(x.name))) want.push(a)
  const aliases:Record<string,string> = {background:"box.fill.colour box.fill.style",border:"box.border.style box.border.colour",shadow:"box.shadow.blur box.shadow",
    alignment:"box.align text.align layout.align",corners:"box.corners.all","text-colour":"text.colour"}
  const missing = want.filter(item => {
    const names = item.split("/"), keys = names.flatMap(n => aliases[n]?.split(" ") ??
      MAP_ROWS.filter(r => r.entry === part && r.control.endsWith("/"+n)).flatMap(r => [...r.look,...r.draws ?? []]))
    return !rows.some(r => (r.open || r.after && ["plans-shown","visitor-picks"].includes(r.name)) &&
      (names.includes(r.name) || r.key && keys.includes(r.key)))
  })
  same(missing, [], "common settings missing or folded")
}
async function tabNames(p: Page) { return (await editorTabs(p).allInnerTexts()).map(t => t.trim()) }
async function tabs(p: Studio, allowed: string[], all = false) {
  const names = await tabNames(p)
  const expected = all ? allowed : allowed.filter(n => names.includes(n))
  const findings = (await design.judge(p, { root: panel, tabs: expected, tabsAt: panel + " " + tabBtn }))
    .filter(f => f.rule === "Side panel" || /tabs in|page scrolls sideways/.test(f.says))
  checkTabs(p.wide,expected,await editorTabs(p).evaluateAll(readTabs),findings)
}
function readTabs(els:any[]) {
  const names=els.map(e=>String(e.innerText).trim())
  const edges=els.map(e=>{
    const r = e.getBoundingClientRect(), outer = e.closest(".studio-cell-inspector").getBoundingClientRect()
    return { top: r.top, left: r.left, right: r.right, height: r.height, panelWidth: outer.width,
      cut: e.parentElement.scrollWidth > e.parentElement.clientWidth + 1 || r.left < outer.left - 1 || r.right > outer.right + 1 }
  })
  return {names,edges}
}
function checkTabs(wide:Width,expected:string[],{names,edges}:ReturnType<typeof readTabs>,findings:design.Finding[]) {
  check(names.length && names.join("|")===expected.join("|") && !findings.length &&
    edges.every((r, i) => !r.cut && (wide === 390 || r.panelWidth === 270) && r.top === edges[0]!.top &&
    r.height === edges[0]!.height && (!i || edges[i - 1]!.right <= r.left + 0.5)), "Side panel tabs", { expected, names, edges, findings })
}
function readSize(e:any) {
    const r=e.getBoundingClientRect(), first=[...e.querySelectorAll("input,button,a,summary,select,textarea,[data-outline-row],[role=tab]")].find(x=>x.checkVisibility() && x.offsetHeight)
    const containers = [e,...e.querySelectorAll("div,section,fieldset,details")].filter(x=>x.checkVisibility())
    const scroll = containers.filter(x=>x.scrollHeight>x.clientHeight &&
      /auto|scroll/.test(e.ownerDocument.defaultView.getComputedStyle(x).overflowY)).map(x=>[x.scrollHeight,x.clientHeight])
    const last=Math.max(0,...[...e.querySelectorAll("summary,[data-insp-fold],[data-look-tab-toggle],[data-design=fold]")]
      .filter(x=>x.checkVisibility() && x.offsetHeight).map(x=>x.getBoundingClientRect().bottom-r.top+e.scrollTop))
    const folds=[...e.querySelectorAll("details:not([open])>summary,[data-look-tab-toggle][aria-expanded=false],button[data-insp-fold][aria-expanded=false]")]
      .filter(x=>x.checkVisibility() && x.offsetHeight && (x.matches("[data-look-tab-toggle],[data-insp-fold],[data-design=fold]") ||
        x.parentElement.matches("[data-insp-group],[data-part-fold],.lg-insp-group") || x.innerText.trim()==="More")).flatMap((x):{name:string;h:number;offset:number|number[]}[]=>{
        const box=(x.tagName==="SUMMARY" ? x.parentElement : x).getBoundingClientRect()
        const more=x.parentElement.matches("[data-answer-more]") && x.closest("[data-choice-row],.lg-choice-row,[data-answer-row]")
        const arrows=more && [...more.querySelectorAll(".studio-choice-reorder button")].filter(b=>b.checkVisibility() && /^[↑↓]$/.test(b.innerText.trim()))
        if(more){
          const line=x.getBoundingClientRect()
          return arrows.length===2 && Math.abs(line.height-28)<.55 && arrows.every((b:any)=>{
            const r=b.getBoundingClientRect()
            const middle=(line.top+line.bottom)/2
            return middle>=r.top && middle<=r.bottom
          }) ? [] : [{name:x.innerText,h:line.height,offset:arrows.map((b:any)=>b.getBoundingClientRect().top-line.top)}]
        }
        // A summary may put the inset on a child. Measure the actual type.
        const walker=e.ownerDocument.createTreeWalker(x,4),range=e.ownerDocument.createRange()
        let offset=Infinity
        for(let n;(n=walker.nextNode());)if(/\p{L}/u.test(n.data)){
          range.selectNodeContents(n)
          const r=range.getBoundingClientRect()
          if(r.width>1){offset=(r.top+r.bottom-box.top-box.bottom)/2;break}
        }
        return Math.abs(box.height-(1+16+11.5*1.45))<=.55 && Math.abs(offset)<=1.5 ? [] : [{name:x.innerText,h:box.height,offset}]
      })
    return {scroll,folds,height:Math.max(e.scrollHeight,Math.round(r.height-2*e.clientTop),Math.round(last),...containers.map(x=>x.scrollHeight)),inside:e.clientHeight,bottom:r.bottom,first:first?.getBoundingClientRect().top-r.top+e.scrollTop}
}
async function fit(p:Studio,root:string) {
  checkFit(await p.locator(root).first().evaluate(readSize),p.wide)
}
function checkFit(size:ReturnType<typeof readSize>,wide:Width) {
  check(size.first<height(wide),"Minimal first setting",size)
  check(!size.scroll.length && size.height<=height(wide) && size.height<=size.inside && (wide===390 || size.bottom<=900),"Minimal fit",size)
}
// Independent choices must be switches even with only one currently on.
const several = ["Show %|Tick", "Hours|Minutes|Seconds", "Plans|Order summary|Payment", "Reviews|Fields"]
const extraOptions = {multi:several,boxSelector:colourSelector,textInput:hexInput}
function readExtras(root:any, {multi,boxSelector,textInput}:typeof extraOptions) {
    const css = (e:any, pseudo?:string) => e.ownerDocument.defaultView.getComputedStyle(e,pseudo)
    const visible = (e:any) => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
      e.getBoundingClientRect().width>1 && e.getBoundingClientRect().height>1
    const all = (sel:string) => [...root.querySelectorAll(sel)].filter(visible)
    const errors = {switch:[] as unknown[], choices:[] as unknown[], colour:[] as unknown[], folds:[] as unknown[]}
    const sw = '[role=switch],input[type=checkbox]'
    for (const group of new Set(all("[data-insp-several],[data-insp-option],[aria-pressed]").map(e => e.closest("[data-insp-several]") || e.parentElement))) {
      const options = [...group.querySelectorAll("[data-insp-option],[aria-pressed],"+sw)].filter(visible)
      const names = options.map(e => e.dataset.inspOption || e.ariaLabel || e.innerText.trim())
      if ((group.hasAttribute("data-insp-several") || multi.includes(names.join("|"))) && options.some(e => !e.matches(sw))) errors.switch.push(names)
    }
    const switchWords=(row:any)=>{
      const walker=row.ownerDocument.createTreeWalker(row,4),range=row.ownerDocument.createRange()
      const rects=[]
      for(let n;(n=walker.nextNode());){
        if(!n.data.trim())continue
        let parent=n.parentElement
        while(parent && css(parent).display==="contents")parent=parent.parentElement
        if(!parent || !visible(parent))continue
        const s=css(parent)
        if(/^inset\((?:50|100)%/.test(s.clipPath) || /^rect\(0px, 0px, 0px, 0px\)/.test(s.clip))continue
        range.selectNodeContents(n)
        rects.push(...[...range.getClientRects()].filter(b=>b.width>0 && b.height>0))
      }
      return rects
    }
    for (const el of all(sw)) {
      const after = css(el,"::after")
      const drawn = el.matches("button[role=switch]") && after.width==="26px" && after.height==="15px"
      const state = el.getAttribute("aria-checked")
      const on = drawn ? state==="true" : el.checked ?? state==="true"
      const bg = (drawn ? after : css(el)).backgroundColor
      let row = drawn ? el : el.parentElement
      // The inner switch can hide its duplicate name. Stop at its own setting.
      const setting=el.closest("[data-insp-type=toggle]") || (drawn ? el : root)
      let words=switchWords(row)
      while(row!==root && row!==setting && (!words.length || row.offsetWidth<=26) &&
          [...row.parentElement.querySelectorAll(sw)].filter(visible).length===1){
        row=row.parentElement
        const label=row===setting && row.matches("[data-insp-type=toggle]") && row.querySelector(".form-label")
        words=switchWords(label || row)
      }
      // The pseudo-element has no DOMRect. Its right inset is relative to the button's padding box.
      const r = el.getBoundingClientRect()
      const inset = drawn ? parseFloat(css(el).borderRightWidth) + (after.position==="absolute"
        ? parseFloat(after.right) : parseFloat(css(el).paddingRight) + (parseFloat(after.marginRight)||0)) : 0
      const right = row.getBoundingClientRect().right-r.right+inset
      const edge = drawn ? r.right-inset-26 : r.left
      const line = [row,row.parentElement].some(e => css(e).borderBottomWidth === "1px" && css(e).borderBottomColor === "rgb(238, 241, 246)")
      const left = words.some(b => b.right <= edge+1 && b.top < r.bottom && b.bottom > r.top)
      if (!left || !line || !(right >= -1 && right <= 12) || drawn && !["true","false"].includes(state) ||
          bg !== (on ? "rgb(27, 58, 92)" : "rgb(207, 214, 225)"))
        errors.switch.push({text:row.innerText,left,line,right,bg,on,state})
    }
    for (const e of all("select")) {
      if ((e.value || e.selectedIndex<0 || [...e.options].some(o=>o.defaultSelected && o.value)) && !e.selectedOptions[0]?.text.trim())
        errors.choices.push(["blank list",e.ariaLabel,e.value,e.selectedIndex])
      for (const option of e.options) {
        const want = ["-sm","minus_sm"].includes(option.value) ? "Minus small" :
          e.closest("[data-look-key]") && option.value==="custom" ? "Own" : ""
        if (want && !option.hidden && option.label.trim()!==want) errors.folds.push([want,option.label])
      }
    }
    const captions:Record<string,string> = {"hide-typing":"Hide typing","show-each-answer-s-small-line-under-its-label":"Small lines","all-bars-take":"Total time"}
    for (const row of all("[data-insp-control]")) {
      const want = captions[row.dataset.inspControl.split("/").pop()]
      if (want && !row.innerText.includes(want)) errors.folds.push([want,row.innerText])
    }
    for (const e of all("a,button,[role=link]")) if (/›$/.test(e.innerText.trim()) && !e.matches("[aria-expanded],[role=tab],[data-outline-row]") &&
      (!["rgba(0, 0, 0, 0)","rgb(255, 255, 255)"].includes(css(e).backgroundColor) ||
       ["borderTopWidth","borderBottomWidth","borderLeftWidth","borderRightWidth"].some(k=>css(e)[k]!=="0px") ||
       css(e).color !== "rgb(42, 93, 147)" || css(e).fontWeight!=="600" || css(e).fontSize!==(e.matches("[data-warning-fix]") ? "11.5px" : "11px")))
      errors.folds.push(["jump",e.innerText,css(e).backgroundColor,css(e).borderTop,css(e).color])
    for (const e of all("button").filter(e => e.innerText.trim() === "↑")) {
      const down = [...e.parentElement.querySelectorAll("button")].find(b => b.innerText.trim() === "↓" && visible(b))
      if (down && Math.abs(e.getBoundingClientRect().y-down.getBoundingClientRect().y)>1) errors.folds.push("↑ and ↓ on separate lines")
    }
    const spots = []
    for (const e of all("summary,button")) if (/^Off theme\b/i.test(e.innerText.trim())) errors.colour.push(["Off theme",e.innerText])
    // Never let an unboxed picker disappear from the sweep on the older panel.
    for (const e of all("select[data-screen-role],select[data-insp-colour-pick],[data-insp-type=color] select[data-insp-input],select[data-l3-highlight-colour],select[data-section-role]"))
      if (!e.closest(boxSelector)) errors.colour.push(["missing colour box",e.ariaLabel || e.closest("[data-insp-control]")?.dataset.inspControl])
    for (const box of all(boxSelector)) {
      if ([...box.querySelectorAll(boxSelector)].some(visible)) continue
      const row = box.closest("tr,[data-look-key],[data-insp-control]") || box.parentElement
      const menu = box.querySelector("select")
      const labels = [...row.querySelectorAll("th,.form-label,legend,[data-look-key] > span:not([data-here-dot],[data-look-input]),label")]
        .map(e=>e.innerText.trim())
      const label = [...labels,menu?.ariaLabel,box.ariaLabel,row.dataset.lookKey,row.dataset.inspControl].find(t=>t && t!=="●")
      const role = menu?.selectedOptions[0]?.dataset.inspColour || menu?.value ||
        menu?.closest("[data-inherited]")?.dataset.inherited || menu?.dataset.inspInheritedColour ||
        menu?.dataset.screenRole || menu?.dataset.sectionRole || ""
      const inputs = [...box.querySelectorAll(textInput)].filter(visible)
      const hex = inputs[0]?.value.trim().match(/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i)?.[0]
      if (/^own_|^#/i.test(menu?.selectedOptions[0]?.dataset.inspColour || menu?.value || "") && !hex) errors.colour.push([label,"missing hex",role])
      const fields = [...box.querySelectorAll("input:not([type=hidden],[type=color]),select,[role=combobox],button,summary")].filter(visible)
      const more=fields.filter(e=>e.matches("button,summary,[role=button]") &&
        !e.matches(":disabled,[aria-disabled=true]") && [e.innerText,css(e,"::before").content,css(e,"::after").content]
          .some(t=>/^(?:…|⋯|\.{3})$/.test((t || "").replace(/['"\s]/g,""))))
      if(more.length!==1) errors.colour.push([label,"colour needs one ⋯ action",fields.map(e=>[e.tagName,e.innerText.slice(0,30),e.ariaLabel])])
      const first = fields[0]?.getBoundingClientRect()
      if (!first || inputs.length>1 || fields.some(e=>e.getBoundingClientRect().top>=first.bottom || e.getBoundingClientRect().bottom<=first.top))
        errors.colour.push([label,"separate fields",fields.map(e=>[e.tagName,e.ariaLabel,e.value])])
      const spot = [...box.querySelectorAll("[data-insp-swatch],[data-design=swatch],[data-look-swatch],[data-look-spot],[data-colour-spot],input[type=color],i,span,b")].find(e => {
        if (!visible(e) || !e.checkVisibility({checkVisibilityCSS:true}) || e.offsetHeight<=1 || e.matches("[data-here-dot]")) return false
        if (e.type==="color") return true
        if (e.innerText.trim() || e.children.length || e.offsetWidth>32) return false
        const style = css(e)
        return style.backgroundColor!=="rgba(0, 0, 0, 0)" ||
          style.backgroundImage!=="none" || style.boxShadow!=="none" || parseFloat(style.outlineWidth)>0 ||
          parseFloat(style.borderTopWidth)>0 && style.borderTopColor!=="rgba(0, 0, 0, 0)"
      })
      if(spot){
        const r=spot.getBoundingClientRect()
        if(r.width<8 || r.width>24 || Math.abs(r.width-r.height)>1)
          errors.colour.push(["compact colour spot",label,r.width,r.height])
      }
      const headline = !!box.closest('[data-insp-entry=part-headline]') &&
        (row.dataset.inspControl==="part-headline/style/text-colour" || row.dataset.lookKey==="text.colour" || label==="Text colour")
      const element=box.closest("[data-insp-entry]")?.querySelector("select[data-here-role],select[aria-label='Different here']")?.value
      spots.push({label,role,hex,headline,element,spot:!!spot,paint:spot?.type==="color" ? spot.value : spot && css(spot).backgroundColor})
    }
    return {errors,spots}
}
function readCanvas(body:any,names:string[]) {
      const doc=body.ownerDocument, g=doc.defaultView
      const title=[...body.querySelectorAll("h1.lg-headline")].find(e=>e.checkVisibility() && e.innerText.trim())
      // Sample the node painting the letters, which can inherit an override
      // inside the heading. The surrounding band has a separate foreground.
      let ink=""
      if(title){
        const walker=doc.createTreeWalker(title,4),range=doc.createRange()
        for(let n;(n=walker.nextNode());){
          if(!n.data.trim() || n.parentElement.closest("s,[hidden],[aria-hidden=true],[data-l1-chip]"))continue
          range.selectNodeContents(n)
          if(!range.getBoundingClientRect().width)continue
          const style=g.getComputedStyle(n.parentElement)
          ink=style.webkitTextFillColor || style.color
          break
        }
      }
      const nodes = [title,body.querySelector(".lg-el,.lg-continue"),body.querySelector("[data-lg-section]"),body,body.ownerDocument.documentElement].filter(Boolean)
      const roles = Object.fromEntries(names.map(n => [n,nodes.map(e => g.getComputedStyle(e).getPropertyValue("--lg-dyn-role-"+n).trim()).find(Boolean)]))
      return {roles,heading:ink}
}
async function extras(p: Studio, root = panel) {
  const result = await p.locator(root).first().evaluate(readExtras,extraOptions)
  if (result.spots.length) {
    const paint = await onCanvas(p,b=>b.evaluate(readCanvas,roleKeys))
    compareSpots(result,paint)
  }
  return result.errors
}
function compareSpots(result:ReturnType<typeof readExtras>, {roles,heading}:ReturnType<typeof readCanvas>, keys=roleKeys) {
    const rgb = (s="") => s.replace(/^rgba?\((\d+), (\d+), (\d+)(?:, [\d.]+)?\)$/, (_,r,g,b) =>
      "#"+[r,g,b].map(n=>Number(n).toString(16).padStart(2,"0")).join("")).replace(/^(#[\da-f]{6})[\da-f]{2}$/i,"$1").toLowerCase()
    const transparent = (c:string) => /^(?:#[\da-f]{6}00|transparent|rgba\([^)]*,\s*0\))$/i.test(c)
    for (const x of result.spots) {
      const role = /^Brand$/i.test(x.role) ? "brand_primary" : x.role
      // The Title panel can also show other elements' Text colour. Only the
      // heading itself inherits the band's ink. A stored literal wins there.
      const ownTitle=x.headline && (!x.element || x.element==="headline")
      const inherited=role.replace(/^own_/,"#")
      const want = x.headline ? x.hex || roles[role] || (/^#/.test(inherited) ? inherited :
        ownTitle ? heading : roles.text_primary) : roles[role] || x.hex || inherited
      const missing = !x.hex && (x.headline ? !/^#[\da-f]{6}$/i.test(rgb(want)) : keys.includes(role) && !roles[role])
      // Empty and fully transparent settings still need a visible spot. A checkerboard
      // or the white ground inside its outline has no RGB value to compare.
      const noPaint = !want || transparent(want) || !!x.hex && transparent(x.hex)
      if (!x.spot || missing || !noPaint && /^(#|rgb)/i.test(want) && (!x.paint || transparent(x.paint) || rgb(want)!==rgb(x.paint)))
        result.errors.colour.push({...x,want})
    }
}
const listRows = "[data-grid-question-row],[data-grid-dep-row],[data-choice-row],[data-other-row],[data-answer-row]"
function duplicateCaptions(tab:any,rows:string){
  const doc=tab.ownerDocument, range=doc.createRange()
  const captions=".form-label,label,legend,[data-part-caption],[data-design=label],th[scope=row]"
  const repeated=rows+",li,tr,[role=listitem],[data-address-row],[data-item-row],[data-check-row],[data-rule-row],[data-cond-extra-row],[data-p05-item],[data-plan-key],.l2-message-row"
  const seen=new Map<string,any[]>(), duplicates=new Set<string>()
  // Two fields in the same item still need different captions. Only peer rows distinguish them.
  const differentRows=(a:any,b:any)=>{
    for(let row=a.closest(repeated);row && tab.contains(row);row=row.parentElement?.closest(repeated)){
      const kind=repeated.split(",").find(s=>row.matches(s))!
      const peer=b.closest(kind)
      if(peer && peer!==row && peer.parentElement===row.parentElement)return true
    }
    return false
  }
  for(const label of tab.querySelectorAll(captions)){
    if(label.closest('[role=menu],[role=listbox],[role=radiogroup],[data-insp-form=joined],.studio-segmented'))continue
    const walker=doc.createTreeWalker(label,4), words=[]
    for(let n;(n=walker.nextNode());){
      let el=n.parentElement
      if(!n.data.trim() || el.closest(captions)!==label ||
          el.closest("button,select,option,textarea,output,script,style,.form-help,[data-here-dot],[data-look-input]"))continue
      while(el && doc.defaultView.getComputedStyle(el).display==="contents")el=el.parentElement
      if(!el?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue
      const s=doc.defaultView.getComputedStyle(el)
      if(el.offsetWidth<=1 || el.offsetHeight<=1 || /^inset\((?:50|100)%/.test(s.clipPath) || /^rect\(0px, 0px, 0px, 0px\)/.test(s.clip))continue
      range.selectNodeContents(n)
      if(range.getBoundingClientRect().width>1)words.push(n.data)
    }
    const text=words.join(" ").replace(/\s+/g," ").trim()
    if(!/[\p{L}\p{N}]/u.test(text))continue
    const key=text.toLowerCase(), previous=seen.get(key) || []
    if(previous.some(other=>!differentRows(other,label)))duplicates.add(text)
    previous.push(label)
    seen.set(key,previous)
  }
  return [...duplicates]
}
// One storage address may be a whole record. Its members are different settings.
async function settings(p:Page, root=panel) {
  return p.locator(root).first().evaluate(readSettings,listRows)
}
function readSettings(el:any,rows:string) {
    const bootstrap=el.ownerDocument.getElementById("lg-inspector-bootstrap")
    const data=bootstrap ? bootstrap.t115Bindings ??= JSON.parse(bootstrap.textContent || "{}") : {}
    const role = [...el.querySelectorAll("select[data-here-role],select[aria-label='Different here']")].find(e=>
      e.checkVisibility() || e.parentElement.checkVisibility() || e.closest("[data-studio-module=different-here]")?.checkVisibility())?.value || ""
    const sel = "[data-insp-control],[data-look-key],[data-look-preset],[data-screen-role],[data-setting],[data-insp-save-all],[data-insp-save-cancel],[data-outline-row]"
    const shown = (e:any) => !!e && e.checkVisibility() && e.offsetHeight>1 && !e.matches("[data-insp-pending],[data-insp-readonly]")
    const fields = [...el.querySelectorAll(sel)].filter(shown).filter(e => ![...e.querySelectorAll(sel)].some(shown))
    // A setting belongs to a list item, not to its position among the visible controls.
    const rowPath = (field:any) => {
      const path:string[] = []
      for (let row = field.closest(rows); row; row = row.parentElement?.closest(rows)) {
        const question = row.dataset.gridQuestionRow || row.dataset.gridDepRow
        if (question) {
          if (path[0] !== "question "+question) path.unshift("question "+question)
        } else {
          const kind = rows.split(",").find(s=>row.matches(s))!
          const peers = [...row.parentElement.children].filter(e=>e.matches(kind))
          path.unshift(kind+" "+peers.indexOf(row))
        }
      }
      return path.join(" ")
    }
    return fields.map((e,i) => {
      const id:string = e.dataset.inspControl || e.dataset.lookPreset || e.dataset.setting || e.dataset.screenRole || ""
      const caption = [...e.querySelectorAll(".form-label,label,legend,[data-design=label],[data-look-key] > span:not([data-here-dot],[data-look-input])")]
        .find(node => {
          if (!node.textContent.trim() || node.textContent.trim()==="●") return false
          const range = e.ownerDocument.createRange()
          range.selectNodeContents(node)
          return range.getBoundingClientRect().width && (node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) ||
            e.ownerDocument.defaultView.getComputedStyle(node).display==="contents")
        })
      const label:string = (caption?.innerText || e.ariaLabel || e.innerText.split("\n").find((t:string)=>t.trim()!=="●") || "").trim()
      const previous = fields[i-1]?.dataset.inspControl
      const sharesSize = e.hasAttribute("data-size-pixels") || !caption && previous && id===previous.replace(/\/([^/]*size)$/, "/exact-$1") && id!==previous
      const key:string = e.dataset.lookKey || "", path:string = e.dataset.path || data.bindings?.[id]?.path || ""
      const bound=data.bindings?.[id]
      // Read the binder's option key before the shortened presentation.
      // A backing option only counts when its visible button still exists.
      const bars=[...e.querySelectorAll("[data-insp-option],[data-look-chip],[role=radio],button[aria-pressed],input[type=radio]")]
        .filter(x=>shown(x) && !x.matches("[data-look-desktop],[data-timing-desktop],:disabled,[aria-disabled=true]"))
      const alternatives=[...bars,...[...e.querySelectorAll("option")].filter(o=>{
        const list=o.closest("select")
        return !o.hidden && !o.matches(":disabled") && list && !list.disabled && (shown(list) ||
          bars.some(b=>b.dataset.inspOption===o.value || b.value===o.value || b.innerText.trim()===o.label.trim()))
      })]
      const valueMap: {option:string;stored:unknown}[]|undefined=bound?.valueMap
      const choices:string[]=alternatives.map(x=>{
        const raw=x.dataset.inspOption || x.dataset.lookChip || x.dataset.value || x.getAttribute("value")
        if(valueMap?.some(entry=>entry.option===raw || entry.stored===raw))return raw
        if(raw && !/^\d+$/.test(raw) && !x.matches("option"))return raw
        // Generated selects can use indices into the original chips.
        if(x.tagName==="OPTION"){
          const original=[...e.querySelectorAll("[data-insp-option],[data-look-chip]")]
            .filter(b=>!shown(b) && !b.disabled && b.textContent.trim()===x.label.trim())
          if(original.length===1)return original[0].dataset.inspOption || original[0].dataset.lookChip
        }
        return raw && !/^\d+$/.test(raw) ? raw : x.label || x.innerText.trim() || x.ariaLabel || raw
      }).filter(Boolean)
      const controls=[...e.querySelectorAll("input,textarea,select,button,[role=switch],[contenteditable=true]")].filter(shown)
      const members:string[]=controls.flatMap(c=>[c.dataset.path,c.dataset.accountPath,c.dataset.l4,c.name,
        c.dataset.choiceField,c.dataset.l2,c.dataset.l6,c.dataset.l9].filter(Boolean))
      return {id,label,key,path,members,hasEditor:!!controls.length,owns:bound?.owns as string[]|undefined,bindingOwner:bound?.owner as string|undefined,choices,valueMap,sharesSize,row:rowPath(e),role: key ? role : "", group:e.closest("[data-look-tab]")?.dataset.lookTab,
        different:!!e.closest("[data-studio-module=different-here]"), owner:e.closest("[data-outline-qid]")?.dataset.outlineQid}
    })
}
type Settings = Awaited<ReturnType<typeof settings>>
const choiceMembers:Record<string,string> = {
  "on-phones":"phone_cols", "question-label-on-the-page":"label", "show-each-answer-s-small-line-under-its-label":"subtitles",
}
function onePlace(items:Settings) {
  const keys = items.flatMap(x => {
    const m = mapping.get(x.id), path = x.path || m?.binding.path, fields = m?.binding.owns ?? []
    const address = x.path || (fields.length === 1 ? fields[0] : path)
    const control = x.id.split("/").pop()!
    const member = address && /^(?:props\.)?dyn\.choice[._]look$/.test(address)
      ? address+"."+(x.key || choiceMembers[control] || control) : address
    const compound = member && /^(rule|screens|sections\.(segments|hide_on)|counter\.(bar_)?hide_on|dyn\.(popup_part|create_account))$/.test(member)
    const writes = m?.look.length ? m.look : m?.draws
    // A preset and its immediately following, unlabelled exact size share one
    // look. Keep both storage paths so a separate edit elsewhere still fails.
    const look = x.key || (!x.sharesSize && writes?.length === 1 ? writes[0] : "")
    const leaf = member && (m?.binding.owner || "part")+" "+member+(compound ? " "+(x.key || x.label || x.id.split("/").pop()) : "")
    return [!leaf && x.id && "control "+x.id, leaf && "path "+leaf,
      look && "look "+(x.role || m?.role || "")+" "+look+(m?.desktop ? " desktop" : ""),
      !x.id && !x.key && "row "+(x.owner || "")+" "+x.label].filter(Boolean).map(s=>(x.row+" "+s).trim().replace(/[./_-]/g," "))
  })
  same(design.twice(keys), [], "One place")
}
async function unfoldAll(p:Studio) {
  if (await area(p).evaluate(openFolds)) await awaitLooks(p)
}
function openFolds(root:any) {
    const selector = 'details:not([open]) > summary,button[aria-expanded=false]:is([data-insp-fold],[data-fold],[data-design=fold])'
    let looks = false
    for (let i=0; i<100; i++) {
      const next = [...root.querySelectorAll(selector)].find(e=>e.checkVisibility() && e.offsetHeight &&
        !e.closest("[role=menu],.builder-menu,.lg-choice-emoji-palette") &&
        !/^(?:choose )?emoji$/i.test((e.title || e.ariaLabel || e.innerText).trim()) &&
        !e.parentElement.querySelector(":scope > .lg-choice-emoji-palette,:scope > [data-emoji-picker],:scope > [data-l2=media-palette]"))
      if (!next) return looks
      looks ||= /Different here/i.test(next.innerText)
      next.click()
      if (next.isConnected && next.matches(selector)) throw Error("stuck fold "+next.innerText)
    }
    throw Error("folds still closed")
}
type Metric = "names"|"edges"|"grounds"|"actions"|"aligned"|"fit"|"tabs"|"press"|"type"|"choices"|"switch"|"colour"|"once"|"common"|"folds"
type Report = Map<string,Set<string>>
const cache = new Map<number,Promise<Record<Metric,Report>>>()
const foldOrder = ["Answer units","Answer message","More","After","Advanced"]
function panelFolds(body:any,rows:string) {
  const nodes=[...body.querySelectorAll("summary,[data-insp-fold],[data-design=fold]")].filter(e=>e.checkVisibility())
  return nodes.filter(e => {
      if (e.closest(rows+",[data-answer-more],[data-insp-widget-slot],[data-studio-module=different-here]")) return false
      const fold = e.matches("summary") ? e.parentElement : e
      return fold.parentElement.closest("details,[data-insp-fold],[data-design=fold],[data-insp-tab]")?.hasAttribute("data-insp-tab")
    }).map(e=>String(e.innerText).trim())
}

// The base is a fixed input from 7f263aa54. Regenerate only against the base checkout:
// catalogueInventory(JSON.parse(inspectorBootstrapJson())) from inspector/engine.
// The two viewport runs each compare the loaded catalogue with that same
// source. The parts walk also records visible bindings per device and role.
type Inventory=Record<string,string[]>
function addresses(items:Settings){
  return [...new Set(items.flatMap(x=>{
    const m=mapping.get(x.id)
    const owner=x.bindingOwner || m?.binding.owner || "part"
    const path=x.path || m?.binding.path
    const prefix=(x.row ? x.row+" " : "")+(x.hasEditor ? "edit " : "")
    const members=x.members.map(name=>prefix+x.id+" field "+name)
    if(x.key) return [prefix+"look "+(x.role || m?.role || "")+" "+x.key]
    const owns=path ? [path] : Array.isArray(x.owns) ? x.owns : m?.binding.owns || []
    const member=x.id.split("/").at(-1)!
    // A widget can bind one record for several controls, e.g. the pop-up.
    const binding=owns.length ? owns.map(key=>prefix+owner+" "+key+
      (!path || /^(?:props\.)?dyn\.(?:choice[._]look|popup_part|create_account)$/.test(key) ? " "+member : "")) :
      [prefix+"control "+x.id]
    return [...members,...binding]
  }))].sort()
}
// Later orders gave these settings another store under the same name and place:
// T317.1 (no page ever drew props.columnsTablet), T308.1 (Height is saved now), and
// the exit offer's position, which the pop-up kind shares. Each must stand there exactly.
const nudge="style/more-placement/fine-tune-position-up-to-48-px-each-way", tall="style/more-placement/height"
const movedStores:Record<string,[string,string]>={
  "part-grid":["style/columns-on-tablets part props.columnsTablet","style/columns-on-tablets part props.dyn.tablet_columns"],
  "part-exit-offer":[nudge+" section dyn.exit_offer.nudge +"+nudge,nudge+" section dyn.exit_offer.nudge dyn.popup_part.nudge +"+nudge],
  ...Object.fromEntries(["part-plan-cards","part-checkout","part-get-app"].map(part=>
    [part,[tall+" part",tall+" part design_overrides.size +"+tall]])),
}
function compareInventory(earlier:Inventory,now:Inventory){
  const before=Object.fromEntries(Object.entries(earlier).map(([where,keys])=>
    [where,keys.map(key=>key===movedStores[where]?.[0] ? movedStores[where]![1] : key)]))
  const missing=Object.entries(before).flatMap(([where,keys])=>{
    if(!now[where]){
      // Earlier narrow captures used the unqualified path for a hidden
      // select. All of its settings must survive together in one real role.
      const preserved=where.split("/").length===2 && Object.entries(now).some(([path,fields])=>{
        if(!path.startsWith(where+"/")) return false
        const role=path.slice(where.length+1)
        return keys.every(key=>fields.includes(key.replace("look  ","look "+role+" ")))
      })
      return preserved ? [] : [{where,lost:keys}]
    }
    const found=new Set(now[where])
    const lost=keys.filter(x=>!found.has(x))
    return lost.length ? [{where,lost}] : []
  })
  same(missing,[],"One place missing bindings")
}
function requireEarlier(before:Inventory|undefined,path:string):asserts before is Inventory {
  check(before && Object.keys(before).length,"One place missing earlier inventory",path)
}
function catalogueInventory(data:Obj):Inventory{
  const inventory:Inventory={}
  for(const [entry,definition] of Object.entries(data.entries) as [string,Obj][]){
    if(!entry.startsWith("part-") || entry==="part-defaults") continue
    const rows=new Set<string>()
    for(const control of definition.controls){
      const binding=data.bindings[control.id]
      if(!binding || binding.kind==="readonly") continue
      const path=control.id.slice(entry.length+1)
      const owns=binding.path ? [binding.path] : binding.owns || []
      const covers=(binding.covers || []).map((id:string)=>id.slice(entry.length+1))
      rows.add([path,binding.owner || "part",...owns,...covers.map((id:string)=>"+"+id)].join(" "))
    }
    inventory[entry]=[...rows].sort()
  }
  return inventory
}
async function baseInventory(p:Studio){
  const file=new URL("./fixtures/t115-base-bindings.json",import.meta.url)
  check(existsSync(file),"One place missing committed base catalogue",file.pathname)
  const before:Inventory=JSON.parse(readFileSync(file,"utf8"))
  requireEarlier(before,file.pathname)
  same(Object.keys(before).sort(),[...kinds,"part-older"].sort(),"base entries")
  const dir=process.env.DESIGN_PICS || join(tmpdir(),"t115-inventory-"+process.pid)
  mkdirSync(dir,{recursive:true})
  const bootstrap=p.locator("#lg-inspector-bootstrap")
  const read=async()=>p.evaluate<Inventory>("(()=>{const __name=f=>f;return ("+catalogueInventory.toString()+")(JSON.parse(document.getElementById('lg-inspector-bootstrap').textContent))})()")
  const now=await read()
  for(const [side,list] of [["before",before],["after",now]] as const)
    writeFileSync(join(dir,side+"-panel-bindings-"+p.wide+".json"),JSON.stringify(list,null,2)+"\n")
  compareInventory(before,now)
  if(process.env.T115_BASELINE){
    const missing=Array.from({length:groupCount},(_,i)=>`panel-bindings-${p.wide}-${i+1}.json`)
      .filter(name=>!existsSync(join(process.env.T115_BASELINE!,name)))
    same(missing,[],"One place incomplete rendered baseline")
  }
  if(p.wide===1280){
    let red=""
    try { requireEarlier(undefined,file.pathname) } catch(e){ red=String(e) }
    check(red.includes("One place missing earlier inventory"),"One place silently accepted no baseline",red)
    design.noteBreak("One place","1280 omit the earlier inventory",red)
    await proveFault(p,"One place","disconnect Button label from binding","One place missing bindings",bootstrap,e=>{
      const original=e.textContent, data=JSON.parse(original)
      delete data.bindings["part-button/content/label"]
      e.textContent=JSON.stringify(data)
      return ()=>{e.textContent=original}
    },async()=>compareInventory(before,await read()))
  }
}
function inventoryFile(width:Width,group:number,now:Inventory){
  const name="panel-bindings-"+width+"-"+(group+1)+".json"
  const dir=process.env.DESIGN_PICS
  if(!dir) return // baseInventory reports the missing proof directory once.
  mkdirSync(dir,{recursive:true})
  const previous=process.env.T115_BASELINE
  const path=join(previous || dir,name)
  const before:Inventory|undefined=existsSync(path) ? JSON.parse(readFileSync(path,"utf8")) : undefined
  writeFileSync(join(dir,before ? "after-"+name : name),JSON.stringify(now,null,2)+"\n")
  const parts=groupParts(group).filter(x=>x!=="Section")
  for(const part of parts) for(const device of ["mobile","desktop"]){
    const prefix=part+"/"+device
    for(const list of before ? [before,now] : [now])
      check(Object.keys(list).some(k=>k===prefix || k.startsWith(prefix+"/")),"One place missing rendered part",{name,prefix})
  }
  // An additional Chromium recording, when supplied, includes the widget
  // members as well as the stable catalogue paths compared above.
  if(before){
    writeFileSync(join(dir,"before-"+name),JSON.stringify(before,null,2)+"\n")
    compareInventory(before,now)
  }
}

// Names can move between folds. Count a destination only when its field,
// action or link is exposed, including the selected answer's own controls.
const requiredDetails:Record<string,string[]>={
  "part-loading-steps":["Events it sends","Pause and ask"],
  "part-answers-table":["Small line","Own style","Picture","Size","Next screen","Offer values"]
}
function reachableDetails(host:any){
  const result:string[]=[]
  const painted=(e:any)=>e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}) && e.getBoundingClientRect().height>1
  const action="input:not([type=hidden]),textarea,select,button,a[href],[role=switch],[role=button]"
  for(const el of host.querySelectorAll("[data-insp-control],[data-insp-group],[data-choice-field],summary,label,.form-label,a,button")){
    if(!painted(el) || el.matches("[data-insp-readonly],[data-insp-pending]")) continue
    const group=el.matches("summary,label,.form-label") ? el.parentElement : el
    const live=(e:any)=>painted(e) && !e.matches(":disabled,[aria-disabled=true]")
    if(!(el.matches(action) && live(el)) && ![...group.querySelectorAll(action)].some(live)) continue
    const name=(el.dataset.inspControl || el.dataset.inspGroup || "").split("/").at(-1)
    const words=el.innerText.trim().split("\n")[0]
    const caption=(name+" "+words).replaceAll("-"," ")
    if(el.matches("a[href],button,[role=link]") && live(el)){
      const row=el.closest("[data-insp-control]") || el.parentElement.parentElement
      const label=(row.dataset.inspControl || "").replaceAll("-"," ")+" "+row.innerText
      if(/^Pop-up rules\b/i.test(words) && /pause (and|&) ask/i.test(label)) result.push("Pause and ask")
      if(/^Event plan\b/i.test(words) && /events it sends/i.test(label)) result.push("Events it sends")
    }
    if(el.dataset.choiceField==="subtitle" || /small line|subtitle/i.test(caption)) result.push("Small line")
    if(/own style|answer style/i.test(caption) || /this-answer-s-own-style/.test(el.dataset.inspControl || "")) result.push("Own style")
    if(/picture or icon|^picture\b/i.test(caption) || /^picture\b/i.test(words)) result.push("Picture")
    if(/\bsize\b/i.test(caption)) result.push("Size")
    if(/next screen|screen after/i.test(caption)) result.push("Next screen")
    if(/value sent to each offer|offer values|values? (per|for|to) offer/i.test(caption)) result.push("Offer values")
  }
  return [...new Set(result)]
}
function verifyDetails(part:string,seen:Set<string>){
  const needed=requiredDetails[part] || []
  const missing=needed.filter(name=>!seen.has(name))
  check(!missing.length,"Minimal missing detail controls",{part,missing,shown:[...seen]})
}

// Build the reader once per part. The same DOM measurements drive both
// this walk and the individual design checks (including their planted faults).
const walkOptions=()=>({panel,tabBtn,frameId,editable,pickers,listRows,roleKeys,extraOptions,checkoutMessages,region:region(panel)})
type WalkRequest={part:string; tab:string; twice:boolean; expected:string[]}
type Judge=(region:design.Region)=>Promise<design.Finding[]>
type BindingView={role:string; items:Settings; other?:Settings}
// Track actual enabled controls, including those behind native disclosures.
// A catalogue key alone cannot show that someone can reach its editor.
function disclosedEditors(host:any,includeClosed:boolean){
  const keys=new Set<string>(),win=host.ownerDocument.defaultView
  for(const control of host.querySelectorAll("[data-insp-input]:enabled:not([readonly],[type=hidden]),[data-insp-option]:enabled,[data-look-chip]:enabled,[data-look-input] :is(input,textarea,select,button):enabled:not([type=hidden]),:is(input,textarea,button,select):enabled:not([type=hidden],[readonly]):is([data-path],[data-account-path],[data-choice-field],[data-l2],[data-l4],[data-l6],[data-l9],[name])")){
    const row=control.closest("[data-insp-control],[data-look-key],[data-look-preset]")
    if(!row || row.closest("[data-insp-readonly],[data-insp-pending]"))continue
    if(!control.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) || control.getBoundingClientRect().width<=1){
      if(!includeClosed || !row.closest("details:not([open])") || control.closest("[hidden],[inert]"))continue
      let hidden=false
      for(let el=control;el && el!==host;el=el.parentElement){
        const css=win.getComputedStyle(el)
        if(css.display==="none" || css.visibility==="hidden" || css.opacity==="0"){hidden=true;break}
      }
      if(hidden)continue
    }
    const key=row.dataset.lookKey || row.dataset.lookPreset || row.dataset.inspControl
    keys.add(key)
    const field=control.dataset.choiceField || control.dataset.path || control.dataset.accountPath ||
      control.dataset.l2 || control.dataset.l4 || control.dataset.l6 || control.dataset.l9 || control.name
    if(field){
      const item=control.closest("[data-choice-row],[data-answer-row],[data-grid-question-row]") || control.closest("li,tr")
      const index=item ? [...(row.contains(item) ? row : host).querySelectorAll("li,tr,[data-choice-row],[data-answer-row],[data-grid-question-row]")].indexOf(item) : ""
      keys.add(key+" field "+index+" "+field)
    }
  }
  return [...keys]
}
function makeReader(o:ReturnType<typeof walkOptions>,judge:Judge) {
  const win=globalThis as any, doc=win.document
  const root=()=>doc.querySelector(o.panel)
  const all=(parent:any,selector:string)=>[...parent.querySelectorAll(selector)].filter(e=>
    e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}) && e.getBoundingClientRect().height>0 && e.getBoundingClientRect().width>0)
  const tabs=()=>all(root(),o.tabBtn)
  const paint=()=>new Promise<void>(resolve=>win.requestAnimationFrame(()=>resolve()))
  const ready=async(description:string,test:()=>boolean)=>{
    const limit=win.performance.now()+15_000
    while(!test()){
      if(win.performance.now()>limit) throw Error("No paint for "+description)
      await paint()
    }
  }
  const picker=(role?:string,press=false)=>roleChoice(root(),{selector:o.pickers,role,press})
  const looks=()=>ready("Different here",()=>!picker().busy && !all(root(),"[data-here-role],[data-look-status]")
    .some(e=>e.disabled || /^Loading/.test(e.textContent)))
  let problems:[Metric,unknown][]=[]
  let disclosures:{offered:string[];exposed:string[]}[]=[]
  const unfold=async()=>{
    const offered=disclosedEditors(root(),true)
    if(openFolds(root())) {
      await paint()
      await looks()
      openFolds(root())
    }
    const exposed=new Set(disclosedEditors(root(),false))
    disclosures.push({offered,exposed:[...exposed]})
    const missing=offered.filter(key=>!exposed.has(key))
    if(missing.length)problems.push(["once",["editors unreachable after unfolding",missing]])
  }
  const press=(name:string)=>{
    const button=tabs().find(e=>e.innerText.trim()===name)
    if(!button) throw Error("Tab missing "+name)
    button.click()
    const picked=tabs().filter(e=>e.getAttribute("aria-selected")==="true").map(e=>e.innerText.trim())
    if(picked.length!==1 || picked[0]!==name) throw Error(name+" selected tabs "+JSON.stringify(picked))
  }
  const otherTabs=async(names:string[])=>{
    const items:Settings=[]
    for(const name of names) if(name!=="Style"){
      press(name)
      await unfold()
      items.push(...readSettings(root(),o.listRows))
    }
    return items
  }
  const device=async(name:string)=>{
    const control=()=>all(doc,'[data-canvas-switch="'+name+'"]')[0]
    if(control()?.getAttribute("aria-pressed")!=="true") {
      if(!control()) throw Error("Missing canvas switch "+name)
      control().click()
      await paint()
      await ready(name,()=>control()?.getAttribute("aria-pressed")==="true" && tabs().length>0)
    }
  }
  return async ({part,tab,twice,expected}:WalkRequest)=>{
    const desktop=tab==="Desktop", section=part==="Section"
    problems=[]
    disclosures=[]
    const views:BindingView[]=[]
    const sampled=new Set<string>()
    const inspect=async(selector:string)=>{
      const host=doc.querySelector(selector)
      if(!host) throw Error("Missing "+selector)
      const findings=await judge({...o.region,root:selector,...(selector===o.panel ?
        {tabs:expected,tabsAt:o.panel+" "+o.tabBtn} : {})})
      for(const f of funnelActions(host,findings)){
        const metric=f.rule==="Look" ? "type" : f.rule==="Controls" ? /switch|checkbox/.test(f.says) ? "switch" : "choices" :
          f.rule==="Side panel" || /tabs in|page scrolls sideways/.test(f.says) ? "tabs" : "folds"
        problems.push([metric,f.rule+" "+f.says])
      }
      const rows=readSettings(host,o.listRows)
      for(const f of [...readText(host,o.checkoutMessages),...readRings(host,o.editable,sampled)])
        problems.push([/^(names|edges|grounds|actions|aligned) /.test(f.says) ? f.says.split(" ")[0] as Metric :
          f.rule==="Look" ? "type" : f.rule==="Controls" ? "choices" : f.rule==="One place" ? "once" : "folds",f.rule+" "+f.says])
      const result=readExtras(host,o.extraOptions)
      if(result.spots.length) {
        const body=()=>doc.querySelector(o.frameId)?.contentDocument?.body
        try {
          await ready("canvas",()=>!!body()?.querySelector(".lg-continue,.lg-el,.lg-text,.lg-btn,[data-qid]"))
          compareSpots(result,readCanvas(body(),o.roleKeys),o.roleKeys)
        } catch(e){ problems.push(["colour",String(e)]) }
      }
      for(const [k,issues] of Object.entries(result.errors)) for(const issue of issues) problems.push([k as Metric,issue])
      return rows
    }
    let fresh:{size:ReturnType<typeof readSize>; rows:ReturnType<typeof readCommon>}|undefined
    let folds:string[]=[],details:string[]=[]
    let found:Settings=[]
    try {
      if(desktop) await device("desktop")
      const names=tabs().map(e=>String(e.innerText).trim())
      if(!names.length) throw Error("No panel tabs for "+part+" on "+tab)
      if(desktop && !names.includes("Style")){
        views.push({role:"",items:await otherTabs(names)})
        return {views,problems,fresh,folds,found,details,disclosures}
      }
      const style=desktop || tab==="Style"
      press(style ? "Style" : tab)
      if(twice) try { press(tab) } catch(e){ problems.push(["press",String(e)]) }
      await paint()
      if(style){
        await looks()
        if(part==="part-headline"){
          // Read the migrated value only once the look controls have arrived.
          await paint()
          try {
            await ready("Title look",()=>all(root(),o.extraOptions.boxSelector).some(box=>{
              if(!box.closest('[data-look-key="text.colour"],[data-insp-control$="/text-colour"]')) return false
              const words=all(box,"input,span,b,output,div,select").filter(e=>!e.children.length || e.tagName==="SELECT")
                .map(e=>e.value && e.tagName==="INPUT" ? e.value : e.selectedOptions?.[0]?.label || e.placeholder || e.innerText)
              return words.some(t=>t?.trim().toLowerCase()==="#123456")
            }))
          } catch(e){problems.push(["colour",[String(e),root().innerText]])}
          await looks()
          await paint()
        }
      }
      if(!desktop && !section){
        const body=all(root(),"[data-insp-tab]")[0]
        fresh={size:readSize(root()),rows:readCommon(body)}
        if(fresh.size.folds.length)problems.push(["type",["Closed folds need 33.67px and a centred title",fresh.size.folds]])
        if(tab==="Content" && part==="part-button"){
          const after=all(root(),"summary,button[aria-expanded]").find(e=>/^After$/i.test(e.innerText.trim()))
          if(!after || (after.tagName==="SUMMARY" ? after.parentElement.open : after.getAttribute("aria-expanded")!=="false"))
            problems.push(["common","After should be folded"])
        }
        if(tab==="Content" && part==="part-answers-table" && !all(root(),"button,a,[role=button],summary")
          .some(e=>/^‹?\s*Back\b/i.test(e.ariaLabel || e.innerText.trim()))) problems.push(["common","missing Back"])
      }
      await unfold()
      if(!desktop){
        const body=all(root(),"[data-insp-tab]")[0]
        if(part==="part-car" && tab==="Content"){
          if(!body.querySelector('[data-set-choice-source="vehicle"][aria-pressed=true]') ||
              !all(body,'[data-insp-control$="/this-question-asks-for"] .form-label').some(e=>e.innerText.trim()==="Asks for"))
            problems.push(["names","Car needs Vehicle database on and the Asks for caption"])
        }
        if(section && tab==="Content") for(const name of ["Activity","Vertical"]){
          const attr=name.toLowerCase()
          if(!all(body,"select,[role=combobox]").some(e=>e.name===attr || e.hasAttribute("data-studio-"+attr) ||
            e.ariaLabel===name || [...e.labels ?? []].some(l=>l.innerText.trim().split("\n")[0]===name) ||
            doc.getElementById(e.getAttribute("aria-labelledby"))?.innerText.trim()===name))
            problems.push(["choices",name+" missing list"])
        }
        const actions=part==="step" && style ? "button[aria-pressed],button[role=switch]" : "button:enabled:not([aria-expanded]),a[href]"
        if(!all(body,"input:enabled:not([readonly],[type=hidden]),select:enabled,textarea:enabled,[contenteditable=true],"+actions).length)
          problems.push(["tabs","empty "+tab+" "+body.innerText])
        folds=panelFolds(body,o.listRows)
        if(part==="part-loading-steps" && tab==="Content"){
          try {
            await ready("Loading links",()=>["Event plan","Pop-up rules"].every(label=>all(body,"a[href],button").some(e=>e.innerText.trim().startsWith(label))))
          } catch(e){problems.push(["folds",[String(e),body.innerText]])}
        }
        if(part==="part-answers-table" || part==="part-loading-steps") details=reachableDetails(body)
        if(style && (part==="part-email" || part==="part-free-text")){
          const fold=all(body,"summary,[data-look-tab-toggle],[data-design=fold]").find(el=>/^Corners\b/i.test(el.innerText.trim()))
          if(!fold || !all(fold.parentElement,"input,select,button[aria-pressed]").length)
            problems.push(["common","missing Corners controls inside Corners fold"])
        }
        if(style && part==="part-tick-box"){
          const card=all(body,'[data-insp-control$="/card-around-it"]')
          const actions=card.flatMap(row=>all(row,"button,input[type=checkbox],[role=switch]"))
          if(actions.length!==1 || actions[0].disabled)problems.push(["choices",["Card around it needs one enabled action",actions.length]])
        }
        if(tab==="Content"){
          const words=body.innerText
          if(part==="part-date"){
            for(const name of ["earliest-date","latest-date","default-date-from-today"]){
              for(const row of all(body,'[data-insp-control$="/'+name+'"]')){
                const text=row.innerText.trim()
                if(name==="default-date-from-today" ? /\bdays?\b/i.test(text) || !/\bweeks?\b/i.test(text) :
                  !text.toLowerCase().includes(name.replace("-"," ")) || /(?:^|\n)\s*(min|max)\s*(?:\n|$)/i.test(text))
                  problems.push(["folds",["Date label or unit",text]])
              }
            }
          }
          if(part==="part-address"){
            for(const row of all(body,'[data-insp-control*="/address-boxes"]')){
              for(const e of all(row,".form-label,legend,label,[data-design=label],th,[data-design=head]")){
                if(/^fields$/i.test(e.innerText.trim()) || win.getComputedStyle(e).textTransform==="uppercase")
                  problems.push(["folds",["Address label",e.innerText]])
              }
            }
          }
          if(part==="part-picture-answers" && /(?:^|\n)Disable(?:\n|$)/.test(words))problems.push(["folds","Picture cards need Disabled"])
          if(part==="part-plan-cards"){
            const captions=all(body,"label,span,b,strong,button,summary,legend").filter(e=>/^Option [AB]$/.test(e.innerText.trim()))
            const styles=captions.map(e=>{const s=win.getComputedStyle(e);return [s.fontWeight,s.textDecorationLine,s.fontSize].join()})
            if(new Set(styles).size>1)problems.push(["type",["Option A and B captions differ",styles]])
          }
          if(part==="part-timer"){
            for(const el of all(body,"label,button,summary,select,.form-label")){
              const word=(el.selectedOptions?.[0]?.label || el.innerText).trim()
              if(/^(?:\+ Variable|\+ Value|Pick a value|Format of a value(?:…|\.\.\.)?)$/i.test(word))
                problems.push(["choices",["obsolete timer tool",word]])
            }
          }
          if(part==="part-question-group"){
            const extra=all(body,"details[open]>summary").find(el=>/^More$/i.test(el.innerText.trim()))
            if(extra && /(?:^|\n)(?:Per question|Show quantity when|Show this question when)(?:\n|$)/i.test(extra.parentElement.innerText))
              problems.push(["once","repeated question controls under More "+extra.parentElement.innerText])
            for(const row of all(body,'[data-insp-control$="/saves-to"],[data-insp-control$="/save-the-answer-as"]'))
              if(all(row,"input,textarea,select").length) problems.push(["choices","Saves to must be plain text "+row.innerText])
          }
          if(part==="part-email" && (!words.includes("No sign-up connected.") ||
              !all(body,"a[href],button").some(e=>/Funnel connections/i.test(e.innerText))))
            problems.push(["folds","Existing account needs No sign-up connected. and Funnel connections "+words])
          if(part==="part-highlight"){
            if(/(?:^|\n)(Use a value|Or a value)(?:\n|$)/i.test(words)) problems.push(["once","extra Highlight value picker"])
            const hint="e.g. Published in a journal"
            if(!words.includes(hint) && !all(body,"input,textarea").some(e=>e.placeholder===hint)) problems.push(["folds","Small line hint missing "+hint])
          }
          if(part==="part-rating"){
            const avatar=all(body,'[data-insp-control$="/avatar-shows"]')[0]
            const pick=avatar && (all(avatar,"[aria-pressed=true],[aria-checked=true],input:checked")[0] ||
              avatar.querySelector("option:checked"))
            const choice=(pick?.label || pick?.innerText || pick?.value || "").trim()
            const fields=all(body,"select").filter(e=>[...e.options].some(o=>/^Choose a value$/i.test(o.label.trim())) &&
              (avatar?.contains(e) || e.closest('[data-insp-control$="/value"]')))
            const tools=avatar ? all(avatar,"[data-l1-format-button],[data-l1-value-button],button")
              .filter(e=>e.matches("[data-l1-format-button],[data-l1-value-button]") || /^(?:\{\+\}|Format)$/.test(e.innerText.trim())) : []
            if(!choice || fields.length!==Number(!/^none$/i.test(choice)) || tools.length)
              problems.push(["once",["Stars avatar value",choice,fields.length,avatar?.innerText]])
          }
          if(part==="part-phone"){
            const group=all(body,'[data-insp-control$="/countries-offered"]')[0]
            const names=group ? all(group,"button").map(e=>e.innerText.trim()) : []
            if(!names.includes("+ Add country") || !names.includes("Remove") || names.some(n=>/^Remove .+/i.test(n)))
              problems.push(["folds",["Phone needs + Add country and Remove",names]])
          }
          if(part==="part-plan-stages") for(const label of all(body,"label,.form-label,legend").filter(e=>/^Picture \d+$/i.test(e.innerText.trim()))){
            const field=all(label.parentElement,"input,textarea")[0]
            if(!field || ![field.placeholder,field.ariaLabel,label.parentElement.innerText].some(t=>/Picture link/i.test(t)))
              problems.push(["folds",["Plan stage needs Picture link",label.parentElement.innerText]])
          }
          if(part==="part-answers-table" || part==="part-number"){
            const starts=all(body,"label,.form-label,legend,[data-design=label]").filter(e=>e.innerText.trim()==="Start in")
            if(!starts.length && (part==="part-answers-table" || /\bStart in\b/.test(words)))problems.push(["choices",["Missing Start in bar",words]])
            for(const start of starts){
              const row=start.closest('[data-l2="units-start-row"],[data-insp-control$="/start-in"],fieldset') || start.parentElement
              const bar=all(row,'[role=radio],[data-insp-option],button[aria-pressed],label:has(input[type=radio])')
                .filter(b=>!b.parentElement.closest('label:has(input[type=radio])'))
              const picked=bar.filter(e=>e.matches('[aria-pressed=true],[aria-checked=true],:has(input:checked)'))
              if(bar.length!==3 || bar.some((e,i)=>e.parentElement!==bar[0].parentElement ||
                  i && Math.abs(e.getBoundingClientRect().left-bar[i-1].getBoundingClientRect().right)>1) ||
                  !parseFloat(win.getComputedStyle(bar[0].parentElement).borderTopWidth) ||
                  picked.length!==1 || picked.some(e=>win.getComputedStyle(e).color!=="rgb(255, 255, 255)" ||
                    win.getComputedStyle(e).backgroundColor!=="rgb(27, 58, 92)"))
                problems.push(["choices",["Start in needs one bar",row.innerText]])
            }
          }
          if(part==="part-answers-table"){
            const labels=all(body,"summary,[data-insp-fold],[data-design=fold]").map(e=>e.innerText.trim())
            for(const title of ["Answer details","Answer style"]) if(!labels.some(t=>t===title+": 1 m"))
              problems.push(["folds",["Missing "+title+" for first answer",labels]])
            for(const more of all(body,"[data-answer-more]")){
              if(all(more,'[data-choice-field=subtitle],[data-choice-field=title], [data-choice-field=style]').length ||
                /(?:^|\n)(Title|Subtitle|Style)(?:\n|$)/i.test(more.innerText)) problems.push(["once","Repeated answer settings under More "+more.innerText])
            }
            for(const tools of all(body,'[data-insp-control$="/row-tools"]')){
              const labels=all(tools,"button").map(b=>b.innerText.trim())
              if(labels.join()!=="Duplicate") problems.push(["once",["answer row tools",labels]])
            }
            for(const group of all(body,'[data-insp-control$="/picked-look"]')) for(const reset of all(group,"button,a").filter(e=>e.innerText.trim()==="Reset")){
              const s=win.getComputedStyle(reset)
              if(s.color!=="rgb(42, 93, 147)" || parseFloat(s.borderTopWidth)>0) problems.push(["type","Picked look Reset should be a blue link"])
            }
          }
        }
        found=await inspect(o.panel)
      }
      if(style){
        const {roles,value:initial}=picker()
        const scope=o.panel+" [data-studio-module=different-here]:not([hidden])"
        // Preserve the first, freshly opened tabs for the current role. For
        // another role, read its other tabs too: the bindings can change.
        if(roles.includes(initial)) roles.unshift(...roles.splice(roles.indexOf(initial),1))
        for(const [index,role] of (roles.length ? roles : [""]).entries()){
          if(index && views.at(-1)?.other){
            press("Style")
            await paint()
            await looks()
            await unfold()
          }
          const changed=!!role && (picker().value!==role || picker().bar)
          if(changed){
            picker(role,true)
            await paint()
            await looks()
            await unfold()
          }
          if(role){
            const selected=picker(role)
            if(selected.value!==role || selected.busy) problems.push(["once",["Different here",role,selected]])
          }
          const groups=()=>all(root(),"[data-look-tab-toggle]")
          const count=groups().length, visited=new Set<string|undefined>(), items:Settings=[]
          // On panels where the folds can coexist, measure them all together.
          // If opening one closes a neighbour, visit every accordion state.
          let opened=false
          for(const [i,group] of groups().entries()){
            if(group.getAttribute("aria-expanded")!=="false") continue
            opened=true
            groups()[i].click()
            if(groups().slice(0,i+1).some(b=>b.getAttribute("aria-expanded")==="false")) break
          }
          for(let i=0;i<Math.max(1,count);i++){
            const group=groups()[i]
            const closed=group?.getAttribute("aria-expanded")==="false"
            if(closed) {
              group.click()
              if(groups()[i]?.getAttribute("aria-expanded")==="false") await paint()
              if(groups()[i]?.getAttribute("aria-expanded")==="false") throw Error("Stuck group "+group.innerText)
            }
            if(i && !closed) continue // already measured in the preceding open view
            const rows=desktop ? readSettings(root(),o.listRows) :
              !i && !opened && !closed && !changed && !index ? found : !i ? await inspect(o.panel) :
                await inspect(doc.querySelector(scope) ? scope : o.panel)
            items.push(...rows.filter(x=>!visited.has(x.group)))
            for(const row of rows) visited.add(row.group)
          }
          views.push({role,items,other:desktop || role!==initial ? await otherTabs(names) : undefined})
        }
      }
      return {views,problems,fresh,folds,found,details,disclosures}
    } finally { if(desktop) await device("mobile") }
  }
}
function readerSource(){
  const readers={funnelActions,duplicateCaptions,disclosedEditors,reachableDetails,roleChoice,readCommon,readSize,openFolds,readSettings,readCanvas,compareSpots,readExtras,panelFolds,readText,readRings}
  const functions=Object.entries(readers).map(([name,fn])=>"const "+name+"=("+fn.toString()+");").join("\n")
  return `(()=>{const __name=f=>f; ${functions}
    return (${makeReader.toString()})(${JSON.stringify(walkOptions())},${design.judgeSource()})
  })()`
}

// Render both snapshots through the real visitor renderer with identical inputs.
// Comparing the stored section alone would miss edits made only to the draft.
const draftSection=(p:Studio)=>p.evaluate<Obj>("window.__LG_INSPECTOR__.studio.draftSection()")
async function visitorDraft(p:Studio){
  const d=await draftSection(p)
  const body=previewRequestBody({content:d.content,designOverrides:d.design_overrides,
    viewport:p.wide===390?"mobile":"desktop",funnelPublicId:p.place.funnel})
  const {preview}=await s.send("POST","/sections/preview",{...body,
    section_public_id:p.place.sec,studio_preview:true,look_read_back:true,
    headline:d.headline_text,subheadline:d.subheadline_text,continue_mode:d.continue_mode,
    design_overrides:d.design_overrides,continue_timing:d.continue_timing,dyn:d.dyn,
    display_mode:d.display_mode==="popup" ? "popup" : undefined})
  check(typeof preview?.html==="string" && preview.html.trim() && typeof preview.css==="string",
    "missing draft visitor output",preview)
  // A fresh contact UUID is assigned on each render. Keep identity and
  // reference relationships (including a broken label for=) in the proof.
  const ids=new Map<string,string>()
  const stable=(s:string)=>s.replace(/\blg-contact-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi,id=>{
    if(!ids.has(id))ids.set(id,"lg-contact-"+ids.size)
    return ids.get(id)!
  })
  return JSON.stringify([stable(preview.html),stable(preview.css)])
}
function sameVisitor(before:string,after:string){
  if(before===after)return
  let at=0
  while(before[at]===after[at]) at++
  check(false,"One place visitor draft changed",{at,before:before.slice(Math.max(0,at-60),at+120),after:after.slice(Math.max(0,at-60),at+120)})
}
function choiceCoverage(rows:{id:string;choices:string[];valueMap?:readonly {option:string;stored:unknown}[]}[]){
  const lost=[]
  for(const row of rows){
    const known=mapping.get(row.id)?.binding.valueMap ?? []
    if(known.length<2)continue
    const live=row.valueMap ?? known
    const offered=row.choices.map(key=>{
      const option=live.find(v=>v.option===key)
      if(option)return option.stored
      const literal=live.find(v=>typeof v.stored!=="object" && String(v.stored)===key)
      if(literal)return literal.stored
      // Some responsive controls expose a raw stored key or an object
      // discriminator instead of an option caption.
      if(row.id==="part-button/style/position"){
        if(/^(top|bottom|bottom_after_first)$/.test(key))return {to:key}
        if(key.startsWith("{"))try{return JSON.parse(key)}catch{ return undefined }
      }
      return key
    })
    const missing=known.filter(v=>!offered.some(value=>isDeepStrictEqual(value,v.stored)))
    if(missing.length)lost.push({id:row.id,missing,seen:offered})
  }
  same(lost,[],"One place lost choices")
}
function allParts(width:Width, group:number, signal:AbortSignal) {
  const index = width*groupCount+group
  if (cache.has(index)) return cache.get(index)!
  // Keep the rejection too, even if the browser is still busy when Vitest aborts.
  const sweep=new Promise<Record<Metric,Report>>((resolve,reject)=>{
    const abort=()=>reject(signal.reason ?? Error("Aborted "+width+" group "+(group+1)))
    signal.addEventListener("abort",abort,{once:true})
    sweepGroup(width,group,signal).then(resolve,reject).finally(()=>signal.removeEventListener("abort",abort))
  })
  cache.set(index,sweep)
  return sweep
}
async function sweepGroup(width:Width, group:number, signal:AbortSignal) {
  const report = {names:new Map(),edges:new Map(),grounds:new Map(),actions:new Map(),aligned:new Map(),fit:new Map(),tabs:new Map(),press:new Map(),type:new Map(),choices:new Map(),switch:new Map(),colour:new Map(),once:new Map(),common:new Map(),folds:new Map()} as Record<Metric,Report>
  const inventory:Inventory={},offered:Inventory={},exposed:Inventory={}
  let where = ""
  const fail = (key:Metric, fault:unknown) => {
    const m = report[key], msg = typeof fault === "string" || fault instanceof Error ? String(fault) : JSON.stringify(fault)
    if (!m.has(msg)) m.set(msg,new Set())
    m.get(msg)!.add(where)
  }
  const attempt = async (key:Metric, work:()=>Promise<unknown>) => { try { await work() } catch(e) { fail(key,e) } }
  const parts = groupParts(group).sort((a,b)=>scene(a).localeCompare(scene(b)))
  // A timed-out sweep must never navigate or close another group's editor.
  let page: Studio | undefined
  for (const [i, part] of parts.entries()) {
    signal.throwIfAborted()
    let restart=false
    const section = part === "Section", items:Settings = []
    where = keyOf(part)
    try {
      const place = placeOf(scene(part))
      if (!page) {
        page = await studio(width,place,scene(part))
        await load(page)
      }
      const p: Studio = page
      const before = stored(p,place.sec)
      let visitorBefore:string|undefined
      await attempt("once",async()=>{visitorBefore=await visitorDraft(p)})
      await selectPart(p,part)
      if(part===titleEntry) await awaitLooks(p)
      const tabRow=await editorTabs(p).evaluateAll(readTabs)
      const {names}=tabRow
      const expected=section ? sectionTabs : partTabs.filter(t=>names.includes(t))
      const tabFault=(e:unknown)=>{
        fail("tabs",e)
        if(!section){ fail("fit",e); fail("common",e) }
      }
      try { checkTabs(width,expected,tabRow,[]) } catch(e){ tabFault(e) }
      if(part==="part-question-group" && !names.includes("Show when")) fail("common","Required when missing in Show when")
      if(!section) common[keyOf(part)]!.forEach((need,i)=>{ if(need && !names.includes(partTabs[i]!)) fail("common","missing "+partTabs[i]) })
      const bindings=(device:string,views:BindingView[],shared:Settings)=>{
        for(const {role,items:style,other} of views){
          const rows=[...style,...(other ?? shared)]
          if(role && !style.length) fail("once",["empty Different here",role,device])
          inventory[[part,device,role].filter(Boolean).join("/")]=addresses(rows)
          try { choiceCoverage(rows) } catch(e){ fail("once",e) }
          try { onePlace(rows) } catch(e) { fail("once",e) }
        }
      }
      // Keep keyboard modality for programmatic focus. All reads of a tab,
      // including the expanded views, now share one browser round trip.
      await p.keyboard.press("Shift")
      const reader=await p.evaluateHandle(readerSource())
      const shared:Settings=[], details=new Set<string>()
      // Read Style last so other tabs still have their original folds when
      // judged, and their bindings are available to the first Style view.
      const order=[...names.filter(n=>n!=="Style"),...names.filter(n=>n==="Style")]
      if(!section) order.push("Desktop")
      try {
        for(const tab of order) {
          signal.throwIfAborted()
          where=keyOf(part)+"/"+tab
          const desktop=tab==="Desktop", twice=!desktop && twiceFor.has(part)
          try {
            const result=await reader.evaluate((read:any,request:WalkRequest)=>
              (read as ReturnType<typeof makeReader>)(request),{part,tab,twice,expected})
            const {fresh,problems,found,folds,views}=result
            for(const [i,pass] of result.disclosures.entries()){
              const key=where+"/"+i
              offered[key]=pass.offered
              exposed[key]=pass.exposed
            }
            for(const name of result.details) details.add(name)
            if(twice) await attempt("press",async()=>noSaves(p))
            for(const [key,issue] of problems){
              if(key==="tabs") tabFault(issue)
              else fail(key,issue)
            }
            if(desktop){ bindings("desktop",views,[]); continue }
            if(fresh){
              try { checkFit(fresh.size,width) } catch(e){ fail("common",e) }
              try { checkCommon(fresh.rows,tab,part) } catch(e){ fail("common",e) }
            }
            const named=folds.filter(name=>foldOrder.includes(name))
            const wanted=foldOrder.filter(name=>named.includes(name))
            if(named.join("|")!==wanted.join("|")) fail("folds",{expected:wanted,folds:named})
            const rows=tab==="Style" ? [...found.filter(x=>!x.different),...views.flatMap(v=>v.items.filter(x=>x.different))] : found
            await attempt("once",async()=>choiceCoverage(rows))
            items.push(...rows)
            if(tab==="Style") bindings("mobile",views,shared)
            else shared.push(...rows)
          } catch(e) {
            restart=true
            if(desktop) fail("once",e)
            else for(const k of Object.keys(report) as Metric[]) if(k!=="fit") fail(k,e)
          }
        }
      } finally { await reader.dispose() }
      where=keyOf(part)
      try { verifyDetails(part,details) } catch(e){fail("folds",e)}
      if(!section && !names.includes("Style")) bindings("mobile",[{role:"",items:shared}],[])
      if(visitorBefore!==undefined) await attempt("once",async()=>sameVisitor(visitorBefore!,await visitorDraft(p)))
      await attempt("once",async()=>{onePlace(items); same(stored(p,place.sec),before,"opening changed storage"); noSaves(p)})
    } catch(e) { restart=true; for (const k of Object.keys(report) as Metric[]) fail(k,e) }
    finally {
      const next = parts[i+1]
      if (page && (restart || signal.aborted || !next || scene(next)!==page.opening)) {
        await page.context().close()
        page = undefined
      }
    }
  }
  signal.throwIfAborted()
  where="group "+(group+1)
  try {
    const dir=process.env.DESIGN_PICS
    if(dir){
      mkdirSync(dir,{recursive:true})
      for(const [side,list] of [["before",offered],["after",exposed]] as const)
        writeFileSync(join(dir,side+"-panel-disclosures-"+width+"-"+(group+1)+".json"),JSON.stringify(list,null,2)+"\n")
    }
    requireEarlier(offered,"rendered controls "+where)
    compareInventory(offered,exposed)
    inventoryFile(width,group,inventory)
  } catch(e) { fail("once",e) }
  return report
}

// Exercise keyboard focus without editing. Keep the settings in view and leave the
// panel where it was, including any inner scrollers in long lists.
async function rings(p:Page,root:string):Promise<design.Finding[]> {
  await p.keyboard.press("Shift")
  return p.locator(root).first().evaluate(readRings,editable)
}
function readRings(host:any,fields:string,sampled=new Set<string>()) {
    const doc=host.ownerDocument, win=doc.defaultView, css=(e:any)=>win.getComputedStyle(e)
    const shown=(e:any)=>e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}) &&
      e.getBoundingClientRect().width>1 && e.getBoundingClientRect().height>1
    const out:design.Finding[]=[], held=new Map<any,number>()
    const keep=(e:any)=>{ if (!held.has(e)) held.set(e,e.scrollTop) }
    const targets=[...host.querySelectorAll(fields+",select,[role=combobox],button")].filter(e=>{
      if (!shown(e) || e.matches(":disabled")) return false
      const insert=e.matches("button") && /\{\s*\+\s*\}|insert a value/i.test([e.innerText,e.title,e.ariaLabel].join(" "))
      if(e.matches("button:not([role=combobox])") && !insert) return false
      const kind=e.closest("[data-studio-colour],[data-look-control=colour]") ? "colour" :
        e.matches("[data-choice-field],[data-other-field]") ? "answer "+(e.dataset.choiceField || e.dataset.otherField) :
        insert ? "insert" : e.getAttribute("role") || (e.tagName==="INPUT" ? e.type : e.tagName)
      if(sampled.has(kind)) return false
      sampled.add(kind)
      return true
    })
    if(!targets.length) return out
    const words:any[]=[], walker=doc.createTreeWalker(host,4), range=doc.createRange()
    for(let n;(n=walker.nextNode());) {
      if(!n.data.trim() || n.parentElement.closest("option,textarea,script,style,svg")) continue
      // Text in a closed fold can still have a range. A contents label
      // borrows its nearest painted parent's visibility.
      let el=n.parentElement
      while(el && css(el).display==="contents") el=el.parentElement
      if(!el?.checkVisibility({checkVisibilityCSS:true,checkOpacity:true})) continue
      const r=el.getBoundingClientRect(), style=css(el)
      if(r.width>1 && r.height>1 && !/^inset\((?:50|100)%/.test(style.clipPath) && !/^rect\(0px, 0px, 0px, 0px\)/.test(style.clip)) words.push(n)
    }
    // Distance to the outside edge. Zero (or negative) is still a ring.
    const ring=(e:any)=>{
      const s=css(e)
      let edge=s.outlineStyle!=="none" && parseFloat(s.outlineWidth)>0 && !/rgba\(.*?, 0\)$/.test(s.outlineColor)
        ? parseFloat(s.outlineWidth)+parseFloat(s.outlineOffset) : -Infinity
      for(const layer of s.boxShadow.split(/, (?![^()]*\))/)) {
        if (/rgba\([^)]*, 0\)/.test(layer)) continue
        const [x,y,blur,spread]=layer.match(/-?[.\d]+px/g)?.map(parseFloat) || []
        if(x===0 && y===0 && spread>0) edge=Math.max(edge,layer.includes("inset") ? 0 : spread+blur/2)
      }
      return edge
    }
    for(const box of targets) {
      const name=box.ariaLabel || box.title || box.closest("[data-insp-control]")?.dataset.inspControl || box.placeholder || box.name || box.tagName
      const path=[]
      for(let a=box.parentElement;a;a=a.parentElement) {keep(a);path.push(a)}
      box.scrollIntoView({block:"center",behavior:"instant"})
      box.focus({preventScroll:true})
      for(const a of doc.getAnimations()) if(a instanceof win.CSSTransition) a.finish()
      const colour=box.closest("[data-studio-colour],[data-look-control=colour]")
      const target=[colour,box,...path].find(e=>e && Number.isFinite(ring(e)))
      const problem=(why:string,data:unknown)=>out.push({rule:"Phone and computer",says:"focus "+name+" "+why+" "+JSON.stringify(data)})
      if(!box.isConnected || doc.activeElement!==box || !target) {
        problem("no visible ring or focus replaced",{element:box.outerHTML.split(">")[0],connected:box.isConnected,active:doc.activeElement?.tagName})
        box.blur()
        continue
      }
      const style=css(target)
      // Since T266: buttons 3px in, fields 2px in, a switch wears its ring 2px outside.
      const swap=target.matches("input[type=checkbox],[role=switch]"), offset=swap ? ["2px"] : target.matches("input,select,textarea") ? ["-2px"] : ["-2px","-3px"]
      const inside=style.outlineWidth==="2px" && offset.includes(style.outlineOffset) && style.outlineStyle!=="none" ||
        style.boxShadow.split(/, (?![^()]*\))/).some((layer:string)=>layer.includes("inset") && /0px 0px 0px 2px/.test(layer))
      if(!inside || ring(target)>(swap ? 4 : 0) || colour && target!==colour)
        problem("need a 2px inside ring",{outline:style.outline,offset:style.outlineOffset,shadow:style.boxShadow,wholeColour:!colour || target===colour})
      const r=target.getBoundingClientRect(), d=ring(target)
      const l=r.left-d,t=r.top-d,b=r.bottom+d,right=r.right+d
      for(let a=target.parentElement;a;a=a.parentElement) {
        const s=css(a), ar=a.getBoundingClientRect()
        if(a===doc.scrollingElement || s.display==="contents" || !ar.width) continue
        const x=ar.left+a.clientLeft,y=ar.top+a.clientTop
        if(s.overflowX!=="visible" && (l<x-.5 || right>x+a.clientWidth+.5) ||
           s.overflowY!=="visible" && (t<y-.5 || b>y+a.clientHeight+.5)) {
          problem("clipped",{l,right,t,b,by:a.className,x,y,w:a.clientWidth,h:a.clientHeight})
          break
        }
      }
      for(const n of words) {
        const button=n.parentElement?.closest("button")
        if(target.contains(n) || button && !shown(button)) continue
        range.selectNodeContents(n)
        const q=range.getBoundingClientRect()
        if(q.right>l+.5 && q.left<right-.5 && q.bottom>t+.5 && q.top<b-.5 &&
          [...range.getClientRects()].some(z=>z.right>l+.5 && z.left<right-.5 && z.bottom>t+.5 && z.top<b-.5)) {
          problem("over words",{words:n.data,l,right,t,b,q})
          break
        }
      }
      box.blur()
    }
    held.forEach((y,e)=>{e.scrollTop=y})
    return out
}

async function breakDetails(p:Studio,screen:Screen,rule:Rule) {
  const probes:[string,string,"rings"|"text"|"judge"][]=rule==="Look" ? [
    ["Put {+} against its box",'<div><textarea style="display:block!important;margin:0!important"></textarea><button type="button" style="display:block!important;margin:0!important">{+}</button></div>',"text"],
    ["Put Format 20px beside its box",'<div style="display:flex!important;gap:20px!important"><input style="width:65px!important;min-width:0!important;margin:0!important"><button type="button" style="margin:0!important">Format</button></div>',"text"],
    ["Leave no space before Activity",'<div style="display:block!important;margin:0!important"><button aria-pressed="true">Screen</button></div><label style="display:block!important;margin:0!important;line-height:12px!important">Activity</label>',"text"]
  ] : [
    ["Clip a focus ring",'<div style="overflow:hidden!important;padding:0!important"><input aria-label="Probe focus" style="outline:5px solid navy!important;display:block!important;margin:0!important"></div>',"rings"],
    ["Focus over words",'<div style="display:flex!important;gap:0!important"><input aria-label="Probe overlap" style="width:60px!important;outline:8px solid navy!important;margin:0!important"><span>Seconds</span></div>',"rings"],
    ["Cut a placeholder",'<input placeholder="Probe placeholder" style="width:40px!important;min-width:0!important">',"text"],
    ["Leave text at bottom",'<textarea style="height:30px!important;min-height:0!important;overflow:auto!important">Probe top\n2\n3\n4\n5</textarea>',"text"],
    ["Cut a fixed list despite title",'<select title="Fixed choice clipped" style="color:navy!important;text-overflow:ellipsis!important;width:35px!important;min-width:0!important"><option>Fixed choice clipped</option></select>',"judge"],
    ["Centre a column head",'<table style="width:200px!important"><thead><tr><th style="text-align:center!important">Probe head</th></tr></thead><tbody><tr><td style="text-align:left!important">Value</td></tr></tbody></table>',"judge"],
    ["Leave a hole between columns",'<table style="border-collapse:separate!important;border-spacing:20px 0!important;width:auto!important;table-layout:auto!important"><thead><tr><th style="padding:0!important;border:1px solid!important">One</th><th style="padding:0!important;border:1px solid!important">Probe hole</th></tr></thead></table>',"judge"],
    ["Close the gap between columns",'<table style="border-spacing:0!important;width:auto!important;table-layout:auto!important"><thead><tr><th style="padding:0!important">One</th><th style="padding:0!important">Probe gap</th></tr></thead></table>',"judge"]
  ]
  for(const [what,html,kind] of probes) {
    const root="#t115-detail"
    await area(p).evaluate((el:any,html)=>{
      const probe=el.ownerDocument.createElement("div")
      probe.id="t115-detail"
      probe.style.cssText="display:block!important;flex:none!important;grid-column:1/-1!important;width:220px!important;padding:10px!important"
      probe.innerHTML=html
      el.prepend(probe)
      const box=probe.querySelector("textarea")
      if(box) box.scrollTop=box.scrollHeight
    },html)
    try {
      await idlePaint(p)
      const findings=kind==="rings" ? await rings(p,root) : kind==="text" ? await panelText(p,root) : await design.judge(p,region(root))
      const red=findings.find(f=>f.rule===rule && (kind==="judge" ? f.says.toLowerCase().includes(what.startsWith("Leave a hole") ? "gap before probe hole" :
          what.startsWith("Close") ? "gap before probe gap" : what.startsWith("Centre") ? "head probe head" : "fixed choice clipped") :
        kind==="rings" ? f.says.includes(what.startsWith("Clip") ? "clipped" : "over words") :
        what.startsWith("Leave text") ? f.says.includes("Probe top") :
        what.startsWith("Put Format") ? f.says.includes('"apart":20') :
        what.startsWith("Put {+}") ? f.says.includes('"gap":0') && f.says.startsWith("text tools") :
        what.startsWith("Leave no space") ? f.says.startsWith("Activity gap") : f.says.includes("Probe placeholder")))
      check(red,rule+" missed "+what,findings)
      design.noteBreak(rule,screen+" "+p.wide+" "+what,rule+" "+red.says)
    } finally { await p.locator(root).evaluate((e:any)=>e.remove()) }
  }
}

const region=(root:string):design.Region=>({root,tables:true,panelSpacing:true,ownList:[
  "select[data-entry-list]","select[data-studio-activity]","select[data-studio-vertical]","select[name=activity]","select[name=vertical]",
  '[data-insp-control$="/pop-up-to-open"] select','[data-insp-control$="/claim-does"] select',
  '[data-insp-control$="/decline-does"] select','[data-insp-control$="/settings-for-the-chosen-action/screen"] select',
  'select[data-l4="screen"]','select[data-l4="popup"]',
].join(",")})
// The standard button check expects 5 x 12. This Style control uses
// 5 x 7, including when Card shows only "Use theme".
function funnelActions(host:any,findings:design.Finding[]){
  const out:design.Finding[]=[], compact=new Set<string>()
  const css=(el:any)=>host.ownerDocument.defaultView.getComputedStyle(el)
  const notice=host.matches("[data-insp-live-notice]") ? host : host.querySelector("[data-insp-live-notice]")
  const label=notice?.querySelector("[data-insp-live-text]")
  if(notice?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && label?.innerText.trim()==="Used in 1 live funnel"){
    const ground="rgb(251, 241, 220)", ink="rgb(138, 90, 0)", navy="rgb(27, 58, 92)", white="rgb(255, 255, 255)"
    const checkStyle=(el:any,expected:Record<string,string>)=>{
      const s=css(el)
      for(const [key,want] of Object.entries(expected)) if(s[key]!==want)
        out.push({rule:"Look",says:"live notice "+(el===notice ? "box" : el.innerText.trim())+" "+key+" "+s[key]+" instead of "+want})
    }
    checkStyle(notice,{backgroundColor:ground,color:ink,fontSize:"11.5px",borderRadius:"8px"})
    if(!label.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))
      out.push({rule:"Look",says:"missing Used in 1 live funnel notice"})
    else {
      checkStyle(label,{color:ink,fontSize:"11.5px"})
      // The judge merges equal messages. Keep either colour fault if another element shares it.
      const others=[...host.querySelectorAll("*")].filter(e=>e!==notice && e!==label &&
        e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>1 && e.getBoundingClientRect().height>1)
      if(!others.some(e=>css(e).backgroundColor===ground)) compact.add("ground in #fbf1dc: div")
      if(!others.some(e=>css(e).color===ink && e.innerText?.trim()==="Used in 1 live funnel"))
        compact.add("words in #8a5a00: Used in 1 live funnel")
    }
    for(const button of notice.querySelectorAll("button:not([data-insp-live-text])")){
      if(!button.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue
      const save=button.matches("[data-insp-save-all]")
      checkStyle(button,{fontSize:"11.5px",fontWeight:"600",borderRadius:"7px",padding:"5px 12px",
        borderWidth:"1px",borderStyle:"solid",borderColor:save ? navy : "rgb(228, 232, 239)",
        backgroundColor:save ? navy : white,color:save ? white : navy})
    }
  }
  const answerReset='[data-insp-tab="Content"] [data-insp-control$="/this-answer-s-own-style/btns-7"] button'
  for(const reset of host.querySelectorAll(answerReset)){
    if(reset.innerText.trim()!=="Reset" || !reset.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue
    const s=css(reset),r=reset.getBoundingClientRect()
    if(r.width<=1 || r.height<=1)continue
    if(r.height!==20 || [s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft].join()!=="0px,5px,0px,5px" ||
        s.fontSize!=="11px" || s.fontWeight!=="600" || s.color!=="rgb(42, 93, 147)" ||
        [s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth].some(w=>w!=="0px"))
      out.push({rule:"Look",says:"Answers table own style Reset "+[r.height,s.padding,s.fontSize,s.fontWeight,s.color,s.borderWidth].join(" ")})
    // The judge merges identical findings. Keep a matching fault on any other action.
    else if(![...host.querySelectorAll("button,a,[role=button],.a-btn,.link,.add")].some(b=>
      !b.matches(answerReset) && b.innerText.trim()==="Reset" && b.checkVisibility() &&
      css(b).paddingTop==="0px" && css(b).paddingLeft==="5px" &&
      (parseFloat(css(b).borderTopWidth)>0 || !["rgba(0, 0, 0, 0)","rgb(255, 255, 255)"].includes(css(b).backgroundColor))))
      compact.add("button inside 0px x 5px instead of 5 x 12: Reset")
  }
  const right=(el:any)=>{
    const r=el.getBoundingClientRect(),s=css(el)
    return r.width ? r.right-parseFloat(s.borderRightWidth)-parseFloat(s.paddingRight) : Infinity
  }
  for(const row of host.querySelectorAll('[data-insp-tab="Style"] [data-insp-control$="/look-for-the-whole-funnel"]')){
    const buttons=[...row.querySelectorAll("button")].filter(b=>b.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
      b.getBoundingClientRect().width>0 && b.getBoundingClientRect().height>0)
    if(!buttons.length)continue
    const use=buttons.find(b=>/^Use for (?:whole )?funnel$/.test(b.innerText.trim()))
    const reset=buttons.find(b=>/^(?:Reset to|Use) theme$/.test(b.innerText.trim()))
    const fail=(why:string)=>out.push({rule:"Look",says:"funnel actions "+why+" "+row.dataset.inspControl})
    if(use && !reset)fail("missing Reset to theme")
    if(use && reset && buttons.indexOf(use)>buttons.indexOf(reset))fail("reversed order")
    const boxes=buttons.map(button=>button.getBoundingClientRect())
    for(const [i,button] of buttons.entries()){
      const s=css(button)
      if([s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft].join()!=="5px,12px,5px,12px")
        fail("padding "+button.innerText+" "+s.padding)
      const rect=boxes[i],previous=boxes[i-1]
      if(previous){
        if(Math.abs(previous.top-rect.top)>1 || Math.abs(previous.bottom-rect.bottom)>1)fail("wrap")
        if(Math.abs(rect.left-previous.right-4)>.05)fail("gap "+(rect.left-previous.right))
      }
    }
    const free=Math.min(right(row),right(row.closest("[data-insp-tab]")),right(host))-boxes.at(-1).right
    if(free<8)fail("right space "+free)
  }
  return [...findings.filter(f=>f.rule!=="Look" || !compact.has(f.says)),...out]
}
async function panelDesign(p:Studio,root:string){
  const findings=await (root.includes(".builder-pop") ? judgeStudioMenu : design.judge)(p,region(root))
  return root===panel || root==="[data-insp-live-notice]" ? p.locator(root).first().evaluate(funnelActions,findings) : findings
}
const regionOf = (screen: Screen) => screen === "section-layers" ? layers : screen === "panel-save" ? "body>dialog.studio-confirm[open]" : panel
const expanded = (screen: Screen) => ["panel-folds", "panel-section-all", "panel-section-colours", "panel-checkout-texts"].includes(screen)
const checkoutMessages = [
  "buttons-and-labels", "card-and-bank-problems", "loading-problems", "account-problems",
  "plan-and-price-problems", "busy-please-wait", "paypro", "messages", "texts",
].map(key=>'[data-insp-control^="part-checkout/content/'+key+'"]').join(",")+
  ',[data-l9-messages],[data-insp-control^="part-addon-offer/content/add-on-messages"]'
const messageBox = (p:Page) => visible(area(p),':is('+checkoutMessages+') :is('+editable+'),:is('+editable+')[aria-label="Pay button"]').first()
// A heading and its first caption can repeat even when there is only one stored setting.
async function panelText(p: Page, root: string): Promise<design.Finding[]> {
  return p.locator(root).first().evaluate(readText,checkoutMessages)
}
function readText(host:any,messages:string) {
    const out:design.Finding[] = [], doc = host.ownerDocument, range = doc.createRange()
    const css = (e:any) => doc.defaultView.getComputedStyle(e)
    const painted = (e:any) => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
      e.getBoundingClientRect().width>1 && e.getBoundingClientRect().height>1
    const visibleText=(el:any)=>{
      while(el && css(el).display==="contents") el=el.parentElement
      if(!el?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) return false
      for(let a=el;a && a!==host;a=a.parentElement){
        const s=css(a)
        if(s.display==="contents") continue
        const r=a.getBoundingClientRect()
        if(r.width<=1 || r.height<=1 || /^inset\((?:50|100)%/.test(s.clipPath) || /^rect\(0px, 0px, 0px, 0px\)/.test(s.clip)) return false
      }
      return true
    }
    const clean = (s:string) => s.replace(/\(\d+\)\s*$/,"").replace(/[^\p{L}\p{N}]+/gu," ").trim().toLowerCase()
    for (const h of host.querySelectorAll("details[open]>summary,button[aria-expanded=true]:is([data-insp-fold],[data-fold],[data-design=fold],[data-look-tab-toggle])")) {
      if (!painted(h)) continue
      const title = clean(h.innerText)
      if (!title) continue
      const walker = doc.createTreeWalker(h.parentElement,5) // elements and text, including display:contents labels
      walker.currentNode = h
      for (let n; (n=walker.nextNode());) {
        if (h.contains(n)) continue
        if (n.nodeType===1) {
          if (n.matches("input,textarea,select,button,summary") && painted(n)) break
          continue
        }
        const el = n.parentElement
        if (!clean(n.data) || el.closest("option,script,style,svg,textarea")) continue
        if (!visibleText(el)) continue
        range.selectNodeContents(n)
        const r = range.getBoundingClientRect()
        if (!r.width || !r.height) continue
        if (r.top >= h.getBoundingClientRect().bottom - 1 && clean(n.data)===title)
          out.push({rule:"Words",says:"fold repeats its first label: "+h.innerText.trim()})
        break
      }
    }
    for(const dot of host.querySelectorAll("[data-here-dot]")){
      if(!painted(dot))continue
      const row=dot.closest("[data-part-start]") || dot.closest("[data-look-key],[data-insp-control]") || dot.parentElement
      const walker=doc.createTreeWalker(row,4), mark=dot.getBoundingClientRect()
      let named=false
      for(let n;(n=walker.nextNode());){
        const el=n.parentElement
        if(!/\p{L}/u.test(n.data) || !visibleText(el) ||
            el.closest("[data-look-input],button,textarea,option,select,[data-look-note],[role=alert],output"))continue
        range.selectNodeContents(n)
        if([...range.getClientRects()].some(r=>r.width>1 && r.bottom>mark.top && r.top<mark.bottom)){
          named=true;break
        }
      }
      if(!named)out.push({rule:"Words",says:"dot without setting name "+(row.dataset.lookKey || row.dataset.inspControl || row.innerText)})
    }
    for(const desktop of host.querySelectorAll("[data-look-desktop],[data-timing-desktop]")){
      if(!painted(desktop))continue
      const row=desktop.closest("[data-look-key],[data-look-preset],[data-part-start]") || desktop.parentElement
      const top=[...row.querySelectorAll(":scope > button,:scope > [data-part-caption],:scope > span:first-child")].filter(x=>painted(x) && !x.matches("[data-look-input],[data-look-control]"))
      if(top.includes(desktop) && top.some(x=>Math.max(x.getBoundingClientRect().bottom,desktop.getBoundingClientRect().bottom)-
          Math.min(x.getBoundingClientRect().top,desktop.getBoundingClientRect().top)>20.5))
        out.push({rule:"Look",says:"Desktop actions outside label line "+row.dataset.lookKey})
      const reset=[...row.querySelectorAll("button[data-look-reset]")].find(painted)
      if(!reset)continue
      const a=desktop.getBoundingClientRect(),b=reset.getBoundingClientRect()
      if(Math.max(a.bottom,b.bottom)-Math.min(a.top,b.top)>20.5)
        out.push({rule:"Look",says:"Desktop and Reset exceed label line "+JSON.stringify({key:row.dataset.lookKey,a,b})})
    }
    // Names use the approved inset. Every other painted boundary has
    // the same limits, independent of the part or control type.
    const clear=(gap:number)=>gap>=3 && gap<=16
    const gapFault=(what:string,a:any,b:any,gap:number,exact?:number)=>{
      if(!active(a) || !active(b))return
      if(what==="fold" && a.matches("summary") && a.parentElement?.open)exact=2
      const want=exact ?? [3,16]
      if(exact===undefined ? !clear(gap) : Math.abs(gap-exact)>.05)
        out.push({rule:"Look",says:what+" gap "+JSON.stringify({gap,want,
          first:a.dataset.inspControl || a.ariaLabel || a.innerText.slice(0,40),second:b.dataset.inspControl || b.ariaLabel || b.innerText.slice(0,40)})})
    }
    const wordBoxes="[data-l1-preview-for],.form-help,.hint,.form-hint,[data-design=hint],[role=alert],output,[data-insp-lock],[data-l1-box-chips],[data-l1-chip],[aria-label='Inserted variables']"
    // Split the interval at visible text or controls between the endpoints.
    function vertical(what:string,a:any,b:any,stackedRows=false){
      if(!active(a) || !active(b))return
      const first=a.getBoundingClientRect(),last=b.getBoundingClientRect()
      if(!stackedRows && (first.left>=last.right || last.left>=first.right))return
      let below=first.bottom,prior=a
      if(last.top-below>16){
        let root=a.parentElement
        while(root && !root.contains(b))root=root.parentElement
        const parts:{el:any,top:number,bottom:number}[]=[]
        const collect=(el:any,r:any)=>{
          if(r.width>1 && r.height>1 && r.top>=first.bottom && r.bottom<=last.top &&
             r.right>Math.min(last.left,first.left) && r.left<Math.max(first.right,last.right))
            parts.push({el,top:r.top,bottom:r.bottom})
        }
        if(root){
          const walk=doc.createTreeWalker(root,4)
          for(const el of root.querySelectorAll(wordBoxes+","+control)){
            if(active(el) && !a.contains(el) && !b.contains(el))collect(el,el.getBoundingClientRect())
          }
          for(let n;(n=walk.nextNode());){
            const el=n.parentElement
            if(!n.data.trim() || a.contains(el) || b.contains(el) || el.closest(control+","+menu+",script,style,option") || !visibleText(el))continue
            // A hint can be unboxed text, including a display:contents label.
            // Its line is still painted even when the wrapper has no rectangle.
            let owner=el
            while(owner && css(owner).display==="contents")owner=owner.parentElement
            if(!owner || !active(owner))continue
            range.selectNodeContents(n)
            collect(owner,range.getBoundingClientRect())
          }
        }
        for(const part of parts.sort((x,y)=>x.top-y.top || y.bottom-x.bottom)){
          if(part.bottom<=below)continue
          if(part.top>=below)gapFault(what,prior,part.el,part.top-below)
          prior=part.el; below=part.bottom
        }
      }
      gapFault(what,prior,b,last.top-below)
    }
    const setting="[data-insp-control],[data-look-key],[data-look-preset]"
    const item="li,[data-choice-row],[data-grid-question-row],[data-answer-row],[data-other-row],[role=listitem]"
    const control="input:not([type=hidden],[type=checkbox],[type=radio],[type=color]),textarea,select,button,[data-insp-form=joined],[role=radiogroup],[data-studio-colour],[data-look-control=colour]"
    const menu=".menu,.builder-pop,[role=menu],[role=listbox],.lg-choice-emoji-palette"
    const hasLine=(e:any,side:"Top"|"Right"|"Bottom"|"Left")=>{
      const s=css(e)
      return parseFloat(s["border"+side+"Width"])>0 && !/^(?:transparent|rgba\(.*?, 0\))$/.test(s["border"+side+"Color"])
    }
    // Some switch settings put the separator on the label inside the row.
    const divider=(row:any,side:"Top"|"Bottom")=>{
      if(hasLine(row,side))return true
      const edge=side==="Top" ? "top" : "bottom"
      return [...row.querySelectorAll("label,[data-switch-row],[role=switch],.studio-row-between")].some(el=>
        active(el) && hasLine(el,side) && el.getBoundingClientRect()[edge]===row.getBoundingClientRect()[edge])
    }
    const isSwitchRow=(e:any)=>e.matches("[role=switch],input[type=checkbox],[data-switch-row]") ||
      !!e.querySelector("[role=switch],input[type=checkbox]") &&
      ![...e.querySelectorAll(control)].some(b=>painted(b) && !b.matches("[role=switch],[data-look-desktop],[data-look-reset]"))
    for(const title of host.querySelectorAll("[data-insp-entry]>.builder-group")){
      if(!painted(title))continue
      const chunks:any[]=[]
      const walker=doc.createTreeWalker(title,4)
      for(let n;(n=walker.nextNode());){
        if(!n.data.trim() || !visibleText(n.parentElement) || n.parentElement.closest("button,[aria-hidden=true]"))continue
        range.selectNodeContents(n)
        chunks.push(...range.getClientRects())
      }
      if(chunks.some((r,i)=>i && (r.left-chunks[i-1].right>12 || r.top>=chunks[i-1].bottom)))
        out.push({rule:"Look",says:"spread heading "+title.innerText})
    }
    const bounds=(host.closest(".studio-cell-inspector") || host).getBoundingClientRect()
    const joined="[data-insp-form=joined],[data-look-control=chips],.studio-segmented,[role=radiogroup]"
    const edgeControls=control+",[role=button],[role=switch],a[href],input[type=checkbox],[contenteditable=true]"
    const note=(says:string)=>out.push({rule:"Look",says})
    const named=(e:any)=>{
      if(!visibleText(e))return false
      const walker=doc.createTreeWalker(e,4),range=doc.createRange()
      for(let n;(n=walker.nextNode());){
        if(!/[\p{L}\p{N}]/u.test(n.data) ||
           n.parentElement.closest("select,option,textarea,[data-look-input],[data-insp-form=joined]") ||
           !visibleText(n.parentElement))continue
        range.selectNodeContents(n)
        if(range.getBoundingClientRect().width>1)return true
      }
      return false
    }
    const active=(e:any)=>painted(e) && !e.closest(menu)
    for(const table of host.querySelectorAll("table,[role=table]")){
      if(!active(table) || !table.closest(".studio-cell-inspector"))continue
      const name=table.closest("[data-insp-control]")?.dataset.inspControl || table.innerText.slice(0,50)
      for(const head of table.querySelectorAll("thead th,th[scope=col],[role=columnheader],tr:first-child:not(:has(td)) > th:not([scope=row])")){
        if(!active(head) || head.closest("table,[role=table]")!==table)continue
        const s=css(head)
        if(s.color!=="rgb(138, 147, 163)" || s.fontSize!=="9.5px" || s.fontWeight!=="700" ||
            s.textTransform!=="uppercase" || !(Math.abs(parseFloat(s.letterSpacing)-9.5*.07)<.01) ||
            s.borderBottomWidth!=="1px" || s.borderBottomStyle!=="solid" || s.borderBottomColor!=="rgb(228, 232, 239)")
          note("table heading "+name+" "+[head.innerText,s.color,s.fontSize,s.fontWeight,s.textTransform,s.letterSpacing,s.borderBottom].join(" "))
      }
      // A separator under a heading or a fold is fine. Look for a second frame around the table.
      for(let box=table;box && !box.matches(".studio-cell-inspector,[data-insp-entry]");box=box.parentElement){
        if(!painted(box))continue
        const s=css(box)
        const framed=(["Top","Right","Bottom","Left"] as const).every(side=>hasLine(box,side))
        const rounded=parseFloat(s.borderTopLeftRadius)>0 && s.backgroundColor!=="rgba(0, 0, 0, 0)"
        if(framed || s.boxShadow!=="none" || rounded){
          note("table card "+name+" "+[box.tagName,box.className,s.border,s.borderRadius,s.boxShadow].join(" "))
          break
        }
      }
    }
    for(const field of host.querySelectorAll(edgeControls)){
      if(!active(field))continue
      const r=field.getBoundingClientRect()
      if(r.right>bounds.right+.5 || r.left<bounds.left-.5)
        note("edges control beyond panel "+JSON.stringify({name:field.ariaLabel || field.innerText,edge:r.right,limit:bounds.right}))
      if(!field.closest("[data-insp-tab]"))continue
      const nudge=field.closest('[data-insp-control*="/fine-tune-position-"]')
      if(!field.matches("button,[role=button]") || !nudge && field.closest(joined) || field.matches("[role=switch]"))continue
      const s=css(field), text=field.innerText.trim()
      if(s.backgroundColor==="rgb(27, 58, 92)" && !/^\+/.test(text))
        note("actions filled outside bar "+(text || field.ariaLabel))
      if((nudge || /^(?:[←→↑↓]|Use these|Make the set)$/.test(text)) &&
          (s.backgroundColor!=="rgb(255, 255, 255)" || !parseFloat(s.borderTopWidth) ||
          nudge && [s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft].join()!=="5px,12px,5px,12px"))
        note("actions need white button with border "+text+" "+s.padding)
    }
    for(const legend of host.querySelectorAll("fieldset>legend")){
      const group=legend.parentElement
      if(!active(group))continue
      const caption=group.closest(setting)?.querySelector(":scope>.form-label")
      if(!named(legend) && !(caption && named(caption)) && !group.querySelector("[data-fold-repeat]"))
        note("names missing visible setting name on fieldset "+(legend.textContent || group.parentElement.dataset.inspControl))
      const style=css(group),name=legend.getBoundingClientRect()
      const first=[...group.querySelectorAll(control)].find(active)
      if(!["rgba(0, 0, 0, 0)","rgb(255, 255, 255)"].includes(style.backgroundColor) ||
          style.backgroundImage!=="none" || style.boxShadow!=="none" ||
          ["Top","Right","Bottom","Left"].some(side=>parseFloat(style["border"+side+"Width"])) ||
          first && first.getBoundingClientRect().top<name.bottom-1)
        note("grounds fieldset must be plain with name above "+legend.innerText)
    }
    for(const field of host.querySelectorAll('[data-insp-entry^="part-"] [data-insp-tab="Show when"] [data-insp-control$="/show-when"]')){
      const box=[...field.querySelectorAll("[data-insp-rule-summary],select,.studio-cond-sentence")].find(active)
      if(!box)continue
      const label=field.querySelector(":scope>.form-label")
      if(!label || !named(label) || label.innerText.trim()!=="Show" ||
          label.getBoundingClientRect().bottom>box.getBoundingClientRect().top)
        note("names missing Show above visibility "+field.dataset.inspControl)
    }
    for(const row of host.querySelectorAll(setting)){
      if(!row.closest('[data-insp-tab="Content"]:not([hidden]),[data-insp-tab="Style"]:not([hidden])') || row.closest("[hidden]"))continue
      // When the original shortcut moves inside an exact setting, both
      // controls share the outer caption.
      if(row.hasAttribute("data-part-shortcut") && row.parentElement.closest("[data-look-key]"))continue
      const own=(e:any)=>{
        const field=e.closest(setting)
        return field===row || field?.hasAttribute("data-part-shortcut") && field.parentElement.closest("[data-look-key]")===row
      }
      const fields=[...row.querySelectorAll("input:not([type=hidden],[type=color]),textarea,select,[contenteditable=true],[role=switch],"+joined)]
        .filter(e=>own(e) && active(e))
      if(!fields.length || row.matches("[data-part-pixels]") && row.previousElementSibling &&
          [...row.previousElementSibling.querySelectorAll(".form-label,[data-part-caption]")].some(named) ||
          row.matches("[data-size-pixels]") && row.previousElementSibling?.matches('[data-look-key="text.scale"]') &&
          [...row.previousElementSibling.querySelectorAll("[data-part-caption]")].some(named))continue
      const labels=[...row.querySelectorAll(".form-label,legend,label,[data-part-caption],[role=switch],th,[data-design=label],:scope>span:not([data-here-dot],[data-look-input],[data-look-control])")]
        .filter(e=>own(e) && !e.closest(joined+",[data-studio-colour],[data-look-control=colour]"))
      if(labels.some(named))continue
      const fold=row.closest("details,[data-look-tab]")
      const title=fold?.querySelector("summary,[data-look-tab-label]")
      const rows=fold && [...fold.querySelectorAll(setting)].filter(r=>[...r.querySelectorAll(control)].some(active))
      // The Highlight words picker and its table form one named editor.
      if(row.matches('[data-insp-control$="/highlight-words/btns-1"]') &&
          title && named(title) && clean(title.innerText)==="highlight words")continue
      if(title && rows?.[0]===row && named(title) &&
          (rows.length===1 || labels.some(l=>clean(l.textContent)===clean(title.innerText))))continue
      // Units can keep the legend on the enclosing fieldset when the
      // complete radio group moves into its own inspector row.
      const legend=row.closest("fieldset")?.querySelector(":scope>legend")
      if(legend && named(legend) && fields.every(e=>e.getBoundingClientRect().top>=legend.getBoundingClientRect().bottom &&
          (!e.ariaLabel || clean(e.ariaLabel)===clean(legend.innerText))))continue
      // A table column heading or enclosing label can also name the setting.
      const cell=row.closest("td")
      if(cell && namedCell(cell) || row.closest("label") && named(row.closest("label")))continue
      note("names missing visible setting name "+(row.dataset.lookKey || row.dataset.lookPreset || row.dataset.inspControl))
    }
    function namedCell(cell:any){
      const th=cell.closest("table")?.querySelector("thead tr")?.children[cell.cellIndex]
      return th && named(th)
    }
    for(const name of host.querySelectorAll("[data-part-name],.studio-pair > span:first-child,.studio-row-between > .form-label")){
      if(!active(name) || !named(name))continue
      const row=name.parentElement
      const buttons=[...row.querySelectorAll(":scope>button,:scope>.lg-insp-buttons>button")].filter(active)
      if(!buttons.length || row.closest(joined) || buttons.some(b=>b.matches("[role=switch],[aria-pressed]")) ||
          [...row.querySelectorAll("input,select,textarea")].some(active))continue
      const r=row.getBoundingClientRect(),label=name.getBoundingClientRect(),style=css(row)
      const right=r.right-parseFloat(style.paddingRight)-parseFloat(style.borderRightWidth)
      const last=buttons.at(-1).getBoundingClientRect()
      const left=r.left+parseFloat(style.paddingLeft)+parseFloat(style.borderLeftWidth)
      if(Math.abs(label.left-left)>1 || Math.abs(last.right-right)>1 || label.right>buttons[0].getBoundingClientRect().left+1 ||
         buttons.some(b=>b.getBoundingClientRect().bottom<=label.top || b.getBoundingClientRect().top>=label.bottom) ||
         name.scrollWidth>name.clientWidth && (css(name).textOverflow!=="ellipsis" || name.title!==name.textContent.trim()) ||
         /(?:…|\.\.\.)$/.test(name.innerText.trim()) && !name.title.startsWith(name.innerText.trim().replace(/(?:…|\.\.\.)$/,"")))
        note("aligned name and final button at right edge "+JSON.stringify({gap:right-last.right,row:row.innerText}))
    }
    // Shortcuts and exact numbers may live in different wrappers, including
    // the paired classic controls. Compare the actual bar/list and input.
    for(const input of host.querySelectorAll("input[type=number]")){
      if(!active(input))continue
      const row=input.closest(setting)
      if(!row)continue
      const owner=row.matches("[data-size-pixels],[data-part-pixels]") ? row.previousElementSibling : row
      if(!owner)continue
      const box=input.getBoundingClientRect()
      const bars=[...owner.querySelectorAll(joined+",select")].filter(e=>active(e) && !e.contains(input) &&
        !e.closest("li,td,[data-studio-colour]") &&
        !(e.closest("[data-look-control=switch]")?.contains(input) && e.matches('select[aria-label="Unit"]')) &&
        e.getBoundingClientRect().top<box.top)
      const bar=bars.sort((a,b)=>b.getBoundingClientRect().bottom-a.getBoundingClientRect().bottom)[0]
      if(bar && (owner!==row || row.matches("[data-look-key],[data-look-preset]") || bar.parentElement===input.parentElement))
        vertical("shortcut to number",bar,input)
    }
    for(const fold of host.querySelectorAll("details.lg-insp-group,[data-look-tab]:has([data-look-tab-toggle])")){
      if(!active(fold) || fold.closest(menu))continue
      let previous=fold.previousElementSibling
      while(previous && !painted(previous) && ![...previous.querySelectorAll(control)].some(active))previous=previous.previousElementSibling
      if(!previous || previous.matches("details,[data-look-tab],summary,[role=tablist]"))continue
      const candidates=control+","+wordBoxes+",summary"
      const fields=[previous,...previous.querySelectorAll(candidates)].filter(e=>e.matches(candidates) && active(e))
      const last=fields.sort((a,b)=>b.getBoundingClientRect().bottom-a.getBoundingClientRect().bottom)[0]
      if(!last)continue
      vertical("before fold",last,fold)
    }
    for(const lock of host.querySelectorAll("[data-insp-lock]")){
      if(!active(lock))continue
      const row=lock.closest(setting) || lock.parentElement
      const prior=[...row.querySelectorAll("input,select,textarea")].filter(e=>active(e) && !lock.contains(e) && (e.compareDocumentPosition(lock)&4)).at(-1)
      if(prior)vertical("lock hint",prior,lock)
    }
    for(const colour of host.querySelectorAll("[data-studio-colour],[data-look-control=colour]")){
      if(!active(colour))continue
      // A local error may extend the wrapper below its control line.
      const parts=[...colour.querySelectorAll("input,button,[data-look-spot],select,[data-insp-swatch]")]
        .filter(e=>active(e) && !e.closest("[role=alert],[role=status]"))
      const anchor=parts.find(e=>e.matches("input[type=text],input:not([type])")) || parts[0]
      if(!anchor)continue
      const r=anchor.getBoundingClientRect()
      for(const el of parts){
        const box=el.getBoundingClientRect()
        if(Math.abs((box.top+box.bottom-r.top-r.bottom)/2)>1)note("colour controls off centre "+(el.ariaLabel || el.type))
      }
    }
    // Boxes and bars use the same name inset.
    for(const label of host.querySelectorAll(".lg-insp-control>.form-label,th[data-message-label],.form-hint,[data-design=hint],.hint,.tile,[data-design=tile]")){
      if(!active(label))continue
      const tile=label.matches(".tile,[data-design=tile]")
      if(tile || label.matches(".form-hint,[data-design=hint],.hint")){
        const prior=label.previousElementSibling
        if(!prior || !active(prior))continue
        const a=prior.getBoundingClientRect(),b=label.getBoundingClientRect()
        if(tile && prior.matches(".tile,[data-design=tile]") && Math.abs(a.top-b.top)<1)gapFault("tiles",prior,label,b.left-a.right)
        if(!tile && b.top>a.top)vertical("hint",prior,label)
        continue
      }
      const r=label.getBoundingClientRect()
      let field=label.nextElementSibling
      while(field && !painted(field))field=field.nextElementSibling
      if(field?.matches("td"))field=[...field.querySelectorAll("input,textarea")].find(active)
      if(!field?.matches("input,textarea,select,[data-insp-form=joined]"))continue
      const box=field.getBoundingClientRect()
      if(box.top>r.top && box.left<r.right && r.left<box.right)
        gapFault(field.matches("[data-insp-form=joined]") ? "label to bar" : "label to box",label,field,box.top-r.bottom,3)
    }
    // Generic list and nested setting rows may live inside a table cell,
    // a reusable widget or an answer card.
    const last=new Map<any,any>()
    // These actions follow the input in DOM order but sit in the caption
    // above it. Their alignment is measured on the Desktop line above.
    const inCaption=(el:any)=>el.matches("[data-look-desktop],[data-timing-desktop],[data-look-reset]") ||
      el.matches("[data-look-key]>button,[data-look-preset]>button") && Number(css(el).order)<0
    // T266: a box that would cut the keyboard's ring gets empty room at its foot, taken back
    // by an equal negative margin. The name's distance counts from the setting itself.
    const ringRoom=(row:any)=>{
      const slot=[...row.querySelectorAll("[data-insp-widget-slot]")].find((x:any)=>painted(x) &&
        Math.abs(x.getBoundingClientRect().bottom-row.getBoundingClientRect().bottom)<.05)
      return slot ? Math.max(0,Math.min(parseFloat(css(slot).paddingBottom),-parseFloat(css(slot).marginBottom))) : 0
    }
    for(const el of host.querySelectorAll([setting,item,control,"details[open]>summary"].join(","))){
      if(!active(el) || el.matches("[role=tab],[data-insp-tab-btn]"))continue
      const parent=el.parentElement
      const kind=el.matches(item) ? "list item" : el.matches(setting) ? "setting" : el.tagName==="SUMMARY" ? "fold" : "control"
      if(kind==="control" && (inCaption(el) || !parent.closest(setting) ||
          parent.closest("[data-insp-form=joined],[role=radiogroup],[data-studio-colour],[data-look-control=colour],[data-look-control=switch]")))continue
      const a=last.get(parent)
      last.set(parent,{el,kind})
      const listAction=a?.kind==="list item" && kind==="control" && el.matches("button")
      if(!a || a.kind!==kind && a.kind!=="fold" && !listAction)continue
      const first=a.el,r=first.getBoundingClientRect(),q=el.getBoundingClientRect()
      // Skip pairs separated by an intervening label, toolbar, or group.
      let next=first.nextElementSibling
      while(next && next!==el && (inCaption(next) || !active(next) && ![...next.querySelectorAll(control)].some(active)))next=next.nextElementSibling
      if(next!==el)continue
      if(q.left<r.right && q.right>r.left){
        // A shared divider separates consecutive rows. A plain pair of
        // controls, overlapping rows or a missing divider still fails.
        if(q.top===r.bottom && (kind==="list item" && a.kind===kind || isSwitchRow(first) && isSwitchRow(el)) &&
            (divider(first,"Bottom") || divider(el,"Top")))continue
        // Payment methods is one list kept in two stores: the line between its rows is on the row.
        const rows=":scope>[data-part-rows]>li"
        if(kind==="setting" && a.kind===kind && Math.abs(q.top-r.bottom)<.05 && first.querySelector(rows) &&
            el.querySelector(rows) && hasLine(el.querySelector(rows),"Top"))continue
        const label=el.querySelector(":scope>.form-label")
        if(kind==="setting" && label && active(label) && (a.kind==="fold" ||
           parent.matches("[data-insp-tab],.lg-insp-group") && !isSwitchRow(first) && !isSwitchRow(el)))
          gapFault(a.kind==="fold" ? "fold" : "above label",first,label,label.getBoundingClientRect().top-r.bottom+ringRoom(first),9)
        else vertical(listAction ? "list action" : a.kind,first,el)
      }else if(q.top<r.bottom && q.bottom>r.top && kind==="control" && !first.matches("button") && !el.matches("[data-look-reset],[data-look-desktop]"))
        gapFault("side controls",first,el,Math.max(q.left-r.right,r.left-q.right))
    }
    // A list's Add action may be outside the list element. Measure to
    // the last painted item, including any reorder controls it contains.
    for(const b of host.querySelectorAll("button,a,[role=button]")){
      if(!painted(b) || b.closest(menu))continue
      const name=b.innerText.trim()
      if(!/^(?:\+\s*Add\b|Full answers table$|Ungroup$)/i.test(name))continue
      let group=b
      while(!group.previousElementSibling && group.parentElement!==host && !group.matches(setting))group=group.parentElement
      let prior=group.previousElementSibling
      while(prior && !painted(prior))prior=prior.previousElementSibling
      if(!prior)continue
      const entries=[prior,...prior.querySelectorAll(item)].filter(e=>e.matches(item) && painted(e))
      const entry=entries.at(-1)
      if(!entry){
        if(prior.matches("ol,ul,table,[data-insp-list],.lg-choice-list") || prior.querySelector("[data-insp-list],.lg-choice-list")){
          const last=[...prior.querySelectorAll(control)].filter(active).sort((a,b)=>b.getBoundingClientRect().bottom-a.getBoundingClientRect().bottom)[0]
          if(last)vertical("list action",last,b)
        }
        continue
      }
      // A nested list may end inside a padded card. Its painted lower
      // border, unlike empty padding on a wrapper, is itself a neighbour.
      const controls=[...entry.querySelectorAll(control+",summary,"+wordBoxes)].filter(active)
      for(let frame=entry;frame && prior.contains(frame);frame=frame.parentElement){
        if(active(frame) && hasLine(frame,"Bottom"))controls.push(frame)
      }
      const bottom=controls.sort((a,b)=>b.getBoundingClientRect().bottom-a.getBoundingClientRect().bottom)[0] || entry
      vertical("list action",bottom,b,true)
    }
    const prices=[...host.querySelectorAll("[data-l9-compare-at]")].filter(painted)
    for(const [i,price] of prices.entries()){
      const label=price.closest("label") || price.labels?.[0],box=price.getBoundingClientRect()
      const previous=i ? prices[i-1].getBoundingClientRect() : null
      const text=label && [...label.childNodes].find(n=>n.textContent.trim() && n!==price)
      if(text)range.selectNodeContents(text)
      const name=text && range.getBoundingClientRect()
      if(!name?.width || name.right>box.left+1 || name.top>=box.bottom || name.bottom<=box.top ||
          previous && previous.bottom>box.top+1)
        out.push({rule:"Look",says:"compare-at name and box need their own line "+JSON.stringify({name,box,previous})})
    }
    const timing=host.querySelector('[data-insp-tab="Timing"]')
    if(timing && painted(timing)){
      const arrows=[...timing.querySelectorAll("li[draggable=true]")].filter(painted)
      for(const [i,row] of arrows.entries()){
        const pair=[...row.querySelectorAll("button")].filter(painted)
        if(pair.length!==2){out.push({rule:"Controls",says:"Timing reorder pair "+row.innerText});continue}
        for(const arrow of pair){
          const s=css(arrow)
          if([s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft].join()!=="5px,12px,5px,12px")
            out.push({rule:"Look",says:"Timing arrow padding "+arrow.ariaLabel+" "+s.padding})
        }
        const [up,down]=pair.map(e=>e.getBoundingClientRect())
        gapFault("Timing arrows",pair[0],pair[1],down.left-up.right)
        const prior=arrows[i-1]?.querySelector("button")
        if(prior)gapFault("Timing reorder",prior,pair[0],up.top-prior.getBoundingClientRect().bottom)
      }
      const caption=[...timing.querySelectorAll("*")].find(el=>visibleText(el) &&
        [...el.childNodes].some(n=>n.nodeType===3 && n.data.trim()==="Button wait"))
      let owner=caption?.closest("[data-insp-control]") || caption, waits:any[]=[]
      while(owner && timing.contains(owner)){
        waits=[...owner.querySelectorAll("input:not([type=hidden])")].filter(painted)
        if(waits.length)break
        owner=owner.parentElement
      }
      if(waits.length!==1)out.push({rule:"Look",says:"Button wait not compact or unidentifiable "+waits.length})
      for(const box of waits){
        const w=box.getBoundingClientRect().width,room=host.getBoundingClientRect().width
        if(w>room/2)out.push({rule:"Look",says:"Button wait not compact "+JSON.stringify({w,room})})
      }
    }
    // Compare actual row captions, scoped to their own fold and list item.
    const rowNames=new Map<any,Map<string,string>>()
    for(const row of host.querySelectorAll("[data-insp-control],[data-look-key],[data-setting]")){
      const fold=row.closest("details[open],[data-look-tab],[data-look-tab-body],[data-insp-fold],[data-design=fold]")
      if(!fold || row.closest("details:not([open])")) continue
      const container=row.closest("li,tr,[data-choice-row],[data-grid-question-row],[data-other-row],[data-answer-row]")
      if(row.matches("[data-size-pixels]")) continue // the exact box belongs to the previous preset
      const owner=container && fold.contains(container) ? container : fold
      const labels=[...row.querySelectorAll(":scope>.form-label,:scope>label,:scope>legend,:scope>[data-design=label],:scope[data-look-key]>span:not([data-look-input],[data-here-dot])")]
      const label=labels.find(e=>visibleText(e) && clean(e.innerText) && !e.matches("[data-look-note]"))
      const key=row.dataset.lookKey || row.dataset.inspControl || row.dataset.setting
      if(!label) continue
      const name=clean([...label.childNodes].filter(e=>e.nodeType===3).map(e=>e.data).join(" ") ||
        (!label.querySelector("input,select,button,textarea") ? label.innerText : ""))
      if(!name) continue
      const prior=rowNames.get(owner) || new Map<string,string>()
      if(prior.has(name)) out.push({rule:"One place",says:"duplicate fold row "+JSON.stringify({name,key,other:prior.get(name),fold:fold.querySelector("summary,[data-look-tab-label]")?.innerText})})
      prior.set(name,key)
      rowNames.set(owner,prior)
    }
    for(const heading of host.querySelectorAll("summary,[data-look-tab-label]")){
      if(!visibleText(heading) || clean(heading.innerText)!=="corners") continue
      const fold=heading.closest("details,[data-look-tab]")
      const row=fold && [...fold.querySelectorAll('[data-look-key="box.corners.all"],[data-insp-control$="/box-corner-radius"]')]
        .find(e=>visibleText(e) || [...e.querySelectorAll("input,select")].some(painted))
      if(row && !/\bAll corners\b/i.test(row.innerText)) out.push({rule:"Words",says:"Corners first row needs All corners "+row.innerText})
    }
    for(const input of host.querySelectorAll("input[type=number]")){
      if(!painted(input))continue
      const style=css(input),text=input.value || input.placeholder
      if(style.fontWeight!=="700" || style.borderRadius!=="5px" || input.getBoundingClientRect().width>80 ||
          text && !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text) || input.scrollWidth>input.clientWidth+1)
        out.push({rule:"Look",says:"compact number "+JSON.stringify({text,width:style.width,radius:style.borderRadius,weight:style.fontWeight,key:input.closest(setting)?.dataset.inspControl})})
    }
    for(const chip of host.querySelectorAll("[data-l1-box-chips],[data-l1-chip],[data-l1-chip] *")){
      if(painted(chip) && chip.textContent.trim() && css(chip).fontSize!=="11.5px")out.push({rule:"Look",says:"value type "+css(chip).fontSize})
    }
    for(const input of host.querySelectorAll('input[type=number],input[inputmode=decimal],input[inputmode=numeric],[data-look-control=number] input')){
      if(!painted(input)) continue
      const next=input.nextSibling
      const unit=(next?.nodeType===3 && next.data.trim() || input.nextElementSibling?.innerText || "").trim()
      const group=input.closest("[data-timing-wait],[data-look-control=number]")
      if(!/^(?:px|s|sec|seconds?|ms|%|em|rem|vh|vw|mins?|minutes?|°|x|×)$/i.test(unit) &&
        !group?.innerText.match(/(?:^|\s)(?:px|s|ms|%|em|rem|vh|vw|°|×)\s*$/i)) continue
      const style=css(input)
      if(style.fontWeight!=="700") out.push({rule:"Look",says:"unit number at "+style.fontWeight+" "+JSON.stringify({unit,key:input.closest("[data-look-key]")?.dataset.lookKey,name:input.ariaLabel})})
    }
    const textCanvas=doc.createElement("canvas").getContext("2d")
    const boxFields=[...host.querySelectorAll('textarea,[contenteditable=true],input:is(:not([type]),[type=text],[type=email],[type=search],[type=url],[type=tel])')].filter(painted)
    for(const box of boxFields) {
      if(box.matches(":focus-within")) continue
      // Operators can pan their own single-line values, including image URLs.
      // A placeholder, a fixed list and a colour must still fit.
      const typed=box.value || (box.isContentEditable && box.innerText)
      if(typed && !box.readOnly && !box.disabled && !box.closest("[data-insp-entry=part-create-account]") && (box.tagName==="INPUT" || /^data:image\//i.test(typed)) &&
          !box.closest("[data-studio-colour],[data-look-control=colour]")) continue
      const text:string=box.value || box.placeholder || box.innerText || ""
      if(!text) continue
      const style=css(box), letters=box.placeholder && !box.value ? doc.defaultView.getComputedStyle(box,"::placeholder") : style
      const available=box.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-parseFloat(style.textIndent || "0")
      textCanvas.font=letters.fontWeight+" "+letters.fontSize+" "+letters.fontFamily
      textCanvas.letterSpacing=letters.letterSpacing==="normal" ? "0px" : letters.letterSpacing
      const runs=box.tagName==="INPUT" || /^(nowrap|pre)$/.test(style.whiteSpace) ? text.split("\n") :
        /anywhere|break-word/.test(style.overflowWrap) || style.wordBreak==="break-all" ? [...text] : text.split(/\s+/)
      const measured=Math.max(...runs.map(v=>textCanvas.measureText(v).width))
      if(!typed && box.placeholder && box.tagName==="TEXTAREA"){
        // A browser may omit placeholder ink from scrollHeight. Lay out the
        // hint at the actual content width outside the observed inspector.
        const hint=doc.createElement("div")
        hint.style.cssText="position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;box-sizing:content-box;padding:0;border:none;margin:0"
        for(const attr of ["fontFamily","fontSize","fontStyle","fontWeight","letterSpacing","lineHeight","wordSpacing"])
          hint.style[attr]=letters[attr]
        for(const attr of ["whiteSpace","overflowWrap","wordBreak","textTransform"])hint.style[attr]=style[attr]
        hint.style.width=available+"px"
        hint.textContent=box.placeholder
        doc.body.append(hint)
        const need=hint.getBoundingClientRect().height,room=box.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)
        hint.remove()
        if(need>room+1)out.push({rule:"Phone and computer",says:"clipped empty hint "+JSON.stringify({text,need,room})})
      }
      if(box.scrollWidth>box.clientWidth+1 || measured>available+1 || box.scrollLeft>1 ||
          box.tagName!=="INPUT" && box.scrollTop>1)
        out.push({rule:"Phone and computer",says:"cut or scrolled text "+JSON.stringify({text,available,measured,
          left:box.scrollLeft,top:box.scrollTop,width:box.clientWidth,total:box.scrollWidth})})
    }
    const buttons=[...host.querySelectorAll("button,[role=button]")].filter(painted)
    const actions=buttons.filter(b=>!b.closest(".lg-choice-emoji-palette,.builder-pop,.menu,[role=menuitem],[data-insp-form=joined],[data-studio-colour],[data-look-control=colour],[role=tablist],[role=menu],[role=radiogroup]") &&
      !b.matches("[role=tab],[role=switch],[role=radio],[data-insp-tab-btn],[data-insp-option],[data-look-tab-toggle],[aria-expanded]") &&
      !(b.matches("[aria-pressed]") && b.parentElement.querySelectorAll(":scope>button[aria-pressed]").length>1))
      .map(b=>({b,r:b.getBoundingClientRect()})).sort((a,b)=>a.r.top-b.r.top)
    for(const b of host.querySelectorAll("button,[role=button],a,[role=radio],label:has(input[type=radio])")){
      if(!painted(b) || !b.innerText.trim() || b.closest(menu))continue
      for(const t of [b,...b.querySelectorAll("span,b,strong")]){
        if(!painted(t) || ![...t.childNodes].some(n=>n.nodeType===3 && n.data.trim()))continue
        let bg=t
        while(bg && css(bg).backgroundColor==="rgba(0, 0, 0, 0)")bg=bg.parentElement
        const dark=(ink:string)=>/^rgb\(/.test(ink) && ink.match(/\d+/g)!.every(n=>Number(n)<120)
        if(bg && dark(css(bg).backgroundColor) && dark(css(t).color))
          out.push({rule:"Look",says:"dark button text on dark background "+t.innerText})
      }
    }
    const savedButtons=buttons.filter(b=>/^(Apply a saved look|Save this look)$/i.test(b.innerText.trim()))
      .map(b=>({b,r:b.getBoundingClientRect()}))
    if(savedButtons.length){
      for(const {b} of savedButtons){
        const style=css(b)
        if(style.backgroundColor!=="rgb(255, 255, 255)" || style.fontWeight!=="600" ||
            [style.paddingTop,style.paddingRight,style.paddingBottom,style.paddingLeft].join()!=="5px,12px,5px,12px")
          out.push({rule:"Look",says:"saved look button "+[b.innerText,style.backgroundColor,style.fontWeight,style.padding].join(" ")})
      }
      const [apply,save]=savedButtons.sort((a,b)=>a.r.left-b.r.left)
      if(savedButtons.length!==2 || !apply || !save || Math.abs(apply.r.y-save.r.y)>1 || !clear(save.r.left-apply.r.right))
        out.push({rule:"Look",says:"saved look buttons need one row 3–16px apart "+JSON.stringify(savedButtons.map(({r})=>r))})
    }
    for(const [i,{b,r}] of actions.entries()){
      for(let j=i+1;j<actions.length;j++){
        const next=actions[j]!, q=next.r
        if(q.top>=r.bottom+4) break
        if(q.top<r.bottom && b.parentElement===next.b.parentElement && (b.nextElementSibling===next.b || next.b.nextElementSibling===b) &&
          Math.abs(q.top-r.top)<1 && !b.matches("[data-look-desktop],[data-look-reset]") && !next.b.matches("[data-look-desktop],[data-look-reset]"))
          gapFault("side buttons",b,next.b,Math.max(q.left-r.right,r.left-q.right))
        if(b.contains(next.b) || next.b.contains(b)) continue
        const dx=Math.max(q.left-r.right,r.left-q.right),dy=q.top-r.bottom
        const gap=Math.hypot(Math.max(0,dx),Math.max(0,dy))
        if(gap<3)
          out.push({rule:"Look",says:"button gap "+JSON.stringify({gap,first:b.innerText,second:next.b.innerText})})
      }
    }
    for(const item of host.querySelectorAll('[data-insp-entry=part-loading-steps] [data-insp-control*="/steps-one-"] li,[data-insp-entry=part-loading-steps] [data-insp-control*="/changing-messages-"] li,[data-insp-entry=part-highlight] [data-insp-list] li')){
      if(!painted(item)) continue
      const boxes=[...item.querySelectorAll("input:not([type=hidden]),textarea,select")].filter(painted)
      const controls=buttons.filter(b=>item.contains(b) && /^(↑|↓|Remove)$/.test(b.innerText.trim()))
      if(!boxes.length) continue
      const edges=controls.map(b=>b.getBoundingClientRect())
      const messageTools=buttons.filter(b=>item.contains(b) && /^(?:\{\+\}|Format)$/.test(b.innerText.trim()))
      // A grey preview may occupy a full row between the tools and
      // reorder buttons. Check both gaps rather than spanning its text.
      const last=[...boxes,...messageTools].sort((a,b)=>b.getBoundingClientRect().bottom-a.getBoundingClientRect().bottom)[0]
      const bottom=last.getBoundingClientRect().bottom
      for(const action of controls)vertical("step actions",last,action,true)
      if(controls.map(b=>b.innerText.trim()).join()!=="↑,↓,Remove" || edges.some((r,i)=>
        i && (!clear(r.left-edges[i-1].right) || Math.abs(r.top-edges[0].top)>1)))
        out.push({rule:"Look",says:"step actions need one row 3–16px below, 3–16px apart "+JSON.stringify({bottom,edges})})
    }
    const inserts=(e:any)=>e.matches("[data-l1-value-button]") || /\{\s*\+\s*\}|insert (?:a )?value\b/i.test([e.innerText,e.title,e.ariaLabel].join(" "))
    const tools=buttons.filter(e=>inserts(e) || /^Format\b/.test(e.innerText.trim()))
    const paired=new Map<any,any[]>()
    for(const entry of host.querySelectorAll('[data-insp-entry]:is([data-insp-entry=part-number],[data-insp-entry=part-date],[data-insp-entry=part-timer],[data-insp-entry=part-headline],[data-insp-entry=part-subheadline],[data-insp-entry=part-text],[data-insp-entry=part-highlight],[data-insp-entry=part-legal],[data-insp-entry=part-table],[data-insp-entry=part-beforeafter],[data-insp-entry=part-answer-toast])')){
      for(const el of entry.querySelectorAll("button,select,label,summary,.form-label")){
        if(painted(el) && /^Format of a value\b/i.test((el.selectedOptions?.[0]?.label || el.innerText).trim()))
          out.push({rule:"Controls",says:"second Format of a value tool on "+entry.dataset.inspEntry})
      }
    }
    const rect=(e:any)=>e.getBoundingClientRect()
    const toolFields=[...boxFields,...[...host.querySelectorAll('[data-insp-control="part-highlight/content/the-number"] input[type=number]')].filter(painted)]
    for(const tool of tools) {
      const r=rect(tool), middle=(r.top+r.bottom)/2
      const sameLine=(e:any)=>rect(e).top<middle && rect(e).bottom>middle
      let parent=tool.parentElement, box
      const ownRow=tool.closest('[data-insp-entry=part-highlight] [data-insp-control]')
      // Highlight keeps the pair in a sibling slot of the number. The
      // preceding Label has its own tools and cannot own this pair.
      const number=ownRow?.dataset.inspControl==="part-highlight/content/or-a-value" &&
        ownRow.closest("[data-insp-entry]").querySelector('[data-insp-control="part-highlight/content/the-number"]')
      const local=ownRow ? toolFields.filter(e=>(number || ownRow).contains(e)) : toolFields
      const cell=tool.closest("td,[data-message-label]") || tool.closest("tr")
      if(cell){
        const fields=local.filter(e=>cell.contains(e))
        if(fields.length===1)box=fields[0]
      }
      const target=tool.dataset.dynVarTarget || tool.l1Owner?.dataset.dynVarTarget || tool.previousElementSibling?.dataset.dynVarTarget
      if(target){
        const owners=local.filter(e=>e.id===target)
        if(owners.length===1) box=owners[0]
      }
      while(!box && parent && host.contains(parent)) {
        const fields=local.filter(e=>parent.contains(e))
        box=fields.filter(e=>sameLine(e) && rect(e).left<r.left)
          .sort((a,b)=>rect(b).right-rect(a).right)[0] ?? fields.filter(e=>rect(e).bottom<=middle).at(-1)
        if(box) break
        parent=parent.parentElement
      }
      if(!box){
        if(ownRow) out.push({rule:"Controls",says:"Highlight tool missing own box "+ownRow.dataset.inspControl})
        if(target && tool.closest("[data-insp-entry=part-rating]")) out.push({rule:"Look",says:"Rating tools above their box"})
        continue
      }
      if(!paired.has(box)) paired.set(box,[])
      paired.get(box)!.push(tool)
      const field=rect(box), below=!sameLine(box)
      const peer=tools.filter(e=>parent.contains(e) && e!==tool && sameLine(e) && rect(e).left<r.left)
        .sort((a,b)=>rect(b).right-rect(a).right)[0]
      const gap=r.top-field.bottom
      const apart=peer && (below || rect(peer).left>=field.right-1) ? r.left-rect(peer).right : below ? 4 : r.left-field.right
      if(below)vertical("text tools",box,tool)
      if(!below || gap<3 || !clear(apart))
        out.push({rule:"Look",says:"text tools need 3–16px below and 3–16px apart "+JSON.stringify({tool:tool.innerText,below,gap,apart})})
    }
    for(const box of toolFields){
      const answer=box.matches('[data-choice-field="label"]') && box.closest('[data-insp-entry=part-answers-table] [data-choice-row]')
      const closed=answer && [...answer.querySelectorAll("details:not([open])>summary,button[aria-expanded=false]")]
        .some(el=>painted(el) && /^More$/i.test(el.innerText.trim()))
      const key=box.closest("[data-insp-control]")?.dataset.inspControl || ""
      const needsTools=/^part-(?:highlight\/content\/the-number|number\/content\/live-line-under-the-answer\/(?:line|title)|date\/content\/live-line-under-the-date\/line|timer\/content\/(?:words-before|words-under-the-digits))$/.test(key)
      if(!closed && (box.hasAttribute("data-dyn-spans") || needsTools) && !box.disabled && !box.readOnly && !paired.has(box))
        out.push({rule:"Controls",says:"need one {+} and Format for "+(box.ariaLabel || box.id)+" saw neither"})
    }
    for(const [box,pair] of paired){
      if(!pair.some(e=>e.matches("[data-l1-value-button],[data-l1-format-button],[data-dyn-var-target]"))) continue
      if(pair.length!==2 || !inserts(pair[0]) || pair[1].innerText.trim()!=="Format")
        out.push({rule:"Controls",says:"need one {+} and Format for "+(box.ariaLabel || box.id)+" saw "+JSON.stringify(pair.map(e=>e.innerText))})
      else {
        const a=rect(pair[0]),b=rect(pair[1])
        if(!clear(b.left-a.right) || Math.abs(a.top-b.top)>.5)
          out.push({rule:"Look",says:"text tools need 3–16px on one line "+JSON.stringify({left:a.right,right:b.left,top:[a.top,b.top]})})
      }
    }
    for(const el of host.querySelectorAll("label,.form-label,span,legend,[data-design=label]")) {
      if(el.innerText.trim()!=="Activity" || !visibleText(el)) continue
      range.selectNodeContents(el)
      const r=range.getBoundingClientRect()
      if(!r.width) continue
      const bars=buttons.filter(b=>b.matches("[aria-pressed],[role=radio],[data-insp-option]") && rect(b).top<r.top)
      const bar=bars.at(-1)?.parentElement
      if(bar)gapFault("Activity",bar,el,rect(el).top-rect(bar).bottom,9)
    }
    for (const box of boxFields) {
      if (box.matches(":focus-within")) continue
      const text:string = box.value || box.placeholder || box.innerText || ""
      if (!text) continue
      const s = css(box), single = box.tagName==="INPUT"
      const size = box.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom)
      const long = !!box.closest(messages) && text.length>30
      const overflow = box.scrollHeight > box.clientHeight+1
      // Single-line inputs centre their text. Multiline fields clip at the content edge.
      let line = single ? parseFloat(s.fontSize) : parseFloat(s.lineHeight)
      if (!Number.isFinite(line)) {
        const sample = doc.createElement("div")
        sample.style.cssText = "position:fixed;visibility:hidden;padding:0;border:0;white-space:pre;font:"+s.font
        sample.textContent = "Ag\nAg"
        doc.body.append(sample)
        line = sample.getBoundingClientRect().height/2
        sample.remove()
      }
      const rows = size/line, full = Math.floor((size+1)/line)
      const bottom = size+box.scrollTop
      const partial = overflow && !single && Math.abs(bottom - Math.round(bottom/line)*line)>1
      const badMessage = !!box.closest(messages) && (long && single || overflow || box.scrollTop>0 ||
        !single && text.split("\n").length*line>size+1)
      if (full<1 || partial || badMessage) {
        const name = box.ariaLabel || box.closest("[data-insp-control]")?.dataset.inspControl || box.id
        out.push({rule:"Phone and computer",says:(badMessage ? "message must grow to fit all lines" : "cut text line")+
          " "+JSON.stringify({name,text,size,line,rows,scrollTop:box.scrollTop,scrollHeight:box.scrollHeight,clientHeight:box.clientHeight,overflow:s.overflowY})})
      }
    }
    return out
}
// The same ascenders and descenders repeat five times. Measure actual ink
// inside the border so a white mask cannot pass by reporting a tall box.
async function fallbackMessages(width:Width,part:string){
  const p=await studio(width,placeOf(scene(part)),scene(part))
  try{
    const fallback=()=>{
      const w=globalThis as any, real=w.CSS.supports.bind(w.CSS), Native=w.MutationObserver
      w.CSS.supports=(...args:any[])=>/field-sizing/i.test(args[0]) ? false : real(...args)
      // A callback which rewrites its own observed styles can starve every
      // animation frame (even the timeout). Stop and report that observer.
      w.MutationObserver=class extends Native{
        constructor(run:any){
          let calls=0
          super((records:any[],observer:any)=>{
            if(records.some(r=>r.attributeName==="style" && r.target.matches("textarea,input,[contenteditable=true]"))){
              if(!calls)w.requestAnimationFrame(()=>{calls=0})
              if(++calls>40){ observer.disconnect();w.messageLoop=calls;return }
            }
            run.call(observer,records,observer)
          })
        }
      }
    }
    await p.addInitScript("(()=>{const __name=f=>f;("+fallback.toString()+")()})()")
    await load(p)
    await p.addStyleTag({content:"textarea{field-sizing:fixed!important}"})
    await selectPart(p,part,"Content")
    await unfoldAll(p)
    const field=messageBox(p)
    const message=Array(5).fill("Message glyphs").join("\n")
    await field.fill(message)
    await field.press("Tab")
    await idlePaint(p)
    const measure=async()=>{
      const state=await field.evaluate(async(e:any)=>{
        const w=e.ownerDocument.defaultView
        let writes=0
        const probe=e.ownerDocument.createElement("div")
        let previous=e.style.height
        const observer=new w.MutationObserver((records:any[])=>{
          for(const record of records){
            probe.style.cssText=record.oldValue || ""
            if(probe.style.height!==previous)writes++
            previous=probe.style.height
          }
          if(e.style.height!==previous)writes++
          previous=e.style.height
        })
        observer.observe(e,{attributes:true,attributeFilter:["style"],attributeOldValue:true})
        // Re-run the sizing code without changing the required height.
        e.dispatchEvent(new w.Event("input",{bubbles:true}))
        await new Promise(ok=>w.requestAnimationFrame(()=>w.requestAnimationFrame(ok)))
        observer.disconnect()
        return {loop:w.messageLoop,writes,value:e.value,connected:e.isConnected}
      })
      check(!state.loop && state.connected && !state.writes,"Controls repeated message height writes",state)
      same(state.value,message,"fallback message")
      const metrics=await field.evaluate(messageMetrics)
      check(!metrics.overflow && metrics.lines>=4.95,"Controls fallback message clipped",metrics)
    }
    await proveFault(p,"Controls","rewrite unchanged "+part+" height","repeated message height writes",field,e=>{
      const repeat=()=>{const h=e.style.height;e.style.height="auto";e.style.height=h || e.offsetHeight+"px"}
      e.addEventListener("input",repeat)
      return ()=>e.removeEventListener("input",repeat)
    },measure)
    await field.fill("Short")
    await field.press("Tab")
    await idlePaint(p)
    same(await field.inputValue(),"Short","fallback accepts next edit")
    noSaves(p)
  } finally {await p.context().close()}
}

async function paintedLines(field:Locator){
  const png=(await field.screenshot({animations:"disabled",scale:"css"})).toString("base64")
  const result=await field.evaluate(async(e:any,bytes:string)=>{
    const doc=e.ownerDocument, win=doc.defaultView
    const bitmap=await win.createImageBitmap(new win.Blob([Uint8Array.from(win.atob(bytes) as string,c=>c.charCodeAt(0))],{type:"image/png"}))
    const c=doc.createElement("canvas")
    c.width=bitmap.width;c.height=bitmap.height
    const g=c.getContext("2d")
    g.drawImage(bitmap,0,0);bitmap.close()
    const px=g.getImageData(0,0,c.width,c.height).data
    const bands:number[]=[],ink:number[]=[]
    let active=false
    for(let y=3;y<c.height-3;y++){
      let count=0
      for(let x=6;x<c.width-6;x++){
        const i=4*(y*c.width+x)
        if(px[i]+px[i+1]+px[i+2]<530 && px[i+3]>128) count++
      }
      if(count>=2){
        if(!active){bands.push(0);ink.push(0)}
        bands[bands.length-1]!++
        ink[ink.length-1]!+=count
      }
      active=count>=2
    }
    return {bands,ink,width:c.width,height:c.height}
  },png)
  const {bands,ink}=result
  check(bands.length===5 && Math.min(...bands)>=Math.max(...bands)-1 && Math.min(...ink)>=.85*Math.max(...ink),
    "Phone and computer five whole painted lines",result)
}
function messageMetrics(e:any){
  const s=e.ownerDocument.defaultView.getComputedStyle(e), top=e.scrollTop
  e.scrollTop=e.scrollHeight
  const end=e.scrollTop
  e.scrollTop=top
  const height=e.getBoundingClientRect().height
  const size=height-parseFloat(s.borderTopWidth)-parseFloat(s.borderBottomWidth)-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom)
  const line=parseFloat(s.lineHeight) || parseFloat(s.fontSize)*1.2
  return {top,end,height,lines:size/line,line,overflow:e.scrollHeight>e.clientHeight+1,focused:e.matches(":focus-within")}
}
async function toastLabels(p:Studio,answers:string[]){
  const labels=visible(area(p),'.l2-message-row label,.l2-message-row .form-label,[data-l2="after-messages"] label')
  const measure=async()=>{
    const shown=await labels.evaluateAll((els:any[])=>els.map(e=>({
      words:e.innerText.trim(),title:e.title || e.querySelector("[title]")?.title || ""
    })))
    for(const answer of answers){
      const words="Message: "+answer.slice(0,24)+(answer.length>24 ? "…" : "")
      const rows=shown.filter(row=>row.words===words)
      check(rows.length===1 && (answer.length<=24 || [answer,"Message: "+answer].includes(rows[0]!.title)),
        "Words answer toast "+words,shown)
    }
  }
  await proveFault(p,"Words","replace answer caption with Message for","Words answer toast",labels.first(),e=>{
    const nodes=[...e.childNodes]
    e.textContent="Message for 1 m"
    return ()=>e.replaceChildren(...nodes)
  },measure)
}
async function localLabel(p:Studio){
  const row=visible(area(p),"[data-choice-row]").first()
  const field=row.locator('[data-choice-field="label"]')
  const error=row.getByText(exact("Enter a label.")).filter({visible:true})
  await field.fill("")
  await field.press("Tab");await idlePaint(p)
  await design.picture(p,"panel-answers-refused")
  const measure=async()=>{
    const r=await field.boundingBox(), errors=await error.evaluateAll((els:any[])=>els.map(e=>e.getBoundingClientRect().toJSON()))
    check(r && errors.length===1 && errors[0].top>=r.y+r.height-1 && errors[0].left<r.x+r.width &&
      errors[0].right>r.x && !/\b(?:q_|prompt\d+|answer\d+|option_)\w*/i.test(await row.innerText()),
      "Words correction below Label",{r,errors,text:await row.innerText()})
    same(await area(p).getByText(exact("Enter a label.")).filter({visible:true}).count(),1,"only bad row has correction")
  }
  await proveFault(p,"Words","hide the local Label correction","correction below Label",error,hideProbe,measure)
  await field.fill("Morning")
  await idlePaint(p)
  same(await error.count(),0,"Label correction stays while typing")
  noSaves(p)
}
async function answerPictures(p:Studio){
  await unfoldAll(p)
  const part=area(p)
  const group=visible(part,'[data-insp-control$="/picture-or-icon"]').first()
  const tools=visible(part,'button').filter({hasText:/^(Choose emoji|Choose icon|Upload|Library|AI image)$/i})
  const checkTools=async(want:string[])=>{
    const got=await tools.evaluateAll((els:any[])=>els.map(el=>{
      const r=el.getBoundingClientRect(),row=el.parentElement
      return {name:el.innerText.trim(),top:r.top,bottom:r.bottom,width:r.width,room:row.clientWidth,
        inside:r.right<=el.closest(".studio-cell-inspector").getBoundingClientRect().right+.5}
    }))
    same(got.map(el=>el.name),want,"Controls answer picture tools")
    const need=got.reduce((sum,b)=>sum+b.width,6)
    check(got.every((el,i)=>el.inside && (Math.abs(el.top-got[0]!.top)<1 ||
      i===2 && need>el.room && el.top-Math.max(got[0]!.bottom,got[1]!.bottom)>=3 && el.top-Math.max(got[0]!.bottom,got[1]!.bottom)<=16)),
      "Controls picture tools fit or wrap AI image",got)
  }
  for(const [kind,expected] of [["None",[]],["Emoji",["Choose emoji"]],["Icon",["Choose icon"]],["Picture",["Upload","Library","AI image"]]] as const){
    const menu=visible(group,"select").filter({has:p.locator("option").filter({hasText:exact(kind)})})
    if(await menu.count()) await menu.selectOption({label:kind})
    else await button(group,kind).click()
    await idlePaint(p)
    if(kind==="Picture") await proveFault(p,"Controls","remove Library from Picture","answer picture tools",tools.nth(1),hideProbe,()=>checkTools([...expected]))
    else await checkTools([...expected])
  }
  noSaves(p)
}
async function tableAppearance(p:Studio){
  const table=visible(area(p),"table:has([data-account-input])").first()
  const heads=visible(table,"thead th")
  same(await heads.count(),3,"Fields table headings")
  const measure=async()=>same((await panelText(p,panel)).filter(f=>/^table (heading|card) /.test(f.says)),[],"Look")
  await proveFault(p,"Look","restore old Fields heading colour","table heading",heads.first(),e=>{
    const old=e.style.cssText
    e.style.setProperty("color","#6b7486","important")
    return ()=>{e.style.cssText=old}
  },measure)
  await proveFault(p,"Look","frame the Fields table","table card",table.locator(".."),e=>{
    const old=e.style.cssText
    e.style.setProperty("display","block","important")
    e.style.setProperty("border","1px solid #e4e8ef","important")
    return ()=>{e.style.cssText=old}
  },measure)
  await measure()
}

async function passwordMinimum(width:Width){
  const place=await makeLive(false)
  const content=structuredClone(sample.screens.find(x=>x.entry==="part-create-account")!.section.content_json as Obj)
  const minimums=(tree:Obj)=>["password","password_again"].map(key=>
    tree.components.find((n:Obj)=>n.internal_field===key).props.dyn.hidden_typing)
  const [password,confirm]=minimums(content)
  password.min_length=8
  confirm.min_length=10
  s.db.prepare("UPDATE leadgen_sections SET content_json=?,headline_text='Sample headline' WHERE public_id=?")
    .run(JSON.stringify(content),place.sec)
  const p=await windowFor(width,place,"live")
  await selectPart(p,"Create account","Content")
  await unfoldAll(p)
  const row=visible(area(p),'[data-insp-control$="/shortest-password"]').first()
  const box=visible(row,"input:not([type=hidden])").first(),save=p.locator("#lg-section-save")
  const alert=visible(row,"[role=alert]").filter({hasText:exact("1 to 64.")})
  const lengths=(tree:Obj)=>minimums(tree).map(x=>x.min_length)
  same([await box.inputValue(),...lengths(stored(p).content)],["8",8,10],"stored password limits")
  // Give Save a separate valid change. A disabled, unchanged form cannot prove refusal.
  await p.locator("#lg-section-name").fill("Morning password "+serial)
  await box.click()
  await p.evaluate(()=>{
    const w=globalThis as any
    w.t115Native=[]
    for(const proto of [w.HTMLInputElement.prototype,w.HTMLFormElement.prototype]){
      const report=proto.reportValidity
      proto.reportValidity=function(){w.t115Native.push("reportValidity");return report.call(this)}
    }
    w.document.addEventListener("invalid",(e:any)=>{
      if(e.target.closest('[data-insp-control$="/shortest-password"]'))w.t115Native.push(e.target.validationMessage)
    },true)
  })
  const hint=await box.evaluate((e:any)=>{
    const doc=e.ownerDocument, r=e.getBoundingClientRect()
    const walker=doc.createTreeWalker(e.closest("[data-insp-control]"),4),range=doc.createRange()
    for(let n;(n=walker.nextNode());)if(n.data.trim()==="1–64"){
      range.selectNodeContents(n)
      const q=range.getBoundingClientRect(),s=doc.defaultView.getComputedStyle(n.parentElement)
      if(q.width && q.left>=r.right && q.top<r.bottom && q.bottom>r.top && s.visibility==="visible")return s.color
    }
    return ""
  })
  check(["rgb(107, 116, 134)","rgb(138, 147, 163)"].includes(hint),"Look grey 1–64 beside Shortest password",hint)
  const refusal=async(value:string)=>{
    same(await alert.count(),1,"Controls one 1 to 64. refusal for "+value)
    const r=await box.boundingBox(),a=await alert.boundingBox()
    check(r && a && Math.abs(a.x-r.x)<=1 && Math.abs(a.y-r.y-r.height-4)<=1,"Look password refusal under box",{r,a})
    const style=await alert.evaluate((e:any)=>{
      const s=e.ownerDocument.defaultView.getComputedStyle(e)
      return [s.color,s.fontSize,s.fontWeight,Math.round(parseFloat(s.lineHeight)/parseFloat(s.fontSize)*100),s.backgroundColor]
    })
    same(style,["rgb(192, 57, 43)","11.5px","600",145,"rgba(0, 0, 0, 0)"],"Look password refusal")
    same(await box.evaluate((e:any)=>[e.value,e.validationMessage,e.ownerDocument.defaultView.t115Native]),
      [value,"",[]],"Controls no native password validation")
    same(lengths((await draftSection(p)).content),[8,10],"Controls invalid password leaves both draft lengths alone")
  }
  for(const value of ["65","","0","1.5","12"]){
    await box.press("ControlOrMeta+a")
    if(!value)await box.press("Backspace")
    for(const digit of value){
      await p.keyboard.press(digit)
      if(value==="65" && digit==="6"){
        await idlePaint(p)
        same(await box.inputValue(),"6","first digit of 65")
      }
    }
    await idlePaint(p)
    if(value==="12")break
    await refusal(value)
    await save.click()
    await idlePaint(p)
    await refusal(value)
    same(await box.evaluate((e:any)=>e===e.ownerDocument.activeElement),true,"Controls Save returns to Shortest password")
    same(await visible(p,allBtn).count(),0,"Controls invalid password opened confirmation")
    noSaves(p)
    same(lengths(stored(p).content),[8,10],"Controls invalid password persisted")
  }
  // The number is still in the box: a finished edit or Save takes it over. Save below comes without leaving the box.
  same([await alert.count(),await box.inputValue()],[0,"12"],"Controls valid password clears refusal")
  await saveReload(p)
  same(lengths(stored(p).content),[12,10],"Controls stored Shortest password")
}

async function accountLabels(p:Studio){
  const heading=visible(area(p),"th,[role=columnheader]").filter({hasText:exact("Label")}).first()
  const column=await heading.count() ? await heading.evaluate((e:any)=>[...e.parentElement.children].indexOf(e)+1) : 0
  const fields=column ? visible(heading.locator("xpath=ancestor::table[1]"),"tr > :nth-child("+column+") :is(input:not([type=hidden]),textarea)") :
    visible(area(p),'input[data-account-path*="label" i],input[aria-label*="label" i]')
  same(await fields.count(),4,"four account Label boxes "+await seen(area(p)))
  for(const field of await fields.all()){
    await field.fill("Morning")
    await field.press("Tab")
  }
  await idlePaint(p)
  const measure=async()=>{
    const boxes=await fields.evaluateAll((els:any[])=>els.map(e=>({value:e.value,left:e.scrollLeft,width:e.clientWidth,total:e.scrollWidth})))
    check(boxes.length && boxes.every(b=>b.value==="Morning" && !b.left && b.total<=b.width+1),"Phone and computer Morning cut",boxes)
    same((await panelText(p,panel)).filter(f=>f.says.includes("Morning")),[],"Phone and computer Morning cut")
  }
  await proveFault(p,"Phone and computer","cut Morning in account label","Morning cut",fields.first(),e=>{
    const css=e.style.cssText
    e.style.cssText+=";min-width:0!important;max-width:24px!important;width:24px!important"
    return ()=>{e.style.cssText=css}
  },measure)
  await design.picture(p,"panel-account-labels")
  noSaves(p)
}
async function paletteNames(p:Studio,screen:Screen){
  const boxes=visible(area(p),colourSelector).filter({hasNot:p.locator(colourSelector)})
  const measure=async()=>{
    const values=await boxes.evaluateAll((els:any[])=>els.map(box=>{
      const name=box.closest("tr")?.querySelector("th,[scope=row],td:first-child")?.innerText.trim()
      const g=box.ownerDocument.defaultView
      const painted=(e:any)=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
        e.getBoundingClientRect().width>1 && !/rgba\([^)]*, 0\)/.test(g.getComputedStyle(e).color)
      const fields=[...box.querySelectorAll("input:not([type=color],[type=hidden]),span,b,output,div,select")].filter(painted)
      const control=fields.find(e=>e.tagName==="INPUT" && (e.value || e.placeholder)) ||
        fields.find(e=>!e.children.length && /[a-z]/i.test(e.innerText)) || fields.find(e=>e.tagName==="SELECT")
      const value=control?.selectedOptions?.[0]?.label || control?.value || control?.placeholder || control?.innerText.trim()
      return {name,value,cut:!control || control.scrollWidth>control.clientWidth+1}
    }))
    const names=screen==="panel-section-all" ? roleNames : ["Brand","Card","Text"]
    for(const name of names){
      const row=values.find(x=>x.name===name)
      check(row && !row.cut && (name==="Brand" ? /^#005cab$/i.test(row.value) : row.value==="Theme"),
        "Phone and computer palette value "+name,values)
    }
  }
  const target=boxes.and(area(p).locator("tr :is("+colourSelector+")")).last()
  await proveFault(p,"Phone and computer","hide a palette box","palette value",target,hideProbe,measure)
}
async function roleProbe(p:Studio){
  const host=area(p), options={selector:pickers}
  const initial=await host.evaluate(roleChoice,options)
  const measure=async()=>{
    const live=await host.evaluate(roleChoice,options)
    check(live.roles.length>0 && live.roles.includes("info_card") && live.roles.length===initial.roles.length,
      "One place missing Card role",live)
  }
  await proveFault(p,"One place","remove the Card role option","missing Card role",host.locator(pickers).first(),e=>{
    const option=[...e.options].find(o=>o.value==="info_card")
    option.disabled=true;return ()=>{option.disabled=false}
  },measure)
}
async function openMessages(p:Studio) {
  const groups = visible(area(p),'details:not([open]):has('+checkoutMessages+') > summary')
    .or(visible(area(p),'details:not([open]) > summary,button[aria-expanded=false]').filter({hasText:/^\s*(Messages|Texts|Buttons and labels)\b/i}))
  for (let i=0; i<20 && await groups.count(); i++) await groups.first().click()
  await messageBox(p).waitFor()
}
async function openScreen(width: Width, screen: Screen) {
  const [part, tab] = screens[screen]
  const p = screen === "panel-save" ? await live(width) : await pick(width, part, tab, true)
  if (screen==="panel-save") { await neutralCanvas(p,"Card"); await askTwice(p)
    const dialog=p.locator(regionOf(screen))
    same(await dialog.locator("[data-insp-live-text]").innerText(),"Used in 1 live funnel","question live count")
    check((await dialog.innerText()).includes("Save for every funnel?"),"question title",await dialog.innerText())
  }
  if (screen==="panel-section-all" || screen==="panel-section-colours") await showColours(p,screen==="panel-section-all")
  if (screen==="panel-checkout-texts") await openMessages(p)
  if (screen==="panel-folds") {
    await unfoldAll(p); await selectRole(p,"info_card"); await unfoldAll(p)
    for (const group of await visible(area(p),"[data-look-tab-toggle]").all()) if (await group.getAttribute("aria-expanded")==="false") await group.click()
  }
  await awaitLooks(p); await p.mouse.move(0,0)
  const root = visible(p,regionOf(screen)).first()
  await root.waitFor()
  await root.evaluate((e:any,mobile)=>{
    for (let x=e;x;x=x.parentElement) x.scrollTop=0
    if (mobile) e.scrollIntoView({block:"start"})
  },width===390)
  if (screen==="panel-checkout-texts") await messageBox(p).evaluate((e:any)=>{
    const heading = e.closest("details")?.querySelector("summary")
    ;(heading || e).scrollIntoView({block:"start"})
  })
  await idlePaint(p)
  return p
}
async function panelStates(p: Studio, screen: Screen) {
  const original = stored(p), issues:string[] = []
  const capture = async (state:string,root=panel) => {
    await design.picture(p,screen+"-"+state)
    for (const f of await panelDesign(p,root)) issues.push(state+" "+f.rule+" "+f.says)
    for (const f of await panelText(p,root)) issues.push(state+" "+f.rule+" "+f.says)
  }
  if (screen==="panel-save") {
    await visible(p,"[data-insp-save-cancel]").first().click()
    await p.locator(allBtn).first().waitFor({state:"hidden"})
    same(await visible(area(p),"[data-insp-live-notice] [data-insp-live-text]").allInnerTexts(),["Used in 1 live funnel"],"unsaved notice")
    await capture("unsaved")
  } else {
    const menu = visible(p.locator(head),".builder-menu > summary").first()
    await menu.click()
    const open = head+" .builder-menu[open] .builder-pop"
    await visible(p,open).first().waitFor()
    await capture("menu",open)
    check(await p.locator(open).first().isVisible(),"menu closed during measurement",open)
    await p.keyboard.press("Escape")
    await p.locator(open).first().waitFor({state:"hidden"})
    const colour = ["panel-section-all","panel-section-colours"].includes(screen)
    const field = screen==="panel-checkout-texts" ? messageBox(p) :
      visible(colour ? await colourBox(p,"Brand") : area(p),colour ? hexInput : editable).and(p.locator(":enabled:not([readonly]),[contenteditable=true]")).first()
    if (await field.count()) {
      const value = await field.evaluate((e:any)=>e.type==="number" ? String(Math.min(+e.max || Infinity, Math.max(+e.min, +e.value+1))) :
        /^#/.test(e.value) || /hex/i.test(e.ariaLabel) ? "#2FA66A" : "Morning")
      await field.fill("")
      await capture("empty")
      if (colour) {
        await field.fill("#12"); await p.keyboard.press("Tab")
        await hexRefusal(p)
        await capture("refused")
      }
      await field.fill(colour ? "#2FA66A" : value)
      await capture("unsaved")
    }
  }
  noSaves(p)
  same(stored(p),original,screen+" changed storage")
  same(issues,[],screen+" states")
}
async function layout(p: Page, width: Width) {
  const top = p.locator(head)
  const fields = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]",
    ".builder-menu > summary", "[data-preview-show]", "#lg-section-save"]
  const buttons = await top.evaluate((r: any, sel: string[]) => sel.map(x => {
    const el = r.querySelector(x)
    if (!el || !el.checkVisibility()) return null
    const b = el.getBoundingClientRect()
    return { name: el.getAttribute("aria-label") || el.title || el.innerText, text: el.value || el.innerText, x: b.x, right: b.right, y: b.y + b.height / 2 }
  }), fields)
  check(buttons.every((b, i) => b && b.right > b.x && b.right <= width + 1 && b.x >= 0 &&
    Math.abs(b.y - buttons[0]!.y) <= 2 && (i === 0 || b.x >= buttons[i - 1]!.right - 1)), "Layout top bar " + fields.join(", "), buttons)
  check(/back|sections/i.test(buttons[0]!.name) && buttons[1]!.text && /active/i.test(buttons[2]!.text) &&
    /checks/i.test(buttons[3]!.text) && /preview/i.test(buttons[5]!.name) && /save/i.test(buttons[6]!.text), "Layout missing top action", buttons)
  const boxes = await Promise.all([layers, work, panel].map(x => p.locator(x).first().boundingBox()))
  const [l, c, r] = boxes
  check(l && c && r && (width === 1280 ? l.width === 230 && r.width === 270 &&
    l.x + l.width <= c.x + 1 && c.x + c.width <= r.x + 1 :
    l.y + l.height <= c.y + 1 && c.y + c.height <= r.y + 1), "Layout Layers, canvas, settings", boxes)
  same(await visible(p, "[data-canvas-switch][aria-pressed=true]").evaluateAll((els: any[]) => els.map(e => e.getAttribute("data-canvas-switch"))), ["mobile"], "Layout opens on Phone")
}
const badges = ".studio-container-chip,[data-part-name],[data-canvas-label],.studio-part-name"
async function onCanvas<T>(p:Page, run:(body:Locator)=>Promise<T>):Promise<T> {
  for (let i=0;;i++) try {
    const body = p.frameLocator(frameId).locator("body")
    await visible(body,".lg-continue,.lg-el,.lg-text,.lg-btn,[data-qid]").first().waitFor()
    return await run(body)
  } catch(e) {
    if (i>=3 || !/detached|not attached|context was destroyed|navigation|no visitor content/i.test(String(e))) throw e
    await idlePaint(p)
  }
}
async function neutralCanvas(p:Studio, name:string) {
  try {
    await selectPart(p,"Section")
    await p.mouse.move(0,0)
    p.neutral.push(...await canvasFaults(p,true))
    const id = idOf(name), qid = viewEntries.has(id) ? "" : location.get(id)?.qid ?? "first_card"
    await onCanvas(p,async body=>{
      const part = visible(body,'[data-question-id="'+qid+'"],[data-lg-dyn-id="'+qid+'"]').first()
      const target = await part.count() ? part : visible(body,"h1.lg-headline,.lg-el,.lg-continue").first()
      await target.scrollIntoViewIfNeeded({timeout:1500})
      const box = await target.boundingBox({timeout:1500})
      if (!box) throw Error("no visitor content to point at "+qid)
      await p.mouse.move(box.x+box.width/2,box.y+box.height/2)
      await idlePaint(p)
    })
    p.neutral.push(...await canvasFaults(p,false))
  } catch(e) { p.neutral.push(String(e)) }
  finally { await p.mouse.move(0,0) }
}
async function canvasFaults(p: Page, neutral: boolean) {
  return onCanvas(p, body => body.evaluate((root: any, args: [string, boolean]) => {
    const [selector, idle] = args
    const visible = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0
    const bad: string[] = []
    const names = [...root.querySelectorAll(selector)].filter(visible)
    for (const name of names) {
      const tag = name.getAttribute("aria-label") || name.innerText
      if (idle) bad.push("unselected " + tag)
      // T118 checks placement of the picked part's own tag, including its fallback corner.
      if (!idle && name.matches(".studio-selected-node[data-question-id] > [data-container-chip]") &&
          name.dataset.containerChip===name.parentElement.dataset.questionId) continue
      const rect = name.getBoundingClientRect()
      const hit = (b: any) => Math.min(rect.right, b.right) - Math.max(rect.left, b.left) > 1 && Math.min(rect.bottom, b.bottom) - Math.max(rect.top, b.top) > 1
      for (const el of [...root.querySelectorAll("*")].filter(visible)) {
        if (el.closest(selector) || el.matches("script,style,option")) continue
        if (el.matches("input,select,textarea,button,a,[role=button]") && hit(el.getBoundingClientRect())) bad.push(tag + " covers " + (el.innerText || el.tagName))
        for (const n of el.childNodes) if (n.nodeType === 3 && n.data.trim()) {
          const range = el.ownerDocument.createRange()
          range.selectNodeContents(n)
          if ([...range.getClientRects()].some(hit)) bad.push(tag + " covers " + n.data.trim())
        }
      }
    }
    return bad
  }, [badges, neutral] as [string, boolean]))
}
// The question can be generated by ::before. Chromium reports its actual line
// fragments here, whereas a DOM Range only sees the ordinary text nodes.
async function saveLines(p:Page) {
  const session = await p.context().newCDPSession(p)
  try {
    const {documents,strings} = await session.send("DOMSnapshot.captureSnapshot",{computedStyles:[]})
    const {nodes,layout,textBoxes} = documents[0]!
    const lines:{left:number; top:number; text:string}[] = []
    const inQuestion = (index:number) => {
      for (let i=index; i>=0; i=nodes.parentIndex![i]!) {
        const attrs = (nodes.attributes?.[i] ?? []).map(a=>strings[a])
        if (attrs.some(a=>a?.split(" ").includes("studio-confirm"))) return true
        if (strings[nodes.nodeName![i]!] === "BUTTON" && !attrs.includes("data-insp-live-text")) return false
      }
      return false
    }
    for (const [i,at] of textBoxes.layoutIndex.entries()) {
      if (!inQuestion(layout.nodeIndex[at]!)) continue
      const text = (strings[layout.text[at]!] ?? "").slice(textBoxes.start[i],textBoxes.start[i]!+textBoxes.length[i]!).trim()
      if (!text) continue
      const rect = textBoxes.bounds[i]!, left = rect[0]!, top = rect[1]!
      const row = lines.find(line=>Math.abs(line.top-top)<4)
      if (row) { row.left = Math.min(row.left,left); row.text += " "+text }
      else lines.push({left,top,text})
    }
    return lines.sort((a,b)=>a.top-b.top)
  } finally { await session.detach() }
}
async function alignedQuestion(p:Page) {
  const lines = await saveLines(p)
  check(lines.length>=2 && lines.every(r=>Math.abs(r.left-lines[0]!.left)<=1),"Layout save question left edges",lines)
}
async function inspect(p:Studio, screen:Screen, rule:Rule, baseline:design.Finding[]) {
  const [part,tab,labels] = screens[screen], root = regionOf(screen)
  if (rule==="Layout") {
    await layout(p,p.wide)
    if (screen==="panel-save") await alignedQuestion(p)
    return
  }
  if (rule==="Canvas") return same([...p.neutral,...await canvasFaults(p,part==="Section")],[],rule)
  if (rule==="One place") {
    onePlace(await settings(p,root))
    if(root===panel) same((await panelText(p,root)).filter(f=>f.rule===rule),[],rule)
    return
  }
  if (rule==="Side panel") {
    await tabs(p,part==="Section" ? sectionTabs : partTabs,part==="Section")
    await activeTab(p,tab)
    const body = visible(area(p),"[data-insp-tab]").first()
    check(await visible(body,"input:enabled,select:enabled,textarea:enabled,button:enabled,a[href],summary").count(),"Side panel empty",await seen(body))
    return
  }
  if (rule==="Minimal") {
    if (!expanded(screen)) await fit(p,root)
    if (screen==="panel-style") return required(p,tab,idOf(part))
    if (screen==="panel-checkout-texts") check(await messageBox(p).isVisible() && await messageBox(p).isEditable(),"Minimal missing editable Checkout messages",await seen(area(p)))
    if (screen==="panel-folds") same(await visible(area(p),"details:not([open])>summary,[data-look-tab-toggle][aria-expanded=false]").allInnerTexts(),[],rule+" folds still closed")
    const words = await seen(p.locator(root))
    for (const label of labels.split("|")) check(words.toLowerCase().includes(label.toLowerCase()),"Minimal missing "+label,words)
    return
  }
  if (rule==="Controls" && root===panel) same(Object.values(await extras(p)).flat(),[],rule)
  if (root===panel && rule==="Phone and computer") same(await rings(p,root),[],rule)
  if (root===panel && (rule==="Words" || rule==="Phone and computer" || rule==="Look" || rule==="Controls"))
    same((await panelText(p,root)).filter(f=>f.rule===rule),[],rule)
  same(baseline.filter(f=>f.rule===rule),[],rule)
}
async function proveTextBreak(p:Studio,screen:Screen,rule:Rule) {
  const root = regionOf(screen)
  const question = screen==="panel-save" && rule==="Layout"
  const repeat = rule==="Words"
  const what = question ? "indent a line in the save question" : repeat ? "repeat a fold name directly below it" : "cut through a text line"
  const marker = question ? "Offset question" : repeat ? "Repeated caption" : "Clipped message"
  await p.locator(root).first().evaluate((e:any,{question,repeat,marker})=>{
    const probe = e.ownerDocument.createElement("div")
    probe.id = "t115-text-probe"
    probe.style.cssText="display:block!important;flex:none!important;grid-column:1/-1!important"
    if (question) {
      probe.style.cssText+=";position:relative!important;left:37px!important;flex-basis:100%!important;transition:none!important"
      probe.textContent = marker
    } else if (repeat) {
      probe.innerHTML='<details open style="display:block!important"><summary style="display:block!important">'+marker+
        '</summary><div data-design="label" style="display:block!important">'+marker+'</div><input></details>'
    } else {
      probe.innerHTML='<textarea aria-label="'+marker+'" style="display:block!important;box-sizing:content-box!important;padding:0!important;line-height:16px!important;min-height:0!important;height:24px!important;max-height:24px!important;overflow:auto!important">First\nSecond\nThird</textarea>'
    }
    e.prepend(probe)
  },{question,repeat,marker})
  let red = ""
  try {
    await idlePaint(p)
    if (question) {
      try { await alignedQuestion(p) } catch (e) { red=String(e) }
    } else {
      const fault = (await panelText(p,root)).find(f=>f.rule===rule && f.says.toLowerCase().includes(marker.toLowerCase()))
      if (fault) red=rule+" "+fault.says
    }
  } finally { await p.evaluate('document.getElementById("t115-text-probe")?.remove()') }
  check(red.toLowerCase().includes(marker.toLowerCase()) && red.includes(rule),rule+" missed "+what,{screen,red})
  design.noteBreak(rule,screen+" "+p.wide+" "+what,red)
}
async function proveBreak(p:Studio, screen:Screen, rule:Rule, measure:()=>Promise<void>) {
  const hideSettings = rule==="Minimal" && expanded(screen)
  const root = regionOf(screen), description = screen+" "+p.wide+" "+(hideSettings ? "hide settings in the open tab" : faults[rule])
  if (root===panel && (rule==="Words" || rule==="Phone and computer") || screen==="panel-save" && rule==="Layout")
    await proveTextBreak(p,screen,rule)
  if (screen==="panel-content" && (rule==="Phone and computer" || rule==="Look")) await breakDetails(p,screen,rule)
  const probes: Partial<Record<Rule,string>> = {
    Words:'<div>Read about how to use every possible feature on this screen before you make a choice.</div>',
    Controls:'<input type="range" style="display:block!important;width:120px!important;height:20px!important;opacity:1!important">',
    Look:'<button style="background:#ff7700!important">Wrong</button>',
    "Phone and computer":'<div style="position:absolute!important;left:2000px!important;width:90px!important">Past edge</div>'
  }
  const probe = probes[rule], remove = 'document.getElementById("t115-probe")?.remove()'
  if (probe) {
    const put = '(()=>{const e=document.createElement("div");e.id="t115-probe";e.innerHTML='+JSON.stringify(probe)+
      ';document.querySelector('+JSON.stringify(rule==="Phone and computer" ? "body" : root)+').prepend(e)})()'
    try { check(await design.breakIt(p,{root},rule,description,put,remove),rule+" missed break",description) }
    finally { await p.evaluate(remove) }
    return
  }
  let undo:()=>Promise<unknown>, marker = rule as string
  if(rule==="One place" && screen==="panel-content"){
    const key="Button/"+p.wide
    const before={[key]:addresses(await settings(p))}
    const row=visible(area(p),'[data-insp-control]').filter({has:p.locator("input:visible,textarea:visible,select:visible")}).first()
    const handle=(await row.elementHandle())!
    const old=await row.getAttribute("style")
    let red=""
    try {
      await row.evaluate((e:any)=>e.style.setProperty("display","none","important"))
      await idlePaint(p)
      compareInventory(before,{[key]:addresses(await settings(p))})
    } catch(e) {red=String(e)}
    finally {
      await handle.evaluate((e:any,s)=>s===null ? e.removeAttribute("style") : e.setAttribute("style",s),old)
    }
    check(red.includes("One place missing bindings"),"One place missed a removed setting",red)
    design.noteBreak(rule,screen+" "+p.wide+" remove a setting",red)
  }
  if (rule==="Canvas") {
    marker = "Probe covers"
    await onCanvas(p,body=>body.evaluate((el:any)=>{
      const target = [...el.querySelectorAll("button,input,a,.lg-continue,textarea")].find(e=>e.checkVisibility() && e.offsetHeight && e.offsetWidth)
      const r = target.getBoundingClientRect(), name = el.ownerDocument.createElement("div")
      name.dataset.partName = "Probe"; name.innerText = "Probe"; name.id = "t115-probe"
      name.style.cssText = "position:fixed!important;display:block!important;z-index:99999!important;left:"+r.left+"px!important;top:"+r.top+"px!important;width:"+r.width+"px!important;height:"+r.height+"px!important"
      el.append(name)
    }))
    undo = ()=>onCanvas(p,b=>b.evaluate((e:any)=>e.querySelector("#t115-probe")?.remove()))
  } else if (rule==="Layout" || rule==="Side panel" || hideSettings) {
    const el = hideSettings ? visible(area(p),"[data-insp-tab]").first() :
      rule==="Layout" ? p.locator("#lg-section-save") : editorTabs(p).last()
    const old = await el.getAttribute("style"), single = rule==="Side panel" && await editorTabs(p).count()===1
    const handle = await el.elementHandle()
    await handle!.evaluate((e:any, mode)=>{
      e.style.setProperty("transition","none","important")
      if (mode==="hide") e.style.setProperty("display","none","important")
      else {
        e.style.setProperty("position","relative","important")
        e.style.setProperty(mode,"945px","important")
      }
    },rule==="Layout" || hideSettings ? "hide" : single ? "left" : "top")
    marker = hideSettings ? "Minimal missing" : rule==="Layout" ? "null" : "Side panel tabs"
    undo = ()=>handle!.evaluate((e:any,style)=>style===null ? e.removeAttribute("style") : e.setAttribute("style",style),old)
  } else {
    marker = rule==="Minimal" ? "Minimal" : "duplicate"
    await p.locator(root).first().evaluate((e:any,space)=>{
      const node = e.ownerDocument.createElement("div"); node.id="t115-probe"
      node.style.cssText="display:block!important;flex:none!important;grid-column:1/-1!important"
      if (space) node.style.setProperty("min-height",space+"px","important")
      else node.innerHTML='<div data-setting="duplicate"><label>Copies<input></label></div>'.repeat(2)
      e.prepend(node)
    },rule==="Minimal" ? 950 : 0)
    undo = ()=>p.evaluate(remove)
  }
  let red=""
  try { await idlePaint(p); await measure() } catch(e) {red=String(e)} finally { await undo() }
  check(red.includes(marker) && red.includes(rule),rule+" missed break",{description,red})
  design.noteBreak(rule,description,red.replaceAll("\n"," "))
}

realDescribe("S924 1280px", () => {
  for (let i = 1; i <= PLAN.times; i++) it("S924 run " + i, async (ctx) => {
    // 12 s for what runs before this file is loaded.
    if (longest && Date.now() - LOADED + 12_000 + 1.3 * longest > 270_000) { say("no time left for repetition " + i); ctx.skip() }
    HOLD = PLAN.hold?.[i - 1] ?? 0; EARLY = PLAN.early?.[i - 1] ?? 0; if (HOLD || EARLY) say("CONTROL, not one of the ten: extra hold " + HOLD + ", gate opens early after " + EARLY); PLAIN = !!PLAN.plain?.includes(i)
    Object.assign(M, { t0: Date.now(), run: (process.env.S924_KIND ?? "quiet") + " " + (+(process.env.S924_FROM ?? 1) + i - 1), windows: 0, page: undefined, nodeGap: [0, 0], nodeLast: 0, sum: {} })
    let how = "green"
    try { await lateSectionSave(1280, "Answers table", true) }
    catch (e) { how = "red: " + String(e).slice(0, 300); throw e }
    finally {
      M.sum.case = Date.now() - M.t0; longest = Math.max(longest, M.sum.case); if (HOLD) M.sum.extraHold = HOLD
      await pageRows().catch(e => say("page not read: " + e))
      say("SUM " + how + " " + JSON.stringify(M.sum))
    }
  }, 280_000)
})
