import { describe, expect } from "vitest";
import { trial, sample, type Room, funnelTheme, inspect, design } from "./helpers/dyn-t350-page";
import { answers, byName, check, dot, openAt, settle } from "./helpers/dyn-t229-pieces";
import { CHOICES, EYES, ROLES, places, settings, openBox, pickIn, closeBox, fold, toStart } from "./helpers/dyn-t121-themes";
import { A, B } from "./helpers/dyn-t121-world";
import { EDITOR, type Tab } from "./helpers/t39-stage";
import { visitor } from "./helpers/t41-stage";

const fill = CHOICES[3]!, ink = ROLES[1]!;
const phone = (p: Tab) => p.frameLocator("[data-t121=frame]").locator(".lg-continue:visible");
// The chosen grey has at least 4.5:1 against both black and white.
const grey = "rgb(117, 117, 117)";
async function themes(r: Room, inline = true, before?: (p: Tab) => Promise<void>) {
  // T121's newest section is the one shown in the adjacent phone.
  r.s.db.prepare("UPDATE leadgen_sections SET updated_at = CASE typeof(updated_at) WHEN 'text' THEN '2026-01-01T00:00:00Z' ELSE updated_at - 86400 END, created_at = CASE typeof(created_at) WHEN 'text' THEN '2026-01-01T00:00:00Z' ELSE created_at - 86400 END WHERE public_id <> ?").run(r.sections.second);
  if (inline) await r.s.send("PUT", "/funnels/" + r.east.public_id + "/theme", { theme_json: {
    palette: { brand_primary: "#000000", button_primary_bg: "#000000", button_primary_text: "#FFFFFF",
      page_background: "#FFFFFF", card_background: "#FFFFFF", text_muted: "#757575" } } });
  const p = await openAt(r.s, EDITOR + "/admin/leadgen/quotes/" + r.quote + "/edit?funnel=" + r.east.public_id + "#tab=themes",
    r.width, "iframe", async p => {
      await p.addInitScript({ content: EYES.replaceAll(A, "East").replaceAll(B, "West") });
      await before?.(p);
    });
  await ready(p);
  return p;
}
async function ready(p: Tab) {
  await p.getByText("Fill", { exact: true }).filter({ visible: true }).first().waitFor();
  // Wait for the editor's own preview refresh, as in T121 quiet().
  for (let i = 0; i < 20; i++) {
    const n = p.sent.length;
    await p.waitForTimeout(900);
    if (n === p.sent.length) break;
  }
  await settle(p);
  await places(p);
  await phone(p).filter({hasText: "Continue"}).waitFor();
}
async function chooseFill(p: Tab, label = "Outline") {
  await settings(p, fill.label, "top", "list");
  await p.locator("[data-t121-press]").selectOption({label});
}
async function store(r: Room, p: Tab, outline = true, custom = false) {
  await (await byName(p, "Save")).click();
  const read = () => funnelTheme(r).button_defaults ?? {};
  const failure = () => {
    const d = read();
    const right = outline ? d.fill === "outline" : !d.fill || ["fill", "solid"].includes(d.fill);
    return right && (!custom || d.text_role === "text_muted") ? "" : JSON.stringify([d, p.sent.map(w => [w.path,w.status])]);
  };
  for (let i = 0; i < 80 && failure(); i++) await p.waitForTimeout(100);
  check(!failure(), "stored theme", [failure(), (await p.locator("body").innerText()).slice(0,300)]);
  expect(await dot(p, false)).toBe("");
  await p.reload();
  await ready(p);
  const rows = await settings(p, fill.label, "top", "list");
  const label = await p.locator("[data-t121-press] option:checked").innerText();
  check(label === (outline ? "Outline" : "Solid (default)"), "reopened Fill", [rows,label,read()]);
  if (custom) {
    await fold(p, "buttons");
    const roles = await settings(p, ink.label, "buttons", "colour");
    check(roles[0]?.says.includes("Muted text") && read().text_role === "text_muted", "chosen ink retained", [roles, read()]);
  }
}
const id = "T429.2-20 S0:THEMES-TEXT-COLOUR-LATE";
async function muted(p: Tab) {
  const missing = await openBox(p, ink.label, "buttons", ["Muted text"]);
  check(!missing.length, "Text colour expected Muted text", missing);
  await pickIn(p,"Muted text");
  await closeBox(p);
}
describe("piece 4", () => {
 for (const width of [390,1280]) {
  trial(id+" Buttons Text colour before Save "+width,"part-button",width,async r=>{
    const p = await themes(r);
    await chooseFill(p);
    await store(r,p);
    const was = await sample(phone(p));
    await muted(p);
    const now = await sample(phone(p));
    expect.soft(now.ink,"Text colour → Muted text before Save saw "+now.ink+" from "+was.ink+" expected "+grey).toBe(grey);
    await store(r,p,true,true);
    const v = await visitor(r.s,"cover",width,{still:true});
    await inspect(v.locator(".lg-continue:visible"),"reloaded Text colour","outline",grey);
  });
  trial(id+" design "+width,"part-button",width,async r=>{
    const screen = "themes-buttons";
    const p = await themes(r);
    const test = design(p, screen);
    const col = "[data-t121=col]";
    await settings(p, fill.label, "top", "list");
    await test.shell(p.locator("[data-t121=lib]"), p.locator("[data-t121=frame]"), p.locator(col),
      p.locator(".lg-qgroups > [role=tab]:visible"), p.locator("[data-t121-press]"));
    const v = await visitor(r.s, "cover", width, {still:true});
    await test.match(phone(p), v.locator(".lg-continue:visible"));
    if (screen === "themes-buttons") {
      await fold(p, "buttons");
      await settings(p, ink.label, "buttons", "colour");
      await p.locator("[data-t121-press]").evaluate(e => e.scrollIntoView({block:"center"}));
    } else await toStart(p);
    await settle(p);
    for (const s of [...CHOICES.slice(0,4), ...(screen === "themes-buttons" ? ROLES.slice(0,2) : [])]) {
      const rows = await settings(p, s.label, s.where, s.where === "top" ? "list" : "colour");
      expect.soft(rows.length, "Design One place " + screen + " " + s.key + JSON.stringify(rows)).toBe(1);
      if (rows.length === 1) await p.locator("[data-t121-press]").evaluate((e,k) => e.setAttribute("data-t350-setting",k), s.key);
    }
    await test.measure({root:col}, p.locator("[data-t350-setting]:visible"), "data-t350-setting");
  });
 }
});
describe("piece 5",()=>{
 for (const width of [390,1280]) for(const way of ["refused","lost","twice","other window"] as const)
  trial(id+" "+way+" "+width,"part-button",width,async r=>{
    let a!: Awaited<ReturnType<typeof answers>>;
    const p = await themes(r,true,async page=>{
      a=await answers(r.s,page,(m,path)=>m==="PUT" && path.endsWith("/funnels/"+r.east.public_id+"/theme"));
    });
    if(way==="other window") {
      const other = await themes(r,false);
      await chooseFill(other);
      await store(r,other);
    }
    a.way = way==="twice" ? "late" : way==="other window" ? "right" : way;
    await muted(p);
    // T121 can send a change automatically. Explicit Save must coalesce with it.
    const save=await byName(p,"Save");
    if(!a.asked.length && await save.isEnabled()) await save.click();
    if(way==="twice") {
      try {
        await expect.poll(()=>a.asked[0]?.status,{timeout:8000}).toBe(200);
        await save.evaluate((el:any)=>el.click());
      } finally { a.release(); }
    }
    await settle(p);
    if(way==="refused" || way==="lost") {
      const body=await p.locator("body").innerText();
      expect.soft(body.includes("x".repeat(20)),"Save leaked server response").toBe(false);
      if(way==="refused") expect.soft(body,"Save refused expected retry").toContain("Not saved. Try again.");
      if(await save.isEnabled()) await save.click();
    }
    if(way==="other window") {
      expect(funnelTheme(r).button_defaults?.fill,"second editor saved Outline, stale Text colour must preserve it").toBe("outline");
      if(funnelTheme(r).button_defaults?.text_role!=="text_muted") {
        expect(await dot(p,true),"conflict must keep draft").toBe("");
        expect((await sample(phone(p))).ink).toBe(grey);
        return;
      }
    }
    await expect.poll(()=>funnelTheme(r).button_defaults?.text_role,{timeout:8000}).toBe("text_muted");
    expect(a.asked.map(x=>x.status),"Save "+way+" expected one committed write").toEqual(way==="refused"?[422,200]:[200]);
    await p.reload();
    await ready(p);
    expect((await sample(phone(p))).ink).toBe(grey);
  });
});

import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
const dark: ThemeRecord = {
  id: "thm_a1_dark", name: "A1 Dark",
  roles: { page_bg: "#1C1F2F", card: "#383A4B", text: "#FFFFFF", brand_primary: "#A00101",
    accent: "#389150", success: "#0E7C3A", error: "#B23A2C" },
  extra_roles: { text_muted: "#8696A6", button_primary_bg: "#A00101" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const light: ThemeRecord = {
  ...dark, id: "thm_a1_light", name: "A1 Light",
  roles: { ...dark.roles, page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36",
    brand_primary: "#1B5FD6", accent: "#E86A10" },
  extra_roles: {},
};


describe("piece 10",()=>{
 for(const width of [390,1280]) for(const record of [light,dark]) {
  trial("T429.2-14 P01:R8-187 fbc-l01-theme "+record.name+" "+width,"part-button",width,async r=>{
    const {id:unused,...payload}=record;
    const created=await r.s.send("POST","/themes",{...payload});
    await r.s.send("PUT","/funnels/"+r.east.public_id+"/theme",{theme_json:{theme_id:created.item.id}});
    const v=await visitor(r.s,"cover",width,{still:true});
    await inspect(v.locator(".lg-continue:visible"),record.name+" actual button contrast ≥4.5","unchanged");
  });
 }
});
