import { describe, it, afterAll } from "vitest";
import { chromium, type Page, type Locator } from "playwright";
import { readFileSync } from "node:fs";
import { openKit, VISITOR, WIDTHS, type Obj } from "./helpers/t02-nothing-lost";
import { drawPlace, setup, teardown } from "./helpers/dyn-look-check7-pages";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { declareElements, partLookSheet } from "../src/public/leadgen/look";

const rows: Obj[] = JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
const row = (id: number) => rows.find(s => s.id === id)!;
const screen = (p: Page, id: number) => p.locator('[data-lg-section-id="' + row(id).public_id + '"]');
const advance = (s: Locator) => s.locator("[data-lg-continue]:visible").first().click();

// T08's activation and visitor route over the T02 kit's committed Walk snapshot.
// Move the start of variant B only. Keep the actual question definitions, calculations,
// flow screens (including 18's show_when), bundles and session handling.
async function visit(width: number, first: number, run: (p: Page) => Promise<void>) {
  const kit = await openKit({ usVisitor: true });
  try {
    const db = kit.database;
    const q = db.prepare("SELECT public_id FROM leadgen_quotes WHERE id=16").get();
    kit.live({ id: q.public_id });
    db.exec(`UPDATE leadgen_site_quotes SET slug='walk' WHERE site_id='sample';
      UPDATE leadgen_quotes SET status='active' WHERE id=16;
      UPDATE leadgen_funnel_variants SET traffic_allocation_bp=CASE WHEN id=44 THEN 10000 ELSE 0 END WHERE funnel_id=41;
      UPDATE leadgen_funnel_pages SET position=position+100 WHERE variant_id=44 AND position<${first - 1};
      UPDATE leadgen_funnel_variant_sections SET position=position+100 WHERE variant_id=44 AND position<${first - 1};`);
    const p = await kit.open(width, width === 390 ? 844 : 950);
    const response = await p.goto(VISITOR + "/lg/walk");
    if (!response?.ok()) throw Error("GET /lg/walk saw " + response?.status() + ", expected active snapshot");
    await run(p);
  } finally { await kit.close(); }
}

describe("piece 13", () => {
  for (const width of WIDTHS) {
    it(`T477.1-6 P10:R5-33 Walk recalculates BMI and goal before blur on every digit ${width}`, async () => {
      await visit(width, 13, async p => {
        const height = screen(p, 71);
        await height.getByText(/^cm$/i).first().click();
        await height.locator("input:visible").first().fill("200");
        await advance(height);
        const errors: string[] = [];
        for (const [id, digits] of [[76,"120"], [75,"105"]] as const) {
          const s = screen(p,id);
          const input = s.locator("input:visible").first();
          await input.fill("");
          let current = "";
          for (const digit of digits) {
            await input.press(digit);
            current += digit;
            const expected = id === 76 ? (Number(current) / 4).toFixed(1) : String(120 - Number(current));
            const text = (await s.locator(".lg-card-panel:visible").allInnerTexts()).join(" ").replace(/\s+/g," ");
            const match = id === 76 ? /BMI\s+([\d.]+)/i.exec(text) : /That.s\s+([\d.]+)/i.exec(text);
            if (!await input.evaluate(el => el.ownerDocument.activeElement === el) ||
                !match || Number(match[1]) !== Number(expected))
              errors.push(`typed ${current} in ${row(id).section_name}, saw "${text.slice(0,85)}", expected ${expected} while focused`);
          }
          if (id === 76) await advance(s);
        }
        if (errors.length) throw Error(errors.join(" | "));
      });
    }, 90_000);

    for (const answer of ["Yes with date", "Yes without date", "No specific date"]) {
      it(`T477.1-7 P10:R7-133 Walk 17 ${answer} ${width}`, async () => {
        await visit(width, 17, async p => {
          const s = screen(p,79);
          const yes = answer.startsWith("Yes");
          await s.getByText(yes ? "Yes, I have a date in mind" : "No specific date", { exact: true }).click();
          const date = s.locator('input[type="date"]');
          if (answer === "Yes with date")
            await date.fill(new Date(Date.now() + 90 * 86400000).toISOString().slice(0,10));
          const next = s.locator("[data-lg-continue]:visible").first();
          if (await next.isEnabled()) await next.click();
          const wanted = yes && answer === "Yes with date" ? 107 : 73;
          if (answer === "Yes without date" && await s.isVisible()) {
            if (await screen(p,107).isVisible()) throw Error("empty date showed 18, expected 17 held or 19");
            return;
          }
          const seen = await p.locator("[data-lg-section]:visible").evaluateAll(nodes =>
            nodes.map(n => n.getAttribute("data-lg-section-id")));
          if (!(await screen(p,wanted).isVisible()) || await screen(p,wanted === 73 ? 107 : 73).isVisible())
            throw Error(`pressed ${answer} and Continue, saw ${seen}, expected only ${row(wanted).section_name}`);
        });
      }, 90_000);
    }
  }
});

// N4's real part stylesheet and renderer, measured against an untouched twin in
// the same Check 7 visitor document. One load per width for both roles.
const design = getFunnelDesign();
function component(id: number, chip: boolean) {
  const nodes: Obj[] = JSON.parse(row(id).content_json).components;
  for (const n of nodes) {
    if (chip ? n.props?.role === "category_label" : n.type === "CardPanel") return n;
    nodes.push(...(n.children ?? []));
  }
  throw Error("Walk " + id + " missing " + (chip ? "category label" : "panel"));
}
afterAll(teardown);
describe("piece 14", () => {
  for (const width of WIDTHS) {
    let opened: Promise<Page> | undefined;
    const page = () => opened ??= (async () => {
      const h = await setup();
      const html = await drawPlace(h, "page", h.record, "info_card");
      const browser = await chromium.launch();
      const p = await browser.newPage({ viewport: { width, height: 900 } });
      await p.route("**/*", route => route.fulfill({ status: 404, body: "" }));
      await p.setContent(html);
      return p;
    })();
    afterAll(async () => { await (await opened?.catch(() => undefined))?.context().browser()?.close(); });
    for (const chip of [true,false]) {
      const key = chip ? "1 P10:HO-160" : "2 P10:HO-153";
      it(`T477.1-${key} Walk ${chip ? "six kicker gaps" : "sixteen panel bounds"} ${width}`, async () => {
        const p = await page();
        const role = chip ? "chip" : "info_card";
        const selector = chip ? ".lg-category" : ".lg-card-panel";
        const elements = declareElements(chip ? "part-text" : "part-card");
        if (!elements.some(e => e.role === role && e.selector === selector))
          throw Error(`read ${role} selectors ${JSON.stringify(elements)}, expected ${selector}`);
        const ids = chip ? [85,84,87,101,108,109] : [82,86,88,92,94,98,99,105,107,110,111,112,114,115,116,76];
        const errors: string[] = [];
        for (const id of ids) {
          const node = component(id, chip);
          const original = { ...node, conditional: undefined, look: undefined };
          const twin = { ...original, question_id: "untouched" };
          const boxes = [];
          for (const value of chip ? [8,32] : [96,144]) {
            const look = chip ? { "place.above": value + "px" } : { "size.height": value + "px", "box.fill.colour": "#E3FAEF" };
            const target = { ...original, look: { [role]: look } };
            const sheet = partLookSheet("", [target,twin] as never, design.breakpoints);
            const html = [target,twin].map(n => renderComponent(n as never,design)).join("");
            const seen = await p.evaluate(({ html, sheet, selector }) => {
              const doc = (globalThis as any).document;
              doc.getElementById("t477")?.remove();
              const host = doc.querySelector("[data-lg-section]:not([hidden])") ?? doc.body;
              const root = host.appendChild(doc.createElement("div"));
              root.id = "t477";
              root.innerHTML = "<style>" + sheet + "</style><div style='height:10px'></div>" + html;
              const [a,b] = root.querySelectorAll(selector);
              if (!a || !b) return null;
              const r = a.getBoundingClientRect(), t = b.getBoundingClientRect();
              const bg = (el: any) => (globalThis as any).getComputedStyle(el).backgroundColor;
              return { gap: r.top - root.children[1].getBoundingClientRect().bottom, h:r.height, w:r.width,
                other:[t.width,t.height,bg(b)].join(), colour:bg(a), twin:bg(b) };
            }, { html, sheet, selector });
            boxes.push(seen);
            if (!seen || !seen.w || !seen.h || (chip ? Math.abs(seen.gap - value) > .5 :
              Math.abs(seen.h - value) > .5 || seen.colour !== "rgb(227, 250, 239)" || seen.colour === seen.twin))
              errors.push(`${row(id).section_name} saw ${JSON.stringify(seen)} expected ${role} ${value}px on first only`);
          }
          if (boxes[0]?.other !== boxes[1]?.other) errors.push(`Walk ${id} second changed ${boxes[0]?.other} to ${boxes[1]?.other}, expected unchanged`);
        }
        if (errors.length) throw Error(errors.join(" | "));
      }, 90_000);
    }
  }
});

// Same Check 7 page on two independent clocks. Compare the rendered bounds,
// including the number, at equal elapsed times and identical progress positions.
describe("piece 16", () => {
  for (const width of WIDTHS) it(`T477.1-9 P10:HO-177 timer loader and progress at matched times ${width}`, async () => {
    const h = await setup();
    const browser = await chromium.launch();
    try {
      const errors: string[] = [];
      for (const [role, selector] of [["timer","[data-lg-timer-fill]"],["loader","[data-lg-dyn-count]"],
        ["progress_fill","[data-lg-progress-fill]"]] as const) {
        const html = await drawPlace(h,"page",h.record,role);
        const samples = [];
        for (let take = 0; take < 2; take++) {
          const p = await browser.newPage({ viewport: { width, height: 900 } });
          try {
            await p.route("**/*", r => r.fulfill({status:404,body:""}));
            await p.clock.install({time: new Date("2026-01-01T00:00:00Z")});
            await p.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
            await p.setContent(html);
            const found = await p.evaluate(selector => {
              const doc = (globalThis as any).document;
              const el = doc.querySelector(selector);
              if (!el) return false;
              const parent = el.closest("[data-lg-section]");
              if (parent) parent.hidden = false;
              return true;
            }, selector);
            if (!found) { errors.push(role + " missing " + selector); break; }
            const trace = [];
            for (const dt of [250,750,1000]) {
              await p.clock.runFor(dt);
              const sample = await p.locator(selector).first().evaluate(el => {
                const r = el.getBoundingClientRect();
                return [r.x,r.y,r.width,r.height,el.textContent,el.closest("[aria-valuenow]")?.getAttribute("aria-valuenow")];
              });
              if (!sample[3] || (role === "loader" && !String(sample[4]).includes("%"))) errors.push(role + " missing visible bounds " + sample);
              trace.push(sample);
            }
            samples.push(trace);
          } finally { await p.close(); }
        }
        if (JSON.stringify(samples[0]) !== JSON.stringify(samples[1]))
          errors.push(role + " expected identical timed bounds, got " + JSON.stringify(samples));
      }
      if (errors.length) throw Error(errors.join(" | "));
    } finally { await browser.close(); }
  }, 90_000);
});
