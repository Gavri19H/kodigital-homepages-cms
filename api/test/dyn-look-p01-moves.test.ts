import { readFileSync } from "node:fs";
import { chromium, type Browser } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { LOOK_ROLES } from "../src/public/leadgen/look/shape";
import { mergeThemeLooks, type LookValues, type Looks } from "../src/public/leadgen/look/index";
import { partLookRows } from "../src/public/leadgen/look/write-through";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

// P01-MOVES. Row 112 = PLAN-P01 S1-10 and RQ-P04-33: a page loads the script a stored movement needs. A funnel
// without a stored look keeps its list (contract I1).

const site = "moves";
const title = (question_id: string, look?: Looks) =>
  ({ type: "QuestionHeadline", question_id, props: { text: question_id }, ...(look && { look }) });
const entrance: LookValues = { "motion.in.type": "slide", "motion.in.duration_ms": 300 };
const plain: LookValues = { "text.weight": 700 };
let db: SqliteDb;

beforeEach(() => {
  db = seed();
  addSite(db, site, "Example", "home");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 61, 1)").run(site);
  for (const [name, id] of Object.entries(SEC)) content(id, title(name));
  theme();
});
afterEach(() => db.close());

function content(section: string, ...components: object[]) {
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components }), section);
}
function theme(looks?: Looks) {
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ engine: "dyn", ...(looks && { looks }) }), FUNNEL);
}
async function visitor(): Promise<string[]> {
  const response = await leadgenPublicRouter.request(`https://${site}.example/lg`, { headers: { Cookie: "ko_sid=test" } },
    { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" });
  expect(response.status).toBe(200);
  const names = new Map(Object.entries(LG_DYN_PACKS).map(([name, pack]) => [pack.file, name]));
  return Array.from((await response.text()).matchAll(/<script src="\/lg\/runtime\/dyn\/([^"]+)"/g), m => names.get(m[1]!) ?? "engine");
}
async function play(section: string, ...components: object[]): Promise<string[]> {
  const reply = await call(db, "POST", "/api/admin/leadgen/sections/preview", {
    section_public_id: section, content_json: { components }, theme_from: { funnel_public_id: FUNNEL },
    viewport: "mobile", runtime: true, studio_play: true, play_screen: true,
  });
  expect(reply.status).toBe(200);
  const { events_html } = reply.json.preview as { events_html: string };
  return Array.from(events_html.matchAll(/<script data-lg-dyn-pack="([^"]+)"/g), m => m[1]!);
}

describe("112: the scripts a stored movement needs", () => {
  const cases: [string, LookValues][] = [
    ["an entrance", entrance],
    ["only a wait", { "motion.in.delay_ms": 200 }],
    ["an entrance on phones only", { "motion.in.type@phone": "pop" }],
    ["an entrance on desktop only", { "motion.in.type@desktop": "fade" }],
    ["a loop", { "motion.loop.effect": "pulse" }],
  ];
  for (const [name, values] of cases) {
    it(`the theme stores ${name}: visitor page and Play load the player`, async () => {
      theme({ headline: { ...plain, ...values } });
      expect(await visitor()).toContain("l5");
      expect(await play(SEC.a, title("a"))).toContain("l5");
    });
    it(`a part of the second screen stores ${name}: visitor page and that screen's Play load it once`, async () => {
      const look = { headline: { ...plain, ...values } };
      content(SEC.b, title("b", look));
      expect((await visitor()).filter(pack => pack === "l5")).toEqual(["l5"]);
      expect(await play(SEC.b, title("b", look))).toContain("l5");
      expect(await play(SEC.a, title("a"))).not.toContain("l5");
    });
  }

  it("a movement saved through the editor's save loads, and cleared again gives back the first list", async () => {
    const before = await visitor();
    let node: object = title("b");
    const save = async (changes: Record<string, unknown>) => {
      const plan = planLookSave({ scope: "part", targetId: SEC.b, rows: partLookRows(node as never),
        current: { section: { content_json: { components: [node] } }, nodePath: [0] }, role: "headline", changes: changes as never });
      const request = lookSaveRequests(plan)[0]!;
      const reply = await call(db, request.method, request.url, request.body);
      expect(reply.status, JSON.stringify(reply.json)).toBe(200);
      const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.b) as { content_json: string };
      node = JSON.parse(row.content_json).components[0];
    };
    for (let round = 0; round < 2; round++) {
      await save(entrance);
      expect(node).toHaveProperty("look.headline", entrance);
      expect(await visitor()).toContain("l5");
      await save({ "motion.in.type": null, "motion.in.duration_ms": null });
      expect(await visitor()).toEqual(before);
    }
  });

  it("no movement stored: today's list, also with other looks", async () => {
    const before = await visitor();
    expect(before).not.toContain("l5");
    theme({ headline: plain });
    content(SEC.b, title("b", { headline: { "text.size": 24 } }));
    expect(await visitor()).toEqual(before);
    expect(await play(SEC.b, title("b"))).not.toContain("l5");
  });

  it("the funnel's value wins over the saved theme's, and a cleared one loads nothing", () => {
    ensureDynamicRegistered();
    const list = (saved?: Looks, funnel?: Looks) =>
      packsFor({ sections: [{ components: [] }] } as never, null, undefined, undefined,
        mergeThemeLooks(saved, funnel));
    const saved = { headline: { "motion.in.type": "fade" } };
    expect(list(saved).first).toContain("l5");
    expect(list(undefined, saved).first).toContain("l5");
    expect(list(saved, { headline: { "motion.in.type": null } } as never)).toEqual(list());
  });

  it("a layout box of the second screen stores an entrance: its scripts load too", async () => {
    const box = { type: "Stack", question_id: "box", look: { group_box: entrance }, children: [title("inside")] };
    content(SEC.b, box);
    expect(await visitor()).toContain("l5");
    expect(await play(SEC.b, box)).toContain("l5");
  });

  // The part player moves the element that IS the part. On ef87bf32 a movement stored on any other element loaded nothing.
  const parts = ["answer_list", "body_text", "button", "chip", "divider", "group_box", "headline", "info_card", "input", "legal_text",
    "picture", "pinned_bar", "sub_line"];
  const others = LOOK_ROLES.filter(role => !parts.includes(role));
  const moving: [string, string | number][] = [["motion.in.type", "scale"], ["motion.in.delay_ms", 200], ["motion.in.type@desktop", "fade"], ["motion.loop.effect", "pulse"]];
  const asked = (look: Looks | undefined, level: "part" | "theme") => {
    ensureDynamicRegistered();
    const part = { type: "CardPanel", question_id: "t", props: {}, ...(level === "part" && look && { look }) };
    return packsFor({ sections: [{ components: [part] }] } as never, null, undefined, undefined, level === "theme" ? look : undefined, { first: [part], all: [part] });
  };
  it.each(["part", "theme"] as const)("a movement on an element that is no part, stored on the %s, loads no player", level => {
    expect(parts.filter(role => !LOOK_ROLES.includes(role))).toEqual([]);
    expect(others.length).toBeGreaterThan(20);
    for (const [key, value] of moving) {
      for (const role of others) {
        const list = asked({ [role]: { [key]: value } } as Looks, level);
        expect([role, key, [...list.first, ...list.later].includes("l5")]).toEqual([role, key, false]);
        // The pop-up's and the page's own scripts read the movement by its new name (row 114).
        if (role !== "popup" && role !== "page") expect([role, key, list]).toEqual([role, key, asked(undefined, level)]);
      }
      for (const role of parts) expect([role, key, asked({ [role]: { [key]: value } } as Looks, level).first.includes("l5")]).toEqual([role, key, true]);
    }
  });
  it("a card whose title has a movement asks for the scripts of a card without one", async () => {
    const card = (look?: Looks) => ({ type: "CardPanel", question_id: "card", props: {}, ...(look && { look }), children: [title("inside")] });
    content(SEC.a, card({ card_title: plain }));
    const [before, played] = [await visitor(), await play(SEC.a, card({ card_title: plain }))];
    const moved = card({ card_title: { ...plain, "motion.in.type": "scale" } });
    content(SEC.a, moved);
    expect([await visitor(), await play(SEC.a, moved)]).toEqual([before, played]);
    theme({ card_title: { "motion.in.type": "scale" } });
    content(SEC.a, card({ card_title: plain }));
    expect(await visitor()).toEqual(before);
  });
  it.each(["", "@phone", "@desktop"])("the theme moves the button%s: the page loads the player", async width => {
    theme({ button: { ["motion.in.type" + width]: "fade" } as LookValues });
    expect(await visitor()).toContain("l5");
    theme({ page: { ["motion.in.type"]: "fade" } });
    expect(await visitor()).toContain("l5"); // By the theme's motion group, as on ef87bf32.
  });

  // The names of RQ-P04-33, word for word. A name joins the page when its client/pack-<name>.ts exists.
  it.each([
    ["motion.in.type", "headline", ["l5-look"]],
    ["motion.out.type", "popup", ["l5-look", "l5-look-leave"]],
    ["motion.loop.effect", "button", ["l5-look", "l5-look-loop"]],
    ["motion.count.from", "big_number", ["l5-look", "l5-look-count"]],
    ["motion.in.type", "page", ["l5-look", "l5-look-screen"]],
    ["state.picked.effect", "answer_card", ["l5-look", "l5-look-effects"]],
    ["state.busy.fill", "button", ["l5-look-effects"]],
    ["state.picked.fill", "answer_card", []],
  ])("%s on %s asks for the order's look scripts", (key, role, names) => {
    const part = { type: "TextBlock", question_id: "t", props: {}, look: { [role]: { [key]: 1 } } };
    const { first, later } = packsFor({ sections: [{ components: [] }, { components: [part] }] } as never);
    expect(first).toEqual([]);
    expect(later.filter(name => name.startsWith("l5-look")).sort()).toEqual(names);
  });
});

// Row 114 = RQ-P04-31: the look sheet writes a movement as --lg-look-play-<phase>-<value>. The players in the live
// packs read another name and keep their bytes, so what counts is that the stored movement still plays on the page.
describe("114: the movement's own variable names", () => {
  it("the hand-over script passes on every name the part player reads", () => {
    const style = { textContent: "" };
    new Function("document", LG_DYN_PACKS["l5-look"]!.js)({ createElement: () => style, head: { appendChild() {} } });
    const player = readFileSync("src/public/leadgen/dynamic/l5/client/motion.ts", "utf8");
    const read = [...player.matchAll(/"--lg-look-motion-([\w-]*\w)"/g)].map(match => match[1]!);
    expect(read).toEqual(["loop-effect", "loop-duration_ms", "loop-repeat"]); // The entrance's names are put together in the player.
    for (const name of read) expect(style.textContent).toContain(`--lg-look-motion-${name}:var(--lg-look-play-${name})`);
  });
  let browser: Browser;
  beforeAll(async () => { browser = await chromium.launch(); }, 60_000);
  afterAll(() => browser?.close());

  async function open(width: number) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    const environment = { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" };
    await page.route("**/*", async route => {
      const request = route.request();
      if (new URL(request.url()).hostname !== site + ".example" || request.method() !== "GET") return route.abort();
      const reply = await leadgenPublicRouter.request(request.url(), { headers: { Cookie: "ko_sid=test" } }, environment);
      return route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers), body: Buffer.from(await reply.arrayBuffer()) });
    });
    await page.addInitScript(`window.played = [];
      document.addEventListener("animationstart", event => {
        const el = event.target;
        played.push([el.closest("[data-question-id]")?.getAttribute("data-question-id"), event.animationName,
          getComputedStyle(el).animationDuration, el.style.getPropertyValue("--lg-dyn-motion-from")].join(" "));
      }, true);`);
    await page.goto(`https://${site}.example/lg`);
    return page;
  }

  it("a theme entrance with a part's own length and another phone distance plays with those values", async () => {
    theme({ headline: { "motion.in.type": "slide", "motion.in.distance": 40, "motion.in.duration_ms": 900, "motion.in.distance@phone": 12 } });
    content(SEC.a, title("a"), title("own", { headline: { "motion.in.duration_ms": 350 } }));
    for (const [width, distance] of [[390, "12px"], [1280, "40px"]] as const) {
      const page = await open(width);
      await expect.poll(() => page.evaluate(`played.filter(row => row.includes("lg-dyn-enter")).sort()`),
        { timeout: 10_000 }).toEqual([`a lg-dyn-enter 0.9s translate(0px,${distance})`, `own lg-dyn-enter 0.35s translate(0px,${distance})`]);
      const names = await page.evaluate(`["play", "motion"].map(name =>
        getComputedStyle(document.querySelector('[data-question-id="own"]')).getPropertyValue("--lg-look-" + name + "-in-duration_ms"))`);
      expect(names).toEqual(["350ms", "350ms"]);
      await page.close();
    }
  }, 60_000);

  it("a container's movement stays its own: the parts inside read none", async () => {
    content(SEC.a, { type: "Stack", question_id: "box", look: { group_box: { "motion.in.type": "fade" } }, children: [title("inside")] });
    const page = await open(390);
    const types = await page.evaluate(`Array.from(document.querySelectorAll('[data-lg-look], [data-question-id="inside"]'),
      el => getComputedStyle(el).getPropertyValue("--lg-look-motion-in-type"))`);
    expect(types).toEqual(["fade", ""]);
    await page.close();
  }, 60_000);
});
