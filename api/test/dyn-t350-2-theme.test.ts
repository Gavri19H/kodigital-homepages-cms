import { describe, expect } from "vitest";
import { FIND, trial, type Room, funnelTheme, inspect, breakInk, themeBytes, design, photo } from "./helpers/dyn-t350-page";
import { answers, byName, check, dot, openAt, settle } from "./helpers/dyn-t229-pieces";
import { CHOICES, EYES, ROLES, places, settings, openBox, pickIn, closeBox, fold, toStart } from "./helpers/dyn-t121-themes";
import { A, B } from "./helpers/dyn-t121-world";
import { EDITOR, type Tab } from "./helpers/t39-stage";
import { THEME, visitor } from "./helpers/t41-stage";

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
async function views(r: Room, p: Tab, look: "outline" | "filled", colour?: string) {
  const v = await visitor(r.s, "cover", r.width, { still: true });
  const b = v.locator(".lg-continue:visible");
  const pair = [await inspect(phone(p), "Themes phone", look, colour, true),
    await inspect(b, "visitor", look, colour)];
  if (look === "outline" && !colour) await breakInk(b);
  await v.context().close();
  return pair;
}
async function customOutline(r: Room, p: Tab) {
  await chooseFill(p);
  await store(r, p);
  const missing = await openBox(p, ink.label, "buttons", ["Muted text"]);
  check(!missing.length, "Text colour", missing);
  await pickIn(p, "Muted text");
  await closeBox(p);
  await store(r, p, true, true);
}
for (const width of [390, 1280]) describe(width + "px", () => {
  if (FIND) return trial(`T350.2 row find ${width}`, "part-button", width, async r => {
    const p = await themes(r);
    await byName(p, "Save");
    const rows = await settings(p, fill.label, "top", "list");
    check(rows.length === 1, "Fill", [rows, await p.locator("body").innerText()]);
    const options = await p.locator("[data-t121-press] option").allTextContents();
    check(options.includes("Outline") && options.includes("Solid (default)"), "Fill options", options);
    await p.frameLocator("[data-t121=frame]").locator(".lg-continue:visible").waitFor();
    const miss = await openBox(p, ink.label, "buttons", ["Text"]);
    check(!miss.length, "Text colour", [miss, await p.locator("body").innerText()]);
  });
  const row = (n: string, what: string, run: (r: Room) => Promise<void>) =>
    trial(`T350.2 row ${n} ${width} ${what}`, "part-button", width, run);
  row("1", "inline Outline", async r => {
    const p = await themes(r);
    await chooseFill(p);
    await store(r, p);
    await photo(p, "themes-outline");
    await views(r, p, "outline");
  });
  for (const accent of [false, true]) row("2", "saved theme button_style" + (accent ? " with Accent text" : ""), async r => {
    const saved = await r.s.send("POST", "/themes", { name: "Outline", ...THEME, button_style: { fill: "outline" },
      ...(accent && { button_defaults: { text_role: "accent" } }) });
    r.theme = saved.item.id;
    await r.s.send("PUT", "/funnels/" + r.east.public_id + "/theme", { theme_json: { theme_id: r.theme } });
    const before = await themeBytes(r);
    const p = await themes(r, false);
    await views(r, p, "outline", accent ? "rgb(46, 107, 176)" : undefined);
    expect(await themeBytes(r)).toBe(before);
    expect(funnelTheme(r).theme_id).toBe(r.theme);
  });
  row("3", "chosen text colour", async r => {
    const p = await themes(r);
    await customOutline(r, p);
    await views(r, p, "outline", grey);
  });
  row("4", "Solid keeps chosen ink", async r => {
    const p = await themes(r);
    const before = await views(r, p, "filled");
    await customOutline(r, p);
    await chooseFill(p, "Solid (default)");
    await store(r, p, false, true);
    const after = await views(r, p, "filled", grey);
    const surfaces = (pair: typeof before) => pair.map(xs => xs.map(x => [x.label, x.fill, x.size, x.style]));
    expect(JSON.stringify(surfaces(after))).toBe(JSON.stringify(surfaces(before)));
  });
  for (const way of ["refused", "lost"] as const) row("5", way + " answer and Save again", async r => {
    let a!: Awaited<ReturnType<typeof answers>>;
    const p = await themes(r, true, async page => {
      a = await answers(r.s, page, (m, path) => m === "PUT" && path.endsWith("/funnels/" + r.east.public_id + "/theme"));
    });
    a.way = way;
    await chooseFill(p);
    await expect.poll(() => a.asked[0]?.status, { timeout: 8000 }).toBe(way === "lost" ? 200 : 422);
    await p.waitForTimeout(500);
    expect(await dot(p, true)).toBe("");
    await settle(p);
    await photo(p, "themes-" + way);
    const seen = await p.locator("body").innerText();
    check(!seen.includes("x".repeat(20)) && seen.includes("Unsaved changes"), "unsaved theme", seen);
    const rows = await settings(p, fill.label, "top", "list");
    const selected = await p.locator("[data-t121-press] option:checked").innerText();
    check(selected === "Outline", "retained draft", [selected, rows]);
    expect(funnelTheme(r).button_defaults?.fill === "outline").toBe(way === "lost");
    await store(r, p);
    expect(a.asked.map(x => x.status)).toEqual(way === "lost" ? [200, 200] : [422, 200]);
    for (const write of a.asked) expect(JSON.parse(write.body).theme_json.button_defaults.fill).toBe("outline");
    expect((await p.locator("body").innerText()).includes("Unsaved changes")).toBe(false);
  });
  for (const screen of ["themes-phone", "themes-buttons"]) row("design", screen, async r => {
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
});
