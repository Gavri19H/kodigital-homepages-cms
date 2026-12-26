/**
 * T18.1 - "Edit a copy": nothing lost, nothing half typed.
 * One section stands in two live funnels, A and B, each on a page of its own. The section editor is
 * opened from funnel A, "Edit a copy" is pressed in the yellow line and funnel A is chosen.
 * Row numbers are those of the task's table. Row 8 (the original and funnel B are as before) is
 * checked in the stored data after every other row, by `asBefore`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startEditor, type Editor, type World } from './helpers/dyn-t18-editor'

const LONG = 240_000
let world: World

beforeAll(async () => { world = await startEditor() }, LONG)
afterAll(async () => { await world?.stop() }, LONG)

/** What stood in the two texts when A was chosen, and what is typed after it. */
const HEAD = 'Which roof do you have today'
const SUB = 'Two short questions, then your price'
const LATE_HEAD = ' LATEHEAD'
const LATE_SUB = ' LATESUB'

/** Runs one row on a fresh pair of funnels; row 8 closes it, also when the row itself is wrong. */
async function row(name: string, body: (e: Editor) => Promise<void>, atTheEnd = true, how: Parameters<World['open']>[1] = {}) {
  const e = await world.open(name, how)
  const wrong: string[] = []
  try {
    await body(e)
  } catch (error) {
    wrong.push(String((error as Error).message ?? error))
    await e.picture(`${name}-wrong`).catch(() => undefined)
  }
  try {
    if (atTheEnd) await asBefore(e)
  } catch (error) {
    wrong.push(`ROW 8 after ${name}: ${(error as Error).message}`)
  } finally {
    await e.close()
  }
  if (wrong.length) throw new Error(wrong.join('\n---\n'))
}

/** Row 8. */
async function asBefore(e: Editor) {
  await e.quiet()
  const now = await e.stored()
  expect(now.original, 'the original section in the store').toEqual(e.before.original)
  expect.soft(now.funnelB, 'funnel B in the store').toEqual(e.before.funnelB)
  // Every record of the quote that names the original's screen, or another screen of B: entry by entry.
  for (const area of new Set([...Object.keys(e.before.settings), ...Object.keys(now.settings)]))
    expect.soft(now.settings[area], `ROW 8: the quote's stored settings, area ${area}`).toEqual(e.before.settings[area])
  console.log('the copy\'s own screen settings:', JSON.stringify(now.copyScreen))
}

/** The one copy, as stored. */
async function theCopy(e: Editor) {
  const copies = await e.copies()
  expect(copies.length, 'copies made').toBe(1)
  return copies[0]!
}

/** While `held` is held: at least 5 seconds of real typing in both texts; none may be taken (null: no way to the field). */
async function typeWhileHeld(e: Editor, held: { since: number }) {
  const says = await e.saysWorking()
  console.log('while held it says:', says)
  const sub = await e.typeInto('sub', LATE_SUB)
  const head = await e.typeInto('head', LATE_HEAD)
  while (Date.now() - held.since < 5_000) await e.keys('x')
  return { says, head, sub }
}

async function copyHoldsWhatWasChosen(e: Editor) {
  await e.copyOpened()
  const copy = await theCopy(e)
  expect.soft(copy.head, 'headline stored in the copy').toBe(HEAD)
  expect.soft(copy.sub, 'subline stored in the copy').toBe(SUB)
  expect.soft(await e.shown('head'), 'headline shown in the copy').toBe(HEAD)
  expect.soft(await e.shown('sub'), 'subline shown in the copy').toBe(SUB)
  await e.reload()
  expect.soft(await e.shown('head'), 'headline after a reload').toBe(HEAD)
  expect.soft(await e.shown('sub'), 'subline after a reload').toBe(SUB)
}

describe('T18.1 Edit a copy: changed before, typed during', () => {
  it('proof: this browser does ask before leaving when a page setting is unsaved', () => row('proof', async (e) => {
    await e.changeFrame()
    const asked = await e.tryToLeave()
    expect(asked, 'questions of the browser').toEqual(['beforeunload'])
  }), LONG)

  it('row 1: typing goes on while the copy is being made', () => row('row1', async (e) => {
    await e.write('head', HEAD)
    await e.write('sub', SUB)
    const making = e.hold('making')
    await e.chooseA()
    const seen = await typeWhileHeld(e, await making.came)
    await e.picture('row1-held')
    making.letGo()
    await copyHoldsWhatWasChosen(e)
    expect.soft(seen.says, 'the page says that it is working').not.toBe('')
    expect.soft([null, HEAD], 'headline takes no typing').toContain(seen.head)
    expect.soft([null, SUB], 'subline takes no typing').toContain(seen.sub)
  }), LONG)

  it('row 2: typing goes on while the text is being stored into the copy', () => row('row2', async (e) => {
    await e.write('head', HEAD)
    await e.write('sub', SUB)
    const storing = e.hold('storing')
    await e.chooseA()
    const seen = await typeWhileHeld(e, await storing.came)
    await e.picture('row2-held')
    storing.letGo()
    await copyHoldsWhatWasChosen(e)
    expect.soft(seen.says, 'the page says that it is working').not.toBe('')
    expect.soft([null, HEAD], 'headline takes no typing').toContain(seen.head)
    expect.soft([null, SUB], 'subline takes no typing').toContain(seen.sub)
  }), LONG)

  it('row 3: with an unsaved frame setting the text is in the copy and the browser asks', () => row('row3', async (e) => {
    await e.write('head', HEAD)
    await e.changeFrame()
    e.answerLeaving('stay')
    await e.chooseA()
    await e.askedOrGone()
    // Read at the moment of the question: the text is safe before anybody answers it.
    expect.soft((await theCopy(e)).head, 'headline in the copy').toBe(HEAD)
    expect.soft(e.questions(), 'questions of the browser before the page goes').toEqual(['beforeunload'])
  }), LONG)

  it('row 4: the person stays; Save names funnel A only, stores the frame, later text goes into the copy', () => row('row4', async (e) => {
    await e.write('head', HEAD)
    await e.changeFrame()
    e.answerLeaving('stay')
    await e.chooseA()
    await e.askedOrGone()
    expect(e.questions(), 'the browser asked, so there is a staying').toEqual(['beforeunload'])
    await e.write('sub', 'Typed after staying')
    expect.soft(await e.shown('sub'), 'the field takes typing again').toBe('Typed after staying')
    await e.picture('row4-stayed')
    const question = await e.save()
    expect.soft(question, 'the live question names funnel A').toContain(e.names.a)
    expect.soft(question, 'the live question does not name funnel B').not.toContain(e.names.b)
    const copy = await theCopy(e)
    expect.soft(copy.head, 'headline in the copy').toBe(HEAD)
    expect.soft(copy.sub, 'text changed after staying, in the copy').toBe('Typed after staying')
    expect.soft((await e.stored()).frameA, 'the frame setting of page A in the store').toBe(e.frameChosen)
  }), LONG)

  it('row 4: after staying the same setting is changed again; Save stores the last value, for the copy only', () => row('row4-again', async (e) => {
    await e.write('head', HEAD)
    await e.changeFrame()
    e.answerLeaving('stay')
    await e.chooseA()
    await e.askedOrGone()
    expect(e.questions(), 'the browser asked, so there is a staying').toEqual(['beforeunload'])
    await e.changeFrame('4')
    const question = await e.save()
    expect.soft(question, 'the live question names funnel A').toContain(e.names.a)
    expect.soft(question, 'the live question does not name funnel B').not.toContain(e.names.b)
    expect.soft((await theCopy(e)).head, 'headline in the copy').toBe(HEAD)
    expect.soft((await e.stored()).frameA, 'the last value, stored for the copy').toBe('4')
  }), LONG)

  it('row 4: the original has an address name of its own; the frame is stored for the copy, the address stays', () => row('row4-address', async (e) => {
    await e.changeFrame()
    e.answerLeaving('stay')
    await e.chooseA()
    await e.askedOrGone()
    expect(e.questions(), 'the browser asked, so there is a staying').toEqual(['beforeunload'])
    await e.save()
    const screens = (await e.stored()).settings.flow?.screens ?? []
    expect.soft((await e.stored()).frameA, 'the frame setting, stored for the copy').toBe(e.frameChosen)
    expect.soft(screens.map((s: { address?: string }) => s.address).filter(Boolean), 'the address of the original').toEqual(['roof'])
    const said = (await e.stored()).frameA === e.frameChosen ? '' : await e.saysNotStored()
    console.log('row4-address says:', said)
  }, true, { address: 'roof' }), LONG)

  // Opened from funnel A, and the copy is made for funnel B, which stands in another quote. What waits belongs to a record of
  // A's quote: that one keeps every entry (rows 4 and 8), and nothing is lost without a word (X97 (13)).
  for (const what of ['counter number', 'progress setting'] as const) it(`rows 4 and 8: funnel B of another quote is chosen with a ${what} waiting; A's quote is as before`, () => row(`other-quote-${what.split(' ')[0]}`, async (e) => {
    const before = e.sideOfA()
    await (what === 'counter number' ? e.changeFrame() : e.changeProgress())
    const waits = await e.waiting()
    expect(waits, 'a change is waiting').not.toBe('')
    e.answerLeaving('stay')
    await e.chooseA({ other: true })
    await e.askedOrGone()
    expect.soft(e.questions(), 'questions of the browser').toEqual(['beforeunload'])
    if (e.questions().length) await e.save()
    const copy = await theCopy(e)
    const ofB = JSON.stringify(e.settingsOfB())
    const said = ofB.includes(copy.id) ? '' : await e.saysNotStored()
    await e.picture(`other-quote-${what.split(' ')[0]}-saved`)
    console.log('other quote,', waits, '| stored in the quote of B:', ofB, '| says:', said)
    if (!ofB.includes(copy.id)) expect.soft(said, 'Save says what was not stored').not.toBe('')
    await e.quiet()
    const now = e.sideOfA()
    expect.soft(now.original, 'the original section').toEqual(before.original)
    expect.soft(now.funnelA, 'funnel A').toEqual(before.funnelA)
    for (const area of new Set([...Object.keys(before.settings), ...Object.keys(now.settings)]))
      expect.soft(now.settings[area], `the settings of A's quote, area ${area}`).toEqual(before.settings[area])
  }, false, { otherQuote: true }), LONG)

  // A task of its own: the copy holds what stood there, its settings for this one screen included.
  it('the copy takes the original\'s screen settings along', () => row('copy-settings', async (e) => {
    const { section: _, ...own } = e.before.settings.flow.screens[0]
    expect(own, 'set-up: the original has screen settings').toEqual({ counter_number: 2, logo_align: 'left', report_name: 'Roof' })
    await e.chooseA()
    await e.copyOpened()
    const copy = await theCopy(e)
    expect((await e.stored()).copyScreen, 'the screen settings of the copy').toEqual({ section: copy.id, ...own })
  }), LONG)

  it('row 5: making the copy is refused; fields stay, a second press makes one copy', () => row('row5', async (e) => {
    await e.write('head', HEAD)
    await e.write('sub', SUB)
    const refusal = e.refuseOnce('making')
    await e.chooseA()
    await refusal.answered
    const said = await e.saysRefused()
    console.log('row5 says:', said)
    expect.soft(said, 'the page says that it did not work').not.toBe('')
    await e.picture('row5-refused')
    expect.soft(await e.shown('head'), 'headline kept').toBe(HEAD)
    expect.soft(await e.shown('sub'), 'subline kept').toBe(SUB)
    expect.soft((await e.copies()).length, 'copies after the refusal').toBe(0)
    await e.write('sub', 'Typed after the refusal')
    expect.soft(await e.shown('sub'), 'the field can be typed in').toBe('Typed after the refusal')
    await e.chooseA()
    await e.copyOpened()
    const copy = await theCopy(e)
    expect.soft(copy.head).toBe(HEAD)
    expect.soft(copy.sub).toBe('Typed after the refusal')
  }), LONG)

  // Save after a refusal stores into the shared section, as Save always does there; row 8 is
  // therefore checked before that Save and not after it.
  it('row 5: making the copy is refused; Save works', () => row('row5-save', async (e) => {
    await e.write('head', HEAD)
    const refusal = e.refuseOnce('making')
    await e.chooseA()
    await refusal.answered
    await e.saysRefused()
    await asBefore(e)
    const question = await e.save()
    expect.soft(question, 'the live question').not.toBe('')
    expect.soft((await e.stored()).originalHead, 'headline stored by Save').toBe(HEAD)
    expect.soft((await e.copies()).length, 'copies').toBe(0)
  }, false), LONG)

  it('row 6: funnel A pressed twice within 300 ms makes one copy', () => row('row6', async (e) => {
    await e.write('head', HEAD)
    const making = e.hold('making')
    const gap = await e.chooseA({ twice: true })
    expect(gap, 'milliseconds between the two presses').toBeLessThan(300)
    await making.came
    making.letGo()
    await e.copyOpened()
    await e.quiet()
    expect.soft(making.count(), 'requests that make a copy').toBe(1)
    expect((await theCopy(e)).head).toBe(HEAD)
  }), LONG)

  it('row 7: nothing changed, the copy opens without a question', () => row('row7', async (e) => {
    await e.chooseA()
    await e.copyOpened()
    expect(e.questions(), 'questions of the browser').toEqual([])
    await theCopy(e)
  }), LONG)
})
