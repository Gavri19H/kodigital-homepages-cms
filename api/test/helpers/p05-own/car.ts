// The Look of the Car question: a press changes the kind of the question.
import type { Page } from "playwright";
import { vehicleLogoFilename } from "../../../src/leadgen/vehicles/format";
import { resetVehicleStoreMemo } from "../../../src/leadgen/vehicles/store";
import type { MapRow } from "../../../src/public/leadgen/look/map/index";
import { PLACES } from "../dyn-look-check7-pages";
import { WIDTHS, filled, find, nodes, parse, pixelsApart, plainPart, rootOf, type Obj, type OwnFamily, type OwnKit, type OwnSaveResult, type Shot, type Stored } from "../dyn-look-p05-asold";

const VEHICLE = { choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [1, 2] };
/** The Car question's Look (S0-0067): a press makes the question the kind that draws it. Each look is pressed on a make question whose list
 *  has logos and which stores an older look, saved and loaded again. It is drawn in every place as the same question written by hand in
 *  that kind; the four pages differ from each other and offer the same answers; the older look drew nothing of its own. */
async function carSave({ w, cam, openControl, setValue }: OwnKit, row: MapRow): Promise<OwnSaveResult[]> {
  const full = structuredClone(w.read(row.entry)), content = parse(full.section.content_json), at = find(content.components, row.entry)!;
  const qid = String(at.list[at.index]!.question_id), db = w.h.db, out: OwnSaveResult[] = [], roots = [rootOf(qid)];
  const columns = db.prepare("PRAGMA table_info(media)").all() as unknown as { name: string; type: string; notnull: number; dflt_value: unknown }[];
  for (const slug of ["make-a", "make-b"]) {
    const media: Obj = { filename: vehicleLogoFilename(slug), storage_key: `vehicles/${slug}.png` };
    for (const c of columns) if (c.notnull && c.dflt_value === null && !(c.name in media)) media[c.name] = /INT|REAL/i.test(c.type) ? 1000 + slug.charCodeAt(5) : `logo-${slug}`;
    db.prepare(`INSERT INTO media (${Object.keys(media).join(", ")}) VALUES (${Object.keys(media).map(() => "?").join(", ")})`).run(...Object.values(media) as string[]);
  }
  resetVehicleStoreMemo();
  const car = (type: string, look?: string): Obj => ({ ...plainPart(row.entry, at.list[at.index]!), question_id: qid, type, props: { ...structuredClone(VEHICLE), label: "What make is your car?", ...look && { dyn: { choice_look: { car_look: look } } } } });
  const withNode = (n: Obj): Stored => { at.list[at.index] = n; return { ...full, section: { ...full.section, content_json: JSON.stringify(content) } }; };
  const partOf = (s: Stored) => JSON.stringify(filled(parse(s.section.content_json).components));
  const CASES = [["Logo tiles", "ButtonAnswerGroup", "dropdown", car("ImageCardAnswerGrid")], ["Buttons", "ImageCardAnswerGrid", "logo_tiles", car("ButtonAnswerGroup")],
    ["Dropdown", "ButtonAnswerGroup", "buttons", car("DropdownQuestion")], ["List with circles", "ButtonAnswerGroup", "logo_tiles", car("ButtonAnswerGroup", "list_circles")]] as const;
  const pages: Record<number, { option: string; shot: Shot; answers: string }[]> = {}, left: Page[] = [];
  const shoot = async (html: string, width: number, away: boolean) => { const page = await cam.open(html, width as never, away); left.push(page);
    await page.evaluate("document.activeElement && document.activeElement !== document.body && document.activeElement.blur()");
    await page.waitForTimeout(400);
    return cam.read(page, roots); };
  const apart = async (a: Shot, b: Shot) => JSON.stringify([a.seen[0]!.css, a.seen[0]!.motion]) !== JSON.stringify([b.seen[0]!.css, b.seen[0]!.motion]) || await pixelsApart(a, b, 0) > 0;
  const answers = (s: Shot) => s.page.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(rootOf(qid))}); return JSON.stringify([...new Set([...e.querySelectorAll("button[data-lg-choice]")].map(b => b.value || b.getAttribute("data-lg-value") || b.getAttribute("data-lg-choice")).concat([...e.querySelectorAll("option")].map(o => o.value)))].filter(v => /^[0-9]+$/.test(v)).sort()); })()`) as Promise<string>;
  try {
    for (const [option, from, older, kind] of CASES) {
      const r: OwnSaveResult = { control: row.control, option, faults: [], effect: [], apart: [] };
      out.push(r);
      try {
        await w.stored(row.entry, structuredClone(withNode(car(from, older))), async () => {
          const before = structuredClone(w.read(row.entry)), page = await openControl(row, before, qid), shows = await setValue(page, row, { option, writes: [] } as never);
          if (!shows) { r.faults.push("the editor says it is picked already"); return; }
          const button = page.locator("#lg-section-save").first(), loaded = page.waitForEvent("load");
          loaded.catch(() => {});
          const [reply] = await Promise.all([page.waitForResponse(x => /PATCH|PUT/.test(x.request().method())), button.click()]);
          if (reply.status() !== 200) { r.faults.push(`Save answered ${reply.status()}: ${(await reply.text().catch(() => "")).slice(0, 300)}`); return; }
          await Promise.any([loaded, page.locator("[data-studio-save-problems]:visible > *").first().waitFor()]);
          const after = w.read(row.entry), want = withNode(kind);
          if (partOf(after) !== partOf(want)) r.faults.push(`stored ${JSON.stringify(nodes(parse(after.section.content_json).components).find(n => String(n.question_id) === qid))}, not ${JSON.stringify(kind)}`);
          await openControl(row, after, qid);
          const wrong = await shows();
          if (wrong) r.faults.push(`after a reload ${wrong}`);
          const docs = await w.draw(row.entry, after), byHand = await w.draw(row.entry, want), was = await w.draw(row.entry, before), plain = await w.draw(row.entry, withNode(car(from)));
          // The whole page is the same text, so a visitor's answer is sent the way that kind sends it.
          if (docs.page !== byHand.page) r.faults.push("the page is not letter for letter the page of that kind");
          for (const width of WIDTHS) {
            for (const place of PLACES) {
              const [now, same] = [await shoot(docs[place], width, false), await shoot(byHand[place], width, false)];
              if (!now.seen[0]!.shown) { r.faults.push(`not shown on ${place} ${width}`); continue; }
              if (await apart(now, same)) r.faults.push(`${place} ${width} is not drawn as the question of that kind`);
              if (place === "page") (pages[width] ??= []).push({ option, shot: now, answers: await answers(now) });
            }
            const [old, none] = [await shoot(was.page, width, false), await shoot(plain.page, width, false)];
            if (await apart(old, none)) r.faults.push(`the older stored ${older} is drawn differently at ${width}`);
            if (await apart(pages[width]!.at(-1)!.shot, old)) r.effect.push(`page ${width}`);
          }
        });
      } catch (e) { r.faults.push(`not driven: ${(e as Error).message.split("\n")[0]!.slice(0, 200)}`); }
    }
    for (const [width, all] of Object.entries(pages)) for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) {
      const r = out.find(x => x.option === b.option)!;
      if (!await apart(a.shot, b.shot)) r.faults.push(`${a.option} and ${b.option} are the same picture at ${width}`);
      if (a.answers !== b.answers || a.answers === "[]") r.faults.push(`${a.option} offers ${a.answers}, ${b.option} ${b.answers} at ${width}`);
    }
  } finally {
    db.prepare("DELETE FROM media WHERE filename LIKE 'vehicle-logo-make-%'").run();
    resetVehicleStoreMemo();
    await Promise.all(left.map(p => p.context().close()));
  }
  return out;
}

export const car: OwnFamily = { controls: /^part-car\/style\/look$/, saves: [[/./, carSave]] };
