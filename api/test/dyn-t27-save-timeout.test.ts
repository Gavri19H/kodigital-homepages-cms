import { once } from "node:events";
import { createServer } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Page, Request } from "playwright";
import { API, EDITOR, openKit, WIDTHS } from "./helpers/t02-nothing-lost";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { SAVE_TIMEOUT } from "../src/admin/leadgen/save-fetch";
import { studioControl } from "./helpers/part-style";
import { pressesTo } from "./helpers/quote-tabs";

type Kit = Awaited<ReturnType<typeof openKit>>;
type Editor = "section" | "section and frame" | "board and layout" | "settings" | "theme" | "styling" | "new section";
type Case = { row: number; editor: Editor; write?: number; stored?: boolean };
const failures: Case[] = [
  { row: 1, editor: "section" },
  { row: 2, editor: "section", stored: true },
  { row: 3, editor: "section and frame", write: 2 },
  { row: 4, editor: "board and layout" },
  { row: 4, editor: "board and layout", write: 2 },
  { row: 5, editor: "settings" },
  { row: 6, editor: "theme" },
  { row: 6, editor: "theme", write: 2 },
  { row: 7, editor: "styling" },
  { row: 7, editor: "styling", write: 2 },
  { row: 8, editor: "new section" },
];
const slow = failures.filter(c => [1, 4, 6, 7].includes(c.row));
const partial = failures.filter(c => c.row === 1 || c.row === 6).map(c => ({ ...c, row: 10 }));
function timeoutText(c: Case) {
  switch (c.editor) {
    case "section": case "new section": return "Save not confirmed. Try again.";
    case "section and frame": return "Section saved. Other changes not confirmed. Try again.";
    case "theme": case "settings": return "Could not save: " + SAVE_TIMEOUT;
    case "styling": return SAVE_TIMEOUT;
    case "board and layout": return "Unsaved changes in " + (c.write === 2 ? "" : "Name, ") + "Templates layout. Save not confirmed. Try again."; // T118
  }
}
const noAnswer = /(?:not confirmed|server.*(?:answer|respond|reply|took too long|timed? out)|(?:answer|response|reply|hear[d]? back|timed? out).*server|no (?:answer|reply|response))/i;
const saved = /^Saved\.$/;
const claimedSaved = /^Saved\.(?:\s|$)/i;
const base = "/admin/leadgen";

let kit: Kit;
beforeAll(async () => { kit = await openKit({ seedOffers: false }); }, 30_000);
afterAll(async () => {
  await kit?.close();
  kit?.database.close();
}, 30_000);

const title = "What would you like to see?";
const changed = "Which option fits best?";
const accent = "#13579B";
const styling = ".example { color: red; }";

async function fixture(name: string, editor: Editor, preset = false) {
  const q = await kit.quote(name, [{ headline: title, parts: [
    { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
    { type: "ButtonAnswerGroup", question_id: "q_pick", question_key: "pick", internal_field: "pick", answer_type: "enum",
      required: true, props: { label: "Choose", auto_advance: false },
      choices: ["Yes", "No"].map(v => ({ label: v, value: v, analytics_id: "pick_" + v.toLowerCase() })) },
    { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } },
  ] }]);
  await kit.send("PUT", `/funnels/${q.funnel}/frame`, { frame_config_json: {
    version: 1, template: "centered", section_slot: { continue_placement: "below_unit" },
    back: { style: "text", position: "in_card", label: "Back", history_fallback: false },
  } });
  let theme = "";
  if (editor === "theme" || editor === "styling" || preset) {
    theme = (await kit.send("POST", "/themes", {
      name, roles: { brand_primary: "#1B3A5C", accent: "#E85D26", page_bg: "#F5F7FA", card: "#FFFFFF",
        text: "#1A1F36", success: "#0E7C3A", error: "#D32F2F" },
      typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    }, { "X-Look-Version": "1" })).item.id;
    if (!preset) await kit.send("PUT", `/funnels/${q.funnel}/theme`, { theme_json: { theme_id: theme } });
  }
  kit.live(q);
  return { ...q, section: q.sections[0]!, theme, name };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

function framePanel() {
  const html = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: ["theme-frame"], served: true });
  const start = html.indexOf('<div data-insp-entry="theme-frame"');
  const end = html.indexOf('<section aria-labelledby="lg-insp-changes-title">');
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  return html.slice(start, end);
}

type Field = ReturnType<Page["locator"]>;
async function show(page: Page, field: Field, ...steps: string[]) {
  // A navigation tab can appear before the editor attaches its listeners.
  await expect.poll(async () => {
    if (await field.isVisible()) return true;
    for (const selector of steps) {
      const step = page.locator(selector).filter({ visible: true }).first();
      if (await step.isVisible()) await step.click({ timeout: 1500 });
      if (await field.isVisible()) return true;
    }
    return false;
  }, { timeout: 8000 }).toBe(true);
}

async function type(page: Page, field: Field, value: string) {
  await field.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(value, { delay: 15 });
  await page.keyboard.press("Tab");
}

// Studio registers the real Frame reader/writer but ordinarily only renders the Page frame
// controls in Templates and Themes. Mount that panel in this one response before Studio boots.
// No changes to its bindings, dirty tracking, Save, confirmation, requests or messages.
async function withFrame(page: Page, url: string) {
  const res = await kit.ask(url, { method: "GET" });
  expect(res.status).toBe(200);
  const html = await res.text();
  if (html.includes('data-insp-entry="theme-frame"')) return;
  const marker = '<section aria-labelledby="lg-insp-changes-title">';
  expect(html).toContain(marker);
  const body = html.replace(marker, () => framePanel() + marker);
  await page.route(u => u.pathname + u.search === url, route => route.fulfill({ contentType: "text/html", body }), { times: 1 });
}

async function sectionEditor(p: Page, q: Fixture, editor: Editor) {
  const fresh = editor === "new section", frame = editor === "section and frame";
  const url = base + "/sections/" + (fresh ? "new" : q.section + "/edit?quote_id=" + q.id + "&funnel=" + q.funnel);
  if (frame) await withFrame(p, url);
  await p.goto(url);
  const heading = p.locator("#lg-section-headline"), name = p.locator("#lg-section-name");
  const showTitle = () => show(p, heading, "[data-outline-current-section]", '[data-insp-entry="section-settings"] [data-insp-tab-btn="Content"]');
  await showTitle();
  if (fresh) {
    await name.fill(q.name);
    await studioControl(p.locator("#lg-section-activity")).select("quote_funnel");
    await studioControl(p.locator("#lg-section-vertical")).select("life");
  }
  if (!fresh) expect(await heading.inputValue()).toBe(title);
  await type(p, heading, changed);
  const brand = p.locator('[data-insp-control="theme-frame/background/style"] [data-insp-option="Brand"]');
  if (frame) {
    await p.evaluate(() => {
      const inspector = (globalThis as any).__LG_INSPECTOR__;
      inspector.populate("theme-frame", inspector.screens.record, { owner: "screen" });
    });
    await studioControl(p.locator('[data-insp-control="theme-frame/background/style"]')).pick("Brand");
    await expect.poll(() => brand.getAttribute("aria-pressed")).toBe("true");
  }
  const save = p.locator("#lg-section-save");
  return {
    save,
    status: p.locator("#lg-section-error, [data-insp-save-status]"),
    async press() {
      await save.click();
      if (!fresh) await p.locator("[data-insp-save-all]").click();
    },
    async draft() {
      if (frame) expect(await brand.getAttribute("aria-pressed")).toBe("true");
      if (fresh) {
        expect(await name.inputValue()).toBe(q.name);
        expect(await p.locator("#lg-section-activity").inputValue()).toBe("quote_funnel");
        expect(await p.locator("#lg-section-vertical").inputValue()).toBe("life");
      }
      await showTitle();
      expect(await heading.inputValue()).toBe(changed);
    },
    async stored(done: number) {
      if (fresh) {
        const rows = kit.database.prepare("SELECT headline_text, activity, vertical FROM leadgen_sections WHERE section_name = ?").all(q.name);
        expect(rows).toEqual(done ? [{ headline_text: changed, activity: "quote_funnel", vertical: "life" }] : []);
        return;
      }
      expect((await kit.send("GET", "/sections/" + q.section)).headline_text).toBe(done ? changed : title);
      if (frame) {
        const row = await kit.send("GET", "/funnels/" + q.funnel + "/frame");
        expect(row.frame_config.background?.style).toBe(done >= 2 ? "brand" : undefined);
      }
    },
  };
}

async function funnelEditor(p: Page, q: Fixture, settings: boolean) {
  await p.goto(base + "/quotes/" + q.id + "/edit?funnel=" + q.funnel);
  const name = p.locator('[data-insp-control="fn-board/name/name"] input');
  const label = p.locator('[data-frame-key="back.label"]');
  const dark = p.locator('[data-insp-control="theme-popups/pop-up-frame/backdrop-darkness"] input');
  const board = () => show(p, name, ...pressesTo("builder"), '[data-insp-tab-btn="Name"]');
  const layout = () => show(p, label, ...pressesTo("templates"), "[data-template-view=layout]", "[data-tplbox-pick=back]");
  const edited = "Changed " + q.name;
  if (settings) {
    await show(p, dark, ...pressesTo("templates"), "[data-template-view=settings]", "[data-insp-screen=theme-popups]");
    await type(p, dark, "40");
  } else {
    await board();
    await expect.poll(() => name.inputValue()).toBe(q.name);
    await type(p, name, edited);
    await layout();
    await expect.poll(() => label.inputValue()).toBe("Back");
    await type(p, label, "Go earlier");
  }
  const save = p.locator(settings ? "[data-insp-host-save]:visible" : "#lg-variant-save").first();
  return {
    save,
    status: p.locator(settings ? "[data-insp-host-status]" : "#lg-quote-error, #lg-quote-ok"),
    async press(retry: boolean) {
      if (settings && !retry) await save.dblclick();
      else await save.click();
    },
    async draft() {
      if (settings) {
        expect(await dark.inputValue()).toBe("40");
      } else {
        await layout();
        expect(await label.inputValue()).toBe("Go earlier");
        await board();
        expect(await name.inputValue()).toBe(edited);
        await layout();
      }
    },
    async stored(done: number) {
      if (settings) {
        const row = await kit.send("GET", "/funnels/" + q.funnel + "/theme");
        expect(row.theme?.dyn?.popups?.backdrop).toBe(done ? 40 : undefined);
      } else {
        const row = kit.database.prepare("SELECT quote_name FROM leadgen_quotes WHERE public_id = ?").get(q.id);
        expect(row.quote_name).toBe(done ? edited : q.name);
        const { frame_config } = await kit.send("GET", "/funnels/" + q.funnel + "/frame");
        expect(frame_config.back.label).toBe(done >= 2 ? "Go earlier" : "Back");
      }
    },
  };
}

async function themeEditor(p: Page, q: Fixture, css: boolean) {
  await p.goto(base + "/themes?theme=" + q.theme + "&funnel=" + q.funnel);
  const field = p.locator(css ? "[data-lg-custom-styling-text]" :
    '[data-insp-control="theme-colours/main/more-colours-8/accent"] [data-colour-code]').first();
  const save = p.locator(css ? "[data-lg-custom-styling-save]" : "[data-insp-host-save]:visible").first();
  if (css) {
    await show(p, field, "[data-insp-screen=part-defaults]", '[data-insp-tab-btn="Answers"]', "[data-lg-custom-styling] summary");
    await expect.poll(() => save.isEnabled(), { timeout: 5000 }).toBe(true);
    await field.fill(styling);
  } else {
    await show(p, field, "[data-insp-screen=theme-colours]", '[data-insp-tab-btn="Main"]', 'summary:has-text("More colours")');
    await expect.poll(async () => (await field.inputValue()).toUpperCase(), { timeout: 5000 }).toBe("#E85D26");
    await type(p, field, accent);
  }
  return {
    save,
    status: p.locator(css ? "[data-lg-custom-styling-status]" : "[data-insp-host-status]"),
    async press() {
      if (css) return save.click();
      // At 390 the tab row covers Theme Save for the mouse. Use the keyboard at both widths.
      await expect.poll(() => save.isEnabled()).toBe(true);
      await save.focus();
      await p.keyboard.press("Enter");
    },
    async draft() {
      const value = await field.inputValue();
      expect(css ? value : value.toUpperCase()).toBe(css ? styling : accent);
    },
    async stored(done: number) {
      const { item } = await kit.send("GET", "/themes/" + q.theme);
      if (css) expect(item.looks?.custom_styling ?? "").toBe(done >= 2 ? styling : "");
      else expect(item.roles.accent.toUpperCase()).toBe(done >= 2 ? accent : "#E85D26");
    },
  };
}

async function edit(p: Page, q: Fixture, editor: Editor) {
  switch (editor) {
    case "styling": case "theme": return themeEditor(p, q, editor === "styling");
    case "settings": case "board and layout": return funnelEditor(p, q, editor === "settings");
    default: return sectionEditor(p, q, editor);
  }
}
type Step = "section" | "check section" | "check creation" | "create" | "name" | "frame" | "settings" | "read theme" | "theme" | "plan";
function steps(editor: Editor): Step[] {
  switch (editor) {
    case "section": return ["section"];
    case "new section": return ["create"];
    case "section and frame": return ["section", "frame"];
    case "board and layout": return ["name", "frame"];
    case "settings": return ["settings"];
    case "theme": return ["read theme", "theme"];
    case "styling": return ["plan", "theme"];
  }
}

function identify(r: Request, q: Fixture): Step | undefined {
  const path = new URL(r.url()).pathname.slice(API.length);
  const method = r.method();
  if (path === "/sections/" + q.section && method === "PATCH") return "section";
  if (path === "/sections" && method === "POST") return "create";
  if (path.endsWith("/header") && method === "PATCH" && r.postDataJSON()?.changes?.quote_name) return "name";
  if (path === "/funnels/" + q.funnel + "/frame" && method === "PUT") return "frame";
  if (path === "/funnels/" + q.funnel + "/theme" && method === "PUT") return "settings";
  if (path === "/themes/" + q.theme && method === "GET") return "read theme";
  if (path === "/themes/" + q.theme && method === "PATCH") return "theme";
  if (path === "/looks/plan" && method === "POST" && r.postDataJSON()?.customStyling === styling) return "plan";
}

// Only the interrupted request reaches the loopback server. A fulfilled route would end the body.
async function withEditor(width: number, halfBody: boolean, test: (p: Page) => Promise<void>) {
  const server = halfBody ? createServer((req, res) => {
    req.resume();
    const body = Buffer.from('{"value":42}');
    res.writeHead(200, {
      "Content-Type": "application/json", "Content-Length": body.length,
      "X-Content-Type-Options": "nosniff", "X-T27-Partial": "1",
    });
    res.write(body.subarray(0, body.length / 2));
  }) : undefined;
  try {
    let origin = EDITOR;
    if (server) {
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing loopback port");
      origin = "http://127.0.0.1:" + address.port;
    }
    const page = await kit.open(width, 900, origin);
    try { await test(page); }
    finally { await page.context().close(); }
  } finally {
    server?.close();
    server?.closeAllConnections();
  }
}

// Leave the intercepted route pending until the browser cancels or the context closes.
// For row 2 send it through the real router and withhold only the response.
async function intercept(p: Page, q: Fixture, c: Case, slowReply: boolean) {
  const sequence = steps(c.editor);
  const target = sequence[(c.write ?? 1) - 1]!;
  const first: Step[] = [], retry: Step[] = [];
  // Compare the actual submission, including its revision guard, across the two presses.
  const attempts: { url: string; method: string; body: string | null; match?: string }[] = [];
  let creationId: string | undefined;
  const run = { first, retry, attempts, again: false, heldAt: 0, headAt: 0, repliedAt: 0, errors: [] as string[] };
  // A successful Save reloads Studio. Its opening GET cannot prove the retry.
  let reloading = false;
  if (c.stored) p.on("request", r => {
    if (run.again && r.isNavigationRequest() && r.frame() === p.mainFrame()) reloading = true;
  });
  if (c.row === 10) p.on("response", res => {
    if (res.status() === 200 && res.headers()["x-t27-partial"] === "1" && identify(res.request(), q) === target) {
      run.headAt = Date.now();
    }
  });
  await p.route(new URL(p.url()).origin + API + "/**", async route => {
    const r = route.request(), url = new URL(r.url());
    // T366.1: after a stored PATCH lost its reply, the second press must
    // confirm the same section by reading it, without sending another write.
    if (c.stored && run.again && !reloading && r.method() === "GET" && url.pathname === API + "/sections/" + q.section &&
        url.searchParams.get("look_view") === "1") {
      retry.push("check section");
      attempts.push({ url: r.url(), method: r.method(), body: r.postData(), match: r.headers()["if-match"] });
      return route.fallback();
    }
    // Before retrying a POST the editor checks whether that exact id already exists.
    if (creationId && r.method() === "GET" && url.pathname === API + "/sections/" + creationId &&
        url.searchParams.get("look_view") === "1" && !retry.includes("create")) {
      (run.again ? retry : first).push("check creation");
      return route.fallback();
    }
    const step = identify(r, q);
    if (!step || (!sequence.includes(step) && r.method() === "GET")) return route.fallback();
    if (step === "create") creationId ??= r.postDataJSON().public_id;
    if (step === target) attempts.push({ url: r.url(), method: r.method(), body: r.postData(), match: r.headers()["if-match"] });
    (run.again ? retry : first).push(step);
    const hold = !run.again && step === target;
    if (hold) {
      run.heldAt ||= Date.now();
      if (c.row === 10) return route.continue();
      if (!slowReply && !c.stored) return;
    }
    const result = await kit.ask(url.pathname + url.search, { method: r.method(), headers: r.headers(), body: r.postData() });
    const body = Buffer.from(await result.arrayBuffer());
    if (!result.ok) {
      run.errors.push(step + " " + result.status + " " + body.toString().slice(0, 250));
    }
    if (hold) {
      if (!slowReply) return;
      await new Promise(resolve => setTimeout(resolve, Math.max(0, run.heldAt + 12_000 - Date.now())));
      run.repliedAt = Date.now();
    }
    await route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body }).catch(() => {});
  });
  return run;
}

// Save can briefly say "Saved." before a second request or before reloading.
// Keep what each visible status line said across the section's navigation.
async function watch(status: Field) {
  await status.evaluateAll(nodes => {
    const w = (globalThis as any);
    const messages: { text: string; at: number }[] = [];
    const last = new Map<unknown, string>();
    const observer = new w.MutationObserver(() => {
      const at = Date.now();
      for (const node of nodes) {
        const text = node.getClientRects().length ? node.textContent.trim() : "";
        if (last.get(node) === text) continue;
        last.set(node, text);
        if (text) {
          messages.push({ text, at });
          w.sessionStorage.setItem("t27", JSON.stringify(messages));
        }
      }
    });
    for (const node of nodes) observer.observe(node, { attributes: true, childList: true, characterData: true, subtree: true });
  });
}
const history = (p: Page): Promise<{ text: string; at: number }[]> =>
  p.evaluate(() => JSON.parse((globalThis as any).sessionStorage.getItem("t27") ?? "[]"));

async function leavingAsks(p: Page) {
  p.removeAllListeners("dialog");
  const before = p.url();
  const asked: string[] = [];
  p.once("dialog", d => { asked.push(d.type()); void d.dismiss().catch(() => {}); });
  await p.goto(base + "/sections", { waitUntil: "commit", timeout: 4000 }).catch(() => {});
  expect(asked).toEqual(["beforeunload"]);
  expect(p.url()).toBe(before);
  p.on("dialog", d => { void d.accept().catch(() => {}); });
}

async function exercise(p: Page, c: Case, slowReply: boolean, name: string) {
  const q = await fixture(name, c.editor);
  const ui = await edit(p, q, c.editor);
  const sequence = steps(c.editor);
  const index = c.write ?? 1;
  await ui.stored(0);
  await watch(ui.status);
  const run = await intercept(p, q, c, slowReply);
  await ui.press(false);
  await expect.poll(() => run.heldAt, { timeout: 6000, message: "Expected " + sequence[index - 1] + " request" }).toBeGreaterThan(0);
  if (c.row === 10) await expect.poll(() => run.headAt, { timeout: 2000, message: "Expected HTTP 200 before the body stalls" }).toBeGreaterThan(0);
  const deadline = run.heldAt + (c.row === 5 ? 35_000 : 20_000);
  const remaining = () => Math.max(1, deadline - Date.now());
  const visible = ui.status.filter({ visible: true });
  const success = visible.filter({ hasText: saved }).first();
  if (slowReply) {
    await success.waitFor({ timeout: remaining() });
    expect(run.repliedAt).toBeGreaterThan(0);
    expect(run.first).toEqual(sequence);
    const messages = await history(p);
    expect(messages.filter(m => noAnswer.test(m.text) || (claimedSaved.test(m.text) && m.at < run.repliedAt))).toEqual([]);
    expect(await visible.filter({ hasText: noAnswer }).count()).toBe(0);
  } else {
    const warning = visible.filter({ hasText: noAnswer });
    await warning.first().waitFor({ timeout: remaining() });
    if (c.row === 5) {
      // The second press can wait in the editor's queue. Its timeout must end as well.
      await p.evaluate(() => {
        const w = globalThis as any;
        w.__LG_INSPECTOR__.saving().then(() => { w.t27Idle = true; });
      });
      await p.waitForFunction(() => (globalThis as any).t27Idle, undefined, { timeout: remaining() });
      await warning.first().waitFor({ timeout: remaining() });
      // Both presses may be coalesced. Every request they actually made was held.
      expect([["settings"], ["settings", "settings"]]).toContainEqual(run.first);
    } else expect(run.first).toEqual(sequence.slice(0, index));
    expect(await warning.count()).toBe(1);
    const sentence = await warning.first().innerText();
    expect(sentence).toBe(timeoutText(c));
    if (c.row === 7) expect((await visible.allInnerTexts()).join(" ")).not.toMatch(/Saving(?:…|\.\.\.)/i);
    if (c.editor === "theme") await expect.poll(() => ui.save.isEnabled(), { timeout: remaining() }).toBe(true);
    else await ui.save.click({ trial: true, timeout: remaining() });
    expect(Date.now()).toBeLessThanOrEqual(deadline);
    const messages = await history(p);
    const notices = messages.filter(m => noAnswer.test(m.text));
    expect(notices.map(m => m.text)).toEqual([timeoutText(c)]);
    const [notice] = notices;
    expect(notice?.at, JSON.stringify(messages)).toBeGreaterThanOrEqual(run.heldAt + 14_800);
    expect(notice?.at, JSON.stringify(messages)).toBeLessThanOrEqual((run.headAt || run.heldAt) + 15_250);
    expect(await success.isVisible()).toBe(false);
    expect(run.errors).toEqual([]);
    await ui.stored(c.stored ? 1 : index - 1);
    await leavingAsks(p);
    await ui.draft();
    expect((await history(p)).filter(m => claimedSaved.test(m.text))).toEqual([]);
    run.again = true;
    await ui.press(true);
    await success.waitFor();
    // Reads and plans restart on each press. Already confirmed writes stay put.
    const expected = c.stored ? ["check section"]
      : c.editor === "new section" ? ["check creation", "create"]
      : c.editor === "theme" || c.editor === "styling" ? sequence : sequence.slice(index - 1);
    expect(run.retry).toEqual(expected);
    if (c.editor === "section" || c.editor === "section and frame" || c.editor === "new section") {
      expect(run.attempts).toHaveLength(2);
      const first = run.attempts[0]!;
      const view = first.url + "?look_view=1";
      if (c.stored) {
        expect(first.match).toBeTruthy();
        expect(JSON.parse(first.body!).headline_text).toBe(changed);
      }
      // T147 still replays the original bytes and revision if the first write never arrived.
      expect(run.attempts[1]).toEqual(c.stored ? { url: view, method: "GET", body: null, match: undefined }
        : c.editor === "section" ? { ...first, url: view } : first);
    }
    if (c.stored) await ui.draft();
    if (c.editor === "new section") expect(new URL(p.url()).pathname).toBe(base + "/sections/" + JSON.parse(run.attempts[0]!.body!).public_id + "/edit");
  }
  expect(run.errors).toEqual([]);
  await ui.stored(2);
}

async function themeAfterAutosave(p: Page, width: number) {
  const q = await fixture("Example autosave " + width, "settings");
  const ui = await funnelEditor(p, q, true);
  const spacing = p.locator('#lg-theme-rail select[data-theme-key="scales.spacing"]');
  await show(p, spacing, ...pressesTo("themes"), '.lg-fold > summary:text-is("Scales")');
  await p.evaluate(() => {
    const w = globalThis as any;
    w.document.addEventListener("lg:theme-autosaved", () => { w.t27Autosaved = true; }, { once: true });
  });
  await spacing.selectOption("roomy");
  await p.waitForFunction(() => (globalThis as any).t27Autosaved);
  await show(p, ui.save, ...pressesTo("templates"), "[data-template-view=settings]");
  await ui.draft();
  await watch(ui.status);

  // Hold the replacement provider's read, before the separate versioned assignment check.
  let heldAt = 0, retry = false;
  await p.route(EDITOR + API + "/funnels/" + q.funnel + "/theme", route => {
    const r = route.request();
    if (retry || r.method() !== "GET" || r.headers()["x-look-version"]) return route.fallback();
    heldAt ||= Date.now();
  });
  const deadline = Date.now() + 20_000;
  const remaining = () => Math.max(1, deadline - Date.now());
  await ui.save.click();
  await expect.poll(() => heldAt, { timeout: 6000 }).toBeGreaterThan(0);
  const visible = ui.status.filter({ visible: true });
  const warning = visible.filter({ hasText: SAVE_TIMEOUT });
  await warning.first().waitFor({ timeout: remaining() });
  expect(await warning.allInnerTexts()).toEqual(["Could not save: " + SAVE_TIMEOUT]);
  await ui.save.click({ trial: true, timeout: remaining() });
  expect(Date.now()).toBeLessThanOrEqual(deadline);
  expect(await visible.filter({ hasText: claimedSaved }).count()).toBe(0);
  const messages = await history(p);
  const notices = messages.filter(m => noAnswer.test(m.text));
  expect(notices.map(m => m.text)).toEqual(["Could not save: " + SAVE_TIMEOUT]);
  expect(notices[0]!.at).toBeGreaterThanOrEqual(heldAt + 14_800);
  expect(notices[0]!.at).toBeLessThanOrEqual(heldAt + 15_250);
  expect(messages.filter(m => claimedSaved.test(m.text))).toEqual([]);
  await leavingAsks(p);
  await ui.draft();
  await ui.stored(0);

  retry = true;
  await ui.save.click();
  await visible.filter({ hasText: saved }).first().waitFor();
  await ui.stored(1);
}

async function pendingPreset(p: Page, width: number) {
  const q = await fixture("Example preset " + width, "board and layout", true);
  // The layout write waits for the preset's frame revision. A name change alone misses that wait.
  const ui = await funnelEditor(p, q, false);
  await ui.stored(0);
  const picker = p.locator("#lg-theme-preset-select");
  await show(p, picker, ...pressesTo("themes"), '.lg-fold > summary:text-is("Theme presets")');
  await picker.selectOption(q.theme);
  let held = false;
  await p.route(EDITOR + API + "/funnels/" + q.funnel + "/theme", route => {
    const r = route.request();
    if (r.method() !== "PUT" || r.postDataJSON()?.theme_json?.theme_id !== q.theme) return route.fallback();
    held = true;
  });
  await p.locator("#lg-theme-preset-apply").click();
  await expect.poll(() => held, { timeout: 5000, message: "Expected the preset PUT" }).toBe(true);

  const deadline = Date.now() + 20_000;
  await ui.press(false);
  const visible = ui.status.filter({ visible: true });
  const success = visible.filter({ hasText: saved });
  const warning = visible.filter({ hasText: noAnswer });
  await expect.poll(async () => await ui.save.isEnabled() && await success.or(warning).first().isVisible(),
    { timeout: Math.max(1, deadline - Date.now()), message: "Funnel Save must finish while the preset PUT has no answer" }).toBe(true);
  expect(Date.now()).toBeLessThanOrEqual(deadline);
  if (await success.first().isVisible()) await ui.stored(2);
}

for (const width of WIDTHS) {
  describe("T27 at " + width, () => {
    for (const [slowReply, rows] of [[false, failures], [true, slow], [false, partial]] as const) {
      for (const c of rows) {
        const step = steps(c.editor)[(c.write ?? 1) - 1];
        const label = (slowReply ? "9 slow " : "") + c.row + " " + c.editor + " waiting for " + step + (c.row === 10 ? " body" : "");
        it(label, () => withEditor(width, c.row === 10, page => exercise(page, c, slowReply, "Example " + width + " " + label)), 70_000);
      }
    }
    it("Settings Save times out reading the theme after rail autosave and retries", () => withEditor(width, false, p => themeAfterAutosave(p, width)), 45_000);
    it("Funnel Save ends while Apply preset has no answer", () => withEditor(width, false, p => pendingPreset(p, width)), 45_000);
  });
}
