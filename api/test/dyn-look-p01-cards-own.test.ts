// S0: Part defaults / Cards edits the question card. Column is the frame's section slot.
import { parse } from "postcss";
import { describe, expect, it, onTestFinished } from "vitest";
import { applyProposal, lookSaveBuilder } from "../scripts/looks-copy/apply-proposal";
import admin from "../src/admin/router";
import { SAVED_THEME_DEFAULT_ROWS } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { funnelOwnBody } from "../src/public/leadgen/dynamic/r6-m02/funnel-look";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { planLookSave } from "../src/public/leadgen/look/save";
import { todayRenderer } from "./helpers/dyn-look-base";
import { ADMIN, FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

const theme = {
  id: "thm_sample", name: "Sample",
  roles: { brand_primary: "#335577", accent: "#568123", page_bg: "#FFFFFF", card: "#EEEEEE", text: "#222222", success: "#007700", error: "#990000" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const settings = [
  ["background", "background_role", "accent", "background:#568123"],
  ["border", "border_role", "accent", "border:1px solid #568123"],
  ["corners", "radius", "xl", "border-radius:20px"],
  ["shadow", "shadow", "none", "box-shadow:none"],
  ["exact-sizes/padding", "padding_px", 23, "padding:23px"],
  ["exact-sizes/margin", "margin_px", 17, "margin-top:17px", "margin-bottom:17px"],
  ["exact-sizes/border-thickness", "border_width_px", 5, "border:5px solid #E9EDF3"],
  ["exact-sizes/corner-radius", "radius_px", 21, "border-radius:21px"],
] as const;
const column = {
  "box.fill.colour": "#326478", "box.border.colour": "#486273", "box.border.width": 3, "box.corners.all": 11,
  "box.shadow.blur": 13, "box.pad.top": 19, "place.above": 9,
};
const frames = [{ card: "card" }, { card: "bare" }, { card: "card", max_width_px: 510 }];
// Visitor declarations of the saved Column on BASE, including the question fill reset (X41).
const columnCss = "background-color:#326478!important;border-width:3px!important;border-color:#486273!important;" +
  "border-radius:11px!important;box-shadow:0px 0px 13px 0px currentColor!important;padding-top:19px!important;margin-top:9px!important";

// The box beside a card setting. S0, 24 Dec: (3352) a colour on the box leaves a card with a background of its OWN alone,
// only a card without one stays see-through (X41); (3356, contract D9) a funnel's own card setting beats the SAVED THEME's
// Column look for the same value, and nothing else of the box. At one and the same level the Column look counts.
const nearer: Record<string, [string, string]> = {
  background: ["background-color:#326478", "background-color:var(--lg-dyn-role-accent)"],
  border: ["border-color:#486273", "border-color:var(--lg-dyn-role-accent)"],
  corners: ["border-radius:11px", "border-radius:var(--lg-radius-xl)"],
  shadow: ["box-shadow:0px 0px 13px 0px currentColor", "box-shadow:0px 0px 0px 0px #00000000"],
  "exact-sizes/padding": ["padding-top:19px", "padding-top:23px"],
  "exact-sizes/margin": ["margin-top:9px", "margin-top:17px"],
  "exact-sizes/border-thickness": ["border-width:3px", "border-width:5px"],
  "exact-sizes/corner-radius": ["border-radius:11px", "border-radius:21px"],
};
const seeThrough = ".lg-question-card){background:none!important}";
function boxBeside(slot: string[], name: string, funnelOverTheme: boolean): string[] {
  const [from, to] = nearer[name]!, box = `{${columnCss}}`;
  expect(columnCss.split(from)).toHaveLength(2);
  expect(slot.filter(rule => rule.endsWith(box))).toHaveLength(1);
  expect(slot.filter(rule => rule.endsWith(seeThrough))).toHaveLength(1);
  return slot.filter(rule => name !== "background" || !rule.endsWith(seeThrough))
    .map(rule => funnelOverTheme && rule.endsWith(box) ? rule.replace(from, to) : rule);
}

function drawing(html: string, card: string, dyn: boolean) {
  expect(html.includes('id="lg-dyn-theme"')).toBe(dyn);
  expect(html.includes(`class="lg-frame-region lg-frame-slot lg-frame-slot--${card} `)).toBe(true);
  expect(html.includes('class="lg-question-card')).toBe(true);
  expect(html.includes('class="lg-card-panel"')).toBe(true);
  const css = parse(Array.from(html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g), m => m[1]).join("\n"));
  const question: string[] = [], panel: string[] = [], slot: string[] = [], frame: string[] = [];
  css.walkRules(r => {
    const target = r.selector === '[data-funnel-design="default-funnel"] .lg-question-card' ? question
      : r.selector === '[data-funnel-design="default-funnel"] .lg-card-panel' ? panel
      : r.selector.endsWith(`.lg-frame-slot--${card} .lg-question-card`) ? frame : undefined;
    const media = target === frame && r.parent?.type === "atrule" ? r.parent.params + " " : "";
    if (target) r.walkDecls(d => { target.push(media + d.prop + ":" + d.value); });
    if (r.selector.includes('[data-frame-region="section_slot"]') || /\.lg-frame-(region|slot)(--[\w-]+)?$/.test(r.selector)) slot.push(r.toString());
  });
  return { question, panel, slot, frame };
}

function fixture(saved: boolean, dyn: boolean, existing = false) {
  const db = seed();
  onTestFinished(() => db.close());
  const { kv, store } = makeKvStub();
  // The cache purge must respect prefixes and leave the theme library alone.
  Object.assign(kv, { async list({ prefix = "" }) {
    return { keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true };
  } });
  const bindings = { ...env(db), CACHE: kv };
  const ref = { theme_id: theme.id };
  const looks = existing ? { looks: { column } } : {};
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: { ...theme, ...looks } }));
  const initial = { ...ref, ...(dyn && { engine: "dyn" }) };
  db.prepare("UPDATE leadgen_funnels SET theme_json=?").run(JSON.stringify(initial));
  // Remove the seed's dynamic headings so the marker alone distinguishes the two engines.
  db.prepare("UPDATE leadgen_sections SET content_json=?").run(JSON.stringify({ components: [
    { type: "CardPanel", question_id: "panel", children: [{ type: "QuestionHeadline", question_id: "title", bind: "section_headline" }] },
  ] }));
  const funnel = () => db.prepare("SELECT * FROM leadgen_funnels").get() as { id: number; quote_id: number; theme_json: string };
  const read = async () => ({ funnel: JSON.parse(funnel().theme_json), theme: await getThemeRecord(kv, theme.id) });
  async function send(path: string, method: string, body?: object) {
    const res = await admin.request("/api/admin/leadgen/" + path, {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }, bindings);
    const text = await res.text();
    expect(res.status, text).toBe(200);
    return JSON.parse(text);
  }
  async function press(id: string, value: unknown) {
    const binding = saved ? SAVED_THEME_DEFAULT_ROWS[id]! : MAP_ROWS.find(r => r.control === id)!.binding;
    const [group, key] = binding.path.split(".");
    const edit = { [group!]: { [key!]: value } };
    if (saved) await send("themes/" + theme.id, "PATCH", edit);
    else {
      const path = "funnels/" + FUNNEL + "/theme";
      const body = value === null ? { theme_json: { ...ref, [group!]: null } }
        : funnelOwnBody(await send(path, "GET"), await getThemeRecord(kv, theme.id), edit);
      await send(path, "PUT", body);
    }
    return read();
  }
  async function draw(section_slot = frames[0]!) {
    const visitor = await todayRenderer(), row = funnel();
    const site = { site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id };
    const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=?").get(row.id);
    const input = await visitor.resolve(bindings.DB, site, {
      ...row, frame_config_json: JSON.stringify({ version: 1, template: "centered", section_slot }),
    }, variant);
    return drawing(visitor.page(input, (await read()).theme), section_slot.card, dyn);
  }
  async function proposeColumn() {
    const n = Object.keys(column).length;
    const result = await applyProposal({
      version: 1, funnel: FUNNEL, theme: { column }, parts: [], unmapped: [],
      counts: { rules: n, exceptions: 0, themeKeys: n, partKeys: 0, unmapped: 0 },
    }, {
      admin: ADMIN, funnelId: FUNNEL, dryRun: false, build: lookSaveBuilder, log() {},
      async fetch(url, init) { return admin.request(String(url), init, bindings); },
    });
    expect(result).toMatchObject({ ok: true, skipped: [], sent: 1 });
    return read();
  }
  const panel = () => send("looks/plan", "POST", {
    scope: saved ? "theme" : "funnel", targetId: saved ? theme.id : FUNNEL, role: "column",
  });
  return { read, press, draw, proposeColumn, panel };
}

describe.each(["funnel", "theme"] as const)("%s · Cards", scope => {
  it.each(settings)("%s stays on the question card through save and clear", async (name, key, value, ...css) => {
    const id = "part-defaults/cards/" + name, saved = scope === "theme";
    const editor = fixture(saved, true), classic = fixture(saved, false);
    const original = await editor.read(), panel = await editor.panel(), before = [];
    for (const frame of frames) before.push(await editor.draw(frame));
    const changed = await editor.press(id, value);
    const card_defaults = { [key]: value };
    expect(changed).toEqual({ ...original, [scope]: { ...original[scope], card_defaults } });
    expect.soft((await editor.panel()).values).toEqual(panel.values);
    // The Column's own chips are named after the two Cards settings with steps (6588df3e, S0 row 4021); they write the Column's look.
    const chips = panel.model.tabs.flatMap((t: { presets?: { control: string }[] }) => t.presets ?? []).map((p: { control: string }) => p.control);
    expect.soft(chips).toEqual(["part-defaults/cards/corners", "part-defaults/cards/shadow"]);
    expect.soft(JSON.stringify(panel.model).split(id)).toHaveLength(chips.includes(id) ? 2 : 1);
    await classic.press(id, value);
    for (const [i, frame] of frames.entries()) {
      const drawn = await editor.draw(frame), old = await classic.draw(frame);
      expect(drawn.question).toEqual(old.question);
      expect(drawn.question).toEqual(expect.arrayContaining(css));
      expect(drawn.question).not.toEqual(before[i]!.question);
      expect(drawn.panel).toEqual(old.panel);
      if (key === "border_width_px") expect(drawn.panel).toContain("border:5px solid #E8ECF2");
      if (key === "border_role") expect(drawn.panel).toContain("border:1px solid #568123");
      // The newer frame has its own overrides above the shared design (dyn-frame.ts).
      expect(drawn.frame).toEqual(expect.arrayContaining(old.frame));
      expect(drawn.frame).toContain(frame.card === "bare" ? "padding:0" : "(max-width: 480px) background:transparent");
      expect(drawn.frame).toEqual(before[i]!.frame);
      expect(drawn.slot).toEqual(before[i]!.slot);
      expect(drawn.frame.includes("(min-width: 640px) box-shadow:none")).toBe(!!frame.max_width_px);
    }
    expect(await editor.press(id, null)).toEqual(original);
    for (const [i, frame] of frames.entries()) expect(await editor.draw(frame)).toEqual(before[i]);
    expect.soft(() => planLookSave({
      scope, targetId: saved ? theme.id : FUNNEL, control: { id, value }, rows: MAP_ROWS,
      current: saved ? original.theme : { theme: original.funnel },
    })).toThrow("keeps its own save");

    // Beside the saved theme's Column the funnel's own card setting counts for its value, the theme's own doesn't.
    const withLook = fixture(saved, true, true), alone = await withLook.read(), page = await withLook.draw();
    expect(page.slot.join("")).toContain(`.lg-frame-region[data-frame-region="section_slot"]{${columnCss}}`);
    expect(page.slot.join("")).toContain(".lg-question-card){background:none!important}");
    const beside = await withLook.press(id, value);
    expect(JSON.stringify(beside.theme?.looks)).toBe(JSON.stringify({ column }));
    expect.soft((await withLook.draw()).slot).toEqual(boxBeside(page.slot, name, !saved));
    expect(await withLook.press(id, null)).toEqual(alone);
    expect(await withLook.draw()).toEqual(page);

    // In the other order the proposal's save used to erase the funnel's card setting.
    await editor.press(id, value);
    const proposed = await editor.proposeColumn();
    expect.soft(proposed[scope].card_defaults).toEqual(card_defaults);
    expect(proposed.funnel.looks).toEqual({ column });
    const bytes = JSON.stringify(proposed.funnel.looks);
    // One number over the funnel's own Cards None draws no shadow until a whole one is chosen.
    const sameLevel = boxBeside(page.slot, name, false).map(rule => name === "shadow" && !saved ? rule.replace("13px 0px currentColor", "13px 0px #00000000") : rule);
    expect((await editor.draw()).slot).toEqual(sameLevel);
    const cleared = await editor.press(id, null);
    expect(JSON.stringify(cleared.funnel.looks)).toBe(bytes);
    expect(await editor.draw()).toEqual(page);
    expect(JSON.stringify((await editor.press(id, value)).funnel.looks)).toBe(bytes);
    expect((await editor.draw()).slot).toEqual(sameLevel);
  });
});
