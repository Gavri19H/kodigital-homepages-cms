// T323, a measurement beside the browser cases 9 and 10 of PRESSES.md: what stands after a lost answer, and where the words of a refused Save are.
// Judged is what PRESSES.md expects and, since the repair 166d2c3a6, that 'Theme' after a lost answer is a change like any other
// (69629af78: Save stayed off, nothing could be stored). Every other line is a NOTE.
// RUN (from api): npx vitest run --silent=false test/dyn-t323-18-press.test.ts -t "T323P-10A .* 390"
import type { Page } from "playwright";
import { errorSays, loseNextAnswer, markSays, pressed, refuseSaves, saveSays, type Case } from "./helpers/dyn-t323-press";
import { setting, type Funnel, type Kit } from "./helpers/dyn-t323-screens";
import { leaving, watched } from "./helpers/dyn-t323-asked";

const SHOTS = `${process.env.HOME}/looks-d2/runs/t323p/P4`;
const HIDE = "Hide on this screen", hide = setting("header").choices[0]!, arrow = setting("back-button").choices.find(c => c.name === "Arrow only")!;
const J = JSON.stringify, sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
type Tell = (what: string, saw: unknown) => void;
const teller = (id: string, width: number): Tell => (what, saw) => { process.stdout.write(`T323P | ${id} | ${width} | NOTE | ${what} | ${(typeof saw === "string" ? saw : J(saw) ?? "nothing").replace(/\s+/g, " ").slice(0, 1100)}\n`); };

/** Every request of the page to the CMS from now on, GET too; with a drawing: the screen's row it sends, with a write of the screens: the rows. */
function requests(p: Page) {
  const all: string[] = []; let from = 0;
  p.on("request", r => {
    const u = new URL(r.url()); if (!/^\/(api\/)?admin\//.test(u.pathname)) return;
    let body: any = null; try { body = JSON.parse(r.postData() ?? "null"); } catch { /* not JSON */ }
    const more = /\/dyn\/l12\/flow/.test(u.pathname) && r.method() !== "GET" ? ` rows ${J(body?.screens ?? body?.settings?.screens ?? body)}` : body && "canvas_screen" in body ? ` canvas_screen ${J(body.canvas_screen)}` : "";
    all.push(`${r.method()} ${u.pathname.replace(/^\/api\/admin\/leadgen/, "")}${more}`);
  });
  return () => { const now = all.slice(from); from = all.length; return now.length ? now.join(" ; ") : "none"; };
}

async function stands(f: Funnel, tell: Tell, when: string, since: () => string) {
  const p = f.editor!, s = await f.canvas(), save = await saveSays(p);
  const at = { panel: await f.says("header"), canvas: s.header ? "header" : "no header", mark: await markSays(p), save: save.on ? "on" : "off", message: await errorSays(p) };
  tell(when, `panel '${at.panel}' | canvas ${at.canvas}, ${s.logo ? "logo" : "no logo"}, back ${s.back} | mark "${at.mark}" | Save ${at.save} "${save.words}" | message "${at.message}"`);
  tell(`${when}, requests since the line before`, since());
  return at;
}
const store = (f: Funnel) => `rows ${J(f.screens())}`;

/** The presses of A, B and C. `lost` = the first Save's answer is lost; `more` = after 'Theme' the Back button is changed too. */
async function trial(id: string, { width, say, funnel, kit }: Case, lost: boolean, more = false) {
  const tell = teller(id, width), f = await funnel(); await f.open(); await f.settings();
  const p = f.editor!, since = requests(p); let boxes = 0; p.on("dialog", () => { boxes++; });
  await stands(f, tell, "0 before anything", since);
  await f.pick(say, "header", hide);
  await stands(f, tell, `1 after '${HIDE}'`, since);
  if (lost) await loseNextAnswer(kit, p);
  say.is("first Save: written once", [200], (await f.save()).map(w => w.status));
  say.is("the server stored it", [{ section: f.middle, header: "hide" }], f.screens());
  await f.settings(); await stands(f, tell, `2 after Save, answer ${lost ? "LOST" : "not lost"}`, since);

  await f.pick(say, "header", "Theme"); const pressedAt = Date.now();
  await stands(f, tell, "3 after 'Theme', at once", since);
  let at: Awaited<ReturnType<typeof stands>>;
  if (more) {
    await f.pick(say, "back-button", arrow); at = await stands(f, tell, "3b after Back button = 'Arrow only'", since);
  } else { await sleep(Math.max(0, pressedAt + 10_000 - Date.now())); await stands(f, tell, "3 after 'Theme', 10 s", since); await sleep(Math.max(0, pressedAt + 30_000 - Date.now())); at = await stands(f, tell, "3 after 'Theme', 30 s", since); }
  say.is("'Theme' after the first Save: panel, canvas, Save", ["Theme", "header", "on"], [at.panel, at.canvas, at.save]);

  const second = await f.save();
  tell("4 Save", second.length ? `pressed, written ${second.map(w => w.status).join(", ")}` : "off, can't be pressed");
  tell("4 requests", since()); tell("4 store", store(f));
  say.is("second Save: written once, no Header of its own left in the store", [[200], "none"], [second.map(w => w.status), f.mine().header ?? "none"]);
  const was = boxes; await leaving(p, () => p.reload()); await sleep(1200);
  if (second.length) tell("5 reload", boxes > was ? "the browser asked, Leave" : "the browser didn't ask");
  else say.is("5 reload with 'Theme' not saved: the browser asks", true, boxes > was);
  await f.open(); await f.settings(); since();
  const again = await stands(f, tell, "5 after reload", since); tell("5 store", store(f));
  say.is("after reload: panel, canvas", ["Theme", "header"], [again.panel, again.canvas]);

  await f.pick(say, "header", "Theme"); await stands(f, tell, "6 'Theme' again", since);
  const third = await f.save();
  tell("6 Save", third.length ? `pressed, written ${third.map(w => w.status).join(", ")}` : "off, can't be pressed"); tell("6 store", store(f));
  const { middle } = await f.visit(); tell("6 the visitor's page, this screen", `${middle.header ? "header" : "no header"}, ${middle.logo ? "logo" : "no logo"}, back ${middle.back}`);
  say.is("the visitor's page, this screen, has its header", true, middle.header);
  await f.close();
}
pressed("10A", "Theme after a lost answer", c => trial("10A", c, true));
pressed("10B", "the same, the answer not lost", c => trial("10B", c, false));
pressed("10C", "Theme and another setting after a lost answer", c => trial("10C", c, true, true));

/* ---------- 9A ---------- */
/** The window, every box around the message that is or can be scrolled, the message, the focus. */
const PLACE = `(()=>{ const n=x=>!x?"nothing":x===document.documentElement?"html":x.tagName.toLowerCase()+(x.id?"#"+x.id:"")+(typeof x.className==="string"&&x.className.trim()?"."+x.className.trim().split(/\\s+/).slice(0,2).join("."):"");
  const e=document.querySelector("#lg-section-error"), out={window:Math.round(scrollY), boxes:[], message:"not on the page", focus:n(document.activeElement)}; if(!e) return out;
  for(let x=e.parentElement;x;x=x.parentElement){ const o=getComputedStyle(x).overflowY; if(x.scrollTop||x.scrollHeight>x.clientHeight+1&&o!=="visible") out.boxes.push(n(x)+" "+Math.round(x.scrollTop)+" of "+(x.scrollHeight-x.clientHeight)+" ("+o+")"); }
  const r=e.getBoundingClientRect(), at=r.height?document.elementFromPoint(r.x+r.width/2,r.y+r.height/2):null;
  out.message=r.height?"top "+Math.round(r.top)+" bottom "+Math.round(r.bottom)+" left "+Math.round(r.left)+" width "+Math.round(r.width):"not drawn"; out.inSight=!!at&&e.contains(at); out.over=at?n(at):"outside the window"; return out; })()`;
/** From the page's first moment: every scroll with its box and place, every script call that can scroll. A scroll with no call before it comes from a gesture, the browser or the test's tool. */
const SPY = `(()=>{ if(window!==top) return; const L=window.__moves=[], t0=Date.now(), n=x=>x===document?"window":(x.tagName||"").toLowerCase()+(x.id?"#"+x.id:"")+(typeof x.className==="string"?"."+x.className.trim().split(/\\s+/)[0]:""), say=w=>L.push((Date.now()-t0)+"ms "+w);
  document.addEventListener("scroll",e=>{ const s="scroll "+n(e.target)+" to ", y=Math.round(e.target===document?scrollY:e.target.scrollTop), l=L[L.length-1]; if(l&&l.includes(s)) L.pop(); say(s+y); },true);
  document.addEventListener("click",e=>say("click on "+n(e.target)),true); document.addEventListener("focusin",e=>say("focus now on "+n(e.target)),true);
  for(const [o,k] of [[Element.prototype,"scrollIntoView"],[HTMLElement.prototype,"focus"],[window,"scrollTo"],[window,"scrollBy"],[Element.prototype,"scrollTo"]]){ const was=o[k]; o[k]=function(...a){ say("call "+k+" on "+(this===window?"window":n(this))+" "+JSON.stringify(a)+" by "+(new Error().stack||"").split("\\n").slice(2,4).map(s=>s.trim().replace(/https?:\\/\\/[^/]+/,"").slice(0,90)).join(" < ")); return was.apply(this,a); }; } })()`;
/** Swipes (390) or wheels (1280) up by 300 px a time until `done`. Two kinds of finger, three places: which one moves the page is told. */
async function up(p: Page, width: number, tell: Tell, what: string, done: () => Promise<boolean>) {
  const H = p.viewportSize()!.height, x = Math.round(width / 2), finger = width === 390 ? await p.context().newCDPSession(p) : null;
  const top = () => p.evaluate("Math.round(document.body.scrollTop+scrollY)") as Promise<number>, start = await top();
  const kinds: [string, (y: number) => Promise<unknown>][] = finger ? [
    ["a finger's drag", async y => {
      await finger.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let i = 1; i <= 15; i++) { await finger.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + i * 20 }] }); await sleep(16); }
      await finger.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }],
    ["the browser's swipe", y => finger.send("Input.synthesizeScrollGesture", { x, y, yDistance: 300, xDistance: 0, speed: 1200, gestureSourceType: "touch" })],
  ] : [["wheel", async y => { await p.mouse.move(x, y); await p.mouse.wheel(0, -300); }]];
  for (const [kind, go] of kinds) for (const part of [0.6, 0.4, 0.15]) {
    const y = Math.round(H * part), from = await top(), on = await p.evaluate(`(()=>{ const e=document.elementFromPoint(${x},${y}); return e?e.tagName.toLowerCase()+"."+(typeof e.className==="string"?e.className:"").split(" ")[0]:"nothing"; })()`);
    let n = 0, was = from; while (n < 8 && !await done()) { await go(y); n++; await sleep(450); const now = await top(); if (now === was) break; was = now; }
    tell(`${what}: ${kind} at ${x},${y} on ${on}`, `${n} times, the page ${from} -> ${was} px${await done() ? ", REACHED" : ""}`);
    if (await done()) { tell(what, `reached, the page moved ${start - was} px in all`); return true; }
  }
  tell(what, "NOT reached"); return false;
}
pressed("9A", "where the words of a refused Save are", async ({ kit, width, say, funnel }) => {
  const tell = teller("9A", width), f = await funnel(), p = f.editor = watched(await kit.open(width, width === 390 ? 844 : 900));
  await p.addInitScript(SPY);
  const place = () => p.evaluate(PLACE) as Promise<any>; let read = 0;
  const moves = async () => { const all = await p.evaluate("window.__moves") as string[], now = all.slice(read); read = all.length; return now.join(" ; ") || "none"; };
  await f.open(); tell("a after opening", await place()); await moves();
  await f.settings(); tell("b after opening Look", await place()); tell("b moves", await moves());
  await f.pick(say, "header", hide); tell(`c after '${HIDE}', before Save`, await place()); tell("c moves", await moves());
  refuseSaves(kit);
  // Pressed at its place, not through the tool's press, which may scroll by itself first.
  const spot = () => p.evaluate(`(()=>{ const b=[...document.querySelectorAll("#lg-section-save")].find(x=>x.checkVisibility()), r=b.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2, on=document.elementFromPoint(x,y); return {x,y,free:!!on&&b.contains(on)}; })()`) as { x: number; y: number; free: boolean };
  let at = await spot(); tell("d Save's place", at);
  // At 390 the bar goes away with the page: a person goes up to Save first.
  if (!at.free) { await up(p, width, tell, "d up to Save", async () => (await spot()).free); at = await spot(); tell("d Save's place now", at); await moves(); }
  if (!at.free) throw new Error("Save can't be reached by hand");
  if (width === 390) await p.touchscreen.tap(at.x, at.y); else await p.mouse.click(at.x, at.y);
  tell("d right after the press", await place());
  const all = p.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true }).first();
  for (const end = Date.now() + 12_000; Date.now() < end && !await errorSays(p);) { if (await all.count()) { tell("d", "'Save for all' was asked"); await f.press(all).catch(() => {}); } await sleep(60); }
  const then = await place(); tell("e as soon as the words are there", then); tell("e words", await errorSays(p));
  await sleep(3000); const late = await place(); tell("f 3 s later", late); tell("d-f moves", await moves());
  say.is("the refusal can be read", "words, in sight", `${await errorSays(p) ? "words" : "no words"}, ${late.inSight ? "in sight" : "not in sight"}`);
  say.is("the choice stays in the panel", HIDE, await f.says("header"));
  await p.screenshot({ path: `${SHOTS}/9A-${width}.png` });

  if (!late.inSight) {
    await up(p, width, tell, "g up to the message", async () => (await place()).inSight); tell("g then", await place());
    tell("g moves", await moves()); await p.screenshot({ path: `${SHOTS}/9A-${width}-swiped.png` });
  }
  await f.close();
});

/* ---------- who moves the page away from the message: found in the page as it runs, then switched off and on again ---------- */
const CALLS = `(()=>{ if(window!==top) return; const L=window.__focus=[], was=HTMLElement.prototype.focus, top_=()=>Math.round(document.body.scrollTop+scrollY); /* the message is not drawn yet at this moment: the page's own place tells the jump */
  HTMLElement.prototype.focus=function(...a){ const before=top_(), stack=new Error().stack||""; was.apply(this,a); L.push({on:(this.getAttribute("data-insp-option")||this.id||this.tagName)+"", args:JSON.stringify(a), before, after:top_(), stack}); }; })()`;
interface Call { on: string; args: string; before: number; after: number; stack: string }
pressed("9A2", "the focus call that moves the page, off and on again", async ({ kit, width, say, funnel }) => {
  const tell = teller("9A2", width), texts = new Map<string, string>();
  /** One refused Save. `line` = these lines of the page, sent to the browser as `instead`. */
  async function leg(name: string, line = "", instead = "") {
    const f = await funnel(), p = f.editor = watched(await kit.open(width, width === 390 ? 844 : 900)); let found = 0;
    await p.addInitScript(CALLS);
    await p.route(u => /^\/admin\/leadgen\/sections\/[^/]+\/edit$/.test(u.pathname) || /^\/api\/admin\/leadgen\/.*\.js$/.test(u.pathname), async route => {
      const r = route.request(), u = new URL(r.url()), res = await kit.ask(u.pathname + u.search, { method: "GET", headers: r.headers(), body: null });
      let text = await res.text(); if (line) { found += text.split(line).length - 1; text = text.split(line).join(instead); }
      texts.set(u.pathname, text); await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: text });
    });
    await f.open(); await f.settings(); await f.pick(say, "header", hide);
    const from = await p.evaluate("window.__focus.length") as number, allow = refuseSaves(kit); await f.save(); await sleep(1500); allow();
    const calls = (await p.evaluate("window.__focus") as Call[]).slice(from), place = await p.evaluate(PLACE) as any;
    for (const c of calls) tell(`${name}: focus on '${c.on}' ${c.args}`, `the page scrolled ${c.before} -> ${c.after} px | ${c.stack.split("\n").slice(2, 6).map(s => s.trim().replace(/https?:\/\/[^/]+/, "").replace(/\?[^:)]*/, "").replace(/\/admin\/leadgen\/sections\/[^/]+\//, "")).join(" < ")}`);
    tell(`${name}: at the end`, { ...place, ...(line && { "the lines in the page": found }) });
    await f.close(); return { calls, inSight: !!place.inSight, found };
  }
  const first = await leg("as it is"), mover = first.calls.find(c => c.after !== c.before);
  if (!mover) { tell("the end", "no focus call moves the page here, nothing to switch off"); return; }
  const at = /(https?:\/\/[^\s)]+?):(\d+):(\d+)\)?$/.exec(mover.stack.split("\n")[2] ?? ""), text = (at && texts.get(new URL(at[1]!).pathname) || "").split("\n"), n = Number(at?.[2]) - 1, col = Number(at?.[3]) - 1, code = text[n] ?? "";
  tell("the line that moves it", `${at?.[2]}:${at?.[3]} ${code.slice(Math.max(0, col - 200), col + 100)}`);
  if (!code.startsWith("focus()", col)) { say.is("the call is found in the page's text", "focus()", code.slice(col, col + 12)); return; }
  const before = text.slice(Math.max(0, n - 3), n).join("\n") + "\n", line = before + code, instead = before + code.slice(0, col) + "focus({ preventScroll: true })" + code.slice(col + 7);
  tell("the lines before it", before);
  const off = await leg("that one call WITHOUT SCROLLING", line, instead), on = await leg("ON AGAIN", line, line);
  say.is("the message in sight: call as it is, without scrolling, as it is again", [false, true, false], [first.inSight, off.inSight, on.inSight]); say.is("the lines stand once in the page", [1, 1], [off.found, on.found]);
});
