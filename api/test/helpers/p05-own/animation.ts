// Own saves of the settings on an Animation tab.
import type { Locator, Page } from "playwright";
import type { Obj, OwnFamily } from "../dyn-look-p05-asold";

/** How a movement is started and how long it is watched. The clock of the page is stopped: `wait` is page time, not real time. */
export interface Play { act?: (page: Page, root: string) => Promise<void>; wait?: number }

/** The page with a recorder in it: every 50 ms of the page's own clock it writes down what a visitor sees of the part (words, shapes, inline
 *  styles, what is hidden). Names and data attributes count only when
 *  they change after the first 200 ms (a script marks a part that comes in): what stands from the start only says what was set. Movements of the browser itself are written down by WATCH. */
export function recorded(html: string, root: string): string {
  const read = `() => { let out = "";
    for (const own of document.querySelectorAll(${JSON.stringify(root)})) { const box = own.matches("input,select,textarea") && own.closest(".lg-field-boxed,.lg-field") || own;
      for (const el of [box, ...box.querySelectorAll("*")]) { if (/^(SCRIPT|STYLE)$/.test(el.tagName)) continue;
        for (const a of el.attributes) if (/^(d|x|y|x1|x2|y1|y2|cx|cy|r|rx|width|height|points|transform|opacity|visibility|fill|stroke|offset|hidden|stroke-(dasharray|dashoffset|width|opacity)|fill-opacity)$/.test(a.name)) out += a.name + "=" + a.value + ";";
          else if (/^(class|data-)/.test(a.name)) { const k = a.name; let was = first.get(el); const fresh = !was; if (fresh) first.set(el, was = {}); if (fresh || t <= 200) was[k] = a.value; else if (was[k] !== a.value) out += "~" + k + "=" + a.value + ";"; }
        for (const n of el.style || []) if (!n.startsWith("--")) out += n + ":" + el.style.getPropertyValue(n) + ";";
        for (const t of el.childNodes) if (t.nodeType === 3 && t.data.trim()) out += t.data;
        out += "|"; } }
    return out; }`;
  const script = `<script>{ const first = new WeakMap(), list = window.__p05moments = []; let last = "", t = 0; const read = ${read};
    const digest = s => { let a = 7, b = 11; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b + c, 2654435761) ^ (b >>> 13); } return a + "." + b; };
    setInterval(() => { t += 50; const now = digest(read()); if (now !== last) list.push([t, last = now]); }, 50); }</script>`;
  if (!html.includes("<head>")) throw new Error("the page has no head to put the recorder in");
  return html.replace("<head>", () => "<head>" + script);
}

const inside = (root: string, what: string) => `:is(${root}) :is(${what}), :is(${root}):is(${what})`;
const look = (page: Page) => page.evaluate("window.__p05look()");
/** A press where the visitor sees the thing, with nothing over it. Playwright's own wait for a thing to stand still needs the clock that is stopped here. */
async function hit(page: Page, target: Locator): Promise<void> {
  const seen = target.locator("visible=true").first();
  if (!await seen.count()) throw new Error("the visitor can't press it: it is not on the page");
  await seen.scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => {});
  const over = await seen.evaluate(e => { const el = e as any, b = el.getBoundingClientRect(), top = (globalThis as any).document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    return el.disabled ? "it is switched off" : top && (el.contains(top) || top.contains(el)) ? "" : `over it stands ${top?.outerHTML.slice(0, 120)}`; });
  if (over) throw new Error(`the visitor can't press it: ${over}`);
  await seen.click({ force: true, timeout: 5_000 });
  await look(page);
}
const press = (what: string): Play => ({ act: (page, root) => hit(page, page.locator(inside(root, what))) });
/** Continue is pressed with nothing answered. */
const unanswered: Play = { act: page => hit(page, page.locator("[data-lg-continue]")) };
/** The first box a visitor can type in: a number with units hides its own field and shows others beside it. */
const typed = (...values: string[]): Play => ({ act: async page => { for (const [i, value] of values.entries()) { const box = page.locator("input:not([type=hidden]):not([type=checkbox]):not([type=radio])").locator("visible=true").nth(i);
  const whole = await box.getAttribute("type") === "date"; // one field for the whole date, or a box for each piece of it
  await box.fill(whole ? "1990-12-24" : value, { timeout: 5_000 }); await box.press("Tab"); if (whole) break; } await look(page); } });

const QUESTION = /Question$|FieldsGroup$|Grid$|Group$|^TwoButton/;
const mustAnswer = (part: Obj): void => {
  for (const n of [part, ...(part.children ?? []) as Obj[]]) if (n === part || QUESTION.test(n.type)) { if (QUESTION.test(n.type) && n.type !== "QuestionGrid") n.required = true; if (n.props) delete n.props.defaultValue; }
};
const chart = (part: Obj, props: Obj) => { for (const [k, v] of Object.entries(props)) part.props[k] = v && typeof v === "object" && !Array.isArray(v) && part.props[k] ? { ...part.props[k], ...v } : v; };
const dyn = (part: Obj, add: Obj) => { part.props = { ...part.props, dyn: { ...part.props?.dyn, ...structuredClone(add) } }; };
const BARS = [25, 50, 100].map((n, i) => ({ label: `Bar ${i + 1}`, value: { num: n } }));
const onOff = (path: string) => ({ on: [{ path, value: {} }], off: [{ path, value: null }], "sample true": [{ path, value: {} }], "sample false": [{ path, value: null }] });

export const animation: OwnFamily = {
  controls: /\/animation\//,
  content: [
    [/^part-(number|date)\/.*live-line/, { dyn: { live_line: { live_line_under: { title: "Your result", line: "Day 120 of 200" } } } }],
  ],
  forms: {
    "part-trust/animation/logos": [{ type: "LogoStrip", props: { logos: ["One", "Two", "Three"].map(alt => ({ mediaId: "allparts/right.webp", alt })) } }], // offered on a row of logos only
  },
  prepare: [
    [/^part-in-page-progress\//, part => { part.props = { step_names: ["Start", "Review", "Finish"], ...part.props }; }],
    [/^part-(?!tick-box).*\/when-the-answer-is-wrong$/, mustAnswer],
    [/^part-tick-box\//, part => { dyn(part, { tick_box: { must_tick: true } }); delete part.props.defaultValue; }],
    [/^part-bars-chart\//, part => chart(part, { bars: { items: BARS }, fill: { show: "number" } })],
    [/^part-highlight\/animation\/(count-up-(from|time)|several-numbers|speed)$/, part => dyn(part, { count_up: {} })],
    [/^part-highlight\/animation\/gap-between-tiles$/, part => dyn(part, { highlight_style: { tiles_appear: "one_by_one" } })],
    [/^part-highlight\/animation\/several-numbers$/, part => chart(part, { number: { num: 50 }, number_mode: "range", number_to: { num: 150 } })],
    [/^part-plan-cards\/animation\/most-popular-ribbon$/, part => { part.props.most_popular = "plan_a"; }],
    [/^part-iconlist\/animation\/gap-between-items$/, part => dyn(part, { icon_list_style: { ...part.props?.dyn?.icon_list_style, items_appear: "one_by_one" } })],
    [/^part-card\/animation\/gap-between-them$/, part => dyn(part, { limit: { reveal: "one_by_one" } })],
    [/^part-cycle\/animation\/(gap-between-words|lines|lit-words)$/, part => chart(part, { cycle: { reveal: "one_by_one", arrows: true } })],
    [/^part-line-chart\/animation\/hide-running-value-after$/, part => chart(part, { line: { running_value: true } })],
    [/^part-line-chart\/animation\/callout$/, part => chart(part, { line: { callout: { point: "end", text: "Goal" } } })],
    [/^part-rating\/animation\/score-counts-up$/, part => { part.props.score = "4.8"; }],
    [/^part-rating\/animation\/takes$/, part => { part.props.stars_fill = "one_by_one"; }],
    [/^part-reviews\/animation\/more-motion\//, part => { part.props.layout = "carousel"; dyn(part, { show_as: { mode: "slides", autoplay_s: 1 } }); }],
    [/^part-reviews\/animation\/more-motion\/slide-change-takes$/, part => { part.props.dyn.show_as.transition = "fade"; }],
    // The second question of the group appears once the first is answered.
    [/^part-question-group\/animation\/when-a-hidden-question-appears$/, part => { const [a, b] = part.children as Obj[]; b!.conditional = { when: a!.internal_field, op: "eq", value: true }; }],
    [/^part-subheadline\/animation\//, part => { delete part.bind; part.props = { ...part.props, text: "Join 1,250 people" }; }],
    [/^part-text\/animation\/(count-up-|several-)/, part => { delete part.bind; part.props = { ...part.props, text: "From 1,250 people to 3,400 people" }; }],
    [/^part-subheadline\/animation\/count-up-time$/, part => dyn(part, { count_up: {} })],
    [/^part-ring-loader\/animation\/at-100$/, part => chart(part, { end: { num: 100 }, max: { num: 100 }, fill: { show: "number" }, ring: { size: "large" } })], // an empty ring group is an older layout nobody can store
    [/^part-timer\/animation\/bar-that-empties$/, part => { part.props.digits_look = "bar_empties"; }],
  ],
  whole: [/^part-slides\/animation\/slides-move$/],
  first: [
    [/^part-grid\/animation\/gap-between-them$/, [{ name: "one by one", press: [["animation/tiles-appear", "One by one"]] }]],
    [/^part-slides\/animation\/(fade-rise|slide-change-takes)$/, [{ name: "fade", press: [["animation/slide-change", "Fade", "fade"]] }]],
    [/^part-slides\/animation\/time-for-one-full-round-continuous-scroll$/, [{ name: "continuous scroll", press: [["animation/slides-move", "Continuous scroll"]] }]],
    [/^part-text\/animation\/(count-up-from|count-up-time|several-numbers)$/, [{ name: "count up", press: [["animation/count-up-when-shown", "on", true]] }]],
    // A person may type the wait at once ("With the section timing": the editor stores that start with it) or choose the start before it.
    [/^part-(?!create-account).*\/extra-wait-before-it-starts$/, [
      { name: "with the section timing", press: [], values: { 2: [{ path: "props.dyn.motion.delay_s", value: 2 }, { path: "props.dyn.motion.start", value: "delay" }] } },
      { name: "when the part above finishes", press: [["animation/starts", "When the part above finishes"]] }]],
  ],
  values: [
    // A story is always a deck of slides: its default names the deck and no change of its own.
    [/^part-story\/animation\/slide-change$/, { "Funnel default": [{ path: "props.dyn.show_as.mode", value: "slides" }, { path: "props.dyn.show_as.transition", value: null }] }],
    // The gap beside "One by one" stands at 0.3 on the panel, and a press stores what the panel shows.
    [/^part-card\/animation\/parts-inside-appear$/, { "One by one": [{ path: "props.dyn.limit.reveal", value: "one_by_one" }, { path: "props.dyn.limit.gap_s", value: 0.3 }],
      "All at once": [{ path: "props.dyn.limit.reveal", value: null }, { path: "props.dyn.limit.gap_s", value: null }] }],
    [/^part-reviews\/animation\/more-motion\/slide-change$/, { "Funnel default": [{ path: "props.dyn.show_as.transition", value: null }], Fade: [{ path: "props.dyn.show_as.transition", value: "fade" }],
      "Slide across": [{ path: "props.dyn.show_as.transition", value: "across" }], "Leave upward": [{ path: "props.dyn.show_as.transition", value: "up" }] }],
    [/^part-reviews\/animation\/more-motion\/slide-change-takes$/, { 2: [{ path: "props.dyn.show_as.transition_s", value: 0.5 }], 32: [{ path: "props.dyn.show_as.transition_s", value: 1 }] }],
    [/^part-reviews\/animation\/more-motion\/next-card-peeks-in$/, { on: [{ path: "props.dyn.show_as.peek", value: true }], off: [{ path: "props.dyn.show_as.peek", value: null }] }],
    [/\/(count-up-when-shown|numbers-count-up-with-the-bars|number-counts-up-with-the-marker|score-counts-up)$/, onOff("props.dyn.count_up")],
  ],
  set: [[/^part-((highlight|text)\/animation\/count-up-when-shown|reviews\/animation\/more-motion\/next-card-peeks-in)$/, async (at, option) => { const box = at.locator("input[type=checkbox]").first(), want = option === "on";
    if (await box.isChecked() === want) return null;
    await box.setChecked(want, { force: true });
    return async () => await box.isChecked() === want ? null : "the switch shows the other value"; }]],
  plays: [
    [/\/when-the-answer-is-wrong$/, unanswered],
    [/^part-number\/.*live-line/, typed("50")],
    [/^part-date\/.*live-line/, typed("12", "24", "1990")],
    [/^part-question-group\/animation\/when-a-hidden-question-appears$/, press('[data-lg-choice="true"]')],
    [/^part-car\/animation\/when-an-answer-is-picked$/, press("[data-lg-choice]")],
    [/^part-tick-box\/animation\/when-ticked$/, press("[data-l2-tick],[data-lg-choice],label,input")],
    [/^part-plan-cards\/animation\/when-a-plan-is-picked$/, press('[data-l9-plan][aria-checked="false"]')],
    [/^part-timer\/animation\/last-minute$/, { wait: 70_000 }], // the sample counts 125 seconds
    [/^part-line-chart\/animation\/hide-running-value-after$/, { wait: 121_000 }],
    [/./, {}],
  ],
};
