import { afterAll, beforeAll, describe, it } from "vitest"
import { writeFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import * as design from "./helpers/cms-design"

const widths = [1280, 390] as const
type Width = typeof widths[number]
const partTabs = ["Content", "Style", "Animation", "Show when"]
const sectionTabs = ["Content", "Timing", "Show when"]
const screens = {
  "section-layers": ["Choice", "Content", "Layers"],
  "panel-content": ["Button", "Content", "Label|Action"],
  "panel-style": ["Card", "Style", "Background|Border|Shadow|Corners|Position"],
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
  "panel-section-all": ["Section", "Content", "Brand|Cards and pop-ups|Text"],
  "panel-section-timing": ["Section", "Timing", "Move on"],
  "panel-section-when": ["Section", "Show when", "Condition"],
  "panel-save": ["Card", "Style", "Save for all|Cancel"],
} as const
type Screen = keyof typeof screens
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
    caseOf("T115." + task + " row " + n + " " + title, async () => {
      const report = await allParts(width)
      same(report[key], [], title)
    }, 1_800_000)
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
    check(roles.length === 14 && new Set(roles).size === 14 &&
      ["Brand", "Cards and pop-ups", "Text"].every(x => roles.includes(x)), "14 distinct section colours", roles)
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
      let page: Studio
      beforeAll(async () => {
        try { page = await openScreen(width, screen) }
        finally { if (current) await design.picture(current, screen) }
      }, 60_000)
      for (const rule of Object.keys(faults) as Rule[]) {
        caseOf("Design " + rule + " " + screen + " " + width, async () => {
          const measure = () => inspect(page, screen, width, rule)
          await proveBreak(page, screen, width, rule, faults[rule], measure)
          await measure()
        })
      }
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
type Studio = Tab & { place: Place; wide: Width; opening: string; neutral: string[] }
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
  }, sample, id => markOlderEngine(s.db as never, id))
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
    const move = "/dyn/looks-move/" + funnel
    const { token } = await s.send("GET", move + "/compare")
    await s.send("POST", move, { token })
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
async function windowFor(width: Width, place: Place, opening: string) {
  await closeEditor()
  const p = current = Object.assign(await editor(s, width), { place, wide: width, opening, neutral: [] as string[] })
  p.setDefaultTimeout(5_000)
  await p.setViewportSize({ width, height: height(width) })
  await p.route(/\/media\/allparts\/right.webp/, r => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="green"/></svg>' }))
  await load(p)
  return p
}
async function live(width: Width, older = false) {
  return windowFor(width, await makeLive(older), "live")
}
async function pick(width: Width, name: string, tab?: string, probeCanvas = false) {
  const id = idOf(name)
  const p = await windowFor(width, { sec: ids.sections[id]!, quote: ids.quote, funnel: ids.funnel, slug: "" }, id)
  if (probeCanvas) await neutralCanvas(p)
  await selectPart(p, name, tab)
  return p
}
async function reopen(p: Studio) {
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
  await idlePaint(p)
}
async function selectPart(p: Studio, name: string, tab?: string) {
  const id = idOf(name)
  if (name === "Section") {
    await visible(p, "[data-outline-current-section]").first().click()
    await visible(area(p), "[data-insp-entry=section-settings]").first().waitFor()
  } else {
    const qid = String(readContent(p).components[1].question_id)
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
  await idlePaint(p)
  if (tab) await openTab(p, tab)
}
async function openTab(p: Studio, tab: string) {
  await editorTabs(p).filter({ hasText: exact(tab) }).first().click()
  await idlePaint(p)
  await activeTab(p, tab)
}
async function activeTab(p: Studio, tab: string) {
  const picked = await visible(area(p), tabBtn + '[aria-selected=true]').allInnerTexts()
  same(picked.map(x => x.trim()), [tab], "selected tabs")
}
function noSaves(p: Studio) {
  same(stores(p).filter(x => !/\/validate-payload(?:\?|$)/.test(x.path)), [], "unexpected save")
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
  await toggle(p, "Colours")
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
  check(style[0] === "rgb(42, 93, 147)" && style[1] === "0px", "blue Starts link", style)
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
  const writes = stores(p).filter(r => r.path.split("?")[0] === API + "/sections/" + p.place.sec)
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


// Each item is required while the other folds are still shut. Alternatives are spelling variants.
const common: Record<string, [string, string, string?]> = {
  button: ["Label|Action|After", "Look|Width|Position"],
  choice: ["Answers", "Answers per row|Height"], "picture-answers": ["Answers", "Answers per row|Height|Picture"],
  "multi-select": ["Answers", "Answers per row|Height"], "yes-no": ["Saved as", "Look"],
  dropdown: ["Answers", "Look"], number: ["Units", "Size"], slider: ["Min|Max", "Value"],
  date: ["Label", "Look"], email: ["Label", "Look|Fill|Corners"], phone: ["Label", "Look"],
  name: ["First|Last", "Look"], address: ["Boxes/Fields/Address", "Look"], zip: ["Placeholder", "Look"],
  "free-text": ["Label", "Look|Fill|Corners"], amount: ["Label", "Size"], car: ["Source/From", "Answers per row"],
  "tick-box": ["Text/Label", "Surround/Box"], "question-group": ["Questions", "Spacing/Gap"],
  contact: ["Boxes/Fields", "Spacing/Gap"], headline: ["Headline", "Size|Weight"], subheadline: ["Subheadline", "Size|Colour"],
  text: ["Text|Kind", "Size|Alignment/Align|Text colour", "Count up"], highlight: ["Number", "Size", "Count up"],
  trust: ["Text", "Background"], legal: ["Text", "Align"], badge: ["Text", ""], step: ["", ""],
  picture: ["Picture", "Height|Width"], beforeafter: ["Before|After", "Height|Corners"],
  table: ["Rows/Row", "Look"], divider: ["Kind", "Height"], iconlist: ["Items/Item", "Columns"],
  card: ["Inside/Contents", "Background|Card colour|Border|Shadow|Corners|Position"],
  group: ["Inside/Contents", "Direction"], columns: ["Inside/Contents", "Split"], grid: ["Inside/Contents", "Phone"],
  sticky: ["Inside/Contents", "Position|Background"], slides: ["Slides", "Navigation", "Change|Auto"],
  foldout: ["Items", "Title size"], "loading-steps": ["Steps", "Bar colour", "Duration/Draw/Fill time"],
  "ring-loader": ["Fill", "Thickness", "Duration/Draw/Fill time"], "line-chart": ["Start|End", "Shape|Fill", "Duration/Draw"],
  "bars-chart": ["Bars", "Direction|Colour", "Duration/Draw"], cycle: ["Words", "Shape"],
  scale: ["Value|Min|Max", "Track"], rating: ["Stars", "Colour"], reviews: ["Reviews", "Layout"],
  timer: ["Timer/Time", "Digits"], "in-page-progress": ["Steps", "Labels"],
  "answers-table": ["Answers|Back", ""], "answer-toast": ["Message", "Look"], scratch: ["Hidden", "Cover"],
  popup: ["Question|Answers", "Buttons"], "plan-stages": ["Stages", "Tabs"], story: ["Slides", "Look"],
  "plan-cards": ["Offer from|Show", "Layout"], checkout: ["Offer from|Show", "Summary"],
  "exit-offer": ["Headline", "Shape"], "addon-offer": ["Offer from|Show", "Button colour|Width"],
  "create-account": ["Fields", "Fields"], "get-app": ["Links", "Badges"],
}
const questions = new Set("choice picture-answers multi-select yes-no dropdown number slider date email phone name address zip free-text amount car tick-box".split(" "))
async function required(p: Studio, tab: string, part: string) {
  const key = part.replace(/^part-/, "")
  const conf = common[key]
  check(conf, "unlisted kind", key)
  const wanted = conf[partTabs.indexOf(tab)] ?? ""
  const labels = await seen(visible(area(p), "[data-insp-tab]").first())
  const missing = wanted.split("|").filter(x => x && !new RegExp(x.replaceAll("/", "|"), "i").test(labels))
  const present = await entry(p).evaluate((e: any, t: string) => [...e.querySelectorAll('[data-insp-tab="' + t + '"] :is(.form-label,label,[data-part-timing],summary)')]
    .map(x => x.textContent.trim().replace(/\s+/g, " ")).join("\n"), tab)
  const optional = tab === "Content" && questions.has(key) ? ["Saves to", "Required"] :
    tab === "Show when" ? ["Condition", "Required when", "Hide on this screen"] :
    tab === "Animation" ? ["Entrance", "Loop", "Starts"] : []
  for (const label of optional) if (present.includes(label) && !labels.includes(label)) missing.push(label)
  check(!missing.length, "common settings folded or missing", { missing, labels })
  if (tab === "Content" && key === "button") await folded(p, "After", true)
}
async function tabNames(p: Page) { return (await editorTabs(p).allInnerTexts()).map(t => t.trim()) }
async function tabs(p: Studio, allowed: string[], all = false) {
  const names = await tabNames(p)
  const expected = all ? allowed : allowed.filter(n => names.includes(n))
  const findings = await design.judge(p, { root: panel, tabs: expected, tabsAt: panel + " " + tabBtn })
  const edges = await editorTabs(p).evaluateAll((els: any[]) => els.map(e => {
    const r = e.getBoundingClientRect(), outer = e.closest(".studio-cell-inspector").getBoundingClientRect()
    return { top: r.top, left: r.left, right: r.right, height: r.height, panelWidth: outer.width,
      cut: e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1 ||
      e.parentElement.scrollWidth > e.parentElement.clientWidth + 1 || r.left < outer.left - 1 || r.right > outer.right + 1 }
  }))
  check(names.length && !findings.some(f => f.rule === "Side panel" || /tabs in|page scrolls sideways/.test(f.says)) &&
    edges.every((r, i) => !r.cut && (p.wide === 390 || r.panelWidth === 270) && r.top === edges[0]!.top &&
    r.height === edges[0]!.height && (!i || edges[i - 1]!.right <= r.left + 0.5)), "Side panel tabs", { expected, names, edges, findings })
}
async function fit(p: Studio, root: string, expanded: boolean) {
  const size = await p.locator(root).first().evaluate((e: any) => {
    const r = e.getBoundingClientRect()
    const children = [...e.querySelectorAll("*")].filter(el => el.checkVisibility() && el.getBoundingClientRect().height > 1)
    return { top: r.top, height: r.height, bottom: r.bottom, contentHeight: e.scrollHeight, inside: e.clientHeight,
      first: Math.min(...children.map(el => el.getBoundingClientRect().top - r.top + e.scrollTop)) }
  })
  check(size.first < height(p.wide), "Minimal settings start below the window", size)
  if (expanded) return
  const failures = (await design.judge(p, { root, fits: p.wide === 1280 })).filter(x => x.rule === "Minimal")
  check(!failures.length && size.height <= height(p.wide) + 1 && size.contentHeight <= size.inside + 1 &&
    (p.wide === 390 || size.bottom <= 901), "Minimal panel size", { size, failures })
}
async function choiceProblems(root: Locator) {
  return root.evaluate((r: any, selector: string) => {
    const w = globalThis as any, bad: unknown[] = []
    const members = [...r.querySelectorAll(selector)].filter(x => x.checkVisibility() && !x.closest("[data-insp-several], [role=tablist]"))
    for (const g of new Set(members.map(e => e.parentElement))) {
      const nodes = members.filter(x => x.parentElement === g)
      if (nodes.length < 2) continue
      const style = w.getComputedStyle(g)
      const checked = nodes.filter(x => x.matches("[aria-pressed=true],[aria-checked=true]"))
      const states = nodes.map(e => {
        const s = w.getComputedStyle(e)
        return [e.innerText, s.fontSize, s.fontWeight, s.color, s.backgroundColor]
      })
      if (nodes.length > 5 || checked.length !== 1 || style.borderTopWidth !== "1px" || style.borderTopLeftRadius !== "7px" ||
        states.some(x => x[1] !== "10.5px" || x[2] !== "600") || checked.some(x => w.getComputedStyle(x).color !== "rgb(255, 255, 255)" ||
          w.getComputedStyle(x).backgroundColor !== "rgb(27, 58, 92)")) bad.push({ states, border: style.borderTop, radius: style.borderTopLeftRadius })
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
  }, options)
}
async function detailProblems(p: Page) {
  return area(p).evaluate((root: any) => {
    const g = globalThis as any, css = (e: any) => g.getComputedStyle(e)
    const all = (sel: string) => [...root.querySelectorAll(sel)].filter(e => e.checkVisibility({ checkOpacity: true }) && e.getBoundingClientRect().width > 1)
    const type: unknown[] = [], switches: unknown[] = [], colours: unknown[] = []
    for (const e of all("[data-insp-tab-btn],.form-label,[data-design=label],.lbl,summary, .cond :is(select,input), [data-design=condition] :is(select,input), input[type=number]")) {
      const s = css(e), tab = e.matches("[data-insp-tab-btn]"), box = e.matches("select,input")
      if (box ? (s.borderTopWidth !== "0px" && s.borderTopLeftRadius !== "5px" && (e.closest(".cond,[data-design=condition]") || e.offsetWidth < 60)) :
        (s.fontSize !== (tab || e.matches("summary") ? "11px" : "10.5px") || s.fontWeight !== "600" || (tab && s.borderTopLeftRadius !== "6px")))
        type.push([e.innerText || e.getAttribute("aria-label"), s.fontSize, s.fontWeight, s.borderTopLeftRadius])
    }
    for (const el of all('[role=switch],input[type=checkbox]')) {
      const r = el.getBoundingClientRect(), on = el.checked ?? (el.getAttribute("aria-checked") === "true")
      const row = el.closest("label,[data-design=row],.form-group") ?? el.parentElement
      const line = [row, row.parentElement, el.parentElement].some(e => css(e).borderBottomWidth === "1px" && css(e).borderBottomColor === "rgb(238, 241, 246)")
      const outer = row.getBoundingClientRect(), bg = css(el).backgroundColor
      const text = row.innerText.trim()
      if (!text || !line || r.left <= outer.left || Math.abs(outer.right - r.right) > 12 || r.width !== 26 || r.height !== 15 ||
        bg !== (on ? "rgb(27, 58, 92)" : "rgb(207, 214, 225)")) switches.push({ text, line, bg, on, w: r.width, h: r.height, right: outer.right - r.right })
    }
    for (const e of all('[data-screen-role], [data-insp-type=color], [data-look-control=colour], [data-colour-role]')) {
      const container = e.closest("tr,[data-look-key],.form-group") || e
      const hex = [...container.querySelectorAll("input:not([type=color]),[contenteditable=true]")].filter(x => x.checkVisibility() && x.offsetWidth > 1 && /^#[0-9a-f]{6}$/i.test(x.value ?? x.innerText))
      const box = hex[0] && [hex[0], hex[0].parentElement, hex[0].parentElement.parentElement].find(x => css(x).borderTopLeftRadius === "7px" && css(x).borderTopWidth === "1px")
      if (hex.length !== 1 || !box || [...container.querySelectorAll("button,summary")].some(x => x.checkVisibility() && x.getBoundingClientRect().top > box.getBoundingClientRect().bottom + 1))
        colours.push([container.innerText, hex.map(x => x.value), !!box])
    }
    if (/Off theme/i.test(root.innerText)) colours.push("Off theme")
    return { type, switches, colours }
  })
}


import { MAP_ROWS } from "../src/public/leadgen/look/map"
const mapping = new Map(MAP_ROWS.map(row => [row.control, row]))
type Setting = { id: string; label: string; role: string; key: string; path: string; choices: string[] }
async function settings(p: Page, root = panel): Promise<Setting[]> {
  return p.locator(root).first().evaluate((el: any) => {
    const data = JSON.parse(el.ownerDocument.getElementById("lg-inspector-bootstrap")?.textContent || "{}")
    const role = el.querySelector("[data-here-role]")?.value ?? ""
    const rows = "[data-insp-control], [data-look-key], [data-screen-role], [data-setting], [data-insp-save-all], [data-insp-save-cancel], [data-outline-row]"
    const seen = (e: any) => !!e && e.checkVisibility() && e.getBoundingClientRect().height > 1
    return [...el.querySelectorAll(rows)].filter(seen).filter(e => !e.matches("[data-insp-pending],[data-insp-readonly]") &&
      ![...e.querySelectorAll(rows)].some(seen)).map(e => {
      const id = e.getAttribute("data-insp-control") || e.getAttribute("data-setting") || e.getAttribute("data-screen-role") || ""
      const label = e.querySelector(".form-label,legend,label,span:not([data-here-dot])")?.innerText ||
        e.getAttribute("aria-label") || e.innerText.split("\n")[0] || id
      const key = e.getAttribute("data-look-key") || ""
      return { id, label: label.trim(), role: key ? role : "", key,
        path: e.getAttribute("data-path") || data.bindings?.[id]?.path || "",
        choices: [...e.querySelectorAll("[data-insp-option], option, [data-look-chip]")].filter(x =>
          !x.disabled && !x.hidden && (x.tagName === "OPTION" ? seen(x.closest("select")) : seen(x)))
          .map(x => x.getAttribute("data-insp-option") || x.value || x.textContent.trim()) }
    })
  })
}
function onePlace(items: Setting[]) {
  const keys: string[] = []
  for (const item of items) {
    const map = mapping.get(item.id)
    const path = item.path || map?.binding.path
    if (path) keys.push("path " + path)
    for (const owned of map?.binding.owns ?? []) if (owned !== path) keys.push("path " + owned)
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
  check(!duplicates.length, "One place", { duplicates, items: items.map(({ id, label, role, key, path }) => [id, label, role, key, path]) })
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
  await idlePaint(p)
  same(await closed.allInnerTexts(), [], "closed folds")
}
async function foldOrder(p: Studio, order: Set<string>, styles: Set<string>) {
  const folds = await visible(area(p), "summary,button:is([data-insp-fold],[data-fold],[data-design=fold])").evaluateAll((els: any[]) => els.map(e => {
    const s = (globalThis as any).getComputedStyle(e)
    return { label: e.innerText.trim(), open: e.tagName === "SUMMARY" ? e.parentElement.open : e.getAttribute("aria-expanded") === "true",
      style: [s.fontSize, s.fontWeight, s.color, s.borderRadius, s.padding].join("/"),
      enabled: [...e.parentElement.querySelectorAll("input,textarea,select,button,a,summary")].some(x => x !== e && !x.disabled && x.checkVisibility()) }
  }))
  for (const [i, f] of folds.entries()) {
    styles.add(f.style)
    check(f.open && f.enabled && f.label.split(/\s+/).filter((t: string) => /\w/.test(t)).length <= 3 && /\w/.test(f.label), "fold", f)
    for (const next of folds.slice(i + 1)) if (f.label !== next.label) {
      check(!order.has(next.label + "|" + f.label), "reversed folds", [f.label, next.label])
      order.add(f.label + "|" + next.label)
    }
  }
  check(styles.size <= 1, "different fold styles", [...styles])
  const unavailable = await visible(area(p), "[data-insp-pending-note], [data-insp-option-unavailable]").allInnerTexts()
  same(unavailable, [], "unavailable options")
}
type Metric = "fit" | "tabs" | "press" | "type" | "choices" | "switch" | "colour" | "once" | "common" | "folds"
type Report = Record<Metric, string[]>
const cached = new Map<Width, Promise<Report>>()
function allParts(width: Width) {
  if (!cached.has(width)) cached.set(width, sweep(width))
  return cached.get(width)!
}
async function sweep(width: Width) {
  const report: Report = { fit: [], tabs: [], press: [], type: [], choices: [], switch: [], colour: [], once: [], common: [], folds: [] }
  const order = new Map<string, Set<string>>(), styles = new Set<string>()
  let where = ""
  const fail = (key: Metric, issue: unknown) => report[key].push(where + " " + String(issue))
  const attempt = async (key: Metric, fn: () => Promise<unknown>) => {
    try { await fn() } catch (e) { fail(key, e) }
  }
  const measure = async (p: Studio) => {
    const judged = await design.judge(p, { root: panel })
    const extra = await detailProblems(p)
    for (const f of judged) {
      if (f.rule === "Look") fail("type", f.says)
      if (f.rule === "Controls") fail(/switch|checkbox/.test(f.says) ? "switch" : "choices", f.says)
      if (f.rule === "Words" || f.rule === "Phone and computer") fail("folds", f.rule + " " + f.says)
    }
    for (const [key, items] of [["type", extra.type], ["switch", extra.switches], ["colour", extra.colours], ["choices", await choiceProblems(area(p))]] as const)
      if (items.length) fail(key, JSON.stringify(items))
  }
  for (const part of [...samples, "Section"]) {
    const section = part === "Section"
    where = part
    try {
      const p = await pick(width, part)
      const before = stored(p)
      const names = await tabNames(p)
      const row = () => tabs(p, section ? sectionTabs : partTabs, section)
      if (!section) {
        await attempt("fit", row)
        await attempt("common", row)
        const [content, style, anim] = common[part.replace(/^part-/, "")] ?? []
        for (const [i, word] of [content, style, anim].entries()) if (word && !names.includes(partTabs[i]!)) fail("common", "missing tab " + partTabs[i])
      }
      await attempt("tabs", row)
      const items: Setting[] = []
      for (const tab of names) {
        where = part + "/" + tab
        await openTab(p, tab)
        await attempt("press", async () => { await openTab(p, tab); noSaves(p) })
        await changeSettled(p)
        if (!section) {
          await attempt("common", () => fit(p, panel, false))
          await attempt("common", () => required(p, tab, part))
        }
        await unfoldAll(p)
        const body = visible(area(p), "[data-insp-tab]").first()
        const count = await visible(body, "input:not([disabled],[readonly]),select:enabled,textarea:enabled,button:enabled,a[href],[contenteditable=true]").count()
        if (!count) {
          fail("tabs", "empty " + JSON.stringify(await seen(body)))
          if (!section) fail("common", "empty tab")
        }
        await measure(p)
        if (!order.has(tab)) order.set(tab, new Set())
        if (!section) await attempt("folds", () => foldOrder(p, order.get(tab)!, styles))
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
        items.push(...found.filter(x => !x.key))
        if (tab === "Style") {
          const picker = visible(area(p), pickers).first()
          const roles = await picker.locator("option").evaluateAll((list: any[]) => list.map(e => String(e.value)))
          if (!roles.length) items.push(...found.filter(x => x.key))
          for (const role of roles) {
            where = part + "/" + tab + "/" + role
            await selectRole(p, role)
            await unfoldAll(p)
            const groups = visible(area(p), "[data-look-tab-toggle]")
            const total = await groups.count()
            for (let i = 0; i < Math.max(1, total); i++) {
              if (total) { await groups.nth(i).click(); await idlePaint(p) }
              await measure(p)
              const shown = (await settings(p)).filter(x => x.key)
              items.push(...shown)
            }
          }
        }
      }
      where = part
      await attempt("once", async () => {
        onePlace(items)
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
  where = "live Cards"
  await attempt("once", async () => {
    const p = await live(width)
    const before = await record(p, "before")
    for (const target of ["Card 1", "Card 2", "Button"] as const) {
      await targetStyle(p, target)
      await unfoldAll(p)
      onePlace(await settings(p))
    }
    noSaves(p)
    const after = await record(p, "after")
    same(after.store, before.store, "opened live section")
    check(after.image.equals(before.image), "visitor picture changed", [before.styles, after.styles])
  })
  return report
}


// Design proofs share the real loaded page within a screen. No mutations survive a check.
const regionOf = (screen: Screen) => screen === "section-layers" ? layers : screen === "panel-save" ? "[data-insp-live-notice]" : panel
const expanded = (screen: Screen) => ["panel-folds", "panel-section-all", "panel-section-colours"].includes(screen)
async function openScreen(width: Width, screen: Screen) {
  const [part, tab] = screens[screen]
  const p = screen === "panel-save" ? await live(width) : await pick(width, part, tab, true)
  if (screen === "panel-save") {
    await neutralCanvas(p)
    await askTwice(p)
  }
  if (screen === "panel-section-all" || screen === "panel-section-colours") {
    await toggle(p, "Colours")
    if (screen === "panel-section-all") await toggle(p, "All 14 colours")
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
async function neutralCanvas(p: Studio) {
  try {
    await selectPart(p, "Section")
    await p.mouse.move(0, 0)
    await idlePaint(p)
    p.neutral.push(...await canvasFaults(p, true))
    const canvas = await canvasFrame(p)
    const node = visible(canvas.locator("body"), "[data-question-id],.lg-continue").first()
    await node.scrollIntoViewIfNeeded()
    const rect = await node.boundingBox()
    if (!rect) throw Error("no visitor content to point at")
    await p.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
    await idlePaint(p)
    p.neutral.push(...await canvasFaults(p, false))
  } catch (e) { p.neutral.push(String(e)) }
  finally { await p.mouse.move(0, 0) }
}
async function canvasFaults(p: Page, neutral: boolean) {
  const frame = await canvasFrame(p)
  return frame.locator("body").evaluate((root: any, args: [string, boolean]) => {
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
  }, [badges, neutral] as [string, boolean])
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
      onePlace(items)
      const bare = await design.labels(p, root)
      const unique = bare.filter(x => /^(Corners|Top padding|Border width|Entrance|Starts|Spacing|Colour[s]?|Show as|Answers per row|Text colour|Saves to|Headline|Action|Label)$/i.test(x))
      same(design.twice(unique), [], rule)
      return
    }
    case "Side panel": {
      await tabs(p, part === "Section" ? sectionTabs : partTabs, part === "Section")
      await activeTab(p, tab)
      const body = visible(area(p), "[data-insp-tab]").first()
      check(await visible(body, "input:enabled,select:enabled,textarea:enabled,button:enabled,a[href],summary").count(), "Side panel empty", await seen(body))
      return
    }
    case "Minimal": {
      await fit(p, root, expanded(screen))
      const words = await seen(p.locator(root))
      for (const label of common.split("|")) check(words.toLowerCase().includes(label.toLowerCase()), "Minimal missing " + label, words)
      if (screen === "panel-folds") {
        const shut = await visible(area(p), "details:not([open]) > summary, [data-look-tab-toggle][aria-expanded=false]").allInnerTexts()
        same(shut, [], "Minimal folds still closed")
      }
      return
    }
  }
  const findings = (await design.judge(p, { root })).filter(f => f.rule === rule)
  if (rule === "Controls") {
    const issues = await choiceProblems(p.locator(root))
    if (issues.length) findings.push({ rule, says: JSON.stringify(issues) })
  }
  if (root === panel && rule === "Look") {
    const more = await detailProblems(p)
    if (more.type.length) findings.push({ rule, says: JSON.stringify(more.type) })
  }
  same(findings, [], rule)
}
async function proveBreak(p: Studio, screen: Screen, width: Width, rule: Rule, what: string, measure: () => Promise<void>) {
  const root = regionOf(screen), description = screen + " " + width + " " + what
  const region = p.locator(root).first()
  if (rule === "Look" || rule === "Words" || rule === "Controls" || rule === "Phone and computer") {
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
    const frame = await canvasFrame(p)
    await frame.locator("body").evaluate((body: any) => {
      const control = [...body.querySelectorAll("button, input, a, .lg-continue, textarea")].find(e => e.checkVisibility() && e.offsetWidth && e.offsetHeight && !e.closest("[data-selection-chrome]"))
      if (!control) throw Error("Canvas has no target")
      const r = control.getBoundingClientRect(), name = body.ownerDocument.createElement("span")
      name.className = "studio-container-chip studio-container-chip-selected"
      name.id = "t115-badge"
      name.textContent = "Button"
      name.setAttribute("aria-label", "Continue button")
      name.style.cssText = "display:block!important;opacity:1!important;position:fixed!important;background:navy;color:white;z-index:99999;left:" + r.left + "px!important;top:" + r.top + "px!important;width:" + r.width + "px;height:" + r.height + "px"
      body.appendChild(name)
    })
    undo = () => frame.locator("body").evaluate((e: any) => e.querySelector("#t115-badge")?.remove())
  } else if (rule === "Layout" || rule === "Side panel") {
    const el = rule === "Layout" ? p.locator("#lg-section-save") : editorTabs(p).last()
    const prev = await el.getAttribute("style")
    await el.evaluate((e: any, hide: boolean) => hide ? e.style.setProperty("display", "none", "important") :
      e.style.setProperty("transform", "translateY(45px)", "important"), rule === "Layout")
    undo = () => el.evaluate((e: any, old) => old === null ? e.removeAttribute("style") : e.setAttribute("style", old), prev)
  } else if (rule === "Minimal") {
    const style = await p.addStyleTag({ content: root + "::before {content:''!important;display:block!important;height:950px!important;min-height:950px!important;flex:none!important}" })
    undo = () => style.evaluate((e: any) => e.remove())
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
  check(red.includes(rule) && (rule !== "Canvas" || red.includes("Continue button covers")), rule + " missed break", { description, red })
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

