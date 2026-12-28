import { describe, expect } from "vitest";
import { FIND, trial, edit, panel, ask, choose, type Room, again, agree, saveStyle, funnelTheme, inspect,
  url, ready, breakInk, clear, design, photo } from "./helpers/dyn-t350-page";
import { noteWindows, question } from "./helpers/dyn-t229-question";
import { byName, check, openAt } from "./helpers/dyn-t229-pieces";
import { visitor, canvas, go_on, tapNext } from "./helpers/t41-stage";
import { editSection, yesNo, type Obj, type Tab } from "./helpers/t39-stage";

async function promote(r: Room, look = "Outline", p?: Tab) {
  p ??= await edit(r);
  await saveStyle(r, p, ["look", look]);
  await agree(r, p);
  if (look === "Filled") await again(r, p);
  const saved = funnelTheme(r);
  check(saved.theme_id === r.theme && (look === "Filled" ? !saved.button_style?.fill ||
    ["solid","fill"].includes(saved.button_style.fill) : saved.button_style?.fill === look.toLowerCase()), look, saved);
  return p;
}
const visit = (r: Room) => visitor(r.s, "cover", r.width, { still: true });
const button = ".lg-continue:visible";
// The preservation cases start with the same saved funnel look as row 1.
async function storedOutline(r: Room) {
  await r.s.send("PUT", "/funnels/" + r.east.public_id + "/theme", {
    theme_json: { theme_id: r.theme, button_style: { fill: "outline" }, engine: "dyn" }
  });
  expect(funnelTheme(r)).toMatchObject({ theme_id: r.theme, button_style: { fill: "outline" } });
}
async function onCanvas(r: Room, section: string, where: string, selector = ".lg-continue") {
  const address = editSection(section, r.quote) + "&funnel=" + r.east.public_id;
  const p = await openAt(r.s, address, r.width, ready);
  const f = await canvas(p, r.width, selector);
  await inspect(f.locator(selector + ":visible"), where + " canvas", where === "pinned" ? "pinned" : "outline");
  await p.context().close();
}
async function buttons(r: Room, look: "outline" | "filled") {
  const v = await visit(r);
  const all = [];
  for (const id of ["second", "first"]) {
    if (id === "first") await tapNext(v);
    const part = `[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`;
    await v.locator(part).first().waitFor();
    const visitorPaint = await inspect(v.locator(button), id + " visitor", look);
    if (look === "outline") await breakInk(v.locator(button));
    const p = await openAt(r.s, url(r, id), r.width, ready);
    const f = await canvas(p, r.width, part);
    const editorPaint = await inspect(f.locator(button), id + " canvas", look);
    all.push({ visitorPaint, editorPaint });
    await p.context().close();
  }
  await v.context().close();
  return all;
}
async function replace(r: Room, components: Obj[], extra: Obj = {}) {
  await r.s.send("PATCH", "/sections/" + r.sections.second, { content_json: { components }, ...extra });
}
async function popup(r: Room, exit: boolean, own = false) {
  const id = await r.s.section("Wait", [go_on("offer", "Stay")], {
    display_mode: "popup", ...(own && { dyn: { popup_part: { button_look: "soft" } } }) });
  const rules = [{ id: "offer", popup: id, where: [exit ? r.sections.third : r.sections.second], once: true,
    ...(exit ? { trigger: { kind: "leave" }, shape: "sheet" } : { trigger: { kind: "time_on_screen", seconds: 1 } }) }];
  await r.s.send("PUT", "/dyn/l7/settings?quote=" + r.quote, { rules });
  const stay = (p: Tab) => p.locator(button).filter({ hasText: "Stay" });
  async function soft(p: Tab) {
    const paints = await inspect(stay(p), "Pop-up Soft", "unchanged");
    check(paints.every(x => x.fill !== clear), "Soft has a background", paints);
    return JSON.stringify(paints.map(x => [x.label, x.ink, x.fill]));
  }
  const before = own ? await soft(await visit(r)) : undefined;
  if (own) await storedOutline(r);
  else await promote(r);
  const p = await visit(r);
  if (exit) {
    await tapNext(p);
    await p.locator('[data-question-id="first"]:visible,[data-lg-dyn-id="first"]:visible').first().waitFor();
    await tapNext(p);
    await p.locator('[data-question-id="third"]:visible,[data-lg-dyn-id="third"]:visible').first().waitFor();
    await p.goBack({ waitUntil: "commit" });
  }
  if (own) expect(await soft(p)).toBe(before);
  else {
    const where = exit ? "Exit offer" : "Pop-up";
    await inspect(stay(p), where, "outline");
    await onCanvas(r, id, where);
  }
}

for (const width of [390, 1280]) describe(width + "px", () => {
  if (FIND) return trial(`T350.1 row find ${width}`, "part-button", width, async r => {
    const p = await edit(r);
    for (const name of ["Outline", "Filled", "Soft"]) await byName(p.locator(panel), name);
    await byName(p, "Save");
    await choose(r, p, ["look", "Outline"]);
    await ask(p);
    await byName(p, "Cancel");
    const v = await visitor(r.s, "cover", width);
    await v.locator(".lg-continue:visible").waitFor();
  });
  const row = (n: string, what: string, run: (r: Room) => Promise<void>) =>
    trial(`T350.1 row ${n} ${width} ${what}`, "part-button", width, run);
  row("1", "Outline on both canvases and both visitor pages", async r => {
    await again(r, await promote(r));
    await buttons(r, "outline");
  });
  row("2", "Auto-continue", async r => {
    await replace(r, [{ ...go_on("auto"), type: "AutoAdvanceButton" }]);
    await promote(r);
    await inspect((await visit(r)).locator(".lg-auto-advance:visible"), "Auto-continue", "outline");
    await onCanvas(r, r.sections.second!, "Auto-continue", ".lg-auto-advance");
  });
  row("2", "Pop-up", r => popup(r, false));
  row("2", "Exit offer", r => popup(r, true));
  row("2", "pinned", async r => {
    const pin = go_on("pin");
    pin.props.dyn = { stick: { to: "bottom" } };
    await replace(r, [pin]);
    await promote(r);
    const p = await visit(r);
    const b = p.locator(button);
    await photo(p, "pinned");
    await inspect(b, "pinned", "pinned");
    const bottom = await b.evaluate(e => e.getBoundingClientRect().bottom);
    check(bottom > p.viewportSize()!.height - 100, "bottom of window", bottom);
    await onCanvas(r, r.sections.second!, "pinned");
  });
  row("3", "Filled restores both buttons", async r => {
    const before = await buttons(r, "filled");
    const p = await promote(r);
    await again(r, p);
    await promote(r, "Filled", p);
    const after = await buttons(r, "filled");
    expect(JSON.stringify(after)).toBe(JSON.stringify(before));
  });
  row("4", "Soft stays filled", async r => {
    await promote(r, "Soft");
    await inspect((await visit(r)).locator(button), "Soft", "filled");
  });
  row("5", "own Filled", async r => {
    const part = go_on("own");
    part.props.dyn = { button_look: { look: "fill" } };
    await replace(r, [part]);
    await storedOutline(r);
    await inspect((await visit(r)).locator(button), "own Filled", "filled");
  });
  for (const own of ["Button", "Section"]) row("6", own + " text colour", async r => {
    const part = go_on("own");
    if (own === "Button") part.design_overrides = { buttonText: "#812345" };
    await replace(r, [part], own === "Button" ? {} : { design_overrides: { palette: { button_primary_text: "#812345" } } });
    await storedOutline(r);
    await inspect((await visit(r)).locator(button), own, "outline", "rgb(129, 35, 69)");
  });
  row("7", "Pop-up with its own Button look", r => popup(r, false, true));
  row("8", "Yes and No keep their ink", async r => {
    await replace(r, [yesNo("Ready?", "ready"), go_on("go")]);
    const answers = async (after: boolean) => {
      const p = await visit(r), results = [];
      for (const word of ["Yes", "No"]) {
        const paints = await inspect(p.locator(".lg-btn-answer:visible").filter({ hasText: word }), word, after ? "answer" : "unchanged");
        results.push(paints.map(x => [x.label, x.ink, x.fill]));
      }
      return results;
    };
    const before = await answers(false);
    await storedOutline(r);
    expect(JSON.stringify(await answers(true))).toBe(JSON.stringify(before));
  });
  row("9", "typed vehicle answer Continue", async r => {
    await replace(r, [{ type: "ButtonAnswerGroup", question_id: "make", question_key: "make", internal_field: "vehicle_make",
      answer_type: "enum", props: { choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [448, 474] } }], { continue_mode: "auto_advance" });
    await storedOutline(r);
    const p = await visit(r);
    await inspect(p.locator("[data-lg-vgo]:visible"), "typed answer", "outline");
  });
  row("10", "West button markup and paint", async r => {
    async function west() {
      const p = await visitor(r.s, "cover?utm_source=west", width, { still: true });
      await tapNext(p, "Enter West");
      const b = p.locator(button).filter({ hasText: "Continue" });
      const html = await b.evaluate(e => e.outerHTML);
      return JSON.stringify({ html, paints: await inspect(b, "West", "filled") });
    }
    const before = await west();
    await promote(r);
    expect(await west()).toBe(before);
  });
  for (const name of ["own fill colour", "Disabled fill", "mouse fill", "clear fill",
    "mouse clears the fill", "pinned bar's fill", "label's own box"]) row("11", name, async r => {
    const part = go_on("own");
    const disabled = name === "Disabled fill", mouse = name === "mouse fill";
    const transparent = name === "clear fill", clears = name === "mouse clears the fill", label = name === "label's own box";
    const navy = "rgb(27, 58, 92)", white = "rgb(255, 255, 255)";
    if (disabled) part.props.dyn = { button_look: { disabled_fill: "brand_primary" } };
    else if (name === "pinned bar's fill") {
      part.props.dyn = { stick: { to: "bottom" } };
      part.look = { pinned_bar: { "box.fill.colour": "#1B3A5C" } };
    } else if (label) part.look = { button_text: { "box.fill.colour": "#1B3A5C" } };
    else if (transparent) part.look = { button: { "box.fill.colour": "#00000000" } };
    else if (clears) part.look = { button: { "box.fill.colour": "#1B3A5C", "state.hover.fill": "#00000000" } };
    else part.look = { button: { [mouse ? "state.hover.fill" : "box.fill.colour"]: "#1B3A5C" } };
    await replace(r, [part]);
    await storedOutline(r);
    const b = (await visit(r)).locator(button);
    if (disabled) await b.evaluate((el: any) => { el.disabled = true; });
    // inspect checks contrast and hover. The label can have its own ground above a clear button.
    const paints = await inspect(b, name, mouse || clears || label ? "unchanged" : transparent ? "outline" : "filled", undefined, disabled);
    for (const x of paints) {
      const outlined = transparent || (mouse && !x.hover) || (clears && x.hover);
      const expected = outlined
        ? { ink: navy, border: navy, fill: clear, size: "2px", style: "solid" }
        : label ? { ink: white, fill: clear, layers: [navy] } : { ink: white, fill: navy };
      expect.soft(x, name + " " + JSON.stringify(x)).toMatchObject(expected);
    }
  });
  row("design", "panel-ask-look", async r => {
    const p = await edit(r);
    const test = design(p, "panel-ask-look");
    const frame = p.locator("#lg-studio-canvas-frame");
    const side = p.locator(panel);
    await test.shell(p.locator("[data-outline-current-section]:visible").first(), frame, side,
      side.locator("[data-insp-tab-btn]:visible"), await byName(side,"Outline"));
    const v = await visit(r);
    await tapNext(v);
    await v.locator('[data-question-id="first"]:visible,[data-lg-dyn-id="first"]:visible').first().waitFor();
    await test.match(frame.contentFrame().locator(button), v.locator(button));
    await choose(r, p, ["look","Outline"]);
    noteWindows(p);
    const yes = await ask(p);
    const problem = await question(p, {title:"Use this look for every button in this funnel?",
      line:"Parts with their own look keep it.", action:"Use"});
    expect.soft(problem, "Design Layout panel-ask-look " + width).toBe("");
    await yes.evaluate((b: any) => {
      let card = b.parentElement;
      while (card && !card.innerText.includes("Use this look")) card = card.parentElement;
      card.setAttribute("data-t350-card","1");
    });
    await test.measure({root:"[data-t350-card]", fits:true}, side.locator("[data-insp-control]:visible"), "data-insp-control");
  });
});
