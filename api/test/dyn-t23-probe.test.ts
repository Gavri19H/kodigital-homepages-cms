import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
let e: Editor, id: string, A: any, B: any;
const RED = "#aa0000", BLUE = "#0000aa", ACC = "#00aa00", START = "#123456";
const NO = "Could not save: Someone else changed this setting. Save again to use yours.";
const F: Record<string, string> = {
  brand: '[data-colour-role="brand_primary"] [data-colour-code]', accent: '[data-colour-role="accent"] [data-colour-code]',
  size: '[data-insp-control="theme-fonts/sizes/body-text-size-exact"] input', font: '[data-insp-control="theme-fonts/fonts/body-font"] select, [data-insp-control="theme-fonts/fonts/body-font"] input',
  weight: '[data-insp-control="theme-fonts/fonts/heading-weight"]',
  width: '[data-insp-control="theme-popups/pop-up-frame/width-on-desktop"] input', back: '[data-insp-control="theme-popups/pop-up-frame/backdrop-darkness"] input' };
const S: Record<string, string> = { brand: "theme-colours", accent: "theme-colours", size: "theme-fonts", font: "theme-fonts", weight: "theme-fonts", width: "theme-popups", back: "theme-popups" };
const patch = async (body: Obj, at = id) => expect((await e.call("PATCH", `/themes/${at}`, body)).status).toBe(200);
const theme = async (at = id): Promise<Obj> => JSON.parse((await e.call("GET", `/themes/${at}`)).text).item;
async function open(p: any, at = id) { await p.goto("about:blank"); await p.goto("https://studio.test/admin/leadgen/themes?theme=" + at); await p.locator("[data-insp-host-save]").waitFor({ state: "attached" }); }
async function set(p: any, what: string, value: string) {
  await p.locator(`[data-insp-screen="${S[what]}"]`).first().evaluate((el: any) => el.click());
  const f = p.locator(F[what]!).first(); await f.waitFor({ state: "attached" }); await p.waitForTimeout(200);
  await f.evaluate((el: any, v: string) => {
    if (!el.matches("input,select")) {
      const b = [...el.querySelectorAll("button[data-insp-option]")].find((x: any) => x.textContent.trim() === v) as any;
      if (b) return b.click();
      el = el.querySelector("select,input"); v = [...(el.options ?? [])].find((o: any) => o.textContent.trim() === v)?.value ?? "";
    }
    const o = [...(el.options ?? [])].find((o: any) => o.textContent.trim() === v) as any; if (o) v = o.value;
    el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}
const click = (p: any) => p.locator("[data-insp-host-save]").first().evaluate((el: any) => { if (el.disabled) throw new Error("Save is off"); el.click(); });
const said = async (p: any): Promise<string> => { await expect.poll(async () => p.locator("[data-insp-host-status]").first().evaluate((el: any) => !el.hidden && el.textContent !== "Saving…"), { timeout: 15000 }).toBe(true); return (await p.locator("[data-insp-host-status]").first().textContent()).trim(); };
const save = async (p: any) => { await p.waitForTimeout(350); await click(p); return said(p); };
beforeAll(async () => { e = await startEditor(); id = e.ids.theme; A = e.page; B = await A.context().newPage(); for (const p of [A, B]) { p.setDefaultTimeout(15000); p.on("dialog", (d: any) => d.accept().catch(() => {})); } }, 120000);
afterAll(() => e?.stop());
beforeEach(async () => {
  await patch({ roles: { brand_primary: START, accent: "#654321" }, extra_roles: { button_primary_bg: START }, typography: { base_px: 16, body_font: "Inter", headline_weight: 700 } });
  await patch({ dyn: { popups: null } });
  await open(A); await open(B);
}, 60000);
const T = 120000;
it("1 and 5", async () => {
  await set(A, "brand", RED); expect(await save(A)).toBe("Saved."); await set(B, "accent", ACC); expect(await save(B)).toBe("Saved.");
  expect((await theme()).roles).toMatchObject({ brand_primary: RED, accent: ACC }); expect((await theme()).extra_roles.button_primary_bg).toBe(RED);
  await set(B, "brand", BLUE); expect(await save(B)).toBe(NO); expect((await theme()).roles.brand_primary).toBe(RED);
  expect(await save(B)).toBe("Saved."); expect((await theme()).roles.brand_primary).toBe(BLUE); expect((await theme()).extra_roles.button_primary_bg).toBe(BLUE);
}, T);
it("2", async () => {
  await set(A, "size", "18"); expect(await save(A)).toBe("Saved."); await set(B, "font", "Poppins"); 
  const font = await B.locator(F.font).first().inputValue(); expect(await save(B)).toBe("Saved.");
  await set(A, "width", "500"); expect(await save(A)).toBe("Saved."); await set(B, "back", "70"); expect(await save(B)).toBe("Saved.");
  const t = await theme(); console.log("SEEN2", font, JSON.stringify([t.typography, t.dyn])); expect(t.typography.base_px).toBe(18); expect(Object.keys(t.dyn.popups).length).toBe(2);
}, T);
it("3", async () => {
  await set(A, "brand", RED); await save(A); await set(B, "brand", BLUE); await set(B, "accent", ACC);
  expect(await save(B)).toBe(NO); expect((await theme()).roles).toMatchObject({ brand_primary: RED, accent: "#654321" });
  expect(await B.locator(F.brand).first().inputValue()).toBe(BLUE); expect(await B.locator(F.accent).first().inputValue()).toBe(ACC);
  expect(await save(B)).toBe("Saved."); expect((await theme()).roles).toMatchObject({ brand_primary: BLUE, accent: ACC });
}, T);
it.each(["held", "fast"])("4 %s", async how => {
  await set(A, "brand", RED); await save(A); await set(B, "brand", BLUE); await set(B, "accent", ACC);
  let gets = 0; await B.route("**/themes/*", async (r: any) => { gets++; if (how === "held") await new Promise(ok => setTimeout(ok, 800)); await r.fallback(); });
  await B.locator("[data-insp-host-save]").first().evaluate((el: any, ms: number) => new Promise<void>(ok => { el.click(); setTimeout(() => { el.click(); ok(); }, ms); }), how === "held" ? 100 : 250); await B.waitForTimeout(2500); await B.unroute("**/themes/*"); console.log("SEEN4", how, gets); expect(await said(B)).toBe(NO); expect((await theme()).roles.brand_primary).toBe(RED);
  expect(await save(B)).toBe("Saved."); expect((await theme()).roles).toMatchObject({ brand_primary: BLUE, accent: ACC });
}, T);
it("6", async () => { for (const p of [A, B]) { await set(p, "brand", RED); expect(await save(p)).toBe("Saved."); } expect((await theme()).roles.brand_primary).toBe(RED); }, T);
it("7", async () => {
  await patch({ dyn: { popups: (await (async () => { await set(A, "width", "500"); await save(A); return (await theme()).dyn.popups; })()) } }); await open(A); await open(B);
  await set(A, "weight", "Theme default"); expect(await save(A)).toBe("Saved."); await set(B, "font", "Poppins"); expect(await save(B)).toBe("Saved.");
  let t = await theme(); expect(t.typography).not.toHaveProperty("headline_weight");
  await set(A, "width", ""); expect(await save(A)).toBe("Saved."); await set(B, "back", "70"); expect(await save(B)).toBe("Saved.");
  t = await theme(); console.log("SEEN7", JSON.stringify([t.typography, t.dyn])); expect(Object.values(t.dyn.popups).map(Number)).not.toContain(500); expect(Object.keys(t.dyn.popups).length).toBe(1);
}, T);
it.each([["another", "accent"], ["same", "brand"]])("8 %s", async (_n, what) => {
  await set(B, what, BLUE); let done = false;
  await B.route("**/themes/*", async (r: any) => { if (r.request().method() === "PATCH" && !done) { done = true; await patch({ roles: { brand_primary: RED } }); } await r.fallback(); });
  const s = await save(B); await B.unroute("**/themes/*"); expect(done).toBe(true); const t = await theme();
  if (what === "accent") { expect(s).toBe("Saved."); expect(t.roles).toMatchObject({ brand_primary: RED, accent: BLUE }); }
  else { expect(s).toBe(NO); expect(t.roles.brand_primary).toBe(RED); expect(await save(B)).toBe("Saved."); expect((await theme()).roles.brand_primary).toBe(BLUE); }
}, T);
it("9", async () => {
  const { id: _i, ...rest } = await theme(); const made = await e.call("POST", "/themes", { ...rest, name: "Gone" }); expect(made.status, made.text).toBe(201);
  const gone = JSON.parse(made.text).item.id; await open(B, gone); await set(B, "accent", ACC); expect((await e.call("DELETE", `/themes/${gone}`)).status).toBe(200);
  expect(await save(B)).toBe("Could not save: This theme is gone: someone deleted it. Your changes are not saved."); expect(await B.locator(F.accent).first().inputValue()).toBe(ACC);
}, T);
it("held: a third press once the sentence stands", async () => { await set(A, "brand", RED); await save(A); await set(B, "brand", BLUE); expect(await save(B)).toBe(NO); await B.waitForTimeout(350); expect(await save(B)).toBe("Saved."); }, T);
it("10", async () => { for (const v of [RED, BLUE, START]) { await set(A, "brand", v); expect(await save(A)).toBe("Saved."); expect((await theme()).roles.brand_primary).toBe(v); } expect(e.errors).toEqual([]); }, T);
