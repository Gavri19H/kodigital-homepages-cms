import { print, typeIn } from "./dyn-t244-offer";
import { cardBox, CLICK, press, reload, savedFaults, standRight, state, stopFaults, stored, write, type Lead, type Trial } from "./dyn-t270";

// Keep the page's planted faults local. The ordinary rows and every planted
// fault use the same readers and judges from the shared lead-offer helper.
const q = (value: unknown) => JSON.stringify(value);
const IN = `const by=n=>document.querySelector('[data-t270='+n+']'), box=by('box'), undo=window.__t270undo=[];
  const hard=(e,k,v)=>{const s=e.getAttribute('style'); undo.push(()=>s===null?e.removeAttribute('style'):e.setAttribute('style',s)); e.style.setProperty(k,v,'important');};
  // T312.1 restores edits to the live status node. Swap in the faulty
  // line at the same spot and put the observed node back afterwards.
  const reword=(e,t)=>{const copy=e.cloneNode(false); copy.textContent=t; undo.push(()=>copy.replaceWith(e)); e.replaceWith(copy);};
  const quiet=()=>{const hush=e=>e.stopImmediatePropagation(), kinds=['blur','focusout','focus','focusin','change']; for (const k of kinds) window.addEventListener(k,hush,true);
    undo.push(()=>{for (const k of kinds) window.removeEventListener(k,hush,true)}); undo.push(()=>box.focus({preventScroll:true}));};
  const card=()=>{const save=[...document.querySelectorAll('button[data-insp-host-save]')].find(e=>e.checkVisibility()); let e=box; while (e.parentElement && !e.parentElement.contains(save)) e=e.parentElement; return e;};`;
const OUT = "for (const back of window.__t270undo.reverse()) back(); window.__t270undo = [];";
const STOPS = (said: string): [what: string, words: RegExp, put: string][] => [
  ["the line under the box gone", /no line under the box/, "hard(by('under'),'display','none')"],
  ["“Could not save: ” before the line at SAVE", /Could not save/, `reword(by('save'),${q("Could not save: " + said)})`],
  ["the focus elsewhere", /no focus/, "quiet(); box.blur()"],
  ["SAVE closed though the price is refused", /SAVE is closed/, "const b=[...document.querySelectorAll('button[data-insp-host-save]')].find(e=>e.checkVisibility()); undo.push(()=>{b.disabled=false}); b.disabled=true"],
  ["Card closed", /not in sight/, "quiet(); hard(card(),'display','none')"],
];
/** Each fault must be seen by the very judges of the rows; what they did not see comes back. t = a press of `typed` that should have stopped. */
export async function plantedFaults(l: Lead, t: Trial, said: string): Promise<string[]> {
  const { page } = l, bad: string[] = [], own = stopFaults(t, said).length > 0;
  if (own) await standRight(l, t.typed, said);
  await cardBox(page).evaluate((e: any) => e.setAttribute("data-t270-mine", ""));
  const at = page.locator("[data-t270-mine]"), before = await stored(l), text = () => page.locator("body").innerText();
  const now = async (count = l.sent.length) => stopFaults(await state(l, t.typed, said, count, before, at), said);
  const seen = (what: string, words: RegExp, all: string[]) => {
    const hit = all.find(one => words.test(one));
    print(`T270 | planted | ${l.width} | ${what} | ${hit ? "red: " + hit.slice(0, 200) : "NOT NOTICED: " + q(all)}`);
    if (!hit) bad.push(`not noticed: ${what}; the judge said ${q(all)}`);
  };
  const clean = await now(), words = await text();
  print(`T270 | planted | ${l.width} | on ${own ? "lines of the test's own" : "the page's own lines"} | ${clean.length ? q(clean) : "clean"}`);
  if (clean.length) return ["SET-UP: nothing clean to plant in: " + q(clean)];
  for (const [what, hit, code] of STOPS(said)) {
    await page.evaluate(`(() => { ${IN} ${code}; })()`);
    seen(what, hit, await now());
    await page.evaluate(OUT);
    const back = await now();
    if (back.length || await text() !== words) return [...bad, `SET-UP: the planted fault “${what}” was not taken out: ${q(back)}`];
  }
  const count = l.sent.length;
  await write(l, { static_bid_value: before.price });
  seen("a request although it stopped", /1 requests instead of none/, await now(count));
  // The judge of a right SAVE; a dot is taken by every version.
  await reload(l);
  await typeIn(page, cardBox(page), "29.99");
  const first = l.sent.length, good = await press(l, "29.99", ""), none = savedFaults(good, 29.99);
  if (none.length) return [...bad, "SET-UP: 29.99 is not stored: " + q(none)];
  await write(l, { static_bid_value: 2999 });
  seen("a wrong amount stored, 100 times too much", /stored 2999 instead of 29.99/, savedFaults(await state(l, "29.99", "", first, good.before), 29.99));
  await reload(l);
  await typeIn(page, cardBox(page), "19.99");
  // T327.1 retries a stale Save. Plant the extra PATCH after the real Save
  // so the plant itself cannot invalidate the version used by the page.
  const start = l.sent.length, single = await press(l, "19.99", "");
  const wrong = savedFaults(single, 19.99);
  if (wrong.length) return [...bad, "SET-UP: 19.99 is not stored once: " + q(wrong)];
  await write(l, { clickout_meta_value: CLICK });
  const twice = await state(l, "19.99", "", start, single.before);
  seen("a second request", /2 requests instead of one/, savedFaults(twice, 19.99));
  return bad;
}
