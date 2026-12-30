import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { buildSync } from "esbuild";
import { parse } from "postcss";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import * as vehicles from "../src/leadgen/vehicles/store";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { makePart, parts } from "./helpers/dyn-look-check7-inputs";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { addSite, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Part = Record<string, any>;
let db: SqliteDb;
beforeEach(async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  vi.spyOn(vehicles, "loadVehicleRenderData").mockResolvedValue({
    snapshot: "test", makes: [{ make_id: 1, name: "Ford", slug: "ford" }], logos: {}, default_featured: [], sample: null,
  });
  db = seed();
  await markNewerEngine(db);
  addSite(db, "motion", "Example", "home");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('motion', 'motion.example', 'active')").run();
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('motion', 61, 1)").run();
});
afterEach(() => {
  db.close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

let serial = 0;
function tile(id: string, name = id, props: Part = {}): Part {
  const entry = "part-" + id;
  const node: Part = makePart(entry, ++serial);
  parts[entry]?.(node);
  return { ...node, question_id: name, props: { ...node.props, ...props } };
}
const text = (role: string) => tile("text", role, { role });
const checkout = {
  source: { offer: "lgpo_00000000000000000000000000" }, products: ["extra_a", "extra_b"],
  picked_first: "extra_b", items: { extra_a: { name: "Option A" }, extra_b: { name: "Option B" } },
};
const searchable = { ...tile("dropdown", "searchable"), type: "SearchableDropdownQuestion" };
const cars = [tile("car"), { ...tile("car", "car_search"), type: "SearchableDropdownQuestion" }];
const cases = [
  tile("addon-offer", "addon", checkout), tile("address"), tile("amount"), ...cars, searchable,
  tile("iconlist", "icons", { text: "One\nTwo", dyn: { icon_list: { items: [{ title: "One" }, { title: "Two" }] } } }),
  tile("name"), tile("plan-cards", "plans", { ...checkout, products: ["plan_a", "plan_b"], picked_first: "plan_b",
    items: { plan_a: { name: "Option A" }, plan_b: { name: "Option B" } } }),
  tile("slider"), tile("table", "table", { columns: ["Item", "Count"], rows: [[{ text: "Options" }, { text: "3" }]] }),
  text("helper"), text("category_label"), tile("trust", "trust", { items: [{ icon: "✓", text: "Details checked" }] }),
  text("reassurance"), text("secure_badge"),
  { type: "LogoStrip", question_id: "logos", props: { logos: [{ mediaId: "/check7/l.webp", alt: "Icon" }] } },
  text("body"), text("heading"), tile("headline"), tile("button"),
  ...["card", "group"].map(id => ({ ...tile(id), children: [tile("text", id + "_child")] })),
];

function motion(node: Part, values: Part): Part {
  return { ...node, props: { ...node.props, dyn: { ...node.props.dyn, motion: values } } };
}

async function save(before: Part[], edited: Part[]) {
  const content = (nodes: Part[]) => ({ components: [tile("text", "before"), ...nodes, tile("text", "after")] });
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content(before)), SEC.a);
  const reply = await admin.request("/api/admin/leadgen/sections/" + SEC.a, {
    method: "PATCH", headers: { "content-type": "application/json", "X-Lg-Look-Read-Back": "1" },
    body: JSON.stringify({ content_json: content(edited) }),
  }, env(db));
  if (reply.status !== 200) throw new Error(reply.status + " " + (await reply.text()).slice(0, 700));
  const page = await leadgenPublicRouter.request("https://motion.example/lg", { headers: { Cookie: "ko_sid=test" } },
    { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" });
  expect(page.status).toBe(200);
  const html = await page.text();
  const doc = miniDocument(html);
  const nodes: Part[] = JSON.parse(doc.querySelector("#lg-config")!.textContent).sections[0].components;
  return { doc, nodes, html };
}

// Run the actual private player functions in Node. Only the test bundle exports them.
const client = "src/public/leadgen/dynamic/l5/client";
const player = buildSync({
  stdin: { contents: readFileSync(client + "/motion.ts", "utf8") + "\nexport { partHost, entryLook, timing };",
    resolveDir: client, loader: "ts" },
  bundle: true, write: false, format: "iife", globalName: "player",
}).outputFiles[0]!.text;

function playback({ doc, nodes, html }: Awaited<ReturnType<typeof save>>, width: number) {
  const loaded = (key: string) => html.includes('src="/lg/runtime/dyn/' + LG_DYN_PACKS[key]!.file + '"');
  expect(loaded("l5")).toBe(true);
  const bridge = { textContent: "" };
  if (loaded("l5-look")) runInNewContext(LG_DYN_PACKS["l5-look"]!.js, {
    document: { createElement: () => bridge, head: { appendChild() {} } },
  });

  // The sheet registers non-inheriting variables. Match its actual selectors, including
  // the two container passes. Each fixture has only one part look for each property.
  const styles = new Map<MiniNode, Map<string, string>>();
  for (const style of doc.querySelectorAll("style")) {
    if (!style.textContent.includes("--lg-look-play-in-")) continue;
    parse(style.textContent).walkRules(rule => {
      const parent = rule.parent;
      if (parent?.type === "atrule" && parent.name === "container") {
        const limit = /(min|max)-width:\s*(\d+)px/.exec(parent.params)!;
        if (limit[1] === "min" ? width < Number(limit[2]) : width > Number(limit[2])) return;
      }
      rule.walkDecls(/^--lg-look-play-in-/, decl => {
        const read = decl.prop.replace("-play-", "-motion-");
        if (!bridge.textContent.includes(read + ":var(" + decl.prop + ")")) return;
        for (const el of doc.querySelectorAll(rule.selector)) {
          if (!styles.has(el)) styles.set(el, new Map());
          styles.get(el)!.set(read, decl.value);
        }
      });
    });
  }
  const { partHost, entryLook, timing } = runInNewContext(player + "\nplayer", {
    CSS: { escape: (id: string) => id },
    getComputedStyle: (el: MiniNode) => ({ getPropertyValue: (key: string) => styles.get(el)?.get(key) ?? "" }),
  });
  return (id: string) => {
    const part = nodes.find(n => n.question_id === id)!;
    const host = partHost(part, doc);
    expect(host, id).toBeTruthy();
    return timing(part, 0, 250, undefined, entryLook(host, part));
  };
}

it.each(["fade_up", "fade", "none"])("plays an edited %s on the part itself", async enter => {
  const page = await save(cases.map(n => motion(n, { enter: "pop" })), cases.map(n => motion(n, { enter })));
  for (const width of [390, 1280]) {
    const read = playback(page, width);
    const missed = cases.map(n => n.question_id).filter(id => {
      const result = read(id);
      return result.look?.enter !== enter || result.enter !== enter || result.durationMs !== (enter === "none" ? 0 : 250);
    });
    expect.soft(missed, String(width)).toEqual([]);
    for (const id of ["before", "card_child", "group_child", "after"]) expect(read(id).look).toBeUndefined();
  }
});

it("keeps the old wait on both car lists while editing the searchable dropdown", async () => {
  const parts = [searchable, ...cars];
  const waiting = (delay_s: number) => parts.map(n => motion(n, { enter: "fade", start: "delay", delay_s }));
  const page = await save(waiting(0.2), waiting(0.7));
  for (const width of [390, 1280]) {
    const read = playback(page, width);
    expect.soft(read("searchable").delay).toBe(0.7);
    for (const car of cars) expect(read(car.question_id).delay).toBe(0);
  }
});

it("loads the player for a helper delay edit alone", async () => {
  const waiting = (delay_s: number) => motion(text("helper"), { enter: "fade_up", start: "delay", delay_s });
  const page = await save([waiting(0.2)], [waiting(0.7)]);
  for (const width of [390, 1280]) {
    expect.soft(playback(page, width)("helper")).toMatchObject({ enter: "fade_up", delay: 0.7 });
  }
});

it("reads a helper's distance and duration at the drawing width", async () => {
  const helper = motion(text("helper"), { enter: "fade_up", start: "delay", delay_s: 0.2 });
  const page = await save([helper], [{ ...helper, look: { helper_text: {
    "motion.in.distance": 32, "motion.in.duration_ms": 650,
    "motion.in.distance@desktop": 48, "motion.in.duration_ms@desktop": 850,
  } } }]);
  for (const width of [390, 1280]) {
    expect.soft(playback(page, width)("helper")).toMatchObject({
      enter: "fade_up", delay: 0.2, durationMs: width === 390 ? 650 : 850,
      look: { distance: width === 390 ? "32px" : "48px" },
    });
  }
});

// Temporary, local evidence only. No PATCH. Query the page with an untouched stored section.
it.each(["helper","body","searchable"])("untouched %s", async id => {
  const node = motion(cases.find(n => n.question_id === id)!, { enter: "fade_up", start: "delay", delay_s: 0.2 });
  const content = { components: [node] };
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content), SEC.a);
  const page = await leadgenPublicRouter.request("https://motion.example/lg", { headers: { Cookie: "ko_sid=test" } },
    { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" });
  expect(page.status).toBe(200);
  const html = await page.text();
  const doc = miniDocument(html);
  const nodes: Part[] = JSON.parse(doc.querySelector("#lg-config")!.textContent).sections[0].components;
  expect(playback({ html, nodes, doc },390)(id)).toMatchObject({ enter: "fade_up", delay: 0.2 });
  const {writeFileSync} = await import("node:fs");
  writeFileSync("../local-lmot/" + id + ".html", html);
});
