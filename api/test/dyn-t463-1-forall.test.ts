import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { API, editSection, type Stage, type Tab } from "./helpers/t39-stage";
import { go_on, stored, text, type Obj } from "./helpers/t41-stage";
import { answers, at, edit, fixture, line, lost, mark, name, openAt, otherWindow, panel,
  part, ready, same, save, saved, settle, stands, tab, textField, writes } from "./helpers/dyn-t359-a";
import { CLASH, NO, stage, visible, top, fixture as barFixture, part as barPart } from "./helpers/dyn-t359-b";
import { history } from "./helpers/dyn-t359-e";
import { design } from "./helpers/dyn-t371-a";
import { picture } from "./helpers/cms-design";

const sample = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")
  .replaceAll("option_1", "short").replaceAll("option_2", "long").replaceAll("field_allparts_", "answer")
  .replaceAll("q_allparts_next_", "continue").replaceAll("q_allparts_", "prompt"));
const all = (p: Tab) => visible(p, "[data-insp-save-all]");
const label = "Other window", draft = "Evening shore";
type View = "Answers table" | "Answer toast";

// T115 makeLive(false), with a separate database per row.
async function live(s: Stage, width: number, view?: View) {
  const title = "Morning plan 1", tags = { activity: "Sample", vertical: "Sample" };
  const card = (id: string, props: Obj) => ({ type: "CardPanel", question_id: id, props, children: [text(id + "_text", "Safe")] });
  const first = card("first_card", { background: "wash", radius: "md", shadow: "sm", padding: "s", dyn: { card_border: "accent" } });
  const id = await s.section(title, [text("line", "A short line"), first, card("second_card", {}),
    { ...go_on("next"), design_overrides: { corners: "pill" } }], tags);
  const last = await s.section("Finish 1", [text("done", "Done"), go_on("finish")], tags);
  const made = await s.send("POST", "/quotes", { quote_name:title, funnel_name:title, activity:tags.activity, verticals:[tags.vertical], status:"active" });
  const quote = made.public_id ?? made.quote.public_id, funnel = made.funnels[0].public_id, variant = made.funnels[0].variants[0].public_id;
  await s.pages(variant, [id, last]);
  const move = "/dyn/looks-move/" + funnel;
  const { token } = await s.send("GET", move + "/compare");
  await s.send("POST", move, { token });
  const theme = await s.send("POST", "/themes", { ...sample.theme, name:title, looks:{ info_card:{ "box.border.width":2 } } });
  await s.send("PUT", "/funnels/" + funnel + "/theme", { theme_json: { theme_id: theme.item.id } });
  s.link("one", quote, "morning-1");
  const entry = view === "Answers table" ? "part-answers-table" : "part-answer-toast";
  if (view) {
    const choice = structuredClone(sample.screens.find((x: Obj) => x.entry === entry).section.content_json.components[1]);
    for (let i = 3; i <= 20; i++) {
      const value = "length_" + i;
      choice.choices.push({ label:i + " m", value, analytics_id:value });
      choice.props.dyn.choice_units.labels[value] = i * 100 + " cm";
      if (view === "Answer toast") choice.props.dyn.after_answer.messages[value] = { text:i + " m" };
    }
    s.db.prepare("UPDATE leadgen_sections SET content_json=json_set(content_json,'$.components[2]',json(?)) WHERE public_id=?")
      .run(JSON.stringify(choice), id);
  } else {
    const second = await s.send("POST", "/quotes", { quote_name:"Lake", funnel_name:"Lake", activity:tags.activity, verticals:[tags.vertical], status:"active" });
    const f = second.funnels[0];
    await s.pages(f.variants[0].public_id, [id]);
    const change = "/dyn/looks-move/" + f.public_id;
    await s.send("POST", change, {token:(await s.send("GET", change + "/compare")).token});
    s.link("two", second.public_id ?? second.quote.public_id, "lake");
  }
  const url = editSection(id, quote), path = API + "/sections/" + id;
  const mine = (m: string, u: string) => m === "PATCH" && u === path;
  let a!: Awaited<ReturnType<typeof answers>>;
  const refusal = { status:500 };
  const p = await openAt(s, url, width, ready, async q => {
    a = await answers(s, q, mine, () => Response.json({ error:"private error" }, refusal));
  });
  p.setDefaultTimeout(15000);
  const sectionName = () => (s.db.prepare("SELECT section_name FROM leadgen_sections WHERE public_id=?").get(id) as Obj).section_name;
  return { s, width, p, title, id, quote, url, path, mine, a, entry, sectionName, refusal };
}
type Trial = Awaited<ReturnType<typeof live>>;

function row(width: number, key: string, title: string, run: (t: Trial) => Promise<void>, view?: View) {
  it(key + " " + title, async () => {
    const s = await stage();
    let t: Trial | undefined;
    try {
      t = await live(s, width, view);
      await run(t);
      console.log("CASE", key, width, "RIGHT", title);
    } catch (e) {
      if (t) {
        await picture(t.p, key + "-failure");
        console.log(key, width, JSON.stringify({ errors:t.p.said, writes:t.a.asked.map(w => w.status) }));
      }
      throw e;
    } finally {
      try { await t?.p.unrouteAll({behavior:"wait"}); }
      finally { await s.close(); }
    }
  }, 120000);
}

// A retry can finish in this document or replace it. Arm the load listener before the press.
async function outcome(p: Tab, press: () => Promise<void | number>, mode: "question" | "retry" | "write" = "write") {
  let loaded = false;
  const onLoad = () => { loaded = true; };
  p.on("load", onLoad);
  try {
    const status = await press();
    // The new document can show Saved. before its load event.
    if (status === 200) await expect.poll(() => loaded, {timeout:15000, message:"Save for all must reload"}).toBe(true);
    const messages = mode === "write" ? [CLASH, saved, NO, lost] : [CLASH, saved];
    let result = "";
    await expect.poll(async () => {
      if (loaded) return result = "load";
      if (mode === "question" && await all(p).count()) return result = "question";
      for (const words of messages) if (await line(p, words).count()) return result = words;
      if (mode === "retry" && await save(p).isEnabled()) return result = "ready";
      return "";
    }, { timeout:15000 }).not.toBe("");
    if (loaded) {
      await at(p, ready).waitFor();
      await settle(p);
      return "load";
    }
    await settle(p);
    if (mode === "retry" && await line(p, CLASH).count()) return CLASH;
    return result;
  } finally { p.off("load", onLoad); }
}

async function reading(t: Trial, view: View) {
  const { s, p, path, id, a, width, url, mine, entry, sectionName } = t;
  const choice = () => stored(s, id).components[2];
  const read = () => choice().choices[0].label;
  const original = read(), table = view === "Answers table";
  const value = choice().choices[0].value;
  const ownStored = () => table ? sectionName() : choice().props.dyn.after_answer.messages[value]?.text;
  await name(p).fill("Morning lake 1");
  await mark(p);
  a.way = "lost";
  await save(p).click();
  await all(p).click();
  await line(p, lost).waitFor();
  same("stored before loss", sectionName(), "Morning lake 1");
  same("only a conditional name write", a.asked.map(w => [w.status, !!w.match, JSON.parse(w.body)]), [[200, true, {section_name:"Morning lake 1"}]]);
  await otherWindow(s, url, width, ready, mine, async () => {}, async q => {
    const status = await q.evaluate(async ({path, label}) => {
      const response = await fetch(path);
      const {content_json} = await response.json() as Obj;
      content_json.components[2].choices[0].label = label;
      return (await fetch(path, { method:"PATCH", headers:{"Content-Type":"application/json","If-Match":response.headers.get("etag")!},
        body:JSON.stringify({content_json}) })).status;
    }, {path, label});
    same("other window", status, 200);
  });
  const before = read();
  const previous = ownStored();
  same("before retry", before, label);
  let release!: () => void, held = false;
  const gate = new Promise<void>(done => { release = done; });
  await p.route(u => u.pathname === path, async route => {
    const r = route.request();
    if (r.method() !== "GET") return route.fallback();
    const reply = await s.ask(path + new URL(r.url()).search, { method:"GET", headers:r.headers() });
    held = true;
    await gate;
    await route.fulfill({status:reply.status, headers:Object.fromEntries(reply.headers), body:await reply.text()});
  });
  try {
    await save(p).click();
    await all(p).click();
    await expect.poll(() => held).toBe(true);
    if (table) await name(p).fill(draft);
    const parent = at(p, '[data-outline-qid="' + choice().question_id + '"] [data-outline-row]');
    const nested = at(p, panel + ' [data-insp-entry="' + entry + '"]');
    const field = at(nested, table ? '[data-choice-field="label"]' : 'textarea[data-l2="after-message"]');
    const openRow = async () => {
      if (!await nested.isVisible()) {
        await parent.click();
        await at(p, panel + ' [data-insp-entry="part-choice"]').waitFor();
        if (await parent.getAttribute("aria-expanded") === "false") await parent.locator("..").locator("[data-outline-toggle]").click();
        await at(p, '[data-outline-view="' + entry + '"]').click();
        await nested.waitFor();
      }
      await tab(p, "Content");
      await at(p, panel).evaluate(openFolds);
      await field.waitFor();
    };
    await openRow();
    await field.click();
    if (!table) await field.fill(draft);
    await settle(p);
    const shown = async () => {
      if (!await field.isVisible()) await openRow();
      return { name:await name(p).inputValue(), field:await field.inputValue() };
    };
    const own = {name:table ? draft : "Morning lake 1", field:table ? label : draft};
    same("own draft", await shown(), {...own, field:table ? original : draft});
    const retry = await outcome(p, async () => {
      const response = p.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === "GET");
      release();
      await (await response).finished();
    }, "retry");
    // The retry confirms the earlier name. Words typed while reading are still a draft.
    await mark(p);
    const after = read(), afterOwn = ownStored();
    const during = table ? await name(p).inputValue() : (await shown()).field;
    same("retry leaves my draft without a conflict", [retry, during, await line(p, CLASH).count()], ["ready", draft, 0]);
    const again = await approve(t);
    same("saved without a warning", [await stands(line(p, saved)), await line(p, CLASH).count()], ["", 0]);
    const labels = [before, after, read()];
    const seen = {labels, retry, again, afterOwn, endOwn:ownStored(), during, end:await shown()};
    console.log("READING", width, view, JSON.stringify(seen));
    await picture(p, "T463-" + entry);
    same(view + " stored and visible", seen, {labels:[label,label,label], retry:"ready", again:"load", afterOwn:previous, endOwn:draft, during:draft, end:own});
  } finally { release(); }
}

async function approve(t: Trial, twice = false) {
  const { p, mine } = t;
  await mark(p);
  if (twice) await save(p).dblclick();
  else await save(p).click();
  await all(p).first().waitFor();
  await settle(p);
  same("one question", await all(p).allInnerTexts(), ["Save for all"]);
  const before = t.a.asked.length;
  return outcome(p, async () => {
    const reply = p.waitForResponse(r => mine(r.request().method(), new URL(r.url()).pathname));
    const [response] = await Promise.all([reply, twice ? all(p).dblclick() : all(p).click()]);
    await response.finished();
    same("one request per approval", t.a.asked.length, before + 1);
    return response.status();
  });
}

async function padding(p: Tab, change = false) {
  await at(p, "[data-canvas-switch=desktop]").click();
  await at(p, '[data-outline-qid="first_card"] [data-outline-row]').click();
  await at(p, panel + ' [data-insp-entry="part-card"]').waitFor();
  await tab(p, "Style");
  const root = at(p, panel);
  const looks = async () => {
    await p.waitForFunction("![...document.querySelectorAll('.studio-cell-inspector [data-here-role], .studio-cell-inspector [data-look-status]')].some(e => e.checkVisibility() && (e.disabled || /^Loading/.test(e.textContent)))");
    await settle(p);
  };
  await looks();
  const selector = '[data-here-role], select[aria-label="Different here"]', role = "info_card";
  const state = await root.evaluate(roleChoice, {selector});
  if (state.roles.length && (state.value !== role || state.bar)) {
    await root.evaluate(roleChoice, {selector, role, press:true});
    await looks();
  }
  const key = '[data-look-key="box.pad.top"]', row = at(root, key);
  if (!await row.isVisible()) { await root.evaluate(openFolds); await looks(); }
  if (!await row.isVisible()) await at(root, "[data-look-tab]:has(" + key + ") [data-look-tab-toggle]").click();
  const desktop = at(row, "[data-look-desktop]");
  if (await desktop.isVisible() && await desktop.getAttribute("aria-pressed") !== "true") await desktop.click();
  const input = at(row, 'input:not([type=hidden],[type=color])');
  if (change) {
    if (!await input.isVisible()) {
      const menu = at(row, "select");
      const own = menu.locator("option").filter({hasText:/^(own|custom|exact|pixels|px|hex)/i}).first();
      if (await own.count()) await menu.selectOption(await own.getAttribute("value") ?? {label:await own.innerText()});
      else await at(row,"button:not([data-look-reset],[data-look-desktop]),[role=combobox]").click();
    }
    await input.fill("3");
    await input.press("Tab");
    await looks();
  }
  return input.inputValue();
}

async function shared(t: Trial) {
  const { p, s, width, url, id, a } = t;
  await padding(p, true);
  const before = p.url();
  const result = await approve(t);
  const after = p.url();
  // A successful approval restores the selected card and tab using the stored quote ID.
  const quote = s.db.prepare("SELECT id FROM leadgen_quotes WHERE public_id=?").get(t.quote) as Obj;
  const restored = new URL(url, before);
  restored.search = new URLSearchParams({quote_id:String(quote.id), q:"first_card", tab:"style"}).toString();
  same("restored address", after, restored.href);
  const fresh = await openAt(s, restored.href, width, ready);
  const usage = await s.send("GET", "/sections/" + id + "/usage");
  const count = usage.live_funnels;
  same("two live uses", count, 2);
  const read = async (q: Tab) => {
    const notice = at(q, panel + " [data-insp-live-text]");
    await notice.waitFor();
    const usageChip = visible(q, top).locator("[data-studio-usage]");
    same("Usage count in the bar or More", await usageChip.allTextContents(), ["In 2 funnels"]);
    return {query:new URL(q.url()).search, usage:await notice.innerText(),
      head:await usageChip.filter({visible:true}).allInnerTexts(), padding:await padding(q)};
  };
  const opened = await read(fresh), current = await read(p);
  const store = stored(s, id).components.find((x: Obj) => x.question_id === "first_card").look?.info_card;
  console.log("ADDRESSES", width, JSON.stringify({before, after, fresh:fresh.url(), current, opened, store}));
  await picture(p, "T463-desktop");
  same("one stored Desktop change", [a.asked.map(w => w.status), store?.["box.pad.top@desktop"], store?.["box.pad.top"]], [[200],3,undefined]);
  same("Used in, address and padding", {current, opened, result}, {current:opened,
    opened:{query:new URL(fresh.url()).search, usage:"Used in 2 live funnels", head:width === 390 ? [] : ["In 2 funnels"], padding:"3"}, result:"load"});
}

async function ordinary(t: Trial) {
  const { p, s } = t;
  await name(p).fill(draft);
  const approved = await approve(t);
  same("Save for all reloads", approved, "load");
  same("shared name", t.sectionName(), draft);
  // A linked section asks even for a name. Make the next save in an unlinked section in this tab.
  const plain = await fixture(s);
  await p.goto(plain.url);
  await at(p, ready).waitFor();
  await settle(p);
  const loads: string[] = [];
  p.on("load", () => loads.push(p.url()));
  await edit(p, {text:"Spring"});
  await mark(p);
  const n = writes(p).length;
  const press = () => outcome(p, async () => {
    const [response] = await Promise.all([
      p.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === plain.path),
      save(p).click()
    ]);
    await response.finished();
  }, "question");
  const result = await press();
  same("ordinary Save", result, saved);
  await mark(p, false);
  const body = () => stored(s, plain.id).components.find((x: Obj) => x.question_id === "body").props.text;
  same("stored text", body(), "Spring");
  await history(p, "Undo");
  await mark(p);
  await part(p, "body");
  await picture(p, "T463-undo");
  same("Undo in the saved document", [loads, await textField(p).inputValue(), body()], [[], "Water", "Spring"]);
  const again = await press();
  await mark(p, false);
  same("saved Undo", [again, loads, body(), writes(p).slice(n).filter(w => w.path === plain.path).map(w => w.status)],
    [saved, [], "Water", [200, 200]]);
}

async function refused(t: Trial, status: 500 | 403) {
  const { p, a, title, sectionName } = t;
  t.refusal.status = status;
  await name(p).fill(draft);
  a.way = "refused";
  const loads: string[] = [];
  const onLoad = () => { loads.push(p.url()); };
  p.on("load", onLoad);
  const response = await approve(t);
  await mark(p);
  p.off("load", onLoad);
  same("no reload on refusal", loads, []);
  await picture(p, "T463-" + status);
  same("refused draft", [sectionName(), await name(p).inputValue(), (await p.locator("body").innerText()).includes("private error")], [title, draft, false]);
  const again = await approve(t);
  await mark(p, false);
  same("failure and second press", [response, again, a.asked.map(w => w.status), sectionName(), await name(p).inputValue()],
    [status === 500 ? lost : NO, "load", [status,200], draft, draft]);
}

for (const width of [390, 1280]) describe(width + "px", () => {
  for (const view of ["Answers table", "Answer toast"] as const)
    row(width, "T463.1-" + (view === "Answers table" ? "table" : "toast"),
      "T115.3 row 9 lost name retry preserves the other window's label and my edit in " + view, t => reading(t, view), view);
  row(width, "T463.1-1", "Save for all reloads Used in, address and Desktop padding", shared);
  row(width, "T463.1-2", "ordinary Save after Save for all keeps Undo", ordinary);
  row(width, "T463.1-3", "Save for all unconfirmed with 500 and saved once on retry", t => refused(t, 500));
  row(width, "T463.1-3b", "Save for all refused with 403 and saved once on retry", t => refused(t, 403));
  // T463.1-4 is unreachable because a section used on live pages asks for approval on every Save.
  row(width, "T463.1-5", "double Save and double approval store once", async t => {
    await name(t.p).fill(draft);
    const result = await approve(t, true);
    await mark(t.p, false);
    same("one approval", [t.a.asked.map(w => w.status), t.sectionName(), await all(t.p).count(), result], [[200], draft, 0, "load"]);
  });
  it("T463-longest Design save-bar " + width, async () => {
    const s = await stage();
    try {
      const { p } = await barFixture(s, width, false);
      const findings = await design(p, "save-bar-open");
      const card = await barPart(p, true);
      const corners = visible(card, 'input[aria-label="Corners"]');
      await corners.fill("999"); await corners.press("Tab");
      await line(card, "Reset").first().waitFor();
      const limit = Number(await name(p).getAttribute("maxlength")) || 120;
      await name(p).fill("Morning plan for the longest walk around the lake after sunrise ".repeat(Math.ceil(limit/63)).slice(0,limit).trimEnd());
      await mark(p);
      findings.push(...await design(p, "save-bar", true));
      same("Design save-bar", findings, []);
    } finally { await s.close(); }
  }, 120000);
});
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
