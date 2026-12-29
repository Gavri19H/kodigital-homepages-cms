// T336. One route through the inspector, with the paint target and prerequisites next to each control.
import { exactWait } from "./page-ready";
import { it } from "vitest";
import { API } from "./t39-stage";
import { editor, funnelRow, type Page, type Frame } from "./t41-stage";
import { world, type Obj } from "./dyn-t226-page";
import { drawn, TimedRow, WAIT } from "./dyn-t336-waits";
import { settle } from "./dyn-t247-pieces";
import { carrier, setup, type View } from "./dyn-t309-table";
import { IconRow, node, OWN, pick, picked, plain, say, setting, THEME } from "./dyn-t333";

type Sample = (props: Obj) => void;
type Press = "picked" | "bands";
type Colour = {
  id: string; part: string; control: string; path: string; sample: Sample;
  selector: string; property: string; press?: Press; theme?: boolean;
};
const field = "props.dyn.field_appearance.";
const chart = "props.dyn.chart.";
const plans = "props.plan_cards_look.";
const answer = "props.dyn.answer_style.";
const bg = "background-color";
const cards = "button[data-lg-choice]";
const band = cards + " > .lg-card-title";
const bar = "[data-lg-step-track] > span";
const keep: Sample = () => {};
const number: Sample = p => {
  // world() deliberately takes the units off Number. Restore the two-button switch, proxy and suffix.
  p.dyn = {
    units: { pair: "custom", start: "a", custom: { a: "m", b: "cm", factor: 100 } },
    field_appearance: { look: "underline", underline_weight: 4, unit_position: "below" }, live_value: true,
  };
};
const pictures: Sample = p => {
  p.dyn.answer_style = { look: "photo_band" };
};
const slider: Sample = p => { delete p.dyn.slider_look; }; // Keep the number in sight even at rest.
const cycle: Sample = p => {
  // Neither the travelling glow nor the lit state should cover the base colours.
  for (const n of p.cycle.nodes) n.lit = { never: true };
  p.cycle.words_sit = "pills";
  delete p.cycle.repeat;
};
const line: Sample = p => {
  Object.assign(p.line, { area: true, gradient: true, point_labels: "bubble", point_markers: "ring" });
  delete p.line.travelling_dot;
  delete p.line.running_value;
  delete p.dyn.chart.running_hide_s;
};
const loading: Sample = p => { p.bars.order = "together"; delete p.steps_not_started; };
const ribbon: Sample = p => { p.items.plan_b.ribbon = "Most popular"; p.picked_first = "plan_b"; };
const row = (id: string, part: string, slug: string, path: string, sample: Sample,
  selector: string, property: string, press?: Press): Colour =>
  ({ id: "T336." + id, part, control: "part-" + part + "/style/" + slug, path, sample, selector, property, press });

const table = [
  row("1-1", "checkout", "discount-and-save-colour", "props.summary_look.discount_save_colour",
    p => { p.picked_first = "plan_a"; p.show.summary = true; p.show_save_line = true; },
    "[data-l9-discount] [data-l9-amount], [data-l9-save]", "color"),
  row("1-2", "number", "underline-colour", field + "underline_colour", number, ".l2-digits input.lg-input", "border-bottom-color"),
  row("1-3", "plan-cards", "old-price-colour", plans + "crossed_colour",
    p => { p.picked_first = "plan_a"; p.plan_cards_look.crossed = "strike_colour"; },
    "[data-l9-plan] [data-l9-crossed]", "color"),
  row("1-4", "plan-cards", "ribbon-colour", plans + "ribbon_colour", ribbon,
    '[data-l9-plan]:is([aria-checked=true],[aria-selected=true]) [data-l9-popular]', bg),

  row("2-5", "dropdown", "box-fill", field + "box_fill", keep, "select.lg-dropdown", bg),
  row("2-6", "multi-select", "picked-answer-colour", "props.dyn.multi_style.picked_colour", keep,
    ".lg-card-multi", "border-top-color", "picked"),
  row("2-7", "number", "live-value-colour", field + "live_value_colour", number, "[data-l2-live-value]", "color"),
  row("2-8", "number", "selected-unit-background", field + "switch_active", number, "[data-l2-unit][aria-pressed=true]", bg),
  row("2-9", "number", "switch-background", field + "switch_fill", number, "[data-l2-units]", bg),
  row("2-10", "number", "unit-label-colour", field + "unit_colour", number, ".l2-unit-label", "color"),
  { ...row("2-11", "picture-answers", "band-colour-when-picked", "dyn.card_look.selected_band", keep, band, bg, "picked"), theme: true },
  row("2-12", "picture-answers", "label-band-colour", answer + "band_colour", pictures, band, bg, "bands"),
  row("2-13", "picture-answers", "picked-answer-colour", answer + "picked_colour", pictures, cards, "border-top-color", "picked"),
  row("2-14", "slider", "handle-and-icon-colour", field + "icon_colour", slider, ".lg-range-handle", bg),
  row("2-15", "slider", "number-colour", field + "number_colour", slider, ".lg-range-value,.lg-range-handle-value", "color"),
  row("2-16", "tick-box", "linked-words-colour", "props.dyn.binary_look.link_role", p => {
    p.yesLabel = "Read the Terms";
    p.dyn.linked_words = { links: [{ words: "Terms", url: "/terms" }] };
  }, ".l2-tick-label [data-l2-link]", "color"),

  row("3-17", "addon-offer", "badge-colour", plans + "badge_colour", keep, "[data-l9-badge]", bg),
  row("3-18", "addon-offer", "badge-text-colour", plans + "badge_text_colour", keep, "[data-l9-badge]", "color"),
  row("3-19", "addon-offer", "skip-colour", "props.addon_look.skip_colour", keep, "[data-l9-skip]", "color"),
  row("3-20", "cycle", "line-colour", chart + "cycle_line_colour", cycle, "svg > path[stroke]", "stroke"),
  row("3-21", "cycle", "pill-fill", chart + "pill_fill", cycle, "svg ~ span", bg),
  row("3-22", "line-chart", "end-colour", chart + "line_end_colour", line, 'path[stroke*="-stroke"]', "stroke:last"),
  row("3-23", "line-chart", "end-marker-colour", chart + "line_end_marker_colour", line, 'circle[r="3.5"]:last-of-type', "stroke"),
  row("3-24", "line-chart", "fill-end-colour", chart + "fill_end_colour", line, 'path[fill*="-fill"]', "fill:last"),
  row("3-25", "line-chart", "fill-start-colour", chart + "fill_start_colour", line, 'path[fill*="-fill"]', "fill:first"),
  row("3-26", "line-chart", "middle-colour", chart + "line_middle_colour", line, 'path[stroke*="-stroke"]', "stroke:middle"),
  row("3-27", "line-chart", "point-tag-colour", chart + "point_tag_colour", line, "[data-lg-dyn-line-point-bubble] rect", "fill"),
  row("3-28", "loading-steps", "bar-colour", "design_overrides.featureColor", loading, bar, "background-image:first"),
  row("3-29", "loading-steps", "bar-end-colour", "props.bar_end_colour", loading, bar, "background-image:last"),
  row("3-30", "ring-loader", "track-colour", chart + "ring_track_colour", p => {
    p.end.num = 55;
    delete p.ring.animation;
    delete p.dyn.chart.ring_repeat;
  }, "svg > circle[stroke-width]:first-of-type", "stroke"),
  row("3-31", "timer", "background", "props.dyn.timer_face.background", keep, "[data-lg-timer]", bg),
];

const get = (o: Obj, path: string): any => path.split(".").reduce((a, k) => a?.[k], o);
function set(o: Obj, path: string, value?: string) {
  const keys = path.split(".");
  const key = keys.pop()!;
  const parent = keys.reduce((a, k) => a[k] ??= {}, o);
  if (value !== undefined) parent[key] = value;
  else {
    delete parent[key];
    while (keys.length && !Object.keys(get(o, keys.join("."))).length) {
      const last = keys.pop()!;
      delete (keys.length ? get(o, keys.join(".")) : o)[last];
    }
  }
}

function sample(c: Colour, body: Obj, old?: string) {
  const part = node(body), p = part.props;
  c.sample(p);
  if (c.part === "picture-answers") {
    // Auto height leaves room for the title below the 120px picture.
    delete p.dyn.choice_look?.card_height;
    // The fixture's wash clears the selected title background and conflicts with Outline.
    delete p.selected_marker;
    delete p.dyn.answer_motion;
    if (c.theme) delete p.dyn.answer_style;
    else if (c.path === answer + "picked_colour") p.dyn.answer_style.picked = "outline";
  }
  // The script-free canvas paints the authored default. The visitor will choose the other answer.
  if (c.press) {
    p.defaultValue = c.part === "multi-select" ? [part.choices[0].value] : part.choices[0].value;
  }
  if (!c.theme) set(part, c.path, old);
  if (!old) return;
  // Exercise older records where another widget has also written the same group.
  if (c.part === "dropdown") p.dyn.field_appearance.look = "arrow";
  if (c.sample === pictures) {
    for (const choice of part.choices) choice.subtitle = "More about " + choice.label;
    p.dyn.answer_style.subtitles = false;
  }
  if (c.part === "tick-box") body.content_json.components[1] = {
    type: "CardPanel", question_id: "terms_card", props: {}, children: [part],
  };
}
const component = (body: Obj) => {
  const part = node(body);
  return (part.type === "CardPanel" ? part.children[0] : part) as Obj;
};

type Paint = { ink: string[]; other: string[]; problems: string[] };
const chosen = ':is(.lg-selected,[aria-checked=true],[data-selected=true])';
// Read computed paint on the visible objects. Follow the path's actual paint server, never an unused definition.
const probe = (c: Colour, q: string, visitor: boolean) => `(()=>{
  const {part, selector, property, press} = ${JSON.stringify(c)};
  const q = ${JSON.stringify(q)}, visitor = ${visitor}, selected = '${chosen}';
  const hit = [], other = [], problems = [];
  const [prop, stop] = property.split(':');
  const css = e => getComputedStyle(e);
  const visible = (e, paint = prop) => {
    if (!e.checkVisibility({opacityProperty:true,visibilityProperty:true})) return false;
    // Scrolling a hidden overflow box programmatically can reveal a title a visitor cannot reach.
    const locked = [];
    for (let item=e; item; item=item.ownerDocument.defaultView.frameElement) {
      const win = item.ownerDocument.defaultView;
      for (let a=item.parentElement; a; a=a.parentElement) {
        const s = win.getComputedStyle(a);
        if (s.overflowX==='hidden') locked.push([a,'scrollLeft',a.scrollLeft]);
        if (s.overflowY==='hidden') locked.push([a,'scrollTop',a.scrollTop]);
      }
    }
    e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
    for (const [a,key,value] of locked) a[key] = value;
    const b = e.getBoundingClientRect();
    if (!(b.width && b.height) && !(paint==='stroke' && (b.width || b.height))) return false;
    let {left,top,right,bottom} = b;
    // A straight SVG stroke can have a zero-width or zero-height geometry box.
    if (paint==='stroke') {
      const half = parseFloat(css(e).strokeWidth)/2;
      if (!b.width) { left-=half; right+=half; }
      if (!b.height) { top-=half; bottom+=half; }
    }
    const clips = v => ['hidden','clip','scroll','auto'].includes(v);
    let scaleX = 1, scaleY = 1;
    for (let item=e; item;) {
      const win = item.ownerDocument.defaultView;
      for (let a=item.parentElement; a && a!==item.ownerDocument.documentElement; a=a.parentElement) {
        const s = win.getComputedStyle(a);
        if (!clips(s.overflowX) && !clips(s.overflowY)) continue;
        const box = a.getBoundingClientRect();
        const sx = a.offsetWidth ? box.width/a.offsetWidth : 1, sy = a.offsetHeight ? box.height/a.offsetHeight : 1;
        const x = box.left + a.clientLeft*sx, y = box.top + a.clientTop*sy;
        if (clips(s.overflowX)) { left=Math.max(left,x); right=Math.min(right,x+a.clientWidth*sx); }
        if (clips(s.overflowY)) { top=Math.max(top,y); bottom=Math.min(bottom,y+a.clientHeight*sy); }
      }
      left=Math.max(left,0); right=Math.min(right,win.innerWidth);
      top=Math.max(top,0); bottom=Math.min(bottom,win.innerHeight);
      item = win.frameElement;
      if (!item) break;
      // Map the clipped canvas box into the editor, including preview scaling.
      const frame = item.getBoundingClientRect();
      const sx = frame.width/item.offsetWidth, sy = frame.height/item.offsetHeight;
      scaleX *= sx; scaleY *= sy;
      const x = frame.left + item.clientLeft*sx, y = frame.top + item.clientTop*sy;
      left=x+left*sx; right=x+right*sx; top=y+top*sy; bottom=y+bottom*sy;
    }
    // Convert only the surviving rectangle back to page pixels.
    const w = scaleX>0 ? Math.max(0,right-left)/scaleX : 0;
    const h = scaleY>0 ? Math.max(0,bottom-top)/scaleY : 0;
    const thin = paint==='stroke' || paint.startsWith('border-') || part==='loading-steps';
    if (w>0 && h>0 && (thin ? Math.max(w,h) : Math.min(w,h))>=4) return true;
    problems.push((w>0 && h>0 ? 'too small (minimum 4 px)' : 'drawn, but cut off') +
      ': visible size '+w+' x '+h+' page px for '+selector);
    return false;
  };
  const owner = document.querySelector('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');
  if (!owner) problems.push('missing part '+q);
  // Number paints its proxy beside the native input. All samples have just one part of their kind.
  const root = part==='number' ? owner?.parentElement : owner;
  const nodes = root ? [root,...root.querySelectorAll(selector)].filter(e=>e.matches(selector) && visible(e)) : [];
  const paint = e => {
    const style = css(e), value = style.getPropertyValue(prop);
    if (prop.startsWith('border-') && parseFloat(style.getPropertyValue(prop.replace('color','width'))) <= 0)
      problems.push('no visible border');
    if (prop==='color' && !e.textContent.trim()) problems.push('no words or amount');
    if (!stop) return value;
    if (prop==='background-image') {
      // Without an end colour the whole bar is a solid fill.
      if (value==='none') return style.backgroundColor;
      const stops = value.match(/rgba?\\([^)]+\\)/g) || [];
      if (stops.length!==2 || !value.startsWith('linear-gradient(')) problems.push('unexpected paint '+value);
      return stops[stop==='first'?0:1];
    }
    const id = value.split('#')[1]?.split(/["')]/)[0];
    const gradient = id && document.getElementById(decodeURIComponent(id));
    const stops = gradient ? [...gradient.querySelectorAll('stop')] : [];
    if (stops.length<2) { problems.push('missing gradient '+value); return ''; }
    const colours = stops.map(s=>css(s).stopColor);
    if (stop==='middle') {
      // The untouched line blends directly from start to end. Record both actual endpoints then.
      if (stops.length===2) return 'blend '+colours.join(' to ');
      if (stops.length!==3 || stops[1].offset.baseVal!==0.5) problems.push('wrong middle offset');
      return colours[1];
    }
    return stop==='first' ? colours[0] : colours.at(-1);
  };
  for (const e of nodes) {
    const card = press && e.closest('button[data-lg-choice]');
    if (press && !card) problems.push('no answer button');
    if (part==='picture-answers' && e===card) {
      const title = card.querySelector('.lg-card-title');
      if (!title || !visible(title,'background-color')) problems.push('missing visible label band');
    }
    if (card && card.matches(selected) && card.dataset.lgChoice !== (visitor?'option_2':'option_1'))
      problems.push('wrong answer selected '+card.dataset.lgChoice);
    (card && !card.matches(selected) ? other : hit).push(paint(e));
  }
  if (!hit.length && !problems.length) problems.push('nothing of it is drawn: '+selector);
  if (press && (hit.length!==1 || other.length!==1)) problems.push('need one picked and one unpicked');
  if (part==='checkout' && (!nodes.some(e=>e.matches('[data-l9-save]')) || !nodes.some(e=>e.closest('[data-l9-discount]'))))
    problems.push('need both discount amount and saving');
  if (part==='cycle' && nodes.length!==3) problems.push('need three cycle parts');
  if (selector.includes('point-bubble') && nodes.length!==2) problems.push('need both point tags');
  if (part==='loading-steps' && nodes.length!==2) problems.push('need both bars');
  if ([...hit,...other].some(v=>!v || v==='none')) problems.push('missing computed colour');
  return {ink:hit, other, problems};
})()`;

const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v) ?? "undefined")
  .replace(/[\r\n|]+/g, " ");
class Report {
  wrong: string[] = [];
  constructor(readonly c: Colour) {}
  log(step: string, where: string, want: unknown, saw: unknown, why = "") {
    // A probe can fail even in FIND336, when there is no expected colour to compare.
    if (saw && typeof saw === "object" && "problems" in saw && Array.isArray(saw.problems) && saw.problems.length)
      why = [saw.problems.join(", ") || "paint probe failed", why].filter(Boolean).join(", ");
    const line = ["T336", this.c.id, step, where, want, saw, why ? "WRONG: " + why : "ok"].map(show).join(" | ");
    say(line);
    if (why) this.wrong.push(line);
  }
  async try<T>(step: string, where: string, want: string, fn: () => Promise<T>) {
    try { return await fn(); }
    catch (err) {
      const why = /^(canvas|visitor) /.test(where) ? "nothing of it could be read" : "could not complete step";
      this.log(step, where, want, String(err), why);
      return undefined;
    }
  }
}

const themeRGB: Record<string, string> = { error: THEME.error, success: THEME.success,
  brand_primary: "rgb(31, 78, 121)", accent: THEME.accent };
const own = OWN.own;
const cssOf = (v: string) => v === own ? OWN.drawn : themeRGB[v]!;
const clean = "default";
const find = process.env.FIND336 === "1";

// A transition can start on the next style flush, including on the answer just deselected.
export async function stablePaint<T>(at: Frame | Page, label: string, read: () => Promise<T>, ready: (value: T) => boolean): Promise<T> {
  const canvas = !("mouse" in at);
  const page = "mouse" in at ? at : at.page();
  await page.mouse.move(-1, -1);
  const start = Date.now(), history: string[] = [];
  let previous: string | undefined, matched: number | undefined;
  try {
    for (;;) {
      let value: T;
      try {
        await at.evaluate(`(()=>{
          document.activeElement?.blur?.();
          for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
        })()`);
        value = await read();
      } catch (err) {
        if (!canvas || !/execution context was destroyed|cannot find context/i.test(String(err))) throw err;
        history.push((Date.now() - start) + "ms redrawing");
        if (Date.now() - start >= WAIT || matched !== undefined) throw err;
        continue;
      }
      const ms = Date.now() - start, current = JSON.stringify(value);
      const same = current === previous;
      if (!same) history.push(ms + "ms " + current);
      previous = current;
      if (matched === undefined && ms > WAIT) throw new Error("paint deadline exceeded");
      if (ready(value)) {
        if (!canvas && same) return value;
        if (canvas) {
          matched ??= ms;
          if (ms - matched >= 2000) {
            say("T336 " + label + " matched in " + matched + "ms, confirmed at " + ms + "ms");
            return value;
          }
        }
      } else if (matched !== undefined) throw new Error("colour did not hold");
      const until = matched === undefined ? WAIT : matched + 2000;
      await exactWait(page, Math.max(1, Math.min(80, until - ms)));
    }
  } catch (err) {
    throw new Error(label + " at " + (Date.now() - start) + "ms: " + err + " — " + history.join(" → "));
  }
}

async function readPaint(at: Frame | Page, c: Colour, q: string, visitor: boolean, label: string, matches: (v: Paint) => boolean): Promise<Paint> {
  if (visitor && c.press && !find) {
    const grid = at.locator('[data-question-id="' + q + '"]');
    const first = grid.locator('[data-lg-choice="option_1"]');
    const next = grid.locator('[data-lg-choice="option_2"]');
    if (c.part === "multi-select" && await first.evaluate((e: any, s) => e.matches(s), chosen)) await first.click();
    if (c.part === "multi-select" && await next.evaluate((e: any, s) => e.matches(s), chosen)) await next.click();
    await next.click();
    await at.evaluate('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))');
  }
  const script = probe(c, q, visitor && !find);
  // Visitor packs (offers, charts, units) can finish mounting after the section itself.
  if (!visitor) await drawn((at as Frame).page());
  return stablePaint(at, label, () => at.evaluate(script) as Promise<Paint>, result => !result.problems.length && matches(result));
}

class ColourRow extends TimedRow {
  report!: Report;
  get c() { return this.report.c; }
  override get controlId() { return this.c.control; }
  get themePath() { return "/themes/" + funnelRow(this.w.s, this.f.funnel).theme.theme_id; }
  get funnelPath() { return "/funnels/" + this.f.funnel + "/theme"; }
  async themeBand(value?: string) {
    // Remove the fixture's accent selection. The theme row uses the theme's band.
    const card_look = { label: this.c.theme ? "band" : "plain", ...(value && { selected_band: value }) };
    await this.w.s.send("PATCH", this.themePath, { dyn: { card_look } });
  }
  async prepare() {
    if (this.part === "picture-answers") await this.themeBand();
    if (this.c.theme) {
      const path = this.themePath;
      this.mine = (method, url) => method === "PATCH" && url === API + path ||
        method === "PUT" && url === API + this.funnelPath;
    }
    // Make the fixture's existing $8 price on plan_a a sale. An introductory Stripe price
    // would hide the $10 comparison until the provider verified the regular charge.
    if (this.part === "checkout" || this.c.path === plans + "crossed_colour")
      this.w.s.db.prepare("UPDATE leadgen_dyn_price_lists SET kind='sale' WHERE key='exit_offer'").run();
    await this.start(false);
    await this.report.try("open", "panel", this.controlId, () => this.open());
  }

  async panel() {
    if (!await this.control.count()) await this.open();
    await this.control.first().waitFor({ state: "visible" });
    return this.control;
  }
  async describe() {
    const visible = await this.control.count();
    const rows = await this.p.locator('[data-insp-control="' + this.controlId + '"]').evaluateAll((els: any[]) =>
      els.map(e => ({
        label: (e.querySelector(".form-label")?.textContent || e.querySelector("select")?.getAttribute("aria-label") || "").trim(),
        options: Array.from(e.querySelectorAll("option"), (opt: any) => [opt.value, opt.textContent]),
        picked: e.querySelector("select")?.value, own: !!e.querySelector('input[type="color"]'),
      })));
    this.report.log("open", "panel", this.controlId, { visible, rows }, visible === 1 ? "" : "expected one visible control");
  }
  async checkPanel(step: string, value: string) {
    return this.report.try(step, "panel", value, async () => {
      const field = await this.panel();
      const list = field.locator("select").first();
      const absent = await list.locator("option:checked").evaluate((o: any) => o.hasAttribute("data-insp-absent"));
      const actual = absent ? clean : await picked(this);
      const ok = actual === value;
      this.report.log(step, "panel", value, actual, ok ? "" : "wrong selection");
      return ok;
    });
  }
  async width(width: number) {
    if (width === this.size) return;
    await this.p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await settle(this.p);
  }
  async choose(step: string, value: string, width: number) {
    await this.report.try(step, "panel", value, async () => {
      await this.width(width);
      const field = await this.panel();
      if (value === clean) {
        const list = field.locator("select").first();
        const absent = list.locator("option[data-insp-absent]");
        await list.selectOption(await absent.evaluate((o: any) => ({ value: o.value })));
        await settle(this.p);
      } else await pick(this, value);
    });
    return this.checkPanel(step + " " + width, value);
  }
  async history(action: "undo" | "redo", value: string) {
    const where = "panel " + this.size;
    const expectation = "Undo and Redo stay disabled after the pick";
    const pressed = await this.report.try(action, where, this.c.theme ? expectation : value, async () => {
      const menu = this.p.locator('[data-studio-topbar] details.builder-context');
      const toggle = menu.locator('summary[title="More actions"]');
      const button = menu.locator('[data-studio-act="' + action + '"]');
      if (await menu.getAttribute("open") === null) await toggle.click();
      try {
        await button.waitFor({ state: "visible" });
        if (!this.c.theme) await button.click({ trial: true });
        const disabled = await button.isDisabled();
        if (this.c.theme) {
          this.report.log(action, where, expectation, disabled ? "disabled" : "enabled",
            disabled ? "" : action + " enabled for a theme edit");
          return disabled;
        }
        if (disabled) {
          const name = action === "undo" ? "Undo" : "Redo";
          this.report.log(action, where, "enabled", "disabled", name + " is disabled");
          return false;
        }
        await button.click();
        return true;
      } finally {
        if (await menu.getAttribute("open") !== null) await toggle.click();
        await settle(this.p);
      }
    });
    const matches = await this.checkPanel(action, value);
    return pressed && matches;
  }

  storedBody(): Obj {
    // Read the stored bytes, including empty groups that a projected response might omit.
    const row = this.w.s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(this.f.id) as Obj;
    return { content_json: JSON.parse(row.content_json) };
  }
  async readStore() {
    const part = component(this.storedBody());
    const records: Record<string, Obj> = { part };
    if (this.c.theme) {
      records.theme = (await this.w.s.send("GET", this.themePath)).item;
      records.funnel = (await this.w.s.send("GET", this.funnelPath)).own ?? {};
    }
    return records;
  }
  initial?: Record<string, Obj>;
  async checkStore(step: string, value: string) {
    const path = this.c.path, leaf = path.split(".").at(-1)!;
    const wanted = value === clean ? "absent" : value;
    return this.report.try(step, "store", path + " " + wanted, async () => {
      const records = await this.readStore();
      this.initial ??= records;
      const found: Obj = {}, problems: string[] = [];
      for (const [source, obj] of Object.entries(records)) {
        const before = this.initial[source]!;
        const target = this.c.theme ? source !== "part" : source === "part";
        function walk(group: Obj, prefix: string) {
          for (const [k, v] of Object.entries(group)) {
            const at = prefix + k;
            if (v && typeof v === "object") {
              if (path.startsWith(at + ".") && !Object.keys(v).length) problems.push("empty " + source + "." + at);
              walk(v, at + ".");
            } else {
              const colour = typeof v === "string" ? plain(v) : v;
              // Look for the key elsewhere, and for a second write under a different key (including look overrides).
              const changed = get(before, at) !== v;
              if (at === path || k === leaf && changed ||
                  changed && typeof colour === "string" && (colour === own || Object.hasOwn(themeRGB, colour))) {
                found[source + "." + at] = v;
                if (!target || at !== path) problems.push("unexpected colour at " + source + "." + at);
              }
            }
          }
        }
        walk(obj, "");
      }
      const values = Object.values(found);
      if (value === clean ? values.length : values.length !== 1 || values[0] !== value)
        problems.push(value === clean ? "colour left behind" : "expected exactly one stored choice");
      this.report.log(step, "store", path + " " + wanted, found, problems.join(", "));
      return records;
    });
  }

  before = new Map<string, Paint>();
  phase = "before";
  expected?: string;
  override async measure(at: Page | Frame, where: string): Promise<View> {
    const old = this.before.get(where), expected = this.expected;
    const ink = expected && expected !== clean ? cssOf(expected) : "";
    const want = !expected ? this.c.selector + " " + this.c.property : expected === clean ? old :
      this.c.press === "picked" ? { picked: ink, unpicked: old?.other } : ink;
    const compare = (actual: Paint) => {
      const problems: string[] = [];
      if (!expected) return problems;
      if (expected === clean) {
        if (!old?.ink.length || JSON.stringify(old) !== JSON.stringify(actual)) problems.push("did not return to before");
        return problems;
      }
      if (!actual.ink.every(v => v === ink)) problems.push("wrong " + this.c.property);
      if (old?.ink.length && actual.ink.length !== old.ink.length) problems.push("different number of targets");
      if (this.c.press === "bands" && actual.other.some(v => v !== ink)) problems.push("not every band changed");
      if (this.c.press === "picked" && (actual.other.includes(ink) || JSON.stringify(old?.other) !== JSON.stringify(actual.other)))
        problems.push("unpicked answer must stay as before");
      return problems;
    };
    const actual = await readPaint(at, this.c, this.f.q, where.startsWith("visitor"),
      this.c.id + " " + this.phase + " " + where + " expected " + show(want), v => !compare(v).length);
    if (!expected) this.before.set(where, actual);
    this.report.log(this.phase, where, want, actual, compare(actual).join(", "));
    // Row.visit and Row.canvas call this hook for the measurement. The geometry result isn't used here.
    return {} as View;
  }
  async draw(step: string, value?: string) {
    this.phase = step;
    this.expected = value;
    const widths = this.size === 390 ? [1280, 390] : [390, 1280];
    const run = (kind: "visitor" | "canvas", width: number) =>
      this.report.try(step, kind + " " + width, this.c.selector, async () => {
        if (kind === "canvas") return this.canvas(width);
        await this.visit(width);
      });
    // Each visitor has an independent browser context. Both canvas sizes share the one editor.
    await Promise.all([run("visitor", 390), run("visitor", 1280), (async () => {
      for (const width of widths) await run("canvas", width);
    })()]);
  }

  async persist(step: string, value: string) {
    const at = this.replies.asked.length;
    await this.report.try(step, "panel", "Save", async () => {
      await this.save(false);
      this.report.log(step, "panel", "Save", this.replies.asked.slice(at).map(s => [s.path, s.status]));
    });
    if (step === "theme role" || step === "own") await this.draw(step + " saved", value);
    await this.report.try(step + " reload", "panel", this.controlId, () => this.reload());
    await this.checkPanel(step + " reload", value);
    const stored = await this.checkStore(step + " reload", value);
    await this.draw(step + " reload", value);
    return stored;
  }

  async reset(before: Record<string, Obj> | undefined) {
    const field = await this.panel();
    const button = field.getByRole("button", { name: /^Reset\b/i })
      .or(field.locator("[data-look-reset],[data-insp-reset]")).filter({ visible: true });
    if (!await button.count()) {
      this.report.log("Reset", "panel", "if present", "no Reset beside this setting");
      return;
    }
    await button.click();
    await settle(this.p);
    await this.checkPanel("Reset", clean);
    const after = await this.persist("Reset", clean);
    if (!before || !after) throw new Error("cannot compare neighbours");
    const expected = structuredClone(before);
    for (const o of Object.values(expected)) if (get(o, this.c.path) !== undefined) set(o, this.c.path);
    const changes = differences(expected, after);
    this.report.log("Reset neighbours", "store", "only " + this.c.path + " removed", changes,
      changes.length ? "Reset changed other settings or left the colour" : "");
  }

  async older(previous: string, replacement: string) {
    const body = structuredClone(this.f.clean);
    sample(this.c, body, previous);
    if (this.c.theme) await this.themeBand(previous);
    else {
      // An older document must arrive intact, without a modern Save moving or pruning its fields.
      this.w.s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?")
        .run(JSON.stringify(body.content_json), this.f.id);
    }
    this.body = body;
    await this.width(1280);
    await this.report.try("open older", "panel", previous, () => this.reload());
    const seeded = await this.checkStore("older", previous);
    await this.checkPanel("older", previous);
    await this.draw("older", previous);
    await this.choose("replace", replacement, 1280);
    await this.checkHistory(previous, replacement);
    const saved = await this.persist("replace", replacement);
    if (seeded && saved) {
      const keys = this.part === "dropdown" ? [field + "look"] :
        this.c.sample === pictures ? [answer + "look", answer + "subtitles"] :
        this.part === "tick-box" ? ["props.dyn.linked_words", "props.dyn.tick_box"] : [];
      for (const path of keys) {
        const was = get(seeded.part!, path), now = get(saved.part!, path);
        this.report.log("replace keep " + path, "store", was, now,
          was === undefined || differences(was, now).length ? "other setting lost" : "");
      }
      if (this.part === "tick-box") {
        const type = node(await this.f.read()).type;
        this.report.log("replace keep card", "store", "CardPanel", type, type === "CardPanel" ? "" : "card lost");
      }
    }
    await this.report.try("Reset", "panel", clean, () => this.reset(saved));
  }

  async checkHistory(previous: string, value: string) {
    await this.history("undo", this.c.theme ? value : previous);
    const restored = await this.history("redo", value);
    if (!this.c.theme && !restored) await this.choose("retry after failed Redo", value, 1280);
  }

  async checkThemeReturn(value: string) {
    await this.choose("pick before local reset", value, 1280);
    // Make a separate part edit after checking history. Leave it unsaved throughout.
    const labelBand = new class extends IconRow {
      override get controlId() { return "part-picture-answers/style/label-band-colour"; }
    }(this.w, this.part, this.setting, this.f, this.p);
    const list = labelBand.control.locator("select").first();
    const stored = () => get(component(this.storedBody()), answer + "band_colour");
    const before = stored();
    const initial = await picked(labelBand);
    const offered: string[] = await list.locator("option:enabled:not([data-insp-absent])")
      .evaluateAll((options: any[]) => options.map(option => String(option.value)));
    const change = offered.find(role => Object.hasOwn(themeRGB, role) &&
      role !== initial && role !== before && role !== value);
    if (!change) throw new Error("no alternate label band colour in " + show(offered));
    await pick(labelBand, change);
    if (await picked(labelBand) !== change || stored() !== before) throw new Error("need an unsaved label band colour");
    await this.checkPanel("before local reset", value);
    await this.choose("local reset", clean, 1280);
    const actual = { panel: await picked(labelBand), stored: stored() };
    this.report.log("local reset", "part label band colour", { panel: change, stored: before }, actual,
      actual.panel === change && actual.stored === before ? "" : "unsaved part change lost or saved");
  }

  async exercise() {
    await this.prepare();
    await this.describe();
    if (find) { await this.draw("find"); return; }
    await this.checkStore("before", clean);
    await this.checkPanel("before", clean);
    await this.draw("before");
    const painted = Array.from(this.before.values()).flatMap(p => [...p.ink, ...p.other]);
    const roles = Object.keys(themeRGB).filter(role => !painted.some(v => v?.includes(cssOf(role))));
    if (roles.length < 2) throw new Error("need two distinct roles outside " + show(painted));
    const first = roles[0]!, second = roles[1]!;
    this.report.log("choose roles", "panel", "two different from before", [first, second]);
    await this.choose("theme role", first, 1280);
    await this.checkHistory(clean, first);
    await this.persist("theme role", first);
    await this.choose("own", own, 390);
    await this.persist("own", own);
    await this.choose("back", clean, 1280);
    await this.persist("back", clean);
    await this.report.try("older", "store", first, () => this.older(first, second));
    if (this.c.theme) await this.checkThemeReturn(first);
  }
}

function differences(a: any, b: any, path = ""): string[] {
  if (a === b) return [];
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return [path];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].flatMap(k => differences(a[k], b[k], path ? path + "." + k : k));
}

async function run(c: Colour) {
  const report = new Report(c);
  await report.try("case", "panel", c.control, async () => {
    const w = await world([carrier(c.part)]);
    let r: ColourRow | undefined;
    try {
      const config = setting({ task: c.id, slug: c.control.split("/").at(-1)!, parts: [c.part],
        prepare: (_, body) => sample(c, body) });
      r = new ColourRow(w, c.part, config, await setup(w, c.part), await editor(w.s, 1280));
      r.report = report;
      await r.exercise();
    } finally {
      for (const v of r?.visitors.values() ?? []) await v.context().close().catch(() => {});
      await w.close();
    }
  });
  if (!find && report.wrong.length) throw new Error(report.wrong.join("\n"));
}

export function colours336(task: 1 | 2 | 3) {
  const only = process.env.ONLY336?.split(",").map(s => s.trim()).filter(Boolean);
  for (const c of table) {
    if (!c.id.startsWith("T336." + task + "-")) continue;
    it.skipIf(!!only?.length && !only.includes(c.id))(c.id + " " + c.control, () => run(c), 240_000);
  }
}
