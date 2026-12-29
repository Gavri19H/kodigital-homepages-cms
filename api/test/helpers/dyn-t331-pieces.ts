import { isDeepStrictEqual } from "node:util";
import { text, type Obj } from "./t41-stage";
import { byName, check, dot, line, pressAndHear, settle, stands } from "./dyn-t247-pieces";
import type { Box, Row, Setting, View } from "./dyn-t309-table";

export const parts = "address amount car choice date dropdown email free-text multi-select name number phone picture-answers zip".split(" ");
export const action = '[data-insp-action="remove-from-row"]';
export const note = "[data-fh-placement-note]";
export const alone = "Not in a row. Use Beside next part.";
export const leave = "Leave the row";
export type Seat = "pair" | "first" | "middle" | "last";

export function arrange(body: Obj, seat: Seat, keep = false, widths = false) {
  const cs: Obj[] = body.content_json.components;
  const question = cs[1]!;
  // In a three-column row use wrapping text so it also overlaps the answer
  // below Choice's unit switch, wherever Choice stands.
  const neighbours = seat === "pair" ? [text("neighbour", "Beside")] : [
    text("neighbour", "Beside the other parts in the same row"),
    text("another", "Another part that stands in the same row")
  ];
  neighbours.splice(seat === "last" ? 2 : seat === "middle" ? 1 : 0, 0, question);
  for (const [i,c] of neighbours.entries()) {
    c.layout = { row: "row_pair", ...(keep ? {mobile:"keep"} : {}), ...(widths ? {width:i ? "s" : "m"} : {}) };
  }
  cs.splice(1, 1, ...neighbours);
}
export const setting: Setting = {
  task: "T331.1", name: "Row layout", slug: "when-it-sits-in-a-row-with-other-parts", parts,
  prepare(_, body) { arrange(body, "pair"); },
  run: exercise
};
export async function findRow(r: Row, left = false) {
  if (left && "hideRowWhenAlone" in r.setting) return standalone(r);
  const c = r.control;
  check(await c.count() === 1, r.controlId, await r.p.locator("[data-insp-entry]").filter({visible:true}).allInnerTexts());
  const label = await c.innerText();
  const b = await byName(c, leave);
  const lines = await c.locator(note).filter({visible:true}).allInnerTexts();
  const disabled = await b.isDisabled();
  check(label.includes("Row layout") && await b.evaluate((e:any, css)=>e.matches(css),action) &&
    disabled === left && (!left || lines.length === 1 && lines[0]!.trim() === alone),
    left ? "disabled with " + alone : "Row layout with active button", {label, disabled, lines});
  return b;
}

export async function remove(r: Row, keyboard = false) {
  const b = await findRow(r);
  if (keyboard) {
    await b.focus();
    await r.p.keyboard.press("Shift+Tab");
    await r.p.keyboard.press("Tab");
    check(await b.evaluate((e:any)=>e===e.ownerDocument.activeElement), "Tab reached Leave the row",
      await r.p.evaluate("document.activeElement.outerHTML.slice(0,200)"));
    await r.p.keyboard.press("Space");
  } else await b.click();
  await settle(r.p);
  const mark = await dot(r.p, true);
  check(!mark, "unsaved after Leave", mark);
  await findRow(r,true);
}

const bottom=(a:Box)=>a.y+a.h;
const together=(a:Box,b:Box)=>a.x+a.w<=b.x+1 && Math.min(bottom(a),bottom(b))-Math.max(a.y,b.y)>=1;
// One digit per member, equal digits share a line. A unit switch may precede
// the answer, so compare the containing columns as in T309.
export function positions(v: View, lines: string) {
  const boxes = v.inside.slice(1, 1+lines.length);
  return boxes.length === lines.length && boxes.every((b,j)=>b.w>0 && b.h>0 &&
    boxes.slice(0,j).every((a,i)=>{
      if (lines[i] !== lines[j]) return bottom(a)<=b.y+1;
      if (together(a,b)) return true;
      return i===0 && j===1 && a.x+a.w<=b.x+1 && v.slots.length===2 && together(v.slots[0]!,v.slots[1]!);
    }));
}
export async function canvas(r: Row, width: number, lines: string) {
  let v = await r.canvas(width);
  for (const end=Date.now()+4500; !positions(v,lines) && Date.now()<end;) {
    await r.p.waitForTimeout(100);
    v = await r.canvas(width);
  }
  check(positions(v,lines), "canvas "+width+" expected lines "+lines, v);
  return v;
}
export async function both(r: Row, desktop: string, mobile: string) {
  const [small,wide,phone] = await Promise.all([r.visit(390),r.visit(1280),canvas(r,390,mobile)]);
  check(positions(wide,desktop), "visitor 1280 expected lines "+desktop, wide);
  check(positions(small,mobile), "visitor 390 expected lines "+mobile, small);
  return {small,wide,phone,desktop:await canvas(r,1280,desktop)};
}

export function stored(before: Obj, after: Obj, seat: Seat) {
  const wanted: Obj[] = structuredClone(before.content_json.components);
  const actual: Obj[] = after.content_json.components;
  for (let i=1; i<=(seat==="pair"?2:3); i++) {
    const c = wanted[i]!;
    check(c.layout?.row, "started in a row", c);
    if (seat==="first" && i>1 || seat==="last" && i<3) continue;
    delete c.layout.row;
    delete c.layout.mobile;
    if (!Object.keys(c.layout).length && actual[i]?.layout === undefined) delete c.layout;
    // Beside > No can explicitly store a neighbour on its own line.
    if (seat==="middle" && i!==2 && actual[i]?.look?.slot?.["place.row"]==="own") {
      c.look ??= {};
      c.look.slot ??= {};
      c.look.slot["place.row"]="own";
    }
  }
  check(isDeepStrictEqual(wanted,actual), "only row and mobile removed, order, widths and answers unchanged", {wanted,actual});
}
export async function saveRow(r:Row, description:string) {
  const n=r.replies.asked.length;
  const saved=line(r.p,"Saved.");
  const answer=saved.or(r.p.locator("#lg-section-error").filter({visible:true})).first();
  let error=await pressAndHear(r.p,r.saveButton,r.mine,answer);
  // pressAndHear already waited five seconds for the line.
  if(error) error=await stands(answer,15000);
  const sent=r.replies.asked.slice(n);
  check(!error && sent.length===1 && sent[0]!.status===200 && await saved.count()===1,
    "Save accepted "+description,{status:sent.map(s=>s.status),message:await answer.allInnerTexts(),error,sent});
  return r.f.read();
}
export async function triple(r: Row, seat: Exclude<Seat,"pair">) {
  const before = await r.f.read();
  const [small,wide] = await Promise.all([r.visit(390),r.visit(1280),canvas(r,1280,"111")]);
  check(positions(wide,"111") && positions(small,"123"),"three across at 1280 and stacked at 390",{wide,small});
  await remove(r);
  const lines = seat==="first" ? "122" : seat==="last" ? "112" : "123";
  await canvas(r,1280,lines);
  stored(before,await saveRow(r,"after "+seat+" left"),seat);
  await r.reload();
  await findRow(r,true);
  const [phone,desktop]=await Promise.all([r.visit(390),r.visit(1280),canvas(r,1280,lines)]);
  check(positions(desktop,lines) && positions(phone,"123"),"after "+seat+" left at 1280 and 390",{desktop,phone});
}
async function exercise(r: Row) {
  const before = await r.f.read();
  await both(r,"11","12");
  await remove(r);
  await canvas(r,1280,"12");
  await r.p.keyboard.press("Control+z");
  await settle(r.p);
  const mark=await dot(r.p,false);
  check(!mark, "Undo once restores original", {mark,control:await r.control.allInnerTexts()});
  await r.open();
  await findRow(r);
  await canvas(r,1280,"11");
  await remove(r);
  stored(before,await saveRow(r,"after Leave"),"pair");
  await r.reload();
  await findRow(r,true);
  await both(r,"12","12");

  r.body = structuredClone(r.f.clean);
  arrange(r.body,"first");
  await r.seed(r.body);
  await r.reload();
  await triple(r,"first");
}

// Open More even when the old Row layout binding is absent or hidden.
// Opt in only for T331. Other suites still use the original setting.
export const rowSetting = {...setting, absent:parts, hideRowWhenAlone:true};
export const besideSelector = '[data-insp-control$="/side-by-side-with-the-next-part"]';
const activePanel = (r:Row) => r.p.locator(`[data-insp-entry="part-${r.entry}"]`).filter({visible:true});
export const besideControl = (r:Row) => activePanel(r).locator(besideSelector).filter({visible:true});

export async function standalone(r:Row) {
  const panel=activePanel(r), beside=besideControl(r);
  const row=panel.locator(`[data-insp-control$="/${setting.slug}"],${action}`).filter({visible:true});
  const hints=panel.locator(note).filter({visible:true,hasText:/Not in a row|Beside next part/});
  const remaining=await row.or(hints).allInnerTexts();
  const words=await beside.allInnerTexts();
  check(words.length===1 && words[0]!.includes("Beside next part") && !remaining.length &&
    !await line(panel,"Row layout").count() && !await line(panel,leave).count(),
    "alone shows Beside next part without Row layout, Leave or placement hint",
    {words,remaining,panel:await panel.allInnerTexts()});
  return beside;
}
