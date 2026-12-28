import { mkdirSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from "playwright";
import { it, vi } from "vitest";
import admin from "../src/admin/router";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { startEditor } from "./helpers/dyn-t18-editor";
import { isDeepStrictEqual as same } from "node:util";
import { API, EDITOR, VISITOR, openKit } from "./helpers/t02-nothing-lost";
import * as shop29 from "./helpers/t29-shop";
import { offerPage } from "./helpers/t29-operator";
import { studioControl } from "./helpers/part-style";
import { saveSection } from "./helpers/dyn-look-section-save";
import { BUYERS, picked, plan, startRig } from "./helpers/dyn-t30-rig";
import * as debt from "./helpers/t07-checkout";
import { operator } from "./helpers/t37-operator";
import { openPlace } from "./helpers/quote-tabs";
import { setUp as chartEditor, words, next, type SetUp } from "./helpers/t37-set-up";
import { openCheckout, inspect } from "./helpers/t59-checkout";
import worker from "../src/index";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { cardScript, memoryKv, PriceSide, READER } from "./helpers/t07-checkout";
import type { Setup as CheckoutSetup } from "./helpers/t07-checkout";

type Obj = Record<string, any>;
const WIDTHS = [390, 1280] as const;
type Width = (typeof WIDTHS)[number];
const LIMIT = 3500,
  QUESTION = "What is your goal";
const UA: Record<Width, string> = {
  390: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  1280: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
};
const local = (u: string) => /^(127\.0\.0\.1|localhost|[a-z0-9.-]+\.localhost)$/.test(new URL(u).hostname);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The helper's database gives no rows back for reads inside one batch; the real one does. */
function batchReads(DB: Obj): Obj {
  const reads = new WeakSet<object>();
  return {
    ...DB,
    prepare(sql: string) {
      const s = DB.prepare(sql);
      if (/^\s*(SELECT|WITH)\b|\bRETURNING\b/i.test(sql)) reads.add(s);
      return s;
    },
    batch: async (all: Obj[]) =>
      all.some((s) => reads.has(s)) && all.every((s) => reads.has(s)) ? Promise.all(all.map((s) => s.all())) : DB.batch(all),
  };
}

type Reading = Record<"save" | "panel" | "store" | "canvas" | "visitor", any>;
type Walk = {
  width: Width;
  r: Reading;
  check: (ok: unknown, why: string) => void;
  picture: (page: Page) => Promise<void>;
};
const clean = (s: unknown) =>
  String(s instanceof Error ? s.message : s)
    .replace(/\s+/g, " ")
    .trim();
function hand(task: string, screen: string, pressed: string, run: (walk: Walk) => Promise<void>) {
  for (const width of WIDTHS)
    it(`${task} ${width} ${screen}`, async () => {
      const r: Reading = { save: null, panel: null, store: null, canvas: null, visitor: null };
      const errors: string[] = [];
      const check = (ok: unknown, why: string) => {
        if (!ok) errors.push(why);
      };
      async function picture(page: Page) {
        if (!process.env.DESIGN_PICS) return;
        mkdirSync(process.env.DESIGN_PICS, { recursive: true });
        await page
          .screenshot({ path: process.env.DESIGN_PICS + "/" + task + "-" + width + ".png", timeout: 15000 })
          .catch((e) => check(false, "Window picture failed " + clean(e)));
      }
      try {
        await run({ width, r, check, picture });
      } catch (e) {
        check(false, "Could not finish step " + clean(e));
      } finally {
        vi.unstubAllGlobals();
      }
      const result: Obj = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? null]));
      if (errors.length) result.ERROR = errors.join(", ").slice(0, 500);
      const prefix = ["HAND", task, screen, width, pressed].join("|") + "|";
      const json = () => JSON.stringify(result).replaceAll("|", "\\u007c");
      // Keep the five readings and any failure on the same physical line.
      if (prefix.length + json().length > 2900) {
        for (const k of Object.keys(result)) {
          const s = JSON.stringify(result[k]).replaceAll("|", "/");
          if (s.length > 350) result[k] = s.slice(0, 340) + "…";
        }
      }
      if (prefix.length + json().length > 2900) {
        for (const k of Object.keys(result))
          if (result[k] != null)
            result[k] = clean(JSON.stringify(result[k]))
              .replace(/[|\\"]/g, " ")
              .slice(0, 230);
      }
      process.stdout.write(prefix + json() + "\n");
    }, 150_000);
}
async function settle<T>(read: () => Promise<T>, ready: (v: T) => boolean = Boolean): Promise<T> {
  let last: string | undefined,
    reason = "";
  for (const end = performance.now() + 15000; performance.now() < end; await pause(150)) {
    try {
      const value = await read(),
        now = JSON.stringify(value);
      if (ready(value) && last === now) return value;
      reason = now;
      last = now;
    } catch (e) {
      reason = clean(e);
      last = undefined;
    }
  }
  throw Error("Reading did not settle " + reason.slice(0, 280));
}
async function size(page: Page, width: Width) {
  page.setDefaultTimeout(15000);
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
}

// T10 local partners and starting quote from the order's HTTP rig.
type Way = "silent" | "well";
/** A made-up partner: a real server that answers as it is told, and counts who asked. */
async function partner(name: string, bid: number) {
  const word = name.split(" ")[0]!.toLowerCase(),
    open = new Set<ServerResponse>();
  let way: Way = "well",
    asked = 0,
    pressed: string[] = [],
    port = 0;
  const offer = () => ({
    id: word,
    name,
    bid,
    currency: "USD",
    url: `http://127.0.0.1:${port}/click/${word}`,
    logo: `http://127.0.0.1:${port}/logo.svg`,
    headline: `${name} headline`,
  });
  const server: Server = createServer((req, res) => {
    req.resume().on("end", () => {
      const path = req.url ?? "",
        say = (status: number, type: string, body: string) => void res.writeHead(status, { "content-type": type }).end(body);
      if (path.startsWith("/click/")) {
        pressed.push(path);
        return say(200, "text/html", `<h1>${name} landing page</h1>`);
      }
      if (path === "/logo.svg")
        return say(200, "image/svg+xml", '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="20"></svg>');
      if (path !== "/quote") return say(404, "text/plain", "");
      asked++;
      const whole = JSON.stringify({ carriers: [offer()] });
      if (way === "well") say(200, "application/json", whole);
      else open.add(res);
    });
  });
  const listen = () =>
    new Promise<void>((done) =>
      server.listen(port, "127.0.0.1", () => {
        port = (server.address() as AddressInfo).port;
        done();
      }),
    );
  const shut = () =>
    new Promise<void>((done) => {
      for (const r of open) r.destroy();
      open.clear();
      server.close(() => done());
      server.closeAllConnections();
    });
  await listen();
  return {
    name,
    word,
    url: () => `http://127.0.0.1:${port}/quote`,
    asked: () => asked,
    pressed: () => pressed,
    port: () => port,
    async set(next: Way) {
      for (const r of open) r.destroy();
      open.clear();

      way = next;
      asked = 0;
      pressed = [];
    },
    stop: async () => {
      if (server.listening) await shut();
    },
  };
}
hand(
  "T10.1",
  "Offers after one question",
  "Start, Get fit, press Continue twice while Beta stays silent, open Alpha",
  async ({ width, r, check, picture }) => {
    let A!: Awaited<ReturnType<typeof partner>>,
      B!: typeof A,
      db!: SqliteDb,
      server!: Server,
      browser!: Browser,
      origin = "";

    try {
      A = await partner("Alpha Life", 3);
      B = await partner("Beta Mutual", 5);
      const real = globalThis.fetch;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input instanceof Request ? input.url : String(input);
        if (!local(url)) throw new TypeError("Not a local address");
        return real(input, init);
      });
      const kept = new Map<string, string>();
      const CACHE = {
        get: async (k: string, how?: unknown) => {
          const v = kept.get(k) ?? null;
          return v !== null && (how === "json" || (how as Obj)?.type === "json") ? JSON.parse(v) : v;
        },
        put: async (k: string, v: string) => {
          kept.set(k, String(v));
        },
        delete: async (k: string) => {
          kept.delete(k);
        },
        list: async (o: { prefix?: string } = {}) => ({
          keys: [...kept.keys()].filter((k) => k.startsWith(o.prefix ?? "")).map((name) => ({ name })),
          list_complete: true,
          cacheStatus: null,
        }),
      };
      db = createDb();
      addSite(db, "visitor", "Example", "finance");
      db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.localhost', 'active')").run();
      const base: Obj = env(db),
        bindings: Obj = { ...base, DB: batchReads(base.DB), CACHE, LEADGEN_CONFIG_SIGNING_KEY: "test-only" };
      const context = () => {
        const { ctx, promises } = ctxCapture();
        Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
        return { ctx, promises };
      };
      const api = async (method: string, path: string, body?: unknown): Promise<Obj> => {
        const { ctx, promises } = context();
        const res = await admin.request(
          "/api/admin/leadgen" + path,
          {
            method,
            headers: { "content-type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
          },
          bindings,
          ctx,
        );
        await Promise.allSettled(promises);
        const words = await res.text();
        if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${words.slice(0, 900)}`);
        return words ? JSON.parse(words) : {};
      };

      const places: number[] = [];
      for (const p of [A, B]) {
        const o = await api("POST", "/offers", {
          offer_name: p.name,
          provider: p.name,
          activity: "quote_funnel",
          vertical: "life",
          conversion_tracking_method: "s2s_postback",
          offer_type: "cpc",
          placements: ["pl-" + p.word],
          calls_provider_api: true,
          bid_source: "response",
          cap_enabled: false,
        });
        await api("PATCH", "/offers/" + o.id, {
          endpoint_production: p.url(),
          endpoint_staging: p.url(),
          request_method: "POST",
        });
        await api("POST", `/offers/${o.id}/payload-schemas`, {
          schema_json: {
            version: 1,
            root: {
              type: "object",
              children: [
                {
                  path: "lead.goal",
                  name: "goal",
                  type: "string",
                  required: false,
                  source: "answer",
                  internal_field: "goal",
                },
              ],
            },
          },
          carrier_parse_json: {
            carriers_path: "carriers",
            fields: {
              provider_id: "id",
              carrier_name: "name",
              carrier_logo: "logo",
              bid: "bid",
              bid_currency: "currency",
              headline: "headline",
              click_url: "url",
            },
          },
        });
        await api("POST", `/offers/${o.id}/test`, { environment: "production", sample_answers: { goal: "fit" } });
        places.push((await api("GET", "/offers/" + o.id)).placements[0].id);
      }
      const others = db.prepare("SELECT count(*) n FROM leadgen_offers").get() as { n: number };
      if (others.n !== 2) throw new Error(`the local copy holds ${others.n} partners, not two`);

      const question = await api("POST", "/sections", {
        section_name: "Goal",
        activity: "quote_funnel",
        vertical: "life",
        status: "active",
        headline_text: QUESTION,
        continue_mode: "button",
        content_json: {
          components: [
            {
              type: "ButtonAnswerGroup",
              question_id: "q_goal",
              question_key: "goal",
              internal_field: "goal",
              answer_type: "enum",
              required: true,
              props: { label: QUESTION, auto_advance: false },
              choices: [
                { label: "Get fit", value: "fit", analytics_id: "goal_fit" },
                { label: "Sleep well", value: "sleep", analytics_id: "goal_sleep" },
              ],
            },
            { type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } },
          ],
        },
      });
      // A quote needs a shared first page AND a funnel page, each with a section: a page in words opens, the one question follows.
      const hello = await api("POST", "/sections", {
        section_name: "Hello",
        activity: "quote_funnel",
        vertical: "life",
        status: "active",
        headline_text: "Two steps to your offers",
        continue_mode: "button",
        content_json: {
          components: [
            { type: "TextBlock", question_id: "t_hello", props: { role: "body", text: "One question comes next." } },
            { type: "ContinueButton", question_id: "b_hello", props: { label: "Start" } },
          ],
        },
      });
      const q = await api("POST", "/quotes", {
        quote_name: "One partner fails",
        activity: "quote_funnel",
        verticals: ["life"],
      });
      const f = q.funnels[0],
        v = f.variants[0].public_id;
      const auction = await api("POST", "/auctions", { auction_name: "Two partners", quote_id: q.id, status: "active" });
      await api("PUT", `/auctions/${auction.id}/offers`, {
        offers: places.map((offer_placement_id, static_order) => ({ offer_placement_id, static_order, enabled: true })),
      });
      const bucket = (await api("GET", `/auctions/${auction.id}/buckets`)).items.at(-1);
      await api("PATCH", `/auctions/${auction.id}/buckets/${bucket.public_id}`, {
        shares: bucket.shares.map((s: Obj) => ({
          public_id: s.public_id,
          name: s.name,
          share_pct: s.share_pct,
          settings: {
            ...s.settings,
            timeout_ms: 2500,
            winner_logic: "highest_bid",
            floor_type: "percentage_of_max",
            floor_value: 0,
            multi_offer: "enabled",
            show_at_most: 0,
            per_offer_at_most: 0,
          },
        })),
      });
      await api("PUT", "/variants/" + v, { sections: [{ section_id: question.id, position: 0 }] });
      await api("PUT", "/variants/" + v, { auction_id: auction.id });
      await api("PUT", `/funnels/${f.public_id}/frame`, {
        frame_config_json: {
          version: 1,
          template: "centered",
          section_slot: { continue_placement: "below_unit" },
          back: { style: "text", position: "in_card", label: "Back", history_fallback: false },
        },
      });
      const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
      await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, {
        sections: [{ section_id: hello.id }],
      });
      await api("PUT", `/quotes/${q.public_id}/default-funnel`, { funnel_id: f.public_id });
      await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug: "t10" });

      server = createServer((req, res) => {
        const parts: Buffer[] = [];
        req.on("data", (d) => parts.push(d));
        req.on("end", async () => {
          const url = new URL(req.url!, origin),
            body = Buffer.concat(parts),
            { ctx, promises } = context();
          const ask = new Request(url, {
            method: req.method,
            headers: Object.entries(req.headers)
              .filter(([k]) => k !== "connection")
              .map(([k, x]) => [k, String(x)] as [string, string]),
            body: body.length ? body : undefined,
          });
          Object.defineProperty(ask, "cf", {
            value: {
              country: "US",
              region: "Texas",
              regionCode: "TX",
              city: "Austin",
              postalCode: "78701",
              timezone: "America/Chicago",
            },
          });
          try {
            const page = req.method === "GET" && !url.pathname.startsWith("/lg/runtime/");
            const out = await leadgenPublicRouter.fetch(
              ask,
              { ...bindings, ...(page && { EDGE_INNER: "1" }) } as never,
              ctx,
            );
            out.headers.forEach((x, k) => {
              if (k !== "set-cookie") res.setHeader(k, x);
            });
            if (out.headers.getSetCookie().length) res.setHeader("set-cookie", out.headers.getSetCookie());
            res.writeHead(out.status).end(Buffer.from(await out.arrayBuffer()));
          } catch (e) {
            res.writeHead(500).end(String(e));
          }
          await Promise.allSettled(promises);
        });
      });
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
      origin = `http://visitor.localhost:${(server.address() as AddressInfo).port}`;
      browser = await chromium.launch({
        args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost"],
      });
      await A.set("well");
      await B.set("silent");
      const ctx = await browser.newContext({ userAgent: UA[width], viewport: { width, height: width === 390 ? 844 : 900 } });
      await ctx.route("**/*", (r) =>
        /^(data|blob|about):/.test(r.request().url()) || local(r.request().url()) ? r.continue() : r.abort(),
      );
      const page = await ctx.newPage();
      page.setDefaultTimeout(15000);
      const res = await page.goto(`${origin}/lg/t10`);
      if (res?.status() !== 200) throw new Error("visitor page: " + res?.status());
      await page
        .locator("button:visible, a:visible")
        .filter({ hasText: /^\s*Start\s*$/ })
        .first()
        .click();
      await page.getByText("Get fit", { exact: true }).first().click();
      const go = page
        .locator("button:visible, a:visible")
        .filter({ hasText: /^\s*Continue\s*$/ })
        .first();
      await go.scrollIntoViewIfNeeded();
      const start = Date.now();
      await go.dblclick({ delay: 70 });
      await page.getByText(A.name, { exact: false }).first().waitFor();
      const elapsed = Date.now() - start;
      const words = await settle(() => page.locator("body").innerText());
      r.visitor = { offers: words, elapsed, alphaRequests: A.asked(), betaRequests: B.asked() };
      check(elapsed <= LIMIT, "Alpha took more than 3.5 seconds");
      check(!/beta/i.test(words) && A.asked() === 1 && B.asked() > 0, "Wrong partner shown or wrong request counts");
      await picture(page);
      const link = page
        .getByText(A.name)
        .first()
        .locator("xpath=ancestor-or-self::*[self::a or self::button or .//a or .//button][1]");
      const target = (await link.evaluate((el) => el.matches("a,button")))
        ? link
        : link.locator("a:visible,button:visible").first();
      await target.click();
      r.visitor.destination = await settle(async () => {
        for (const p of ctx.pages())
          if (await p.getByText("Alpha Life landing page").isVisible()) return "Alpha Life landing page";
        return "";
      });
    } finally {
      await browser?.close();
      server?.closeAllConnections();
      server?.close();
      await A?.stop();
      await B?.stop();
      db?.close();
      vi.unstubAllGlobals();
    }
  },
);

async function canvasWords(page: Page, needle: string) {
  const body = page.frameLocator("#lg-studio-canvas-frame").locator("body");
  return settle(
    () => body.innerText({ timeout: 800 }),
    (s) => s.includes(needle),
  );
}
hand(
  "T18.1",
  "Shared section in two funnels",
  "Type both texts, Edit a copy for Harbour, try typing during save, reload",
  async ({ width, r, check, picture }) => {
    const world = await startEditor();
    try {
      const e = await world.open("harbour"),
        page = e.page;
      await size(page, width);
      await page.reload();
      await layers(page);
      const head = "Which roof do you have today",
        sub = "Two short questions before your price";
      await e.write("head", head);
      await pickPart(page, "q_text");
      await e.write("sub", sub);
      const held = e.hold("making");
      try {
        const request = page.waitForRequest(
          (req) => req.method() === "POST" && new URL(req.url()).pathname.endsWith("/duplicate"),
        );
        await Promise.all([request, e.chooseA()]);
        await page
          .locator("[data-insp-save-status]")
          .filter({ hasText: /Making the copy/i })
          .waitFor();
        const field = page.locator('[data-insp-entry="part-text"]:visible textarea:visible').first();
        const box = await field.boundingBox();
        if (!box) throw Error("Copy text not visible");
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.keyboard.type(" late edit while making this copy", { delay: 160 });
        check((await field.inputValue()) === sub, "Typing still changed the pending copy");
      } finally {
        held.letGo();
      }
      const copy = await settle(async () => (await e.copies())[0]);
      await page.waitForURL((u) => u.pathname.includes(copy!.id));
      r.save = "Copy opened after saving";
      await page.reload();
      await layers(page);
      const copies = await e.copies(),
        after = await e.stored();
      r.store = {
        copies,
        originalUnchanged: same(after.original, e.before.original),
        otherFunnelUnchanged: same(after.funnelB, e.before.funnelB),
      };
      const title = await e.shown("head");
      await pickPart(page, "q_text");
      r.panel = { head: title, sub: await e.shown("sub") };
      r.canvas = await canvasWords(page, sub);
      await picture(page);
      check(
        copies.length === 1 && copies[0]?.head === head && copies[0]?.sub === sub,
        "Only the texts at selection should be copied",
      );
      check(r.store.originalUnchanged && r.store.otherFunnelUnchanged, "Original or Meadow changed");
      check(same(r.panel, { head, sub }) && r.canvas.includes(head), "Reopened copy lost text");
    } finally {
      await world.stop();
    }
  },
);

async function replaceText(input: Locator, value: string) {
  await input.click();
  await input.press("ControlOrMeta+a");
  await input.page().keyboard.type(value, { delay: 15 });
  await input.page().keyboard.press("Tab");
}

hand(
  "T23.1",
  "Themes in two windows",
  "Save Brand and buttons in one window, save Accent in the other, reload",
  async ({ width, r, check, picture }) => {
    const kit = await openKit();
    try {
      const start = {
        brand: "#1B3A5C",
        accent: "#E85D26",
        success: "#0E7C3A",
        font: "Inter",
        size: 16,
        weight: "",
        width: "",
        backdrop: "",
      };
      const name = "Two windows";
      const theme = String(
        (
          await kit.send(
            "POST",
            "/themes",
            {
              name,
              roles: {
                brand_primary: start.brand,
                accent: start.accent,
                page_bg: "#F5F7FA",
                card: "#FFFFFF",
                text: "#1A1F36",
                success: start.success,
                error: "#D32F2F",
              },
              extra_roles: {
                brand_secondary: "#2A5080",
                surface_wash: "#E8EEF4",
                border: "#D2D9E5",
                text_muted: "#4A5568",
                button_primary_bg: start.brand,
                button_primary_text: "#FFFFFF",
                button_secondary_bg: "#F2F6FA",
              },
              typography: {
                headline_font: "Newsreader",
                body_font: start.font,
                base_px: Number(start.size),
                ...(start.weight ? { headline_weight: 700 } : {}),
              },
              controls: { field_height: "medium", button_size: "m", corners: "rounded" },
              ...(start.width
                ? {
                    dyn: {
                      popups: {
                        width_desktop: Number(start.width),
                        ...(start.backdrop ? { backdrop: Number(start.backdrop) } : {}),
                      },
                    },
                  }
                : {}),
            },
            { "X-Look-Version": "1" },
          )
        ).item.id,
      );
      const q = await kit.quote(name, [
        {
          headline: "Screen",
          parts: [
            {
              type: "ButtonAnswerGroup",
              question_id: "q_k",
              question_key: "k",
              internal_field: "k",
              answer_type: "enum",
              required: true,
              props: { label: "Question", auto_advance: false },
              choices: ["Yes", "No"].map((l) => ({ label: l, value: l, analytics_id: `k_${l.toLowerCase()}` })),
            },
            { type: "ContinueButton", question_id: "b", props: { label: "Continue" } },
          ],
        },
      ]);
      await kit.send("PUT", `/funnels/${q.funnel}/theme`, { theme_json: { theme_id: theme } });
      const url = `${EDITOR}/admin/leadgen/themes?theme=${theme}&funnel=${q.funnel}`;

      async function colours(p: Page) {
        const brand = p.locator('[data-insp-control="theme-colours/main/brand-and-buttons"] [data-colour-code]').first();
        const accent = p.locator('[data-insp-control$="/more-colours-8/accent"] [data-colour-code]').first();
        if (!(await brand.isVisible())) await p.locator('[data-insp-screen="theme-colours"]:visible').first().click();
        const main = p.locator('[data-insp-tab-btn="Main"]:visible').first();
        if (await main.isVisible()) await main.click();
        await brand.waitFor();
        if (!(await accent.isVisible()))
          await p
            .locator("summary:visible")
            .filter({ hasText: /More colours/i })
            .first()
            .click();
        await accent.waitFor();
        await settle(() => brand.inputValue());
        return { brand, accent };
      }
      const open = async () => {
        const page = await kit.open(width, width === 390 ? 844 : 900);
        page.setDefaultTimeout(15000);
        await page.goto(url);
        return { page, ...(await colours(page)) };
      };
      const a = await open(),
        b = await open();
      r.save = [];
      for (const [input, value] of [
        [a.brand, "#AA0000"],
        [b.accent, "#00AA55"],
      ] as const) {
        const p = input.page();
        await replaceText(input, value);
        await p.locator("[data-insp-host-save]:visible").first().click();
        const status = await p
          .getByText(/^Saved\.?$/i)
          .filter({ visible: true })
          .first()
          .innerText();
        r.save.push((p === a.page ? "Brand and buttons " : "Accent in second window ") + status);
      }
      const got = await kit.send("GET", "/themes/" + theme),
        roles = (got.item ?? got.theme ?? got).roles;
      r.store = [roles.brand_primary, roles.accent, (got.item ?? got.theme ?? got).extra_roles?.button_primary_bg].map((x) =>
        String(x).toUpperCase(),
      );
      check(r.store[2] === "#AA0000", "Button colour lost from stored theme");
      await b.page.reload();
      const fields = await colours(b.page);
      r.panel = [await fields.brand.inputValue(), await fields.accent.inputValue()].map((x) => x.toUpperCase());
      r.canvas = await settle(
        async () => {
          const frame = await (
            await b.page.locator("iframe.tm-canvas-frame").first().elementHandle({ timeout: 700 })
          )?.contentFrame();
          return frame?.evaluate(`(() => {
        const all=[...document.querySelectorAll("body,body *")];
        const used=k=>all.map(e=>getComputedStyle(e).getPropertyValue(k).trim()).find(Boolean)?.toUpperCase();
        const button=all.find(e=>e.matches("button,a")&&e.textContent.trim()==="Continue"&&e.checkVisibility());
        return [used("--lg-primary"),used("--lg-accent"),button&&getComputedStyle(button).backgroundColor];
      })()`);
        },
        (v) => Array.isArray(v) && v.every(Boolean),
      );
      await picture(b.page);
      for (const k of ["panel", "store", "canvas"] as const)
        check(same(r[k].slice(0, 2), ["#AA0000", "#00AA55"]), k + " lost a saved colour");
      check(r.canvas[2] === "rgb(170, 0, 0)", "Continue button did not take the saved brand colour");
    } finally {
      await kit.close();
    }
  },
);

async function shopping(width: Width, setup: shop29.Setup, body: (s: shop29.Shop) => Promise<void>) {
  const s = await shop29.openShop({ ...setup, width });
  try {
    s.page.setDefaultTimeout(15000);
    await body(s);
  } finally {
    await s.close();
    await shop29.closeBrowser();
  }
}
async function toCard(s: shop29.Shop) {
  const input = s.page.locator("input:visible").first();
  if (!(await input.inputValue())) await input.pressSequentially("buyer@example.com", { delay: 10 });
  await s.press(shop29.GO);
  const pay = s.named(/\b(pay|buy|subscribe|purchase|start|get)\b/i);
  await pay.click({ trial: true });
  return pay;
}
const paidOnce = (charges: unknown) => same(charges, [{ way: "card", cents: 2499, currency: "usd" }]);
async function visibleWords(page: Page, pattern: RegExp | string) {
  await page.getByText(pattern).filter({ visible: true }).first().waitFor({ timeout: 15000 });
  return clean(await page.locator("body").innerText());
}

hand(
  "T29.1",
  "Plan payment settings",
  "Open More, clear App plan ID and Intro price ID, save, reload and pay by card",
  ({ width, r, check, picture }) =>
    shopping(width, {}, async (s) => {
      const offer = await offerPage(s, width);
      offer.tab.setDefaultTimeout(15000);
      const app = "App plan ID",
        intro = "Intro price id (Stripe)";
      async function showPlan() {
        const row = offer.tab.locator("[data-l8-product]").first();
        await row.waitFor();
        if (!(await row.getByLabel(app, { exact: true }).isVisible()))
          await row
            .locator("details:not([open]) > summary")
            .filter({ hasText: /^More$/ })
            .first()
            .click();
        await offer.field(app, 0).waitFor();
      }
      r.save = [];
      for (const [id, price] of [
        ["100000000000000000000009", "price_fixtureintro"],
        ["", ""],
      ] as const) {
        await showPlan();
        await offer.type(app, 0, id);
        await offer.type(intro, 0, price);
        const status = await offer.save();
        r.save.push(status);
        check(same(status, [200]), "Offer save did not succeed");
        await offer.reload();
        await showPlan();
        const read = [await offer.field(app, 0).inputValue(), await offer.field(intro, 0).inputValue()];
        r.panel = { appPlanId: read[0], introPriceId: read[1] };
        check(same(read, [id, price]), "Payment IDs changed on reload");
      }
      const plan = (await s.offer()).products[0];
      r.store = { app: plan.app_plan_id ?? null, intro: plan.intro_provider_ref ?? null };
      check(!r.store.app && !r.store.intro, "Old payment settings still stored");
      await s.open();
      await (await toCard(s)).click();
      r.visitor = {
        receipt: await visibleWords(s.page, shop29.THANKS),
        charges: s.side.charges,
        emptyIds: shop29.emptyIds(s.side.asked29),
      };
      await picture(s.page);
      check(
        paidOnce(s.side.charges) && !r.visitor.emptyIds.length && s.side.purchases.length === 1,
        "Wrong charge or empty ID sent",
      );
    }),
);

hand(
  "T29.3",
  "Extra offer without a saved card",
  "Pay for Plan A, press Add to my plan, read the reason and skip",
  ({ width, r, check, picture }) =>
    shopping(
      width,
      {
        identity: "app_account",
        signedIn: true,
        planId: true,
        extra: { planId: "100000000000000000000003", route: "special", screen: true },
      },
      async (s) => {
        await s.open();
        await (await toCard(s)).click();
        s.side.special = [[402, { success: false, message: "No saved card." }]];
        await s.press("Add to my plan");
        const words = await visibleWords(s.page, /no (saved card|card is saved)|declined/i);
        r.visitor = { message: words };
        await picture(s.page);
        check(
          /no (saved card|card is saved)/i.test(words) &&
            /no purchase was made|nothing was charged/i.test(words) &&
            !/declined|try again/i.test(words),
          "Missing card was not explained correctly",
        );
        await s.press(shop29.SKIP);
        r.visitor.next = await visibleWords(s.page, shop29.THANKS);
        r.visitor.extraAttempts = s.side.asked29.filter((x) =>
          /POST .*\/stripe\/subscription\/special$/.test(x.line),
        ).length;
        check(paidOnce(s.side.charges) && r.visitor.extraAttempts === 1, "Extra charge or wrong number of attempts");
      },
    ),
);

hand(
  "T29.4",
  "Price country on the UK answer",
  "Set Price country to GB, save, reload, choose UK and pay",
  ({ width, r, check, picture }) =>
    shopping(width, { asksCountry: true, pounds: true }, async (s) => {
      const tab = await s.editor(s.sectionPath(s.screens.country), width);
      await pickPart(tab, "shop_country");
      tab.setDefaultTimeout(15000);
      async function country() {
        const panel = tab.locator("[data-insp-entry]:visible");
        await panel.locator('[data-insp-tab-btn="Content"]').click();
        const uk = panel.locator("fieldset").filter({ has: tab.locator("legend").filter({ hasText: '"UK"' }) });
        return studioControl(uk.getByLabel("Price country", { exact: true })).reveal();
      }
      await replaceText(await country(), "GB");
      await saveSection(tab);
      r.save = "Section saved for UK";
      await tab.reload();
      await pickPart(tab, "shop_country");
      r.panel = await (await country()).inputValue();
      r.store =
        s.stored(s.screens.country).find((x) => x.question_id === "shop_country")?.props.dyn?.answer_sets?.uk ?? null;
      check(
        r.panel === "GB" && r.store?.some((row: Obj) => row.var === "ready:price_country" && row.value === "GB"),
        "GB missing from UK answer",
      );
      await s.open();
      await s.page.getByRole("radio", { name: "UK", exact: true }).click();
      await s.press(shop29.GO);
      await visibleWords(s.page, "Your email");
      const pay = await toCard(s);
      const words = await visibleWords(s.page, "£19.99");
      const box = await pay.boundingBox();
      const labels = await s.page.getByText("$24.99 USD").filter({ visible: true }).all();
      const near = await Promise.all(
        labels.map(async (l) => {
          const b = await l.boundingBox();
          return b && box ? Math.max(0, b.y - box.y - box.height, box.y - b.y - b.height) : null;
        }),
      );
      r.visitor = { checkout: words, chargeDistance: near };
      await picture(s.page);
      check(
        (await pay.innerText()).includes("£19.99") &&
          /Total today:?\s*£19.99/.test(words) &&
          (
            await s.page
              .getByRole("radio", { name: /Plan A/ })
              .first()
              .innerText()
          ).includes("£19.99") &&
          near.some((n) => n !== null && n <= 24),
        "Pound prices or nearby USD charge missing",
      );
      await pay.click();
      await visibleWords(s.page, shop29.THANKS);
      r.visitor.charges = s.side.charges;
      check(paidOnce(s.side.charges), "Wrong dollar charge for UK");
    }),
);

async function reveal(control: Locator) {
  await control.waitFor({ state: "attached" });
  const page = control.page();
  const tab = control.locator("xpath=ancestor::*[@data-insp-tab][1]");
  if (await tab.count()) {
    const label = await tab.getAttribute("data-insp-tab");
    const button = page.locator('[data-insp-tab-btn="' + label + '"]:visible');
    if ((await button.getAttribute("aria-selected")) !== "true") await button.click();
  }
  const groups = control.locator("xpath=ancestor::details");
  for (const group of await groups.all()) {
    if ((await group.getAttribute("open")) === null) await group.locator(":scope > summary").click();
  }
  await control.waitFor({ state: "visible" });
  return control;
}
async function layers(p: Page) {
  await p.locator("[data-outline-row]").first().waitFor({ state: "attached" });
  const rows = p.locator("[data-outline-row]:visible");
  if (!(await rows.count())) await p.locator('[data-rail-tab="layers"]:visible').first().click();
  await rows.first().waitFor();
  return rows;
}
async function pickPart(p: Page, id: string) {
  await layers(p);
  await p
    .locator('[data-outline-qid="' + id + '"] [data-outline-row]:visible')
    .first()
    .click();
}
hand(
  "T30.2",
  "Checkout before adding a timer",
  "Choose Timer price, leave Timer empty, save, reload and buy",
  async ({ width, r, check, picture }) => {
    const COUPON = "FIXTURE_TIMER",
      THANKS = shop29.THANKS;
    const B = plan(1, "Plan B", 4, 2499),
      rig = await startRig([B]);
    try {
      rig.side.coupon(COUPON, 1250);
      const offer = await rig.offer("Card shop", "stripe", [rig.product(B, "new_1")], {
        price_lists: [
          {
            key: "new_9",
            name: "Timer price",
            kind: "extra",
            items: [{ product: "new_1", price_cents: 1249, provider_ref: COUPON }],
          },
        ],
      });
      const welcome = await rig.screen("Welcome", [rig.words("shop_welcome", "Hello."), rig.go("shop_go", "See the plans")]);
      const checkout = await rig.screen("Checkout", [
        {
          type: "Checkout",
          question_id: "shop_checkout",
          props: {
            source: { offer: offer.id },
            mode: "buy",
            show: { plans: false, summary: true, payment: true, guarantee: false },
            plans_look: "theme",
            price_shown: "total",
            products: [offer.products[0].key],
            picked_first: offer.products[0].key,
          },
        },
      ]);
      const quote = await rig.quote("plans", welcome, [
        checkout,
        await rig.screen("Thanks", [rig.words("shop_thanks", THANKS)]),
      ]);
      const editor = (await rig.visitor(width, false)).page;

      editor.setDefaultTimeout(15000);
      const list = editor.locator("#l9-timed-list");
      async function show() {
        await pickPart(editor, "shop_checkout");
        await reveal(list);
        await list.locator("option").filter({ hasText: "Timer price" }).first().waitFor({ state: "attached" });
      }
      await editor.goto(rig.editor + "/admin/leadgen/sections/" + checkout.public_id + "/edit?quote_id=" + quote.id);
      await show();
      await list.selectOption({ label: "Timer price" });
      await saveSection(editor);
      r.save = "Saved without a timer";
      await editor.reload();
      await show();
      const stored = rig.db
        .prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
        .get(checkout.public_id) as Obj;
      r.store = JSON.parse(stored.content_json).components[0].props.timed_list ?? null;
      r.panel = {
        list: await picked(editor, "#l9-timed-list"),
        timer: await picked(editor, "#l9-timed-timer"),
        hint: await editor.locator("#l9-timed-status").innerText(),
      };
      check(
        r.panel.list === "Timer price" &&
          r.panel.timer === "Waiting for a timer" &&
          r.panel.hint.includes("Pick a timer") &&
          r.store?.list === offer.price_lists[0].key &&
          !r.store?.timer,
        "Waiting price list or instruction missing",
      );
      await picture(editor);
      const { page } = await rig.visitor(width, true);
      page.setDefaultTimeout(15000);
      await page.goto(quote.address);
      await page.getByText("See the plans").click();
      const pay = page.locator("[data-lg-pay-confirm]");
      await pay.click({ trial: true });
      const shown = await visibleWords(page, /24\.99|12\.49/);
      await pay.click();
      await visibleWords(page, THANKS);
      const purchases = rig.side.purchases();
      r.visitor = { shown, charges: rig.side.charges, purchases: purchases.length };
      check(
        shown.includes("$24.99") &&
          !shown.includes("12.49") &&
          same(
            rig.side.charges.map((x) => x.cents),
            [2499],
          ) &&
          purchases.length === 1 &&
          !Object.keys(purchases[0]!).some((k) => !k.startsWith("metadata") && /coupon|discount|promotion/i.test(k)),
        "Sale applied without a timer or wrong purchase",
      );
    } finally {
      await rig.stop();
    }
  },
);

hand(
  "T30.3",
  "PayPro extra offer",
  "Buy Plan B, accept Coaching, read Checkout not showing under PayPro",
  async ({ width, r, check, picture }) => {
    const B = plan(1, "Plan B", 4, 2499),
      EXTRA = plan(2, "Coaching", 4, 999);
    B.ref = "9900001";
    EXTRA.ref = "9900002";
    const rig = await startRig([B, EXTRA]);
    try {
      rig.side.payproPlan = B.appId;
      const offer = await rig.offer(
        "PayPro shop",
        "paypro",
        [rig.product(B, "new_1"), rig.product(EXTRA, "new_2", { addon: true, addon_route: "special" })],
        {},
        { paypro: { delivery: "iframe" } },
      );
      const [plain, extra] = offer.products;
      const welcome = await rig.screen("Welcome", [rig.words("shop_welcome", "Hello."), rig.go("shop_go", "See the plans")]);
      const checkout = await rig.screen("Checkout", [
        {
          type: "Checkout",
          question_id: "shop_checkout",
          props: {
            source: { offer: offer.id },
            mode: "buy",
            show: { plans: true, summary: true, payment: true, guarantee: false },
            plans_look: "theme",
            price_shown: "total",
            products: [plain.key],
            picked_first: plain.key,
          },
        },
      ]);
      const more = await rig.screen("One more thing", [
        {
          type: "Checkout",
          question_id: "shop_extra",
          props: {
            source: { offer: offer.id },
            mode: "one_tap",
            show: { plans: true, summary: false, payment: false, guarantee: false },
            plans_look: "theme",
            price_shown: "total",
            products: [extra.key],
          },
        },
      ]);
      const quote = await rig.quote("plans", welcome, [
        checkout,
        more,
        await rig.screen("Thanks", [rig.words("shop_thanks", "Your plan is on its way.")]),
      ]);

      await rig.api("PUT", "/funnels/" + quote.funnel + "/theme", {
        theme_json: { palette: { button_primary_bg: "#0E7A4B", button_primary_text: "#FFFFFF" } },
      });
      const { page, paypro } = await rig.visitor(width, BUYERS[0]);
      page.setDefaultTimeout(15000);
      await page.goto(quote.address);
      await page.getByText("See the plans").click();
      await page.locator('[data-question-id="shop_checkout"] button:visible, [data-lg-pay-confirm]:visible').last().click();
      await settle(() => Promise.resolve(paypro.length));
      // The external shop reports payment to the fixture account.
      rig.side.payproPaid.push({ attemptId: paypro[0]!.url.searchParams.get("x-attemptId")!, at: new Date().toISOString() });
      await page.getByRole("button", { name: "Add to my plan" }).click();
      await settle(
        () => Promise.resolve(paypro.length),
        (n) => n >= 2,
      );
      const button = page.getByRole("button", { name: "Checkout not showing?" });
      await button.scrollIntoViewIfNeeded();
      await page.mouse.move(1, 1);
      const out = await settle(() =>
        button.evaluate((el: Obj) => {
          const s = (globalThis as Obj).getComputedStyle(el),
            box = el.getBoundingClientRect();
          const frame = [...(globalThis as Obj).document.querySelectorAll("iframe")]
            .filter((f: Obj) => f.checkVisibility() && /payproglobal/.test(f.src))
            .map((f: Obj) => f.getBoundingClientRect().bottom);
          const line = ["Top", "Right", "Bottom", "Left"].map((side) =>
            s["border" + side + "Style"] === "none" ? 0 : parseFloat(s["border" + side + "Width"]),
          );
          return {
            fill: s.backgroundColor,
            picture: s.backgroundImage,
            words: s.color,
            line,
            outline: s.outlineStyle === "none" ? 0 : parseFloat(s.outlineWidth),
            shadow: s.boxShadow,
            opacity: s.opacity,
            under: frame.length === 1 && box.top >= frame[0],
            width: box.width,
          };
        }),
      );

      r.visitor = { button: "Checkout not showing?", ...out };
      await picture(page);
      check(
        paypro[1]?.frame &&
          paypro[1].url.searchParams.get("x-kind") === "upsell" &&
          out.under &&
          out.fill === "rgb(14, 122, 75)" &&
          out.words === "rgb(255, 255, 255)" &&
          out.picture === "none" &&
          !out.line.some(Boolean) &&
          !out.outline &&
          out.opacity === "1",
        "PayPro fallback button lost its theme or position",
      );
    } finally {
      await rig.stop();
    }
  },
);

hand(
  "T34.1",
  "Balance due at checkout",
  "Press Pay $24.99, check the new amount, then accept $29.99",
  async ({ width, r, check, picture }) => {
    const shop = await debt.openShop({
      width,
      source: "offer",
      typed: { regular: 2499 },
      charged: { regular: 2499 },
      balance: { cents: 500, createReply: "normal" },
    });
    const { page, side } = shop;
    try {
      page.setDefaultTimeout(15000);
      const pay = page.locator(".lg-dyn-pay-submit:visible:enabled");
      const before = await settle(
        () => pay.allInnerTexts(),
        (v) => v.length === 1 && clean(v[0]) === "Pay $24.99",
      );
      await pay.click();
      r.visitor = { before, charges: side.charges };
      const after = await settle(
        () => pay.allInnerTexts(),
        (v) => side.charges.length > 0 || (v.length === 1 && clean(v[0]) === "Pay $29.99"),
      );
      r.visitor.revised = after;
      r.visitor.beforeAcceptance = side.charges.length;
      await picture(page);
      if (side.charges.length) return check(false, "Charged before accepting the balance");
      await pay.click();
      r.visitor.receipt = await visibleWords(page, debt.THANKS);
      r.visitor.charges = side.charges;
      check(
        side.charges.length === 1 && side.charges[0]?.cents === 2999 && side.charges[0]?.currency === "usd",
        "Wrong charge after accepting the balance",
      );
    } finally {
      await shop.close();
      await debt.closeBrowser();
    }
  },
);

async function destinations({ width, r, check, picture }: Walk, live: boolean) {
  const kit = await openKit({ seedOffers: false });
  try {
    kit.database.exec("PRAGMA foreign_keys = ON");
    const page = await kit.open(width, width === 390 ? 844 : 900),
      sent: string[] = [];
    page.setDefaultTimeout(15000);
    page.on("request", (q) => {
      if (["PUT", "PATCH", "POST"].includes(q.method())) sent.push(new URL(q.url()).pathname);
    });
    const missing =
      /deleted|missing|removed|no longer exists?|doesn['’]t exist|not found|cannot find|can['’]t find|is gone/i;
    // Seed a vanished Continue destination, or a live Goal and Terms with two lost destinations.
    const title = { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" };
    const words = (text: string) => ({ type: "TextBlock", question_id: "t_words", props: { text, role: "body" } });
    const next = { type: "ContinueButton", question_id: "b_next", props: { label: "Continue" } };
    const slot = (section_id: string) => ({ kind: "fixed", section_id });

    async function section(name: string, components: Obj[], isPopup = false): Promise<string> {
      const row = await kit.send("POST", "/sections", {
        section_name: name,
        headline_text: name,
        activity: "Test",
        vertical: "Test",
        status: "active",
        continue_mode: "button",
        content_json: { components },
        ...(isPopup && { display_mode: "popup" }),
      });
      return row.public_id;
    }
    const plain = (name: string) => section(name, [title, words(name), next]);
    const place = (variant: string, ids: string[]) =>
      kit.send("PUT", `/variants/${variant}`, {
        pages: ids.map((id, i) => ({ name: `Page ${i + 1}`, slots: [slot(id)] })),
      });

    interface Fixture {
      id: string;
      funnel: string;
      variant: string;
      slug: string;
      ask: string;
      finish: string;
      old: string;
      terms: string;
    }
    async function fixture(which: "B" | "AD") {
      kit.database.exec("INSERT INTO verticals (slug, name) VALUES ('Test', 'Test')");
      addSite(kit.database as SqliteDb, "blue", "Blue", "Test");
      kit.database.exec("INSERT INTO domains (site_id, hostname, status) VALUES ('blue', 'blue.example', 'active')");
      const welcome = await plain("Welcome"),
        ask = await plain("Ask"),
        finish = await plain("Finish"),
        old = await plain("Old");
      const q = await kit.send("POST", "/quotes", {
        quote_name: "Test quote",
        funnel_name: "Main",
        activity: "Test",
        verticals: ["Test"],
        status: "active",
      });
      const id: string = q.public_id,
        funnel: string = q.funnels[0].public_id,
        variant: string = q.funnels[0].variants[0].public_id;
      const shared = `/quotes/${id}/shared-page`;
      if (!(await kit.send("GET", shared)).shared_page) await kit.send("POST", shared, {});
      await kit.send("PUT", shared, { slots: [slot(welcome)] });
      await place(variant, [ask, finish, old]);
      const move = `/dyn/looks-move/${funnel}`;
      const { token } = await kit.send("GET", move + "/compare");
      await kit.send("POST", move, { token });

      const rules = `/dyn/l7/settings?quote=${id}`;
      const terms = which.includes("D") ? await section("Terms", [words("Conditions")], true) : "";
      if (terms)
        await kit.send("PUT", rules, {
          rules: [{ id: "open", trigger: { kind: "manual" }, popup: terms, where: [], once: true }],
        });
      const slug = "ask-blue";
      const f = { id, funnel, variant, ask, finish, old, terms, slug };
      const components: Obj[] = [title, words("Ask")];
      if (which.includes("A"))
        components.push({
          type: "FreeTextQuestion",
          question_id: "q_goal",
          question_key: "goal",
          internal_field: "goal",
          answer_type: "string",
          required: true,
          props: { label: "Goal", dyn: { after_answer: { then: "go_to", go_to: { "*": old } } } },
        });
      if (terms)
        components.push({
          type: "TextBlock",
          question_id: "t_link",
          props: { text: "Read Terms", role: "body", dyn: { linked_words: { links: [{ words: "Terms", popup: terms }] } } },
        });
      if (which === "AD") components.push(next);
      else
        components.push({
          type: "ContinueButton",
          question_id: "b_visit",
          props: { label: "Continue", dyn: { button_action: { do: "go_to", screen: old } } },
        });
      await kit.send("PATCH", `/sections/${ask}`, { content_json: { components } });
      if (which === "AD") await kit.send("PUT", "/quotes/" + id + "/activation/blue", { enabled: true, slug });
      await place(variant, [ask, finish]);
      if (terms) await kit.send("PUT", rules, { rules: [] });
      for (const target of [old, terms].filter(Boolean)) await kit.send("DELETE", "/sections/" + target);
      return f;
    }

    function savedTargets(f: Fixture): string[] {
      return kit.stored(f.ask).flatMap((part) => {
        const dyn = part.props?.dyn;
        if (part.question_id === "q_goal") return [dyn?.after_answer?.go_to?.["*"]];
        if (part.question_id === "t_link")
          return [dyn?.linked_words?.links?.find((link: Obj) => link.words === "Terms")?.popup];
        if (part.question_id === "b_visit") return [dyn?.button_action?.screen ?? dyn?.button_action?.then_screen];
        return [];
      });
    }
    const storedText = (f: Fixture) => kit.stored(f.ask).find((p) => p.question_id === "t_words")?.props.text;
    const enableRequests = () => sent.filter((path) => path.endsWith("/activation/blue"));
    const writes = (f: Fixture) => sent.filter((path) => path === API + "/sections/" + f.ask);
    // 4cee1a05b puts each site's On and Address controls inside its own row.
    const blueRow = () =>
      page.locator('details[data-site-id="blue"]').filter({
        has: page.locator("[data-site-name]").filter({ hasText: /^Blue$/ }),
      });
    const blue = () => blueRow().getByRole("checkbox", { name: "On", exact: true });
    const address = () => blueRow().getByLabel("Address", { exact: true });
    const anyway = () => page.getByRole("button", { name: "Publish anyway", exact: true });

    async function sites(f: Fixture) {
      const op = operator(page, EDITOR);
      await op.board(f.id, f.funnel, f.variant);
      await openPlace(page, "activation");
      if (!(await blueRow().isVisible())) await op.tab("Sites");
      if ((await blueRow().getAttribute("open")) === null) await blueRow().locator("summary").click();
      await blue().waitFor();
    }
    const f = await fixture(live ? "AD" : "B");
    if (!live) {
      await sites(f);
      await blue().check();
      await address().fill(f.slug);
      await blueRow().locator("[data-save-activation]").click();
      const op = operator(page, EDITOR);
      await op.settle();
      const panel = page.locator("#lg-preflight-panel");
      const override = await anyway().isVisible();
      if (!(await panel.isVisible())) {
        await op.tab("Status");
        await op.button(/^Open check/).click();
      }
      const problems = panel.locator('[data-problem-severity="error"]:visible,[data-preflight-code]:visible');
      await problems.first().waitFor();
      const rows = await problems.allInnerTexts();
      r.panel = { blockers: rows, override };
      await picture(page);
      await sites(f);
      const sitesSaved = await kit.send("GET", "/quotes/" + f.id + "/activation");
      r.store = { enabled: sitesSaved.sites.find((site: Obj) => site.site_id === "blue")?.enabled };
      r.save = { enableRequests: enableRequests().length, onAfterReload: await blue().isChecked() };
      check(
        rows.some((s) => /screen\s*2/i.test(s) && (missing.test(s) || /no way|cannot continue|stranded/i.test(s))),
        "Missing Screen 2 blocker",
      );
      check(
        !override && !r.save.enableRequests && !r.save.onAfterReload && r.store.enabled === false,
        "Broken route allowed publication",
      );
      return;
    }
    async function selectPart(qid: string, kind: string) {
      await pickPart(page, qid);
      const entry = page.locator(`[data-insp-entry="part-${kind}"]:visible`);
      await entry.waitFor();
      const content = entry.locator('[data-insp-tab-btn="Content"]');
      if ((await content.getAttribute("aria-selected")) !== "true") await content.click();
      return entry;
    }
    async function ordinaryText() {
      const entry = await selectPart("t_words", "text");
      return entry.locator('[data-insp-control="part-text/content/text"] :is(textarea, input):visible').first();
    }
    await page.goto(EDITOR + "/admin/leadgen/sections/" + f.ask + "/edit?quote_id=" + f.id + "&funnel=" + f.funnel);
    await page.locator("[data-insp-live-text]:visible").waitFor();
    await replaceText(await ordinaryText(), "Tell us");
    await page.locator('#lg-section-save[aria-disabled="false"]').click();
    const dialog = page.locator("dialog.studio-confirm[open]:visible:has([data-insp-save-all]:visible)");
    const question = await dialog.innerText();
    r.panel = { question };
    check(
      !writes(f).length &&
        storedText(f) === "Ask" &&
        missing.test(question) &&
        /Goal/.test(question) &&
        /Terms/.test(question) &&
        /pop[- ]?up/i.test(question) &&
        /screen/i.test(question),
      "One live warning must name both missing destinations before writing",
    );
    await picture(page);
    const [response] = await Promise.all([
      page.waitForResponse(
        (res) => res.request().method() === "PATCH" && new URL(res.url()).pathname === API + "/sections/" + f.ask,
      ),
      dialog.locator("[data-insp-save-all]").click(),
    ]);
    r.save = response.status();
    await dialog.waitFor({ state: "hidden" });
    await operator(page, EDITOR).settle();
    await page.reload();
    r.store = { targets: savedTargets(f), text: storedText(f), writes: writes(f).length };
    r.panel.text = await (await ordinaryText()).inputValue();
    for (const [qid, kind, label] of [
      ["q_goal", "free-text", "Goal"],
      ["t_link", "text", "Terms"],
    ] as const) {
      const entry = await selectPart(qid, kind);
      if (kind === "text") await reveal(entry.locator("select[data-l2=link-popup]").first());
      const message = await settle(
        async () =>
          clean(
            (await page.locator("[data-insp-part-findings]:visible").allInnerTexts()).join(" ") +
              " " +
              (await entry.innerText()),
          ),
        (s) => missing.test(s),
      );
      r.panel[label] =
        message.match(/.{0,38}(?:missing|removed|deleted|no longer|not found).{0,70}/i)?.[0] ?? message.slice(0, 110);
      check(
        message.includes(label) && (kind === "text" ? /pop[- ]?up/i : /screen/i).test(message),
        "Part panel did not identify missing " + label,
      );
    }
    check(
      response.ok() &&
        same(r.store.targets, [f.old, f.terms]) &&
        r.store.writes === 1 &&
        r.panel.text === "Tell us" &&
        r.store.text === "Tell us",
      "Live save changed a destination or lost the text",
    );
    r.canvas = await canvasWords(page, "Tell us");
  } finally {
    await kit.close();
    kit.database.close();
  }
}
hand("T44.1", "First publication on Blue", "Turn on Blue, fill Address, save and open the check", (w) =>
  destinations(w, false),
);
hand(
  "T44.2",
  "Live section with missing destinations",
  "Type Tell us, save for all, reload and inspect Goal and Terms",
  (w) => destinations(w, true),
);

async function walk({ kit, API }: SetUp) {
  const { id } = await kit.send("POST", "/dyn/l8/offers", {
    name: "Walk",
    provider: "stripe",
    mode: "test",
    status: "active",
    products: [
      {
        name: "Four weeks",
        kind: "subscription",
        addon: false,
        regular_cents: 2499,
        interval: { unit: "week", count: 4 },
        provider_ref: "price_fixture4",
        labels: [],
      },
    ],
    price_lists: [],
    codes: { from_link: false, items: [] },
    settings: {
      wallets: { apple_pay: false, google_pay: false },
      currency: { code: "USD", show: "offer", rates: [] },
      labels: [],
      ltv: { enabled: false, cache_seconds: 0, timeout_ms: 1000 },
    },
    payment_settings: { identity: "email", plan_source: "offer" },
  });
  for (const [slot, prefix] of [
    ["secret", "sk"],
    ["publishable", "pk"],
  ] as const) {
    const saved = await kit.ask(`${API}/dyn/vault/product_offer/${id}/test_stripe_${slot}_key`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ value: [prefix, "test", "fixture"].join("_") }),
    });
    if (!saved.ok) throw Error("Test key unavailable");
  }
  return {
    type: "Checkout",
    question_id: "plans",
    props: {
      mode: "buy",
      source: { offer: id },
      plans_look: "cards",
      show: { plans: true, payment: false, summary: false, guarantee: false },
    },
  };
}
hand(
  "T54.1",
  "Goal date below the line chart",
  "Insert Goal date, choose MAR, save, reload, enter March then go Back for April",
  async ({ width, r, check, picture }) => {
    const editor = await chartEditor({ seedOffers: false });
    const { kit, op, page } = editor;
    try {
      const welcome = await editor.plain("Welcome");
      const date = await editor.screen("Date", [
        words("Choose a day."),
        {
          type: "DateQuestion",
          question_id: "q_goal",
          question_key: "goal_date",
          internal_field: "goal_date",
          answer_type: "string",
          required: true,
          props: { label: "Goal date" },
        },
        next,
      ]);
      const chart = {
        type: "Visual",
        question_id: "chart",
        props: {
          kind: "line",
          fill: { mode: "value", seconds: 1, show: "none" },
          start: { num: 80 },
          end: { num: 70 },
          line: {
            shape: "ease_out",
            points: 4,
            labels: "ends",
            area: false,
            gradient: false,
            from_date: { var: "ready:today" },
            to_date: { var: "answer:goal_date" },
          },
          axis_ticks: { every_month: false, start_label: "Now" },
          dyn: { chart: { axis_labels: "months" } },
        },
      };
      const pay = await editor.screen("Pay", [words("Your walk."), chart, await walk(editor), next]);
      const quote = await editor.funnel("Walking", welcome, [date, pay]);
      kit.live(quote);
      await size(page, width);
      async function editGoal(insert = true) {
        await op.screen(pay.public_id, quote.id);
        await pickPart(page, "chart");
        const panel = page.locator('[data-insp-entry="part-line-chart"]:visible');
        const content = panel.locator('[data-insp-tab-btn="Content"]');
        if ((await content.getAttribute("aria-selected")) !== "true") await content.click();
        const labels = panel.locator('details[data-insp-group$="/labels-along-the-bottom"]');
        // The group stands inside another one, "After".
        const outer = panel.locator('details[data-insp-group$="/content/after"]');
        if ((await outer.getAttribute("open")) === null) await outer.locator("summary").first().click();
        if ((await labels.getAttribute("open")) === null) await labels.locator("summary").first().click();
        const goal = labels.locator('[data-insp-control$="/goal-label"]');
        const field = goal.locator("[data-insp-input]");
        const inserting = insert && (await field.inputValue()) === "";
        if (inserting) {
          await goal.locator("[data-l1-value-button]").click();
          await page
            .locator("#lg-dyn-var-picker")
            .getByRole("button", { name: /^Goal date/ })
            .click();
        }
        // Wait for the answer catalogue. Reopening must find the saved token without reinserting it.
        const row = panel.locator("[data-l1-span]");
        const format = row.locator('select[aria-label="Format for Goal date"]');
        await format.waitFor({ state: "attached" });
        await goal.locator("[data-l1-format-button]").click();
        if (!(await format.isVisible())) await row.locator("summary", { hasText: "More formats" }).click();
        await format.waitFor();
        return {
          inserting,
          options: () => format.locator("option:enabled").allTextContents(),
          selected: () => format.locator("option:checked").textContent(),
          choose: (label: string) => format.selectOption({ label }),
        };
      }
      const format = await editGoal();
      const options = await format.options();
      check(
        ["MAR", "Mar 1", "March 1", "March 1, 2027"].every((x) => options.includes(x)),
        "Date formats missing",
      );
      await format.choose("MAR");
      await saveSection(page);
      r.save = "Saved Goal date format";
      r.panel = await (await editGoal(false)).selected();
      const saved = kit.stored(pay.public_id).find((p) => p.question_id === "chart");
      r.store = { axis: saved?.props.axis_ticks, spans: saved?.props.dyn?.vars?.spans };
      check(r.panel === "MAR" && JSON.stringify(r.store ?? {}).includes("date_month_caps"), "Uppercase month not kept");
      const chartCanvas = page.frameLocator("#lg-studio-canvas-frame");
      r.canvas = await settle(
        () => chartCanvas.locator("body").innerText({ timeout: 800 }),
        (s) => s.includes("Your walk."),
      );
      const { url } = await kit.send("POST", "/dyn/l8/test-link", { quote: quote.id, mark: true });
      const visitor = await kit.open(width);
      await size(visitor, width);
      await visitor.goto(url);
      await visitor.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
      await visitor.getByText("This is Welcome", { exact: true }).waitFor();
      await visitor.getByRole("button", { name: "Continue", exact: true }).click();
      r.visitor = [];
      for (const [date, label] of [
        ["2027-03-01", "MAR"],
        ["2027-04-01", "APR"],
      ] as const) {
        if (label === "APR") await visitor.getByRole("button", { name: "Back", exact: true }).click();
        await enterGoal(visitor, date);
        const tick = await settle(() => axisEnd(visitor));
        r.visitor.push({ goal: date, rightOfNow: tick });
        check(tick === label, "Wrong goal month for " + date);
      }
      await picture(visitor);
    } finally {
      await editor.close();
    }
  },
);
async function enterGoal(page: Page, day: string) {
  const date = page.locator('input[type="date"]:visible');
  await date.fill(day);
  await date.blur();

  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByText("Your walk.", { exact: true }).waitFor();
}

async function axisEnd(page: Page) {
  // The chart also has point labels. Read only the right-hand tick on the same baseline as Now.
  const chart = page.locator(".lg-dyn-visual--line:visible");
  const now = chart.locator('svg text[text-anchor="start"]:visible', { hasText: /^Now$/ });
  const y = await now.getAttribute("y");
  const end = chart.locator(`svg text[y="${y}"][text-anchor="end"]:visible`);
  await end.waitFor();
  const [left, right] = await Promise.all([now.boundingBox(), end.boundingBox()]);
  if (!left || !right || right.x <= left.x) throw Error("Goal is not right of Now");
  return end.textContent();
}

const compact = (s: string) => s.replace(/[\s\u200e\u200f\u061c]/g, "");
function correctPrice(view: Awaited<ReturnType<typeof inspect>>, price: string) {
  return compact(view.total).replace("today:", "today") === "Totaltoday" + price && compact(view.button) === "Pay" + price;
}
hand(
  "T59.1",
  "Sale ending at checkout",
  "Continue from Email, watch the discount expire, then pay the regular price",
  async ({ width, r, check, picture }) => {
    const c = await openCheckout(width, "sale");
    try {
      c.page.setDefaultTimeout(15000);
      await c.enter();
      await c.enabled();
      const before = await inspect(c),
        seconds = await c.remaining();
      r.visitor = { sale: before.button, summary: before.summary, seconds };
      check(seconds > 0 && correctPrice(before, "$9.99"), "Missing countdown or wrong sale price");
      const now = Date.now;
      vi.spyOn(Date, "now").mockImplementation(() => now() + 61000);
      await c.page.clock.fastForward(61000);
      await c.page
        .getByText(/Discount reserved for/)
        .filter({ visible: true })
        .first()
        .waitFor({ state: "hidden" });
      await c.enabled();
      const after = await settle(
        () => inspect(c),
        (v) => !!v.button,
      );
      Object.assign(r.visitor, { regular: after.button, after: after.summary, layout: await c.readability() });
      await picture(c.page);
      check(
        correctPrice(after, "$29.99") &&
          !after.discounts.length &&
          !/discount|you save/i.test(after.summary) &&
          !r.visitor.layout.length,
        "Expired sale still shown or checkout clipped",
      );
      await c.page.locator(".lg-dyn-pay-submit:visible:enabled:not([aria-disabled=true])").tap();
      await settle(async () => c.side.charges.length);
      r.visitor.charges = c.side.charges;
      check(same(c.side.charges, [{ way: "card", cents: 2999, currency: "usd" }]), "Wrong charge after expiry");
    } finally {
      vi.restoreAllMocks();
      await c.close();
      await debt.closeBrowser();
    }
  },
);
hand(
  "T59.2",
  "Promo savings on Four",
  "Open FLASH, select Credit card twice, read savings and the dollar charge",
  async ({ width, r, check, picture }) => {
    const c = await openCheckout(width, "FLASH");
    try {
      c.page.setDefaultTimeout(15000);
      await c.enter();
      const methods = await c.methods();
      check(methods.wallet === "Google Pay" && methods.selected === "Fast payment", "Expected Google Pay first");
      r.visitor = { methods, prices: [] };
      for (let i = 0; i < 2; i++) {
        await c.card();
        await c.enabled();
        const v = await inspect(c);
        r.visitor.prices.push({
          plan: v.planPrice,
          total: v.total,
          button: v.button,
          charge: v.byPay,
          discount: v.discounts,
          saved: v.saving,
          colour: v.savingColor,
          chips: v.chips,
        });
        check(
          v.plan.includes("Four") &&
            same(v.chips, ["Applied promo code"]) &&
            v.text.split("Applied promo code").length === 2,
          "Promo chip missing or duplicated",
        );
        check(
          /^introdiscount[−-]₪80\.00$/.test(compact(v.discounts.join(""))) &&
            compact(v.saving).includes("Yousave₪80.00") &&
            /\d\s*%/.test(v.saving) &&
            v.savingColor === "rgb(176, 0, 32)",
          "Wrong discount or savings label",
        );
        check(
          compact(v.planPrice) === "₪39.96" && correctPrice(v, "₪39.96") && compact(v.byPay).includes("$9.99USD"),
          "Plan, total, Pay or USD label changed",
        );
      }
      await picture(c.page);
    } finally {
      await c.close();
      await debt.closeBrowser();
    }
  },
);

type Kit = Awaited<ReturnType<typeof openKit>>;
const emoji = (emoji: string) => ({ kind: "emoji", emoji });
const kept = { calm: emoji("🍎"), tired: emoji("🍐") };
const gone = "mood_swings";
const text = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });

async function make(kit: Kit, name: "Ready" | "Mood") {
  const screen = (title: string, parts: Obj[]) =>
    kit.send("POST", "/sections", {
      section_name: title,
      headline_text: title,
      activity: "quote_funnel",
      vertical: "life",
      status: "active",
      continue_mode: "button",
      content_json: {
        components: [
          ...parts,
          { type: "ContinueButton", question_id: "go_" + title.toLowerCase(), props: { label: "Continue" } },
        ],
      },
    });
  const welcome = await screen("Welcome", [text("intro", "Welcome")]);
  const own = await screen(name, [
    text("line", "A question"),
    ...(name === "Ready"
      ? [
          {
            type: "TwoButtonYesNo",
            question_id: "q_ready",
            question_key: "ready",
            internal_field: "ready",
            answer_type: "boolean",
            required: true,
            props: { label: "Ready?", yesLabel: "Yes", noLabel: "No", auto_advance: false },
          },
          text("details", "Details"),
        ]
      : [
          {
            type: "MultiChoiceCardGroup",
            question_id: "q_mood",
            question_key: "mood",
            internal_field: "mood",
            answer_type: "array",
            required: false,
            choices: Object.keys(kept).map((value) => ({ label: value, value, analytics_id: value })),
            props: { label: "Mood", dyn: { answer_media: { place: "left", size: "s", items: kept } } },
          },
        ]),
  ]);
  const q = await kit.send("POST", "/quotes", {
    quote_name: name,
    funnel_name: name,
    activity: "quote_funnel",
    verticals: ["life"],
    status: "active",
  });
  const shared = `/quotes/${q.public_id}/shared-page`,
    f = q.funnels[0];
  await kit.send((await kit.send("GET", shared)).shared_page ? "PUT" : "POST", shared, {
    sections: [{ section_id: welcome.id }],
  });
  await kit.send("PUT", `/variants/${f.variants[0].public_id}`, {
    pages: [{ name, slots: [{ kind: "fixed", section_id: own.public_id }] }],
  });
  const move = `/dyn/looks-move/${f.public_id}`;
  await kit.send("POST", move, { token: (await kit.send("GET", move + "/compare")).token });
  if (name === "Mood") {
    kit.database
      .prepare(
        "UPDATE leadgen_sections SET content_json=json_set(content_json," +
          "'$.components[1].props.dyn.answer_media.items.mood_swings',json(?)) WHERE public_id=?",
      )
      .run(JSON.stringify(emoji("😡")), own.public_id);
  }
  return { section: String(own.public_id), quote: q.public_id };
}
const layer = (p: Page, name: string) =>
  p.locator('[data-outline-row="part"] [data-outline-words]').filter({ hasText: name });
async function openLayer(p: Page, name: string) {
  const words = layer(p, name);
  await words.waitFor({ state: "attached" });
  if (!(await words.isVisible())) await p.locator('[data-rail-tab="layers"]').click();
  await words.click();
}
const selected = (p: Page, id: string) => p.locator(`[data-outline-qid="${id}"][data-outline-selected]`);
const entry = (p: Page, kind: string) => p.locator(`[data-insp-entry="part-${kind}"]:visible`);
const picker = (p: Page, key: string) => p.locator(`[data-inspector-cond="${key}"]:visible`);
const frame = (p: Page) => p.frameLocator("#lg-studio-canvas-frame");
// The canvas replaces its contents on a redraw. Count replacements of an
// unchanged line too, even when the server isn't asked for another preview.
async function watchCanvas(p: Page) {
  const watch = await frame(p)
    .locator("#lg-studio-canvas-render")
    .evaluateHandle((root: any) => {
      let paints = 0;
      const observer = new root.ownerDocument.defaultView.MutationObserver((changes: any[]) => {
        for (const change of changes)
          for (const node of change.removedNodes) {
            if (node.matches?.('[data-question-id="line"]') || node.querySelector?.('[data-question-id="line"]')) paints++;
          }
      });
      observer.observe(root, { childList: true });
      return () => {
        observer.disconnect();
        return paints;
      };
    });
  return () => watch.evaluate((stop) => stop());
}
const checks = (p: Page) => p.locator("[data-studio-validation-chip]");
const drawer = (p: Page) => p.locator("[data-studio-drawer]");
const panel = (p: Page) => p.locator("[data-studio-check-panel]");
const block = (p: Page) => panel(p).locator('li[data-level="block"]').filter({ hasText: gone });
const style = (p: Page) => entry(p, "multi-select").locator('[data-insp-tab-btn="Style"]');
const group = (p: Page) => entry(p, "multi-select").locator('[data-insp-group$="/pictures-and-icons-on-the-answers"]');
const note = (p: Page) => group(p).locator("[data-media-left]");
async function focusAfterScroll(p: Page) {
  const place = group(p).locator('[data-insp-control$="/place"]');
  // Read only. Scrolling the target into view here would hide the regression.
  const state = await place.evaluate(async (el: any) => {
    const doc = el.ownerDocument,
      win = doc.defaultView;
    let last = "",
      stable = 0;
    for (let i = 0; i < 160; i++) {
      await new Promise((resolve) => win.requestAnimationFrame(resolve));
      const r = el.getBoundingClientRect(),
        focus = doc.activeElement;
      // A radio bar draws the label, its input is hidden.
      const drawn = focus.type === "radio" ? (focus.closest("label") ?? focus) : focus,
        b = drawn.getBoundingClientRect();
      const key = [r.x, r.y, b.x, b.y, b.width, b.height, win.scrollY].join();
      stable = last === key ? stable + 1 : 0;
      last = key;
      if (stable < 12) continue;
      const hit = doc.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      return {
        control: el.querySelector('[data-l2="media-place"]')?.closest("fieldset")?.contains(focus),
        visible:
          b.width > 0 &&
          b.height > 0 &&
          b.left >= 0 &&
          b.top >= 0 &&
          b.right <= win.innerWidth &&
          b.bottom <= win.innerHeight,
        uncovered: drawn.contains(hit),
        focused: focus.outerHTML.slice(0, 140),
      };
    }
    throw new Error("Scrolling did not stop");
  });
  return state;
}
async function studio(w: Walk, name: "Ready" | "Mood") {
  const { width, r, picture, check } = w;
  const kit = await openKit({ seedOffers: false });
  try {
    const { section, quote } = await make(kit, name);
    const p = await kit.open(width, 844, VISITOR);
    p.setDefaultTimeout(15000);
    const previews: Obj[] = [],
      writes: number[] = [];
    p.on("response", (res) => {
      const path = new URL(res.url()).pathname,
        req = res.request();
      if (path.endsWith("/sections/preview") && req.method() === "POST") previews.push(req.postDataJSON());
      if (path.endsWith("/sections/" + section) && req.method() === "PATCH") writes.push(res.status());
    });
    await p.goto("/admin/leadgen/sections/" + section + "/edit?quote_id=" + quote);
    const phone = p.locator('[data-canvas-switch="mobile"]');
    if ((await phone.getAttribute("aria-pressed")) !== "true") await phone.click();
    await p.locator('#lg-studio-canvas-frame[data-canvas-frame-viewport="mobile"]').waitFor();
    async function save() {
      await saveSection(p);
      r.save = { sectionWrites: writes };
      check(same(writes, [200]), "Expected one section save");
      await p.reload();
    }
    if (name === "Ready") {
      async function details() {
        await openLayer(p, "Details");
        await entry(p, "text").locator('[data-insp-tab-btn="Show when"]').click();
      }
      const rule = () =>
        Promise.all(["when", "op", "value-bool"].map((k) => picker(p, k).locator("option:checked").textContent()));
      await details();
      await p.locator("[data-rules-add-condition]:visible").first().click();
      const initial = await canvasWords(p, "Details");
      const stop = await watchCanvas(p);
      const from = previews.length;
      await picker(p, "when").selectOption({ label: "Ready?" });
      const yes = await rule();
      const hidden = p.locator('[data-canvas-hidden-pick="details"]');
      await hidden.waitFor();
      const draft = await settle(
        () => frame(p).locator("body").innerText({ timeout: 800 }),
        (s) => s.includes("A question") && !s.includes("Details"),
      );
      // Count both the plain and quote previews through two seconds after their replies.
      const calls = () =>
        previews.slice(from).filter((b) => {
          const c = typeof b.content_json === "string" ? JSON.parse(b.content_json) : b.content_json;
          return c?.components?.find((x: Obj) => x.question_id === "details")?.conditional?.value === true;
        });
      await settle(
        async () => calls().length,
        (n) => n >= 2,
      );
      await pause(2000);
      const paints = await stop(),
        pair = calls()
          .map((b) => Object.hasOwn(b, "picture_quote"))
          .sort();
      r.canvas = { initial, draft, hidden: await hidden.innerText(), paints, pair };
      check(paints <= 1 && same(pair, [false, true]), "Unsaved rule caused repeated preview requests or redraws");
      await openLayer(p, "Ready?");
      await selected(p, "q_ready").waitFor({ state: "attached" });
      await details();
      check(same(yes, ["Ready?", "is", "Yes"]) && same(await rule(), yes), "Changing layers lost the Yes rule");
      await picker(p, "value-bool").selectOption({ label: "No" });
      await save();
      await details();
      r.panel = await rule();
      r.store = kit.stored(section).find((x) => x.question_id === "details")?.conditional;
      await hidden.waitFor();
      r.canvas.saved = await canvasWords(p, "A question");
      await picture(p);
      check(
        same(r.store, { when: "ready", op: "eq", value: false }) &&
          same(r.panel, ["Ready?", "is", "No"]) &&
          !r.canvas.saved.includes("Details"),
        "No rule lost on reload",
      );
    } else {
      await openLayer(p, "Mood");
      await checks(p).click();
      await block(p).first().waitFor();
      await settle(
        () => panel(p).locator("[data-check-status]").textContent(),
        (s) => s === "",
      );
      await block(p).first().locator("[data-check-fix]").click();
      await drawer(p).waitFor({ state: "hidden" });
      await note(p).waitFor();
      const focus = await focusAfterScroll(p);
      r.panel = { focus, note: await note(p).innerText(), style: await style(p).getAttribute("aria-selected") };
      await picture(p);
      check(
        focus.control && focus.visible && focus.uncovered && r.panel.style === "true" && r.panel.note.includes(gone),
        "Fix failed to focus visible Place in Style",
      );
      await note(p).getByRole("button", { name: "Remove" }).click();
      await note(p).waitFor({ state: "hidden" });
      await save();
      await openLayer(p, "Mood");
      await style(p).click();
      if ((await group(p).getAttribute("open")) === null) await group(p).locator("summary").first().click();
      r.store = kit.stored(section).find((x) => x.question_id === "q_mood")?.props.dyn.answer_media.items;
      r.panel.remaining = await group(p)
        .locator('[data-l2="media-emoji"]:visible')
        .evaluateAll((els) => els.map((e: any) => e.value));
      r.canvas = await canvasWords(p, "calm");
      await checks(p).click();
      await panel(p).waitFor();
      await settle(
        () => panel(p).locator("[data-check-status]").textContent(),
        (s) => s === "",
      );
      check(
        !(await block(p).count()) &&
          same(r.store, kept) &&
          same(r.panel.remaining, ["🍎", "🍐"]) &&
          !r.canvas.includes("😡"),
        "Stale answer remains or valid emoji lost",
      );
    }
  } finally {
    await kit.close();
  }
}
hand("T69.1", "Show when on Details", "Pick Ready, switch layers, change Yes to No, save and reload", (w) =>
  studio(w, "Ready"),
);
hand(
  "T69.2",
  "Mood answer pictures in Checks",
  "Press Fix, check Place focus, remove mood_swings, save and reopen Checks",
  (w) => studio(w, "Mood"),
);

// Local Amplitude receiver from T70. Count insert IDs, including after Back.
const site = "https://spring.example";
const views = ["paywall_view", "paywall_viewed"];
const offerPath = "/lg/dyn/l8/offer";
const key = "local-amplitude-fixture";
type Delivery = { event_type: string; insert_id: string; event_properties?: { plan_type?: string } };
type Exchange = { from: "page" | "worker"; method: string; url: string; body: string; at: number; status?: number };

function bindingsFor(db: SqliteDb) {
  const bindings = Object.assign(env(db), {
    LEADGEN_CONFIG_SIGNING_KEY: "local-t70",
    CLOUDFLARE_CF_FETCH_ENABLED: "false",
    CACHE: memoryKv(),
  });
  // As in the sales helper, batch SELECTs need their rows.
  const prepare = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = (sql) => {
    const statement = prepare(sql);
    if (/^\s*SELECT/i.test(sql)) statement.run = statement.all.bind(statement);
    return statement;
  };
  return bindings;
}

function execution() {
  const jobs: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(task: Promise<unknown>) {
      jobs.push(task);
    },
    passThroughOnException() {},
    props: {},
    exports: { PublicPage: { purgeTags: async () => ({ success: true }) } },
  };
  return {
    ctx: ctx as never,
    async finish() {
      for (const job of jobs) await job;
    },
  };
}

async function publish(db: SqliteDb, bindings: ReturnType<typeof bindingsFor>, once: boolean) {
  async function api(method: string, path: string, data?: unknown) {
    const { ctx, finish } = execution();
    const res = await admin.request(
      "/api/admin/leadgen" + path,
      { method, headers: { "content-type": "application/json" }, body: JSON.stringify(data) },
      bindings,
      ctx,
    );
    await finish();
    const body = await res.text();
    if (!res.ok) throw Error(method + " " + path + " " + res.status + " " + body.slice(0, 1500));
    return body ? JSON.parse(body) : {};
  }
  addSite(db, "spring", "Spring", "health");
  db.prepare("INSERT INTO domains (site_id,hostname,status) VALUES ('spring','spring.example','active')").run();
  const q = await api("POST", "/quotes", {
    quote_name: "Spring",
    activity: "quote_funnel",
    verticals: ["life"],
    status: "active",
  });
  const funnel = q.funnels[0];
  await markNewerEngine(db, funnel.public_id);
  const period = { unit: "week", count: 4 };
  const { id } = await api("POST", "/dyn/l8/offers", {
    name: "Spring",
    provider: "stripe",
    mode: "live",
    status: "active",
    products: [
      {
        key: "new_1",
        name: "Four",
        kind: "subscription",
        addon: false,
        regular_cents: 2499,
        interval: period,
        period,
        provider_ref: "price_four",
        labels: [],
      },
    ],
    price_lists: [],
    codes: { from_link: false, items: [] },
    settings: {
      wallets: { apple_pay: false, google_pay: false },
      currency: { code: "USD", show: "offer", rates: [] },
      labels: [],
      ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 },
    },
    label_settings: { static: {} },
    payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } },
  });
  for (const [kind, prefix] of [
    ["secret", "sk"],
    ["publishable", "pk"],
  ] as const) {
    await api("PUT", "/dyn/vault/product_offer/" + id + "/live_stripe_" + kind + "_key", {
      value: [prefix, "live", "fixture"].join("_"),
    });
  }

  async function screen(name: string, part?: object) {
    const slug = name.toLowerCase();
    const components = [
      { type: "TextBlock", question_id: slug + "_line", props: { role: "body", text: name + " screen" } },
      ...(part ? [part] : []),
      { type: "ContinueButton", question_id: slug + "_next", props: { label: "Continue" } },
    ];
    return (
      await api("POST", "/sections", {
        section_name: name,
        activity: "quote_funnel",
        vertical: "life",
        headline_text: name,
        status: "active",
        continue_mode: "button",
        content_json: { components },
      })
    ).id;
  }
  const goals = await screen("Goals", {
    type: "FreeTextQuestion",
    question_id: "q_goals",
    question_key: "goals",
    internal_field: "goals",
    answer_type: "string",
    required: true,
    props: { label: "What are your goals?" },
  });
  const email = await screen("Email", {
    type: "EmailInputQuestion",
    question_id: "q_email",
    question_key: "email",
    internal_field: "email",
    answer_type: "string",
    required: true,
    props: { label: "Email" },
  });
  const plans = await screen("Plans", {
    type: "Checkout",
    question_id: "buy",
    props: {
      source: { offer: id },
      mode: "buy",
      plans_look: "theme",
      price_shown: "total",
      plan_cards_look: { tap_action: "picks" },
      show: { plans: true, summary: false, payment: false, guarantee: false },
    },
  });
  const next = await screen("Next");
  await api("PUT", "/variants/" + funnel.variants[0].public_id, {
    pages: [email, plans, next].map((section_id) => ({ slots: [{ kind: "fixed", section_id }] })),
  });
  await api("PUT", "/quotes/" + q.public_id + "/shared-page", {
    name: "First",
    sections: [{ section_id: goals, position: 0 }],
  });
  await api("PUT", "/funnels/" + funnel.public_id + "/frame", {
    frame_config_json: {
      version: 1,
      template: "centered",
      progress: { style: "bar" },
      section_slot: { continue_placement: "below_unit" },
      back: { style: "text", position: "in_card", label: "Back", history_fallback: false },
    },
  });

  const path = "/dyn/l11/quotes/" + q.public_id + "/connectors";
  const connector_id = crypto.randomUUID();
  await api("PUT", path, {
    v: 1,
    connectors: [
      {
        id: connector_id,
        kind: "web",
        preset: "amplitude",
        name: "Amplitude",
        web: { method: "POST", url: "https://amplitude.example/2/httpapi", headers: [], body: "json" },
      },
    ],
    plan: [
      {
        moment: "paywall_seen",
        cells: views.map((event, i) => ({
          key: "view-" + i,
          connector_id,
          event,
          rules: { how_often: once ? "session" : "always" },
          fields: [],
        })),
      },
      {
        moment: "plan_picked",
        cells: [
          {
            key: "picked",
            connector_id,
            event: "select_plan",
            rules: {},
            fields: [
              {
                name: "plan_type",
                group: "event",
                source: { template: "{{v:p}}", spans: { p: { var: "ready:m_plan_type" } } },
              },
            ],
          },
        ],
      },
    ],
  });
  await api("PUT", "/dyn/vault/connector/" + connector_id + "/api_key", { value: key });
  await api("PUT", "/quotes/" + q.public_id + "/activation/spring", { enabled: true, slug: "plans" });
}

function traffic(bindings: ReturnType<typeof bindingsFor>, delay: boolean) {
  const log: Exchange[] = [],
    errors: string[] = [],
    deliveries: Delivery[] = [];
  const cards = new PriceSide([
    { appId: "four", ref: "price_four", introRef: "unused", name: "Four", weeks: 4, price: { regular: 2499 } },
  ]);
  let pending = 0,
    held: Exchange | undefined;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  async function partner(req: Request, x: Exchange) {
    const host = new URL(req.url).hostname;
    if (req.method === "OPTIONS") return new Response(null, { status: 204 });
    if (host.startsWith("js.stripe."))
      return new Response(cardScript, { headers: { "content-type": "application/javascript" } });
    if (host === "amplitude.example") {
      const payload = JSON.parse(x.body);
      if (payload.api_key !== key) errors.push("Unexpected Amplitude key");
      deliveries.push(...payload.events);
      return Response.json({ code: 200, events_ingested: payload.events.length });
    }
    return cards.answer(req);
  }
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    pending++;
    try {
      const req = new Request(input, init);
      const x: Exchange = {
        from: "worker",
        method: req.method,
        url: req.url,
        body: await req.clone().text(),
        at: Date.now(),
      };
      log.push(x);
      const res = await partner(req, x);
      x.status = res.status;
      return res;
    } catch (e) {
      errors.push(String(e));
      throw e;
    } finally {
      pending--;
    }
  });

  async function connect(context: BrowserContext) {
    await context.route("**/*", async (route) => {
      const r = route.request(),
        url = new URL(r.url());
      const x: Exchange = { from: "page", method: r.method(), url: url.href, body: r.postData() ?? "", at: Date.now() };
      log.push(x);
      pending++;
      try {
        const headers = new Headers(await r.allHeaders());
        headers.set("CF-Connecting-IP", "192.0.2.70");
        headers.set("CF-IPCountry", "US");
        const req = new Request(url, { method: x.method, headers, body: r.postData() });
        Object.defineProperty(req, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
        const { ctx, finish } = execution();
        const res = url.origin === site ? await worker.fetch(req as never, bindings as never, ctx) : await partner(req, x);
        const body = Buffer.from(await res.arrayBuffer());
        await finish();
        x.status = res.status;
        const out = Object.fromEntries(res.headers);
        delete out["content-security-policy"];
        const cookies = res.headers.getSetCookie();
        if (cookies.length) out["set-cookie"] = cookies.join("\n");
        if (url.origin !== site)
          Object.assign(out, { "access-control-allow-origin": "*", "access-control-allow-headers": "*" });
        if (delay && url.pathname === offerPath && x.method === "POST" && res.ok) {
          // The successful response is ready. Only its delivery to Chromium is paused.
          held ??= x;
          pending--;
          try {
            await gate;
          } finally {
            pending++;
          }
        }
        await route.fulfill({ status: res.status, headers: out, body });
      } catch (e) {
        errors.push(url.pathname + " " + String(e));
        await route.abort().catch(() => {});
      } finally {
        pending--;
      }
    });
  }

  async function quiet() {
    let last = log.length,
      since = Date.now();
    const until = since + 15000;
    while (Date.now() < until) {
      await pause(50);
      if (errors.length) throw Error(errors.join("\n"));
      if (last !== log.length || pending) {
        last = log.length;
        since = Date.now();
      } else if (Date.now() - since >= 1250) return;
    }
    throw Error("Traffic did not settle");
  }
  function events() {
    const unique = new Map<string, Delivery>();
    for (const event of deliveries) {
      if (!event.insert_id) throw Error("Missing Amplitude insert ID");
      if (!unique.has(event.insert_id)) unique.set(event.insert_id, event);
    }
    return [...unique.values()];
  }
  return { connect, release, quiet, events, errors, held: () => held };
}
hand(
  "T70.1",
  "Returning to Plans",
  "Continue from Email, pick Four, continue to Next, then press Back",
  async ({ width, r, check, picture }) => {
    const browser = await chromium.launch();
    vi.stubEnv("CLOUDFLARE_CF_FETCH_ENABLED", "false");
    const db = createDb();
    const bindings = bindingsFor(db);
    const network = traffic(bindings, false);
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      locale: "en-US",
      timezoneId: "America/New_York",
      hasTouch: true,
      serviceWorkers: "block",
      userAgent: READER,
    });
    try {
      await publish(db, bindings, false);
      await network.connect(context);
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      page.on("pageerror", (e) => network.errors.push(e.message));
      const screen = (s: string) => page.getByText(s + " screen", { exact: true }).waitFor();
      const go = () => page.getByRole("button", { name: "Continue", exact: true }).tap();
      const back = () => page.locator("[data-lg-back]:visible").first().tap();
      const four = page.getByText("Four", { exact: true });
      async function read(count: number, where: string) {
        await network.quiet();
        const events = network
          .events()
          .map((e) => e.event_type)
          .filter((e) => views.includes(e))
          .sort();
        r.visitor[where] = events;
        check(same(events, Array(count).fill(views).flat().sort()), "Wrong view pair count " + where);
      }
      r.visitor = {};
      await page.goto(site + "/lg/plans", { waitUntil: "domcontentloaded" });
      await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
      await screen("Goals");
      await page.locator("input:visible, textarea:visible").first().fill("Stay active");
      await go();
      await screen("Email");
      await page.locator("input[type=email]:visible").fill("visit-" + crypto.randomUUID() + "@example.com");
      await read(0, "before opening Plans");
      await go();
      await screen("Plans");
      await four.waitFor();
      await read(1, "first view of Four");
      await four.tap();
      await go();
      await screen("Next");
      await read(1, "after picking Four");
      const selected = network
        .events()
        .filter((e) => e.event_type === "select_plan")
        .map((e) => e.event_properties?.plan_type);
      r.visitor.selected = selected;
      check(same(selected, ["4_week"]), "Plan selection not delivered once");
      await back();
      await screen("Plans");
      await four.waitFor();
      await read(2, "back on Plans");
      r.visitor.screen = clean(await page.locator("body").innerText());
      await picture(page);
    } finally {
      network.release();
      await browser.close();
      db.close();
      vi.unstubAllEnvs();
    }
  },
);

const intent = "/lg/dyn/pay/stripe/intent";
type Entry = {
  from: "browser" | "server";
  path: string;
  method: string;
  body: string;
  status?: number;
  reply?: string;
};
function gate() {
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { waiting, release };
}
function signupFixture(sale: boolean) {
  const noon = new Date().setUTCHours(12, 0, 0, 0),
    server = (offset: number) => vi.setSystemTime(noon + offset);
  const buyer = {
    id: "100000000000000000000008",
    email: "signup-" + crypto.randomUUID() + "@example.com",
    token: crypto.randomUUID(),
  };
  const tapped = gate(),
    log: Entry[] = [],
    pending = new Map<Request, Entry>();
  const state = {
    server,
    buyer,
    tapped,
    log,
    pending,
    started: 0,
    registrations: 0,
    confirms: 0,
    cross: false,
    crossed: false,
    list: "",
  };
  const screen = (name: string, part?: unknown) => [
    { type: "TextBlock", question_id: "line_" + name.toLowerCase(), props: { role: "body", text: name + " screen" } },
    ...(part ? [part] : []),
    { type: "ContinueButton", question_id: "next_" + name.toLowerCase(), props: { label: "Continue" } },
  ];
  const price = { regular: 2499 };
  const setup: CheckoutSetup = {
    typed: price,
    charged: price,
    source: "offer",
    ...(sale && { sale: { typed: 1249, off: 1250, endsAt: new Date(noon).toISOString() } }),
    async before(page) {
      if (sale) await page.clock.setFixedTime(noon - 60_000);
      await page.addInitScript("window.__standInCardInput = true");
    },
    async arrange({ sqlite, quote, card, side, ok }) {
      side.reportPaidSubscription = false;
      await markNewerEngine(sqlite);
      const path = "/dyn/l11/quotes/" + quote.public_id + "/connectors";
      const id = crypto.randomUUID(),
        { revision } = await ok("GET", path);
      await ok("PUT", path, {
        v: 1,
        revision,
        connectors: [{ id, kind: "app_account", name: "App", app_account: { base_url: side.home } }],
        plan: [
          {
            moment: "email_given",
            cells: [
              {
                key: "signup",
                connector_id: id,
                op: "register",
                event: "",
                rules: {},
                fields: [{ name: "email", source: { template: "{{v:a}}", spans: { a: { var: "ready:m_email" } } } }],
              },
            ],
          },
        ],
      });
      if (sale) {
        const [list] = (await ok("GET", "/dyn/l8/offers/" + card)).price_lists;
        if (list.name !== "Sale" || Date.parse(list.ends_at) !== noon) throw Error("Missing noon sale fixture");
        state.list = list.id;
      }
    },
    checkout: {
      single: true,
      paypro: false,
      opened() {},
      sections(offer) {
        return {
          welcome: screen("Email", {
            type: "EmailInputQuestion",
            question_id: "q_email",
            question_key: "email",
            internal_field: "email",
            answer_type: "string",
            required: true,
            props: { label: "Email" },
          }),
          checkout: [
            {
              name: "Pay",
              components: screen("Pay", {
                type: "Checkout",
                question_id: "buy",
                props: {
                  mode: "buy",
                  source: { offer },
                  plans_look: "theme",
                  price_shown: "total",
                  show: { plans: true, summary: true, payment: true, guarantee: false },
                },
              }),
            },
          ],
          thanks: screen("Thanks"),
        };
      },
      registration: {
        buyer,
        async register(req) {
          state.started = performance.now();
          state.registrations++;
          if (((await req.json()) as Obj).email !== buyer.email) throw Error("Wrong signup email");
          if (!sale) await pause(12000);
          return Response.json({
            success: true,
            data: { accessToken: buyer.token, user: { id: buyer.id, email: buyer.email } },
          });
        },
      },
      async intercept(req) {
        const path = new URL(req.url).pathname;
        if (!path.includes("/pay/")) return;
        const entry: Entry = { from: "browser", path, method: req.method, body: await req.clone().text() };
        log.push(entry);
        pending.set(req, entry);
        // T07 calls this hook after receiving the body, before invoking worker.fetch.
        if (path === intent) {
          if (state.cross) {
            state.cross = false;
            server(0);
            state.crossed = true;
          }
          if (!sale) await tapped.waiting;
        }
      },
      async reply(_path, status, bytes, request) {
        const entry = pending.get(request);
        if (entry) {
          pending.delete(request);
          entry.status = status;
          entry.reply = bytes.toString();
        }
      },
      async partner(req, res, from) {
        const path = new URL(req.url).pathname;
        const x: Entry = { from, method: req.method, path, body: await req.text() };
        log.push(x);
        x.status = res.status;
        x.reply = await res.text();
      },
      confirm(side, secret) {
        state.confirms++;
        const result = side.browser("pay", secret, false);
        log.push({
          from: "browser",
          method: "Stripe.js",
          path: "confirm",
          body: secret,
          reply: JSON.stringify(result),
          status: result.error ? 400 : 200,
        });
        return result;
      },
    },
  };
  return Object.assign(state, { setup });
}

async function signup({ width, r, check, picture }: Walk, sale: boolean) {
  const s = signupFixture(sale);
  let shop: debt.Shop | undefined;
  try {
    vi.stubEnv("CLOUDFLARE_CF_FETCH_ENABLED", "false");
    if (sale) s.server(-60000);
    shop = await debt.openShop({ ...s.setup, width });
    const { page, side } = shop;
    page.setDefaultTimeout(15000);
    const email = page.locator("input[data-lg-field=email]:visible, input[type=email]:visible").first();
    const next = page.getByRole("button", { name: "Continue", exact: true }).first();
    const pay = page.locator(".lg-dyn-pay-submit:visible:enabled");
    const card = page.getByLabel("Test card", { exact: true });
    const onPay = page.getByText("Pay screen", { exact: true }).filter({ visible: true });
    const thanks = page.getByText("Thanks screen", { exact: true });
    await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    await email.pressSequentially(s.buyer.email, { delay: 12 });
    await email.press("Tab");
    await next.tap();
    await settle(async () => s.started);
    r.visitor = { charges: side.charges };
    const confirmations = () =>
      s.confirms +
      s.log.filter(
        (x) =>
          x.from === "server" &&
          x.method === "POST" &&
          (/\/(confirm|pay)$/.test(x.path) || new URLSearchParams(x.body).get("confirm") === "true"),
      ).length;
    const ready = async (amount: string) => {
      const button = page.getByRole("button", { name: "Pay " + amount, exact: true, disabled: false });
      await button.waitFor();
      await card.waitFor();
      const label = clean(await button.innerText());
      if (!sale) return { label };
      const plan = clean(await page.locator("[data-l9-plan]:visible [data-l9-price]:visible").innerText());
      const total = clean(await page.locator("[data-l9-total]:visible [data-l9-amount]:visible").innerText());
      check(plan === amount && total === amount, "Plan or total disagrees with Pay");
      return { label, plan, total };
    };
    if (sale) {
      r.visitor.before = await ready("$12.49");
      s.server(-1000);
      s.cross = true;
      await card.fill("4242 4242 4242 4242");
      await pay.tap();
      const first = await settle(async () => s.log.find((x) => x.path === intent && x.status));
      r.visitor.intentStatus = first?.status;
      check(s.crossed && JSON.parse(first!.body).price_list_id === s.list, "Sale request did not cross noon");
      if (side.charges.length || confirmations()) return check(false, "Charged at noon without fresh consent");
      r.visitor.revised = await ready("$24.99");
      await picture(page);
      if (side.charges.length || confirmations()) return check(false, "Charged before renewed consent");
      await card.fill("4242 4242 4242 4242");
      await pay.tap();
      await settle(async () => side.charges.length);
    } else {
      await pause(Math.max(0, s.started + 9000 - performance.now()));
      const waiting = clean(await page.locator("body").innerText());
      r.visitor.atNineSeconds = waiting;
      check(
        (await onPay.isVisible()) &&
          !(await pay.count()) &&
          !side.charges.length &&
          !/sign[ -]?in|log[ -]?in|registration failed/i.test(waiting),
        "Payment available too early or registration abandoned",
      );
      r.visitor.ready = await ready("$24.99");
      check(
        performance.now() - s.started >= 12000 && (await card.isEditable()),
        "Card not ready after twelve second signup",
      );
      await card.fill("4242 4242 4242 4242");
      await pay.tap({ trial: true });
      const box = (await pay.boundingBox())!;
      const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      try {
        await tap();
        await pause(80);
        await tap();
      } finally {
        s.tapped.release();
      }
      await thanks.waitFor();
      r.visitor.thanks = await thanks.innerText();
      await picture(page);
    }
    await settle(
      async () => s.pending.size,
      (n) => n === 0,
    );
    const paid = side.paidSubscriptions[0]?.id;
    const creation = s.log.find(
      (x) => x.path === "/v1/subscriptions" && x.method === "POST" && x.reply && JSON.parse(x.reply).id === paid,
    );
    const form = new URLSearchParams(creation?.body);
    r.visitor.coupon = form.get("discounts[0][coupon]") ?? form.get("coupon");
    r.visitor.charges = side.charges;
    r.visitor.confirmations = confirmations();
    check(
      s.registrations === 1 &&
        paidOnce(side.charges) &&
        confirmations() === 1 &&
        side.paidSubscriptions.length === 1 &&
        creation &&
        !r.visitor.coupon,
      "Expected one registration and one full price payment without a coupon",
    );
  } finally {
    s.tapped.release();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    await shop?.close();
    await debt.closeBrowser();
  }
}
hand("T76.1", "New account at checkout", "Enter email, wait twelve seconds, fill the card and double tap Pay", (w) =>
  signup(w, false),
);
hand("T76.2", "Sale expiring at noon", "Press Pay just before noon, check the full price, then press again", (w) =>
  signup(w, true),
);
