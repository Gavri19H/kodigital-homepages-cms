import { afterAll, beforeAll, describe, expect, it } from "vitest"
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
const mapping = new Map(MAP_ROWS.map(row => [row.control, row]))
const widths = [1280, 390] as const
const groupCount = 8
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
      throw Error(name + " " + String(error) + " " + JSON.stringify({ words, errors: current.said, saves: stores(current) }))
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
const twiceFor=new Set(["part-headline","part-choice","part-card"])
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
      if(key==="press" && !sweepParts.slice(group*groupSize,(group+1)*groupSize).some(part=>twiceFor.has(part))) continue
      it("T115." + task + " row " + n + " " + title + " group " + (group + 1), async ({signal}) => {
        const report = await allParts(width, group, signal)
        if (report[key].size) throw Error(title + "\n" + [...report[key]].map(([s,k])=>s+" — "+[...k].join(", ")).join("\n"))
      }, 240_000)
    }
  }
  sampleCase("T115.1 row 4 Section and closed Colours","Section","Content",async p=>{
    await tabs(p,sectionTabs,true); await folded(p,"Colours",true)
  })
  caseOf("T115.1 row 5 colours and answer layout once",async()=>
    uniqueLabels(await colours(width,false),["Section colours","Answers per row","Gap between answers"]))
  caseOf("T115.1 row 6 fourteen roles",async()=>{
    const names = await colourRoles(await colours(width,true))
    same(names.sort(),[...roleNames].sort(),"14 section colours")
  })
  sampleCase("T115.2 row 3 Entrance list","Title","Animation",async p=>{
    same(await visible(await reveal(p,"Entrance"),"select,[role=combobox]").count(),1,"Entrance list")
    await choose(p,"Entrance","Pop"); same(await value(p,"Entrance"),"Pop","Entrance")
  })
  sampleCase("T115.2 row 4 Show as bar","Section","Content",async p=>{
    const row = await reveal(p,"Show as")
    same((await visible(row,options).allInnerTexts()).map(t=>t.trim()),["A screen","A pop-up"],"Show as")
  })
  for (const [row,title] of [[6,"single colour box"],[7,"invalid Brand on blur"],[8,"repeat Brand"],[9,"band Title keeps Button text on discard"]] as const)
    caseOf("T115.2 row "+row+" "+title,async()=>{
      const p = await colours(width,true)
      const colour = async (name:string, hex:string) => same((await value(p,name)).toUpperCase(),hex,name)
      if (row===7 || row===8) await enter(p,"Brand","#12")
      if (row===7) await hexRefusal(p)
      else if (row===6) for (const name of ["Brand","Text colour"]) {
        if (name!=="Brand") {
          await selectPart(p,"Title","Style")
          const box = await colourBox(p,name)
          const menu = box.locator("select")
          const brand = await menu.evaluate((e:any) => [...e.options].find(o =>
            o.dataset.inspColour==="brand_primary" || o.value==="brand_primary" || /^Brand( primary)?$/i.test(o.label))?.value)
          check(brand,"Brand option",await menu.locator("option").allTextContents())
          await menu.selectOption(brand)
          await idlePaint(p)
          await expect.poll(async()=>JSON.stringify((await extras(p)).colour),{timeout:5000,message:"Brand on Title"}).toBe("[]")
        }
        await enter(p,name,"#2FA66A"); await colour(name,"#2FA66A")
        await expect.poll(async()=>JSON.stringify((await extras(p)).colour),{timeout:5000,message:title}).toBe("[]")
      } else if (row===8) for (let i=0;i<2;i++) {
        await enter(p,"Brand","#2FA66A"); await colour("Brand","#2FA66A")
      } else {
        const before = stored(p)
        await enter(p,"Brand","#2FA66A"); await colour("Brand","#2FA66A")
        noSaves(p); await reopen(p)
        same(stored(p),before,"discard changed storage")
        await showColours(p,true); await colour("Brand","#005CAB")
        // The band inherits Button text even though the older featureColor is still stored.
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
      }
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
      same((await list.locator("option:checked").textContent())?.trim(),claim ? "Apply price, go to: Question" : label,"chosen destination")
      noSaves(p)
    })
  sampleCase("T115.2 row 2 Checkout inserts Site name at caret","Checkout","Content",async p=>{
    await unfoldAll(p)
    const row=visible(area(p),'[data-insp-control$="/legal-line-above-pay"],[data-insp-control$="/payment-terms"]').first()
    const input=visible(row,"textarea,input[type=text]").first()
    check(await input.isVisible(),"missing Payment terms",await seen(area(p)))
    await input.fill("Pay  now")
    await input.press("Home")
    for(let i=0;i<4;i++) await input.press("ArrowRight")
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
    same(await input.inputValue(),"Pay {site name} now","Payment terms insertion")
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
  caseOf("T115.2 row 2 non-preset Border reads Own",async()=>{
    const place=await makeLive(false)
    s.db.prepare("UPDATE leadgen_sections SET content_json=json_set(content_json,'$.components[2].look.info_card.\"box.border.width\"',3,'$.components[2].look.info_card.\"box.border.style\"','solid') WHERE public_id=?").run(place.sec)
    const p=await windowFor(width,place,"live")
    await cardStyle(p,2)
    const row=await reveal(p,"Border")
    const pick=await row.evaluate((e:any)=>[...e.querySelectorAll("select,[aria-pressed=true],[aria-checked=true]")].filter(x=>x.checkVisibility()).map(x=>x.selectedOptions?.[0]?.label || x.innerText))
    check(pick.includes("Own"),"Border must read Own",pick); noSaves(p)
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
    await askTwice(p); same(stored(p),before,"before approval"); await approve(p)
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
    sampleCase("T115.4 row 2 "+keyOf(part)+" whole message lines after blur",part,"Content",async p=>{
      await unfoldAll(p)
      const field = messageBox(p)
      check(await field.isVisible(),part+" missing messages",await seen(area(p)))
      const issues:design.Finding[] = []
      const wrapped = "Check your details before trying again."
      const scrolling = Array(5).fill("Review your order details.").join("\n")
      for (const message of [wrapped,scrolling]) {
        await field.fill(message)
        await field.press("ControlOrMeta+End")
        await field.press("Tab")
        await idlePaint(p)
        same(await field.inputValue(),message,part+" message after blur")
        await field.scrollIntoViewIfNeeded()
        await design.picture(p,"panel-"+keyOf(part)+"-texts-"+(message===scrolling ? "scroll" : "wrapped"))
        issues.push(...await panelText(p,panel))
        if (message===scrolling) {
          const scroll = await field.evaluate((e:any)=>{
            const old = e.scrollTop
            e.scrollTop = e.scrollHeight
            const end = e.scrollTop
            e.scrollTop = old
            return {end, height:e.clientHeight, total:e.scrollHeight, focused:e.matches(":focus-within")}
          })
          check(!scroll.focused && scroll.end>0,"Phone and computer "+part+" five lines must scroll after blur",scroll)
        }
      }
      same(issues,[],part+" messages")
    })
  }
  for (const screen of Object.keys(screens) as Screen[]) describe(screen, () => {
    let page: Studio, failure: unknown, baseline: design.Finding[]
    beforeAll(async () => {
      try {
        page = await openScreen(width, screen)
        baseline = await design.judge(page, region(regionOf(screen)))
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
      await proveBreak(page, screen, rule, measure)
      await measure()
    })
    if (screen !== "section-layers") caseOf(`Design Phone and computer ${screen} ${width} states`, async () => {
      check(page, "opening " + screen, String(failure))
      await panelStates(page, screen)
    })
  })
})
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
  plainTitle.props.dyn.text_look.look="plain"
  sample.screens.push(plain)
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
const idlePaint = (p:Page)=>p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))")
async function load(p:Studio, reload=false) {
  p.sinceReload = p.sent.length
  if (reload) await p.reload({waitUntil:"load"})
  else {
    const url=new URL(editSection(p.place.sec,p.place.quote))
    if(p.opening==="destinations") url.searchParams.set("funnel",p.place.funnel)
    await p.goto(url.href,{waitUntil:"load",timeout:15_000})
  }
  await visible(p,"[data-outline-current-section]").first().waitFor()
  await p.evaluate("document.fonts.ready.then(()=>true)"); await idlePaint(p)
}
async function studio(width: Width, place: Place, opening: string): Promise<Studio> {
  const p = Object.assign(await editor(s, width), { place, wide: width, opening, neutral: [] as string[], sinceReload: 0 })
  p.setDefaultTimeout(5_000)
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
    const qid = (p.opening==="plain_title" ? undefined : location.get(id)?.qid) ?? String(stored(p).content.components[1].question_id)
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
function noSaves(p: Studio) {
  same(stores(p).filter(x => p.sent.indexOf(x) >= p.sinceReload && !/\/validate-payload(?:\?|$)/.test(x.path)), [], "unexpected save")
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
const hexRefusal = async (p:Page) => {
  const refusal=p.getByText(/^(?:Six digits, like|Write it like) #005CAB[.]?$/i).filter({visible:true}).first()
  await refusal.waitFor()
  await refusal.evaluate((e:any)=>e.scrollIntoView({block:"center"}))
  await idlePaint(p)
  const shown=await refusal.evaluate((e:any)=>{
    const r=e.getBoundingClientRect(),doc=e.ownerDocument
    return r.top>=0 && r.bottom<=doc.defaultView.innerHeight && e.contains(doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
  })
  await design.picture(p,"panel-section-all-refused")
  check(shown,"Words colour refusal out of sight",await seen(area(p)))
  check(/^Six digits, like #005CAB[.]?$/i.test((await refusal.innerText()).trim()),"Words colour refusal",await refusal.innerText())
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
async function selectRole(p: Studio, role: string) {
  const picker = visible(area(p), pickers).first()
  if (await picker.count() && await picker.inputValue()!==role) { await picker.selectOption(role); await awaitLooks(p) }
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
    const reset = await row.getByRole("button", { name: /Reset/i }).count()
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
  const done = p.waitForEvent("load", { timeout: 15_000 })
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
  const refusal=p.getByText(exact("Not changed. Try again.")).filter({visible:true}).first()
  await refusal.waitFor()
  await refusal.scrollIntoViewIfNeeded()
  await design.picture(p,"panel-style-refused-"+mode)
  check(!(await p.locator("body").innerText()).includes("internal server message"),"Words server message leaked",await seen(area(p)))
  await oneValue(p,"Corners","17"); same(stored(p),before,"failed change persisted"); noSaves(p)
  const retry=button(area(p),/^Try again\.?$/i)
  if(await retry.count()) await retry.click()
  else {
    const input=visible(await reveal(p,"Corners"),editable).first()
    await input.selectText()
    await p.keyboard.type("17")
    await p.keyboard.press("Tab")
  }
  await refusal.waitFor({state:"hidden"})
  await awaitLooks(p); await saveReload(p)
  await cardStyle(p,1); await oneValue(p,"Corners","17")
  onlyStored(p,before,"Card 1","Corners",17)
}

async function timingTitle(width:Width,mode:"show"|"scroll"|"edit"){
  const place=await makeLive(false)
  const qid=location.get(titleEntry)!.qid
  const node:Obj={type:"QuestionHeadline",question_id:qid,bind:"section_headline",props:{dyn:{}}}
  // The old field is seconds. Only the look's delay would be in milliseconds.
  if(mode!=="scroll") node.props.dyn.motion={enter:"fade",start:"delay",delay_s:mode==="show" ? .9 : .2}
  if(mode!=="edit") node.look={headline:{"motion.in.type":"fade","motion.in.start":mode}}
  const next=go_on("next")
  next.props.dyn={motion:{enter:"fade",start:"delay",delay_s:.6}}
  s.db.prepare("UPDATE leadgen_sections SET content_json=?,headline_text='Sample headline' WHERE public_id=?")
    .run(JSON.stringify({components:[text("line","A short line"),node,next]}),place.sec)
  const p=await windowFor(width,place,"live")
  await selectPart(p,"Title","Animation")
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
    await v.waitForFunction("motionTrace.some(r=>r.armed!==null)",undefined,{timeout:5000})
    const trace=()=>v.evaluate("motionTrace") as Promise<{armed:string|null;state:string;time:number}[]>
    const armed=(await trace()).find(r=>r.armed!==null)!
    same(armed.armed,mode==="scroll" ? "scroll" : "","visitor trigger")
    if(mode==="scroll"){
      same(armed.state,"pending","scroll visitor pending")
      await v.locator("h1.lg-headline").first().scrollIntoViewIfNeeded()
    }
    await v.waitForFunction("motionTrace.some(r=>['in','done'].includes(r.state))",undefined,{timeout:5000})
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

async function timingEdit(p:Studio){
  const before=stored(p).content.components
  const inspect=async(seconds:string,changed=true)=>{
    const timing=visible(area(p),'[data-insp-tab="Timing"]').first()
    const selected=await titleTimeline(p).allInnerTexts()
    check(selected.length===1 && /Title|Sample headline/i.test(selected[0]!),"Screen timeline selection",selected)
    // The section also has a Button wait. Anchor at the selected part's
    // caption and take only its Start choice and exact Wait field.
    const title=timing.getByText(exact("Title starts")).or(timing.getByLabel(exact("Title starts"))).filter({visible:true})
    const scope=title.locator("xpath=ancestor::*[.//input and .//*[self::option or self::button or @role='radio'][contains(translate(.,'SCROLL','scroll'),'scroll')]][1]")
    const list=visible(scope,"select").filter({has:p.locator("option").filter({hasText:/scroll/i})})
    const bar=visible(scope,"[aria-pressed],[role=radio]").filter({hasText:/scroll/i})
    const labelled=visible(scope,"input").and(scope.getByLabel(/^(?:Title )?Wait$/i))
    const wait=await labelled.count() ? labelled : visible(scope.getByText(exact("Wait")).locator(".."),"input")
    check(await list.count()+await bar.count()===1 && await wait.count()===1,"Title needs its own Start and Wait",await seen(timing))
    const start=await list.count() ? (await list.locator("option:checked").textContent()) || "" :
      await visible(bar.locator(".."),'[aria-pressed=true],[aria-checked=true]').innerText()
    check((changed ? /previous|above/i : /screen|section|time|delay/i).test(start),"Title start",start)
    same(Number(await wait.inputValue()),Number(seconds),"Title Wait")
    if(!changed){
      if(await list.count()){
        const option=list.locator("option").filter({hasText:/previous|above/i})
        await list.selectOption(await option.getAttribute("value") ?? {label:await option.innerText()})
      } else await visible(bar.locator(".."),"[aria-pressed],[role=radio]").filter({hasText:/previous|above/i}).click()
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
    await Promise.race([held.wait, p.waitForTimeout(5000).then(() => { throw Error("No settings read for first Card " + JSON.stringify(p.sent)) })])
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
  date: ["question-label", "look"], email: ["question-label", "look|box-fill|corners/box-corner-radius"], phone: ["question-label", "look"],
  name: ["first-name|last-name", "look"], address: ["boxes/address-boxes-drag-to-reorder", "look"], zip: ["placeholder", "look"],
  "free-text": ["question-label", "look|box-fill|corners/box-corner-radius"], amount: ["question-label", "number-size"], car: ["answers-come-from", "answers-per-row"],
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
    const containers = [...e.querySelectorAll("div,section,fieldset,details")].filter(x=>x.checkVisibility())
    const scroll = containers.filter(x=>x.scrollHeight>x.clientHeight+1 &&
      /auto|scroll/.test(e.ownerDocument.defaultView.getComputedStyle(x).overflowY)).map(x=>[x.scrollHeight,x.clientHeight])
    return {scroll,height:Math.max(e.scrollHeight,r.height,...containers.map(x=>x.scrollHeight)),inside:e.clientHeight,bottom:r.bottom,first:first?.getBoundingClientRect().top-r.top+e.scrollTop}
}
async function fit(p:Studio,root:string) {
  checkFit(await p.locator(root).first().evaluate(readSize),p.wide)
}
function checkFit(size:ReturnType<typeof readSize>,wide:Width) {
  check(size.first<height(wide),"Minimal first setting",size)
  check(!size.scroll.length && size.height<=height(wide)+1 && size.height<=size.inside+4 && (wide===390 || size.bottom<=901),"Minimal fit",size)
}
// Independent choices must be switches even with only one currently on.
const several = ["Show %|Tick", "Hours|Minutes|Seconds", "Plans|Order summary|Payment", "Reviews|Fields"]
const extraOptions = {multi:several,boxSelector:colourSelector,textInput:hexInput}
function readExtras(root:any, {multi,boxSelector,textInput}:typeof extraOptions) {
    const css = (e:any, pseudo?:string) => e.ownerDocument.defaultView.getComputedStyle(e,pseudo)
    const visible = (e:any) => e.checkVisibility({checkOpacity:true}) && e.getBoundingClientRect().width > 1
    const all = (sel:string) => [...root.querySelectorAll(sel)].filter(visible)
    const errors = {switch:[] as unknown[], choices:[] as unknown[], colour:[] as unknown[], folds:[] as unknown[]}
    const sw = '[role=switch],input[type=checkbox]'
    for (const group of new Set(all("[data-insp-several],[data-insp-option],[aria-pressed]").map(e => e.closest("[data-insp-several]") || e.parentElement))) {
      const options = [...group.querySelectorAll("[data-insp-option],[aria-pressed],"+sw)].filter(visible)
      const names = options.map(e => e.dataset.inspOption || e.ariaLabel || e.innerText.trim())
      if ((group.hasAttribute("data-insp-several") || multi.includes(names.join("|"))) && options.some(e => !e.matches(sw))) errors.switch.push(names)
    }
    for (const el of all(sw)) {
      const after = css(el,"::after")
      const drawn = el.matches("button[role=switch]") && after.width==="26px" && after.height==="15px"
      const state = el.getAttribute("aria-checked")
      const on = drawn ? state==="true" : el.checked ?? state==="true"
      const bg = (drawn ? after : css(el)).backgroundColor
      let row = drawn ? el : el.parentElement
      while (!drawn && row !== root && (!row.innerText.trim() || row.offsetWidth <= 26) && row.parentElement.querySelectorAll(sw).length === 1) row = row.parentElement
      // The pseudo-element has no DOMRect. Its right inset is relative to the button's padding box.
      const r = el.getBoundingClientRect()
      const inset = drawn ? parseFloat(css(el).borderRightWidth) + (after.position==="absolute"
        ? parseFloat(after.right) : parseFloat(css(el).paddingRight) + (parseFloat(after.marginRight)||0)) : 0
      const right = row.getBoundingClientRect().right-r.right+inset
      const edge = drawn ? r.right-inset-26 : r.left
      const line = [row,row.parentElement].some(e => css(e).borderBottomWidth === "1px" && css(e).borderBottomColor === "rgb(238, 241, 246)")
      const walker = row.ownerDocument.createTreeWalker(row,4), range = row.ownerDocument.createRange()
      let left = false
      for (let n; (n = walker.nextNode());) if (n.data.trim()) {
        range.selectNodeContents(n)
        left ||= [...range.getClientRects()].some(b => b.width && b.right <= edge+1 && b.top < r.bottom && b.bottom > r.top)
      }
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
      (css(e).backgroundColor !== "rgba(0, 0, 0, 0)" || css(e).borderTopWidth !== "0px" || css(e).color !== "rgb(42, 93, 147)"))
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
      const role = menu?.selectedOptions[0]?.dataset.inspColour || menu?.value || menu?.dataset.inspInheritedColour ||
        menu?.dataset.screenRole || menu?.dataset.sectionRole || ""
      const inputs = [...box.querySelectorAll(textInput)].filter(visible)
      const hex = inputs[0]?.value.trim().match(/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i)?.[0]
      if (/^own_|^#/i.test(role) && !hex) errors.colour.push([label,"missing hex",role])
      const fields = [...box.querySelectorAll("input:not([type=hidden],[type=color]),select,[role=combobox],button,summary")].filter(visible)
      const first = fields[0]?.getBoundingClientRect()
      if (!first || inputs.length>1 || fields.some(e=>e.getBoundingClientRect().top>=first.bottom || e.getBoundingClientRect().bottom<=first.top))
        errors.colour.push([label,"separate fields",fields.map(e=>[e.tagName,e.ariaLabel,e.value])])
      const spot = [...box.querySelectorAll("[data-insp-swatch],[data-design=swatch],[data-look-swatch],[data-colour-spot],input[type=color],i,span,b")].find(e => {
        if (!visible(e) || !e.checkVisibility({checkVisibilityCSS:true}) || e.offsetHeight<=1 || e.matches("[data-here-dot]")) return false
        if (e.type==="color") return true
        if (e.innerText.trim() || e.children.length || e.offsetWidth>32) return false
        const style = css(e)
        return style.backgroundColor!=="rgba(0, 0, 0, 0)" ||
          style.backgroundImage!=="none" || style.boxShadow!=="none" || parseFloat(style.outlineWidth)>0 ||
          parseFloat(style.borderTopWidth)>0 && style.borderTopColor!=="rgba(0, 0, 0, 0)"
      })
      const headline = !!box.closest('[data-insp-entry=part-headline]') &&
        (row.dataset.inspControl==="part-headline/style/text-colour" || row.dataset.lookKey==="text.colour" || label==="Text colour")
      spots.push({label,role,hex,headline,spot:!!spot,paint:spot?.type==="color" ? spot.value : spot && css(spot).backgroundColor})
    }
    return {errors,spots}
}
function readCanvas(body:any,names:string[]) {
      const g = body.ownerDocument.defaultView, title = body.querySelector("h1.lg-headline")
      const nodes = [title,body.querySelector(".lg-el,.lg-continue"),body.querySelector("[data-lg-section]"),body,body.ownerDocument.documentElement].filter(Boolean)
      const roles = Object.fromEntries(names.map(n => [n,nodes.map(e => g.getComputedStyle(e).getPropertyValue("--lg-dyn-role-"+n).trim()).find(Boolean)]))
      return {roles,heading:title && g.getComputedStyle(title).color}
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
      const want = x.headline ? heading : roles[role] || x.hex || role.replace(/^own_/,"#")
      const missing = x.headline ? !heading : keys.includes(role) && !x.hex && !roles[role]
      // Empty and fully transparent settings still need a visible spot. A checkerboard
      // or the white ground inside its outline has no RGB value to compare.
      const noPaint = !want || transparent(want) || !!x.hex && transparent(x.hex)
      if (!x.spot || missing || !noPaint && /^(#|rgb)/i.test(want) && (!x.paint || transparent(x.paint) || rgb(want)!==rgb(x.paint)))
        result.errors.colour.push({...x,want})
    }
}
const listRows = "[data-grid-question-row],[data-grid-dep-row],[data-choice-row],[data-other-row],[data-answer-row]"
// One storage address may be a whole record. Its members are different settings.
async function settings(p:Page, root=panel) {
  return p.locator(root).first().evaluate(readSettings,listRows)
}
function readSettings(el:any,rows:string) {
    const bootstrap=el.ownerDocument.getElementById("lg-inspector-bootstrap")
    const data=bootstrap ? bootstrap.t115Bindings ??= JSON.parse(bootstrap.textContent || "{}") : {}
    const role = [...el.querySelectorAll("[data-here-role]")].find(e=>e.checkVisibility())?.value || ""
    const sel = "[data-insp-control],[data-look-key],[data-screen-role],[data-setting],[data-insp-save-all],[data-insp-save-cancel],[data-outline-row]"
    const shown = (e:any) => e.checkVisibility() && e.offsetHeight>1 && !e.matches("[data-insp-pending],[data-insp-readonly]")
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
      const id:string = e.dataset.inspControl || e.dataset.setting || e.dataset.screenRole || ""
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
      const sharesSize = !caption && previous && id===previous.replace(/\/([^/]*size)$/, "/exact-$1") && id!==previous
      const key:string = e.dataset.lookKey || "", path:string = e.dataset.path || data.bindings?.[id]?.path || ""
      const choices:string[] = [...e.querySelectorAll("[data-insp-option],option")].filter(x=>!x.disabled&&!x.hidden).map(x=>x.dataset.inspOption||x.value)
      const bound=data.bindings?.[id]
      const controls=[...e.querySelectorAll("input,textarea,select,button,[role=switch],[contenteditable=true]")].filter(shown)
      const members:string[]=controls.flatMap(c=>[c.dataset.path,c.dataset.accountPath,c.dataset.l4,c.name].filter(Boolean))
      return {id,label,key,path,members,hasEditor:!!controls.length,owns:bound?.owns as string[]|undefined,bindingOwner:bound?.owner as string|undefined,choices,sharesSize,row:rowPath(e),role: key ? role : "", group:e.closest("[data-look-tab]")?.dataset.lookTab,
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
      const next = [...root.querySelectorAll(selector)].find(e=>e.checkVisibility() && e.offsetHeight)
      if (!next) return looks
      looks ||= /Different here/i.test(next.innerText)
      next.click()
      if (next.isConnected && next.matches(selector)) throw Error("stuck fold "+next.innerText)
    }
    throw Error("folds still closed")
}
type Metric = "fit"|"tabs"|"press"|"type"|"choices"|"switch"|"colour"|"once"|"common"|"folds"
type Report = Map<string,Set<string>>
const cache = new Map<number,Record<Metric,Report>>()
const foldOrder = ["Answer units","Answer message","More","After","Advanced"]
function panelFolds(body:any,rows:string) {
  const nodes=[...body.querySelectorAll("summary,[data-insp-fold],[data-design=fold]")].filter(e=>e.checkVisibility())
  return nodes.filter(e => {
      if (e.closest(rows+",[data-answer-more],[data-insp-widget-slot],[data-studio-module=different-here]")) return false
      const fold = e.matches("summary") ? e.parentElement : e
      return fold.parentElement.closest("details,[data-insp-fold],[data-design=fold],[data-insp-tab]")?.hasAttribute("data-insp-tab")
    }).map(e=>String(e.innerText).trim())
}

// The before run writes one file per width and group into DESIGN_PICS. Point
// T115_BASELINE at that directory on the after run. No labels, random record
// ids or current values are part of a binding's identity.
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
function compareInventory(before:Inventory,now:Inventory){
  const missing=Object.entries(before).flatMap(([where,keys])=>{
    if(!now[where]) return [{where,lost:keys}]
    const found=new Set(now[where])
    const lost=keys.filter(x=>!found.has(x))
    return lost.length ? [{where,lost}] : []
  })
  same(missing,[],"One place missing bindings")
}
function inventoryFile(width:Width,group:number,now:Inventory){
  const name="panel-bindings-"+width+"-"+(group+1)+".json"
  const dir=process.env.DESIGN_PICS
  const prior=process.env.T115_BASELINE || (dir && existsSync(join(dir,name)) ? dir : undefined)
  const before=prior && JSON.parse(readFileSync(join(prior,name),"utf8")) as Inventory
  if(dir) {
    mkdirSync(dir,{recursive:true})
    writeFileSync(join(dir,prior ? "after-"+name : name),JSON.stringify(now,null,2)+"\n")
  }
  if(before) compareInventory(before,now)
}

// Build the reader once per part. The same DOM measurements drive both
// this walk and the individual design checks (including their planted faults).
const walkOptions=()=>({panel,tabBtn,frameId,editable,pickers,listRows,roleKeys,extraOptions,checkoutMessages,region:region(panel)})
type WalkRequest={part:string; tab:string; twice:boolean; expected:string[]}
type Judge=(region:design.Region)=>Promise<design.Finding[]>
type BindingView={role:string; items:Settings; other?:Settings}
function makeReader(o:ReturnType<typeof walkOptions>,judge:Judge) {
  const win=globalThis as any, doc=win.document
  const root=()=>doc.querySelector(o.panel)
  const all=(parent:any,selector:string)=>[...parent.querySelectorAll(selector)].filter(e=>
    e.checkVisibility({checkVisibilityCSS:true}) && e.getBoundingClientRect().height>0)
  const tabs=()=>all(root(),o.tabBtn)
  const paint=()=>new Promise<void>(resolve=>win.requestAnimationFrame(()=>resolve()))
  const ready=async(description:string,test:()=>boolean)=>{
    const limit=win.performance.now()+5000
    while(!test()){
      if(win.performance.now()>limit) throw Error("No paint for "+description)
      await paint()
    }
  }
  const looks=()=>ready("Different here",()=>!all(root(),"[data-here-role],[data-look-status]")
    .some(e=>e.disabled || /^Loading/.test(e.textContent)))
  const unfold=async()=>{
    if(openFolds(root())) {
      await paint()
      await looks()
      openFolds(root())
    }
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
    const problems:[Metric,unknown][]=[]
    const views:BindingView[]=[]
    const sampled=new Set<string>()
    const inspect=async(selector:string)=>{
      const host=doc.querySelector(selector)
      if(!host) throw Error("Missing "+selector)
      const findings=await judge({...o.region,root:selector,...(selector===o.panel ?
        {tabs:expected,tabsAt:o.panel+" "+o.tabBtn} : {})})
      for(const f of findings){
        const metric=f.rule==="Look" ? "type" : f.rule==="Controls" ? /switch|checkbox/.test(f.says) ? "switch" : "choices" :
          f.rule==="Side panel" || /tabs in|page scrolls sideways/.test(f.says) ? "tabs" : "folds"
        problems.push([metric,f.rule+" "+f.says])
      }
      const rows=readSettings(host,o.listRows)
      for(const f of [...readText(host,o.checkoutMessages),...readRings(host,o.editable,sampled)])
        problems.push([f.rule==="Look" ? "type" : "folds",f.rule+" "+f.says])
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
    let folds:string[]=[]
    let found:Settings=[]
    try {
      if(desktop) await device("desktop")
      const names=tabs().map(e=>String(e.innerText).trim())
      if(!names.length) throw Error("No panel tabs for "+part+" on "+tab)
      if(desktop && !names.includes("Style")){
        views.push({role:"",items:await otherTabs(names)})
        return {views,problems,fresh,folds,found}
      }
      const style=desktop || tab==="Style"
      press(style ? "Style" : tab)
      if(twice) try { press(tab) } catch(e){ problems.push(["press",String(e)]) }
      await paint()
      if(style) await looks()
      if(!desktop && !section){
        const body=all(root(),"[data-insp-tab]")[0]
        fresh={size:readSize(root()),rows:readCommon(body)}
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
        found=await inspect(o.panel)
      }
      if(style){
        const picker=()=>all(root(),o.pickers)[0]
        const roles:string[]=[...picker()?.querySelectorAll("option:enabled") ?? []].map(e=>e.value).filter(Boolean)
        const initial=picker()?.value || ""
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
          const changed=!!role && picker()?.value!==role
          if(changed){
            const select=picker()
            select.value=role
            for(const event of ["input","change"]) select.dispatchEvent(new win.Event(event,{bubbles:true}))
            await paint()
            await looks()
            await unfold()
            if(picker()?.value!==role) throw Error("Different here expected "+role+", saw "+picker()?.value)
          }
          const groups=()=>all(root(),"[data-look-tab-toggle]")
          const count=groups().length, visited=new Set<string|undefined>(), items:Settings=[]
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
              !i && !closed && !changed && !index ? found : !i ? await inspect(o.panel) :
                await inspect(doc.querySelector(scope) ? scope : o.panel)
            items.push(...rows.filter(x=>!visited.has(x.group)))
            for(const row of rows) visited.add(row.group)
          }
          views.push({role,items,other:desktop || role!==initial ? await otherTabs(names) : undefined})
        }
      }
      return {views,problems,fresh,folds,found}
    } finally { if(desktop) await device("mobile") }
  }
}
function readerSource(){
  const readers={readCommon,readSize,openFolds,readSettings,readCanvas,compareSpots,readExtras,panelFolds,readText,readRings}
  const functions=Object.entries(readers).map(([name,fn])=>"const "+name+"=("+fn.toString()+");").join("\n")
  return `(()=>{const __name=f=>f; ${functions}
    return (${makeReader.toString()})(${JSON.stringify(walkOptions())},${design.judgeSource()})
  })()`
}

async function allParts(width:Width, group:number, signal:AbortSignal) {
  const index = width*groupCount+group
  if (cache.has(index)) return cache.get(index)!
  const report = {fit:new Map(),tabs:new Map(),press:new Map(),type:new Map(),choices:new Map(),switch:new Map(),colour:new Map(),once:new Map(),common:new Map(),folds:new Map()} as Record<Metric,Report>
  const inventory:Inventory={}
  let where = ""
  const fail = (key:Metric, fault:unknown) => {
    const m = report[key], msg = typeof fault === "string" || fault instanceof Error ? String(fault) : JSON.stringify(fault)
    if (!m.has(msg)) m.set(msg,new Set())
    m.get(msg)!.add(where)
  }
  const attempt = async (key:Metric, work:()=>Promise<unknown>) => { try { await work() } catch(e) { fail(key,e) } }
  const parts = sweepParts.slice(group*groupSize,(group+1)*groupSize).sort((a,b)=>scene(a).localeCompare(scene(b)))
  await closeEditor()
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
      await selectPart(p,part)
      const tabRow=await editorTabs(p).evaluateAll(readTabs)
      const {names}=tabRow
      const expected=section ? sectionTabs : partTabs.filter(t=>names.includes(t))
      const tabFault=(e:unknown)=>{
        fail("tabs",e)
        if(!section){ fail("fit",e); fail("common",e) }
      }
      try { checkTabs(width,expected,tabRow,[]) } catch(e){ tabFault(e) }
      if(!section) common[keyOf(part)]!.forEach((need,i)=>{ if(need && !names.includes(partTabs[i]!)) fail("common","missing "+partTabs[i]) })
      const bindings=(device:string,views:BindingView[],shared:Settings)=>{
        for(const {role,items:style,other} of views){
          const rows=[...style,...(other ?? shared)]
          inventory[[part,device,role].filter(Boolean).join("/")]=addresses(rows)
          try { onePlace(rows) } catch(e) { fail("once",e) }
        }
      }
      // Keep keyboard modality for programmatic focus. All reads of a tab,
      // including the expanded views, now share one browser round trip.
      await p.keyboard.press("Shift")
      const reader=await p.evaluateHandle(readerSource())
      const shared:Settings=[]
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
            if(twice) await attempt("press",async()=>noSaves(p))
            if(desktop){ bindings("desktop",views,[]); continue }
            for(const [key,issue] of problems){
              if(key==="tabs") tabFault(issue)
              else fail(key,issue)
            }
            if(fresh){
              try { checkFit(fresh.size,width) } catch(e){ fail("common",e) }
              try { checkCommon(fresh.rows,tab,part) } catch(e){ fail("common",e) }
            }
            const named=folds.filter(name=>foldOrder.includes(name))
            const wanted=foldOrder.filter(name=>named.includes(name))
            if(named.join("|")!==wanted.join("|")) fail("folds",{expected:wanted,folds:named})
            const rows=tab==="Style" ? [...found.filter(x=>!x.different),...views.flatMap(v=>v.items.filter(x=>x.different))] : found
            for(const row of rows) {
              const known=mapping.get(row.id)?.binding.valueMap.map(v=>v.option) || []
              if(known.length>1 && known.some(v=>row.choices.includes(v)) && known.some(v=>!row.choices.includes(v))) fail("once",["lost choices",row,known])
            }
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
      if(!section && !names.includes("Style")) bindings("mobile",[{role:"",items:shared}],[])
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
  try { inventoryFile(width,group,inventory) } catch(e) { fail("once",e) }
  cache.set(index,report)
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
    const shown=(e:any)=>e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}) && e.getBoundingClientRect().width>1
    const out:design.Finding[]=[], held=new Map<any,number>()
    const keep=(e:any)=>{ if (!held.has(e)) held.set(e,e.scrollTop) }
    const targets=[...host.querySelectorAll(fields+",select,[role=combobox],button")].filter(e=>{
      if (!shown(e) || e.matches(":disabled")) return false
      const insert=e.matches("button") && /\{\s*\+\s*\}|insert a value/i.test([e.innerText,e.title,e.ariaLabel].join(" "))
      if(e.matches("button:not([role=combobox])") && !insert) return false
      const kind=e.closest("[data-studio-colour],[data-look-control=colour]") ? "colour" :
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
      if(el?.checkVisibility({checkVisibilityCSS:true,checkOpacity:true})) words.push(n)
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
      const borders=[box,...path].map(e=>css(e).borderColor)
      box.focus({preventScroll:true})
      for(const a of doc.getAnimations()) if(a instanceof win.CSSTransition) a.finish()
      const colour=box.closest("[data-studio-colour],[data-look-control=colour]")
      const target=[colour,box,...path].find(e=>e && Number.isFinite(ring(e)))
      const problem=(why:string,data:unknown)=>out.push({rule:"Phone and computer",says:"focus "+name+" "+why+" "+JSON.stringify(data)})
      if(doc.activeElement!==box || !target) {
        if(doc.activeElement!==box || ![box,...path].some((e,i)=>css(e).borderColor!==borders[i] && parseFloat(css(e).borderTopWidth)>0))
          problem("no visible ring",{element:box.outerHTML.split(">")[0],active:doc.activeElement?.tagName})
        box.blur()
        continue
      }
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
        if(target.contains(n)) continue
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
    ["Put Format 11px beside its box",'<div style="display:flex!important;gap:11px!important"><input style="width:65px!important;min-width:0!important;margin:0!important"><button type="button" style="margin:0!important">Format</button></div>',"text"],
    ["Leave no space before Activity",'<div style="display:block!important;margin:0!important"><button aria-pressed="true">Screen</button></div><label style="display:block!important;margin:0!important;line-height:12px!important">Activity</label>',"text"]
  ] : [
    ["Clip a focus ring",'<div style="overflow:hidden!important;padding:0!important"><input aria-label="Probe focus" style="outline:5px solid navy!important;display:block!important;margin:0!important"></div>',"rings"],
    ["Focus over words",'<div style="display:flex!important;gap:0!important"><input aria-label="Probe overlap" style="width:60px!important;outline:8px solid navy!important;margin:0!important"><span>Seconds</span></div>',"rings"],
    ["Cut a placeholder",'<input placeholder="Probe placeholder" style="width:40px!important;min-width:0!important">',"text"],
    ["Leave text at bottom",'<textarea style="height:30px!important;min-height:0!important;overflow:auto!important">Probe top\n2\n3\n4\n5</textarea>',"text"],
    ["Cut a fixed list despite title",'<select title="Fixed choice clipped" style="color:navy!important;text-overflow:ellipsis!important;width:35px!important;min-width:0!important"><option>Fixed choice clipped</option></select>',"judge"],
    ["Centre a column head",'<table style="width:200px!important"><thead><tr><th style="text-align:center!important">Probe head</th></tr></thead><tbody><tr><td style="text-align:left!important">Value</td></tr></tbody></table>',"judge"],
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
      const red=findings.find(f=>f.rule===rule && (kind==="judge" ? /Fixed choice clipped|head Probe head|gap before Probe gap/.test(f.says) :
        kind==="rings" ? f.says.includes(what.startsWith("Clip") ? "clipped" : "over words") :
        what.startsWith("Leave text") ? f.says.includes("Probe top") :
        what.startsWith("Put Format") ? f.says.includes('"apart":11') : true))
      check(red,rule+" missed "+what,findings)
      design.noteBreak(rule,screen+" "+p.wide+" "+what,rule+" "+red.says)
    } finally { await p.locator(root).evaluate((e:any)=>e.remove()) }
  }
}

const region=(root:string):design.Region=>({root,tables:true,ownList:[
  "select[data-studio-activity]","select[data-studio-vertical]","select[name=activity]","select[name=vertical]",
  '[data-insp-control$="/pop-up-to-open"] select','[data-insp-control$="/claim-does"] select',
  '[data-insp-control$="/decline-does"] select','[data-insp-control$="/settings-for-the-chosen-action/screen"] select',
  'select[data-l4="screen"]','select[data-l4="popup"]',
].join(",")})
const regionOf = (screen: Screen) => screen === "section-layers" ? layers : screen === "panel-save" ? "[data-insp-live-notice]" : panel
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
    const painted = (e:any) => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>1
    const visibleText=(el:any)=>{
      while(el && css(el).display==="contents") el=el.parentElement
      return el?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})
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
    const textCanvas=doc.createElement("canvas").getContext("2d")
    const boxFields=[...host.querySelectorAll('textarea,[contenteditable=true],input:is(:not([type]),[type=text],[type=email],[type=search],[type=url],[type=tel])')].filter(painted)
    for(const box of boxFields) {
      if(box.matches(":focus-within")) continue
      // Operators can pan their own single-line values, including image URLs.
      // A placeholder, a fixed list and a colour must still fit.
      const typed=box.value || (box.isContentEditable && box.innerText)
      if(typed && !box.readOnly && !box.disabled && (box.tagName==="INPUT" || /^data:image\//i.test(typed)) &&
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
      if(box.scrollWidth>box.clientWidth+1 || measured>available+1 || box.scrollLeft>1 ||
          box.tagName!=="INPUT" && box.scrollTop>1)
        out.push({rule:"Phone and computer",says:"cut or scrolled text "+JSON.stringify({text,available,measured,
          left:box.scrollLeft,top:box.scrollTop,width:box.clientWidth,total:box.scrollWidth})})
    }
    const buttons=[...host.querySelectorAll("button,[role=button]")].filter(painted)
    const tools=buttons.filter(e=>/\{\s*\+\s*\}|insert a value/i.test([e.innerText,e.title,e.ariaLabel].join(" ")) || /^Format\b/.test(e.innerText.trim()))
    const rect=(e:any)=>e.getBoundingClientRect()
    for(const tool of tools) {
      const r=rect(tool), middle=(r.top+r.bottom)/2
      const sameLine=(e:any)=>rect(e).top<middle && rect(e).bottom>middle
      let parent=tool.parentElement, box
      while(parent && host.contains(parent)) {
        const fields=boxFields.filter(e=>parent.contains(e))
        box=fields.filter(e=>sameLine(e) && rect(e).left<r.left)
          .sort((a,b)=>rect(b).right-rect(a).right)[0] ?? fields.filter(e=>rect(e).bottom<=middle).at(-1)
        if(box) break
        parent=parent.parentElement
      }
      if(!box) continue
      const field=rect(box), below=!sameLine(box)
      const peer=tools.filter(e=>parent.contains(e) && e!==tool && sameLine(e) && rect(e).left<r.left)
        .sort((a,b)=>rect(b).right-rect(a).right)[0]
      const gap=r.top-field.bottom
      const apart=peer ? r.left-rect(peer).right : below ? 4 : r.left-field.right
      if((below && Math.abs(gap-6)>.5) || Math.abs(apart-4)>.5)
        out.push({rule:"Look",says:"text tools need 6px below and 4px apart "+JSON.stringify({tool:tool.innerText,below,gap,apart})})
    }
    for(const el of host.querySelectorAll("label,.form-label,span,legend,[data-design=label]")) {
      if(el.innerText.trim()!=="Activity" || !visibleText(el)) continue
      range.selectNodeContents(el)
      const r=range.getBoundingClientRect()
      if(!r.width) continue
      const bars=buttons.filter(b=>b.matches("[aria-pressed],[role=radio],[data-insp-option]") && rect(b).top<r.top)
      const bar=bars.at(-1)?.parentElement
      if(bar && r.top-rect(bar).bottom<7.5) out.push({rule:"Look",says:"Activity gap "+(r.top-rect(bar).bottom)+"px"})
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
      const badMessage = long && (single || rows>4+1/line || overflow && (full!==4 || !/auto|scroll/.test(s.overflowY)))
      if (full<1 || partial || badMessage) {
        const name = box.ariaLabel || box.closest("[data-insp-control]")?.dataset.inspControl || box.id
        out.push({rule:"Phone and computer",says:(badMessage ? "message must show up to four whole lines then scroll" : "cut text line")+
          " "+JSON.stringify({name,text,size,line,rows,scrollTop:box.scrollTop,scrollHeight:box.scrollHeight,clientHeight:box.clientHeight,overflow:s.overflowY})})
      }
    }
    return out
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
  if (screen==="panel-save") { await neutralCanvas(p,"Card"); await askTwice(p) }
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
    for (const f of await design.judge(p,region(root))) issues.push(state+" "+f.rule+" "+f.says)
    for (const f of await panelText(p,root)) issues.push(state+" "+f.rule+" "+f.says)
  }
  if (screen==="panel-save") {
    await visible(p,"[data-insp-save-cancel]").first().click()
    await p.locator(allBtn).first().waitFor({state:"hidden"})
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
        if (attrs.includes("data-insp-live-notice")) return true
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
  if (rule==="One place") return onePlace(await settings(p,root))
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
  if (root===panel && (rule==="Words" || rule==="Phone and computer" || rule==="Look"))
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
