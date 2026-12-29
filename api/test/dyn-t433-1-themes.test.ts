import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { startVersion, stored, FUNNEL, OWN, reads } from "./helpers/dyn-t154-version";
import { startWorld, type World } from "./helpers/dyn-t121-world";
import { fold, openThemes, quiet, reload, save } from "./helpers/dyn-t121-themes";
import { open, openTheme, TRIAL } from "./helpers/dyn-t327-settings";
import { checkThemes } from "./helpers/dyn-t433-design";

const height = "button_defaults.min_height", button = "button_defaults.radius", card = "card_defaults.radius";
async function setting(p: Page, key: string) {
  await fold(p, key === card ? "cards" : "buttons");
  return p.locator('[data-t121=col] [data-theme-key="' + key + '"]').first();
}
async function step(p: Page, key: string, name: string) {
  const control = await setting(p, key);
  await control.selectOption({label:name});
}
async function exact(p: Page, key: string, pixels: string) {
  const control = await setting(p, key);
  const px = p.locator('[data-t121=col] [data-theme-key="' + key + '_px"]').first();
  if (await control.locator("option").filter({hasText:/exact/i}).count()) {
    await control.selectOption({ label: (await control.locator("option").filter({hasText:/exact/i}).first().innerText()).trim() });
  }
  await px.fill(pixels);
  await px.press("Tab");
}
async function design(w: World, width: number, folded = false) {
  await quiet(w);
  const faults = await checkThemes(w.page, width, folded);
  expect.soft(faults.join(" | "), "Themes design").toBe("");
}
const keys = [
  "S0:THEMES-SECOND-PRESS", "S0:THEMES-SIZE-TWICE","S0:THEME-ONLY-CONTROL-SIZE",
  "S0:EXACT-AND-STEP-TWO-WINDOWS","S0:THEME-LOST-ANSWER-SIZE","S0:THEME-OWN-VALUE-MARK","S0:OVERRIDE-FONTS-FUNNEL"
];
for (const [i,width] of ([390,1280] as const).entries()) {
  describe("piece " + (15 + 10*i), () => {
    it("T433.1-4 S0:VERSION-THEME-GOES-TO-ALL " + width, TRIAL, async () => {
      const st = await open(width);
      try {
        const { page, apply, themes, version } = await openTheme(st);
        const before = st.stored();
        const current = () => JSON.parse(st.stored(version).version.frame_overrides_json || "{}").theme_id;
        await apply(themes[1]!);
        expect(current(), "Apply Meadow on version B").toBe(themes[1]);
        await page.waitForLoadState("domcontentloaded");
        const select = page.locator("#lg-theme-preset-select");
        if (!await select.isVisible()) {
          const tab = (n: RegExp) => page.locator("[data-insp-tab-btn], [role=tab]").filter({ hasText:n, visible:true }).first();
          if (await tab(/^\s*Look\s*$/).isVisible()) await tab(/^\s*Look\s*$/).click();
          if (await tab(/^\s*Themes?\s*$/).isVisible()) await tab(/^\s*Themes?\s*$/).click();
          await select.evaluate((el:any) => {for(let d = el.closest("details");d;d=d.parentElement.closest("details")) d.open=true;});
        }
        await apply(themes[2]!);
        expect.soft(st.stored().funnel.theme_json, "Apply Night again after reload changed the funnel").toBe(before.funnel.theme_json);
        expect.soft(st.stored().version.frame_overrides_json, "Apply Night changed A").toBe(before.version.frame_overrides_json);
        expect(current(), "Apply Night again must target B").toBe(themes[2]);
      } finally { await st.close(); }
    });
  });
  function row(n: number, offset: number, run: (w: World) => Promise<void>, suffix = "") {
    describe("piece " + (15 + 10*i + offset), () => {
      it("T433.2-" + n + " " + keys[n-13] + suffix + " " + width, {timeout:120_000}, async () => {
        const w = n >= 18 ? await startVersion(width) : await startWorld(width, {second:true, theme:n===14 ?
          {button_defaults:{min_height_px:71,radius_px:13},card_defaults:{radius_px:17}} : {}});
        try {
          if (n === 15) {
            const preset = (await w.kit.send("GET", "/themes")).items[0];
            const record = (await w.kit.send("GET","/themes/"+preset.id)).item;
            const item = (await w.kit.send("POST","/themes",{name:"Tall",roles:record.roles,extra_roles:record.extra_roles,
              typography:record.typography,controls:{...record.controls,button_size:"l"}},{"X-Look-Version":"1"})).item;
            await w.kit.send("PUT","/funnels/"+w.a.public_id+"/theme",{theme_json:{theme_id:item.id}});
          }
          if (n < 18) await openThemes(w);
          await run(w);
        } finally {await w.close();}
      });
    });
  }
  row(13,1,async w => {
    const p=w.page;
    await fold(p,"cards");
    const padding = p.locator('[data-theme-key="card_defaults.padding_px"]:visible').first();
    await padding.fill("24");
    w.hold.write = path => /theme/.test(path);
    const press = p.getByRole("button",{name:"Save",exact:true}).filter({visible:true}).first();
    await press.click();
    for(let n=0;n<30 && !w.held.length;n++) await p.waitForTimeout(50);
    expect(w.held.length,"First Save should reach server").toBe(1);
    try {
      await press.evaluate((el:any)=>el.click());
      await padding.fill("3");
    } finally { w.hold.write=undefined; w.held[0]!.go(); }
    await quiet(w);
    expect.soft(w.theme(w.a).card_defaults?.padding_px,"Save twice then type 3 must store only 24").toBe(24);
    expect.soft(await padding.inputValue(),"Save reply must leave unfinished 3 in the box").toBe("3");
    expect(w.writes.filter(x=>/theme/.test(x.path))).toHaveLength(1);
  });
  row(14,2,async w => {
    for (const [key,value] of [[height,"71"],[button,"13"],[card,"17"]] as const) {
      const control=await setting(w.page,key);
      const selected=await control.locator("option:checked").innerText();
      expect.soft(selected,"Open "+key+" stored at "+value+"px should show Exact…").toMatch(/exact/i);
      expect.soft(await w.page.locator('[data-t121=col] [data-theme-key="'+key+'_px"]').first().inputValue()).toBe(value);
      expect.soft(await control.evaluate((e:any)=>e.closest(".lg-set")?.contains(e.ownerDocument.querySelector('[data-t121=col] [data-theme-key="'+e.dataset.themeKey+'_px"]')) ? 1 : 2),
        key+" must have one setting").toBe(1);
    }
    await design(w,width);
    await step(w.page,height,"Small");
    await save(w); await reload(w);
    expect(w.theme(w.a).button_defaults.min_height).toBe("s");
    expect(w.theme(w.a).button_defaults.min_height_px).toBeUndefined();
  });
  row(15,3,async w => {
    const choice = await setting(w.page,height);
    expect.soft(await choice.locator("option:checked").innerText(),"Tall preset shows 60px, expect Large").toMatch(/large|60/i);
    await design(w,width);
  });
  for(const [k,key] of [button,card].entries()) row(16,4+k,async w=>{
    const b=await w.window();
    await openThemes(w,false,b);
    await exact(w.page,key,"17");
    await save(w); await quiet(w);
    const group=key.split(".")[0]!;
    expect(w.theme(w.a)[group]?.radius_px).toBe(17);
    await step(b,key,"Small");
    await save({...w,page:b}); await quiet(w,b);
    const after=w.theme(w.a)[group];
    expect.soft(after?.radius,"B saved Small after A saved Exact 17").toBe("sm");
    expect(after?.radius_px,"B chose Small but stale Exact still wins").toBeUndefined();
  }," "+key);
  row(17,6,async w=>{
    await step(w.page,height,"Small");
    w.lose=path=>/theme/.test(path);
    await save(w); await quiet(w);
    w.lose=undefined;
    expect(w.theme(w.a).button_defaults?.min_height).toBe("s");
    const b=await w.window(); await openThemes(w,false,b);
    await exact(b,height,"73"); await save({...w,page:b}); await quiet(w,b);
    expect(w.theme(w.a).button_defaults?.min_height_px).toBe(73);
    const retry=w.page.getByRole("button",{name:"Save",exact:true}).filter({visible:true}).first();
    if(await retry.isEnabled()) await retry.click();
    await quiet(w);
    expect(w.theme(w.a).button_defaults?.min_height_px,"Save after lost answer erased B's 73px").toBe(73);
  });
  row(14,9,async w=>{
    await step(w.page,height,"Large");
    const before=w.raw(w.a);
    let refused=false;
    await w.page.route("**/funnels/*/theme",async route=>{
      if (refused || route.request().method() !== "PUT") return route.fallback();
      refused=true;
      await route.fulfill({status:400,json:{error:"private_storage_reason"}});
    });
    await save(w);
    expect(refused,"Save Large should reach the theme endpoint").toBe(true);
    expect(w.raw(w.a)).toBe(before);
    const line=await w.page.locator("body").innerText();
    expect.soft(line).toContain("Not saved. Try again.");
    expect.soft(line).not.toContain("private_storage_reason");
    expect(await (await setting(w.page,height)).locator("option:checked").innerText()).toBe("Large");
    await save(w); await reload(w);
    expect(w.theme(w.a).button_defaults?.min_height).toBe("l");
  }," refusal and retry");
  row(18,7,async w=>{
    const p=w.page;
    expect.soft(await reads(p,"Page",OWN.page,null)).toEqual([]);
    expect.soft(await reads(p,"Accent",FUNNEL.accent,null)).toEqual([]);
    const marker = async (role:string) => p.locator('[data-t121=col] [data-theme-role="'+role+'"]').first().innerText();
    expect.soft(await marker("page_background"),"Page colour must say Own").toMatch(/\bown\b/i);
    expect.soft(await marker("accent")).not.toMatch(/\bown\b/i);
    await design(w,width,true);
  });
  row(19,8,async w=>{
    const before=stored(w), p=w.page;
    for (const name of ["type","scales","buttons","fields","style","cards"] as const) {
      await fold(p,name);
      const controls=p.locator("[data-t121=col] :is(input,select,button,[role=radio]):visible").filter({visible:true});
      const enabled=await controls.evaluateAll((els:any[])=>els.filter(e=>e.closest(".lg-set") && !e.closest("[data-theme-role]") &&
        !e.closest(':disabled,[aria-disabled=true],[inert]')).map(e=>e.getAttribute("data-theme-key")||e.closest(".lg-set")?.textContent?.trim().slice(0,30)));
      expect.soft(enabled,"Override must disable non-colour settings in "+name).toEqual([]);
    }
    const padding=p.locator('[data-theme-key="card_defaults.padding_px"]:visible').first();
    if(await padding.isEnabled()) {
      await padding.fill("24"); await padding.press("Tab"); await save(w); await quiet(w);
    }
    expect.soft(stored(w)["Funnel A"],"Save on Override must leave funnel unchanged").toEqual(before["Funnel A"]);
    expect.soft(await p.locator("[data-t121=col]").innerText()).toMatch(/only (?:the )?colou?rs|colou?rs only/i);
    await design(w,width);
  });
}

import { place, openWindow, pick, save as saveMessage } from "./helpers/dyn-t53-two";
import { startSectionWindows } from "./helpers/section-answer-message";

for (const [i,width] of [390,1280].entries()) describe("piece "+(35+i),()=>{
  it("T433.2-7 S0:THEMELESS-SECOND-WINDOW "+width,{timeout:120000},async()=>{
    const kit=await startSectionWindows();
    try {
      const at=await place(kit);
      const path="/funnels/"+at.funnel+"/theme";
      await kit.send("PUT",path,{theme_json:{engine:"dyn",dyn:{toast:{style:"soft",corner:"rounded"}}}});
      const storedToast=async()=> (await kit.send("GET",path)).theme.dyn.toast;
      const a=await openWindow(kit,at,"funnel","A",undefined,width);
      const b=await openWindow(kit,at,"funnel","B",undefined,width);
      await pick(a,{corners:"Square"}); await pick(b,{corners:"Pill"});
      await saveMessage(a);
      const first=await storedToast();
      expect(first.corner,"A saved Square").toBe("square");
      const response=await saveMessage(b);
      expect.soft(await storedToast(),"B pressed Save on stale Pill, expected A's Square to stand").toEqual(first);
      expect(response.fresh.length,"B should be told that the funnel changed").toBeGreaterThan(0);
    } finally {await kit.close();}
  });
});
