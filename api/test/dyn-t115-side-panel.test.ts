import { afterAll, beforeAll, describe, it } from "vitest"
import { writeFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import * as design from "./helpers/cms-design"

const widths = [1280, 390] as const
const groupCount = 4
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
  "panel-section-content": ["Section", "Content", "Title|Show as"],
  "panel-section-colours": ["Section", "Content", "Section colours"],
  "panel-section-all": ["Section", "Content", "Brand|Card|Text"],
  "panel-section-timing": ["Section", "Timing", "Move on"],
  "panel-section-when": ["Section", "Show when", "Condition"],
  "panel-save": ["Card", "Style", "Save for all|Cancel"],
} as const
type Screen = keyof typeof screens
// The approved panel vocabulary applies to the section and to every picker.
const palette = {
  brand_primary: "Brand", brand_secondary: "Second brand", accent: "Accent", success: "Success",
  error: "Error", page_background: "Page", card_background: "Card", surface_wash: "Soft fill",
  border: "Border", text_primary: "Text", text_muted: "Muted text", button_primary_bg: "Button",
  button_primary_text: "Button text", button_secondary_bg: "Second button",
}
const roleNames = Object.values(palette).map(name => name.toLowerCase()).sort()
const faults = {
  Layout: "remove the top bar's Save button",
  "Side panel": "shift the last tab to another line",
  "One place": "repeat a setting with the same storage key",
  Words: "insert a paragraph of explanation",
  Controls: "insert a range slider",
  Look: "turn a button orange",
  Canvas: "put a part name across visitor text",
  Minimal: "insert a 950px spacer before the settings",
  "Phone and computer": "force page overflow by 2000px",
} as const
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
for (const width of widths) describe(width + "px", () => {
  // Keep observations independent. One broken part must not hide the next part or rule.
  if (width === 390) caseOf("T115.1 row 2 Title tabs fit on mobile", async () => {
    const p = await pick(width, "Title")
    await tabs(p, partTabs, true)
    noSaves(p)
  })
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
      caseOf("T115." + task + " row " + n + " " + title + " group " + (group + 1), async () => {
        const report = await allParts(width, group)
        if (report[key].length) throw Error(title + "\n" + groupedFindings(report[key]))
      }, 300_000)
    }
  }
  caseOf("T115.1 row 4 Section tabs and folded Colours", async () => {
    const p = await pick(width, "Section", "Content")
    await tabs(p, sectionTabs, true)
    await folded(p, "Colours", true)
  })
  caseOf("T115.1 row 5 colours and answer layout once", async () => {
    const p = await colours(width, false)
    await uniqueLabels(p, ["Section colours", "Answers per row", "Gap between answers"])
  })
  caseOf("T115.1 row 6 fourteen roles", async () => {
    const roles = await colourRoles(await colours(width, true))
    same(roles.map(x => x.toLowerCase()).sort(), roleNames, "14 distinct section colours")
  })
  caseOf("T115.2 row 3 Pop is the selected Entrance", async () => {
    const p = await pick(width, "Title", "Animation")
    const row = await reveal(p, "Entrance")
    same(await visible(row, "select,[role=combobox]").count(), 1, "Entrance list")
    await choose(p, "Entrance", "Pop")
    same(await value(p, "Entrance"), "Pop", "Entrance list")
  })
  caseOf("T115.2 row 4 Show as bar", async () => {
    const p = await pick(width, "Section", "Content")
    same(await bar(p, "Show as"), ["A screen", "A pop-up"], "Show as")
  })
  caseOf("T115.2 row 6 custom value in the same colour box", async () => {
    const p = await colours(width, true)
    for (const label of ["Brand", "Text colour"]) {
      if (label === "Text colour") await selectPart(p, "Title", "Style")
      const field = visible(await reveal(p, label), editable).first()
      await field.fill("#2FA66A")
      await p.keyboard.press("Tab")
      await changeSettled(p)
      same((await field.inputValue()).toUpperCase(), "#2FA66A", label + " visible custom value")
      same((await detailProblems(p)).colours, [], label + " single colour box")
    }
    noSaves(p)
  })
  caseOf("T115.2 row 7 short Brand rejected on blur", async () => {
    const p = await colours(width, true)
    await enter(p, "Brand", "#12")
    await area(p).getByText(/(?:six|6)\s+hex(?:adecimal)?\s+digits/i).filter({ visible: true }).first().waitFor()
    noSaves(p)
  })
  caseOf("T115.2 row 8 repeat valid Brand without saving", async () => {
    const p = await colours(width, true)
    await enter(p, "Brand", "#12")
    for (let i = 0; i < 2; i++) {
      await enter(p, "Brand", "#2FA66A")
      same((await value(p, "Brand")).toUpperCase(), "#2FA66A", "Brand")
    }
    noSaves(p)
  })
  caseOf("T115.2 row 9 discard and reopen both colours", async () => {
    const p = await colours(width, true)
    await enter(p, "Brand", "#2FA66A")
    await reopen(p)
    await showColours(p, true)
    same((await value(p, "Brand")).toUpperCase(), "#005CAB", "stored Brand")
    await selectPart(p, "Title", "Style")
    same((await value(p, "Text colour")).toUpperCase(), "#123456", "stored Text colour")
    noSaves(p)
  })
  caseOf("T115.2 row 10 Starts only links to Timing", async () => {
    await startsLink(await pick(width, "Title", "Animation"))
  })
  caseOf("T115.2 row 11 Starts jumps to Title timing", async () => {
    const p = await pick(width, "Title", "Animation")
    await jumpToTiming(p)
    await activeTab(p, "Timing")
    await contains(p, /Title|Sample headline/i)
    await contains(p, /Start/i)
    await contains(p, /Wait/i)
    const timing = visible(area(p), '[data-insp-tab="Timing"]').first()
    check(await visible(timing, "input[type=number],input[inputmode=decimal]").count(), "Wait field", await seen(timing))
  })
  caseOf("T115.3 row 2 changed and inherited Card settings", async () => {
    const p = await live(width)
    for (const card of [1, 2]) {
      await cardStyle(p, card)
      await checkCard(p, card === 1 ? "Medium" : "13", card === 1 ? "1" : "2", card === 2)
    }
  })
  for (const target of ["Card 1", "Card 2", "Button"] as const) {
    caseOf("T115.3 row 3 replace Corners on " + target, async () => {
      const p = await live(width)
      const before = await record(p, "before")
      await targetStyle(p, target)
      await changeStyle(p, "Corners", 17)
      await saveReload(p)
      await targetStyle(p, target)
      await oneValue(p, "Corners", "17")
      await verifyChange(p, before, target, "Corners", 17)
    })
  }
  for (const device of ["Phone", "Desktop"] as const) {
    for (const reset of [false, true]) caseOf("T115.3 row " + (reset ? 5 : 4) + " " + device + " top padding" + (reset ? " reset" : ""), async () => {
      const p = await live(width)
      const before = await record(p, "before")
      await cardStyle(p, 1, device)
      await changeStyle(p, "Top padding", 3)
      await saveReload(p)
      if (reset) {
        await cardStyle(p, 1, device)
        await resetSetting(p, "Top padding")
        await saveReload(p)
      }
      await cardStyle(p, 1, device)
      await verifyChange(p, before, "Card 1", "Top padding", reset ? 16 : 3, device)
    })
  }
  caseOf("T115.3 row 6 older engine keeps Large alone", async () => {
    const p = await live(width, true)
    const before = await record(p, "before")
    await cardStyle(p, 1)
    await choose(p, "Inner space", "Large")
    await saveReload(p)
    await cardStyle(p, 1)
    await oneValue(p, "Inner space", "Large")
    await verifyChange(p, before, "Card 1", "Inner space", 32)
  })
  for (const correct of [false, true]) caseOf("T115.3 row " + (correct ? 8 : 7) + " invalid border" + (correct ? " corrected" : ""), async () => {
    const p = await live(width)
    const before = await stored(p)
    await cardStyle(p, 1)
    await changeStyle(p, "Border width", 99)
    await invalidSave(p)
    await oneValue(p, "Border width", "99")
    same(await stored(p), before, "invalid edit stored")
    if (correct) {
      await changeStyle(p, "Border width", 3)
      await saveReload(p)
      await cardStyle(p, 1)
      await oneValue(p, "Border width", "3")
      await onlyStored(p, before, "Card 1", "Border width", 3)
    }
  })
  for (const mode of ["late", "cut"] as const) caseOf("T115.3 row 9 " + mode + " reply cannot replace second Card", async () => {
    const p = await live(width)
    await raceCards(p, mode)
    await oneValue(p, "Corners", "13")
  })
  caseOf("T115.3 row 10 double Save asks once and waits", async () => {
    const p = await live(width)
    const before = await stored(p)
    await askTwice(p)
    same(await stored(p), before, "before approval")
    await approve(p)
    await onlyStored(p, before, "Card 1", "Corners", 17)
  })
  caseOf("T115.4 row 3 Spacing toggles without an edit", async () => {
    const p = await live(width)
    await cardStyle(p, 1)
    await folded(p, "Spacing", true)
    const before = await formValues(p)
    await toggle(p, "Spacing")
    await folded(p, "Spacing", false)
    await toggle(p, "Spacing")
    await folded(p, "Spacing", true)
    same(await formValues(p), before, "Spacing changed values")
    noSaves(p)
  })
  caseOf("T115.4 row 4 Back returns to the same Choice", async () => {
    const p = await pick(width, "Choice", "Content")
    const before = await question(p)
    await answers(p)
    await press(p, /^‹?\s*Back\b/i)
    same(await question(p), before, "original Choice")
  })
  caseOf("T115.4 row 5 save with Spacing closed", async () => {
    const p = await live(width)
    await cardStyle(p, 1)
    await changeStyle(p, "Top padding", 7)
    await toggle(p, "Spacing")
    await folded(p, "Spacing", true)
    await saveReload(p)
    await cardStyle(p, 1)
    await toggle(p, "Spacing")
    await oneValue(p, "Top padding", "7")
  })
  for (const screen of Object.keys(screens) as Screen[]) {
    describe(screen, () => {
      let page: Studio, setupError: unknown
      beforeAll(async () => {
        try { page = await openScreen(width, screen) }
        catch (error) { setupError = error }
        if (current) await design.picture(current, screen)
        if (page && screen === "panel-folds") await longPicture(page)
      }, 60_000)
      for (const rule of Object.keys(faults) as Rule[]) {
        caseOf("Design " + rule + " " + screen + " " + width, async () => {
          check(page, rule + " could not open " + screen, String(setupError))
          const measure = () => inspect(page, screen, width, rule)
          await proveBreak(page, screen, width, rule, faults[rule], measure)
          await measure()
        })
      }
      if (screen !== "section-layers") caseOf("Design Phone and computer " + screen + " " + width + " states", async () => {
        check(page, "could not open " + screen, String(setupError))
        await panelStates(page, screen)
      })
    })
  }
})


import { readFileSync, appendFileSync } from "node:fs"
import { isDeepStrictEqual } from "node:util"
import { API, editSection, button, seen } from "./helpers/t39-stage"
import {
  openStage, editor, text, go_on, visitor, tapNext, play, preview, canvas, stores,
  type Frame, type Page, type Stage, type Tab, type Locator, type Obj,
} from "./helpers/t41-stage"
import { markOlderEngine } from "./helpers/dyn-look-engine-marker"
import { loadFixture, type Fixture, type FixtureIds } from "./helpers/dyn-look-p05-fixture-load"

type Target = "Card 1" | "Card 2" | "Button"
type Device = "Phone" | "Desktop"
type Place = { sec: string; quote: string; funnel: string; slug: string; older?: boolean }
type Studio = Tab & { place: Place; wide: Width; opening: string; neutral: string[]; sinceReload: number }
let s: Stage, ids: FixtureIds, serial = 0
const sample = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")) as Fixture
const panel = ".studio-cell-inspector", layers = ".studio-cell-library", work = ".studio-cell-canvas"
const head = "[data-studio-topbar]", frameId = "#lg-studio-canvas-frame", tabBtn = "[data-insp-tab-btn]"
const area = (p: Page) => p.locator(panel)
const visible = (p: Page | Locator | Frame, sel: string) => p.locator(sel).filter({ visible: true })
const editorTabs = (p: Page) => visible(area(p), tabBtn)
const entry = (p: Page) => visible(area(p), "[data-insp-entry]").first()
const height = (w: Width) => w === 390 ? 844 : 900
const extraBreaks: string[] = []
let current: Studio | undefined
async function closeEditor() {
  const p = current
  current = undefined
  if (p) await p.context().close()
}
const titleEntry = "part-headline"
const idOf = (name: string) => ({
  Section: titleEntry, Title: titleEntry, Choice: "part-choice", Card: "part-card", Button: "part-button",
  "Answers table": "part-answers-table", "Pop-up": "part-popup", "Answer toast": "part-answer-toast",
  "Exit offer": "part-exit-offer", "Create account": "part-create-account",
} as Record<string, string>)[name] ?? name
const viewEntries = new Set(["part-answers-table", "part-answer-toast", "part-popup", "part-exit-offer", "part-create-account"])
const kinds = sample.screens.map(x => x.entry).filter(e => e.startsWith("part-") && e !== "part-defaults")
const samples = [...kinds, "step", "badge"]
const sweepParts = [...samples, "Section"]
const groupSize = Math.ceil(sweepParts.length / groupCount)
const location = new Map<string, { screen: string; qid: string }>()
// Keep the individual screens for design pictures, pop-ups, timed screens,
// linked examples and offers. The other independent samples can share Layers.
// Move their original components, preserving IDs, fields and stored values.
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
  for (const { section } of sample.screens) {
    const parts = (section.content_json as Obj).components as Obj[]
    for (const node of parts) if (node.type === "ContinueButton") (node.props ??= {}).label = "Continue"
    if (!parts.some(n => n.type === "TextBlock")) parts.splice(parts.length === 2 ? 2 : -1, 0, text("line_" + parts[0]!.question_id, "A short line"))
  }
  for (const [key, type, props] of [
    ["step", "StepIndicator", { steps: 5, current: 2 }],
    ["badge", "ReassuranceBadge", { text: "Safe" }],
  ] as const) {
    sample.screens.push({ entry: key, section: {
      section_name: "Sample " + key, activity: "Sample", vertical: "Sample", headline_text: "Sample headline",
      status: "active", continue_mode: "button", content_json: {
        components: [text("line_" + key, "A short line"), { type, question_id: key, props }, go_on("next_" + key)],
      },
    } })
  }
  ids = await loadFixture(async (method, path, body) => {
    const res = await s.ask(API + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    return { status: res.status, text: await res.text() }
  }, groupedFixture(), id => markOlderEngine(s.db as never, id))
  // Seed only the two settings. Supersede the sample's named colour, leaving its other design intact.
  s.db.prepare("UPDATE leadgen_sections SET design_overrides_json = ?, content_json = json_set(content_json, '$.components[1].design_overrides.featureColor', ?) WHERE public_id = ?")
    .run(JSON.stringify({ palette: { brand_primary: "#005CAB" } }), "#123456", ids.sections[titleEntry])
}, 180_000)
afterAll(async () => {
  if (process.env.DESIGN_PICS && extraBreaks.length) {
    mkdirSync(process.env.DESIGN_PICS, { recursive: true })
    appendFileSync(join(process.env.DESIGN_PICS, "BROKEN.md"), extraBreaks.join("\n") + "\n")
  }
  await closeEditor()
  await s?.close()
}, 60_000)

async function makeLive(older: boolean): Promise<Place> {
  const slug = "panel" + ++serial
  const card = (id: string, props: Obj) => ({ type: "CardPanel", question_id: id, props, children: [text(id + "_text", "Safe")] })
  const a = card("first_card", older ? { padding: "s" } :
    { background: "wash", radius: "md", shadow: "sm", padding: "s", dyn: { card_border: "accent" } })
  const parts = [text("line", "A short line"), a, ...older ? [] : [card("second_card", {})],
    { ...go_on("next"), ...older ? {} : { design_overrides: { corners: "pill" } } }]
  const sec = await s.section("Cards " + slug, parts)
  const first = await s.section("Welcome " + slug, [text("welcome", "Welcome"), go_on("begin")])
  const last = await s.section("Finish " + slug, [text("done", "Done"), go_on("finish")])
  const made = await s.send("POST", "/quotes", { quote_name: slug, funnel_name: slug, activity: "quote_funnel", verticals: ["finance"], status: "active" })
  const quote = made.public_id, funnel = made.funnels[0].public_id, variant = made.funnels[0].variants[0].public_id
  await markOlderEngine(s.db as never, funnel)
  if (!(await s.send("GET", "/quotes/" + quote + "/shared-page")).shared_page) await s.send("POST", "/quotes/" + quote + "/shared-page", {})
  await s.send("PUT", "/quotes/" + quote + "/shared-page", { slots: [{ kind: "fixed", section_id: first }] })
  await s.pages(variant, [sec, last])
  if (!older) {
    const { token } = await s.send("GET", "/dyn/looks-move/" + funnel + "/compare")
    await s.send("POST", "/dyn/looks-move/" + funnel, { token })
    const theme = await s.send("POST", "/themes", { ...sample.theme, name: "Card " + slug, looks: { info_card: { "box.border.width": 2 } } })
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
const idlePaint = async (p: Page) => {
  await p.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))")
}
async function load(p: Studio) {
  await p.goto(editSection(p.place.sec, p.place.quote), { waitUntil: "load", timeout: 30_000 })
  await visible(p, "[data-outline-current-section]").first().waitFor({ timeout: 12_000 })
  await p.evaluate("document.fonts.ready.then(()=>true)")
  await idlePaint(p)
}
async function studio(width: Width, place: Place, opening: string): Promise<Studio> {
  const p = Object.assign(await editor(s, width), { place, wide: width, opening, neutral: [] as string[], sinceReload: 0 })
  p.setDefaultTimeout(5_000)
  await p.setViewportSize({ width, height: height(width) })
  await p.route(/\/media\/allparts\/right.webp/, r => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480"><rect width="720" height="480" fill="green"/></svg>' }))
  return p
}
async function windowFor(width: Width, place: Place, opening: string) {
  await closeEditor()
  const p = current = await studio(width, place, opening)
  await load(p)
  return p
}
async function live(width: Width, older = false) {
  return windowFor(width, await makeLive(older), "live")
}
const placeOf = (id: string): Place => ({ sec: ids.sections[id]!, quote: ids.quote, funnel: ids.funnel, slug: "" })
async function pick(width: Width, name: string, tab?: string, probeCanvas = false) {
  const id = location.get(idOf(name))?.screen ?? idOf(name)
  const p = await windowFor(width, placeOf(id), id)
  if (probeCanvas) await neutralCanvas(p, name)
  await selectPart(p, name, tab)
  return p
}
async function reopen(p: Studio) {
  p.sinceReload = p.sent.length
  await p.reload({ waitUntil: "load", timeout: 30_000 })
  await visible(p, "[data-outline-current-section]").first().waitFor()
  await idlePaint(p)
}
const partRow = (p: Page, qid: string) => p.locator('[data-outline-qid="' + qid + '"] [data-outline-row]').first()
async function chooseRow(p: Studio, qid: string, expected: string) {
  const row = partRow(p, qid)
  await row.waitFor()
  await row.click()
  await visible(area(p), '[data-insp-entry="' + expected + '"]').first().waitFor()
}
async function selectPart(p: Studio, name: string, tab?: string) {
  const id = idOf(name)
  if (name === "Section") {
    await visible(p, "[data-outline-current-section]").first().click()
    await visible(area(p), "[data-insp-entry=section-settings]").first().waitFor()
  } else {
    const qid = location.get(id)?.qid ?? String(readContent(p).components[1].question_id)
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
async function openTab(p: Studio, tab: string) {
  await editorTabs(p).filter({ hasText: exact(tab) }).first().click()
  await activeTab(p, tab)
}
async function activeTab(p: Studio, tab: string) {
  const picked = await visible(area(p), tabBtn + '[aria-selected=true]').allInnerTexts()
  same(picked.map(x => x.trim()), [tab], "selected tabs")
}
function noSaves(p: Studio) {
  same(stores(p).filter(x => p.sent.indexOf(x) >= p.sinceReload && !/\/validate-payload(?:\?|$)/.test(x.path)), [], "unexpected save")
}
const exact = (label: string) => new RegExp("^\\s*" + label.replace(/[.*+?^$()|[\]\\]/g, "\\$&") + "\\s*$", "i")
const fold = (p: Page, label: string) => visible(area(p), "summary,button[aria-expanded]").filter({ hasText: exact(label) }).first()
async function toggle(p: Page, label: string) {
  await fold(p, label).click()
  await idlePaint(p)
}
async function folded(p: Page, label: string, closed: boolean) {
  same(await fold(p, label).evaluate((e: any) => e.tagName === "SUMMARY" ? !e.parentElement.open : e.getAttribute("aria-expanded") === "false"), closed, label + " folded")
}
async function showColours(p: Studio, all: boolean) {
  await selectPart(p, "Section", "Content")
  if (await editorTabs(p).filter({ hasText: exact("Colours") }).count()) await openTab(p, "Colours")
  else await toggle(p, "Colours")
  if (all) await toggle(p, "All 14 colours")
}
async function colours(width: Width, all: boolean) {
  const p = await pick(width, "Title")
  await showColours(p, all)
  return p
}
async function contains(p: Page, re: RegExp) {
  const words = await seen(area(p))
  check(re.test(words), "missing " + re, words)
}
async function press(p: Page, re: RegExp) { await button(area(p), re).click(); await idlePaint(p) }
async function question(p: Studio) {
  await visible(area(p), '[data-insp-entry="part-choice"]').first().waitFor()
  const picked = await visible(p, "[data-outline-qid][data-outline-selected], [data-outline-qid]:has([data-outline-selected])").first().getAttribute("data-outline-qid")
  check(picked, "no selected question", await seen(p.locator(layers)))
  return [picked, await fieldsIn(visible(area(p), "[data-insp-entry=part-choice]").first())]
}
async function answers(p: Studio) {
  const link = button(area(p), /Answers table/i)
  if (await link.isVisible()) await link.click()
  else await selectPart(p, "Answers table")
  await visible(area(p), "[data-insp-entry=part-answers-table]").first().waitFor()
}
async function formValues(p: Page) {
  return fieldsIn(entry(p))
}
async function fieldsIn(root: Locator) {
  return root.locator("input, textarea, select, [aria-pressed]").evaluateAll((els: any[]) =>
    els.map(e => [e.name, e.value, e.checked, e.getAttribute("aria-pressed")]))
}
const starts = (p: Page) => visible(area(p), "button,a,[role=link]").filter({ hasText: /^Starts\b.*Timing/i })
async function startsLink(p: Studio) {
  const words = await seen(area(p))
  check((words.match(/\bStarts\b/g) ?? []).length === 1 && await starts(p).count() === 1, "one Starts link", words)
  const style = await starts(p).evaluate((e: any) => {
    const css = (globalThis as any).getComputedStyle(e)
    return [css.color, css.borderTopWidth, css.backgroundColor]
  })
  check(style[0] === "rgb(42, 93, 147)" && style[1] === "0px" && style[2] === "rgba(0, 0, 0, 0)", "blue Starts link", style)
}
async function jumpToTiming(p: Studio) {
  await starts(p).click()
  await visible(area(p), "[data-insp-entry=section-settings]").first().waitFor()
  await idlePaint(p)
  const currentRow = await visible(area(p), '[data-l5-timeline-row][aria-current=true], [data-screen-timeline] :is([aria-current=true],[aria-selected=true])').allInnerTexts()
  check(currentRow.length === 1 && /Title|Sample headline/i.test(currentRow[0]!), "Timing on Title", [currentRow, await seen(area(p))])
}


const lookKeys: Record<string, string> = {
  Corners: "box.corners.all", "Border width": "box.border.width", "Top padding": "box.pad.top", "Text colour": "text.colour",
}
const labelSelector = ".form-label, label, legend, th[scope=row], [data-design=label], [data-look-key] > span:first-child"
const options = "[aria-pressed]:not([data-look-desktop]), [role=radio], [data-insp-option]"
const editable = 'input:not([type=hidden],[type=color],[type=checkbox],[type=radio]), textarea, [contenteditable=true]'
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
  if (!await picker.count()) return
  await awaitLooks(p)
  if (await picker.inputValue() !== role) {
    await picker.selectOption(role)
    await awaitLooks(p)
  }
}
async function reveal(p: Studio, label: string) {
  const found = rows(p, label).first()
  if (await found.isVisible()) return found
  if (p.place.older) {
    await unfoldAll(p)
    if (await found.isVisible()) return found
  }
  const id = label === "Top padding" ? "Spacing" : "Different here"
  const summary = fold(p, id)
  if (await summary.isVisible() && await summary.evaluate((e: any) => e.tagName === "SUMMARY" ? !e.parentNode.open : e.getAttribute("aria-expanded") === "false")) {
    await toggle(p, id)
    await awaitLooks(p)
  }
  const key = lookKeys[label]
  if (key) {
    const at = area(p).locator('[data-look-key="' + key + '"]').first()
    for (let n = 0; n < 6 && await at.count() && !await found.isVisible(); n++) {
      const parent = at.locator("xpath=ancestor::details[not(@open)]").first().locator("xpath=./summary")
      const group = at.locator("xpath=ancestor::*[@data-look-tab]").locator("[data-look-tab-toggle]")
      if (await parent.isVisible()) await parent.click()
      else if (await group.first().isVisible()) await group.first().click()
      else break
      await idlePaint(p)
    }
  }
  if (!await found.isVisible()) {
    const named = area(p).getByText(exact(label)).filter({ visible: true }).first()
    if (await named.isVisible()) return named.locator("..")
    throw Error("Cannot find " + label + " in " + JSON.stringify(await seen(area(p))))
  }
  return found
}
async function colourRoles(p: Page) {
  const controls = visible(area(p), "[data-screen-role]")
  const fields = await controls.count() ? controls : visible(area(p), "[data-colour-role], [data-section-role]")
  return fields.evaluateAll((els: any[]) => els.map(e => (
    e.closest("tr")?.querySelector("th")?.innerText || e.querySelector(".form-label,label")?.innerText ||
    e.parentElement.querySelector(".form-label,label")?.innerText || e.getAttribute("aria-label") ||
    e.parentElement.querySelector("span")?.innerText || "").trim()))
}
async function uniqueLabels(p: Studio, names: string[]) {
  const words = (await seen(area(p))).split("\n")
  for (const name of names) check(words.filter(x => exact(name).test(x)).length === 1, "one " + name, words)
}
async function bar(p: Studio, label: string) {
  const group = await reveal(p, label)
  same(await choiceProblems(group), [], "bar " + label)
  return (await visible(group, options).allInnerTexts()).map(x => x.trim())
}
async function choose(p: Studio, name: string, choice: string) {
  const row = await reveal(p, name)
  const menu = visible(row, "select").first()
  if (await menu.isVisible()) await menu.selectOption({ label: choice })
  else if (await visible(row, "[role=combobox]").count()) {
    await visible(row, "[role=combobox]").first().click()
    await p.getByRole("option", { name: choice, exact: true }).click()
  }
  else await button(row, choice).click()
  await idlePaint(p)
}
async function value(p: Studio, label: string) {
  const row = await reveal(p, label)
  const vals = await row.evaluate((e: any) => {
    const fields = [...e.querySelectorAll("input:not([type=color],[type=hidden]),textarea,select,[role=combobox],[aria-pressed=true]:not([data-look-desktop]),[aria-checked=true]")]
      .filter(x => x.checkVisibility() && x.getBoundingClientRect().width > 1)
    return fields.map(x => x.tagName === "SELECT" ? x.selectedOptions[0]?.text : x.value || x.innerText || x.placeholder).filter(Boolean)
  }) as string[]
  const hex = vals.map(v => v.match(/#[0-9a-f]{6}/i)?.[0]).find(Boolean)
  if (hex) return hex
  return String(vals.find(v => /^\d+(?:\.\d+)?(?:\s*px)?$/i.test(v)) ?? vals[0] ?? "").replace(/\s*px$/i, "").trim()
}
async function enter(p: Studio, name: string, v: string) {
  const group = await reveal(p, name)
  const field = visible(group, editable).first()
  if (!await field.isVisible()) {
    const open = visible(group, "button:not([data-look-reset],[data-look-desktop]), [role=combobox]").first()
    if (await open.isVisible()) await open.click()
    else if (await visible(group, "select").count()) {
      const select = visible(group, "select").first()
      const custom = await select.locator("option").evaluateAll((items: any[]) => items.find(x => /custom|exact|pixels|hex/i.test(x.text))?.value)
      if (custom !== undefined) await select.selectOption(custom)
    }
  }
  const box = await field.isVisible() ? field : visible(p, '[role=dialog] input[aria-label*="hex" i], input[aria-label="Hex colour"]').first()
  await box.fill(v)
  await p.keyboard.press("Tab")
  await idlePaint(p)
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
  await chooseRow(p, target === "Button" ? "next" : target === "Card 1" ? "first_card" : "second_card",
    target === "Button" ? "part-button" : "part-card")
  await openTab(p, "Style")
  if (!p.place.older) {
    await awaitLooks(p)
    await selectRole(p, target === "Button" ? "button" : "info_card")
  }
}
async function cardStyle(p: Studio, n: number, device: Device = "Phone") {
  await targetStyle(p, n === 1 ? "Card 1" : "Card 2", device)
}
async function deviceRow(p: Studio, name: string) {
  const row = await reveal(p, name)
  const desktop = await visible(p, "[data-canvas-switch=desktop][aria-pressed=true]").count() > 0
  const change = visible(row, "[data-look-desktop]").first()
  if (await change.isVisible() && (await change.getAttribute("aria-pressed") === "true") !== desktop) {
    await change.click()
    await idlePaint(p)
  }
  return row
}
async function changeStyle(p: Studio, label: string, n: number) {
  await deviceRow(p, label)
  await enter(p, label, String(n))
  await changeSettled(p)
}
async function changeSettled(p: Studio) {
  if (!p.place.older) await awaitLooks(p)
}
async function resetSetting(p: Studio, name: string) {
  const row = await deviceRow(p, name)
  await row.getByRole("button", { name: /Reset/i }).click()
  await changeSettled(p)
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
  const done = p.waitForEvent("load", { timeout: 15_000 })
  await Promise.all([done, visible(p, allBtn).first().click()])
  await visible(p, "[data-outline-current-section]").first().waitFor()
  const writes = stores(p).filter(r => p.sent.indexOf(r) >= p.sinceReload).filter(r => r.path.split("?")[0] === API + "/sections/" + p.place.sec)
  check(writes.length === 1 && writes[0]!.status < 300 && writes[0]!.status >= 200, "one successful save", p.sent)
}
async function saveReload(p: Studio) {
  await p.locator("#lg-section-save").click()
  await visible(p, allBtn).first().waitFor()
  await approve(p)
  await reopen(p)
}
async function invalidSave(p: Studio) {
  const save = p.locator("#lg-section-save")
  if (await save.isEnabled()) await save.click()
  const error = visible(p, '[role=alert],[role=status],[data-look-status],[data-insp-save-findings],#lg-section-error,.form-error').filter({ hasText: /border width/i })
  await error.or(visible(p, allBtn)).first().waitFor()
  if (!await error.count() && await visible(p, allBtn).count()) await visible(p, allBtn).first().click()
  await error.first().waitFor()
  check((await error.allInnerTexts()).some(x => /border width/i.test(x)), "error names Border width", await seen(area(p)))
}
async function raceCards(p: Studio, mode: "late" | "cut") {
  let release!: () => void, started!: () => void, finished!: () => void
  const gate = new Promise<void>(ok => { release = ok })
  const held = new Promise<void>(ok => { started = ok })
  const done = new Promise<void>(ok => { finished = ok })
  let caught = false
  await p.route("**/looks/plan*", async route => {
    const req = route.request(), body = req.postDataJSON()
    if (caught || body.part?.questionId !== "first_card" || body.changes) return route.fallback()
    caught = true
    const res = await s.ask(new URL(req.url()).pathname, { method: req.method(), headers: req.headers(), body: req.postData() })
    const reply = await res.text()
    started()
    await gate
    try {
      await route.fulfill({ status: res.status, contentType: "application/json", body: mode === "cut" ? reply.slice(0, Math.floor(reply.length / 2)) : reply })
    } finally { finished() }
  })
  try {
    await chooseRow(p, "first_card", "part-card")
    await openTab(p, "Style")
    await Promise.race([held, p.waitForTimeout(5000).then(() => { throw Error("No settings read for first Card " + JSON.stringify(p.sent)) })])
    await cardStyle(p, 2)
    await oneValue(p, "Corners", "13")
  } finally { release() }
  await done
  await idlePaint(p)
  await awaitLooks(p)
}


function readContent(p: Studio): Obj {
  return JSON.parse(s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(p.place.sec).content_json)
}
function stored(p: Studio): Obj {
  const row = s.db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(p.place.sec)
  const { content_json, design_overrides_json, headline_text, subheadline_text, continue_mode, section_name, status } = row
  return { content: JSON.parse(content_json), design: JSON.parse(design_overrides_json ?? "null"), headline_text, subheadline_text, continue_mode, section_name, status }
}
function onlyStored(p: Studio, before: Obj, target: Target, label: string, n: number, device: Device = "Phone") {
  const want = structuredClone(before)
  const node = want.content.components.find((x: Obj) => x.question_id ===
    (target === "Button" ? "next" : target === "Card 1" ? "first_card" : "second_card"))
  if (label === "Inner space") node.props.padding = "l"
  else if (!(label === "Top padding" && n === 16)) {
    const key = lookKeys[label]! + (device === "Desktop" ? "@desktop" : "")
    const role = target === "Button" ? "button" : "info_card"
    if (label === "Corners") {
      if (role === "button") {
        delete node.design_overrides.corners
        if (!Object.keys(node.design_overrides).length) delete node.design_overrides
      } else if (node.props) delete node.props.radius
    }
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
    await tapNext(v)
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
  const i = target === "Button" ? 2 : target === "Card 1" ? 0 : 1
  const want = structuredClone(before.styles)
  if (label === "Corners") want[i]!.radius = [n, n, n, n]
  else want[i]!.padding = n === 32 ? [32, 28, 32, 28] : [device === "Desktop" && p.wide === 390 ? 16 : n, 12, 16, 12]
  same(after.styles, want, "visitor styles")
  onlyStored(p, before.store, target, label, n, device)
  if (p.place.older) return
  const field = label === "Corners" ? "radius" : "padding"
  const verify = async (view: string, f: Frame) => {
    const actual = await drawing(f, false)
    same(actual[i]![field], want[i]![field], view + " " + target + " " + field)
  }
  await verify("canvas", await canvas(p, p.wide))
  if (label === "Top padding") {
    await verify("Preview", await preview(p, p.wide))
    const dev = await editor(s, p.wide)
    try {
      await dev.setViewportSize({ width: p.wide, height: height(p.wide) })
      const playing = await play(dev, p.place.sec, p.place.quote, p.place.funnel, p.wide)
      try { await verify("Play", playing.frame) } finally { playing.stop() }
    } finally { await dev.context().close() }
  }
}


// Catalogue control IDs survive caption changes and moves between tabs. A slash
// separates the controls which can own the same setting on different engines.
const common: Record<string, [string, string, string?]> = {
  button: ["label|on-tap", "look|width|position"],
  choice: ["answers", "answers-per-row|answer-height"], "picture-answers": ["answers", "answers-per-row|answer-height|place"],
  "multi-select": ["answers", "answers-per-row|answer-height"], "yes-no": ["saved-as", "look"],
  dropdown: ["answers", "look"], number: ["units", "number-size"], slider: ["lowest|highest", "value-shown"],
  date: ["question-label", "look"], email: ["question-label", "look|box-fill|corners/box-corner-radius"], phone: ["question-label", "look"],
  name: ["first-name|last-name", "look"], address: ["boxes/address-boxes-drag-to-reorder", "look"], zip: ["placeholder", "look"],
  "free-text": ["question-label", "look|box-fill|corners/box-corner-radius"], amount: ["question-label", "number-size"], car: ["answers-come-from", "look"],
  "tick-box": ["text-next-to-the-box", "card-around-it"], "question-group": ["questions-in-this-group", "space-between-questions"],
  contact: ["boxes-in-this-group", "space-between-boxes"], headline: ["headline", "size/exact-size|weight"], subheadline: ["subheadline", "size/exact-size|text-colour"],
  text: ["text|role", "size/exact-size|alignment|text-colour", "count-up-when-shown"], highlight: ["number/the-number", "number-size/exact-number-size", "count-up-when-shown"],
  trust: ["", ""], legal: ["text", "alignment"], badge: ["text", ""], step: ["", ""],
  picture: ["picture", "height/exact-height|width/exact-width"], beforeafter: ["left-picture-before|right-picture-after", "exact-height/height|corners"],
  table: ["rows", "look"], divider: ["kind", "height"], iconlist: ["items", "columns-on-phones"],
  card: ["parts-inside", "background|card-colour|border|shadow|corners/round-corners|position/alignment"],
  group: ["parts-inside", "direction"], columns: ["left-column|right-column", "split"], grid: ["parts-inside", "columns-on-phones"],
  sticky: ["parts-inside", "stick-to|background"], slides: ["slides", "move-between-slides-with", "slide-change|auto-play-every"],
  foldout: ["items", "title-size/exact-title-size"], "loading-steps": ["steps-one-per-line-an-emoji-at-the-start-becomes-the-icon", "bar-colour", "each-bar-takes/all-bars-take"],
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
async function required(p: Studio, tab: string, part: string) {
  const key = part.replace(/^part-/, "")
  const conf = common[key]
  check(conf, "unlisted kind", key)
  const wanted = (conf[partTabs.indexOf(tab)] ?? "").split("|").filter(Boolean)
  const body = visible(area(p), "[data-insp-tab]").first()
  const { controls, labels } = await body.evaluate((root: any) => {
    const out = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 1
    const labels: string[] = []
    for (const e of root.querySelectorAll("label,legend,.form-label,.lbl,[data-design=label],[data-look-key] > span:first-child,th,span,b")) {
      if (e.closest("summary,option,button,[role=option]") || !(out(e) || (globalThis as any).getComputedStyle(e).display === "contents")) continue
      const caption = [...e.childNodes].filter(n => {
        if (n.nodeType !== 3 || !n.data.trim()) return false
        const range = e.ownerDocument.createRange()
        range.selectNodeContents(n)
        return range.getBoundingClientRect().width > 0
      }).map(n => n.data.trim()).join(" ")
      if (caption) labels.push(caption.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""))
    }
    const controls = [...root.querySelectorAll("[data-insp-control],[data-look-key],[data-part-timing],[data-setting]")].map(e => {
      const id = e.getAttribute("data-insp-control") || e.getAttribute("data-setting") || (e.hasAttribute("data-part-timing") ? "starts" : "")
      const chosen = e.querySelector('[aria-pressed=true],[aria-checked=true],option:checked')
      return { id, name: id.split("/").pop(), look: e.getAttribute("data-look-key"), visible: out(e),
        choice: chosen?.getAttribute("data-insp-option") || chosen?.textContent?.trim() || "" }
    })
    return { controls, labels }
  })
  const shown = controls.filter(x => x.visible)
  const picked = (name: string) => shown.find(x => x.name === name)?.choice
  if (tab === "Content" && key === "trust") {
    const node = readContent(p).components.find((x: Obj) => x.question_id === location.get(part)?.qid)
    const mode = picked("show") || (node.type === "LogoStrip" ? "Logos" : node.props?.items?.length ? "Badges" : "Text")
    if (!/badges|logos/i.test(mode)) wanted.push("text")
  }
  if (tab === "Style" && key === "car" && /tile|button/i.test(picked("look") || readContent(p).components.find((x: Obj) => x.question_id === location.get(part)?.qid)?.props?.dyn?.choice_look?.car_look || ""))
    wanted.push("answers-per-row")
  const optional = tab === "Content" && questions.has(key) ? ["save-the-answer-as", "must-be-answered"] :
    tab === "Show when" ? ["show-when/show-this-group-when/only-when/condition", "hide-on-this-screen", ...(key === "question-group" ? [] : ["must-be-answered-only-when"])] :
    tab === "Animation" ? ["how-it-appears", "keeps-drawing-attention", ...(["popup", "exit-offer", "create-account"].includes(key) ? [] : ["starts"])] : []
  for (const item of optional) if (controls.some(c => item.split("/").includes(c.name))) wanted.push(item)
  const missing = wanted.filter(item => {
    const names = item.split("/")
    if (shown.some(c => names.includes(c.name)) || names.some(n => labels.includes(n))) return false
    // A replacement can remove the original row completely. Match exact keys,
    // including compound rows, without mistaking Border width for Background.
    const aliases: Record<string, string[]> = {
      background: ["box.fill.colour", "box.fill.style"], border: ["box.border.style", "box.border.colour"],
      shadow: ["box.shadow.blur", "box.shadow"], alignment: ["box.align", "text.align", "layout.align"],
      corners: ["box.corners.all"], "text-colour": ["text.colour"],
    }
    const keys = names.flatMap(name => {
      if (aliases[name]) return aliases[name]
      const rows = MAP_ROWS.filter(row => row.entry === part && row.control.endsWith("/" + name))
      return rows.flatMap(row => [...row.look, ...row.draws ?? []])
    })
    return !shown.some(c => c.look && c.look.split(" ").some((k: string) => keys.includes(k)))
  })
  if (missing.length) throw Error("common settings folded or missing " + JSON.stringify(missing))
  if (tab === "Content" && key === "button") await folded(p, "After", true)
  if (tab === "Content" && key === "answers-table")
    check(await button(area(p), /^‹?\s*Back\b/i).isVisible(), "Back above Answers table", await seen(area(p)))
}
async function tabNames(p: Page) { return (await editorTabs(p).allInnerTexts()).map(t => t.trim()) }
async function tabs(p: Studio, allowed: string[], all = false) {
  const names = await tabNames(p)
  const expected = all ? allowed : allowed.filter(n => names.includes(n))
  const findings = (await judge(p, { root: panel, tabs: expected, tabsAt: panel + " " + tabBtn }))
    .filter(f => f.rule === "Side panel" || /tabs in|page scrolls sideways/.test(f.says))
  const edges = await editorTabs(p).evaluateAll((els: any[]) => els.map(e => {
    const r = e.getBoundingClientRect(), outer = e.closest(".studio-cell-inspector").getBoundingClientRect()
    return { top: r.top, left: r.left, right: r.right, height: r.height, panelWidth: outer.width,
      cut: e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 ||
      e.parentElement.scrollWidth > e.parentElement.clientWidth + 1 || r.left < outer.left - 1 || r.right > outer.right + 1 }
  }))
  check(names.length && !findings.length &&
    edges.every((r, i) => !r.cut && (p.wide === 390 || r.panelWidth === 270) && r.top === edges[0]!.top &&
    r.height === edges[0]!.height && (!i || edges[i - 1]!.right <= r.left + 0.5)), "Side panel tabs", { expected, names, edges, findings })
}
async function fit(p: Studio, root: string, expanded: boolean) {
  const size = await p.locator(root).first().evaluate((e: any) => {
    const r = e.getBoundingClientRect()
    const children = [...e.querySelectorAll("input,button,a,summary,select,textarea,[data-outline-row],[role=tab]")].filter(el => el.checkVisibility() && el.getBoundingClientRect().height > 1)
    return { top: r.top, height: r.height, bottom: r.bottom, contentHeight: e.scrollHeight, inside: e.clientHeight,
      first: Math.min(...children.map(el => el.getBoundingClientRect().top - r.top + e.scrollTop)) }
  })
  check(size.first < height(p.wide), "Minimal settings start below the window", size)
  if (expanded) return
  const failures = p.wide === 1280 ? (await judge(p, { root, fits: true })).filter(x => x.rule === "Minimal") : []
  check(!failures.length && size.height <= height(p.wide) + 1 && size.contentHeight <= size.inside + 1 &&
    (p.wide === 390 || size.bottom <= 901), "Minimal panel size", { size, failures })
}
// Independent choices must be switches even with only one currently on.
const several = ["Show %|Tick", "Hours|Minutes|Seconds", "Plans|Order summary|Payment", "Reviews|Fields"]
async function choiceProblems(root: Locator) {
  return root.evaluate((r: any, { selector, multiple }) => {
    const w = globalThis as any, bad: unknown[] = []
    const members = [...r.querySelectorAll(selector)].filter(x => x.checkVisibility() && !x.closest("[role=tablist],[role=switch]"))
    for (const art of r.querySelectorAll("button [data-insp-drawing],button.tile,.lg-insp-pics button:has(svg)"))
      if (art.checkVisibility() && art.offsetHeight) bad.push(["picture tile", art.closest("button").innerText])
    for (const g of new Set(members.map(e => e.parentElement))) {
      const nodes = members.filter(x => x.parentElement === g)
      if (nodes.length < 2) continue
      if (g.closest("[data-insp-several]") || multiple.includes(nodes.map(e => (e.getAttribute("data-insp-option") || e.getAttribute("aria-label") || e.innerText).trim()).join("|"))) continue
      const control = g.closest("[data-insp-control],[data-look-key],.form-group")?.querySelector(".form-label,label,legend,span")?.innerText?.trim() || g.getAttribute("aria-label")
      const style = w.getComputedStyle(g)
      const checked = nodes.filter(x => x.matches("[aria-pressed=true],[aria-checked=true]"))
      const states = nodes.map(e => {
        const s = w.getComputedStyle(e)
        return [e.innerText, s.fontSize, s.fontWeight, s.color, s.backgroundColor, e.getAttribute("aria-pressed")]
      })
      const unpicked = !checked.length && nodes.some(x => x.getAttribute("aria-pressed") !== "false")
      if (nodes.length > 5 || checked.length > 1 || unpicked || style.borderTopWidth !== "1px" || style.borderTopLeftRadius !== "7px" ||
        states.some(x => x[1] !== "10.5px" || x[2] !== "600") || checked.some(x => w.getComputedStyle(x).color !== "rgb(255, 255, 255)" ||
          w.getComputedStyle(x).backgroundColor !== "rgb(27, 58, 92)")) bad.push({ control, states, border: style.borderTop, radius: style.borderTopLeftRadius })
    }
    for (const menu of [...r.querySelectorAll("select")].filter(x => x.checkVisibility())) {
      const style = w.getComputedStyle(menu)
      const labels = [...menu.options].map(x => x.text.trim())
      if (style.appearance === "none" && style.backgroundImage === "none" && !menu.parentElement.innerText.match(/[▾▼⌄]/) &&
        ["none", "normal"].includes(w.getComputedStyle(menu.parentElement, "::after").content)) bad.push(["no arrow", labels])
      if (!menu.closest("[data-insp-type=chips],[data-insp-type=pics],[data-insp-form=joined]") || labels.length < 2 || labels.length > 5) continue
      const ctx = w.document.createElement("canvas").getContext("2d")
      ctx.font = "600 10.5px Inter"
      if (Math.max(...labels.map(x => ctx.measureText(x).width + 12)) * labels.length <= menu.clientWidth) bad.push(["short choices in list", labels])
    }
    return bad
  }, { selector: options, multiple: several })
}
// Read the visitor CSS in the canvas. A picker that repeats its own fallback
// (often black) cannot serve as the source of its expected colour.
async function canvasPalette(p: Page) {
  return onCanvas(p, body => body.evaluate((root: any, names: string[]) => {
    const g = root.ownerDocument.defaultView
    const scopes = [root.querySelector("[data-lg-section] [data-component-type],.lg-el,.lg-continue"),
      root.querySelector("[data-lg-section]"), root.querySelector("#lg-funnel-root"), root, root.ownerDocument.documentElement]
      .filter(Boolean).map(el => g.getComputedStyle(el))
    const colours: Record<string, string> = {}
    for (const name of names) {
      for (const scope of scopes) {
        const value = scope.getPropertyValue("--lg-dyn-role-" + name).trim() || scope.getPropertyValue("--lg-role-" + name).trim()
        if (value) { colours[name] = value; break }
      }
    }
    return colours
  }, Object.keys(palette)))
}
async function detailProblems(p: Page, scope = panel) {
  const result = await p.locator(scope).first().evaluate((root: any, { multiple, palette }) => {
    const g = globalThis as any, css = (e: any) => g.getComputedStyle(e)
    const all = (sel: string) => [...root.querySelectorAll(sel)].filter(e => e.checkVisibility({ checkOpacity: true }) && e.getBoundingClientRect().width > 1)
    const switchSelector = '[role=switch],input[type=checkbox]'
    const type: unknown[] = [], switches: unknown[] = [], colours: unknown[] = []
    for (const e of all("[data-insp-tab-btn],.form-label,[data-design=label],.lbl,summary, .cond :is(select,input), [data-design=condition] :is(select,input), input[type=number]")) {
      const s = css(e), tab = e.matches("[data-insp-tab-btn]"), box = e.matches("select,input")
      // The words beside a switch are row text, even with a form-label class.
      const row = e.closest("label,.lg-insp-toggle,[data-design=row]") || e.parentElement
      const toggle = !box && (e.control?.matches(switchSelector) ? e.control : row.querySelector(switchSelector) || e.parentElement.querySelector(switchSelector))
      if (toggle && toggle.checkVisibility() && Math.abs(toggle.getBoundingClientRect().y + toggle.offsetHeight / 2 -
        e.getBoundingClientRect().y - e.offsetHeight / 2) <= 5) continue
      if (box ? (s.borderTopWidth !== "0px" && s.borderTopLeftRadius !== "5px" && (e.closest(".cond,[data-design=condition]") || e.offsetWidth < 60)) :
        (s.fontSize !== (tab || e.matches("summary") ? "11px" : "10.5px") || s.fontWeight !== "600" || (tab && s.borderTopLeftRadius !== "6px")))
        type.push([e.innerText || e.getAttribute("aria-label"), s.fontSize, s.fontWeight, s.borderTopLeftRadius])
    }
    const groups = new Set(all("[data-insp-several], [data-insp-option], [aria-pressed]").map(e => e.closest("[data-insp-several]") || e.parentElement))
    for (const group of groups) {
      const nodes = [...group.querySelectorAll("button[aria-pressed],[data-insp-option],"+switchSelector)].filter(e => e.checkVisibility())
      const labels = nodes.map(e => (e.getAttribute("data-insp-option") || e.getAttribute("aria-label") || e.innerText || "").trim())
      if ((group.matches("[data-insp-several]") || multiple.includes(labels.join("|"))) && nodes.some(e => !e.matches(switchSelector)))
        switches.push(["multiple choices need switch rows", labels])
    }
    for (const el of all(switchSelector)) {
      const r = el.getBoundingClientRect(), on = el.checked ?? (el.getAttribute("aria-checked") === "true")
      const own = el.closest("label")
      const name = el.getAttribute("aria-label") || (el.getAttribute("aria-labelledby") || "").split(/\s+/).map((id: string) => g.document.getElementById(id)?.innerText).join(" ")
      const underlined = (x: any) => css(x).borderBottomWidth === "1px" && css(x).borderBottomColor === "rgb(238, 241, 246)"
      let row = own ?? el.parentElement
      while (row.parentElement !== root && !row.matches("[data-design=row],.form-group,[data-look-key],tr") &&
        (!row.innerText.trim() || row.getBoundingClientRect().width <= r.width) && row.parentElement.querySelectorAll(switchSelector).length === 1)
        row = row.parentElement
      const line = [row, row.parentElement, el.parentElement].some(underlined)
      const outer = row.getBoundingClientRect(), bg = css(el).backgroundColor
      const text = own?.innerText.trim() || row.innerText.trim() || name.trim()
      const caption = [...row.querySelectorAll(".form-label,.lbl,label,span")].find(e => e.checkVisibility() && e.innerText.trim() && !e.contains(el) &&
        Math.abs(e.getBoundingClientRect().y + e.offsetHeight / 2 - r.y - r.height / 2) <= 5) || row
      const ink = css(caption)
      const range = g.document.createRange()
      range.selectNodeContents(caption)
      const words = [...range.getClientRects()].filter(x => x.width > 0 && x.height > 0 && x.right <= r.left + 1)
      if (ink.fontSize !== "11.5px" || ink.fontWeight !== "400") type.push([text, "switch", ink.fontSize, ink.fontWeight])
      if (!words.length || !text || !line || r.left <= outer.left || Math.abs(outer.right - r.right) > 12 || r.width !== 26 || r.height !== 15 ||
        bg !== (on ? "rgb(27, 58, 92)" : "rgb(207, 214, 225)")) switches.push({ text, wordsLeft: !!words.length, line, bg, on, w: r.width, h: r.height, right: outer.right - r.right })
    }
    const spots: { control: string; value: string; role: string; actual: string }[] = []
    const colour = "[data-screen-role],[data-section-role],[data-insp-type=color],[data-look-control=colour],[data-colour-role],[data-insp-colour-pick],[data-l3-highlight-colour]"
    const hex = (v: string) => /^#[0-9a-f]{6}$/i.test(v)
    const shown = (x: any) => x.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && x.offsetWidth > 1
    const spotSelector = "[data-insp-swatch],[data-design=swatch],[data-look-swatch],[data-colour-spot],[data-section-role-swatch],input[type=color],[class*=swatch]"
    const holders = new Set<any>()
    for (const e of all(colour)) {
      const container = e.closest("tr,[data-look-key],.form-group") || e
      const control = container.querySelector("th,.form-label,label,legend,[data-look-key] > span")?.innerText?.trim() ||
        e.getAttribute("aria-label") || container.getAttribute("data-look-key") || "colour"
      const candidates = [e, ...e.querySelectorAll("input,select,[contenteditable=true],[role=combobox],button")]
      const fields = candidates.filter(x => x.matches("input:not([type=color],[type=hidden]),select,[contenteditable=true],[role=combobox],button") &&
        !x.matches("[data-look-reset],[data-look-desktop],[aria-label^=Reset]") && shown(x))
      const boxes = new Set<any>(), values: string[] = []
      for (const field of fields) {
        const box = [field, field.parentElement, field.parentElement.parentElement].find(x =>
          css(x).borderTopLeftRadius === "7px" && css(x).borderTopWidth === "1px")
        if (box) boxes.add(box)
        const text = field.tagName === "SELECT" ? field.selectedOptions[0]?.text : field.value || field.innerText || field.placeholder
        const v = text?.trim().replace(/\s*[▾▼⌄]$/, "")
        if (v) values.push(v)
      }
      const box = [...boxes][0]
      if (box && holders.has(box)) continue
      if (box) {
        // An outer box can contain two fields even if only one bears the role.
        for (const field of box.querySelectorAll("input:not([type=color],[type=hidden]),select,[contenteditable=true]")) {
          if (!shown(field) || fields.includes(field)) continue
          const text = field.tagName === "SELECT" ? field.selectedOptions[0]?.text : field.value || field.innerText || field.placeholder
          if (text?.trim()) values.push(text.trim())
        }
      }
      if (box) holders.add(box)
      const below = !!box && [...container.querySelectorAll("input,select,button,summary,[role=combobox],[contenteditable=true]")].some(x =>
        !box.contains(x) && shown(x) && !x.matches("[data-look-reset],[data-look-desktop]") && x.getBoundingClientRect().top >= box.getBoundingClientRect().bottom - 1)
      const valid = values.filter(v => hex(v) || /^[a-z][a-z0-9 ,&’'/:·()-]*$/i.test(v))
      const value = valid[0] || ""
      if (boxes.size !== 1 || below || valid.length !== 1 || values.some(v => /hex|custom|own colour|off theme/i.test(v)))
        colours.push({ control, values, boxes: boxes.size, below })
      if (!value || !box) continue
      const select = candidates.find(x => x.tagName === "SELECT")
      const option = select?.selectedOptions[0]
      const label = value.replace(/^theme[: ·-]+/i, "").trim().toLowerCase()
      const named = Object.entries(palette).find(([, name]) => name.toLowerCase() === label)?.[0]
      const role = named || option?.getAttribute("data-insp-colour") || select?.value || select?.getAttribute("data-insp-inherited-colour") ||
        e.getAttribute("data-screen-role") || e.getAttribute("data-section-role") || ""
      const pool = [...box.querySelectorAll(spotSelector + ",i,span,b")].filter(shown)
      const painted = pool.find(x => !x.matches("input") && !x.innerText.trim() && !x.children.length &&
        x.offsetWidth <= 32 && css(x).backgroundColor !== "rgba(0, 0, 0, 0)")
      const chip = painted || pool.find(x => x.matches(spotSelector))
      const actual = !chip ? "" : chip.type === "color" ? chip.value : css(chip).backgroundColor
      spots.push({ control, value, role, actual })
    }
    if (/Off theme|own colour/i.test(root.innerText)) colours.push("Off theme or own colour")
    return { type, switches, colours, spots }
  }, { multiple: several, palette })
  const rgb = (v: string) => {
    if (/^#[\da-f]{6}$/i.test(v)) return v.toLowerCase()
    const nums = v.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*1)?\)$/)
    return nums ? "#" + nums.slice(1).map(n => Number(n).toString(16).padStart(2, "0")).join("") : ""
  }
  let roles: Record<string, string> = {}
  if (result.spots.some(x => !rgb(x.value) && Object.hasOwn(palette, x.role))) {
    try { roles = await canvasPalette(p) }
    catch (error) { result.colours.push("Canvas palette unavailable " + String(error)) }
  }
  for (const spot of result.spots) {
    const expected = rgb(spot.value) || rgb(roles[spot.role] || spot.role)
    const actual = rgb(spot.actual)
    if (!actual || (expected ? actual !== expected : Object.hasOwn(palette, spot.role) || actual === "#000000"))
      result.colours.push({ ...spot, expected: expected || "unresolved theme colour" })
  }
  return result
}

// Quoted operator content is outside the label even when the browser puts
// both in a single text node (for example Message for "1 m").
function judge(p: Page, region: design.Region) {
  return design.judge(p, region).then(findings => findings.flatMap(f => {
    const label = f.rule === "Words" && /^label of \d+ words: (.*)$/u.exec(f.says)
    if (!label) return [f]
    const count = label[1]!.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|'[^']*'/gu, "")
      .split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length
    return count > 3 ? [{ ...f, says: "label of " + count + " words: " + label[1] }] : []
  }))
}
const internalTypes = [...new Set(sample.screens.flatMap(x => (x.section.content_json as Obj).components.map((c: Obj) => c.type as string))
  .filter(t => /[a-z][A-Z]/.test(t))), "StepIndicator", "ReassuranceBadge"]

async function legibility(p: Studio, root: string) {
  return p.locator(root).first().evaluate((region: any, { labels, types, palette }) => {
    const g = globalThis as any
    const css = (e: any) => g.getComputedStyle(e)
    const visible = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1
    const all = (selector: string) => [...region.querySelectorAll(selector)].filter(visible)
    const words: string[] = [], look: string[] = []
    const owner = (el: any) => el.getAttribute("aria-label") || el.closest("[data-insp-control],[data-look-key],tr,.form-group")
      ?.querySelector(".form-label,label,legend,th,[data-look-key] > span")?.innerText?.trim() || el.name || el.tagName
    const inspectWords = (el: any, text: string) => {
      const issue = (reason: string) => words.push(reason + " " + JSON.stringify({ control: owner(el), text }))
      if (/\b(?:q_[\w-]*|part-[\w-]+|[a-z]+_[\w-]+)\b/i.test(text) ||
          text.split(/[^\w]+/).some(t => types.includes(t)) || /\b[A-Z][a-z]+(?:[A-Z][a-z]+){2,}\b/.test(text))
        issue("internal name")
      if (/(?:^|[^\p{L}])(?:ms|milliseconds?)\b/iu.test(text)) issue("milliseconds")
      if (/^(?:brand primary|brand secondary|page background|card background|secondary button|cards and pop-ups)$/i.test(text) &&
          !el.matches("select,[role=listbox]") && el.closest("[data-insp-type=color],[data-look-control=colour],tr")) issue("colour name")
    }
    const fields = "input:not([type=hidden]),textarea,select,[role=combobox],[data-insp-option],[contenteditable=true],[role=switch]"
    for (const el of region.querySelectorAll("*")) {
      if (el.closest("script,style,template,svg,select,option,textarea,[role=option],[hidden]")) continue
      const nodes = [...el.childNodes].filter(n => n.nodeType === 3 && n.data.trim())
      if (!nodes.length) continue
      const range = g.document.createRange()
      range.selectNodeContents(nodes[0])
      const line = range.getBoundingClientRect()
      if (!line.width || !line.height || !(visible(el) || css(el).display === "contents" && css(el).visibility === "visible")) continue
      const text = nodes.map(n => n.data.trim()).join(" ").replace(/\s+/g, " ")
      inspectWords(el, text)
      if (!el.matches(labels + ",.lbl,summary")) continue
      const row = el.closest("[data-insp-control],[data-look-key],.form-group,tr") || el.parentElement
      const related = el.getAttribute("for") && g.document.getElementById(el.getAttribute("for"))
      const candidates = [...row.querySelectorAll(fields)].filter(visible)
      const field = related || el.control || candidates.find(x => el.contains(x)) ||
        candidates.find(x => (el.compareDocumentPosition(x) & 4) !== 0) || (candidates.length === 1 ? candidates[0] : undefined)
      if (/\s(?:after|before|above|below|under|for|of|to|and|the|in|with|or|from|at|on|by|into|between|a|an)\s*[:.,]?$/i.test(text) &&
          !/^(?:saves to|saved as|show as|move on|offer from|answers from|starts at|ends at)$/i.test(text))
        words.push("unfinished label " + JSON.stringify({ text }))
      if (row.querySelector("[data-screen-role],[data-section-role],[data-colour-role]") &&
        (css(el).textTransform === "uppercase" || /small-caps/.test(css(el).fontVariantCaps) || /^[A-Z\s-]+$/.test(text)))
        look.push("colour in capitals " + JSON.stringify({ text, transform: css(el).textTransform, caps: css(el).fontVariantCaps }))
      if (!field || !visible(field) || el.matches("summary,th") ||
        el.closest("button,[role=switch],.cond,[data-design=condition],[data-l12-rule]") ||
        field.matches('[type=checkbox],[type=radio],[role=switch],input[type=number],input[inputmode=decimal]')) continue
      const box = field.getBoundingClientRect()
      if (line.bottom > box.top + 1)
        look.push("label not above control " + JSON.stringify({ text, bottom: line.bottom, top: box.top }))
    }
    for (const el of all("input:not([type=hidden],[type=checkbox],[type=radio],[type=color]),textarea")) {
      if (el.value || el.placeholder) inspectWords(el, el.value || el.placeholder)
    }
    for (const el of all("a,button,[role=link]")) {
      const text = el.innerText.trim(), s = css(el)
      if (!/›$/.test(text) || el.matches("[aria-expanded],[data-outline-row],[role=tab]")) continue
      if (s.backgroundColor !== "rgba(0, 0, 0, 0)" || s.backgroundImage !== "none" || s.borderTopWidth !== "0px" || s.color !== "rgb(42, 93, 147)")
        look.push("jump link " + JSON.stringify({ text, colour: s.color, background: s.backgroundColor, border: s.borderTop }))
    }
    for (const menu of all("select,[role=listbox],datalist")) {
      for (const opt of menu.querySelectorAll("option,[role=option]")) {
        if (opt.hidden || opt.closest("optgroup[hidden]") || opt.tagName !== "OPTION" && !visible(opt)) continue
        const text = (opt.label || opt.textContent).trim()
        inspectWords(menu, text)
        const unit = /^(?:px|%|×|s|kg|lbs?|cm|ft|in|kg\s*\/\s*lbs|cm\s*\/\s*ft\s*\+\s*in|lbs shown in kg)$/i.test(text)
        const symbol = /^[^\p{L}\p{N}\s—]$/u.test(text) || /^\p{Sc}\s*\d/u.test(text)
        const role = opt.getAttribute("data-insp-colour") || opt.value
        const name = Object.hasOwn(palette, role) ? palette[role as keyof typeof palette] : ""
        const colour = menu.closest("[data-insp-type=color],[data-look-control=colour],[data-insp-colour-pick],[data-screen-role]")
        if (!unit && !symbol && (!/^[\p{Lu}\d]/u.test(text) && !/^#[\da-f]{6}$/i.test(text) ||
            /^(?:xs|xxs|sm|md|lg|xl|xxl|center|rem|em|brand primary|brand secondary|page background|card background|secondary button|cards and pop-ups|—.*)$/i.test(text) || /(?:^|\d)(?:rem|em)$/i.test(text) ||
            colour && name && text.replace(/^Theme:\s*/i, "").toLowerCase() !== name.toLowerCase() && !/^(?:Theme|Follows the theme)$/i.test(text)))
          words.push("list option " + JSON.stringify({ field: owner(menu), text, value: opt.value }))
      }
    }
    // Composite translucent backgrounds and text over the enclosing panel.
    const rgba = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number)
    const over = (base: number[], ink: number[], opacity = 1) => {
      const a = (ink[3] ?? 1) * opacity
      return base.map((v, i) => v * (1 - a) + (ink[i] ?? 0) * a)
    }
    const luminance = (rgb: number[]) => rgb.reduce((sum, value, i) => {
      const v = value / 255
      return sum + [0.2126, 0.7152, 0.0722][i]! * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    }, 0)
    for (const choice of all('[aria-pressed=true],[aria-checked=true],[role=option][aria-selected=true],label:has(input[type=radio]:checked)')) {
      for (const el of [choice, ...choice.querySelectorAll("*")].filter(visible)) {
        const text = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.data.trim()).join(" ").trim()
        if (!text) continue
        const stack: any[] = []
        for (let node = el; node; node = node.parentElement) stack.unshift(node)
        let background = [255,255,255], opacity = 1
        for (const node of stack) {
          const s = css(node)
          opacity *= Number(s.opacity)
          background = over(background, rgba(s.backgroundColor), opacity)
        }
        const ink = over(background, rgba(css(el).color), opacity)
        const a = luminance(ink), b = luminance(background)
        const ratio = (Math.max(a,b) + 0.05) / (Math.min(a,b) + 0.05)
        if (ratio < 3) look.push("picked contrast below 3:1 " + JSON.stringify({ text, ratio, ink, background }))
      }
    }
    return { Words: [...new Set(words)], Look: [...new Set(look)] }
  }, { labels: labelSelector, types: internalTypes, palette })
}

import { MAP_ROWS } from "../src/public/leadgen/look/map"
const mapping = new Map(MAP_ROWS.map(row => [row.control, row]))
type Setting = { different: boolean; group: string; tab: string; id: string; label: string; role: string; key: string; path: string; choices: string[] }
async function settings(p: Page, root = panel): Promise<Setting[]> {
  return p.locator(root).first().evaluate((el: any) => {
    const data = el.matches("[data-studio-module=different-here]") ? {} :
      JSON.parse(el.ownerDocument.getElementById("lg-inspector-bootstrap")?.textContent || "{}")
    const role = el.querySelector("[data-here-role],select[aria-label=\"Different here\"]")?.value ?? ""
    const rows = "[data-insp-control], [data-look-key], [data-screen-role], [data-setting], [data-insp-save-all], [data-insp-save-cancel], [data-outline-row]"
    const seen = (e: any) => !!e && e.checkVisibility() && e.getBoundingClientRect().height > 1
    return [...el.querySelectorAll(rows)].filter(seen).filter(e => !e.matches("[data-insp-pending],[data-insp-readonly]") &&
      ![...e.querySelectorAll(rows)].some(seen)).map(e => {
      const id = e.getAttribute("data-insp-control") || e.getAttribute("data-setting") || e.getAttribute("data-screen-role") || ""
      const label = e.querySelector(".form-label,legend,label,span:not([data-here-dot])")?.innerText ||
        e.getAttribute("aria-label") || e.innerText.split("\n")[0] || id
      const key = e.getAttribute("data-look-key") || ""
      const different = !!e.closest("[data-studio-module=different-here]")
      return { id, different, group: e.closest("[data-look-tab]")?.getAttribute("data-look-tab") || "", tab: e.closest("[data-insp-tab]")?.getAttribute("data-insp-tab") || "", label: label.trim(), role: key ? role : "", key,
        path: e.getAttribute("data-path") || data.bindings?.[id]?.path || "",
        choices: [...e.querySelectorAll("[data-insp-option], option, [data-look-chip]")].filter(x =>
          !x.disabled && !x.hidden && (x.tagName === "OPTION" ? seen(x.closest("select")) : seen(x)))
          .map(x => x.getAttribute("data-insp-option") || x.value || x.textContent.trim()) }
    })
  })
}
// These bindings own a container. Only a change reflected by another
// control demonstrates a second editor for an individual member.
const records = new Set(["rule", "screens", "sections.segments", "sections.hide_on", "counter.hide_on",
  "counter.bar_hide_on", "dyn.popup_part", "dyn.create_account"])
async function onePlace(p: Studio, items: Setting[], designScreen?: Screen) {
  const keys: string[] = []
  const groups = new Map<string, Setting[]>()
  const pathKey = (path: string, item: Setting) => {
    if (!records.has(path)) return keys.push("path " + path)
    if (!groups.has(path)) groups.set(path, [])
    groups.get(path)!.push(item)
  }
  for (const item of items) {
    const map = mapping.get(item.id)
    const path = item.path || map?.binding.path
    if (path) pathKey(path, item)
    for (const owned of map?.binding.owns ?? []) if (owned !== path) pathKey(owned, item)
    if (item.key) keys.push(item.role + " " + item.key)
    else if (map?.role) {
      // Composite presets can coexist with individual edges. A shortcut for the very
      // same single property (including an exact number) belongs in the same row.
      const writes = map.look.length ? map.look : map.draws ?? []
      if (writes.length === 1) keys.push(map.role + " " + writes[0] + (map.desktop ? " desktop" : ""))
    }
    if (item.id) keys.push("control " + item.id)
    if (item.label && !item.id && !item.key) keys.push("label " + item.label)
  }
  const duplicates = design.twice(keys.map(x => x.replace(/[./_-]/g, " ")))
  check(!duplicates.length, "One place", duplicates.map(x => x.says))
  const shared = [...groups].filter(([, group]) => group.length > 1)
  if (!shared.length) return
  // Keep the design screen intact for the remaining proofs. The sweep's
  // window is already disposable and is navigated away without saving.
  const probe = designScreen ? await studio(p.wide, p.place, p.opening) : p
  try {
    if (designScreen) {
      await load(probe)
      await selectPart(probe, screens[designScreen][0])
    }
    await probeRecords(probe, shared)
    noSaves(probe)
  } finally { if (probe !== p) await probe.context().close() }
}
async function probeRecords(p: Studio, groups: [string, Setting[]][]) {
  const members = new Set(groups.flatMap(([, rows]) => rows))
  const ids = [...members].map(x => x.id)
  // Inactive tabs remain mounted. Read selected values, never option lists,
  // hints, disabled state, or the visibility of dependent settings.
  const read = () => entry(p).evaluate((root: any, list: string[]) => {
    const values: Record<string, string[]> = {}
    for (const row of root.querySelectorAll("[data-insp-control]")) {
      const id = row.getAttribute("data-insp-control")
      if (!list.includes(id)) continue
      values[id] = [...row.querySelectorAll("input:not([type=hidden]),select,textarea,[aria-pressed],[aria-checked]")]
        .filter(x => x.closest("[data-insp-control]") === row)
        .map(x => x.matches("input[type=checkbox],input[type=radio]") ? String(x.checked) :
          x.getAttribute("aria-pressed") ?? x.getAttribute("aria-checked") ?? x.value)
    }
    return values
  }, ids)
  const tested = new Set<string>()
  for (const tab of new Set([...members].map(x => x.tab))) {
    if (tab) await openTab(p, tab)
    await unfoldAll(p)
    for (const item of members) {
      if (item.tab !== tab) continue
      const row = visible(entry(p), '[data-insp-control="' + item.id + '"]').first()
      const field = visible(row, 'select:enabled,input:enabled:not([readonly],[type=hidden],[type=file],[type=color]),textarea:enabled:not([readonly]),button[aria-pressed=false]:enabled,button[role=switch]:enabled').first()
      if (!await field.count()) continue // action links do not edit a field
      const change = await field.evaluate((e: any) => {
        if (e.tagName === "SELECT") return [...e.options].find(o => !o.disabled && !o.hidden && !o.selected && o.value)?.value
        if (e.matches("button,[type=checkbox],[type=radio]")) return null
        if (e.type === "number") {
          const step = Number(e.step) || 1
          return String(Number(e.value) + (e.max && Number(e.value) + step > Number(e.max) ? -step : step))
        }
        return /^#/.test(e.value) ? "#2FA66A" : e.value + " Sample"
      })
      if (change === undefined) continue
      const before = await read()
      if (change === null) await field.click()
      else if (await field.evaluate((e: any) => e.tagName === "SELECT")) await field.selectOption(String(change))
      else { await field.fill(String(change)); await p.keyboard.press("Tab") }
      await idlePaint(p)
      const after = await read()
      if (isDeepStrictEqual(before[item.id], after[item.id])) continue
      tested.add(item.id)
      for (const [path, group] of groups) if (group.includes(item)) for (const other of group) {
        if (other === item || !before[other.id]?.length || !after[other.id]?.length) continue
        check(isDeepStrictEqual(before[other.id], after[other.id]), "One place: editing a shared record changed another setting",
          { path, edited: item.id, changed: other.id, before: before[other.id], after: after[other.id] })
      }
    }
  }
  for (const [path, group] of groups)
    check(group.some(row => tested.has(row.id)), "One place: could not change a shared field", { path, ids: group.map(row => row.id) })
}
async function unfoldAll(p: Studio) {
  const closed = visible(area(p), "details:not([open]) > summary, button[aria-expanded=false]:is([data-insp-fold],[data-fold],[data-design=fold])")
  for (let n = 0; n < 120 && await closed.count(); n++) {
    const first = closed.first()
    const target = await first.elementHandle()
    const title = await first.innerText()
    await first.click()
    const opened = await target!.evaluate((el: any) => !el.isConnected || (el.tagName === "SUMMARY" ? el.parentElement.open : el.getAttribute("aria-expanded") === "true"))
    await target!.dispose()
    check(opened, "stuck fold", title)
    if (!p.place.older && /Different here/i.test(title)) await awaitLooks(p)
  }
  same(await closed.allInnerTexts(), [], "closed folds")
}
type Folds = { part: string; tab: string; labels: string[]; styles: string[] }
async function foldOrder(p: Studio, part: string, tab: string, history: Folds[]) {
  const folds = await visible(area(p), "summary,button:is([data-insp-fold],[data-fold],[data-design=fold])").evaluateAll((els: any[]) => els.map(e => {
    const s = (globalThis as any).getComputedStyle(e)
    return { label: e.innerText.trim(), open: e.tagName === "SUMMARY" ? e.parentElement.open : e.getAttribute("aria-expanded") === "true",
      style: [s.fontSize, s.fontWeight, s.color, s.borderRadius, s.padding].join("/"),
      enabled: [...e.parentElement.querySelectorAll("input,textarea,select,button,a,summary")].some(x => x !== e && !x.disabled && x.checkVisibility()) }
  }))
  history.push({ part, tab, labels: folds.map(f => f.label), styles: folds.map(f => f.style) })
  for (const f of folds)
    check(f.open && f.enabled && f.label.split(/\s+/).filter((t: string) => /\w/.test(t)).length <= 3 && /\w/.test(f.label), "fold", f)
  const unavailable = await visible(area(p), "[data-insp-pending-note], [data-insp-option-unavailable]").allInnerTexts()
  same(unavailable, [], "unavailable options")
}
type Metric = "fit" | "tabs" | "press" | "type" | "choices" | "switch" | "colour" | "once" | "common" | "folds"
type Report = Record<Metric, string[]>
const emptyReport = (): Report => ({ fit: [], tabs: [], press: [], type: [], choices: [], switch: [], colour: [], once: [], common: [], folds: [] })
function groupedFindings(lines: string[]) {
  const findings = new Map<string, Set<string>>()
  for (const line of lines) {
    const [at, ...message] = line.split("\t")
    const [kind, tab] = at!.split("/")
    const text = message.length ? [tab, ...message].filter(Boolean).join(" · ") : line
    if (!findings.has(text)) findings.set(text, new Set())
    if (message.length) findings.get(text)!.add(kind!.replace(/^part-/, ""))
  }
  return [...findings].map(([text, kinds]) => kinds.size ? text + " — " + [...kinds].join(", ") : text).join("\n")
}
function compareFolds(history: Folds[], report: Report) {
  const styles = new Set(history.flatMap(x => x.styles))
  if (styles.size > 1) report.folds.push("different fold styles " + JSON.stringify([...styles]))
  const pairs = new Map<string, Set<string>>()
  for (const { part, tab, labels } of history) {
    for (const [i, label] of labels.entries()) for (const next of labels.slice(i + 1)) {
      if (label === next || [label, next].includes("After") && [label, next].some(x => x === "Accessibility" || x === "Answer message")) continue
      const key = [tab, label, next].join("|"), reverse = [tab, next, label].join("|")
      const other = [...pairs.get(reverse) ?? []].find(owner => owner !== part)
      if (other) report.folds.push("reversed folds " + JSON.stringify({ part, other, tab, label, next }))
      if (!pairs.has(key)) pairs.set(key, new Set())
      pairs.get(key)!.add(part)
    }
  }
}
// Vitest can run a single row. Reuse only completed observations from
// earlier rows, with a separate case for each group, even in a full run.
const cached = new Map<number, { report: Report; folds: Folds[] }>()
async function allParts(width: Width, group: number) {
  const id = width * groupCount + group
  if (!cached.has(id)) cached.set(id, await sweep(width, group))
  const { report } = cached.get(id)!
  if (group !== groupCount - 1) return report
  const combined = { ...report, folds: [...report.folds] }
  compareFolds(Array.from({ length: groupCount }, (_, i) => cached.get(width * groupCount + i)?.folds ?? []).flat(), combined)
  return combined
}
async function sweep(width: Width, group: number) {
  await closeEditor()
  const parts = sweepParts.slice(group * groupSize, (group + 1) * groupSize)
  const report = emptyReport(), folds: Folds[] = []
  const page = await studio(width, placeOf(titleEntry), "")
  try {
    const scene = (part: string) => location.get(part)?.screen ?? idOf(part)
    // Walk all siblings before navigating to the next independent screen.
    for (const part of parts.sort((a, b) => scene(a).localeCompare(scene(b)))) {
      const screen = scene(part)
      if (page.opening !== screen) {
        page.place = placeOf(screen)
        page.sinceReload = page.sent.length
        try {
          await load(page)
          page.opening = screen
        } catch (error) {
          page.opening = ""
          for (const key of Object.keys(report) as Metric[]) report[key].push(part + " load " + String(error))
          continue
        }
      }
      await inspectPart(page, part, report, folds)
    }
  } finally { await page.context().close() }
  if (group !== groupCount - 1) return { report, folds }
  try {
    const p = await live(width)
    const before = await record(p, "before")
    for (const target of ["Card 1", "Card 2", "Button"] as const) {
      await targetStyle(p, target)
      await unfoldAll(p)
      await onePlace(p, await settings(p))
    }
    noSaves(p)
    const after = await record(p, "after")
    same(after.store, before.store, "opened live section")
    check(after.image.equals(before.image), "visitor picture changed", [before.styles, after.styles])
  } catch (err) { report.once.push("live Cards " + String(err)) }
  return { report, folds }
}
async function inspectPart(p: Studio, part: string, report: Report, history: Folds[]) {
  let where = ""
  const fail = (key: Metric, issue: unknown) => report[key].push(where + "\t" + String(issue))
  const attempt = async (key: Metric, fn: () => Promise<unknown>) => {
    try { await fn() } catch (e) { fail(key, e) }
  }
  const measure = async (p: Studio, root = panel) => {
    const judged = await judge(p, { root })
    const extra = await detailProblems(p, root)
    const readable = await legibility(p, root)
    for (const message of readable.Words) fail("folds", "Words " + message)
    for (const message of readable.Look) fail("type", "Look " + message)
    for (const f of judged) {
      if (f.rule === "Look") fail("type", f.says)
      if (f.rule === "Controls") fail(/switch|checkbox/.test(f.says) ? "switch" : "choices", f.says)
      if (f.rule === "Words" || f.rule === "Phone and computer") fail("folds", f.rule + " " + f.says)
    }
    for (const [key, items] of [["type", extra.type], ["switch", extra.switches], ["colour", extra.colours], ["choices", await choiceProblems(p.locator(root).first())]] as const)
      for (const item of items) fail(key, JSON.stringify(item))
  }
  const section = part === "Section"
  where = part
  try {
    await selectPart(p, part)
    const before = stored(p)
    const names = await tabNames(p)
    try { await tabs(p, section ? sectionTabs : partTabs, section) }
    catch (error) {
      fail("tabs", error)
      if (!section) { fail("fit", error); fail("common", error) }
    }
    if (!section) {
      const [content, style, anim] = common[part.replace(/^part-/, "")] ?? []
      for (const [i, word] of [content, style, anim].entries()) if (word && !names.includes(partTabs[i]!)) fail("common", "missing tab " + partTabs[i])
    }
    const items: Setting[] = []
    for (const tab of names) {
      where = part + "/" + tab
      await openTab(p, tab)
      await attempt("press", async () => { await openTab(p, tab); noSaves(p) })
      if (tab === "Style") await changeSettled(p)
      if (!section) {
        await attempt("common", () => fit(p, panel, false))
        await attempt("common", () => required(p, tab, part))
      }
      await unfoldAll(p)
      const body = visible(area(p), "[data-insp-tab]").first()
      const count = await visible(body, "input:not([disabled],[readonly],[type=hidden]),select:enabled,textarea:enabled,button:enabled,a[href],[contenteditable=true]").count()
      if (!count || part === "step" && tab === "Style" && !await visible(body,
        "input:enabled:not([readonly],[type=hidden]),select:enabled,textarea:enabled,button[aria-pressed],button[role=switch],[contenteditable=true]").count()) {
        fail("tabs", "empty " + JSON.stringify(await seen(body)))
        if (!section) fail("common", "empty tab")
      }
      await measure(p)
      if (!section) await attempt("folds", () => foldOrder(p, part, tab, history))
      const found = await settings(p)
      if (!section) {
        await attempt("folds", () => reachable(p))
        for (const row of found) {
          const known = mapping.get(row.id)?.binding.valueMap.map(x => x.option) ?? []
          if (known.length > 1 && row.choices.length && known.some(v => row.choices.includes(v))) {
            const absent = known.filter(v => !row.choices.includes(v))
            if (absent.length) for (const key of ["once", "folds"] as const)
              fail(key, "choices lost " + JSON.stringify({ row, absent }))
          }
        }
      }
      items.push(...found.filter(x => !x.key || tab !== "Style"))
      if (tab === "Style") {
        const picker = visible(area(p), pickers).first()
        const roles = await picker.locator("option").evaluateAll((list: any[]) => list.map(e => String(e.value)))
        const looks = panel + ' [data-studio-module="different-here"]:not([hidden])'
        const scope = await p.locator(looks).count() === 1 && await p.locator(looks).isVisible() ? looks : panel
        if (scope !== panel) items.push(...found.filter(x => x.key && !x.different))
        // A part with just one role may omit its picker. It still owns all
        // the settings in its groups, including those hidden on first pick.
        for (const role of roles.length ? roles : [undefined]) {
          const sameRole = role === undefined || await picker.inputValue() === role
          if (!sameRole && role !== undefined) {
            await selectRole(p, role)
            await unfoldAll(p)
          }
          const groups = visible(area(p), "[data-look-tab-toggle]")
          const total = await groups.count()
          const covered = new Set<string>()
          for (let i = 0; i < Math.max(1, total); i++) {
            const open = !total || await groups.nth(i).getAttribute("aria-expanded") === "true"
            if (!open) {
              const opened = await groups.nth(i).evaluate((el: any) => {
                el.click()
                return el.getAttribute("aria-expanded") === "true"
              })
              check(opened, "stuck look group", { role, i })
            }
            if (!open || !sameRole) await measure(p, scope)
            const shown = (await settings(p, scope)).filter(x => x.key)
            // Expanded groups can remain open together. Count each row once
            // across observations, preserving duplicates in the same view.
            const previous = new Set(covered)
            for (const row of shown) {
              const source = JSON.stringify([row.role, row.group, row.key, row.label, row.id])
              if (!previous.has(source)) items.push(row)
              covered.add(source)
            }
          }
        }
      }
    }
    where = part
    await attempt("once", async () => {
      await onePlace(p, items)
      same(stored(p), before, "changed on open")
      noSaves(p)
    })
  } catch (err) {
    for (const key of Object.keys(report) as Metric[]) {
      if (section && ["fit", "common", "folds"].includes(key)) continue
      fail(key, err)
    }
  }
}


// Design proofs share the real loaded page within a screen. No mutations survive a check.
const regionOf = (screen: Screen) => screen === "section-layers" ? layers : screen === "panel-save" ? "[data-insp-live-notice]" : panel
const expanded = (screen: Screen) => ["panel-folds", "panel-section-all", "panel-section-colours"].includes(screen)
async function openScreen(width: Width, screen: Screen) {
  const [part, tab] = screens[screen]
  const p = screen === "panel-save" ? await live(width) : await pick(width, part, tab, true)
  if (screen === "panel-save") {
    await neutralCanvas(p, "Card")
    await askTwice(p)
  }
  if (screen === "panel-section-all" || screen === "panel-section-colours") {
    await showColours(p, screen === "panel-section-all")
  }
  if (screen === "panel-folds") {
    await unfoldAll(p)
    await selectRole(p, "info_card")
    await unfoldAll(p)
    const toggles = visible(area(p), "[data-look-tab-toggle]")
    for (let i = 0; i < await toggles.count(); i++) {
      if (await toggles.nth(i).getAttribute("aria-expanded") === "false") await toggles.nth(i).click()
    }
  }
  await changeSettled(p)
  await p.mouse.move(0, 0)
  const root = p.locator(regionOf(screen)).first()
  await root.waitFor()
  await root.evaluate((e: any, mobile: boolean) => {
    for (let x = e; x; x = x.parentElement) x.scrollTop = 0
    if (mobile) e.scrollIntoView({ block: "start" })
  }, width === 390)
  await idlePaint(p)
  return p
}
// Keep the viewport shot unchanged. For the second shot only, release vertical
// scrolling at the measured width, then restore all styles and scroll offsets.
async function longPicture(p: Studio) {
  const dir = process.env.DESIGN_PICS
  if (!dir) return
  const saved = await area(p).evaluateHandle((root: any) => {
    const nodes = []
    for (let node = root; node; node = node.parentElement) nodes.push(node)
    for (const node of root.querySelectorAll("*")) {
      if (node.matches("input,textarea,select") || !node.checkVisibility()) continue
      if (node.scrollHeight > node.clientHeight + 1 && /auto|scroll/.test((globalThis as any).getComputedStyle(node).overflowY)) nodes.push(node)
    }
    const old = nodes.map(el => ({ el, style: el.getAttribute("style"), y: el.scrollTop }))
    const width = root.getBoundingClientRect().width
    for (const el of nodes) {
      for (const [prop, value] of Object.entries({ height: "auto", "max-height": "none", overflow: "visible" }))
        el.style.setProperty(prop, value, "important")
      el.scrollTop = 0
    }
    root.style.setProperty("width", width + "px", "important")
    root.style.setProperty("align-self", "start", "important")
    root.style.setProperty("height", "max-content", "important")
    return old
  })
  try {
    await idlePaint(p)
    const rect = await area(p).evaluate((e: any) => {
      const b = e.getBoundingClientRect()
      return { x: b.left + (globalThis as any).scrollX, y: b.top + (globalThis as any).scrollY,
        width: b.width, height: Math.max(b.height, e.scrollHeight) }
    })
    await p.screenshot({ path: join(dir, "panel-folds-long-" + p.wide + ".png"), fullPage: true, clip: rect })
  } finally {
    await saved.evaluate(nodes => {
      for (const { el, style } of nodes) style === null ? el.removeAttribute("style") : el.setAttribute("style", style)
      for (const { el, y } of nodes) el.scrollTop = y
    })
    await saved.dispose()
    await idlePaint(p)
  }
}
// Finish the read-only design proofs before changing a real field. Menus and
// refused input are observed where they exist, never simulated by changing DOM.
async function panelStates(p: Studio, screen: Exclude<Screen, "section-layers">) {
  const original = stored(p), problems = new Set<string>()
  const capture = async (state: string, root = regionOf(screen)) => {
    await design.picture(p, screen + "-" + state)
    const results = await judge(p, { root })
    const extra = await legibility(p, root)
    for (const f of results) problems.add([state, f.rule, f.says].join(" · "))
    for (const [rule, messages] of Object.entries(extra)) for (const msg of messages) problems.add([state, rule, msg].join(" · "))
  }
  if (screen === "panel-save") {
    // This question has actions only. Its opening picture already shows
    // the unsaved value. Cancel must return to it without changing storage.
    await visible(p, "[data-insp-save-cancel]").first().click()
    await p.locator(allBtn).first().waitFor({ state: "hidden" })
    await capture("unsaved", panel)
  } else {
    if (screen === "panel-section-content") {
      await visible(p, "[data-studio-validation-chip]").first().click()
      const checks = "[data-studio-check-panel]"
      await visible(p, checks).first().waitFor()
      await capture("checks", checks)
      await p.keyboard.press("Escape")
      await p.locator(checks).first().waitFor({ state: "hidden" })
    }
    const menu = visible(p.locator(head), ".builder-menu > summary").first()
    await menu.click()
    const open = head + " .builder-menu[open]"
    await p.locator(open).first().waitFor()
    await capture("menu", open)
    await p.keyboard.press("Escape")
    await p.locator(open).first().waitFor({ state: "detached" })
    const sectionColour = screen === "panel-section-all" || screen === "panel-section-colours"
    const field = sectionColour ? visible(await reveal(p, "Brand"), editable).first() :
      visible(area(p), 'textarea:enabled:not([readonly]),input:is([type=text],[type=number],:not([type])):enabled:not([readonly]),[contenteditable=true]').first()
    if (await field.count()) {
      const kind = await field.evaluate((el: any) => ({ numeric: el.type === "number", old: el.value ?? el.innerText,
        max: el.max, min: el.min, colour: /^#[a-f0-9]{6}$/i.test(el.value) || /hex/i.test(el.getAttribute("aria-label") || "") }))
      await field.fill("")
      await capture("empty")
      if (sectionColour) {
        await field.fill("#12")
        await p.keyboard.press("Tab")
        await area(p).getByText(/(?:six|6)\s+hex(?:adecimal)?\s+digits/i).filter({ visible: true }).first().waitFor()
        await capture("refused")
      }
      const value = sectionColour || kind.colour ? "#2FA66A" : kind.numeric ?
        String(Math.min(Number(kind.max || Infinity), Math.max(Number(kind.min || 0), Number(kind.old) + 1))) : "Sample"
      await field.fill(value)
      await capture("unsaved")
    }
  }
  noSaves(p)
  same(stored(p), original, screen + " changed storage")
  if (problems.size) throw Error(screen + "\n" + [...problems].join("\n"))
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
async function canvasFrame(p: Page) {
  const frame = p.frameLocator(frameId)
  await visible(frame.locator("body"), ".lg-continue, .lg-el, .lg-text, .lg-btn, [data-qid]").first().waitFor()
  return frame
}
const badges = ".studio-container-chip, [data-part-name], [data-canvas-label], .studio-part-name"
// A pick can replace the iframe between any two Playwright calls. Reacquire
// the document and repeat the whole operation on a navigation/detachment.
async function onCanvas<T>(p: Page, run: (body: Locator) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const frame = await canvasFrame(p)
      return await run(frame.locator("body"))
    } catch (err) {
      if (attempt >= 4 || !/not attached|detached|context was destroyed|navigation|no visitor content|Canvas has no target|Timeout 1500ms/i.test(String(err))) throw err
      await idlePaint(p)
    }
  }
}
async function neutralCanvas(p: Studio, name: string) {
  try {
    await selectPart(p, "Section")
    await p.mouse.move(0, 0)
    await idlePaint(p)
    p.neutral.push(...await canvasFaults(p, true))
    const parts = readContent(p).components as Obj[]
    const title = parts.find(x => x.type === "QuestionHeadline")
    const part = name === "Section" || viewEntries.has(idOf(name)) ? title : parts[1]
    await onCanvas(p, async body => {
      const qid = part?.question_id
      const picked = visible(body, '[data-question-id="' + qid + '"],[data-lg-dyn-id="' + qid + '"]').first()
      const node = await picked.count() ? picked : visible(body, "h1.lg-headline").first()
      await node.scrollIntoViewIfNeeded({ timeout: 1500 })
      const rect = await node.boundingBox({ timeout: 1500 })
      if (!rect || !rect.height || !rect.width) throw Error("no visitor content to point at " + qid)
      await p.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
      await idlePaint(p)
      if (!await node.isVisible()) throw Error("pointed element detached")
    })
    p.neutral.push(...await canvasFaults(p, false))
  } catch (e) { p.neutral.push(String(e)) }
  finally { await p.mouse.move(0, 0) }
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
async function inspect(p: Studio, screen: Screen, width: Width, rule: Rule) {
  const [part, tab, common] = screens[screen], root = regionOf(screen)
  switch (rule) {
    case "Layout": return layout(p, width)
    case "Canvas": {
      const problems = [...p.neutral, ...await canvasFaults(p, part === "Section")]
      check(problems.length === 0, "Canvas", problems)
      return
    }
    case "One place": {
      const items = await settings(p, root)
      await onePlace(p, items, screen)
      const bare = await design.labels(p, root)
      const unique = bare.filter(x => /^(Corners|Top padding|Border width|Entrance|Starts|Spacing|Colour[s]?|Show as|Answers per row|Text colour|Saves to|Headline|Action|Label)$/i.test(x))
      same(design.twice(unique), [], rule)
      return
    }
    case "Side panel": {
      await tabs(p, part === "Section" ? sectionTabs : partTabs, part === "Section")
      await activeTab(p, tab)
      const empty = await entry(p).evaluate((root: any, names: string[]) => {
        const panels = [...root.querySelectorAll("[data-insp-tab]")]
        return names.filter(name => {
          const pane = panels.find(x => x.getAttribute("data-insp-tab") === name)
          return pane && !pane.querySelector("input:enabled,select:enabled,textarea:enabled,button:enabled,a[href],summary,[contenteditable=true]")
        })
      }, await tabNames(p))
      same(empty, [], "Side panel empty tabs")
      const body = visible(area(p), "[data-insp-tab]").first()
      check(await visible(body, "input:enabled,select:enabled,textarea:enabled,button:enabled,a[href],summary").count(), "Side panel empty", await seen(body))
      return
    }
    case "Minimal": {
      await fit(p, root, expanded(screen))
      const words = await seen(p.locator(root))
      if (screen === "panel-style") await required(p, tab, idOf(part))
      else if (screen === "panel-section-all") same((await colourRoles(p)).map(x => x.toLowerCase()).sort(), roleNames, "Minimal section colours")
      else for (const label of common.split("|")) check(words.toLowerCase().includes(label.toLowerCase()), "Minimal missing " + label, words)
      if (screen === "panel-folds") {
        const shut = await visible(area(p), "details:not([open]) > summary, [data-look-tab-toggle][aria-expanded=false]").allInnerTexts()
        same(shut, [], "Minimal folds still closed")
      }
      return
    }
  }
  const findings = (await judge(p, { root })).filter(f => f.rule === rule)
  if (rule === "Words" || rule === "Look")
    for (const says of (await legibility(p, root))[rule]) findings.push({ rule, says })
  if (rule === "Controls") {
    const issues = await choiceProblems(p.locator(root))
    if (root === panel) {
      const { switches, colours } = await detailProblems(p)
      issues.push(...switches, ...colours)
    }
    if (issues.length) findings.push({ rule, says: JSON.stringify(issues) })
  }
  if (root === panel && rule === "Look") {
    const more = await detailProblems(p)
    if (more.type.length) findings.push({ rule, says: JSON.stringify(more.type) })
  }
  same(findings, [], rule)
}
async function proveBreak(p: Studio, screen: Screen, width: Width, rule: Rule, what: string, measure: () => Promise<void>) {
  const singleTab = rule === "Side panel" && await editorTabs(p).count() === 1
  const root = regionOf(screen), description = screen + " " + width + " " + (singleTab ? "empty the only open tab" : what)
  const region = p.locator(root).first()
  if (rule === "Look" || rule === "Words" || rule === "Controls" || rule === "Phone and computer") {
    if (rule === "Controls" && root === panel) {
      // Test the extra colour measurement independently of the generic range break.
      const probes = [
        ['<input value="Theme"><input value="Theme">', "values"],
        ['<i data-insp-swatch style="display:inline-block!important;width:14px!important;height:14px!important;background:black!important"></i><input value="#2FA66A">', "actual"],
      ] as const
      for (const [markup, field] of probes) {
        await region.evaluate((root: any, html) => {
          const probe = root.ownerDocument.createElement("div")
          probe.id = "t115-colour"
          probe.setAttribute("data-insp-type", "color")
          probe.setAttribute("aria-label", "Probe colour")
          probe.style.cssText = "display:block!important;border:1px solid!important;border-radius:7px!important"
          probe.innerHTML = html
          for (const input of probe.querySelectorAll("input"))
            input.style.cssText = "display:inline-block!important;width:75px!important;border:none!important"
          root.prepend(probe)
        }, markup)
        try {
          const red = (await detailProblems(p)).colours.find((x: any) => x.control === "Probe colour" && field in x)
          check(red, rule + " missed colour break", markup)
          extraBreaks.push(rule + " | " + screen + " " + width + " " + markup + " | red: " + JSON.stringify(red))
        } finally { await p.evaluate('document.getElementById("t115-colour")?.remove()') }
      }
    }
    if (rule === "Words" || rule === "Look") {
      const probes = rule === "Words" ? [
        ["unfinished label", '<label>Plans and</label>'],
        ["unfinished label", '<label>Ask before</label>'],
        ["internal name", '<div>ButtonAnswerGroup</div>'],
        ["internal name", '<select><option>q_sample</option></select>'],
        ["milliseconds", '<div>Wait 100ms</div>'],
        ["list option", '<select aria-label="Case probe"><option>Normal</option><option>lowercase</option></select>'],
        ["list option", '<select aria-label="Stored word probe"><option>Brand primary</option></select>'],
      ] : [
        ["jump link", '<button style="background:#fff!important">Rules ›</button>'],
        ["colour in capitals", '<div class="form-group"><label style="text-transform:uppercase!important">Brand</label><input data-screen-role="brand_primary"></div>'],
        ["label not above control", '<div class="form-group"><input><label style="display:block">Label below</label></div>'],
        ["picked contrast below 3:1", '<button aria-pressed="true" style="color:white!important;background:white!important">Faint</button>'],
      ]
      for (const [kind, markup] of probes) {
        await region.evaluate((e: any, html) => {
          const node = e.ownerDocument.createElement("div")
          node.id = "t115-legibility"
          node.innerHTML = html
          e.prepend(node)
        }, markup!)
        try {
          const red = (await legibility(p, "#t115-legibility"))[rule].find(x => x.startsWith(kind!))
          check(red, rule + " missed break", markup)
          extraBreaks.push(rule + " | " + screen + " " + width + " " + markup + " | red: " + red)
        } finally { await p.evaluate('document.getElementById("t115-legibility")?.remove()') }
      }
    }
    const probe = rule === "Words" ? '<p>Read about how to use every possible feature on this screen before you make a choice.</p>'
      : rule === "Look" ? '<button style="background:#ff7700!important">Wrong</button>'
      : rule === "Controls" ? '<input type="range" style="display:block!important;width:120px!important;height:20px!important;opacity:1!important">'
      : '<div style="position:absolute;left:0;top:0;width:2000px;height:10px"></div>'
    const put = '(()=>{const e=document.createElement("div"); e.id="t115-probe";e.innerHTML=' + JSON.stringify(probe) +
      ';document.querySelector(' + JSON.stringify(rule === "Phone and computer" ? "body" : root) + ').prepend(e)})()'
    const undo = 'document.getElementById("t115-probe")?.remove()'
    try {
      check(await design.breakIt(p, { root }, rule, description, put, undo), rule + " missed break", description)
    } finally { await p.evaluate(undo) }
    return
  }
  // breakIt only dispatches rules known to judge. Run the same local measurements
  // against the original and faulted DOM for the other assertions, keeping both logs.
  let undo: () => Promise<unknown>
  if (rule === "Canvas") {
    await onCanvas(p, root => root.evaluate((body: any) => {
      const control = [...body.querySelectorAll("button, input, a, .lg-continue, textarea")].find(e => e.checkVisibility() && e.offsetWidth && e.offsetHeight && !e.closest("[data-selection-chrome]"))
      if (!control) throw Error("Canvas has no target")
      const r = control.getBoundingClientRect(), name = body.ownerDocument.createElement("span")
      name.className = "studio-container-chip studio-container-chip-selected"
      name.id = "t115-badge"
      name.textContent = "Button"
      name.setAttribute("aria-label", "Continue button")
      name.style.cssText = "display:block!important;opacity:1!important;position:fixed!important;background:navy;color:white;z-index:99999;left:" + r.left + "px!important;top:" + r.top + "px!important;width:" + r.width + "px;height:" + r.height + "px"
      body.appendChild(name)
    }))
    undo = () => onCanvas(p, body => body.evaluate((e: any) => e.querySelector("#t115-badge")?.remove()))
  } else if (singleTab) {
    // Empty the real selected pane. A cloned button can be hidden by the
    // inspector and a hidden second pane is not a fault anyone can see.
    const pane = visible(area(p), "[data-insp-tab]").first()
    const saved = await pane.evaluateHandle((e: any) => {
      const fragment = e.ownerDocument.createDocumentFragment()
      while (e.firstChild) fragment.appendChild(e.firstChild)
      // Keep the empty pane painted even in a content-sized layout.
      const gap = e.ownerDocument.createElement("div")
      gap.style.cssText = "display:block!important;height:20px!important"
      e.appendChild(gap)
      return { e, fragment }
    })
    undo = async () => {
      await saved.evaluate(({ e, fragment }) => { e.replaceChildren(fragment) })
      await saved.dispose()
    }
  } else if (rule === "Layout" || rule === "Side panel") {
    const el = rule === "Layout" ? p.locator("#lg-section-save") : editorTabs(p).last()
    const prev = await el.getAttribute("style")
    await el.evaluate((e: any, hide: boolean) => {
      e.style.setProperty("transition", "none", "important")
      if (hide) e.style.setProperty("display", "none", "important")
      else {
        e.style.setProperty("position", "relative", "important")
        e.style.setProperty("top", "45px", "important")
      }
    }, rule === "Layout")
    undo = () => el.evaluate((e: any, old) => old === null ? e.removeAttribute("style") : e.setAttribute("style", old), prev)
  } else if (rule === "Minimal") {
    await region.evaluate((e: any) => {
      const spacer = e.ownerDocument.createElement("div")
      spacer.id = "t115-spacer"
      spacer.style.cssText = "display:block!important;height:950px!important;min-height:950px!important;flex:none!important;grid-column:1/-1!important"
      e.prepend(spacer)
    })
    undo = () => p.evaluate('document.getElementById("t115-spacer")?.remove()')
  } else {
    await region.evaluate((r: any) => {
      const target = [...r.querySelectorAll("[data-insp-control], [data-look-key], [data-insp-save-all], [data-outline-row], [data-screen-role]")].find(e => e.checkVisibility() && e.offsetHeight &&
        !e.matches("[data-insp-pending],[data-insp-readonly]") && !e.querySelector("[data-insp-control],[data-screen-role]"))
      if (!target) throw Error("One place has no setting to duplicate")
      const clone = target.cloneNode(true)
      clone.id = "t115-copy"
      target.after(clone)
    })
    undo = () => p.evaluate('document.getElementById("t115-copy")?.remove()')
  }
  let red = ""
  try {
    await idlePaint(p)
    await measure()
  } catch (error) { red = String(error) } finally { await undo(); await idlePaint(p) }
  check(red.includes(rule) && (!singleTab || red.includes("Side panel empty")) && (rule !== "Canvas" || red.includes("Continue button covers")), rule + " missed break", { description, red })
  extraBreaks.push(rule + " | " + description + " | red: " + red.replaceAll("\n", " "))
}


// Check reachability without applying any edits in the read-only sweep.
// A field behind a closed ancestor, an inert field or a dead fold is not reachable.
async function reachable(p: Studio) {
  const problems = await visible(area(p), "[data-insp-tab]").first().evaluate((root: any) => {
    const controls = [...root.querySelectorAll("input:not([type=hidden]),select,textarea,button,a[href]")]
    const bad: string[] = []
    for (const field of controls) {
      if (!field.checkVisibility({ checkOpacity: true }) || field.disabled || field.readOnly ||
        field.offsetWidth < 2 || field.offsetHeight < 2 || field.tabIndex < 0) continue
      const name = field.getAttribute("aria-label") || field.innerText || field.name
      if (field.closest("[inert]") || (globalThis as any).getComputedStyle(field).pointerEvents === "none")
        bad.push("inert " + name)
      if (field.tagName === "SELECT" && ![...field.options].some(o => !o.disabled && !o.hidden)) bad.push("empty list " + name)
      if (field.tagName === "INPUT" && field.type === "number" && field.min && field.max &&
          Number(field.min) > Number(field.max)) bad.push("impossible range " + name)
    }
    return bad
  })
  same(problems, [], "unreachable settings")
}

