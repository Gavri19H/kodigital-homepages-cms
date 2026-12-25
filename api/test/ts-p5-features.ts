// P5: one short flow per feature F1 to F11 and per bug B1 to B7. The expected result is section 8's own text; `line` names it.
import type { Page } from "playwright";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { proposal } from "./helpers/dyn-look-s6-apply";
import { diff, EDITOR, flow, put, same, SITE, type Obj, type Stage } from "./ts-p5-kit";
import { until } from "./ts-p5-money";

const text = (id: string, words: string, more: Obj = {}): Obj => ({ type: "TextBlock", question_id: id, props: { role: "body", text: words, ...more } });
const next = (id = "go", props: Obj = {}, more: Obj = {}): Obj => ({ type: "ContinueButton", question_id: id, props: { label: "Next", ...props }, ...more });
const head = (id = "t"): Obj => ({ type: "QuestionHeadline", question_id: id, bind: "section_headline" });
const PINK = "rgb(194, 24, 91)", HEX = "#C2185B";
let serial = 0;

/** A published funnel of its own, one screen per list of parts. */
async function funnel(s: Stage, screens: Obj[][], theme?: Obj) {
  if (screens.length === 1) screens = [screens[0]!, [head(), next()]];
  const slug = `f${++serial}`, sections: Obj[] = [];
  for (const [i, components] of screens.entries()) sections.push(await s.ok("POST", "/sections", { section_name: `${slug} ${i}`, headline_text: `Screen ${i + 1}`, activity: "quote_funnel", vertical: "finance", status: "active", continue_mode: "button", content_json: { components } }));
  const quote = await s.ok("POST", "/quotes", { quote_name: slug, funnel_name: slug, activity: "quote_funnel", verticals: ["finance"], status: "active" });
  const id = quote.funnels[0].public_id as string, variant = quote.funnels[0].variants[0].public_id as string;
  await s.screens(quote.public_id, variant, sections);
  if (theme) await s.ok("PUT", `/funnels/${id}/theme`, theme);
  await s.ok("PUT", `/quotes/${quote.public_id}/activation/visitor`, { enabled: true, slug });
  return { slug, quote, id, variant, sections };
}
const css = (p: Page, selector: string, ...names: string[]) => p.evaluate(([q, list]) => { const w = globalThis as any, e = [...w.document.querySelectorAll(q)].find((x: any) => x.checkVisibility()); return e ? list.map(n => w.getComputedStyle(e).getPropertyValue(n)) : ["not drawn"]; }, [selector, names] as [string, string[]]);
/** A new visitor each time: what the last visit left is taken away first. */
const at = async (p: Page, slug: string, width = 390) => { await p.evaluate(() => { const w = globalThis as any; w.localStorage.clear(); w.sessionStorage.clear(); }).catch(() => {}); await p.context().clearCookies(); await p.setViewportSize({ width, height: 844 }); await p.goto(`${SITE}/lg/${slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" }); };
const press = (p: Page, words: string) => p.locator("button:visible, a:visible, [role=button]:visible, label:visible").filter({ hasText: new RegExp(`^\\s*${words}\\s*$`) }).first().click();
const said = (p: Page) => p.evaluate(() => (globalThis as any).document.body.innerText as string);
const H = "h1, h2, .lg-headline";

export async function features(s: Stage) {
  const p = await s.open(390), row = (setting: string, line: string, want: unknown, got: unknown, width = 390) => same(setting, line, want, got, { width, place: "page" });
  const F = (n: number, words: string) => `8 F${n}: ${words}`, B = (n: number, words: string) => `8 B${n}: ${words}`;

  await flow("F1", F(1, "each has one look"), async () => {
    const f = await funnel(s, [[head(), text("a", "Words"), next()], [head(), next()]], { looks: { headline: { "text.size": 41, "text.size@desktop": 53, "text.colour": HEX }, button: { "box.corners.all": 7 }, body_text: { "text.weight": 700 } } });
    await at(p, f.slug);
    row("F1/theme headline look", F(1, "Theme screen lists element kinds; each has one look"), ["41px", PINK], await css(p, H, "font-size", "color"));
    row("F1/theme button corners", F(1, "one look with tabs Box"), ["7px"], await css(p, "button.lg-btn, .lg-btn", "border-top-left-radius"));
    row("F1/theme text weight", F(1, "one look with tabs Text"), ["700"], await css(p, '[data-question-id="a"] p, [data-question-id="a"]', "font-weight"));
    await press(p, "Next");
    row("F1/the next screen wears the same look", F(1, "each has one look"), ["41px", PINK], await until(() => css(p, H, "font-size", "color"), v => v[0] !== "not drawn"));
    await at(p, f.slug, 1280);
    row("F1/desktop value", F(1, "monitor icon = desktop value"), ["53px"], await css(p, H, "font-size"), 1280);
    const looks = (await s.ok("GET", `/funnels/${f.id}/theme?looks=1`)).looks;
    same("F1/stored as sent", F(1, "one look"), { "text.size": 41, "text.size@desktop": 53, "text.colour": HEX.toLowerCase() }, Object.fromEntries(Object.entries(looks.headline ?? {}).map(([k, v]) => [k, typeof v === "string" ? v.toLowerCase() : v])));
  });
  await flow("F2", F(2, "Different here"), async () => {
    const mine = { ...head(), look: { headline: { "text.size": 27 } } }, f = await funnel(s, [[mine, next()], [head(), next()]], { looks: { headline: { "text.size": 41 } } });
    await at(p, f.slug);
    row("F2/a part's own value wins here", F(2, "Selecting a part shows the theme look; a changed value"), ["27px"], await css(p, H, "font-size"));
    await press(p, "Next");
    row("F2/and only here", F(2, "Different here"), ["41px"], await until(() => css(p, H, "font-size"), v => v[0] === "41px", 3000));
    await s.ok("PATCH", `/sections/${f.sections[0]!.public_id}`, { content_json: { components: [head(), next()] } });
    await at(p, f.slug);
    row("F2/reset gives the theme's value", F(2, "one click resets to theme"), ["41px"], await css(p, H, "font-size"));
    await s.ok("PUT", `/funnels/${f.id}/theme`, { looks: { headline: { "text.size": 33 } } });
    await at(p, f.slug);
    row("F2/it follows the theme again", F(2, "resets to theme"), ["33px"], await css(p, H, "font-size"));
  });
  await flow("F3", F(3, "nothing saved until Save"), async () => {
    const f = await funnel(s, [[head(), next()]]), e = await s.open(), sec = f.sections[0]!.public_id, base = proposal();
    const file = { ...base, funnel: f.id, theme: { headline: { "text.size": 28 } }, parts: [{ ...base.parts[0]!, section: sec, partIndex: 0, partType: "QuestionHeadline", role: "headline", key: "text.colour", value: HEX }], counts: { rules: 1, exceptions: 1, themeKeys: 1, partKeys: 1, unmapped: 0 } };
    const state = () => ({ theme: s.row("SELECT theme_json t FROM leadgen_funnels WHERE public_id = ?", f.id).t, part: s.row("SELECT content_json c FROM leadgen_sections WHERE public_id = ?", sec).c });
    await e.goto(`${EDITOR}/admin/leadgen/developer?section=${sec}&quote_id=${f.quote.public_id}`);
    const box = e.locator("[data-copy-file]").first(), before = state();
    await box.waitFor({ state: "attached" });
    await box.setInputFiles({ name: "proposal.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
    const save = e.locator("[data-copy-save]").first();
    await until(() => save.isVisible(), Boolean);
    await e.waitForTimeout(400);
    same("F3/nothing is saved before Save", F(3, "before/after comparison, nothing saved until Save"), before, state(), { place: "editor" });
    await save.evaluate((b: any) => { b.closest("details")?.setAttribute("open", ""); b.click(); });
    await until(async () => state().part !== before.part && state().theme !== before.theme, Boolean, 8000);
    await at(p, f.slug);
    row("F3/after Save: the theme rule and the exception are drawn", F(3, "proposes theme rules first, then exceptions"), ["28px", PINK], await css(p, H, "font-size", "color"));
    await e.context().close();
  });
  const connect = async (f: Awaited<ReturnType<typeof funnel>>, connectors: Obj[], moment: string, event: string) => s.ok("PUT", `/dyn/l11/quotes/${f.quote.public_id}/connectors`, { v: 1, connectors, plan: [{ moment, cells: connectors.map((c, i) => ({ key: `c${i}`, connector_id: c.id, event, fields: [], rules: {} })) }] });
  const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  await flow("F4", F(4, "One connection type"), async () => {
    const f = await funnel(s, [[head(), next()], [head(), next()]]), keys = ["tiktok", "snapchat", "pinterest", "x", "bing", "reddit", "quora"];
    const list = keys.map((preset, i) => ({ id: uid(i + 1), name: `Example ${preset}`, kind: "pixel", pixel: { preset, script_url: `https://pixel.example.com/${preset}.js?id={id}`, pixel_id: `id-${preset}`, call: { global: `px_${preset}`, style: "fn", track: "track" } } }));
    await connect(f, list, "screen_seen", "ViewContent");
    const got = await s.ok("GET", `/dyn/l11/quotes/${f.quote.public_id}/connectors`);
    same("F4/seven saved presets are kept", F(4, "TikTok, Snapchat, Pinterest, X, Bing, Reddit, Quora are saved presets"), list.map(c => c.pixel), ((got.settings ?? got).connectors as Obj[]).map(c => c.pixel));
    const asked: string[] = [], note = (r: any) => { if (r.url().includes("pixel.example.com")) asked.push(r.url()); };
    p.on("request", note);
    await at(p, f.slug); await press(p, "Next"); await until(async () => new Set(asked).size, n => n === 7, 4000);
    p.off("request", note);
    row("F4/each script is asked for with its id, without a consent question", F(4, "script address + id; must not: consent gating"), keys.map(k => `https://pixel.example.com/${k}.js?id=id-${k}`).sort(), [...new Set(asked)].sort());
  });
  await flow("F5", F(5, "Move to the new engine"), async () => {
    const f = await funnel(s, [[head(), next()], [head(), next()]]), engine = async () => (await s.ok("GET", `/funnels/${f.id}/engine`)).dyn_engine, marker = () => JSON.parse(s.row("SELECT theme_json t FROM leadgen_funnels WHERE public_id = ?", f.id).t ?? "{}").engine ?? null;
    await markOlderEngine(s.db as never, f.id);
    await s.ok("PATCH", `/sections/${f.sections[0]!.public_id}`, { headline_text: "Saved on the older engine" });
    await s.ok("PUT", `/funnels/${f.id}/theme`, { theme_json: { typography: { size: "l" } } });
    same("F5/saving never switches the engine", F(5, "must not: any automatic switch"), [false, null], [await engine(), marker()]);
    const cards = s.all("SELECT public_id, content_json FROM leadgen_sections ORDER BY id").map(r => ({ ...r })), compare = await s.ok("GET", `/dyn/looks-move/${f.id}/compare`);
    same("F5/comparing changes nothing", F(5, "moves only after confirm"), [false, null], [await engine(), marker()]);
    same("F5/every card is compared", F(5, "every card is drawn both ways"), true, f.sections.every(x => JSON.stringify(compare).includes(x.public_id)));
    same("F5/a wrong confirmation is refused", F(5, "moves only after confirm"), [true, false], [(await s.call("POST", `/dyn/looks-move/${f.id}`, { token: "wrong" })).status >= 400, await engine()]);
    await s.ok("POST", `/dyn/looks-move/${f.id}`, { token: compare.token });
    same("F5/confirmed: one explicit marker, cards untouched", F(5, "writes one explicit engine marker"), [true, "dyn", []], [await engine(), marker(), diff(cards, s.all("SELECT public_id, content_json FROM leadgen_sections ORDER BY id").map(r => ({ ...r })))]);
  });
  await flow("F6", F(6, "Header holds parts"), async () => {
    const f = await funnel(s, [[head(), next()]]);
    const pop = await s.ok("POST", "/sections", { section_name: "Drawer", headline_text: "In the drawer", activity: "quote_funnel", vertical: "finance", status: "active", display_mode: "popup", content_json: { components: [head("dt"), text("dw", "Drawer words"), next("dn", { label: "Close it" })] } });
    const bar = await s.ok("POST", "/sections", { section_name: "Header", headline_text: "Header", activity: "quote_funnel", vertical: "finance", status: "active", display_mode: "header", content_json: { components: [text("hl", "Left"), text("hc", "Centre"), next("hr", { label: "Menu" })] } });
    await s.ok("PUT", `/dyn/header-area/settings?quote=${f.quote.public_id}`, { section: bar.public_id, slots: ["left", "centre", "right"] });
    await s.ok("PUT", `/dyn/l7/settings?quote=${f.quote.public_id}`, { rules: [{ id: "drawer", popup: pop.public_id, trigger: { kind: "time_on_screen", seconds: 1 }, shape: "side_drawer" }] });
    await s.ok("PUT", `/funnels/${f.id}/frame`, { frame_config_json: { version: 1, template: "centered", header: { enabled: true } } });
    await at(p, f.slug);
    const x = await until(() => p.evaluate(() => ["Left", "Centre", "Menu"].map(w => { const e = [...(globalThis as any).document.querySelectorAll("p,span,button,a,div")].filter((e: any) => e.checkVisibility() && e.textContent.trim() === w).pop() as any, r = e?.getBoundingClientRect(); return r ? [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)] : null; })), v => v.every(Boolean), 3000);
    if (process.env.P5_DUMP) console.log("DUMP6", await p.evaluate(() => (globalThis as any).document.querySelector("#lg-funnel-root").outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, "").slice(0, 3500)));
    row("F6/left, centre and right stand in one row at the top", F(6, "Header row with left/centre/right slots taking normal parts"), [true, true, true], [x.every(Boolean), !!x[0] && x[0][0]! < x[1]![0]! && x[1]![0]! < x[2]![0]!, x.every(v => v && v[1]! < 160 && Math.abs(v[1]! - x[0]![1]!) < 30)]);
    const box = await until(() => p.evaluate(() => { const w = globalThis as any; let e = [...w.document.querySelectorAll("p,div,span")].filter((n: any) => n.checkVisibility() && n.textContent.trim() === "Drawer words").pop() as any; while (e && e.getBoundingClientRect().height < w.innerHeight * .9) e = e.parentElement; const r = e?.getBoundingClientRect(); return r && e !== w.document.documentElement && e !== w.document.body ? [Math.round(r.height), Math.round(r.left), Math.round(w.innerWidth - r.right)] : null; }), Boolean, 5000);
    row("F6/the side drawer stands at a side, full height", F(6, "new pop-up shape side drawer"), [true, true], [!!box && box[0]! >= 800, !!box && Math.min(box[1]!, box[2]!) <= 1]);
  });
  await flow("F7", F(7, "Connection log"), async () => {
    const f = await funnel(s, [[head(), { type: "EmailInputQuestion", question_id: "q_mail", internal_field: "email", answer_type: "string", required: true }, next()], [head(), next()]]), id = uid(1);
    await s.ok("PUT", `/dyn/l11/quotes/${f.quote.public_id}/connectors`, { v: 1, connectors: [{ id, name: "Example address", kind: "web", web: { url: "https://collect.example.com/in", method: "POST", body: "json", headers: [] } }],
      plan: [{ moment: "screen_seen", cells: [{ key: "a", connector_id: id, event: "seen", fields: [{ name: "id", source: { event: "event_id" } }, { name: "moment", source: { event: "event_name" } }], rules: {} }] }] });
    const log = async () => { const j = await s.ok("GET", `/dyn/l11/quotes/${f.quote.public_id}/connectors/${id}/sends`); return (j.sends ?? j.items ?? j) as Obj[]; }, sent = () => s.partner.got.filter(g => g.url.includes("collect.example.com"));
    s.partner.got.length = 0; s.partner.answer = () => new Response("{}", { status: 200 });
    await at(p, f.slug); await until(async () => sent().length, n => n > 0, 5000);
    row("F7/the event leaves for the connection", "28.C check 6: events reach every connection", true, sent().length > 0);
    const first = await until(log, v => v.length > 0, 3000);
    row("F7/accepted: time, moment and answer are shown", F(7, "time, moment, platform answer (accepted / refused + reason)"), ["screen_seen", "accepted", 200, true], [first[0]?.moment, first[0]?.outcome, first[0]?.http_status, Math.abs(Date.now() - new Date((first[0]?.created_at ?? first[0]?.time ?? first[0]?.at) as string).getTime()) < 120_000]);
    s.partner.answer = () => new Response('{"error":{"code":190,"type":"OAuthException"}}', { status: 400 });
    await at(p, f.slug); await p.locator('[data-question-id="q_mail"] input:visible, input[data-question-id="q_mail"]:visible').first().fill("ada@example.com"); await press(p, "Next");
    const bad = await until(log, v => v.some(r => r.outcome === "refused"), 5000), no = bad.find(r => r.outcome === "refused");
    row("F7/refused: with its reason", F(7, "refused + reason"), [true, 400, true], [!!no, no?.http_status, /400/.test(String(no?.reason))]);
    row("F7/no private value in the log", F(7, "must not: storing private values"), false, JSON.stringify(s.all("SELECT * FROM leadgen_dyn_send_log")).includes("ada@"));
    const q = s.row("SELECT id FROM leadgen_quotes WHERE public_id = ?", f.quote.public_id).id;
    for (let i = 0; i < 60; i++) s.db.prepare("INSERT INTO leadgen_dyn_send_log (quote_id, connector_id, moment, event, outcome, http_status, reason, attempt, test, created_at) VALUES (?, ?, 'screen_seen', 'seen', 'accepted', 200, 'HTTP 200', 1, 1, ?)").run(q, id, Date.now() + i);
    const many = await log();
    row("F7/the last 50, tests labelled", F(7, "its last 50 sends; test label"), [50, 50], [many.length, many.filter(r => Number(r.test) === 1).length]);
    s.partner.answer = () => new Response("{}");
  });
  const span = (v: string, format?: string) => ({ dyn: { vars: { spans: { v: { var: v, ...(format && { format }) } } } } });
  await flow("F8 and F9", F(8, "An answer can set a funnel value"), async () => {
    const pick = { type: "ButtonAnswerGroup", question_id: "q_c", internal_field: "where", answer_type: "enum", required: true, choices: [{ label: "There", value: "there", analytics_id: "there" }, { label: "Here", value: "here", analytics_id: "here" }],
      props: { dyn: { answer_sets: { there: [{ var: "ready:visitor_country", value: "IL" }] } } } };
    const f = await funnel(s, [[head(), pick, next()], [head(), text("r", "Raw {{v:v}}.", span("ready:visitor_country")), text("n", "Name {{v:v}}.", span("ready:visitor_country", "country_name")), next()]]);
    const walk = async (answer: string) => { await at(p, f.slug); await press(p, answer); await press(p, "Next"); await until(async () => (await said(p)).includes("Raw "), Boolean, 4000); return said(p); };
    const there = await walk("There");
    row("F8/the picked answer sets the value", F(8, "ready values like visitor country can be overwritten this way"), true, there.includes("Raw IL."));
    row("F9/country name", F(9, "country name (IL → Israel)"), true, there.includes("Name Israel."));
    row("F8/another answer doesn't set it", F(8, "On any answer: When picked, set"), false, (await walk("Here")).includes("Raw IL."));
  });
  await flow("F10", F(10, "Segments look"), async () => {
    const f = await funnel(s, [[head(), next()], [head(), next()], [head(), next()], [head(), next()]]), [a, b, c, d] = f.sections.map(x => x.public_id);
    await s.ok("PUT", `/dyn/l6/progress?quote=${f.quote.public_id}`, { sections: { segments: [{ label: "First", screens: [a] }, { label: "Second", screens: [b] }, { label: "Third", screens: [c] }, { label: "Fourth", screens: [d] }], look: "segments", gap_px: 6, corner_px: 3, label: "centred", hide_on: [], hide_unmapped: false, count_current: true } });
    const frame = (await s.ok("GET", `/funnels/${f.id}/frame`)).frame_config ?? { version: 1, template: "centered" };
    await s.call("PUT", `/funnels/${f.id}/frame`, { frame_config_json: { ...frame, progress: { ...(frame.progress ?? {}), style: "dyn_sections" } } });
    await at(p, f.slug); await press(p, "Next");
    const seen = await until(() => p.evaluate(() => { const w = globalThis as any, all = [...w.document.querySelectorAll('[data-frame-region="progress"] *, [data-lg-dyn-progress] *')].filter((e: any) => e.checkVisibility()); const host = w.document.querySelector('[data-lg-dyn-seg]')?.parentElement; if (!host) return null;
      const r = [...host.children].map((e: any) => e.getBoundingClientRect()); return { n: r.length, gap: Math.round(r[1].left - r[0].right), corner: w.getComputedStyle(host.querySelector('[data-lg-progress-track]')).borderTopLeftRadius, filled: [...host.querySelectorAll('[data-lg-progress-fill]')].filter((e: any) => e.style.width === '100%').length, label: ["First", "Second", "Third", "Fourth"].filter(t => all.some((e: any) => e.children.length === 0 && e.textContent.trim() === t)) }; }), Boolean, 3000);
    if (process.env.P5_DUMP) console.log("DUMP10", await p.evaluate(() => [...(globalThis as any).document.querySelectorAll('[data-frame-region="progress"]')].map((e: any) => e.outerHTML).join().slice(0, 3000)));
    row("F10/segments, gap, corners, one centred label", F(10, "N segments, M filled, gap, corners; one centred label"), { n: 4, gap: 6, corner: "3px", filled: 2, label: ["Second"] }, seen);
  });
  await flow("F11", F(11, "Custom styling box"), async () => {
    const f = await funnel(s, [[head(), next()]], { looks: { custom_styling: ".lg-btn{letter-spacing:3px} body{outline:5px solid red}" } });
    await at(p, f.slug);
    row("F11/the styles are drawn", F(11, "styles only, scoped to the funnel page"), ["3px"], await css(p, ".lg-btn", "letter-spacing"));
    row("F11/nothing outside the funnel is touched", F(11, "scoped to the funnel page"), false, await p.evaluate(() => (globalThis as any).getComputedStyle((globalThis as any).document.body).outlineWidth === "5px"));
    const theme = `/funnels/${f.id}/theme`, kept = s.row("SELECT theme_json t FROM leadgen_funnels WHERE public_id = ?", f.id).t;
    for (const [name, bad] of [["a script", ".a{color:red}</style><script>x</script>"], ["an outside file", ".a{background:url(https://example.com/a.png)}"], ["an outside sheet", "@import 'https://example.com/a.css';"]] as const) {
      const r = await s.call("PUT", theme, { looks: { custom_styling: bad } });
      same(`F11/${name} is refused`, F(11, "must not: scripts, outside files, part-level use"), [true, kept], [r.status >= 400, s.row("SELECT theme_json t FROM leadgen_funnels WHERE public_id = ?", f.id).t]);
    }
    const part = await s.call("PATCH", `/sections/${f.sections[0]!.public_id}`, { content_json: { components: [{ ...head(), look: { custom_styling: ".a{color:red}" } }, next()] } });
    same("F11/not on a part", F(11, "must not: part-level use"), true, part.status >= 400 || !JSON.stringify(await s.ok("GET", `/sections/${f.sections[0]!.public_id}`)).includes("custom_styling"));
  });

  const base = { roles: { brand_primary: "#1B3A5C", accent: "#2E6BB0", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" }, controls: { field_height: "medium", button_size: "m", corners: "rounded" }, button_style: { fill: "fill" } };
  const library = async (name: string, font: string) => (await s.ok("POST", "/themes", { name, ...base, typography: { headline_font: font, body_font: font, base_px: 16, headline_weight: 700 } })).item.id as string;
  for (const font of ["Newsreader", "Inter", "Roboto Mono"]) await flow(`B1/${font}`, B(1, "fonts load"), async () => {
    const f = await funnel(s, [[head(), next()]], { theme_json: { theme_id: await library(`Example ${font}`, font) } }), files: string[] = [], note = (r: any) => { if (/\.woff2/.test(r.url())) files.push(`${r.status()} ${r.url()}`); };
    p.on("response", note);
    await at(p, f.slug);
    const drawn = await p.evaluate(async name => { const d = (globalThis as any).document; await d.fonts.ready; return [[...d.fonts].some((x: any) => x.family.replace(/['"]/g, "") === name && x.status === "loaded"), (globalThis as any).getComputedStyle(d.querySelector("h1, h2, .lg-headline")).fontFamily.includes(name)]; }, font);
    p.off("response", note);
    row(`B1/${font} is served and drawn`, B(1, "serve them"), [true, true], drawn);
    row(`B1/${font}: only the chosen one is loaded`, B(1, "loaded only when chosen"), [], files.filter(u => !u.toLowerCase().includes(font.toLowerCase().split(" ")[0]!)));
  });
  await flow("B2", B(2, "The fade behind a pinned button"), async () => {
    const pinned = next("go", { dyn: { stick: { to: "bottom" }, button_look: { fade: true } } });
    const fade = async (looks?: Obj) => { const f = await funnel(s, [[head(), text("a", "Words"), pinned]], looks && { looks }); await at(p, f.slug); return p.evaluate(() => { const w = globalThis as any; return [...w.document.querySelectorAll("*")].flatMap((e: any) => [null, "::before", "::after"].map(x => w.getComputedStyle(e, x).backgroundImage)).filter((x: string) => x.includes("gradient")).join(" "); }); };
    row("B2/unset: today's white", B(2, "unset = today's white"), true, /255, 255, 255/.test(await fade()));
    const set = await fade({ pinned_bar: { "box.overlay.colour": HEX } });
    row("B2/set: the bar's overlay fill", B(2, "uses the pinned bar look's overlay fill when one is set"), true, set.includes("194, 24, 91"));
  });
  await flow("B3", B(3, "settings save where edited"), async () => {
    const id = await library("Shared example", "Inter"), one = await funnel(s, [[head(), next()]], { theme_json: { theme_id: id } }), two = await funnel(s, [[head(), next()]], { theme_json: { theme_id: id } }), before = (await s.ok("GET", `/themes/${id}`)).item;
    await s.ok("PUT", `/funnels/${one.id}/theme`, { looks: { headline: { "text.size": 47 } } });
    same("B3/the shared theme is untouched", B(3, "the saved theme is a starting point"), [], diff(before, (await s.ok("GET", `/themes/${id}`)).item));
    await at(p, one.slug); const mine = await css(p, H, "font-size"); await at(p, two.slug);
    row("B3/saved in this funnel, not in the other", B(3, "settings save where edited"), [true, false], [mine[0] === "47px", (await css(p, H, "font-size"))[0] === "47px"]);
  });
  await flow("B4", B(4, "Side by side"), async () => {
    const yes = { type: "TwoButtonYesNo", question_id: "q_yn", internal_field: "yn", answer_type: "boolean", props: { dyn: { choice_look: { look: "side_by_side" } } } };
    for (const [name, theme] of [["no theme", undefined], ["a card theme", { theme_json: { theme_id: await library("Cards example", "Inter") } }]] as const) {
      const f = await funnel(s, [[head(), yes, next()]], theme as Obj | undefined);
      for (const width of [390, 1280]) { await at(p, f.slug, width);
        const r = await p.evaluate(() => [...(globalThis as any).document.querySelectorAll('[data-question-id="q_yn"] button, [data-question-id="q_yn"] [data-lg-choice]')].filter((e: any) => e.checkVisibility()).map((e: any) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top)]; }));
        row(`B4/${name}`, B(4, "an explicit Side by side draws side by side in every theme"), [true, true], [r.length >= 2 && Math.abs(r[0]![1]! - r.at(-1)![1]!) < 3, r.length >= 2 && r[0]![0]! < r.at(-1)![0]!], width); }
    }
  });
  await flow("B5", B(5, "fold-out FAQ"), async () => {
    const f = await funnel(s, [[head(), { type: "Stack", question_id: "faq", props: { dyn: { show_as: { mode: "collapsible" } } }, children: [text("fh", "The question", { role: "heading" }), text("fb", "The hidden answer")] }, next()]]);
    await at(p, f.slug);
    const open = () => p.evaluate(() => [...(globalThis as any).document.querySelectorAll("p,div,span")].some((e: any) => e.children.length === 0 && e.textContent.trim() === "The hidden answer" && e.checkVisibility() && e.getBoundingClientRect().height > 4 && (() => { let q = e; while (q) { if (q.getBoundingClientRect().height < 2 && (globalThis as any).getComputedStyle(q).overflow !== "visible") return false; q = q.parentElement; } return true; })()));
    row("B5/starts closed", B(5, "start closed"), false, await open());
    await p.getByText("The question", { exact: true }).first().click();
    row("B5/a tap opens it", B(5, "fold on tap"), true, await until(open, Boolean, 2500));
    await p.getByText("The question", { exact: true }).first().click();
    row("B5/a second tap closes it", B(5, "fold on tap"), false, await until(open, v => !v, 2500));
    put("B5/on a paywall", "NOT CHECKED", { line: B(5, "FAQ on a paywall"), why: "a screen with a payment form belongs to P8; checked here on a plain screen" });
  });
  await flow("B6", B(6, "Loading steps"), async () => {
    const steps = { type: "LoadingSteps", question_id: "load", props: { steps: ["Step one", "Step two"], fill: { curve: "steady", seconds: 1 } } }, f = await funnel(s, [[head(), steps, next()]]);
    const pop = await s.ok("POST", "/sections", { section_name: "Half way", headline_text: "Half way there", activity: "quote_funnel", vertical: "finance", status: "active", display_mode: "popup", content_json: { components: [head("pt"), text("pw", "Pop-up words"), next("pn", { label: "Fine" })] } });
    await s.ok("PUT", `/dyn/l7/settings?quote=${f.quote.public_id}`, { rules: [{ id: "half", popup: pop.public_id, trigger: { kind: "part_percent", part: "load", percent: 50 } }] });
    await at(p, f.slug);
    row("B6/a pop-up opens at half of the loading", B(6, "report progress like the other loaders"), true, await until(async () => (await said(p)).includes("Pop-up words"), Boolean, 6000));
  });
  await flow("B7", B(7, "every control must draw what it saves"), async () => {
    const choices = ["One", "Two"].map(label => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() }));
    const f = await funnel(s, [[head(), { type: "MultiChoiceCardGroup", question_id: "q_m", internal_field: "m", answer_type: "array", choices }, next()], [head(), { type: "ButtonAnswerGroup", question_id: "q_b", internal_field: "b", answer_type: "enum", choices }, next("go2")]]);
    const e = await s.open(), line = B(7, "every control must draw what it saves (check 7)");
    const set = async (i: number, qid: string, control: string, value: string) => {
      await e.goto(`${EDITOR}/admin/leadgen/sections/${f.sections[i]!.public_id}/edit?quote_id=${f.quote.public_id}`);
      const box = e.locator(`[data-insp-control="${control}"]`).first();
      await until(() => e.evaluate(([q, c]) => { const d = (globalThis as any).document, b = d.querySelector(`[data-insp-control="${c}"]`); if (b?.closest("[data-insp-entry]")?.checkVisibility()) { for (let x = b.parentElement; x; x = x.parentElement) if (x.tagName === "DETAILS") x.open = true; return true; } d.querySelector(`[data-outline-qid="${q}"] [data-outline-row]`)?.click(); return false; }, [qid, control] as const).catch(() => false), Boolean);
      await e.locator('[data-insp-tab-btn="Style"]:visible, [data-insp-tab-btn="style"]:visible').first().click();
      await box.evaluate((b: any, v) => { const hex = b.querySelector("[data-insp-hex]"), o = [...b.querySelectorAll("[data-insp-option]")].find((x: any) => x.dataset.inspOption === v), w = globalThis as any; if (o) return o.click(); const i = hex ?? b.querySelector("input"); i.focus(); Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, "value")!.set!.call(i, v); for (const n of ["input", "change"]) i.dispatchEvent(new w.Event(n, { bubbles: true })); i.blur(); }, value);
      const sent = e.waitForResponse(r => r.request().method() === "PATCH", { timeout: 6000 }).catch(() => null);
      await e.locator("#lg-section-save").click(); const all = e.locator("[data-insp-save-all]"); await Promise.race([sent, all.waitFor().catch(() => {})]); if (await all.isVisible().catch(() => false)) await all.click();
      const r = await sent, again = e.waitForEvent("load", { timeout: 6000 }).catch(() => null); if (!r?.ok()) throw new Error(`${control}: ${r ? (await r.text()).slice(0, 150) : "nothing sent"}`);
      await again;
    };
    const paint = (q: string, names: string[]) => p.evaluate(([sel, list]) => { const w = globalThis as any, r = w.document.querySelector(sel); return [r, ...r.querySelectorAll("*")].flatMap((x: any) => list.map((n: string) => w.getComputedStyle(x).getPropertyValue(n))); }, [q, names] as [string, string[]]);
    await flow("B7/Multi-select, Picked answer colour", line, async () => { await set(0, "q_m", "part-multi-select/style/picked-answer-colour", HEX); await at(p, f.slug); await press(p, "One"); await p.waitForTimeout(500); row("B7/Multi-select, Picked answer colour", line, true, (await paint('[data-question-id="q_m"]', ["background-color", "border-top-color"])).includes(PINK)); });
    await flow("B7/Button, Corners", line, async () => { await set(0, "go", "part-button/style/corners", "Pill"); await at(p, f.slug); const r = await css(p, ".lg-btn[data-question-id], [data-question-id=go] .lg-btn, .lg-btn", "border-top-left-radius", "height"); row("B7/Button, Corners", line, true, parseFloat(r[0]!) >= parseFloat(r[1]!) / 2 - 1); });
    await flow("B7/Choice, Answer text colour", line, async () => { await set(1, "q_b", "part-choice/style/more-style/answer-text-colour", HEX); await at(p, f.slug); await press(p, "Next"); await p.waitForTimeout(500); row("B7/Choice, Answer text colour", line, true, (await paint('[data-question-id="q_b"]', ["color"])).includes(PINK)); });
    await flow("B7/Page frame, Width on desktop", line, async () => {
      await s.ok("PUT", `/funnels/${f.id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { max_width_px: 620 } } }); await at(p, f.slug, 1280);
      row("B7/Page frame, Width on desktop", line, true, await p.evaluate(() => [...(globalThis as any).document.querySelectorAll("#lg-funnel-root, #lg-funnel-root *")].some((x: any) => Math.round(x.getBoundingClientRect().width) === 620)), 1280); });
    await e.context().close();
  });
}
