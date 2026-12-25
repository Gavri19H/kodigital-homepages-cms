// Cards keep their own save. A funnel's nearer values still compete with a saved Column at draw time.
import { createHash } from "node:crypto";
import { parse } from "postcss";
import { expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { previewRequestBody } from "../src/admin/leadgen/studio/preview";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { funnelOwnBody } from "../src/public/leadgen/dynamic/r6-m02/funnel-look";
import { todayRenderer } from "./helpers/dyn-look-base";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

const theme = {
  id: "thm_sample", name: "Sample",
  roles: { brand_primary: "#335577", accent: "#568123", page_bg: "#FFFFFF", card: "#EEEEEE",
    text: "#222222", success: "#007700", error: "#990000" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const frames = [{ card: "bare" }, { card: "card" }, { card: "card", max_width_px: 510 }];
type Level = "theme" | "funnel";
type Values = Record<string, string | number>;

async function fixture(inline = false, nested = false) {
  const visitor = await todayRenderer();
  const db = seed();
  onTestFinished(() => db.close());
  const { kv, store } = makeKvStub();
  Object.assign(kv, { async list({ prefix = "" }) {
    return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true };
  } });
  const bindings = { ...env(db), CACHE: kv };
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants").get() as { public_id: string };
  const title = { type: "QuestionHeadline", question_id: "title", bind: "section_headline" };
  const content = JSON.stringify({ components: nested ? [
    { type: "CardPanel", question_id: "panel", children: [title], look: { info_card: { "box.fill.colour": "#AB5678" } } },
  ] : [title] });
  db.prepare("UPDATE leadgen_sections SET content_json=?").run(content);
  const row = () => db.prepare("SELECT * FROM leadgen_funnels").get() as { quote_id: number; theme_json: string };
  const saved = async () => inline ? null : getThemeRecord(kv, theme.id);
  const read = async () => ({ funnel: JSON.parse(row().theme_json), theme: await saved() });
  const ref = inline ? { version: 1 } : { theme_id: theme.id };
  function start(section_slot: typeof frames[number]) {
    store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
    db.prepare("UPDATE leadgen_funnels SET theme_json=?, frame_config_json=?").run(
      JSON.stringify({ ...ref, engine: "dyn" }), JSON.stringify({ version: 1, template: "centered", section_slot }));
  }
  async function send(url: string, method: string, body?: object) {
    const res = await admin.request(url, { method, headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body) }, bindings);
    if (res.status !== 200) throw new Error(method + " " + url + ": " + await res.text());
    return JSON.parse(await res.text());
  }
  const api = "/api/admin/leadgen/";
  async function card(scope: Level, values: Values | null) {
    if (scope === "theme") return send(api + "themes/" + theme.id, "PATCH", { card_defaults: values });
    const url = api + "funnels/" + FUNNEL + "/theme";
    return send(url, "PUT", values === null ? { theme_json: { ...ref, card_defaults: null } }
      : funnelOwnBody(await send(url, "GET"), await saved(), { card_defaults: values }));
  }
  const plan = (scope: Level, changes?: object) => send(api + "looks/plan", "POST", {
    scope, targetId: scope === "theme" ? theme.id : FUNNEL, role: "column", changes,
  });
  async function box(scope: Level, changes: object) {
    const { requests } = await plan(scope, changes);
    expect(requests.length).toBeGreaterThan(0);
    for (const q of requests) await send(q.url, q.method, q.body);
  }
  async function draw(section_slot: typeof frames[number]) {
    const funnel = row();
    const site = { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
    const input = await visitor.resolve(bindings.DB, site, funnel, variant);
    const visitorPage = visitor.page(input, await saved());
    const preview = async (body: object) => (await send(api + "sections/preview", "POST", body)).preview;
    const base = { section_public_id: SEC.a, headline: "Synthetic 0", subheadline: null };
    const framed = previewRequestBody({ content, viewport: "desktop", funnelPublicId: FUNNEL, variantPublicId: variant.public_id });
    const play = await preview({ ...base, ...previewRequestBody({ content, viewport: "mobile", funnelPublicId: null }),
      runtime: true, theme_from: framed.frame_context });
    const screen = await preview({ ...base, ...framed });
    const canvas = await preview({ ...base, ...framed, picture_editor: true, studio_canvas: true, studio_funnel: FUNNEL,
      studio_variant: variant.public_id, sim: { state: "selected", answers: {} } });
    for (const html of [visitorPage, screen.html, canvas.html]) {
      expect(html).toContain("lg-frame-slot--" + section_slot.card);
      expect(html).toContain('class="lg-question-card');
    }
    expect(play.events_html).toContain('class="lg-question-card');
    return { visitor: styles(visitorPage), play: styles(play.events_html), preview: screen.css as string, canvas: canvas.css as string };
  }
  return { start, read, card, box, plan, draw };
}
function styles(html: string) {
  return Array.from(html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g), m => m[1]).join("\n");
}

// Expected declarations and sources from 4f2c8f33. The space group covers both inset and outer gaps.
const sides = (prefix: string, n: number) => Object.fromEntries(["top", "right", "bottom", "left"].map(side => [prefix + side, n]));
const spaces = (pad: number, margin: number) => ({ ...sides("box.pad.", pad), "place.above": margin, "place.below": margin });
const boxes = {
  colour: { "box.fill.colour": "#326478" },
  border: { "box.border.colour": "#486273", "box.border.width": 3, "box.border.style": "solid" },
  corners: { "box.corners.all": 11 },
  shadow: { "box.shadow.step": "sm" },
  space: spaces(19, 9),
};
const cards: [string, Values, keyof typeof boxes, Values, Values][] = [
  ["background", { background_role: "accent" }, "colour", { "box.fill.colour": "accent" }, { background: "#568123" }],
  ["border", { border_role: "error" }, "border", { "box.border.colour": "error" }, { border: "1px solid #990000" }],
  ["corners", { radius: "xl" }, "corners", { "box.corners.all": "xl" }, { "border-radius": "20px" }],
  ["shadow", { shadow: "lg" }, "shadow", { "box.shadow.x": 0, "box.shadow.y": 8, "box.shadow.blur": 24,
    "box.shadow.spread": 0, "box.shadow.colour": "#1B3A5C14" }, { "box-shadow": "0 8px 24px rgba(27,58,92,.08)" }],
  ["exact-sizes/padding", { padding_px: 23 }, "space", sides("box.pad.", 23), { padding: "23px" }],
  ["exact-sizes/margin", { margin_px: 17 }, "space", { "place.above": 17, "place.below": 17 },
    { "margin-top": "17px", "margin-bottom": "17px" }],
  ["exact-sizes/border-thickness", { border_width_px: 5 }, "border", { "box.border.width": 5 }, { border: "5px solid #E9EDF3" }],
  ["exact-sizes/corner-radius", { radius_px: 21 }, "corners", { "box.corners.all": 21 }, { "border-radius": "21px" }],
];
function columnCss(v: Values) {
  const css: Values = {};
  if (v["box.fill.colour"]) css["background-color"] = v["box.fill.colour"] === "accent" ? "var(--lg-dyn-role-accent)" : v["box.fill.colour"];
  if (v["box.border.width"]) {
    css["border-width"] = v["box.border.width"] + "px";
    css["border-style"] = "solid";
    css["border-color"] = v["box.border.colour"] === "error" ? "var(--lg-dyn-role-error)" : "#486273";
  }
  const radius = v["box.corners.all"];
  if (radius) css["border-radius"] = radius === "xl" ? "var(--lg-radius-xl)" : radius + "px";
  if (v["box.shadow.step"]) css["box-shadow"] = "var(--lg-shadow-sm)";
  if (v["box.shadow.blur"]) css["box-shadow"] = "0px 8px 24px 0px #1B3A5C14";
  if (v["box.pad.top"]) {
    for (const side of ["top", "right", "bottom", "left"]) css["padding-" + side] = v["box.pad." + side] + "px";
    css["margin-top"] = v["place.above"] + "px";
    css["margin-bottom"] = v["place.below"] + "px";
  }
  return css;
}

// Read the actual declarations, including the frame's later overrides and X41. Play supplies
// the frameless Column selector in its runtime document. Its screen is mounted into the frame.
const widths = [550, 390, 1280]; // between the breakpoints, phone, desktop
const blank = () => ({ box: {} as Values, question: {} as Values, frame: {} as Values, reset: "" });
const sheets = new Map<string, ReturnType<typeof blank>[]>();
function sheet(css: string, frame: string, play: boolean) {
  const key = frame + play + createHash("sha256").update(css).digest("hex");
  const cached = sheets.get(key);
  if (cached) return cached;
  const result = widths.map(blank);
  const target = play ? ".lg-question-card:not(.lg-frame-region .lg-question-card)" : '.lg-frame-region[data-frame-region="section_slot"]';
  parse(css).walkRules(rule => {
    const sel = rule.selector;
    const group = sel.endsWith(" " + target) ? "box"
      : sel === '[data-funnel-design="default-funnel"] .lg-question-card' ? "question"
      : sel.endsWith(".lg-frame-slot--" + frame + " .lg-question-card") ? "frame"
      : sel.endsWith(" .lg-question-card)") && sel.includes("section_slot") ? "clear" : null;
    if (!group) return;
    const query = rule.parent?.type === "atrule" ? rule.parent.params : "";
    widths.forEach((width, i) => {
      if (width < Number(query.match(/min-width:\s*(\d+)px/)?.[1] ?? 0)
        || width > Number(query.match(/max-width:\s*(\d+)px/)?.[1] ?? Infinity)) return;
      const at = result[i]!;
      rule.walkDecls(d => {
        if (group === "clear") {
          if (d.prop === "background" && d.important) at.reset = d.value;
        } else if (group !== "box" || d.important) at[group][d.prop] = d.value;
      });
    });
  });
  sheets.set(key, result);
  return result;
}
const levels = ["theme", "funnel"] as const;
it("keeps both saves and restores the first drawing after resetting the second", async () => {
  const f = await fixture();
  const failures: string[] = [];
  let cells = 0;
  for (const [id, setting, match, old, question] of cards) {
    for (const [kind, column] of Object.entries(boxes)) {
      for (const box of levels) for (const card of levels) for (const first of ["box", "card"]) {
        const nearer = box === "theme" && card === "funnel" && match === kind;
        const expected: Values = nearer ? { ...(kind === "shadow" ? {} : column), ...old } : column;
        const sources = Object.fromEntries(Object.keys(expected).map(k => [k, nearer && k in old
          ? { from: "old", level: "funnel", control: "part-defaults/cards/" + id } : { from: box }]));
        const saveBox = () => f.box(box, column);
        const saveCard = () => f.card(card, setting);
        const boxFirst = first === "box";
        for (const frame of frames) {
          cells++;
          const cell = [id, kind, "box=" + box, "card=" + card, first + " first", JSON.stringify(frame)].join(" ");
          let where = cell;
          try {
            f.start(frame);
            await (boxFirst ? saveBox : saveCard)();
            const before = await f.read();
            const alone = await f.draw(frame);
            await (boxFirst ? saveCard : saveBox)();
            const both = await f.read();
            const after = await f.draw(frame);
            const panel = await f.plan("funnel");
            if (boxFirst) await f.card(card, null);
            else await f.box(box, Object.fromEntries(Object.keys(column).map(k => [k, null])));
            const restored = await f.draw(frame);
            for (const level of levels) {
              expect(before[level]?.card_defaults).toEqual(!boxFirst && level === card ? setting : undefined);
              expect(before[level]?.looks).toEqual(boxFirst && level === box ? { column } : undefined);
              expect(both[level]?.card_defaults).toEqual(level === card ? setting : undefined);
              expect(both[level]?.looks).toEqual(level === box ? { column } : undefined);
            }
            expect(await f.read()).toEqual(before);
            for (const place of Object.keys(after) as (keyof typeof after)[]) {
              const read = (css: string) => sheet(css, frame.card, place === "play");
              expect(read(restored[place])).toEqual(read(alone[place]));
              for (const [j, at] of read(after[place]).entries()) {
                const width = widths[j]!;
                where = [cell, place, width].join(" ");
                expect(at.box).toEqual(columnCss(expected));
                expect(at.question).toMatchObject(question);
                expect(at.reset).toBe(kind === "colour" && !setting.background_role ? "none" : "");
                if (place !== "play") {
                  const bare = frame.card === "bare" || width === 390;
                  expect(at.frame.background).toBe(bare ? "transparent" : undefined);
                  if (frame.max_width_px && width === 1280) expect(at.frame["box-shadow"]).toBe("none");
                }
              }
            }
            where = cell + " panel";
            expect(panel.values).toEqual(expected);
            expect(panel.sources).toEqual(sources);
          } catch (error) {
            failures.push(where + " " + String(error));
          }
        }
      }
    }
  }
  console.log("Cards × Column: " + cells + " cells, " + failures.length + " red");
  expect(cells).toBe(960);
  expect(failures.length, failures.slice(0, 5).join("\n")).toBe(0);
}, 300_000);

it("keeps the inline card and a nested part's own fill through all three Column passes", async () => {
  const f = await fixture(true, true);
  f.start(frames[1]!);
  await f.box("funnel", { ...boxes.colour, "box.fill.colour@phone": "#ABCDEF", "box.fill.colour@desktop": "#112233" });
  for (const own of [false, true]) {
    if (own) await f.card("funnel", { background_role: "accent" });
    for (const [place, css] of Object.entries(await f.draw(frames[1]!))) {
      const draws = sheet(css, "card", place === "play");
      expect(draws.map(d => d.box["background-color"])).toEqual(["#326478", "#ABCDEF", "#112233"]);
      expect(draws.map(d => d.reset)).toEqual(widths.map(() => own ? "" : "none"));
      expect(css).toMatch(/data-lg-look[^{}]*\.lg-card-panel[^{}]*\{background-color:#AB5678!important/);
    }
  }
});

it("lifts only competing keys and leaves the saved phone and desktop choices intact", async () => {
  const f = await fixture();
  const frame = frames[1]!;
  f.start(frame);
  const column = { "box.corners.all": 11, "box.corners.all@phone": 7, "box.corners.all@desktop": 14,
    "box.shadow.blur": 13, "box.pad.top": 19 };
  await f.box("theme", column);
  await f.card("funnel", { radius: "xl", radius_px: 21, shadow: "lg", padding_px: 23 });
  const panel = await f.plan("funnel");
  expect(panel.values).toEqual({ ...column, "box.corners.all": 21, "box.pad.top": 23,
    "box.shadow.x": 0, "box.shadow.y": 8, "box.shadow.blur": 24, "box.shadow.spread": 0, "box.shadow.colour": "#1B3A5C14" });
  expect(panel.sources["box.corners.all"].control).toBe("part-defaults/cards/exact-sizes/corner-radius");
  for (const [place, css] of Object.entries(await f.draw(frame))) {
    expect(sheet(css, frame.card, place === "play").map(d => d.box)).toEqual([21, 7, 14].map(radius => ({
      "border-radius": radius + "px", "box-shadow": "0px 8px 24px 0px #1B3A5C14", "padding-top": "23px",
    })));
  }
  // S0 row 4344 (corners): the theme's one blur is stored with the other numbers of the column's own shadow.
  expect((await f.read()).theme?.looks).toEqual({ column: { "box.shadow.x": 0, "box.shadow.y": 8, "box.shadow.spread": 0, "box.shadow.colour": "#1420361A", ...column } });
});
